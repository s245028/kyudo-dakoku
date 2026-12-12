// 備品：置き場所と棚、備品の設定、棚卸（鍵・済・確定）、在庫の入力、名前のゆれのまとめ、CSV の取り込み
import {
  ADD_REASONS,
  isLockStale,
  ITEM_CATEGORY_MAX,
  ITEM_NAME_MAX,
  ITEM_UNIT_MAX,
  nextUnitNo,
  normalizeItemName,
  parseCsv,
  planItemImport,
  planPlaceImport,
  SHELF_MAX_COLS,
  SHELF_MAX_ROWS,
  sectionLabel,
  sectionNumbers,
  type AddReason,
} from '../../../../packages/core/src/index.ts';
import {
  requireInventoryManager,
  requireInventoryUser,
  requireStocktaker,
  type RequestContext,
} from '../context.ts';
import { inTransaction, type Sql } from '../db.ts';
import { AppError } from '../errors.ts';
import { stringParam, uuidParam, type Params } from '../params.ts';
import {
  autoShopping,
  clearOtherLevels,
  intParam,
  itemById,
  loadItems,
  lockInventory,
  othersActionParam,
  putStock,
  resolveItem,
  sectionExists,
  stockEntryParam,
  textParam,
  trackingOf,
} from './inventory-store.ts';

const PLACE_NAME_MAX = 40;
/** 1回の取り込みで読む CSV の大きさ */
const IMPORT_MAX_CHARS = 400_000;
/** 1回の保存で入れられる備品の数 */
const ENTRIES_MAX = 100;

// ---- 置き場所と棚 ----

export async function addPlace({ sql, userId, now }: RequestContext, params: Params) {
  const name = textParam(params, 'name', PLACE_NAME_MAX, true);
  const hasShelves = params['hasShelves'] !== false;
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [same] = await tx`select 1 from public.inventory_places where name = ${name}`;
    if (same) throw new AppError('同じ名前の置き場所があります。');
    await createPlace(tx, name, hasShelves, now);
  });
  return {};
}

async function createPlace(tx: Sql, name: string, hasShelves: boolean, now: Date) {
  const [counted] = await tx<{ next: number }[]>`
    select coalesce(max(sort), 0) + 1 as next from public.inventory_places`;
  const next = counted?.next ?? 1;
  const [place] = await tx<{ id: string }[]>`
    insert into public.inventory_places (name, has_shelves, sort, created_at)
    values (${name}, ${hasShelves}, ${next}, ${now}) returning id`;
  // 棚のない場所は、場所まるごとが1区画
  if (!hasShelves) await ensureWholeSection(tx, place!.id);
  return place!.id;
}

/** 棚のない場所の、場所まるごとの区画（shelf_id が null、番号 1）。すでにあれば重ねて作らない */
async function ensureWholeSection(tx: Sql, placeId: string) {
  const [has] = await tx`
    select 1 from public.inventory_sections where place_id = ${placeId} and shelf_id is null`;
  if (!has) await tx`insert into public.inventory_sections (place_id, no) values (${placeId}, 1)`;
}

/**
 * 置き場所の「棚あり／棚なし」を変える（副務と管理者）。変えられるのは、棚も在庫も記録も何もないときだけ。
 * 棚あり → 棚なし：棚が1つでもあれば断る。なければ、場所まるごとの区画を1つ作る。
 * 棚なし → 棚あり：区画に在庫の行（0の行も含む）・1点物・棚卸の印・過去の記録のどれかがあれば、あった物を出して断る。
 * なければ、その区画を消す。過去の記録の区画を消すと、履歴の場所が消えたり、使った報告を取り消せなくなったりするため
 */
export async function setPlaceShelves({ sql, userId }: RequestContext, params: Params) {
  const placeId = uuidParam(params, 'placeId');
  const hasShelves = params['hasShelves'];
  if (typeof hasShelves !== 'boolean') throw new AppError('棚の有無が正しくありません。');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [place] = await tx<{ name: string; has_shelves: boolean }[]>`
      select name, has_shelves from public.inventory_places where id = ${placeId}`;
    if (!place) throw new AppError('見つかりません。画面を開き直してください。');
    if (place.has_shelves === hasShelves) return;
    if (!hasShelves) {
      const shelves = await tx<{ name: string }[]>`
        select name from public.inventory_shelves where place_id = ${placeId} order by sort, created_at`;
      if (shelves.length > 0) {
        const names = shelves.map((shelf) => shelf.name).join('、');
        throw new AppError(
          `棚があるので「棚なし」にできません。先に棚を消してください（棚：${names}）。`,
        );
      }
      await tx`update public.inventory_places set has_shelves = false where id = ${placeId}`;
      await ensureWholeSection(tx, placeId);
      return;
    }
    const reasons = await whySectionsBusy(tx, placeId, place.name);
    if (reasons.length > 0) throw new AppError(reasons.join(''));
    await tx`delete from public.inventory_sections where place_id = ${placeId}`;
    await tx`update public.inventory_places set has_shelves = true where id = ${placeId}`;
  });
  return {};
}

/** 棚なしの場所の区画を消せない理由（なければ空）。どこに何があるか、どの記録に残っているかを文で返す */
async function whySectionsBusy(tx: Sql, placeId: string, name: string): Promise<string[]> {
  const sections = (
    await tx<{ id: string }[]>`select id from public.inventory_sections where place_id = ${placeId}`
  ).map((row) => row.id);
  if (sections.length === 0) return [];
  const [counts] = await tx<{ stocks: number; units: number; work: number; open_work: number }[]>`
    select
      (select count(*)::int from public.inventory_stocks where section_id in ${tx(sections)}) as stocks,
      (select count(*)::int from public.inventory_units where section_id in ${tx(sections)}) as units,
      (select count(*)::int from public.inventory_section_work where section_id in ${tx(sections)}) as work,
      (select count(*)::int from public.inventory_section_work w
        join public.inventory_stocktakes t on t.id = w.stocktake_id and t.confirmed_at is null
        where w.section_id in ${tx(sections)}) as open_work`;
  const reasons: string[] = [];
  const held: string[] = [];
  if (counts && counts.stocks > 0) held.push(`在庫の行が${counts.stocks}品（0の行も含む）`);
  if (counts && counts.units > 0) held.push(`1点物が${counts.units}つ`);
  if (held.length > 0) {
    reasons.push(
      `「${name}」には、${held.join('、')}あるので「棚あり」にできません。中の備品を別の場所へ移すか、0の行を消してから変えてください。`,
    );
  }
  if (counts && counts.open_work > 0) {
    reasons.push(`「${name}」は、棚卸で作業中・済の印があるので「棚あり」にできません。`);
  }
  const kinds: string[] = [];
  for (const id of sections) {
    const [found] = await tx<
      { shopping: boolean; discard: boolean; usage: boolean; stocktake: boolean }[]
    >`
      select
        exists (select 1 from public.inventory_shopping
          where bought_section_id = ${id} or ${id}::uuid = any(bought_cleared_sections)) as shopping,
        exists (select 1 from public.inventory_discards where section_id = ${id}) as discard,
        exists (select 1 from public.inventory_usage where effect::text like ${`%${id}%`}) as usage,
        (exists (select 1 from public.inventory_stocktakes where baseline::text like ${`%${id}%`})
          or exists (select 1 from public.inventory_section_work w
            join public.inventory_stocktakes t on t.id = w.stocktake_id and t.confirmed_at is not null
            where w.section_id = ${id})) as stocktake`;
    if (found?.shopping) kinds.push('買い足した記録');
    if (found?.discard) kinds.push('廃棄');
    if (found?.usage) kinds.push('使った報告');
    if (found?.stocktake) kinds.push('棚卸');
  }
  const unique = [...new Set(kinds)];
  if (unique.length > 0) {
    reasons.push(
      `「${name}」は、過去の記録（${unique.join('・')}）にこの場所が残っているので「棚あり」にできません。`,
    );
  }
  return reasons;
}

async function createShelf(
  tx: Sql,
  placeId: string,
  name: string,
  rows: number,
  cols: number,
  now: Date,
) {
  const [counted] = await tx<{ next: number }[]>`
    select coalesce(max(sort), 0) + 1 as next from public.inventory_shelves
    where place_id = ${placeId}`;
  const next = counted?.next ?? 1;
  const [shelf] = await tx<{ id: string }[]>`
    insert into public.inventory_shelves (place_id, name, row_count, col_count, sort, created_at)
    values (${placeId}, ${name}, ${rows}, ${cols}, ${next}, ${now}) returning id`;
  for (const { no } of sectionNumbers(rows, cols)) {
    await tx`insert into public.inventory_sections (place_id, shelf_id, no)
      values (${placeId}, ${shelf!.id}, ${no})`;
  }
}

export async function addShelf({ sql, userId, now }: RequestContext, params: Params) {
  const placeId = uuidParam(params, 'placeId');
  const name = textParam(params, 'name', PLACE_NAME_MAX, true);
  const rows = intParam(params, 'rows', 1, SHELF_MAX_ROWS);
  const cols = intParam(params, 'cols', 1, SHELF_MAX_COLS);
  if (rows === null || cols === null) throw new AppError('段と列の数を入れてください。');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [place] = await tx<{ has_shelves: boolean }[]>`
      select has_shelves from public.inventory_places where id = ${placeId}`;
    if (!place) throw new AppError('その置き場所が見つかりません。');
    if (!place.has_shelves) throw new AppError('棚のない置き場所には、棚を足せません。');
    const [same] = await tx`
      select 1 from public.inventory_shelves where place_id = ${placeId} and name = ${name}`;
    if (same) throw new AppError('同じ名前の棚があります。');
    await createShelf(tx, placeId, name, rows, cols, now);
  });
  return {};
}

/** 置き場所・棚の名前を変える（段・列は区画の番号が変わるので変えない） */
export async function renameLayout({ sql, userId }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  const name = textParam(params, 'name', PLACE_NAME_MAX, true);
  const kind = stringParam(params, 'kind');
  if (kind !== 'place' && kind !== 'shelf') throw new AppError('指定が正しくありません。');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const rows =
      kind === 'place'
        ? await tx`update public.inventory_places set name = ${name} where id = ${id} returning id`
        : await tx`update public.inventory_shelves set name = ${name} where id = ${id} returning id`;
    if (rows.length === 0) throw new AppError('見つかりません。画面を開き直してください。');
  });
  return {};
}

// ---- 備品の設定 ----

/** 備品の名前・分類・単位・目安・並び順を決める。管理のしかたは、在庫がまだないときだけ変えられる */
export async function setItem({ sql, userId, now }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const item = await itemById(tx, id);
    const next = {
      name: 'name' in params ? textParam(params, 'name', ITEM_NAME_MAX, true) : item.name,
      category:
        'category' in params ? textParam(params, 'category', ITEM_CATEGORY_MAX) : item.category,
      unit: 'unit' in params ? textParam(params, 'unit', ITEM_UNIT_MAX) : item.unit,
      threshold: 'threshold' in params ? intParam(params, 'threshold', 0, 99999) : item.threshold,
      tracking: 'tracking' in params ? trackingOf(params['tracking']) : item.tracking,
    };
    if (next.tracking !== item.tracking) {
      const [used] = await tx`
        select 1 from public.inventory_units where item_id = ${id}
        union all select 1 from public.inventory_stocks where item_id = ${id}`;
      if (used) throw new AppError('在庫が入っている備品の管理のしかたは変えられません。');
    }
    const key = normalizeItemName(next.name);
    const clash = (await loadItems(tx)).find(
      (other) => other.id !== id && normalizeItemName(other.name) === key,
    );
    if (clash) throw new AppError('同じ名前の備品があります。「まとめる」で1つにできます。');
    await tx`update public.inventory_items set name = ${next.name}, category = ${next.category},
      unit = ${next.unit}, tracking = ${next.tracking},
      threshold = ${next.tracking === 'count' ? next.threshold : null}
      where id = ${id}`;
    const sort = intParam(params, 'sort', 0, 9999);
    if (sort !== null) await tx`update public.inventory_items set sort = ${sort} where id = ${id}`;
    await autoShopping(tx, id, now);
  });
  return {};
}

// ---- 棚卸 ----

export async function startStocktake({ sql, userId, now }: RequestContext) {
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [open] = await tx`select 1 from public.inventory_stocktakes where confirmed_at is null`;
    if (open) throw new AppError('棚卸はすでに始まっています。');
    const [section] = await tx`select 1 from public.inventory_sections limit 1`;
    if (!section) throw new AppError('先に置き場所と棚を作ってください。');
    await tx`insert into public.inventory_stocktakes (started_by, started_at, baseline)
      values (${actor.id}, ${now}, jsonb_build_object(
        'stocks', coalesce((select jsonb_agg(jsonb_build_object(
          'itemId', k.item_id, 'sectionId', k.section_id, 'qty', k.qty, 'level', k.level))
          from public.inventory_stocks k), '[]'::jsonb),
        'units', coalesce((select jsonb_agg(jsonb_build_object(
          'itemId', u.item_id, 'no', u.no, 'sectionId', u.section_id))
          from public.inventory_units u where u.status = 'present'), '[]'::jsonb)))`;
  });
  return {};
}

/** 棚卸を確定する。仮の備品は確定になる。すべての区画が済でないときは force が要る */
export async function confirmStocktake({ sql, userId, now }: RequestContext, params: Params) {
  const force = params['force'] === true;
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [open] = await tx<{ id: string }[]>`
      select id from public.inventory_stocktakes where confirmed_at is null`;
    if (!open) throw new AppError('いま作業中の棚卸はありません。');
    const [rest] = await tx<{ count: number }[]>`
      select count(*)::int as count from public.inventory_sections s
      where not exists (
        select 1 from public.inventory_section_work w
        where w.section_id = s.id and w.stocktake_id = ${open.id} and w.done_at is not null)`;
    if ((rest?.count ?? 0) > 0 && !force) {
      throw new AppError(`まだ済になっていない区画が${rest?.count}つあります。`);
    }
    await tx`update public.inventory_items set status = 'confirmed' where status = 'provisional'`;
    await tx`update public.inventory_section_work set locked_by = null where stocktake_id = ${open.id}`;
    await tx`update public.inventory_stocktakes set confirmed_by = ${actor.id}, confirmed_at = ${now}
      where id = ${open.id}`;
    const items = await tx<{ id: string }[]>`
      select id from public.inventory_items where merged_into is null and tracking <> 'single'`;
    for (const item of items) await autoShopping(tx, item.id, now);
  });
  return {};
}

export async function openStocktakeId(tx: Sql): Promise<string> {
  const [open] = await tx<{ id: string }[]>`
    select id from public.inventory_stocktakes where confirmed_at is null`;
  if (!open) throw new AppError('いま作業中の棚卸はありません。');
  return open.id;
}

/** 区画の鍵を取る（済の区画も、鍵を取って直せる。済の記録は「済にする」で直した人と時刻に変わる）。ほかの人が作業中なら断る。動きがなく15分すぎていれば、takeOver で代われる */
export async function lockSection({ sql, userId, now }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  const takeOver = params['takeOver'] === true;
  await inTransaction(sql, async (tx) => {
    const actor = await requireStocktaker(tx, userId);
    if (!actor.id) throw new AppError('部員としてログインしてください。');
    await lockInventory(tx);
    const stocktakeId = await openStocktakeId(tx);
    await sectionExists(tx, sectionId);
    const [work] = await tx<
      { locked_by: string | null; active_at: Date | null; name: string | null }[]
    >`
      select w.locked_by, w.active_at, m.name from public.inventory_section_work w
      left join public.members m on m.id = w.locked_by
      where w.stocktake_id = ${stocktakeId} and w.section_id = ${sectionId}`;
    if (work?.locked_by && work.locked_by !== actor.id) {
      if (!isLockStale(work.active_at, now)) {
        throw new AppError(`${work.name ?? 'ほかの人'}さんが作業中です。`);
      }
      if (!takeOver)
        throw new AppError(`${work.name ?? 'ほかの人'}さんの作業が止まっています。代われます。`);
    }
    await tx`
      insert into public.inventory_section_work (stocktake_id, section_id, locked_by, active_at)
      values (${stocktakeId}, ${sectionId}, ${actor.id}, ${now})
      on conflict (stocktake_id, section_id) do update
        set locked_by = excluded.locked_by, active_at = excluded.active_at`;
  });
  return {};
}

export async function requireLock(
  tx: Sql,
  stocktakeId: string,
  sectionId: string,
  memberId: string | null,
) {
  const [work] = await tx<{ locked_by: string | null }[]>`
    select locked_by from public.inventory_section_work
    where stocktake_id = ${stocktakeId} and section_id = ${sectionId}`;
  if (!memberId || work?.locked_by !== memberId) {
    throw new AppError('この区画の鍵を持っていません。もう一度、区画を開いてください。');
  }
}

export async function releaseSection({ sql, userId }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  await inTransaction(sql, async (tx) => {
    const actor = await requireStocktaker(tx, userId);
    await lockInventory(tx);
    const stocktakeId = await openStocktakeId(tx);
    await requireLock(tx, stocktakeId, sectionId, actor.id);
    await tx`update public.inventory_section_work set locked_by = null
      where stocktake_id = ${stocktakeId} and section_id = ${sectionId}`;
  });
  return {};
}

export async function finishSection({ sql, userId, now }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  await inTransaction(sql, async (tx) => {
    const actor = await requireStocktaker(tx, userId);
    await lockInventory(tx);
    const stocktakeId = await openStocktakeId(tx);
    await requireLock(tx, stocktakeId, sectionId, actor.id);
    await tx`update public.inventory_section_work
      set done_by = ${actor.id}, done_at = ${now}, locked_by = null
      where stocktake_id = ${stocktakeId} and section_id = ${sectionId}`;
  });
  return {};
}

function entriesParam(params: Params) {
  const raw = params['entries'];
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > ENTRIES_MAX) {
    throw new AppError('入れる備品を指定してください。');
  }
  return raw.map(stockEntryParam);
}

/** 棚卸で、区画の中身を入れる。鍵を持っている人だけ。同じ名前の備品があればそれにつなぎ、なければ「仮」で作る */
export async function setSectionStock({ sql, userId, now }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  const entries = entriesParam(params);
  await inTransaction(sql, async (tx) => {
    const actor = await requireStocktaker(tx, userId);
    await lockInventory(tx);
    const stocktakeId = await openStocktakeId(tx);
    await requireLock(tx, stocktakeId, sectionId, actor.id);
    for (const entry of entries) {
      const { item } = await resolveItem(tx, entry, actor.id, 'stocktake', 'provisional', now);
      await putStock(tx, item, sectionId, entry, 'set');
      await autoShopping(tx, item.id, now);
    }
    await tx`update public.inventory_section_work set active_at = ${now}
      where stocktake_id = ${stocktakeId} and section_id = ${sectionId}`;
  });
  return {};
}

/** 棚卸が確定したあとに、部員が備品を足す。同じ名前を選べば、番号や数がつながる */
export async function addItemStock({ sql, userId, now }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  const reason = stringParam(params, 'reason') as AddReason;
  if (!(ADD_REASONS as readonly string[]).includes(reason)) {
    throw new AppError('足す理由を選んでください。');
  }
  const entry = stockEntryParam(params['entry']);
  const others = othersActionParam(params);
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryUser(tx, userId);
    await lockInventory(tx);
    const [confirmed] = await tx`
      select 1 from public.inventory_stocktakes where confirmed_at is not null limit 1`;
    if (!confirmed) throw new AppError('棚卸が確定するまでは、備品を足せません。');
    await sectionExists(tx, sectionId);
    const { item } = await resolveItem(tx, entry, actor.id, reason, 'confirmed', now);
    await putStock(tx, item, sectionId, entry, 'add');
    // 残量の物を別の区画に置いて、前の場所は「使い切った」とき。前の場所を「ない」にする（行は残す）
    if (item.tracking === 'level' && others === 'clear') {
      await clearOtherLevels(tx, item.id, sectionId);
    }
    await autoShopping(tx, item.id, now);
  });
  return {};
}

// ---- 名前のゆれをまとめる ----

export async function mergeItems({ sql, userId, now }: RequestContext, params: Params) {
  const fromId = uuidParam(params, 'fromId');
  const toId = uuidParam(params, 'toId');
  if (fromId === toId) throw new AppError('同じ備品はまとめられません。');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const from = await itemById(tx, fromId);
    const to = await itemById(tx, toId);
    if (from.tracking !== to.tracking)
      throw new AppError('管理のしかたが違う備品はまとめられません。');
    // 1点物は、まとめ先の番号のつづきに振り直す（貸出は1つずつについていく）
    const targetNos = await tx<{ no: number }[]>`
      select no from public.inventory_units where item_id = ${toId}`;
    let next = nextUnitNo(targetNos.map((unit) => unit.no));
    const moving = await tx<{ id: string }[]>`
      select id from public.inventory_units where item_id = ${fromId} order by no`;
    for (const unit of moving) {
      await tx`update public.inventory_units set item_id = ${toId}, no = ${next} where id = ${unit.id}`;
      next += 1;
    }
    await tx`
      insert into public.inventory_stocks (item_id, section_id, qty, level)
      select ${toId}, section_id, qty, level from public.inventory_stocks where item_id = ${fromId}
      on conflict (item_id, section_id) do update set
        qty = case when excluded.qty is null then inventory_stocks.qty
          else coalesce(inventory_stocks.qty, 0) + excluded.qty end,
        level = case
          when inventory_stocks.level = 'ok' or excluded.level = 'ok' then 'ok'
          when inventory_stocks.level = 'low' or excluded.level = 'low' then 'low'
          else coalesce(inventory_stocks.level, excluded.level) end`;
    await tx`delete from public.inventory_stocks where item_id = ${fromId}`;
    await tx`update public.inventory_usage set item_id = ${toId} where item_id = ${fromId}`;
    await tx`update public.inventory_discards set item_id = ${toId} where item_id = ${fromId}`;
    await tx`update public.inventory_broken_reports set item_id = ${toId} where item_id = ${fromId}`;
    // 買い出しリスト：まとめ先にすでに「買う前」があれば、まとめられる側のものは消す
    await tx`delete from public.inventory_shopping s where s.item_id = ${fromId} and s.bought_at is null
      and exists (select 1 from public.inventory_shopping t
        where t.item_id = ${toId} and t.bought_at is null)`;
    await tx`update public.inventory_shopping set item_id = ${toId} where item_id = ${fromId}`;
    await tx`update public.inventory_items set merged_into = ${toId} where id = ${fromId}`;
    await autoShopping(tx, toId, now);
  });
  return {};
}

// ---- CSV の取り込み ----

async function importContext(tx: Sql) {
  const items = await loadItems(tx);
  const sections = await tx<{ id: string; place: string; shelf: string | null; no: number }[]>`
    select c.id, p.name as place, s.name as shelf, c.no from public.inventory_sections c
    join public.inventory_places p on p.id = c.place_id
    left join public.inventory_shelves s on s.id = c.shelf_id`;
  return {
    items,
    sectionsByLabel: new Map(
      sections.map((section) => [
        sectionLabel(section.place, section.shelf, section.no),
        section.id,
      ]),
    ),
  };
}

/** CSV を取り込む。画面のプレビューと同じ検証をして、エラーがあれば何も変えない */
export async function importCsv({ sql, userId, now }: RequestContext, params: Params) {
  const kind = stringParam(params, 'kind');
  const text = stringParam(params, 'text');
  if (kind !== 'items' && kind !== 'places')
    throw new AppError('取り込めるのは、備品と在庫・置き場所です。');
  if (text.length === 0 || text.length > IMPORT_MAX_CHARS)
    throw new AppError('CSV の大きさが正しくありません。');
  const rows = parseCsv(text);
  let applied = 0;
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    if (kind === 'places') {
      const places = await tx<{ id: string; name: string; hasShelves: boolean; sort: number }[]>`
        select id, name, has_shelves as "hasShelves", sort from public.inventory_places`;
      const shelves = await tx<
        { id: string; placeId: string; name: string; rows: number; cols: number; sort: number }[]
      >`select id, place_id as "placeId", name, row_count as rows, col_count as cols, sort
        from public.inventory_shelves`;
      const plan = planPlaceImport(rows, { places, shelves });
      if (plan.errors.length > 0) throw new AppError(importMessage(plan.errors));
      const placeIds = new Map(places.map((place) => [place.name, place.id]));
      for (const row of plan.rows) {
        let placeId = placeIds.get(row.place);
        if (!placeId) {
          placeId = await createPlace(tx, row.place, row.shelf !== null, now);
          placeIds.set(row.place, placeId);
        }
        if (row.shelf !== null) {
          const [same] = await tx`
            select 1 from public.inventory_shelves where place_id = ${placeId} and name = ${row.shelf}`;
          if (!same) {
            const [place] = await tx<{ has_shelves: boolean }[]>`
              select has_shelves from public.inventory_places where id = ${placeId}`;
            if (!place?.has_shelves) {
              throw new AppError(`${row.line}行目：棚のない置き場所には、棚を足せません。`);
            }
            await createShelf(tx, placeId, row.shelf, row.rows, row.cols, now);
            applied += 1;
          }
        }
      }
      applied += plan.addPlaces.length;
      return;
    }
    const plan = planItemImport(rows, await importContext(tx));
    if (plan.errors.length > 0) throw new AppError(importMessage(plan.errors));
    const touched = new Set<string>();
    for (const row of plan.rows) {
      const found = await resolveItem(
        tx,
        {
          itemId: null,
          name: row.name,
          tracking: row.tracking,
          category: row.category,
          unit: row.unit,
          threshold: row.threshold,
        },
        actor.id,
        'stocktake',
        'confirmed',
        now,
      );
      const item = found.item;
      touched.add(item.id);
      if (!found.created) {
        await tx`update public.inventory_items set
          category = ${row.category === '' ? item.category : row.category},
          unit = ${row.unit === '' ? item.unit : row.unit},
          threshold = ${row.tracking === 'count' && row.threshold !== null ? row.threshold : item.threshold}
          where id = ${item.id}`;
      }
      if (row.sectionId === null && row.unitNo === null) continue;
      let unitId: string | null = null;
      if (row.tracking === 'count' && row.sectionId) {
        await putStock(tx, item, row.sectionId, stockOf(row), 'set');
      } else if (row.tracking === 'level' && row.sectionId) {
        await putStock(tx, item, row.sectionId, stockOf(row), 'set');
      } else if (row.tracking === 'single') {
        unitId = await putSingle(tx, item.id, row);
      }
      if (row.boxName !== null && row.sectionId) {
        await putInNamedBox(tx, row.sectionId, row.boxName, actor.id, {
          unitId,
          itemId: unitId === null ? item.id : null,
        });
      }
      applied += 1;
    }
    for (const id of touched) await autoShopping(tx, id, now);
  });
  return { applied };
}

function importMessage(errors: readonly { line: number; message: string }[]): string {
  const shown = errors.slice(0, 5).map((error) => `${error.line}行目：${error.message}`);
  return `${shown.join(' ')}${errors.length > shown.length ? `（ほか${errors.length - shown.length}件）` : ''}`;
}

type ImportRow = ReturnType<typeof planItemImport>['rows'][number];

function stockOf(row: ImportRow) {
  return {
    itemId: null,
    name: row.name,
    tracking: row.tracking,
    category: row.category,
    unit: row.unit,
    threshold: row.threshold,
    qty: row.qty,
    level: row.level,
    count: null,
    unitNos: null,
  };
}

/** 1点物の1行：番号があればそれを、なければ次の番号で、区画と状態を入れる */
async function putSingle(tx: Sql, itemId: string, row: ImportRow): Promise<string> {
  const sectionId = row.unitStatus === 'present' ? row.sectionId : null;
  if (row.unitNo !== null) {
    const [existing] = await tx<{ id: string }[]>`
      select id from public.inventory_units where item_id = ${itemId} and no = ${row.unitNo}`;
    if (existing) {
      await tx`update public.inventory_units set section_id = ${sectionId}, status = ${row.unitStatus}
        where id = ${existing.id}`;
      return existing.id;
    }
  }
  const nos = await tx<
    { no: number }[]
  >`select no from public.inventory_units where item_id = ${itemId}`;
  const no = row.unitNo ?? nextUnitNo(nos.map((unit) => unit.no));
  const [created] = await tx<{ id: string }[]>`
    insert into public.inventory_units (item_id, no, section_id, status)
    values (${itemId}, ${no}, ${sectionId}, ${row.unitStatus}) returning id`;
  return created!.id;
}

/** CSV の「カゴ・箱」：その区画に同じ名前の箱がなければ作って、1点物（unitId）か消耗品（itemId）を入れる */
async function putInNamedBox(
  tx: Sql,
  sectionId: string,
  name: string,
  memberId: string | null,
  target: { unitId: string | null; itemId: string | null },
) {
  const [found] = await tx<{ id: string }[]>`
    select id from public.inventory_boxes where section_id = ${sectionId} and name = ${name}`;
  const boxId =
    found?.id ??
    (
      await tx<{ id: string }[]>`
        insert into public.inventory_boxes (section_id, name, sort, created_by)
        values (${sectionId}, ${name},
          (select coalesce(max(sort), 0) + 1 from public.inventory_boxes where section_id = ${sectionId}),
          ${memberId})
        returning id`
    )[0]!.id;
  if (target.unitId) {
    await tx`update public.inventory_units set box_id = ${boxId} where id = ${target.unitId}`;
  } else if (target.itemId) {
    await tx`update public.inventory_stocks set box_id = ${boxId}
      where item_id = ${target.itemId} and section_id = ${sectionId}`;
  }
}
