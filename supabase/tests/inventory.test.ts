import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { STOCKTAKE_LOCK_IDLE_MINUTES } from '../../packages/core/src/index.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();

type Person = { device: Device; id: string };
let vice: Person; // 副務（管理できる）
let treasurer: Person; // 役職持ち（棚卸できる）
let second: Person; // 別の役職持ち
let member: Person; // ただの部員
let pending: Person; // 承認前
let placeId = '';
let sections: string[] = [];

async function person(overrides: Parameters<typeof insertMember>[1]): Promise<Person> {
  const device = await signInDevice();
  const { id } = await insertMember(sql, { auth_user_id: device.userId, ...overrides });
  return { device, id };
}

const act = (who: Person, name: string, params: object = {}) =>
  runAction({ sql, userId: who.device.userId, now: new Date() }, name, params as never);
const ok = async (who: Person, name: string, params: object = {}) => {
  const result = await act(who, name, params);
  expect(result, `${name} ${JSON.stringify(result)}`).toMatchObject({ ok: true });
};
const refused = async (who: Person, name: string, params: object = {}) =>
  expect(await act(who, name, params)).toMatchObject({ ok: false });

type Snapshot = {
  items: { id: string; name: string; status: string; tracking: string }[];
  units: {
    id: string;
    itemId: string;
    no: number;
    sectionId: string | null;
    status: string;
    loan: unknown;
  }[];
  stocks: { itemId: string; sectionId: string; qty: number | null; level: string | null }[];
  shopping: { itemId: string | null; name: string; boughtAt: string | null; auto: boolean }[];
  work: { sectionId: string; lockedBy: string | null; doneAt: string | null }[];
  sections: { id: string; no: number }[];
  myUsage: { id: string; canceledAt: string | null }[];
  discards: { id: string; restoredAt: string | null }[];
  hasConfirmed: boolean;
};
const snapshot = async (who: Person) =>
  (await who.device.client.rpc('inventory_snapshot')).data as Snapshot | null;
const itemNamed = async (name: string) =>
  (await snapshot(vice))!.items.find((item) => item.name === name)!;

beforeEach(async () => {
  await clearRecords(sql);
  vice = await person({ role: 'vice' });
  treasurer = await person({ role: 'treasurer' });
  second = await person({ role: 'chief_manager' });
  member = await person({});
  pending = await person({ approved: false });
  await ok(vice, 'inventory-place-add', { name: '男子部室', hasShelves: true });
  const [place] = await sql<{ id: string }[]>`select id from public.inventory_places`;
  placeId = place!.id;
  await ok(vice, 'inventory-shelf-add', { placeId, name: '棚A', rows: 2, cols: 3 });
  sections = (
    await sql<{ id: string }[]>`select id from public.inventory_sections order by no`
  ).map((row) => row.id);
});
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

/** 棚卸を始めて、区画に備品を入れ、全部済にして確定する */
async function confirmedStocktake() {
  await ok(vice, 'inventory-stocktake-start');
  for (const [index, sectionId] of sections.entries()) {
    await ok(treasurer, 'inventory-lock', { sectionId });
    if (index === 0) {
      await ok(treasurer, 'inventory-stock-set', {
        sectionId,
        entries: [
          { name: '弦', tracking: 'count', qty: 6, threshold: 5, unit: '本' },
          { name: 'ゆがけ', tracking: 'single', count: 2 },
          { name: 'ぎり粉', tracking: 'level', level: 'ok' },
        ],
      });
    }
    await ok(treasurer, 'inventory-done', { sectionId });
  }
  await ok(vice, 'inventory-stocktake-confirm');
}

describe('表を守る（RLS）', () => {
  it('部員は表を直接読み書きできない。読めるのは承認済みの部員だけ、関数を通して', async () => {
    const direct = await member.device.client.from('inventory_items').select('id');
    expect(direct.data ?? []).toHaveLength(0);
    const insert = await member.device.client
      .from('inventory_items')
      .insert({ name: 'x', tracking: 'count' });
    expect(insert.error).not.toBeNull();

    expect(await snapshot(member)).not.toBeNull();
    expect(await snapshot(pending)).toBeNull();
    expect((await member.device.client.rpc('inventory_usage_summary')).data).toBeNull();
    expect((await vice.device.client.rpc('inventory_usage_summary')).data).not.toBeNull();
  });
});

describe('置き場所と区画', () => {
  it('副務が棚（2段×3列）を作ると、上段の左から 1〜6 の区画ができる。部員はできない', async () => {
    expect((await snapshot(member))!.sections.map((section) => section.no)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    await refused(member, 'inventory-place-add', { name: '倉庫' });
    await refused(treasurer, 'inventory-shelf-add', { placeId, name: '棚B', rows: 1, cols: 1 });
    await ok(vice, 'inventory-place-add', { name: '倉庫', hasShelves: false });
    expect(await sql`select 1 from public.inventory_sections`).toHaveLength(7);
  });
});

describe('棚卸', () => {
  it('部員は棚卸に入れない。役職持ちは区画の鍵を取れ、ほかの人は15分すぎないと代われない', async () => {
    await ok(vice, 'inventory-stocktake-start');
    const sectionId = sections[0]!;
    await refused(member, 'inventory-lock', { sectionId });
    await refused(pending, 'inventory-lock', { sectionId });
    await ok(treasurer, 'inventory-lock', { sectionId });
    await refused(second, 'inventory-lock', { sectionId });
    await refused(second, 'inventory-lock', { sectionId, takeOver: true });

    await sql`update public.inventory_section_work
      set active_at = now() - ${`${STOCKTAKE_LOCK_IDLE_MINUTES + 1} minutes`}::interval`;
    await refused(second, 'inventory-lock', { sectionId });
    await ok(second, 'inventory-lock', { sectionId, takeOver: true });
    // 代わられた人は、もう書けない
    await refused(treasurer, 'inventory-stock-set', {
      sectionId,
      entries: [{ name: '矢', tracking: 'count', qty: 1 }],
    });
  });

  it('始める・確定するのは副務と管理者だけ', async () => {
    await refused(treasurer, 'inventory-stocktake-start');
    await ok(vice, 'inventory-stocktake-start');
    await refused(vice, 'inventory-stocktake-start');
    await refused(treasurer, 'inventory-stocktake-confirm');
    // 済でない区画があると、そのままでは確定できない
    await refused(vice, 'inventory-stocktake-confirm');
    await ok(vice, 'inventory-stocktake-confirm', { force: true });
  });

  it('鍵を持たない人は数を入れられない。入れた備品は仮で、同じ名前（ゆれ）はつながり、1点物は①②③と振られる', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await refused(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: '弦', tracking: 'count', qty: 1 }],
    });
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [
        { name: 'ゆがけ', tracking: 'single', count: 2 },
        { name: '弦', tracking: 'count', qty: 3 },
      ],
    });
    await ok(treasurer, 'inventory-done', { sectionId: sections[0] });
    await ok(second, 'inventory-lock', { sectionId: sections[1] });
    await ok(second, 'inventory-stock-set', {
      sectionId: sections[1],
      entries: [
        { name: 'ユガケ ', tracking: 'single', count: 1 },
        { name: ' 弦', tracking: 'count', qty: 4 },
      ],
    });

    const data = (await snapshot(member))!;
    expect(data.items.map((item) => item.status)).toEqual(['provisional', 'provisional']);
    expect(data.items).toHaveLength(2);
    expect(data.units.map((unit) => unit.no)).toEqual([1, 2, 3]);
    expect(data.stocks.map((stock) => stock.qty).sort()).toEqual([3, 4]);
    expect(data.work.filter((entry) => entry.doneAt)).toHaveLength(1);
  });

  it('1点物は番号ごとに「あった／ない」を選べる。ない番号は見つからないになり、新しい番号は足される', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: 'やかん', tracking: 'single', unitNos: [1, 2, 3] }],
    });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [
        {
          itemId: (await itemNamed('やかん')).id,
          name: 'やかん',
          tracking: 'single',
          unitNos: [1, 3, 4],
        },
      ],
    });
    const units = (await snapshot(member))!.units.map((unit) => [unit.no, unit.status]);
    expect(units).toEqual([
      [1, 'present'],
      [2, 'missing'],
      [3, 'present'],
      [4, 'present'],
    ]);
  });

  it('棚卸を始めた時点の在庫が「前回の数」として残り、確定すると読めなくなる', async () => {
    await confirmedStocktake();
    await ok(vice, 'inventory-stocktake-start');
    const baseline = (await member.device.client.rpc('inventory_baseline')).data as {
      stocks: { qty: number | null }[];
      units: { no: number }[];
    };
    expect(baseline.stocks.map((stock) => stock.qty).sort()).toEqual([6, null]);
    expect(baseline.units.map((unit) => unit.no)).toEqual([1, 2]);
    expect((await pending.device.client.rpc('inventory_baseline')).data).toBeNull();
  });

  it('確定すると、仮の備品は確定になる', async () => {
    await confirmedStocktake();
    const data = (await snapshot(member))!;
    expect(data.hasConfirmed).toBe(true);
    expect(data.items.every((item) => item.status === 'confirmed')).toBe(true);
  });
});

describe('確定後に備品を足す', () => {
  it('確定前は断られる。確定後は部員が足せて、同じ名前なら数がつながる', async () => {
    await refused(member, 'inventory-add-item', {
      sectionId: sections[0],
      reason: 'found',
      entry: { name: '弦', tracking: 'count', qty: 1 },
    });
    await confirmedStocktake();
    await ok(member, 'inventory-add-item', {
      sectionId: sections[0],
      reason: 'bought',
      entry: { name: '弦', tracking: 'count', qty: 4 },
    });
    await ok(member, 'inventory-add-item', {
      sectionId: sections[2],
      reason: 'found',
      entry: { name: 'ゆがけ', tracking: 'single', count: 1 },
    });
    await refused(member, 'inventory-add-item', {
      sectionId: sections[2],
      reason: 'stocktake',
      entry: { name: '矢', tracking: 'count', qty: 1 },
    });
    const data = (await snapshot(member))!;
    const string = await itemNamed('弦');
    expect(data.stocks.find((stock) => stock.itemId === string.id)?.qty).toBe(10);
    expect(data.units.map((unit) => unit.no)).toEqual([1, 2, 3]);
    expect(await sql`select 1 from public.inventory_shopping`).toHaveLength(0);
  });
});

describe('貸出と返却', () => {
  it('借りられるのは1つの1点を1人だけ。返せるのは本人か副務', async () => {
    await confirmedStocktake();
    const unit = (await snapshot(member))!.units[0]!;
    await ok(member, 'inventory-loan', { unitId: (await unitIds())[0], dueOn: null });
    await refused(treasurer, 'inventory-loan', { unitId: (await unitIds())[0], dueOn: null });
    await refused(pending, 'inventory-loan', { unitId: (await unitIds())[1], dueOn: null });
    const loan = (await snapshot(member))!.units.find((entry) => entry.loan)!;
    expect(unit).toBeDefined();
    const loanId = (loan.loan as { id: string }).id;
    await refused(treasurer, 'inventory-return', { loanId });
    await ok(member, 'inventory-return', { loanId });
    await refused(member, 'inventory-return', { loanId });
    // 履歴は残る
    expect(await sql`select 1 from public.inventory_loans`).toHaveLength(1);
    await ok(treasurer, 'inventory-loan', { unitId: (await unitIds())[0], dueOn: '2099-01-01' });
    const second = (await snapshot(vice))!.units.find((entry) => entry.loan)!;
    await ok(vice, 'inventory-return', { loanId: (second.loan as { id: string }).id });
    await refused(member, 'inventory-loan', { unitId: (await unitIds())[0], dueOn: '2000-01-01' });
  });
});

async function unitIds() {
  return (await sql<{ id: string }[]>`select id from public.inventory_units order by no`).map(
    (row) => row.id,
  );
}

describe('使った報告', () => {
  it('数の多い区画からへらし、0 未満にならない。目安を下回ると買い出しに自動で入り、重ならない', async () => {
    await confirmedStocktake();
    await ok(vice, 'inventory-add-item', {
      sectionId: sections[1],
      reason: 'found',
      entry: { name: '弦', tracking: 'count', qty: 2 },
    });
    const string = await itemNamed('弦');
    await ok(member, 'inventory-use', { itemId: string.id, qty: 4 });
    const stocks = () =>
      sql<{ section_id: string; qty: number }[]>`
        select section_id, qty from public.inventory_stocks where item_id = ${string.id}`;
    expect((await stocks()).find((row) => row.section_id === sections[0])?.qty).toBe(2);
    // 合計 8 → 4 は目安 5 を下回る（8 のままなら入らない）
    expect((await snapshot(member))!.shopping).toHaveLength(1);
    expect((await snapshot(member))!.shopping[0]).toMatchObject({ name: '弦', auto: true });
    await ok(member, 'inventory-use', { itemId: string.id, qty: 99 });
    expect((await stocks()).map((row) => row.qty)).toEqual([0, 0]);
    expect(await sql`select 1 from public.inventory_shopping`).toHaveLength(1);
  });

  it('残量は段階を下げ、少ないで買い出しに入る。1点物には報告できない', async () => {
    await confirmedStocktake();
    const powder = await itemNamed('ぎり粉');
    await ok(member, 'inventory-use', { itemId: powder.id, level: 'low' });
    expect(
      (await snapshot(member))!.stocks.find((stock) => stock.itemId === powder.id)?.level,
    ).toBe('low');
    expect((await snapshot(member))!.shopping.map((entry) => entry.name)).toEqual(['ぎり粉']);
    await refused(member, 'inventory-use', { itemId: (await itemNamed('ゆがけ')).id, qty: 1 });
    await refused(pending, 'inventory-use', { itemId: powder.id, level: 'out' });
  });

  it('残量の物が2つの区画にあっても、「残り少ない」で一覧は「少ない」になり、取り消すと戻る', async () => {
    await confirmedStocktake();
    const powder = await itemNamed('ぎり粉');
    await sql`insert into public.inventory_stocks (item_id, section_id, level)
      values (${powder.id}, ${sections[1]!}, 'ok')`;
    await ok(member, 'inventory-use', { itemId: powder.id, level: 'low' });
    const levels = () =>
      sql<{ level: string }[]>`select level from public.inventory_stocks
        where item_id = ${powder.id} order by section_id`;
    expect((await levels()).map((row) => row.level)).toEqual(['low', 'low']);
    const [usage] = (await snapshot(member))!.myUsage;
    await ok(member, 'inventory-use-cancel', { usageId: usage!.id });
    expect((await levels()).map((row) => row.level)).toEqual(['ok', 'ok']);
  });

  it('貸出の動きは承認済みの部員が読める。承認前は読めない', async () => {
    await confirmedStocktake();
    const unit = (await snapshot(member))!.units[0]!;
    await ok(member, 'inventory-loan', { unitId: unit.id, dueOn: null });
    const log = (await second.device.client.rpc('inventory_loan_log')).data as {
      unitNo: number;
      returnedAt: string | null;
    }[];
    expect(log).toHaveLength(1);
    expect(log[0]!.returnedAt).toBeNull();
    expect((await pending.device.client.rpc('inventory_loan_log')).data).toBeNull();
  });

  it('取り消せるのは、その日のうちの、本人だけ。在庫は戻る', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    await ok(member, 'inventory-use', { itemId: string.id, qty: 1 });
    const usage = (await snapshot(member))!.myUsage[0]!;
    await refused(treasurer, 'inventory-use-cancel', { usageId: usage.id });
    await ok(member, 'inventory-use-cancel', { usageId: usage.id });
    await refused(member, 'inventory-use-cancel', { usageId: usage.id });
    const [stock] = await sql<{ qty: number }[]>`
      select qty from public.inventory_stocks where item_id = ${string.id}`;
    expect(stock?.qty).toBe(6);

    await ok(member, 'inventory-use', { itemId: string.id, qty: 1 });
    await sql`update public.inventory_usage set practice_date = practice_date - 1
      where canceled_at is null`;
    const old = (await snapshot(member))!.myUsage.find((entry) => !entry.canceledAt)!;
    await refused(member, 'inventory-use-cancel', { usageId: old.id });
  });
});

describe('買い出しリスト', () => {
  it('だれでも書き足せる。「買った」は副務だけで、記録は残る', async () => {
    await confirmedStocktake();
    await ok(member, 'inventory-shopping-add', { name: 'ガムテープ' });
    await refused(pending, 'inventory-shopping-add', { name: 'x' });
    const string = await itemNamed('弦');
    await ok(member, 'inventory-shopping-add', { itemId: string.id });
    await refused(member, 'inventory-shopping-add', { itemId: string.id });
    const [entry] = (await snapshot(member))!.shopping.filter((row) => row.name === 'ガムテープ');
    const id = (entry as unknown as { id: string }).id;
    await refused(member, 'inventory-bought', { id, amount: '2' });
    await refused(treasurer, 'inventory-bought', { id, amount: '2' });
    await ok(vice, 'inventory-bought', {
      id,
      amount: '大袋',
      sectionId: sections[0],
      memo: 'ホームセンター',
    });
    await refused(vice, 'inventory-bought', { id, amount: '1' });
    const bought = (await snapshot(member))!.shopping.find((row) => row.name === 'ガムテープ');
    expect(bought?.boughtAt).not.toBeNull();
  });
});

describe('廃棄と戻す', () => {
  it('副務だけが廃棄できる。貸出中は断られ、戻すと元に戻る', async () => {
    await confirmedStocktake();
    const [first, second] = await unitIds();
    await refused(member, 'inventory-discard', { unitId: first, reason: 'broken' });
    await refused(treasurer, 'inventory-discard', { unitId: first, reason: 'broken' });
    await ok(member, 'inventory-loan', { unitId: second, dueOn: null });
    await refused(vice, 'inventory-discard', { unitId: second, reason: 'broken' });
    await refused(vice, 'inventory-discard', { unitId: first, reason: 'nothing' });
    await ok(vice, 'inventory-discard', {
      unitId: first,
      reason: 'worn',
      note: '割れた',
      addToShopping: true,
    });
    let data = (await snapshot(member))!;
    expect(data.units.map((unit) => unit.status)).toEqual(['present']);
    expect(data.discards).toHaveLength(1);
    expect(data.shopping.map((entry) => entry.name)).toContain('ゆがけ');

    await refused(member, 'inventory-restore', { discardId: data.discards[0]!.id });
    await ok(vice, 'inventory-restore', { discardId: data.discards[0]!.id });
    await refused(vice, 'inventory-restore', { discardId: data.discards[0]!.id });
    data = (await snapshot(member))!;
    expect(data.units).toHaveLength(2);
    expect(data.discards[0]?.restoredAt).not.toBeNull();
  });

  it('数の物は数で廃棄し、足りない数は断る。戻すと数が戻る', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    await refused(vice, 'inventory-discard', {
      itemId: string.id,
      sectionId: sections[0],
      qty: 7,
      reason: 'lost',
    });
    await ok(vice, 'inventory-discard', {
      itemId: string.id,
      sectionId: sections[0],
      qty: 2,
      reason: 'lost',
    });
    const [discarded] = (await snapshot(vice))!.discards;
    await ok(vice, 'inventory-restore', { discardId: discarded!.id });
    const [stock] = await sql<{ qty: number }[]>`
      select qty from public.inventory_stocks where item_id = ${string.id}`;
    expect(stock?.qty).toBe(6);
  });
});

describe('「壊れた」の知らせ', () => {
  it('部員が知らせ、副務が確認済みにする', async () => {
    await confirmedStocktake();
    const glove = await itemNamed('ゆがけ');
    await ok(member, 'inventory-broken', {
      itemId: glove.id,
      unitId: (await unitIds())[0],
      note: '縫い目',
    });
    await refused(pending, 'inventory-broken', { itemId: glove.id });
    const [report] = (await snapshot(vice))!.discards as never as { id: string }[];
    expect(report).toBeUndefined();
    const [row] = await sql<{ id: string }[]>`select id from public.inventory_broken_reports`;
    await refused(member, 'inventory-broken-seen', { id: row!.id });
    await ok(vice, 'inventory-broken-seen', { id: row!.id });
  });
});

describe('名前のゆれをまとめる', () => {
  it('1点物の番号はつづきに振り直され、数は合計される。副務だけ', async () => {
    await confirmedStocktake();
    // 名前の違う同じ物を、取り込みで別々に作る
    await sql`insert into public.inventory_items (name, tracking) values ('ゆがけ（予備）', 'single')`;
    const spare = await itemNamed('ゆがけ（予備）');
    await sql`insert into public.inventory_units (item_id, no, section_id)
      values (${spare.id}, 1, ${sections[1]!})`;
    const glove = await itemNamed('ゆがけ');
    await refused(treasurer, 'inventory-merge', { fromId: spare.id, toId: glove.id });
    await refused(vice, 'inventory-merge', { fromId: glove.id, toId: glove.id });
    await refused(vice, 'inventory-merge', { fromId: spare.id, toId: (await itemNamed('弦')).id });
    await ok(vice, 'inventory-merge', { fromId: spare.id, toId: glove.id });

    const data = (await snapshot(member))!;
    expect(data.items.map((item) => item.name)).not.toContain('ゆがけ（予備）');
    expect(data.units.map((unit) => unit.no)).toEqual([1, 2, 3]);
  });
});

describe('CSV の取り込み', () => {
  it('副務だけ。エラーがあれば何も変えず、行番号を返す', async () => {
    const header = '名前,分類,管理のしかた,単位,目安,区画,数,残量,番号,状態';
    const label = '男子部室・棚A・1';
    const good = `${header}\n矢,消耗品,個数で,本,10,${label},12,,,\n`;
    await refused(treasurer, 'inventory-import', { kind: 'items', text: good });
    const bad = await act(vice, 'inventory-import', {
      kind: 'items',
      text: `${good}壊れ,,個数で,,,${label},あ,,,\n`,
    });
    expect(bad).toMatchObject({ ok: false });
    expect((bad as { error: string }).error).toContain('3行目');
    expect(await sql`select 1 from public.inventory_items`).toHaveLength(0);

    await ok(vice, 'inventory-import', { kind: 'items', text: good });
    await ok(vice, 'inventory-import', { kind: 'items', text: good });
    const data = (await snapshot(vice))!;
    expect(data.items).toHaveLength(1);
    expect(data.stocks[0]?.qty).toBe(12);
  });

  it('「カゴ・箱」の列：古い形（列なし）は今までどおり。列があれば、区画に箱を作って入れる', async () => {
    const header = '名前,分類,管理のしかた,単位,目安,区画,数,残量,番号,状態';
    const label = '男子部室・棚A・1';
    await ok(vice, 'inventory-import', {
      kind: 'items',
      text: `${header}\n矢,消耗品,個数で,本,10,${label},12,,,\n`,
    });
    expect(await sql`select 1 from public.inventory_boxes`).toHaveLength(0);

    await ok(vice, 'inventory-import', {
      kind: 'items',
      text: [
        `${header},カゴ・箱`,
        `矢,消耗品,個数で,本,10,${label},12,,,,矢のカゴ`,
        `カード,,1点ずつ,,,${label},,,1,ある,カードの箱`,
        `カード,,1点ずつ,,,${label},,,2,ある,カードの箱`,
        `カード,,1点ずつ,,,${label},,,3,ある,`,
      ].join('\n'),
    });
    const data = (await snapshot(vice)) as unknown as {
      boxes: { id: string; name: string }[];
      units: { no: number; boxId: string | null }[];
      stocks: { boxId: string | null }[];
    };
    expect(data.boxes.map((box) => box.name).sort()).toEqual(['カードの箱', '矢のカゴ']);
    const cardBox = data.boxes.find((box) => box.name === 'カードの箱')!.id;
    expect(data.units.map((unit) => [unit.no, unit.boxId === cardBox])).toEqual([
      [1, true],
      [2, true],
      [3, false],
    ]);
    expect(data.stocks[0]!.boxId).toBe(data.boxes.find((box) => box.name === '矢のカゴ')!.id);
    // もう一度取り込んでも、箱は増えない
    await ok(vice, 'inventory-import', {
      kind: 'items',
      text: `${header},カゴ・箱\n矢,消耗品,個数で,本,10,${label},12,,,,矢のカゴ\n`,
    });
    expect(await sql`select 1 from public.inventory_boxes`).toHaveLength(2);
  });

  it('置き場所を取り込むと、棚と区画ができる', async () => {
    await ok(vice, 'inventory-import', {
      kind: 'places',
      text: '置き場所,棚,段,列\n女子部室,棚A,2,2\n倉庫,,,\n',
    });
    expect((await snapshot(vice))!.sections).toHaveLength(6 + 4 + 1);
    await refused(vice, 'inventory-import', {
      kind: 'places',
      text: '置き場所,棚,段,列\n男子部室,棚A,9,9\n',
    });
  });
});

describe('棚卸の区画の直し（済のあとも）', () => {
  const stockOf = async (itemId: string) =>
    sql<{ section_id: string; qty: number | null; level: string | null }[]>`
      select section_id, qty, level from public.inventory_stocks where item_id = ${itemId}`;
  const workOf = async (sectionId: string) =>
    (
      await sql<{ locked_by: string | null; done_by: string | null; done_at: Date | null }[]>`
        select locked_by, done_by, done_at from public.inventory_section_work
        where section_id = ${sectionId}`
    )[0]!;

  it('済にした区画も、鍵を取れば直せる。鍵を放しても済のまま、「済にする」で直した人と時刻に変わる', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: '弦', tracking: 'count', qty: 3 }],
    });
    await ok(treasurer, 'inventory-done', { sectionId: sections[0] });
    expect((await workOf(sections[0]!)).done_by).toBe(treasurer.id);

    await ok(second, 'inventory-lock', { sectionId: sections[0] });
    expect((await workOf(sections[0]!)).done_at).not.toBeNull();
    const item = await itemNamed('弦');
    await ok(second, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ itemId: item.id, name: '弦', tracking: 'count', qty: 5 }],
    });
    await ok(second, 'inventory-release', { sectionId: sections[0] });
    expect((await workOf(sections[0]!)).done_at).not.toBeNull();
    await ok(second, 'inventory-lock', { sectionId: sections[0] });
    await ok(second, 'inventory-done', { sectionId: sections[0] });
    const work = await workOf(sections[0]!);
    expect(work.done_by).toBe(second.id);
    expect((await stockOf(item.id))[0]?.qty).toBe(5);
  });

  it('区画に入れた物を消せる。鍵のない人は消せない。1点物は1つだけ消せる', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [
        { name: '弦', tracking: 'count', qty: 3 },
        { name: 'やかん', tracking: 'single', unitNos: [1, 2] },
      ],
    });
    const string = await itemNamed('弦');
    const kettle = await itemNamed('やかん');
    await refused(second, 'inventory-stock-remove', { sectionId: sections[0], itemId: string.id });
    await ok(treasurer, 'inventory-stock-remove', {
      sectionId: sections[0],
      itemId: kettle.id,
      no: 2,
    });
    const left = (await snapshot(vice))!.units.map((unit) => unit.no);
    expect(left).toEqual([1]);
    await ok(treasurer, 'inventory-stock-remove', { sectionId: sections[0], itemId: string.id });
    // 作ったばかりの備品で、どこにも残らないものは、備品ごと消える
    expect((await snapshot(vice))!.items.map((item) => item.name)).toEqual(['やかん']);
  });

  it('数え方は、作ったばかり（仮）で、その区画にしかない備品だけ変えられる。数は引き継ぐ', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: 'タオル', tracking: 'count', qty: 3, unit: '枚' }],
    });
    const towel = await itemNamed('タオル');
    await ok(treasurer, 'inventory-stock-retrack', {
      sectionId: sections[0],
      itemId: towel.id,
      tracking: 'single',
      unit: '枚',
    });
    const data = (await snapshot(vice))!;
    expect(data.units.filter((unit) => unit.itemId === towel.id).map((unit) => unit.no)).toEqual([
      1, 2, 3,
    ]);
    expect(data.stocks.filter((stock) => stock.itemId === towel.id)).toHaveLength(0);
    // ほかの区画にも入っていると変えられない
    await ok(treasurer, 'inventory-lock', { sectionId: sections[1] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[1],
      entries: [{ itemId: towel.id, name: 'タオル', tracking: 'single', unitNos: [4] }],
    });
    await refused(treasurer, 'inventory-stock-retrack', {
      sectionId: sections[0],
      itemId: towel.id,
      tracking: 'count',
      unit: '枚',
    });
  });

  it('同じ名前の1点物を続けて足しても、前の番号は「見つからない」にならない（1・2のあとに3・4）', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: 'ちいかわ', tracking: 'single', unitNos: [1, 2] }],
    });
    const item = await itemNamed('ちいかわ');
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ itemId: item.id, name: 'ちいかわ', tracking: 'single', unitNos: [1, 2, 3, 4] }],
    });
    const units = (await snapshot(vice))!.units.map((unit) => [unit.no, unit.status]);
    expect(units).toEqual([
      [1, 'present'],
      [2, 'present'],
      [3, 'present'],
      [4, 'present'],
    ]);
  });
});

describe('置き場所・棚を消す', () => {
  it('中が空のときだけ消せる。名前は変えられる。権限は置き場所を作れる人（副務・管理者）と同じ', async () => {
    const [shelf] = await sql<{ id: string }[]>`select id from public.inventory_shelves`;
    await ok(vice, 'inventory-rename', { kind: 'shelf', id: shelf!.id, name: 'スチールラックB' });
    await refused(treasurer, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
    await refused(member, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
    // 中に備品があると消せない
    const [stocked] = await sql<{ id: string }[]>`
      insert into public.inventory_items (name, tracking, unit, status)
      values ('弦', 'count', '本', 'confirmed') returning id`;
    await sql`insert into public.inventory_stocks (item_id, section_id, qty)
      values (${stocked!.id}, ${sections[0]!}, 1)`;
    await refused(vice, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
    await sql`delete from public.inventory_stocks`;
    await ok(vice, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
    expect((await snapshot(vice))!.sections).toHaveLength(0);
    await ok(vice, 'inventory-layout-remove', { kind: 'place', id: placeId });
  });

  it('棚卸で鍵のかかった区画がある棚は消せない', async () => {
    const [shelf] = await sql<{ id: string }[]>`select id from public.inventory_shelves`;
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await refused(vice, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
    await refused(vice, 'inventory-layout-remove', { kind: 'place', id: placeId });
    await ok(treasurer, 'inventory-release', { sectionId: sections[0] });
    await ok(vice, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
  });
});

describe('「残り少ない」の2回目', () => {
  it('すでに少ない（以下）なら、同じ報告はもう記録されない。「ない」へは進める', async () => {
    await confirmedStocktake();
    const powder = await itemNamed('ぎり粉');
    await ok(member, 'inventory-use', { itemId: powder.id, level: 'low' });
    await refused(member, 'inventory-use', { itemId: powder.id, level: 'low' });
    await ok(member, 'inventory-use', { itemId: powder.id, level: 'out' });
    expect((await snapshot(member))!.myUsage).toHaveLength(2);
  });
});

describe('残量の物の廃棄', () => {
  it('区画の分をまるごと廃棄できる。履歴に残り、戻すと同じ残量で戻る。部員は断られる', async () => {
    await confirmedStocktake();
    const powder = await itemNamed('ぎり粉');
    await ok(member, 'inventory-use', { itemId: powder.id, level: 'low' });
    await refused(member, 'inventory-discard', {
      itemId: powder.id,
      sectionId: sections[0],
      reason: 'lost',
    });
    await ok(vice, 'inventory-discard', {
      itemId: powder.id,
      sectionId: sections[0],
      reason: 'lost',
      note: 'こぼした',
    });
    let data = (await snapshot(vice)) as Snapshot & {
      discards: { id: string; level: string | null; restoredAt: string | null }[];
    };
    expect(data.stocks.filter((stock) => stock.itemId === powder.id)).toHaveLength(0);
    expect(data.discards).toHaveLength(1);
    expect(data.discards[0]?.level).toBe('low');
    // ほかに残っていないので、買い出しリストに自動で入る
    expect(data.shopping.some((entry) => entry.itemId === powder.id && entry.auto)).toBe(true);

    await refused(member, 'inventory-restore', { discardId: data.discards[0]!.id });
    await ok(vice, 'inventory-restore', { discardId: data.discards[0]!.id });
    data = (await snapshot(vice)) as typeof data;
    expect(data.stocks.find((stock) => stock.itemId === powder.id)).toMatchObject({
      sectionId: sections[0],
      level: 'low',
    });
    expect(data.discards[0]?.restoredAt).not.toBeNull();
  });
});

describe('よく使う消耗品の並び', () => {
  type Frequent = {
    items: { id: string; frequentRank: number | null }[];
    frequent: { mode: string; snoozeCount: number };
    usageTotal: number;
    recordedItemIds: string[];
  };
  const read = async () => (await snapshot(vice)) as unknown as Frequent;

  it('副務だけが保存できる。7つ目・1点物は断られる。モードと並びを一度に保存する', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    const powder = await itemNamed('ぎり粉');
    const glove = await itemNamed('ゆがけ');
    await refused(member, 'inventory-frequent-save', { ids: [string.id], mode: 'manual' });
    await refused(treasurer, 'inventory-frequent-save', { ids: [string.id], mode: 'manual' });
    await refused(vice, 'inventory-frequent-save', { ids: [glove.id], mode: 'manual' });
    const seven = Array.from({ length: 7 }, () => string.id);
    await refused(vice, 'inventory-frequent-save', { ids: seven, mode: 'manual' });
    await refused(vice, 'inventory-frequent-save', { ids: [string.id, string.id], mode: 'manual' });
    await refused(vice, 'inventory-frequent-save', { ids: [string.id], mode: 'random' });

    await ok(vice, 'inventory-frequent-save', { ids: [powder.id, string.id], mode: 'auto' });
    const data = await read();
    expect(data.frequent.mode).toBe('auto');
    const rank = (id: string) => data.items.find((item) => item.id === id)?.frequentRank;
    expect(rank(powder.id)).toBe(1);
    expect(rank(string.id)).toBe(2);
    // 並べ直すと、外した物の順位は消える
    await ok(vice, 'inventory-frequent-save', { ids: [string.id], mode: 'manual' });
    const again = await read();
    expect(again.items.find((item) => item.id === powder.id)?.frequentRank).toBeNull();
    expect(again.frequent.mode).toBe('manual');
  });

  it('使った報告の合計（取り消しを除く）を返し、「まだ手動で」で件数を覚える。部員は押せない', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    await ok(member, 'inventory-use', { itemId: string.id, qty: 1 });
    await ok(member, 'inventory-use', { itemId: string.id, qty: 1 });
    const [first] = await sql<{ id: string }[]>`select id from public.inventory_usage limit 1`;
    await ok(member, 'inventory-use-cancel', { usageId: first!.id });
    expect((await read()).usageTotal).toBe(1);
    await refused(member, 'inventory-frequent-snooze');
    await ok(vice, 'inventory-frequent-snooze');
    expect((await read()).frequent.snoozeCount).toBe(1);
  });
});

describe('備品の登録を消す', () => {
  const create = async (name: string) => {
    const [row] = await sql<{ id: string }[]>`
      insert into public.inventory_items (name, tracking, unit, status)
      values (${name}, 'count', '枚', 'confirmed') returning id`;
    return row!.id;
  };

  it('記録が何もない物だけ消せる。部員は断られる', async () => {
    const id = await create('紙皿');
    await refused(member, 'inventory-item-delete', { itemId: id });
    await refused(treasurer, 'inventory-item-delete', { itemId: id });
    await ok(vice, 'inventory-item-delete', { itemId: id });
    expect((await snapshot(vice))!.items).toHaveLength(0);
  });

  it('使った報告が1件でもあれば断られる。在庫・貸出・廃棄・買い出しも同じ', async () => {
    const used = await create('使った物');
    await sql`insert into public.inventory_usage (item_id, member_id, practice_date, qty)
      values (${used}, ${member.id}, '2026-12-09', 1)`;
    await refused(vice, 'inventory-item-delete', { itemId: used });

    const stocked = await create('在庫のある物');
    await sql`insert into public.inventory_stocks (item_id, section_id, qty)
      values (${stocked}, ${sections[0]!}, 2)`;
    await refused(vice, 'inventory-item-delete', { itemId: stocked });

    const listed = await create('買い出しの物');
    await sql`insert into public.inventory_shopping (item_id) values (${listed})`;
    await refused(vice, 'inventory-item-delete', { itemId: listed });

    const discarded = await create('廃棄した物');
    await sql`insert into public.inventory_discards (item_id, qty, reason)
      values (${discarded}, 1, 'lost')`;
    await refused(vice, 'inventory-item-delete', { itemId: discarded });
    expect((await snapshot(vice))!.items).toHaveLength(4);
  });

  it('0個だけの在庫は記録に数えず消せる。ただし棚卸で鍵のかかった区画に入っていれば断られる', async () => {
    const zero = await create('0個の物');
    await sql`insert into public.inventory_stocks (item_id, section_id, qty)
      values (${zero}, ${sections[0]!}, 0)`;
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await refused(vice, 'inventory-item-delete', { itemId: zero });
    await ok(treasurer, 'inventory-release', { sectionId: sections[0] });
    await ok(vice, 'inventory-item-delete', { itemId: zero });
  });
});

describe('番号は使い回さない（⑨）', () => {
  it('見つからない物の番号も使ったものとして数え、見つかった物は③から振る', async () => {
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: 'ちいかわ', tracking: 'single', unitNos: [1, 2] }],
    });
    // 1・2が「見つからない」になる（区画からなくなる）
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ name: 'ちいかわ', tracking: 'single', unitNos: [] }],
    });
    const item = await itemNamed('ちいかわ');
    // 「見つかった物」として足す：番号は③から
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[0],
      entries: [{ itemId: item.id, name: 'ちいかわ', tracking: 'single', unitNos: [3] }],
    });
    const units = (await snapshot(vice))!.units.map((unit) => [unit.no, unit.status]);
    expect(units).toEqual([
      [1, 'missing'],
      [2, 'missing'],
      [3, 'present'],
    ]);
  });
});

describe('「買った」で在庫に足す', () => {
  type Stocks = { itemId: string; sectionId: string; qty: number | null; level: string | null }[];
  type Shop = {
    id: string;
    itemId: string | null;
    boughtAt: string | null;
    boughtCleared: string[];
  }[];
  const read = async () => (await snapshot(vice)) as unknown as { stocks: Stocks; shopping: Shop };
  const listed = async (itemId: string) => {
    await ok(member, 'inventory-shopping-add', { itemId });
    const data = await read();
    return data.shopping.find((entry) => entry.itemId === itemId && entry.boughtAt === null)!.id;
  };
  const stockAt = async (itemId: string, sectionId: string) =>
    (await read()).stocks.find((stock) => stock.itemId === itemId && stock.sectionId === sectionId);

  it('個数の物：区画の数に足す。行がない区画には新しく作る。副務と管理者だけ', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    await sql`update public.inventory_stocks set qty = 3 where item_id = ${string.id}`;
    const id = await listed(string.id);
    await refused(member, 'inventory-bought', {
      id,
      amount: '5本',
      sectionId: sections[0],
      qty: 5,
    });
    await refused(treasurer, 'inventory-bought', {
      id,
      amount: '5本',
      sectionId: sections[0],
      qty: 5,
    });
    await ok(vice, 'inventory-bought', { id, amount: '5本', sectionId: sections[0], qty: 5 });
    expect((await stockAt(string.id, sections[0]!))?.qty).toBe(8);
    // 行がない区画には、新しく行ができる
    const again = await listed(string.id);
    await ok(vice, 'inventory-bought', {
      id: again,
      amount: '2本',
      sectionId: sections[2],
      qty: 2,
    });
    expect((await stockAt(string.id, sections[2]!))?.qty).toBe(2);
  });

  it('登録している備品は、置いた場所と数がないと断られ、記録も「買った」にならない', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    const id = await listed(string.id);
    await refused(vice, 'inventory-bought', { id, amount: '5本', qty: 5 });
    await refused(vice, 'inventory-bought', { id, amount: '', sectionId: sections[0] });
    const data = await read();
    expect(data.shopping.find((entry) => entry.id === id)?.boughtAt).toBeNull();
    expect((await stockAt(string.id, sections[0]!))?.qty).toBe(6);
  });

  it('残量の物：選んだ区画が「ある」に戻り、リストに残らない。数は聞かない', async () => {
    await confirmedStocktake();
    const powder = await itemNamed('ぎり粉');
    await ok(member, 'inventory-use', { itemId: powder.id, level: 'low' });
    const data = await read();
    const id = data.shopping.find(
      (entry) => entry.itemId === powder.id && entry.boughtAt === null,
    )!.id;
    await ok(vice, 'inventory-bought', { id, amount: '', sectionId: sections[0], memo: '大袋1つ' });
    expect((await stockAt(powder.id, sections[0]!))?.level).toBe('ok');
    const after = await read();
    expect(
      after.shopping.filter((entry) => entry.itemId === powder.id && entry.boughtAt === null),
    ).toHaveLength(0);
  });

  it('登録していない物：在庫は変わらず、記録だけ残る', async () => {
    await confirmedStocktake();
    await ok(member, 'inventory-shopping-add', { name: 'ポスター' });
    const before = (await read()).stocks.length;
    const entry = (await read()).shopping.find((row) => row.itemId === null)!;
    await ok(vice, 'inventory-bought', { id: entry.id, amount: '3枚', memo: '文具店' });
    expect((await read()).stocks).toHaveLength(before);
    expect((await read()).shopping.find((row) => row.id === entry.id)?.boughtAt).not.toBeNull();
  });

  it('1点物は、番号を続けて振る（使い回さない）', async () => {
    await confirmedStocktake();
    const glove = await itemNamed('ゆがけ');
    const id = await listed(glove.id);
    await ok(vice, 'inventory-bought', { id, amount: '1点', sectionId: sections[1], qty: 1 });
    const nos = (await snapshot(vice))!.units.map((unit) => unit.no);
    expect(nos).toEqual([1, 2, 3]);
  });

  it('買った数が少ないと、まだ目安を下回っていて、またリストに入る', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    await sql`update public.inventory_stocks set qty = 1 where item_id = ${string.id}`;
    const id = await listed(string.id);
    await ok(vice, 'inventory-bought', { id, amount: '1本', sectionId: sections[0], qty: 1 });
    const data = await read();
    expect(
      data.shopping.some((entry) => entry.itemId === string.id && entry.boughtAt === null),
    ).toBe(true);
  });

  describe('今ある場所と違う場所に置く', () => {
    it('ゼロの区画しかない物：新しい区画に足し、ゼロの区画の行は残る', async () => {
      await confirmedStocktake();
      const string = await itemNamed('弦');
      await sql`update public.inventory_stocks set qty = 0 where item_id = ${string.id}`;
      const id = await listed(string.id);
      await ok(vice, 'inventory-bought', { id, amount: '4本', sectionId: sections[1], qty: 4 });
      expect((await stockAt(string.id, sections[0]!))?.qty).toBe(0);
      expect((await stockAt(string.id, sections[1]!))?.qty).toBe(4);
    });

    it('在庫がある区画とは別の区画：両方に出て、合計になる', async () => {
      await confirmedStocktake();
      const string = await itemNamed('弦');
      const id = await listed(string.id);
      await ok(vice, 'inventory-bought', { id, amount: '2本', sectionId: sections[1], qty: 2 });
      expect((await stockAt(string.id, sections[0]!))?.qty).toBe(6);
      expect((await stockAt(string.id, sections[1]!))?.qty).toBe(2);
    });

    it('残量の物：「使い切った」は前の区画が「ない」になり、記録に残る。「まだ残っている」は両方に出る', async () => {
      await confirmedStocktake();
      const powder = await itemNamed('ぎり粉');
      await sql`update public.inventory_stocks set level = 'low' where item_id = ${powder.id}`;
      const id = await listed(powder.id);
      await ok(vice, 'inventory-bought', {
        id,
        amount: '',
        sectionId: sections[1],
        others: 'clear',
      });
      expect((await stockAt(powder.id, sections[0]!))?.level).toBe('out');
      expect((await stockAt(powder.id, sections[1]!))?.level).toBe('ok');
      const done = (await read()).shopping.find((entry) => entry.id === id);
      expect(done?.boughtCleared).toEqual([sections[0]]);

      await sql`update public.inventory_stocks set level = 'low' where section_id = ${sections[1]!}`;
      const keep = await listed(powder.id);
      await ok(vice, 'inventory-bought', {
        id: keep,
        amount: '',
        sectionId: sections[2],
        others: 'keep',
      });
      expect((await stockAt(powder.id, sections[1]!))?.level).toBe('low');
      expect((await stockAt(powder.id, sections[2]!))?.level).toBe('ok');
    });

    it('「使い切った」でも、棚卸で鍵のかかった前の区画は変えない（断る）', async () => {
      await confirmedStocktake();
      const powder = await itemNamed('ぎり粉');
      const id = await listed(powder.id);
      await ok(vice, 'inventory-stocktake-start');
      await ok(treasurer, 'inventory-lock', { sectionId: sections[0] });
      await refused(vice, 'inventory-bought', {
        id,
        amount: '',
        sectionId: sections[1],
        others: 'clear',
      });
      expect((await stockAt(powder.id, sections[0]!))?.level).toBe('ok');
      expect((await read()).shopping.find((entry) => entry.id === id)?.boughtAt).toBeNull();
    });

    it('「備品を足す」でも同じに動く（残量の「使い切った」）', async () => {
      await confirmedStocktake();
      const powder = await itemNamed('ぎり粉');
      await ok(member, 'inventory-add-item', {
        sectionId: sections[1],
        reason: 'bought',
        others: 'clear',
        entry: { itemId: powder.id, name: 'ぎり粉', tracking: 'level', level: 'ok' },
      });
      expect((await stockAt(powder.id, sections[0]!))?.level).toBe('out');
      expect((await stockAt(powder.id, sections[1]!))?.level).toBe('ok');
    });
  });

  it('買い足しただけの物は「新しく足された物」に出ない（足した理由は変わらない）', async () => {
    await confirmedStocktake();
    const string = await itemNamed('弦');
    const id = await listed(string.id);
    await ok(vice, 'inventory-bought', { id, amount: '2本', sectionId: sections[0], qty: 2 });
    const [row] = await sql<{ add_reason: string }[]>`
      select add_reason from public.inventory_items where id = ${string.id}`;
    expect(row?.add_reason).toBe('stocktake');
  });
});

describe('置き場所の棚あり／棚なしを変える', () => {
  const makePlace = async (name: string, hasShelves: boolean) => {
    await ok(vice, 'inventory-place-add', { name, hasShelves });
    const [row] = await sql<{ id: string }[]>`
      select id from public.inventory_places where name = ${name}`;
    return row!.id;
  };
  const wholeSections = async (placeId: string) =>
    sql<{ id: string }[]>`
      select id from public.inventory_sections where place_id = ${placeId} and shelf_id is null`;
  const hasShelvesOf = async (placeId: string) =>
    (
      await sql<{ has_shelves: boolean }[]>`
      select has_shelves from public.inventory_places where id = ${placeId}`
    )[0]?.has_shelves;
  const message = async (who: Person, name: string, params: object) =>
    JSON.stringify(await act(who, name, params));
  const refusedWith = async (placeId: string, text: string) => {
    const result = await message(vice, 'inventory-place-shelves', { placeId, hasShelves: true });
    expect(result).toContain('"ok":false');
    expect(result).toContain(text);
  };
  const newItem = async () =>
    (
      await sql<{ id: string }[]>`
        insert into public.inventory_items (name, tracking, unit, status)
        values ('弦', 'count', '本', 'confirmed') returning id`
    )[0]!.id;

  it('棚あり・棚0の場所は、棚なしにできる。区画が1つできて、もう一度送っても1つのまま', async () => {
    const id = await makePlace('女子部室', true);
    await ok(vice, 'inventory-place-shelves', { placeId: id, hasShelves: false });
    expect(await hasShelvesOf(id)).toBe(false);
    expect(await wholeSections(id)).toHaveLength(1);
    await ok(vice, 'inventory-place-shelves', { placeId: id, hasShelves: false });
    expect(await wholeSections(id)).toHaveLength(1);
    const places = (await snapshot(vice)) as unknown as {
      places: { id: string; hasShelves: boolean }[];
    };
    expect(places.places.find((place) => place.id === id)?.hasShelves).toBe(false);
  });

  it('棚がある場所は棚なしにできない。棚の名前が理由に出る', async () => {
    const result = await message(vice, 'inventory-place-shelves', { placeId, hasShelves: false });
    expect(result).toContain('"ok":false');
    expect(result).toContain('棚A');
    expect(await hasShelvesOf(placeId)).toBe(true);
  });

  it('何もない棚なしの場所は、棚ありにできる。区画が消え、そのあと棚を作れる', async () => {
    const id = await makePlace('倉庫', false);
    expect(await wholeSections(id)).toHaveLength(1);
    await ok(vice, 'inventory-place-shelves', { placeId: id, hasShelves: true });
    expect(await hasShelvesOf(id)).toBe(true);
    expect(await wholeSections(id)).toHaveLength(0);
    await ok(vice, 'inventory-shelf-add', { placeId: id, name: '棚X', rows: 1, cols: 2 });
  });

  it('棚なしの場所に、個数0の行だけ・残量「ない」だけでも、断られる（0の行も数える）', async () => {
    const id = await makePlace('倉庫', false);
    const [section] = await wholeSections(id);
    const item = await newItem();
    await sql`insert into public.inventory_stocks (item_id, section_id, qty) values (${item}, ${section!.id}, 0)`;
    await refusedWith(id, '在庫の行が1品（0の行も含む）');
    await sql`delete from public.inventory_stocks`;
    await sql`insert into public.inventory_stocks (item_id, section_id, level) values (${item}, ${section!.id}, 'out')`;
    await refusedWith(id, '在庫の行が1品');
    expect(await hasShelvesOf(id)).toBe(false);
  });

  it('棚なしの場所に1点物があると断られる', async () => {
    const id = await makePlace('倉庫', false);
    const [section] = await wholeSections(id);
    const [glove] = await sql<{ id: string }[]>`
      insert into public.inventory_items (name, tracking, status)
      values ('ゆがけ', 'single', 'confirmed') returning id`;
    await sql`insert into public.inventory_units (item_id, no, section_id)
      values (${glove!.id}, 1, ${section!.id})`;
    await refusedWith(id, '1点物が1つ');
  });

  it('棚卸で鍵のかかった棚なしの場所は断られる', async () => {
    const id = await makePlace('倉庫', false);
    const [section] = await wholeSections(id);
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: section!.id });
    await refusedWith(id, '棚卸で作業中・済の印');
  });

  it('買い足した記録・廃棄・使った報告が、その区画を指していると断られ、記録の種類が出る', async () => {
    const id = await makePlace('倉庫', false);
    const [section] = await wholeSections(id);
    const item = await newItem();
    await sql`insert into public.inventory_shopping (item_id, bought_at, bought_section_id)
      values (${item}, now(), ${section!.id})`;
    await refusedWith(id, '買い足した記録');
    await sql`delete from public.inventory_shopping`;
    await sql`insert into public.inventory_discards (item_id, section_id, qty, reason)
      values (${item}, ${section!.id}, 1, 'lost')`;
    await refusedWith(id, '廃棄');
    await sql`delete from public.inventory_discards`;
    await sql`insert into public.inventory_usage (item_id, member_id, practice_date, qty, effect)
      values (${item}, ${member.id}, '2026-12-09', 1, ${sql.json([{ sectionId: section!.id, qty: 1 }])})`;
    await refusedWith(id, '使った報告');
    await sql`delete from public.inventory_usage`;
    await ok(vice, 'inventory-place-shelves', { placeId: id, hasShelves: true });
  });

  it('副務・管理者以外は断られる（役職持ちの会計も）', async () => {
    const id = await makePlace('女子部室', true);
    await refused(member, 'inventory-place-shelves', { placeId: id, hasShelves: false });
    await refused(treasurer, 'inventory-place-shelves', { placeId: id, hasShelves: false });
    await refused(vice, 'inventory-place-shelves', { placeId: id, hasShelves: 'no' });
    expect(await hasShelvesOf(id)).toBe(true);
  });
});

describe('カゴ・箱（区画の中の入れ物）', () => {
  const INVENTORY_TABLES = [
    'places',
    'shelves',
    'sections',
    'items',
    'units',
    'stocks',
    'loans',
    'usage',
    'shopping',
    'discards',
    'broken_reports',
    'stocktakes',
    'section_work',
  ];
  const counts = async () =>
    Object.fromEntries(
      await Promise.all(
        INVENTORY_TABLES.map(async (name) => {
          const [row] = await sql<{ n: number }[]>`
            select count(*)::int as n from ${sql(`public.inventory_${name}`)}`;
          return [name, row!.n] as const;
        }),
      ),
    );
  const boxesOf = async () =>
    (await snapshot(vice))! as unknown as {
      boxes: { id: string; sectionId: string; name: string; kind: string; sort: number }[];
      units: { id: string; itemId: string; boxId: string | null; sectionId: string | null }[];
      stocks: { itemId: string; sectionId: string; qty: number | null; boxId: string | null }[];
    };
  const unitIdsOf = async (name: string) =>
    (
      await sql<{ id: string }[]>`
      select u.id from public.inventory_units u join public.inventory_items i on i.id = u.item_id
      where i.name = ${name} order by u.no`
    ).map((row) => row.id);

  it('壊さない：既存の行は1行も変わらず、box_id は全部 null。読み取りの形は今のキーのまま、boxes と boxId が足される', async () => {
    await confirmedStocktake();
    const yugake = await itemNamed('ゆがけ');
    const [unit] = await unitIdsOf('ゆがけ');
    await ok(member, 'inventory-loan', { unitId: unit, dueOn: null });
    const before = await counts();
    const rowsBefore = await sql`select * from public.inventory_units order by id`;
    const data = (await snapshot(vice)) as unknown as Record<string, unknown> & {
      units: object[];
      stocks: object[];
      boxes: unknown[];
    };
    expect(Object.keys(data).sort()).toEqual(
      [
        'memberId',
        'places',
        'shelves',
        'sections',
        'boxes',
        'items',
        'units',
        'stocks',
        'stocktake',
        'hasConfirmed',
        'work',
        'shopping',
        'discards',
        'reports',
        'myUsage',
        'myLoans',
        'usageCounts',
        'usageTotal',
        'frequent',
        'recordedItemIds',
        'today',
      ].sort(),
    );
    expect(Object.keys(data.units[0]!).sort()).toEqual(
      ['id', 'itemId', 'no', 'sectionId', 'status', 'boxId', 'loan'].sort(),
    );
    expect(Object.keys(data.stocks[0]!).sort()).toEqual(
      ['itemId', 'sectionId', 'qty', 'level', 'boxId'].sort(),
    );
    expect(data.boxes).toEqual([]);
    expect(yugake.id).toBeTruthy();
    const nulls = await sql<{ n: number }[]>`
      select (select count(*) from public.inventory_units where box_id is not null)
           + (select count(*) from public.inventory_stocks where box_id is not null) as n`;
    expect(Number(nulls[0]!.n)).toBe(0);
    expect(rowsBefore.length).toBe(before['units']);
    // 箱を作って入れて、消すと、備品・在庫・貸出は元のまま（箱の表だけが増えて戻る）
    await ok(vice, 'inventory-box-put', {
      sectionId: sections[0],
      name: '箱',
      kind: 'box',
      unitIds: await unitIdsOf('ゆがけ'),
    });
    const created = (await boxesOf()).boxes[0]!;
    await ok(vice, 'inventory-box-remove', { boxId: created.id });
    expect(await counts()).toEqual(before);
    expect(await sql`select * from public.inventory_units order by id`).toEqual(rowsBefore);
  });

  it('箱を作り、入れ、出し、名前を変え、消せる。消すと中身は区画に戻り、備品も数も消えない', async () => {
    await confirmedStocktake();
    const section = sections[0]!;
    const string = await itemNamed('弦');
    const glue = await itemNamed('ぎり粉');
    const units = await unitIdsOf('ゆがけ');
    await ok(vice, 'inventory-box-add', { sectionId: section, name: '消耗品カゴ', kind: 'basket' });
    // 同じ区画に同じ名前は断る。別の区画なら作れる
    await refused(vice, 'inventory-box-add', { sectionId: section, name: '消耗品カゴ' });
    await ok(vice, 'inventory-box-add', { sectionId: sections[1], name: '消耗品カゴ' });
    const basket = (await boxesOf()).boxes.find(
      (box) => box.sectionId === section && box.name === '消耗品カゴ',
    )!;
    expect(basket.kind).toBe('basket');
    await refused(vice, 'inventory-box-add', { sectionId: section, name: ' ' });
    await refused(vice, 'inventory-box-add', { sectionId: section, name: 'あ'.repeat(41) });
    await refused(vice, 'inventory-box-add', { sectionId: section, name: 'x', kind: 'chest' });

    await ok(vice, 'inventory-box-put', {
      boxId: basket.id,
      unitIds: [units[0]],
      stockItemIds: [string.id, glue.id],
    });
    // 二度目も同じ結果（何も変わらない）
    await ok(vice, 'inventory-box-put', {
      boxId: basket.id,
      unitIds: [units[0]],
      stockItemIds: [string.id, glue.id],
    });
    let data = await boxesOf();
    expect(data.units.filter((unit) => unit.boxId === basket.id).map((unit) => unit.id)).toEqual([
      units[0],
    ]);
    expect(data.stocks.filter((stock) => stock.boxId === basket.id)).toHaveLength(2);
    // 置き場所は区画のまま、数も変わらない
    expect(data.units.every((unit) => unit.sectionId === section)).toBe(true);
    expect(data.stocks.find((stock) => stock.itemId === string.id)).toMatchObject({
      sectionId: section,
      qty: 6,
    });

    await ok(vice, 'inventory-box-take', { boxId: basket.id, unitIds: [units[0]] });
    data = await boxesOf();
    expect(data.units.every((unit) => unit.boxId === null)).toBe(true);
    expect(data.stocks.filter((stock) => stock.boxId === basket.id)).toHaveLength(2);

    await ok(vice, 'inventory-box-rename', { boxId: basket.id, name: 'カゴA', kind: 'bag' });
    expect((await boxesOf()).boxes.find((box) => box.id === basket.id)).toMatchObject({
      name: 'カゴA',
      kind: 'bag',
    });
    await ok(vice, 'inventory-box-remove', { boxId: basket.id });
    data = await boxesOf();
    expect(data.boxes.find((box) => box.id === basket.id)).toBeUndefined();
    expect(data.stocks.every((stock) => stock.boxId === null)).toBe(true);
    expect(data.stocks.find((stock) => stock.itemId === string.id)).toMatchObject({ qty: 6 });
    expect((await snapshot(vice))!.items).toHaveLength(3);
  });

  it('新しい箱を作りながら入れられ、別の箱にあれば移る。別の区画の物は入れられない', async () => {
    await confirmedStocktake();
    const section = sections[0]!;
    const units = await unitIdsOf('ゆがけ');
    await ok(vice, 'inventory-box-put', { sectionId: section, name: '箱1', unitIds: [units[0]] });
    await ok(vice, 'inventory-box-put', { sectionId: section, name: '箱2', unitIds: [units[0]] });
    const data = await boxesOf();
    const second = data.boxes.find((box) => box.name === '箱2')!;
    expect(data.units.find((unit) => unit.id === units[0])!.boxId).toBe(second.id);
    // 別の区画の箱に、この区画の物は入れられない
    await ok(vice, 'inventory-box-add', { sectionId: sections[1], name: '別の区画の箱' });
    const other = (await boxesOf()).boxes.find((box) => box.name === '別の区画の箱')!;
    await refused(vice, 'inventory-box-put', { boxId: other.id, unitIds: [units[1]] });
    // 入れる物を選んでいなければ断る
    await refused(vice, 'inventory-box-put', { boxId: second.id });
    // DB でも、箱と区画が合わない指定は例外になる
    await expect(
      sql`update public.inventory_units set box_id = ${other.id} where id = ${units[1]!}`,
    ).rejects.toThrow();
  });

  it('区画が変わる・見つからなくなると、箱は外れる。廃棄して戻すと同じ箱、貸出中も箱に入ったまま', async () => {
    await confirmedStocktake();
    const section = sections[0]!;
    const units = await unitIdsOf('ゆがけ');
    const string = await itemNamed('弦');
    await ok(vice, 'inventory-box-put', {
      sectionId: section,
      name: '箱',
      unitIds: units,
      stockItemIds: [string.id],
    });
    const boxId = (await boxesOf()).boxes[0]!.id;
    const boxOf = async (id: string) =>
      (await boxesOf()).units.find((unit) => unit.id === id)!.boxId;

    // 貸出中も、返したあとも、同じ箱
    await ok(member, 'inventory-loan', { unitId: units[0], dueOn: null });
    expect(await boxOf(units[0]!)).toBe(boxId);
    const [loan] = await sql<
      { id: string }[]
    >`select id from public.inventory_loans where returned_at is null`;
    await ok(vice, 'inventory-return', { loanId: loan!.id });
    expect(await boxOf(units[0]!)).toBe(boxId);

    // 廃棄して戻すと、同じ箱
    await ok(vice, 'inventory-discard', { unitId: units[1], reason: 'broken' });
    const [discard] = await sql<{ id: string }[]>`select id from public.inventory_discards`;
    await ok(vice, 'inventory-restore', { discardId: discard!.id });
    expect(await boxOf(units[1]!)).toBe(boxId);

    // 棚卸で別の区画に置くと外れ、「ない」にすると（見つからない）外れる
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: sections[1] });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: sections[1],
      entries: [{ name: 'ゆがけ', tracking: 'single', unitNos: [1] }],
    });
    expect(await boxOf(units[0]!)).toBeNull();
    await ok(treasurer, 'inventory-lock', { sectionId: section });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: section,
      entries: [{ name: 'ゆがけ', tracking: 'single', unitNos: [] }],
    });
    expect(await boxOf(units[1]!)).toBeNull();
    // 消耗品は、数を入れ直しても箱に入ったまま
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: section,
      entries: [{ name: '弦', tracking: 'count', qty: 9, unit: '本' }],
    });
    const stock = (await boxesOf()).stocks.find((entry) => entry.itemId === string.id)!;
    expect(stock).toMatchObject({ qty: 9, boxId });
  });

  it('権限：棚卸がないときは副務と管理者だけ。棚卸中は、鍵を持つ役職持ちだけ（鍵のない副務も断る）', async () => {
    await confirmedStocktake();
    const section = sections[0]!;
    const units = await unitIdsOf('ゆがけ');
    await refused(member, 'inventory-box-add', { sectionId: section, name: '箱' });
    await refused(treasurer, 'inventory-box-add', { sectionId: section, name: '箱' });
    await ok(vice, 'inventory-box-add', { sectionId: section, name: '箱' });
    const boxId = (await boxesOf()).boxes[0]!.id;
    for (const who of [member, treasurer, pending]) {
      await refused(who, 'inventory-box-put', { boxId, unitIds: [units[0]] });
      await refused(who, 'inventory-box-rename', { boxId, name: '別名' });
      await refused(who, 'inventory-box-remove', { boxId });
    }

    await ok(vice, 'inventory-stocktake-start');
    await refused(vice, 'inventory-box-put', { boxId, unitIds: [units[0]] });
    await refused(member, 'inventory-box-put', { boxId, unitIds: [units[0]] });
    await ok(treasurer, 'inventory-lock', { sectionId: section });
    await refused(second, 'inventory-box-put', { boxId, unitIds: [units[0]] });
    await ok(treasurer, 'inventory-box-put', { boxId, unitIds: [units[0]] });
    await ok(treasurer, 'inventory-box-take', { boxId, unitIds: [units[0]] });
    await ok(treasurer, 'inventory-box-rename', { boxId, name: 'カゴ' });
    await ok(treasurer, 'inventory-box-remove', { boxId });
  });

  it('区画・棚を消す：空の箱だけなら一緒に消え、中身のある箱があれば止まる。棚あり／なしの切り替えでも落ちない', async () => {
    const section = sections[0]!;
    const [shelf] = await sql<{ id: string }[]>`select id from public.inventory_shelves`;
    await ok(vice, 'inventory-box-add', { sectionId: section, name: '空の箱' });
    await ok(vice, 'inventory-layout-remove', { kind: 'shelf', id: shelf!.id });
    expect(await sql`select 1 from public.inventory_boxes`).toHaveLength(0);

    await ok(vice, 'inventory-place-add', { name: '倉庫', hasShelves: false });
    const [warehouse] = await sql<{ id: string }[]>`
      select id from public.inventory_places where name = '倉庫'`;
    const [whole] = await sql<{ id: string }[]>`
      select id from public.inventory_sections where place_id = ${warehouse!.id}`;
    const [item] = await sql<{ id: string }[]>`
      insert into public.inventory_items (name, tracking, unit, status)
      values ('弦', 'count', '本', 'confirmed') returning id`;
    await sql`insert into public.inventory_stocks (item_id, section_id, qty)
      values (${item!.id}, ${whole!.id}, 3)`;
    await ok(vice, 'inventory-box-put', {
      sectionId: whole!.id,
      name: '箱',
      stockItemIds: [item!.id],
    });
    await refused(vice, 'inventory-layout-remove', { kind: 'place', id: warehouse!.id });
    await refused(vice, 'inventory-place-shelves', {
      placeId: warehouse!.id,
      hasShelves: true,
      rows: 1,
      cols: 1,
    });
    expect(await sql`select 1 from public.inventory_boxes`).toHaveLength(1);
  });

  it('名前のゆれをまとめる・登録を消すでも落ちず、箱の中身の記録は消えない', async () => {
    const section = sections[0]!;
    await ok(vice, 'inventory-stocktake-start');
    await ok(treasurer, 'inventory-lock', { sectionId: section });
    await ok(treasurer, 'inventory-stock-set', {
      sectionId: section,
      entries: [
        { name: '弦', tracking: 'count', qty: 2, unit: '本' },
        { name: 'つる', tracking: 'count', qty: 1, unit: '本' },
      ],
    });
    await ok(treasurer, 'inventory-release', { sectionId: section });
    await sql`update public.inventory_stocktakes set confirmed_at = now()`;
    const a = await itemNamed('弦');
    const b = await itemNamed('つる');
    await ok(vice, 'inventory-box-put', { sectionId: section, name: '箱', stockItemIds: [a.id] });
    await ok(vice, 'inventory-merge', { fromId: b.id, toId: a.id });
    expect((await boxesOf()).stocks.find((stock) => stock.itemId === a.id)).toMatchObject({
      qty: 3,
    });
    await ok(vice, 'inventory-box-take', {
      boxId: (await boxesOf()).boxes[0]!.id,
      stockItemIds: [a.id],
    });
    // 箱に入った在庫のある備品は、登録を消せない。在庫をなくせば消せて、箱は残る
    const [pen] = await sql<{ id: string }[]>`
      insert into public.inventory_items (name, tracking, unit, status)
      values ('ペン', 'count', '本', 'confirmed') returning id`;
    await sql`insert into public.inventory_stocks (item_id, section_id, qty)
      values (${pen!.id}, ${section}, 1)`;
    const boxId = (await boxesOf()).boxes[0]!.id;
    await ok(vice, 'inventory-box-put', { boxId, stockItemIds: [pen!.id] });
    await refused(vice, 'inventory-item-delete', { itemId: pen!.id });
    await sql`delete from public.inventory_stocks where item_id = ${pen!.id}`;
    await ok(vice, 'inventory-item-delete', { itemId: pen!.id });
    expect((await boxesOf()).boxes).toHaveLength(1);
  });
});
