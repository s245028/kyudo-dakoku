import { describe, expect, it } from 'vitest';
import {
  boxesById,
  boxLabel,
  bestLevel,
  canCancelUsage,
  circledNumber,
  defaultDueDate,
  duplicateNameGroups,
  defaultSectionFor,
  frequentItems,
  isEmptyStock,
  stocksElsewhere,
  visibleStocks,
  frequentSwitchNotice,
  itemDeleteBlock,
  type FrequentMode,
  isLockStale,
  isOverdue,
  lockState,
  nameCandidates,
  needsShopping,
  nextUnitNo,
  normalizeItemName,
  planCountUsage,
  planLevelUsage,
  sectionLabel,
  sectionPath,
  stocktakeDiff,
  sectionNumbers,
  STOCKTAKE_LOCK_IDLE_MINUTES,
  type InventoryItem,
} from './inventory.ts';
import {
  inventoryCsv,
  parseCsv,
  planItemImport,
  planPlaceImport,
  type ItemImportContext,
} from './inventory-csv.ts';
import type { InventorySnapshot } from './inventory.ts';
import { canManageInventory, canStocktake, canViewInventory, officerSections } from './member.ts';

const member = (
  role: Parameters<typeof canStocktake>[0]['role'],
  isAdmin = false,
  approved = true,
) => ({
  status: 'active' as const,
  approved,
  role,
  isAdmin,
});

describe('区画の番号', () => {
  it('上段の左から 1, 2, 3…。段の数は自由', () => {
    const numbers = sectionNumbers(3, 4);
    expect(numbers).toHaveLength(12);
    expect(numbers[0]).toEqual({ no: 1, row: 1, col: 1 });
    expect(numbers[3]).toEqual({ no: 4, row: 1, col: 4 });
    expect(numbers[4]).toEqual({ no: 5, row: 2, col: 1 });
    expect(numbers[11]).toEqual({ no: 12, row: 3, col: 4 });
    expect(sectionNumbers(1, 1)).toHaveLength(1);
  });

  it('区画名は「場所・棚・番号」。棚のない場所は場所の名前だけ', () => {
    expect(sectionLabel('男子部室', '棚A', 7)).toBe('男子部室・棚A・7');
    expect(sectionLabel('倉庫', null, 1)).toBe('倉庫');
    expect(sectionPath('男子部室', '棚A', 7)).toBe('男子部室 > 棚A > 7番');
    expect(sectionPath('倉庫', null, 1)).toBe('倉庫');
  });
});

describe('1点物の番号', () => {
  it('次の番号は最大+1。欠番は詰めない', () => {
    expect(nextUnitNo([])).toBe(1);
    expect(nextUnitNo([1, 2, 3])).toBe(4);
    expect(nextUnitNo([1, 3])).toBe(4);
  });

  it('丸数字で表す', () => {
    expect(circledNumber(1)).toBe('①');
    expect(circledNumber(20)).toBe('⑳');
    expect(circledNumber(21)).toBe('㉑');
    expect(circledNumber(36)).toBe('㊱');
    expect(circledNumber(51)).toBe('(51)');
  });
});

describe('買い出しリストに入るか', () => {
  const base = { tracking: 'count', threshold: 5, total: 5, level: null, onList: false } as const;

  it('個数は、合計が目安を「下回った」とき（目安ちょうどは入らない）', () => {
    expect(needsShopping({ ...base, total: 5 })).toBe(false);
    expect(needsShopping({ ...base, total: 4 })).toBe(true);
    expect(needsShopping({ ...base, threshold: null, total: 0 })).toBe(false);
  });

  it('残量は、少ないかないとき', () => {
    expect(needsShopping({ ...base, tracking: 'level', level: 'ok' })).toBe(false);
    expect(needsShopping({ ...base, tracking: 'level', level: 'low' })).toBe(true);
    expect(needsShopping({ ...base, tracking: 'level', level: 'out' })).toBe(true);
  });

  it('すでにリストにあれば重ねない。1点物は入らない', () => {
    expect(needsShopping({ ...base, total: 0, onList: true })).toBe(false);
    expect(needsShopping({ ...base, tracking: 'single', total: 0 })).toBe(false);
  });
});

describe('使った報告を在庫に当てる', () => {
  it('数の多い区画からへらす。0 未満にはしない', () => {
    const stocks = [
      { sectionId: 'a', qty: 2 },
      { sectionId: 'b', qty: 5 },
    ];
    expect(planCountUsage(stocks, 3)).toEqual({
      effect: [{ sectionId: 'b', qty: 3 }],
      shortfall: 0,
    });
    expect(planCountUsage(stocks, 6)).toEqual({
      effect: [
        { sectionId: 'b', qty: 5 },
        { sectionId: 'a', qty: 1 },
      ],
      shortfall: 0,
    });
    expect(planCountUsage(stocks, 10)).toEqual({
      effect: [
        { sectionId: 'b', qty: 5 },
        { sectionId: 'a', qty: 2 },
      ],
      shortfall: 3,
    });
  });

  it('残量は段階を下げる。いまより上げはしない', () => {
    expect(planLevelUsage([{ sectionId: 'a', level: 'ok' }], 'low')).toEqual({
      effect: [{ sectionId: 'a', from: 'ok' }],
      next: 'low',
    });
    expect(planLevelUsage([{ sectionId: 'a', level: 'out' }], 'low')).toEqual({
      effect: [],
      next: null,
    });
    expect(
      planLevelUsage(
        [
          { sectionId: 'a', level: 'low' },
          { sectionId: 'b', level: 'ok' },
        ],
        'out',
      ).effect,
    ).toEqual([
      { sectionId: 'a', from: 'low' },
      { sectionId: 'b', from: 'ok' },
    ]);
  });

  it('区画が複数あっても、「少ない」の報告で備品全体が少なくなる', () => {
    const plan = planLevelUsage(
      [
        { sectionId: 'a', level: 'ok' },
        { sectionId: 'b', level: 'ok' },
        { sectionId: 'c', level: 'out' },
      ],
      'low',
    );
    expect(plan.effect).toEqual([
      { sectionId: 'a', from: 'ok' },
      { sectionId: 'b', from: 'ok' },
    ]);
    expect(plan.next).toBe('low');
  });

  it('区画をまたぐ残量は、いちばんよい段階で見る', () => {
    expect(bestLevel(['out', 'low'])).toBe('low');
    expect(bestLevel(['out', 'ok', 'low'])).toBe('ok');
    expect(bestLevel([])).toBe('out');
  });

  it('取り消せるのは、その日のうちの、本人だけ', () => {
    const base = {
      usageMemberId: 'me',
      viewerId: 'me',
      usedOn: '2026-12-09',
      today: '2026-12-09',
      canceled: false,
    };
    expect(canCancelUsage(base)).toBe(true);
    expect(canCancelUsage({ ...base, today: '2026-12-10' })).toBe(false);
    expect(canCancelUsage({ ...base, viewerId: 'other' })).toBe(false);
    expect(canCancelUsage({ ...base, viewerId: null })).toBe(false);
    expect(canCancelUsage({ ...base, canceled: true })).toBe(false);
  });
});

describe('棚卸の鍵', () => {
  const now = new Date('2026-12-09T10:00:00Z');
  const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  it(`最後に動いてから ${STOCKTAKE_LOCK_IDLE_MINUTES} 分すぎたら代われる`, () => {
    expect(isLockStale(at(STOCKTAKE_LOCK_IDLE_MINUTES - 1), now)).toBe(false);
    expect(isLockStale(at(STOCKTAKE_LOCK_IDLE_MINUTES), now)).toBe(true);
  });

  it('鍵の状態：空き・自分・ほかの人が作業中・引き継げる', () => {
    expect(lockState({ lockedBy: null, activeAt: null }, 'me', now)).toBe('free');
    expect(lockState({ lockedBy: 'me', activeAt: at(60) }, 'me', now)).toBe('mine');
    expect(lockState({ lockedBy: 'you', activeAt: at(3) }, 'me', now)).toBe('busy');
    expect(lockState({ lockedBy: 'you', activeAt: at(20) }, 'me', now)).toBe('stale');
  });
});

describe('貸出の返す日', () => {
  it('初期値は借りた日の1週間後。日付で比べてすぎたか判定する', () => {
    expect(defaultDueDate('2026-12-09')).toBe('2026-12-16');
    expect(isOverdue('2026-12-08', '2026-12-09')).toBe(true);
    expect(isOverdue('2026-12-09', '2026-12-09')).toBe(false);
    expect(isOverdue(null, '2026-12-09')).toBe(false);
  });
});

describe('名前のゆれ', () => {
  it('全角半角・ひらがなカタカナ・空白をそろえる', () => {
    expect(normalizeItemName(' ゆがけ ')).toBe(normalizeItemName('ユガケ'));
    expect(normalizeItemName('ＡＢＣ　テープ')).toBe(normalizeItemName('abcてーぷ'));
  });

  it('同じ名前を先に、含む名前をあとに候補にする', () => {
    const names = ['弦', 'ゆがけ', '替え弦', 'ユガケ'];
    expect(nameCandidates('ユガケ', names)).toEqual(['ゆがけ', 'ユガケ']);
    expect(nameCandidates('弦', names)).toEqual(['弦']);
    expect(nameCandidates('替え', names)).toEqual(['替え弦']);
    expect(nameCandidates('替え弦の予備', names)).toEqual(['替え弦']);
    expect(nameCandidates('  ', names)).toEqual([]);
  });

  it('そろえて同じ名前のグループを出す（まとめる候補）', () => {
    const groups = duplicateNameGroups([
      { id: '1', name: 'ゆがけ' },
      { id: '2', name: 'ユガケ ' },
      { id: '3', name: '弦' },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.map((item) => item.id)).toEqual(['1', '2']);
  });
});

describe('よく使う消耗品', () => {
  const item = (
    id: string,
    sort: number,
    tracking: InventoryItem['tracking'] = 'count',
    frequentRank: number | null = null,
  ): InventoryItem => ({
    id,
    name: id,
    category: '',
    tracking,
    threshold: null,
    unit: '',
    status: 'confirmed',
    addReason: 'stocktake',
    addedBy: null,
    addedAt: '',
    sort,
    frequentRank,
  });
  const ids = (list: InventoryItem[]) => list.map((entry) => entry.id);

  it('自動：使った報告の多い順。なければ並び順。1点物は出さない', () => {
    const items = [item('a', 2), item('b', 1), item('c', 3), item('d', 0, 'single')];
    expect(ids(frequentItems(items, [{ itemId: 'c', count: 4 }], 'auto'))).toEqual(['c', 'b', 'a']);
    expect(ids(frequentItems(items, [], 'auto', 2))).toEqual(['b', 'a']);
  });

  it('手動：選んだ順のまま。報告の数では動かない', () => {
    const items = [item('a', 1, 'count', 2), item('b', 2, 'count', 1), item('c', 3)];
    const counts = [
      { itemId: 'a', count: 50 },
      { itemId: 'c', count: 99 },
    ];
    expect(ids(frequentItems(items, counts, 'manual'))).toEqual(['b', 'a']);
  });

  it('手動：選んだ物が0なら並び順の数の順。報告があっても動かない', () => {
    const items = [item('a', 2), item('b', 1), item('c', 3)];
    expect(ids(frequentItems(items, [{ itemId: 'c', count: 9 }], 'manual'))).toEqual([
      'b',
      'a',
      'c',
    ]);
  });

  it('手動：1点物は出さない。外れた物（消えた物）は詰める', () => {
    const items = [item('a', 1, 'count', 1), item('s', 2, 'single', 2), item('c', 3, 'level', 4)];
    expect(ids(frequentItems(items, [], 'manual'))).toEqual(['a', 'c']);
  });

  describe('自動に切り替える知らせ', () => {
    const items = [item('a', 1, 'count', 1), item('b', 2, 'count', 2), item('c', 3, 'level', 3)];
    const base = {
      items,
      usageCounts: [
        { itemId: 'c', count: 6 },
        { itemId: 'b', count: 3 },
        { itemId: 'a', count: 1 },
      ],
    };
    const at = (usageTotal: number, snoozeCount = 0, mode: FrequentMode = 'manual') =>
      frequentSwitchNotice({ ...base, usageTotal, frequent: { mode, snoozeCount } });

    it('9件で出ない・10件で出る', () => {
      expect(at(9)).toBeNull();
      expect(at(10)).not.toBeNull();
    });

    it('自動のときは出さない', () => {
      expect(at(30, 0, 'auto')).toBeNull();
    });

    it('「まだ手動で」（10件のとき）のあと、19件で出ない・20件で出る', () => {
      expect(at(19, 10)).toBeNull();
      expect(at(20, 10)).not.toBeNull();
    });

    it('自動にしたときの上位と、いまの順位', () => {
      const notice = at(10);
      expect(notice?.top.map((entry) => [entry.item.id, entry.count, entry.nowRank])).toEqual([
        ['c', 6, 3],
        ['b', 3, 2],
        ['a', 1, 1],
      ]);
      expect(notice?.more).toBe(0);
    });
  });
});

describe('備品の登録を消せるか', () => {
  const stock = (qty: number | null, level: 'ok' | 'low' | 'out' | null) => ({
    stocks: [{ itemId: 'i', sectionId: 's', qty, level }],
    units: [],
    recordedItemIds: [],
  });
  it('記録が何もなければ消せる（0個・「ない」だけの在庫は記録に数えない）', () => {
    const item = { id: 'i', tracking: 'count' as const };
    expect(itemDeleteBlock(item, { stocks: [], units: [], recordedItemIds: [] })).toBeNull();
    expect(itemDeleteBlock(item, stock(0, null))).toBeNull();
    expect(itemDeleteBlock({ id: 'i', tracking: 'level' }, stock(null, 'out'))).toBeNull();
  });
  it('在庫・1点物・使った報告などがあれば消せない', () => {
    const item = { id: 'i', tracking: 'count' as const };
    expect(itemDeleteBlock(item, stock(3, null))).not.toBeNull();
    expect(itemDeleteBlock({ id: 'i', tracking: 'level' }, stock(null, 'low'))).not.toBeNull();
    expect(
      itemDeleteBlock(item, {
        stocks: [],
        units: [{ itemId: 'i' } as never],
        recordedItemIds: [],
      }),
    ).not.toBeNull();
    expect(itemDeleteBlock(item, { stocks: [], units: [], recordedItemIds: ['i'] })).not.toBeNull();
  });
});

describe('備品の権限', () => {
  it('見る・使うのは承認済みの部員全員。承認前は見られない', () => {
    expect(canViewInventory(member('member'))).toBe(true);
    expect(canViewInventory(member('member', false, false))).toBe(false);
  });

  it('棚卸は役職持ちと管理者。ただの部員は入れない', () => {
    expect(canStocktake(member('treasurer'))).toBe(true);
    expect(canStocktake(member('captain'))).toBe(true);
    expect(canStocktake(member('member'))).toBe(false);
    expect(canStocktake(member('member', true))).toBe(true);
    expect(canStocktake(member('vice', false, false))).toBe(false);
  });

  it('管理は副務と管理者だけ（主将もできない）', () => {
    expect(canManageInventory(member('vice'))).toBe(true);
    expect(canManageInventory(member('member', true))).toBe(true);
    expect(canManageInventory(member('captain'))).toBe(false);
    expect(canManageInventory(member('treasurer'))).toBe(false);
  });

  it('役職の項目に「備品の管理」「棚卸」が出る人', () => {
    expect(officerSections(member('vice'))).toEqual(
      expect.arrayContaining(['inventory', 'stocktake']),
    );
    expect(officerSections(member('captain'))).not.toContain('inventory');
    expect(officerSections(member('captain'))).toContain('stocktake');
    expect(officerSections(member('member'))).toEqual([]);
  });
});

describe('CSV', () => {
  it('読む：引用符・改行・先頭の目印・数式よけの印を扱う', () => {
    const text = '﻿a,b\r\n"x,y","l1\nl2"\r\n\'=1,"q""z"\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['x,y', 'l1\nl2'],
      ['=1', 'q"z'],
    ]);
  });

  const snapshot: InventorySnapshot = {
    memberId: 'me',
    places: [
      { id: 'p1', name: '男子部室', hasShelves: true, sort: 0 },
      { id: 'p2', name: '倉庫', hasShelves: false, sort: 1 },
    ],
    shelves: [{ id: 'sh1', placeId: 'p1', name: '棚A', rows: 2, cols: 3, sort: 0 }],
    sections: [
      { id: 'c1', placeId: 'p1', shelfId: 'sh1', no: 1 },
      { id: 'c2', placeId: 'p2', shelfId: null, no: 1 },
    ],
    items: [
      {
        id: 'i1',
        name: '弦',
        category: '消耗品',
        tracking: 'count',
        threshold: 5,
        unit: '本',
        status: 'confirmed',
        addReason: 'stocktake',
        addedBy: null,
        addedAt: '',
        sort: 0,
        frequentRank: null,
      },
      {
        id: 'i2',
        name: 'ゆがけ',
        category: '',
        tracking: 'single',
        threshold: null,
        unit: '',
        status: 'confirmed',
        addReason: 'stocktake',
        addedBy: null,
        addedAt: '',
        sort: 1,
        frequentRank: null,
      },
    ],
    units: [
      {
        id: 'u1',
        itemId: 'i2',
        no: 1,
        sectionId: 'c1',
        status: 'present',
        loan: {
          id: 'l1',
          memberId: 'm1',
          memberName: '山田',
          loanedAt: '2026-12-01T03:00:00Z',
          dueOn: '2026-12-08',
          purpose: '',
        },
      },
    ],
    stocks: [{ itemId: 'i1', sectionId: 'c2', qty: 3, level: null }],
    stocktake: null,
    hasConfirmed: true,
    work: [],
    shopping: [],
    discards: [],
    reports: [],
    myUsage: [],
    myLoans: [],
    usageCounts: [],
    usageTotal: 0,
    frequent: { mode: 'manual', snoozeCount: 0 },
    recordedItemIds: [],
    today: '2026-12-09',
  };

  it('書き出す：ほかに在庫がある区画があれば、ゼロの区画は出さない', () => {
    const withZero = {
      ...snapshot,
      stocks: [...snapshot.stocks, { itemId: 'i1', sectionId: 'c1', qty: 0, level: null }],
    };
    const lines = inventoryCsv('items', withZero)
      .split('\n')
      .filter((line) => line.startsWith('弦'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('倉庫,3');
  });

  it('書き出す：備品と在庫・置き場所・貸出中', () => {
    expect(inventoryCsv('items', snapshot)).toContain('弦,消耗品,個数で,本,5,倉庫,3');
    expect(inventoryCsv('items', snapshot)).toContain(
      'ゆがけ,,1点ずつ,,,男子部室・棚A・1,,,1,ある',
    );
    expect(inventoryCsv('places', snapshot)).toContain('男子部室,棚A,2,3');
    expect(inventoryCsv('places', snapshot)).toContain('倉庫,,,');
    expect(inventoryCsv('loans', snapshot)).toContain('ゆがけ,1,山田,2026-12-01,2026-12-08,はい');
  });

  const context: ItemImportContext = {
    items: snapshot.items,
    sectionsByLabel: new Map([
      ['男子部室・棚A・1', 'c1'],
      ['倉庫', 'c2'],
    ]),
  };
  const header = '名前,分類,管理のしかた,単位,目安,区画,数,残量,番号,状態';

  it('取り込む：書き出した CSV は、そのまま取り込める（変わらない）', () => {
    const plan = planItemImport(parseCsv(inventoryCsv('items', snapshot)), context);
    expect(plan.errors).toEqual([]);
    expect(plan.items.map((entry) => entry.action)).toEqual(['same', 'same']);
  });

  it('カゴ・箱：書き出しの右端に「カゴ・箱」の列が付く（入っていなければ空）。今の列の順は変えない', () => {
    const withBox: InventorySnapshot = {
      ...snapshot,
      boxes: [{ id: 'b1', sectionId: 'c2', name: '予備の箱', kind: 'box', sort: 1 }],
      stocks: [{ itemId: 'i1', sectionId: 'c2', qty: 3, level: null, boxId: 'b1' }],
    };
    const plain = inventoryCsv('items', snapshot).split(/\r?\n/);
    expect(plain[0]?.replace('\ufeff', '')).toBe(
      '名前,分類,管理のしかた,単位,目安,区画,数,残量,番号,状態,カゴ・箱',
    );
    expect(plain.find((line) => line.startsWith('弦'))).toBe('弦,消耗品,個数で,本,5,倉庫,3,,,,');
    expect(
      inventoryCsv('items', withBox)
        .split(/\r?\n/)
        .find((line) => line.startsWith('弦')),
    ).toBe('弦,消耗品,個数で,本,5,倉庫,3,,,,予備の箱');
  });

  it('カゴ・箱：列のない古い CSV は今までどおり読める。列があれば、箱の名前が読み取られる', () => {
    const old = planItemImport(parseCsv(`${header}\n弦,消耗品,個数で,本,8,倉庫,3,,,`), context);
    expect(old.errors).toEqual([]);
    expect(old.rows.map((row) => row.boxName)).toEqual([null]);

    const text = [
      `${header},カゴ・箱`,
      '弦,消耗品,個数で,本,8,倉庫,3,,,,予備の箱',
      'ゆがけ,,1点ずつ,,,男子部室・棚A・1,,,1,ある,',
      'ゆがけ,,1点ずつ,,,男子部室・棚A・1,,,2,廃棄,廃棄の箱',
    ].join('\n');
    const plan = planItemImport(parseCsv(text), context);
    expect(plan.errors).toEqual([]);
    // 廃棄の1点は区画に置かれないので、箱には入らない
    expect(plan.rows.map((row) => row.boxName)).toEqual(['予備の箱', null, null]);
  });

  it('カゴ・箱：区画がない行・41文字以上の名前は、行番号つきで断る。書き出して読み戻すと箱も戻る', () => {
    const bad = planItemImport(
      parseCsv([`${header},カゴ・箱`, '弦,,個数で,本,,,,,,,箱'].join('\n')),
      context,
    );
    expect(bad.errors).toEqual([
      { line: 2, message: 'カゴ・箱に入れるには、区画も入れてください。' },
    ]);
    const long = planItemImport(
      parseCsv([`${header},カゴ・箱`, `弦,,個数で,本,,倉庫,1,,,,${'あ'.repeat(41)}`].join('\n')),
      context,
    );
    expect(long.errors[0]?.message).toContain('40文字');

    const withBox: InventorySnapshot = {
      ...snapshot,
      boxes: [{ id: 'b1', sectionId: 'c2', name: '予備の箱', kind: 'box', sort: 1 }],
      stocks: [{ itemId: 'i1', sectionId: 'c2', qty: 3, level: null, boxId: 'b1' }],
    };
    const back = planItemImport(parseCsv(inventoryCsv('items', withBox)), context);
    expect(back.errors).toEqual([]);
    expect(back.rows.find((row) => row.name === '弦')?.boxName).toBe('予備の箱');
  });

  it('取り込む：足す・変わる・エラーの行番号', () => {
    const text = [
      header,
      '弦,消耗品,個数で,本,8,倉庫,3,,,',
      '新しい矢,,個数で,本,,倉庫,10,,,',
      'テープ,,残量で,,,倉庫,,多い,,',
      'ゆがけ,,個数で,,,,,,,',
      'どこか,,個数で,,,存在しない棚,1,,,',
    ].join('\n');
    const plan = planItemImport(parseCsv(text), context);

    expect(plan.items).toEqual([
      { name: '弦', action: 'update', lines: 1 },
      { name: '新しい矢', action: 'add', lines: 1 },
    ]);
    expect(plan.errors.map((error) => error.line)).toEqual([4, 5, 6]);
  });

  it('見出しがなければ1行目のエラー', () => {
    expect(planItemImport([['a', 'b']], context).errors[0]?.line).toBe(1);
    expect(planPlaceImport([['a']], snapshot).errors[0]?.line).toBe(1);
  });

  it('置き場所の取り込み：足す場所と棚。棚の段・列は変えられない', () => {
    const rows = parseCsv(
      '置き場所,棚,段,列\n男子部室,棚A,2,3\n男子部室,棚B,3,4\n女子部室,棚A,2,2\n男子部室,棚A,5,5\n',
    );
    const plan = planPlaceImport(rows, snapshot);

    expect(plan.addPlaces).toEqual(['女子部室']);
    expect(plan.addShelves).toEqual(['男子部室・棚B', '女子部室・棚A']);
    expect(plan.errors).toEqual([
      { line: 5, message: '棚「棚A」の段・列は、あとから変えられません。' },
    ]);
  });
});

describe('棚卸：前回と違う物', () => {
  const item = (id: string, tracking: 'single' | 'level' | 'count', extra = {}) => ({
    id,
    name: id,
    category: '',
    tracking,
    threshold: null,
    unit: '袋',
    status: 'provisional' as const,
    addReason: 'stocktake' as const,
    addedBy: null,
    addedAt: '2026-12-01T00:00:00Z',
    sort: 0,
    frequentRank: null,
    ...extra,
  });
  const stock = (
    itemId: string,
    qty: number | null,
    level: 'ok' | 'low' | 'out' | null = null,
  ) => ({
    itemId,
    sectionId: 's1',
    qty,
    level,
  });

  it('1回目は、登録した物がすべて「新しく足した」として並ぶ', () => {
    const rows = stocktakeDiff(null, {
      items: [item('紙コップ', 'count'), item('ぎり粉', 'level')],
      stocks: [stock('紙コップ', 4), stock('ぎり粉', null, 'ok')],
      units: [],
    });
    expect(rows.map((row) => [row.name, row.kind, row.after])).toEqual([
      ['紙コップ', 'added', '4袋'],
      ['ぎり粉', 'added', 'ある'],
    ]);
  });

  it('数や残量が変わった物だけ並ぶ。目安を下回る・少ない物は買い出しへ入る', () => {
    const baseline = {
      stocks: [stock('紙コップ', 2), stock('ぎり粉', null, 'ok'), stock('弦', 6)],
      units: [],
    };
    const rows = stocktakeDiff(baseline, {
      items: [
        item('紙コップ', 'count', { threshold: 2 }),
        item('ぎり粉', 'level'),
        item('弦', 'count'),
      ],
      stocks: [stock('紙コップ', 1), stock('ぎり粉', null, 'low'), stock('弦', 6)],
      units: [],
    });
    expect(rows.map((row) => [row.name, row.before, row.after, row.toShopping])).toEqual([
      ['紙コップ', '2袋', '1袋', true],
      ['ぎり粉', 'ある', '少ない', true],
    ]);
  });

  it('1点物は、見つからない物と新しく足した番号が並ぶ', () => {
    const unit = (no: number, status: 'present' | 'missing') => ({
      id: `u${no}`,
      itemId: 'やかん',
      no,
      sectionId: 's1',
      status,
      loan: null,
    });
    const rows = stocktakeDiff(
      {
        stocks: [],
        units: [
          { itemId: 'やかん', no: 1, sectionId: 's1' },
          { itemId: 'やかん', no: 2, sectionId: 's1' },
        ],
      },
      {
        items: [item('やかん', 'single')],
        stocks: [],
        units: [unit(1, 'present'), unit(2, 'missing'), unit(3, 'present')],
      },
    );
    expect(rows.map((row) => [row.unitNo, row.kind])).toEqual([
      [2, 'missing'],
      [3, 'added'],
    ]);
  });
});

describe('ゼロの区画の隠し方', () => {
  const stock = (
    itemId: string,
    sectionId: string,
    qty: number | null,
    level: 'ok' | 'low' | 'out' | null = null,
  ) => ({
    itemId,
    sectionId,
    qty,
    level,
  });

  it('個数0・残量「ない」がゼロ', () => {
    expect(isEmptyStock(stock('i', 's', 0))).toBe(true);
    expect(isEmptyStock(stock('i', 's', null, 'out'))).toBe(true);
    expect(isEmptyStock(stock('i', 's', 3))).toBe(false);
    expect(isEmptyStock(stock('i', 's', null, 'low'))).toBe(false);
  });

  it('ほかに在庫がある区画があれば、ゼロの区画を隠す（備品ごと）', () => {
    const rows = [stock('a', 's1', 0), stock('a', 's2', 5), stock('b', 's1', 0)];
    expect(visibleStocks(rows).map((row) => `${row.itemId}${row.sectionId}`)).toEqual([
      'as2',
      'bs1',
    ]);
  });

  it('全部ゼロなら、そのまま出す', () => {
    const rows = [stock('a', 's1', 0), stock('a', 's2', 0)];
    expect(visibleStocks(rows)).toHaveLength(2);
    expect(
      visibleStocks([stock('c', 's1', null, 'out'), stock('c', 's2', null, 'low')]),
    ).toHaveLength(1);
  });

  it('別の区画の在庫：在庫があるものとゼロのものに分ける', () => {
    const rows = [
      stock('a', 's1', 3),
      stock('a', 's2', 0),
      stock('a', 's3', 2),
      stock('b', 's9', 4),
    ];
    const other = stocksElsewhere(rows, 'a', 's3');
    expect(other.stocked.map((row) => row.sectionId)).toEqual(['s1']);
    expect(other.empty.map((row) => row.sectionId)).toEqual(['s2']);
  });

  it('置き場所の初期値：1つならそこ、いくつもあればゼロの区画、なければ決めない', () => {
    expect(defaultSectionFor([stock('a', 's1', 3)], 'a')).toBe('s1');
    expect(defaultSectionFor([stock('a', 's1', 3), stock('a', 's2', 0)], 'a')).toBe('s2');
    expect(defaultSectionFor([stock('a', 's1', 3), stock('a', 's2', 1)], 'a')).toBeNull();
    expect(defaultSectionFor([], 'a')).toBeNull();
  });
});

describe('カゴ・箱の文字', () => {
  it('場所の文字に、箱の名前を足す。箱がなければそのまま（今までと同じ）', () => {
    expect(boxLabel('倉庫 > スチールラックA > 7番', { name: 'カードゲームの箱' })).toBe(
      '倉庫 > スチールラックA > 7番 > ▤ カードゲームの箱',
    );
    expect(boxLabel('倉庫 > スチールラックA > 7番', null)).toBe('倉庫 > スチールラックA > 7番');
    expect(boxLabel('倉庫', undefined)).toBe('倉庫');
  });

  it('箱の一覧を id で引ける。古いデータ（boxes がない）でも落ちない', () => {
    const box = { id: 'b1', sectionId: 's1', name: '箱', kind: 'box', sort: 1 } as const;
    expect(boxesById({ boxes: [box] }).get('b1')?.name).toBe('箱');
    expect(boxesById({}).size).toBe(0);
  });
});
