// 備品の操作に共通の読み書き。書き込みは同じ鍵で順番に行い、数や番号が壊れないようにする
import {
  bestLevel,
  ITEM_CATEGORY_MAX,
  ITEM_NAME_MAX,
  ITEM_UNIT_MAX,
  INVENTORY_TRACKINGS,
  needsShopping,
  nextUnitNo,
  normalizeItemName,
  NOTE_MAX,
  STOCK_LEVELS,
  type AddReason,
  type InventoryTracking,
  type StockLevel,
} from '../../../../packages/core/src/index.ts';
import type { Sql } from '../db.ts';
import { AppError } from '../errors.ts';
import type { Params } from '../params.ts';

/** 備品の書き込みは、すべてこの鍵を取ってから行う（同時の操作で数や鍵がずれないように） */
export async function lockInventory(tx: Sql): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext('inventory'))`;
}

export function textParam(params: Params, name: string, max: number, required = false): string {
  const value = params[name];
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length > max) throw new AppError(`${max}文字までで入れてください。`);
  if (required && text === '') throw new AppError('名前を入れてください。');
  return text;
}

export function intParam(
  params: Params,
  name: string,
  min: number,
  max: number,
  fallback: number | null = null,
): number | null {
  const value = params[name];
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new AppError('数が正しくありません。');
  }
  return value;
}

export const trackingOf = (value: unknown): InventoryTracking => {
  if (typeof value === 'string' && (INVENTORY_TRACKINGS as readonly string[]).includes(value)) {
    return value as InventoryTracking;
  }
  throw new AppError('管理のしかたが正しくありません。');
};

export const levelOf = (value: unknown): StockLevel => {
  if (typeof value === 'string' && (STOCK_LEVELS as readonly string[]).includes(value)) {
    return value as StockLevel;
  }
  throw new AppError('残量が正しくありません。');
};

export const noteParam = (params: Params, name = 'note') => textParam(params, name, NOTE_MAX);

export type ItemRow = {
  id: string;
  name: string;
  tracking: InventoryTracking;
  threshold: number | null;
  category: string;
  unit: string;
  status: 'provisional' | 'confirmed';
};

export async function loadItems(tx: Sql): Promise<ItemRow[]> {
  return tx<ItemRow[]>`
    select id, name, tracking, threshold, category, unit, status
    from public.inventory_items where merged_into is null`;
}

export async function itemById(tx: Sql, id: string): Promise<ItemRow> {
  const [item] = await tx<ItemRow[]>`
    select id, name, tracking, threshold, category, unit, status
    from public.inventory_items where id = ${id} and merged_into is null`;
  if (!item) throw new AppError('その備品が見つかりません。画面を開き直してください。');
  return item;
}

export async function sectionExists(tx: Sql, sectionId: string): Promise<void> {
  const [section] = await tx`select 1 from public.inventory_sections where id = ${sectionId}`;
  if (!section) throw new AppError('その区画が見つかりません。画面を開き直してください。');
}

/** 名前のゆれをそろえて、同じ備品を探す。なければ新しく作る */
export async function resolveItem(
  tx: Sql,
  input: {
    itemId: string | null;
    name: string;
    tracking: InventoryTracking;
    category: string;
    unit: string;
    threshold: number | null;
  },
  actorId: string | null,
  reason: AddReason,
  status: 'provisional' | 'confirmed',
  now: Date,
): Promise<{ item: ItemRow; created: boolean }> {
  if (input.itemId) {
    const item = await itemById(tx, input.itemId);
    if (item.tracking !== input.tracking) {
      throw new AppError(`「${item.name}」の管理のしかたは変えられません。`);
    }
    return { item, created: false };
  }
  if (input.name === '' || input.name.length > ITEM_NAME_MAX) {
    throw new AppError('名前は1〜60文字で入れてください。');
  }
  const key = normalizeItemName(input.name);
  const found = (await loadItems(tx)).find((item) => normalizeItemName(item.name) === key);
  if (found) {
    if (found.tracking !== input.tracking) {
      throw new AppError(`「${found.name}」の管理のしかたは変えられません。`);
    }
    return { item: found, created: false };
  }
  const [created] = await tx<ItemRow[]>`
    insert into public.inventory_items ${tx({
      name: input.name,
      category: input.category.slice(0, ITEM_CATEGORY_MAX),
      tracking: input.tracking,
      threshold: input.tracking === 'count' ? input.threshold : null,
      unit: input.unit.slice(0, ITEM_UNIT_MAX),
      status,
      add_reason: reason,
      added_by: actorId,
      added_at: now,
    })}
    returning id, name, tracking, threshold, category, unit, status`;
  return { item: created as ItemRow, created: true };
}

/** 区画の中身（備品1つぶん）の入れ方。set は置き換え、add は足す */
export type StockEntry = {
  itemId: string | null;
  name: string;
  tracking: InventoryTracking;
  category: string;
  unit: string;
  threshold: number | null;
  qty: number | null;
  level: StockLevel | null;
  /** 1点物がこの区画にいくつあるか */
  count: number | null;
  /** 1点物のうち、この区画に「あった」番号。あれば count より優先する（棚卸で番号ごとに「あった／ない」を選ぶとき） */
  unitNos: number[] | null;
};

export function stockEntryParam(raw: unknown): StockEntry {
  const params = (typeof raw === 'object' && raw !== null ? raw : {}) as Params;
  const tracking = trackingOf(params['tracking']);
  const itemId = typeof params['itemId'] === 'string' ? params['itemId'] : null;
  const entry: StockEntry = {
    itemId,
    name: textParam(params, 'name', ITEM_NAME_MAX, itemId === null),
    tracking,
    category: textParam(params, 'category', ITEM_CATEGORY_MAX),
    unit: textParam(params, 'unit', ITEM_UNIT_MAX),
    threshold: intParam(params, 'threshold', 0, 99999),
    qty: null,
    level: null,
    count: null,
    unitNos: null,
  };
  if (tracking === 'count') {
    entry.qty = intParam(params, 'qty', 0, 99999);
    if (entry.qty === null) throw new AppError('数を入れてください。');
  } else if (tracking === 'level') {
    entry.level = levelOf(params['level']);
  } else if (Array.isArray(params['unitNos'])) {
    const nos = params['unitNos'] as unknown[];
    if (
      nos.length > 99 ||
      !nos.every((no) => typeof no === 'number' && Number.isInteger(no) && no >= 1)
    ) {
      throw new AppError('番号が正しくありません。');
    }
    entry.unitNos = [...new Set(nos as number[])];
  } else {
    entry.count = intParam(params, 'count', 0, 99);
    if (entry.count === null) throw new AppError('数を入れてください。');
  }
  return entry;
}

/** 区画に在庫を入れる。set は区画の数・残量・1点物の数をそのまま置き換える。add は数を足し、1点物を増やす */
export async function putStock(
  tx: Sql,
  item: ItemRow,
  sectionId: string,
  entry: StockEntry,
  mode: 'set' | 'add',
): Promise<void> {
  if (item.tracking === 'count') {
    const qty = entry.qty ?? 0;
    await tx`
      insert into public.inventory_stocks (item_id, section_id, qty)
      values (${item.id}, ${sectionId}, ${qty})
      on conflict (item_id, section_id) do update
        set qty = ${mode === 'add' ? tx`inventory_stocks.qty + excluded.qty` : tx`excluded.qty`}`;
  } else if (item.tracking === 'level') {
    await tx`
      insert into public.inventory_stocks (item_id, section_id, level)
      values (${item.id}, ${sectionId}, ${entry.level ?? 'ok'})
      on conflict (item_id, section_id) do update set level = excluded.level`;
  } else if (entry.unitNos !== null && mode === 'set') {
    await putUnitsByNo(tx, item.id, sectionId, entry.unitNos);
  } else {
    await putUnits(tx, item.id, sectionId, entry.count ?? entry.unitNos?.length ?? 0, mode);
  }
}

/** 番号ごとに「この区画にある」を決める。ない番号は「見つからない」にし、貸出中の物には触らない */
async function putUnitsByNo(
  tx: Sql,
  itemId: string,
  sectionId: string,
  nos: readonly number[],
): Promise<void> {
  const units = await tx<{ id: string; no: number; section_id: string | null; status: string }[]>`
    select id, no, section_id, status from public.inventory_units
    where item_id = ${itemId} and status <> 'discarded' order by no`;
  const loaned = new Set(
    (
      await tx<{ unit_id: string }[]>`
        select l.unit_id from public.inventory_loans l
        join public.inventory_units u on u.id = l.unit_id
        where l.returned_at is null and u.item_id = ${itemId}`
    ).map((row) => row.unit_id),
  );
  const want = new Set(nos);
  for (const unit of units) {
    if (loaned.has(unit.id)) continue;
    const here = unit.section_id === sectionId && unit.status === 'present';
    if (want.has(unit.no) && !here) {
      await tx`update public.inventory_units set section_id = ${sectionId}, status = 'present'
        where id = ${unit.id}`;
    } else if (!want.has(unit.no) && here) {
      await tx`update public.inventory_units set status = 'missing', section_id = null
        where id = ${unit.id}`;
    }
  }
  const known = new Set(units.map((unit) => unit.no));
  for (const no of want) {
    if (known.has(no)) continue;
    await tx`insert into public.inventory_units (item_id, no, section_id)
      values (${itemId}, ${no}, ${sectionId})`;
  }
}

async function putUnits(
  tx: Sql,
  itemId: string,
  sectionId: string,
  count: number,
  mode: 'set' | 'add',
): Promise<void> {
  const units = await tx<{ id: string; no: number; section_id: string | null; status: string }[]>`
    select id, no, section_id, status from public.inventory_units
    where item_id = ${itemId} order by no`;
  const here = units.filter((unit) => unit.section_id === sectionId && unit.status === 'present');
  let next = nextUnitNo(units.map((unit) => unit.no));
  if (mode === 'add') {
    for (let index = 0; index < count; index += 1) {
      await tx`insert into public.inventory_units (item_id, no, section_id)
        values (${itemId}, ${next}, ${sectionId})`;
      next += 1;
    }
    return;
  }
  if (count > here.length) {
    // 見つからないことにしていた1つが、この区画に戻ってきたときは、番号をそのまま戻す
    const missing = units.filter((unit) => unit.status === 'missing');
    let need = count - here.length;
    for (const unit of missing) {
      if (need === 0) break;
      await tx`update public.inventory_units set section_id = ${sectionId}, status = 'present'
        where id = ${unit.id}`;
      need -= 1;
    }
    for (; need > 0; need -= 1) {
      await tx`insert into public.inventory_units (item_id, no, section_id)
        values (${itemId}, ${next}, ${sectionId})`;
      next += 1;
    }
  } else if (count < here.length) {
    // 減らすときは、番号の大きいほうから「見つからない」にする（貸出中のものは残す）
    const loaned = new Set(
      (
        await tx<{ unit_id: string }[]>`
          select unit_id from public.inventory_loans
          where returned_at is null and unit_id in ${tx(here.map((unit) => unit.id))}`
      ).map((row) => row.unit_id),
    );
    let extra = here.length - count;
    for (const unit of [...here].reverse()) {
      if (extra === 0) break;
      if (loaned.has(unit.id)) continue;
      await tx`update public.inventory_units set status = 'missing', section_id = null
        where id = ${unit.id}`;
      extra -= 1;
    }
  }
}

/** 在庫が目安を下回ったか残量が少なくなった備品を、買い出しリストに自動で入れる。入れたら true */
export async function autoShopping(tx: Sql, itemId: string, now: Date): Promise<boolean> {
  const [item] = await tx<ItemRow[]>`
    select id, name, tracking, threshold, category, unit, status
    from public.inventory_items where id = ${itemId} and merged_into is null`;
  if (!item || item.tracking === 'single') return false;
  const stocks = await tx<{ qty: number | null; level: StockLevel | null }[]>`
    select qty, level from public.inventory_stocks where item_id = ${itemId}`;
  const levels = stocks.flatMap((stock) => (stock.level ? [stock.level] : []));
  const [open] = await tx`
    select 1 from public.inventory_shopping where item_id = ${itemId} and bought_at is null`;
  const needed = needsShopping({
    tracking: item.tracking,
    threshold: item.threshold,
    total: stocks.reduce((sum, stock) => sum + (stock.qty ?? 0), 0),
    level: levels.length === 0 ? null : bestLevel(levels),
    onList: open !== undefined,
  });
  if (!needed) return false;
  await tx`insert into public.inventory_shopping (item_id, auto, added_at)
    values (${itemId}, true, ${now})`;
  return true;
}

/** 置く区画の指定のうち、ほかの区画の扱い。keep は残す、clear は「使い切った」（残量の物の前の場所を「ない」にする） */
export function othersActionParam(params: Params): 'keep' | 'clear' {
  const value = params['others'];
  if (value === undefined || value === null || value === 'keep') return 'keep';
  if (value === 'clear') return 'clear';
  throw new AppError('前の場所の扱いが正しくありません。');
}

/**
 * 残量の物を別の区画に置いたとき、前の場所（ある・少ない）を「使い切った」として「ない」にする。
 * 行は消さない（次に買うときの初期値に使い、画面は表示だけ隠す）。棚卸で鍵のかかった区画は変えない。
 * 「ない」にした区画の id を返す
 */
export async function clearOtherLevels(
  tx: Sql,
  itemId: string,
  keepSectionId: string,
): Promise<string[]> {
  const rows = await tx<{ section_id: string }[]>`
    select section_id from public.inventory_stocks
    where item_id = ${itemId} and section_id <> ${keepSectionId} and level in ('ok', 'low')`;
  const ids = rows.map((row) => row.section_id);
  if (ids.length === 0) return [];
  const [locked] = await tx`
    select 1 from public.inventory_section_work w
    join public.inventory_stocktakes t on t.id = w.stocktake_id and t.confirmed_at is null
    where w.section_id in ${tx(ids)} and w.locked_by is not null`;
  if (locked) {
    throw new AppError(
      '前の場所が棚卸で作業中なので、「ない」にできません。作業が終わってからにしてください。',
    );
  }
  await tx`update public.inventory_stocks set level = 'out'
    where item_id = ${itemId} and section_id in ${tx(ids)}`;
  return ids;
}
