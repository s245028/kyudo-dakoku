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
