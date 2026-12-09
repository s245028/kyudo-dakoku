// 棚卸の区画の中の直し：備品を消す・数え方を変える（鍵を持っている人だけ。済の区画も、鍵を取れば直せる）
import { ITEM_UNIT_MAX, sectionPath } from '../../../../packages/core/src/index.ts';
import { requireInventoryManager, requireStocktaker, type RequestContext } from '../context.ts';
import { inTransaction, type Sql } from '../db.ts';
import { AppError } from '../errors.ts';
import { stringParam, uuidParam, type Params } from '../params.ts';
import { openStocktakeId, requireLock } from './inventory.ts';
import { intParam, itemById, lockInventory, trackingOf } from './inventory-store.ts';

/** 区画に入れた備品を取り消す。1点物は no を渡せば、その1つだけ。作ったばかり（仮）で、どこにも残らない備品は、備品ごと消す */
export async function removeSectionStock({ sql, userId }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  const itemId = uuidParam(params, 'itemId');
  const no = intParam(params, 'no', 1, 99);
  await inTransaction(sql, async (tx) => {
    const actor = await requireStocktaker(tx, userId);
    await lockInventory(tx);
    const stocktakeId = await openStocktakeId(tx);
    await requireLock(tx, stocktakeId, sectionId, actor.id);
    const item = await itemById(tx, itemId);
    if (item.tracking === 'single') {
      const units = await tx<{ id: string; no: number }[]>`
        select u.id, u.no from public.inventory_units u
        where u.item_id = ${itemId} and u.section_id = ${sectionId} and u.status = 'present'
          and (${no}::int is null or u.no = ${no})
          and not exists (select 1 from public.inventory_loans l
            where l.unit_id = u.id and l.returned_at is null)`;
      for (const unit of units) {
        const [history] = await tx`select 1 from public.inventory_loans where unit_id = ${unit.id}`;
        if (item.status === 'provisional' && !history) {
          await tx`delete from public.inventory_units where id = ${unit.id}`;
        } else {
          await tx`update public.inventory_units set status = 'missing', section_id = null
            where id = ${unit.id}`;
        }
      }
    } else {
      await tx`delete from public.inventory_stocks
        where item_id = ${itemId} and section_id = ${sectionId}`;
    }
    await dropIfEmpty(tx, itemId, item.status);
  });
  return {};
}

/** 作ったばかり（仮）の備品が、どこにも残っていなければ、備品ごと消す */
async function dropIfEmpty(tx: Sql, itemId: string, status: string) {
  if (status !== 'provisional') return;
  const [left] = await tx`
    select 1 from public.inventory_units where item_id = ${itemId}
    union all select 1 from public.inventory_stocks where item_id = ${itemId}
    union all select 1 from public.inventory_usage where item_id = ${itemId}`;
  if (!left) await tx`delete from public.inventory_items where id = ${itemId}`;
}

/** 数え方を変える（1点物／個数／残量）。作ったばかり（仮）で、この区画にしか入っていない備品だけ。いまの数を引き継ぐ */
export async function retrackSectionStock({ sql, userId }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  const itemId = uuidParam(params, 'itemId');
  const tracking = trackingOf(stringParam(params, 'tracking'));
  const unit = stringParam(params, 'unit');
  await inTransaction(sql, async (tx) => {
    const actor = await requireStocktaker(tx, userId);
    await lockInventory(tx);
    const stocktakeId = await openStocktakeId(tx);
    await requireLock(tx, stocktakeId, sectionId, actor.id);
    const item = await itemById(tx, itemId);
    if (item.tracking === tracking) return;
    if (item.status !== 'provisional') {
      throw new AppError('確定した備品の数え方は変えられません。');
    }
    const [elsewhere] = await tx`
      select 1 from public.inventory_units
        where item_id = ${itemId} and section_id is distinct from ${sectionId}
          and status <> 'discarded'
      union all select 1 from public.inventory_stocks
        where item_id = ${itemId} and section_id <> ${sectionId}
      union all select 1 from public.inventory_usage where item_id = ${itemId}
      union all select 1 from public.inventory_loans l
        join public.inventory_units u on u.id = l.unit_id where u.item_id = ${itemId}`;
    if (elsewhere) {
      throw new AppError(
        'ほかの区画にも入っている（または使われた）ので、数え方は変えられません。',
      );
    }
    const [units] = await tx<{ n: number }[]>`
      select count(*)::int as n from public.inventory_units
      where item_id = ${itemId} and section_id = ${sectionId} and status = 'present'`;
    const [stock] = await tx<{ qty: number | null }[]>`
      select qty from public.inventory_stocks where item_id = ${itemId} and section_id = ${sectionId}`;
    const amount = item.tracking === 'single' ? (units?.n ?? 0) : (stock?.qty ?? 1);
    await tx`delete from public.inventory_units where item_id = ${itemId}`;
    await tx`delete from public.inventory_stocks where item_id = ${itemId}`;
    if (tracking === 'single') {
      for (let no = 1; no <= Math.min(amount, 99); no += 1) {
        await tx`insert into public.inventory_units (item_id, no, section_id)
          values (${itemId}, ${no}, ${sectionId})`;
      }
    } else if (tracking === 'count') {
      await tx`insert into public.inventory_stocks (item_id, section_id, qty)
        values (${itemId}, ${sectionId}, ${amount})`;
    } else {
      await tx`insert into public.inventory_stocks (item_id, section_id, level)
        values (${itemId}, ${sectionId}, 'ok')`;
    }
    await tx`update public.inventory_items set tracking = ${tracking}, unit = ${unit.slice(0, ITEM_UNIT_MAX)},
      threshold = null where id = ${itemId}`;
  });
  return {};
}

/** 置き場所か棚を消す（その中の区画ごと）。中に備品があるとき、棚卸で鍵のかかった区画があるときは消せない */
export async function removeLayout({ sql, userId }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  const kind = stringParam(params, 'kind');
  if (kind !== 'place' && kind !== 'shelf') throw new AppError('指定が正しくありません。');
  await inTransaction(sql, async (tx) => {
    await requireInventoryManager(tx, userId);
    await lockInventory(tx);
    const target =
      kind === 'place'
        ? await tx`select id from public.inventory_places where id = ${id}`
        : await tx`select id from public.inventory_shelves where id = ${id}`;
    if (target.length === 0) throw new AppError('見つかりません。画面を開き直してください。');
    const sections = (
      kind === 'place'
        ? await tx<
            { id: string }[]
          >`select id from public.inventory_sections where place_id = ${id}`
        : await tx<
            { id: string }[]
          >`select id from public.inventory_sections where shelf_id = ${id}`
    ).map((row) => row.id);
    if (sections.length > 0) {
      const [locked] = await tx`
        select 1 from public.inventory_section_work w
        join public.inventory_stocktakes t on t.id = w.stocktake_id and t.confirmed_at is null
        where w.section_id in ${tx(sections)} and w.locked_by is not null`;
      if (locked) throw new AppError('棚卸で作業中の区画があるので、いまは消せません。');
      const inside = await tx<{ place: string; shelf: string | null; no: number; n: number }[]>`
        select p.name as place, sh.name as shelf, c.no, count(distinct x.item_id)::int as n
        from public.inventory_sections c
        join public.inventory_places p on p.id = c.place_id
        left join public.inventory_shelves sh on sh.id = c.shelf_id
        join (
          select section_id, item_id from public.inventory_units where status = 'present'
          union select section_id, item_id from public.inventory_stocks
        ) x on x.section_id = c.id
        where c.id in ${tx(sections)}
        group by p.name, sh.name, c.no, p.sort, sh.sort order by p.sort, sh.sort nulls first, c.no`;
      if (inside.length > 0) {
        const where = inside
          .map((row) => `${sectionPath(row.place, row.shelf, row.no)}に${row.n}品`)
          .join('、');
        throw new AppError(
          `中に備品があります。中の備品を移してから消してください。残っているのは、${where}です。`,
        );
      }
    }
    if (kind === 'place') await tx`delete from public.inventory_places where id = ${id}`;
    else await tx`delete from public.inventory_shelves where id = ${id}`;
  });
  return {};
}
