// 備品：区画の中のカゴ・箱。箱に入れても置き場所は区画のまま。ここで書くのは、箱と、物の box_id だけ
import { BOX_KINDS, BOX_NAME_MAX, type BoxKind } from '../../../../packages/core/src/index.ts';
import { requireInventoryManager, requireStocktaker, type RequestContext } from '../context.ts';
import { inTransaction, type Sql } from '../db.ts';
import { AppError } from '../errors.ts';
import { uuidParam, type Params } from '../params.ts';
import { requireLock } from './inventory.ts';
import { lockInventory, textParam } from './inventory-store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_MAX = 1000;

/** 空でもよい id の並び */
function idList(params: Params, name: string): string[] {
  const values = params[name];
  if (values === undefined || values === null) return [];
  if (
    !Array.isArray(values) ||
    values.length > LIST_MAX ||
    !values.every((value) => typeof value === 'string' && UUID.test(value))
  ) {
    throw new AppError('入力が正しくありません。');
  }
  return [...new Set(values as string[])];
}

function kindParam(params: Params): BoxKind {
  const value = params['kind'] ?? 'box';
  const kind = BOX_KINDS.find((entry) => entry === value);
  if (!kind) throw new AppError('種類が正しくありません。');
  return kind;
}

/**
 * 箱を触れる人か確かめる。
 * 棚卸が開いているときは、数を入れるのと同じ（役職持ち＋その区画の鍵）。
 * 開いていないときは、置き場所の管理と同じ（副務と管理者）
 */
async function authorize(tx: Sql, userId: string, sectionId: string): Promise<string | null> {
  const [open] = await tx<{ id: string }[]>`
    select id from public.inventory_stocktakes where confirmed_at is null`;
  if (open) {
    const actor = await requireStocktaker(tx, userId);
    await requireLock(tx, open.id, sectionId, actor.id);
    return actor.id;
  }
  const actor = await requireInventoryManager(tx, userId);
  return actor.id;
}

type BoxRow = { id: string; section_id: string };

async function boxById(tx: Sql, boxId: string): Promise<BoxRow> {
  const [box] = await tx<BoxRow[]>`
    select id, section_id from public.inventory_boxes where id = ${boxId}`;
  if (!box) throw new AppError('このカゴ・箱は見つかりません。');
  return box;
}

async function sectionExists(tx: Sql, sectionId: string): Promise<void> {
  const [section] = await tx`select 1 from public.inventory_sections where id = ${sectionId}`;
  if (!section) throw new AppError('この区画は見つかりません。');
}

async function createBox(
  tx: Sql,
  sectionId: string,
  name: string,
  kind: BoxKind,
  memberId: string | null,
): Promise<string> {
  const [same] = await tx`
    select 1 from public.inventory_boxes where section_id = ${sectionId} and name = ${name}`;
  if (same) throw new AppError('この区画には同じ名前の箱があります。');
  const [created] = await tx<{ id: string }[]>`
    insert into public.inventory_boxes (section_id, name, kind, sort, created_by)
    values (${sectionId}, ${name}, ${kind},
      (select coalesce(max(sort), 0) + 1 from public.inventory_boxes where section_id = ${sectionId}),
      ${memberId})
    returning id`;
  if (!created) throw new AppError('作れませんでした。');
  return created.id;
}

/** 区画の中に箱を作る */
export async function addBox({ sql, userId }: RequestContext, params: Params) {
  const sectionId = uuidParam(params, 'sectionId');
  const name = textParam(params, 'name', BOX_NAME_MAX, true);
  const kind = kindParam(params);
  return inTransaction(sql, async (tx) => {
    const memberId = await authorize(tx, userId, sectionId);
    await lockInventory(tx);
    await sectionExists(tx, sectionId);
    return { boxId: await createBox(tx, sectionId, name, kind, memberId) };
  });
}

/** 選んだ物を箱に入れる（箱を渡すか、区画と名前で新しく作る）。同じ区画の物だけ。別の箱にあれば移す */
export async function putInBox({ sql, userId }: RequestContext, params: Params) {
  const unitIds = idList(params, 'unitIds');
  const stockItemIds = idList(params, 'stockItemIds');
  if (unitIds.length + stockItemIds.length === 0) throw new AppError('入れる物を選んでください。');
  const given = typeof params['boxId'] === 'string' ? uuidParam(params, 'boxId') : null;
  return inTransaction(sql, async (tx) => {
    // 箱の区画を先に知る（箱を渡さないときは、渡された区画）
    const sectionId = given
      ? (await boxById(tx, given)).section_id
      : uuidParam(params, 'sectionId');
    const memberId = await authorize(tx, userId, sectionId);
    await lockInventory(tx);
    let boxId = given;
    if (!boxId) {
      await sectionExists(tx, sectionId);
      boxId = await createBox(
        tx,
        sectionId,
        textParam(params, 'name', BOX_NAME_MAX, true),
        kindParam(params),
        memberId,
      );
    }
    if (unitIds.length > 0) {
      const found = await tx<{ id: string }[]>`
        select id from public.inventory_units
        where id = any(${unitIds}::uuid[]) and section_id = ${sectionId} and status = 'present'`;
      if (found.length !== unitIds.length) {
        throw new AppError('この区画にない物が含まれています。');
      }
      await tx`update public.inventory_units set box_id = ${boxId}
        where id = any(${unitIds}::uuid[]) and box_id is distinct from ${boxId}`;
    }
    if (stockItemIds.length > 0) {
      const found = await tx<{ item_id: string }[]>`
        select item_id from public.inventory_stocks
        where item_id = any(${stockItemIds}::uuid[]) and section_id = ${sectionId}`;
      if (found.length !== stockItemIds.length) {
        throw new AppError('この区画にない物が含まれています。');
      }
      await tx`update public.inventory_stocks set box_id = ${boxId}
        where item_id = any(${stockItemIds}::uuid[]) and section_id = ${sectionId}
          and box_id is distinct from ${boxId}`;
    }
    return { boxId };
  });
}

/** 箱から出す（区画はそのまま） */
export async function takeFromBox({ sql, userId }: RequestContext, params: Params) {
  const boxId = uuidParam(params, 'boxId');
  const unitIds = idList(params, 'unitIds');
  const stockItemIds = idList(params, 'stockItemIds');
  return inTransaction(sql, async (tx) => {
    const box = await boxById(tx, boxId);
    await authorize(tx, userId, box.section_id);
    await lockInventory(tx);
    if (unitIds.length > 0) {
      await tx`update public.inventory_units set box_id = null
        where id = any(${unitIds}::uuid[]) and box_id = ${boxId}`;
    }
    if (stockItemIds.length > 0) {
      await tx`update public.inventory_stocks set box_id = null
        where item_id = any(${stockItemIds}::uuid[]) and section_id = ${box.section_id}
          and box_id = ${boxId}`;
    }
    return {};
  });
}

/** 名前と種類を変える */
export async function renameBox({ sql, userId }: RequestContext, params: Params) {
  const boxId = uuidParam(params, 'boxId');
  const name = textParam(params, 'name', BOX_NAME_MAX, true);
  const kind = kindParam(params);
  return inTransaction(sql, async (tx) => {
    const box = await boxById(tx, boxId);
    await authorize(tx, userId, box.section_id);
    await lockInventory(tx);
    const [same] = await tx`
      select 1 from public.inventory_boxes
      where section_id = ${box.section_id} and name = ${name} and id <> ${boxId}`;
    if (same) throw new AppError('この区画には同じ名前の箱があります。');
    await tx`update public.inventory_boxes set name = ${name}, kind = ${kind} where id = ${boxId}`;
    return {};
  });
}

/** 箱を消す。中身は区画に戻る（備品も記録も消えない） */
export async function removeBox({ sql, userId }: RequestContext, params: Params) {
  const boxId = uuidParam(params, 'boxId');
  return inTransaction(sql, async (tx) => {
    const box = await boxById(tx, boxId);
    await authorize(tx, userId, box.section_id);
    await lockInventory(tx);
    await tx`delete from public.inventory_boxes where id = ${boxId}`;
    return {};
  });
}
