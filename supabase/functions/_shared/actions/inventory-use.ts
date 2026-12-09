// 備品：貸出と返却、使った報告、買い出しリスト、廃棄と戻す、「壊れた」の知らせ
import {
  canCancelUsage,
  DISCARD_REASONS,
  isPracticeDate,
  NOTE_MAX,
  planCountUsage,
  planLevelUsage,
  toPracticeDate,
  USAGE_LEVELS,
  type CountEffect,
  type DiscardReason,
  type LevelEffect,
  type StockLevel,
  type UsageLevel,
} from '../../../../packages/core/src/index.ts';
import {
  requireInventoryManager,
  requireInventoryUser,
  type Actor,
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
  lockInventory,
  noteParam,
  othersActionParam,
  putStock,
  sectionExists,
  textParam,
} from './inventory-store.ts';

/** 使った報告で一度に報告できる数 */
const USAGE_MAX_QTY = 99;
const PURCHASE_AMOUNT_MAX = 40;

function memberOnly(actor: Actor): string {
  if (!actor.id) throw new AppError('部員としてログインしてください。');
  return actor.id;
}

// ---- 貸出 ----

export async function loanUnit({ sql, userId, now }: RequestContext, params: Params) {
  const unitId = uuidParam(params, 'unitId');
  const today = toPracticeDate(now);
  const dueOn = params['dueOn'] === null ? null : stringParam(params, 'dueOn');
  const purpose = textParam(params, 'purpose', NOTE_MAX);
  if (dueOn !== null && (!isPracticeDate(dueOn) || dueOn < today)) {
    throw new AppError('返す日を確認してください。');
  }
  await inTransaction(sql, async (tx) => {
    const memberId = memberOnly(await requireInventoryUser(tx, userId));
    await lockInventory(tx);
    const [unit] = await tx<{ status: string }[]>`
      select status from public.inventory_units where id = ${unitId}`;
    if (!unit || unit.status !== 'present') throw new AppError('この備品は借りられません。');
    const [open] = await tx`
      select 1 from public.inventory_loans where unit_id = ${unitId} and returned_at is null`;
    if (open) throw new AppError('この備品は、すでに貸し出されています。');
    await tx`insert into public.inventory_loans (unit_id, member_id, loaned_at, due_on, purpose)
      values (${unitId}, ${memberId}, ${now}, ${dueOn}, ${purpose})`;
  });
  return {};
}

/** 返すのは、借りた本人か、副務・管理者 */
export async function returnUnit({ sql, userId, now }: RequestContext, params: Params) {
  const loanId = uuidParam(params, 'loanId');
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryUser(tx, userId);
    await lockInventory(tx);
    const [loan] = await tx<{ member_id: string; returned_at: Date | null }[]>`
      select member_id, returned_at from public.inventory_loans where id = ${loanId}`;
    if (!loan || loan.returned_at) throw new AppError('この貸出は、すでに返されています。');
    if (loan.member_id !== actor.id && !actor.isAdmin) {
      const [manager] = await tx`
        select 1 from public.members where id = ${actor.id} and role = 'vice'`;
      if (!manager) throw new AppError('返せるのは、借りた本人と副務です。');
    }
    await tx`update public.inventory_loans set returned_at = ${now}, returned_by = ${actor.id}
      where id = ${loanId}`;
  });
  return {};
}

// ---- 使った報告 ----

export async function reportUsage({ sql, userId, now }: RequestContext, params: Params) {
  const itemId = uuidParam(params, 'itemId');
  const today = toPracticeDate(now);
  const usageId = await inTransaction(sql, async (tx) => {
    const memberId = memberOnly(await requireInventoryUser(tx, userId));
    await lockInventory(tx);
    const item = await itemById(tx, itemId);
    let qty: number | null = null;
    let level: UsageLevel | null = null;
    let effect: (CountEffect | LevelEffect)[];
    if (item.tracking === 'count') {
      qty = intParam(params, 'qty', 1, USAGE_MAX_QTY);
      if (qty === null) throw new AppError('使った数を選んでください。');
      const stocks = await tx<{ sectionId: string; qty: number }[]>`
        select section_id as "sectionId", qty from public.inventory_stocks
        where item_id = ${itemId} and qty > 0`;
      effect = planCountUsage(stocks, qty).effect;
      for (const part of effect as CountEffect[]) {
        await tx`update public.inventory_stocks set qty = qty - ${part.qty}
          where item_id = ${itemId} and section_id = ${part.sectionId}`;
      }
    } else if (item.tracking === 'level') {
      const reported = stringParam(params, 'level') as UsageLevel;
      if (!(USAGE_LEVELS as readonly string[]).includes(reported)) {
        throw new AppError('「残り少ない」か「なくなった」を選んでください。');
      }
      level = reported;
      const stocks = await tx<{ sectionId: string; level: 'ok' | 'low' | 'out' }[]>`
        select section_id as "sectionId", level from public.inventory_stocks
        where item_id = ${itemId} and level is not null`;
      const plan = planLevelUsage(stocks, reported);
      if (stocks.length > 0 && plan.effect.length === 0) {
        throw new AppError('もう、その残量か、それより少なくなっています。');
      }
      effect = plan.effect;
      for (const part of plan.effect) {
        await tx`update public.inventory_stocks set level = ${reported}
          where item_id = ${itemId} and section_id = ${part.sectionId}`;
      }
    } else {
      throw new AppError('1点ずつ管理する備品は、借りるで使います。');
    }
    const [usage] = await tx<{ id: string }[]>`insert into public.inventory_usage
      (item_id, member_id, used_at, practice_date, qty, level, effect)
      values (${itemId}, ${memberId}, ${now}, ${today}, ${qty}, ${level}, ${tx.json(effect)})
      returning id`;
    await autoShopping(tx, itemId, now);
    return usage?.id ?? null;
  });
  return { usageId };
}

/** 使った報告の取り消し。その日のうちの、本人だけ。減らした分は元に戻す */
export async function cancelUsage({ sql, userId, now }: RequestContext, params: Params) {
  const usageId = uuidParam(params, 'usageId');
  const today = toPracticeDate(now);
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryUser(tx, userId);
    await lockInventory(tx);
    const [usage] = await tx<
      {
        item_id: string;
        member_id: string;
        practice_date: string;
        canceled_at: Date | null;
        effect: (Partial<CountEffect> & Partial<LevelEffect>)[];
      }[]
    >`select item_id, member_id, practice_date::text as practice_date, canceled_at, effect
      from public.inventory_usage where id = ${usageId}`;
    if (!usage) throw new AppError('その報告が見つかりません。');
    const allowed = canCancelUsage({
      usageMemberId: usage.member_id,
      viewerId: actor.id,
      usedOn: usage.practice_date,
      today,
      canceled: usage.canceled_at !== null,
    });
    if (!allowed) throw new AppError('取り消せるのは、その日のうちの、自分の報告だけです。');
    for (const part of usage.effect) {
      if (part.sectionId && typeof part.qty === 'number') {
        await tx`update public.inventory_stocks set qty = coalesce(qty, 0) + ${part.qty}
          where item_id = ${usage.item_id} and section_id = ${part.sectionId}`;
      } else if (part.sectionId && part.from) {
        await tx`update public.inventory_stocks set level = ${part.from}
          where item_id = ${usage.item_id} and section_id = ${part.sectionId}`;
      }
    }
    await tx`update public.inventory_usage set canceled_at = ${now} where id = ${usageId}`;
  });
  return {};
}

// ---- 買い出しリスト ----

/** だれでも書き足せる。備品を選ぶか、自由な名前で。すでにリストにある備品は重ねない */
export async function addShopping({ sql, userId, now }: RequestContext, params: Params) {
  await inTransaction(sql, async (tx) => {
    const memberId = memberOnly(await requireInventoryUser(tx, userId));
    await lockInventory(tx);
    const itemId = typeof params['itemId'] === 'string' ? params['itemId'] : null;
    if (itemId) {
      await itemById(tx, uuidParam(params, 'itemId'));
      const [open] = await tx`
        select 1 from public.inventory_shopping where item_id = ${itemId} and bought_at is null`;
      if (open) throw new AppError('その備品は、もう買い出しリストにあります。');
      await tx`insert into public.inventory_shopping (item_id, added_by, added_at)
        values (${itemId}, ${memberId}, ${now})`;
      return;
    }
    const name = textParam(params, 'name', 60, true);
    await tx`insert into public.inventory_shopping (free_name, added_by, added_at)
      values (${name}, ${memberId}, ${now})`;
  });
  return {};
}

/**
 * 「買った」は副務と管理者だけ。記録（どれくらい・置いた場所・メモ）を残すのに加えて、登録している備品は在庫にも足す。
 * 個数の物は選んだ区画の数に足し、残量の物は選んだ区画を「ある」にし（数は聞かない）、1点物は番号を続けて振る。
 * 別の区画の「使い切った」（others: 'clear'）は残量の物だけ。登録していない物は記録だけで、在庫には入らない。
 * 記録と在庫は同じトランザクションで書く（どちらかが失敗したら両方取り消す）
 */
export async function markBought({ sql, userId, now }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  const amount = textParam(params, 'amount', PURCHASE_AMOUNT_MAX);
  const memo = noteParam(params, 'memo');
  const sectionId = typeof params['sectionId'] === 'string' ? uuidParam(params, 'sectionId') : null;
  const others = othersActionParam(params);
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [row] = await tx<{ item_id: string | null }[]>`
      select item_id from public.inventory_shopping where id = ${id} and bought_at is null`;
    if (!row) throw new AppError('すでに「買った」になっています。');
    if (sectionId) await sectionExists(tx, sectionId);
    let cleared: string[] = [];
    if (row.item_id) {
      if (!sectionId) throw new AppError('置いた場所を選んでください。');
      const item = await itemById(tx, row.item_id);
      const qty = intParam(params, 'qty', 1, 99999);
      if (item.tracking !== 'level' && qty === null)
        throw new AppError('買った数を入れてください。');
      await putStock(
        tx,
        item,
        sectionId,
        {
          itemId: item.id,
          name: item.name,
          tracking: item.tracking,
          category: '',
          unit: '',
          threshold: null,
          qty: item.tracking === 'count' ? qty : null,
          level: item.tracking === 'level' ? 'ok' : null,
          count: item.tracking === 'single' ? qty : null,
          unitNos: null,
        },
        'add',
      );
      if (item.tracking === 'level' && others === 'clear') {
        cleared = await clearOtherLevels(tx, item.id, sectionId);
      }
    }
    await tx`
      update public.inventory_shopping
      set bought_at = ${now}, bought_by = ${actor.id}, bought_amount = ${amount},
        bought_section_id = ${sectionId}, bought_memo = ${memo},
        bought_cleared_sections = ${cleared}::uuid[]
      where id = ${id}`;
    // まだ目安を下回っていれば（買った数が少なかったなど）、またリストに入る
    if (row.item_id) await autoShopping(tx, row.item_id, now);
  });
  return {};
}

// ---- 廃棄と戻す ----

/** 廃棄は副務と管理者。1点物の1つか、数の物の数か、残量の物の区画の分を、理由つきで外す。履歴は消えず、戻せる */
export async function discard({ sql, userId, now }: RequestContext, params: Params) {
  const reason = stringParam(params, 'reason') as DiscardReason;
  if (!(DISCARD_REASONS as readonly string[]).includes(reason)) {
    throw new AppError('理由を選んでください。');
  }
  const note = noteParam(params);
  const unitId = typeof params['unitId'] === 'string' ? uuidParam(params, 'unitId') : null;
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    let itemId: string;
    if (unitId) {
      const [unit] = await tx<{ item_id: string; section_id: string | null; status: string }[]>`
        select item_id, section_id, status from public.inventory_units where id = ${unitId}`;
      if (!unit || unit.status === 'discarded') throw new AppError('すでに廃棄されています。');
      const [loan] = await tx`
        select 1 from public.inventory_loans where unit_id = ${unitId} and returned_at is null`;
      if (loan) throw new AppError('貸出中です。先に返してもらってください。');
      itemId = unit.item_id;
      await tx`update public.inventory_units set status = 'discarded' where id = ${unitId}`;
      await tx`insert into public.inventory_discards
        (item_id, unit_id, section_id, reason, note, discarded_by, discarded_at)
        values (${itemId}, ${unitId}, ${unit.section_id}, ${reason}, ${note}, ${actor.id}, ${now})`;
    } else {
      itemId = uuidParam(params, 'itemId');
      const sectionId = uuidParam(params, 'sectionId');
      const item = await itemById(tx, itemId);
      if (item.tracking === 'level') {
        // 残量の物は、その区画の分をまるごと外す。そのときの残量を覚えておき、戻すときに同じ残量で戻す
        const [stock] = await tx<{ level: string | null }[]>`
          select level from public.inventory_stocks
          where item_id = ${itemId} and section_id = ${sectionId}`;
        if (!stock) throw new AppError('その区画には、この備品がありません。');
        await tx`delete from public.inventory_stocks
          where item_id = ${itemId} and section_id = ${sectionId}`;
        await tx`insert into public.inventory_discards
          (item_id, section_id, level, reason, note, discarded_by, discarded_at)
          values (${itemId}, ${sectionId}, ${stock.level ?? 'ok'}, ${reason}, ${note}, ${actor.id}, ${now})`;
      } else {
        const qty = intParam(params, 'qty', 1, 99999);
        if (qty === null) throw new AppError('数を入れてください。');
        if (item.tracking !== 'count') {
          throw new AppError('1点ずつの物は、どれかを選んで廃棄してください。');
        }
        const rows = await tx`
          update public.inventory_stocks set qty = qty - ${qty}
          where item_id = ${itemId} and section_id = ${sectionId} and qty >= ${qty} returning item_id`;
        if (rows.length === 0) throw new AppError('その区画の数が足りません。');
        await tx`insert into public.inventory_discards
          (item_id, section_id, qty, reason, note, discarded_by, discarded_at)
          values (${itemId}, ${sectionId}, ${qty}, ${reason}, ${note}, ${actor.id}, ${now})`;
      }
    }
    if (params['addToShopping'] === true) {
      const [open] = await tx`
        select 1 from public.inventory_shopping where item_id = ${itemId} and bought_at is null`;
      if (!open) {
        await tx`insert into public.inventory_shopping (item_id, added_by, added_at)
          values (${itemId}, ${actor.id}, ${now})`;
      }
    }
    const [rest] = await tx`select 1 from public.inventory_stocks where item_id = ${itemId}`;
    const [item] = await tx<{ tracking: string }[]>`
      select tracking from public.inventory_items where id = ${itemId}`;
    if (item?.tracking === 'level' && !rest) {
      // 残量の物の、最後の区画を廃棄した。どこにも残っていないので「ない」と同じに扱い、買い出しへ
      const [open] = await tx`
        select 1 from public.inventory_shopping where item_id = ${itemId} and bought_at is null`;
      if (!open) {
        await tx`insert into public.inventory_shopping (item_id, auto, added_at)
          values (${itemId}, true, ${now})`;
      }
    } else {
      await autoShopping(tx, itemId, now);
    }
  });
  return {};
}

export async function restoreDiscard({ sql, userId, now }: RequestContext, params: Params) {
  const id = uuidParam(params, 'discardId');
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [row] = await tx<
      {
        item_id: string;
        unit_id: string | null;
        section_id: string | null;
        qty: number | null;
        level: StockLevel | null;
        restored_at: Date | null;
      }[]
    >`select item_id, unit_id, section_id, qty, level, restored_at
      from public.inventory_discards where id = ${id}`;
    if (!row || row.restored_at) throw new AppError('すでに戻されています。');
    if (row.unit_id) {
      await tx`update public.inventory_units set status = 'present' where id = ${row.unit_id}`;
    } else if (row.section_id && row.level) {
      await tx`insert into public.inventory_stocks (item_id, section_id, level)
        values (${row.item_id}, ${row.section_id}, ${row.level})
        on conflict (item_id, section_id) do update set level = excluded.level`;
    } else if (row.section_id && row.qty) {
      await tx`insert into public.inventory_stocks (item_id, section_id, qty)
        values (${row.item_id}, ${row.section_id}, ${row.qty})
        on conflict (item_id, section_id) do update
          set qty = coalesce(inventory_stocks.qty, 0) + excluded.qty`;
    } else {
      throw new AppError('この廃棄は戻せません。');
    }
    await tx`update public.inventory_discards set restored_by = ${actor.id}, restored_at = ${now}
      where id = ${id}`;
  });
  return {};
}

// ---- 「壊れた」の知らせ ----

export async function reportBroken({ sql, userId, now }: RequestContext, params: Params) {
  const itemId = uuidParam(params, 'itemId');
  const unitId = typeof params['unitId'] === 'string' ? uuidParam(params, 'unitId') : null;
  const note = noteParam(params);
  await inTransaction(sql, async (tx) => {
    const memberId = memberOnly(await requireInventoryUser(tx, userId));
    await lockInventory(tx);
    await itemById(tx, itemId);
    if (unitId) {
      const [unit] = await tx`
        select 1 from public.inventory_units where id = ${unitId} and item_id = ${itemId}`;
      if (!unit) throw new AppError('その備品が見つかりません。');
    }
    await tx`insert into public.inventory_broken_reports (item_id, unit_id, member_id, note, reported_at)
      values (${itemId}, ${unitId}, ${memberId}, ${note}, ${now})`;
  });
  return {};
}

export async function markBrokenSeen({ sql, userId, now }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  await inTransaction(sql, async (tx) => {
    const actor = await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const rows = await tx`update public.inventory_broken_reports
      set seen_by = ${actor.id}, seen_at = ${now} where id = ${id} and seen_at is null returning id`;
    if (rows.length === 0) throw new AppError('すでに確認済みです。');
  });
  return {};
}

export type { Sql };
