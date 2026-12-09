// 備品：「よく使う消耗品」の並びの保存と、備品の登録を消す（副務と管理者だけ）
import {
  FREQUENT_ITEM_COUNT,
  FREQUENT_MODES,
  type FrequentMode,
} from '../../../../packages/core/src/index.ts';
import { requireInventoryManager, type RequestContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { AppError } from '../errors.ts';
import { stringParam, uuidParam, type Params } from '../params.ts';
import { lockInventory } from './inventory-store.ts';

/** 並び（選んだ順の備品 id）とモードを、一度に保存する。選べるのは1点物以外の最大6つ */
export async function saveFrequent({ sql, userId }: RequestContext, params: Params) {
  const mode = stringParam(params, 'mode') as FrequentMode;
  if (!(FREQUENT_MODES as readonly string[]).includes(mode)) {
    throw new AppError('並び方が正しくありません。');
  }
  const raw = params['ids'];
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === 'string')) {
    throw new AppError('備品の指定が正しくありません。');
  }
  const ids = raw;
  if (ids.length > FREQUENT_ITEM_COUNT) {
    throw new AppError(`よく使う消耗品は${FREQUENT_ITEM_COUNT}つまでです。`);
  }
  if (new Set(ids).size !== ids.length) throw new AppError('同じ備品が重なっています。');
  ids.forEach((_, index) => uuidParam({ id: ids[index] }, 'id'));
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    if (ids.length > 0) {
      const found = await tx<{ id: string }[]>`
        select id from public.inventory_items
        where id = any(${ids}::uuid[]) and merged_into is null and tracking <> 'single'`;
      if (found.length !== ids.length) {
        throw new AppError('1点ずつの物や、なくなった備品は選べません。画面を開き直してください。');
      }
    }
    // 順位の重なりを避けるため、いったん全部外してから付ける
    await tx`update public.inventory_items set frequent_rank = null where frequent_rank is not null`;
    for (const [index, id] of ids.entries()) {
      await tx`update public.inventory_items set frequent_rank = ${index + 1} where id = ${id}`;
    }
    await tx`update public.inventory_settings set frequent_mode = ${mode}`;
  });
  return {};
}

/** 「まだ手動で」：いまの過去90日の報告の件数を覚える。そこからさらにたまるまで知らせない */
export async function snoozeFrequent({ sql, userId }: RequestContext) {
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    await tx`
      update public.inventory_settings set frequent_snooze_count = (
        select count(*)::int from public.inventory_usage
        where canceled_at is null and used_at > now() - interval '90 days')`;
  });
  return {};
}

/**
 * 備品の登録を消す。記録が何もない物（打ち間違いで作った物など）だけ。
 * 在庫（0個・「ない」だけは数えない）・1点物・使った報告・貸出・廃棄・買い出し・壊れた知らせのどれかがあれば断る。
 * 棚卸の鍵がかかった区画に入っている物も断る
 */
export async function deleteItem({ sql, userId }: RequestContext, params: Params) {
  const itemId = uuidParam(params, 'itemId');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const [item] = await tx`
      select 1 from public.inventory_items where id = ${itemId} and merged_into is null`;
    if (!item) throw new AppError('その備品が見つかりません。画面を開き直してください。');
    const [locked] = await tx`
      select 1 from public.inventory_stocks k
      join public.inventory_section_work w on w.section_id = k.section_id and w.locked_by is not null
      join public.inventory_stocktakes t on t.id = w.stocktake_id and t.confirmed_at is null
      where k.item_id = ${itemId}`;
    if (locked)
      throw new AppError('棚卸で作業中の区画に入っています。作業が終わってからにしてください。');
    const [held] = await tx`
      select 1 from public.inventory_stocks
        where item_id = ${itemId} and (coalesce(qty, 0) > 0 or level in ('ok', 'low'))
      union all select 1 from public.inventory_units where item_id = ${itemId}
      union all select 1 from public.inventory_usage where item_id = ${itemId}
      union all select 1 from public.inventory_discards where item_id = ${itemId}
      union all select 1 from public.inventory_shopping where item_id = ${itemId}
      union all select 1 from public.inventory_broken_reports where item_id = ${itemId}
      union all select 1 from public.inventory_items where merged_into = ${itemId}
      limit 1`;
    if (held) throw new AppError('在庫や記録がある物は消せません。廃棄を使ってください。');
    await tx`delete from public.inventory_items where id = ${itemId}`;
  });
  return {};
}
