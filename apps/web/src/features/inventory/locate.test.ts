import { sectionNumbers, type InventorySnapshot } from '@kyudo/core';
import { describe, expect, it } from 'vitest';
import {
  canShowMini,
  colText,
  itemLocations,
  locationChip,
  locationChips,
  MINI_MAX_COLS,
  placesLine,
  positionText,
  rowText,
  sectionGrid,
} from './locate.ts';

describe('sectionGrid', () => {
  it('sectionNumbers と同じ並びになる', () => {
    for (const [rows, cols] of [
      [3, 5],
      [1, 4],
      [4, 1],
      [2, 7],
    ] as const) {
      for (const cell of sectionNumbers(rows, cols)) {
        expect(sectionGrid(cell.no, cols)).toEqual({ row: cell.row, col: cell.col });
      }
    }
  });
});

describe('positionText', () => {
  it('段：1段は言わない、2段は上段・下段、3段は中段、4段以上は数える', () => {
    expect(rowText(1, 1)).toBe('');
    expect([rowText(1, 2), rowText(2, 2)]).toEqual(['上段', '下段']);
    expect([rowText(1, 3), rowText(2, 3), rowText(3, 3)]).toEqual(['上段', '中段', '下段']);
    expect([rowText(1, 5), rowText(2, 5), rowText(4, 5), rowText(5, 5)]).toEqual([
      '上段',
      '上から2段目',
      '上から4段目',
      '下段',
    ]);
  });

  it('列：1列は言わない、はしは左はし・右はし、それ以外は左から数える', () => {
    expect(colText(1, 1)).toBe('');
    expect([colText(1, 5), colText(5, 5), colText(3, 5)]).toEqual([
      '左はし',
      '右はし',
      '左から3つ目',
    ]);
    expect([colText(1, 2), colText(2, 2)]).toEqual(['左はし', '右はし']);
  });

  it('組み合わせる', () => {
    expect(positionText(2, 2, 3, 5)).toBe('中段の左から2つ目');
    expect(positionText(1, 5, 3, 5)).toBe('上段の右はし');
    expect(positionText(3, 1, 3, 1)).toBe('下段');
    expect(positionText(1, 3, 1, 5)).toBe('左から3つ目');
  });
});

const snapshot = (): Pick<
  InventorySnapshot,
  'places' | 'shelves' | 'sections' | 'stocks' | 'units' | 'boxes'
> => ({
  places: [
    { id: 'p1', name: '倉庫', hasShelves: true, sort: 1 },
    { id: 'p2', name: '女子部室', hasShelves: false, sort: 2 },
    { id: 'p3', name: '別倉庫', hasShelves: true, sort: 3 },
  ],
  shelves: [
    { id: 'sA', placeId: 'p1', name: 'ラックA', rows: 3, cols: 5, sort: 1 },
    { id: 'sB', placeId: 'p1', name: 'ラックB', rows: 2, cols: 4, sort: 2 },
    { id: 's1', placeId: 'p3', name: 'ラック1', rows: 1, cols: 2, sort: 1 },
  ],
  sections: [
    ...sectionNumbers(3, 5)
      .filter((cell) => cell.no !== 12)
      .map((cell) => ({ id: `A${cell.no}`, placeId: 'p1', shelfId: 'sA', no: cell.no })),
    ...sectionNumbers(2, 4).map((cell) => ({
      id: `B${cell.no}`,
      placeId: 'p1',
      shelfId: 'sB',
      no: cell.no,
    })),
    ...sectionNumbers(1, 2).map((cell) => ({
      id: `C${cell.no}`,
      placeId: 'p3',
      shelfId: 's1',
      no: cell.no,
    })),
    { id: 'W', placeId: 'p2', shelfId: null, no: 1 },
  ],
  stocks: [],
  units: [],
});

const unit = (
  no: number,
  sectionId: string | null,
  loan = false,
  status: 'present' | 'missing' = 'present',
) =>
  ({
    id: `u${no}${sectionId}`,
    itemId: 'i',
    no,
    sectionId,
    status,
    loan: loan ? { memberName: '田中', dueOn: null } : null,
  }) as InventorySnapshot['units'][number];

describe('itemLocations（1点物）', () => {
  it('区画ごとに1つ。空きのある区画が先で、同じなら番号順。貸出中の物も出す', () => {
    const base = snapshot();
    base.units = [unit(1, 'A7', true), unit(2, 'B3'), unit(3, 'A7')];
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(locations.map((l) => [l.sectionId, l.contents])).toEqual([
      ['A7', { kind: 'single', nos: [1, 3], loans: [{ no: 1, who: '田中' }] }],
      ['B3', { kind: 'single', nos: [2], loans: [] }],
    ]);
    expect(locations[0]?.grid).toEqual({ row: 2, col: 2 });
  });

  it('全部貸出中の区画は、空きのある区画のあとに出す', () => {
    const base = snapshot();
    base.units = [unit(1, 'A7', true), unit(2, 'B3')];
    base.units.reverse();
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(locations.map((l) => l.sectionId)).toEqual(['B3', 'A7']);
  });

  it('置き場所のない物・見つからない物は出さない', () => {
    const base = snapshot();
    base.units = [unit(1, null), unit(2, 'A7', false, 'missing')];
    expect(itemLocations({ id: 'i', tracking: 'single' }, base)).toEqual([]);
  });

  it('棚のない場所は場所で1つ。表の材料はない', () => {
    const base = snapshot();
    base.units = [unit(1, 'W')];
    const [location] = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(location).toMatchObject({ shelf: null, grid: null, no: 0 });
    expect(location?.existing.size).toBe(0);
  });

  it('欠番のある棚は、ある区画の番号だけを持つ', () => {
    const base = snapshot();
    base.units = [unit(1, 'A7')];
    const [location] = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(location?.existing.has(12)).toBe(false);
    expect(location?.existing.has(7)).toBe(true);
    expect(location?.existing.size).toBe(14);
  });
});

describe('itemLocations（個数・残量）', () => {
  const stock = (
    sectionId: string,
    qty: number | null,
    level: 'ok' | 'low' | 'out' | null = null,
  ) => ({
    itemId: 'c',
    sectionId,
    qty,
    level,
  });

  it('数の多い区画が先。0の区画は、ほかに在庫があれば隠す', () => {
    const base = snapshot();
    base.stocks = [stock('A1', 2), stock('B3', 5), stock('W', 0)];
    const locations = itemLocations({ id: 'c', tracking: 'count' }, base);
    expect(locations.map((l) => l.sectionId)).toEqual(['B3', 'A1']);
  });

  it('全部0なら、0の区画を出す', () => {
    const base = snapshot();
    base.stocks = [stock('A1', 0), stock('B3', 0)];
    const locations = itemLocations({ id: 'c', tracking: 'count' }, base);
    expect(locations.map((l) => l.contents)).toEqual([
      { kind: 'count', qty: 0, zero: true },
      { kind: 'count', qty: 0, zero: true },
    ]);
  });

  it('残量は ある > 少ない の順', () => {
    const base = snapshot();
    base.stocks = [stock('A1', null, 'low'), stock('B3', null, 'ok')];
    const locations = itemLocations({ id: 'c', tracking: 'level' }, base);
    expect(locations.map((l) => l.sectionId)).toEqual(['B3', 'A1']);
  });
});

describe('札', () => {
  it('棚の札は「棚名-番号」、棚のない場所は場所名。別の置き場所にまたがると場所名が付く', () => {
    const base = snapshot();
    base.units = [unit(1, 'A7'), unit(2, 'C2'), unit(3, 'W')];
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(locations.map(locationChip)).toEqual(['ラックA-7', 'ラック1-2', '女子部室']);
    expect(locationChips(locations)).toEqual(['倉庫 ラックA-7', '別倉庫 ラック1-2', '女子部室']);
    expect(locationChips(locations.slice(0, 1))).toEqual(['ラックA-7']);
  });
});

describe('canShowMini', () => {
  it('列が多すぎる棚は、表を出さない', () => {
    const shelf = (cols: number) => ({ id: 's', placeId: 'p', name: '棚', rows: 2, cols, sort: 1 });
    expect(canShowMini(shelf(MINI_MAX_COLS))).toBe(true);
    expect(canShowMini(shelf(MINI_MAX_COLS + 1))).toBe(false);
    expect(canShowMini(null)).toBe(false);
  });
});

describe('placesLine', () => {
  it('番号まで出し、同じ棚は番号だけ続ける。3か所目からは「ほか」', () => {
    const base = snapshot();
    base.units = [unit(1, 'A7'), unit(2, 'A8'), unit(3, 'B3'), unit(4, 'W')];
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(placesLine(locations)).toBe('倉庫 ラックA-7・8 ・ ラックB-3 ほか');
    expect(placesLine(locations.slice(0, 2))).toBe('倉庫 ラックA-7・8');
  });

  it('棚のない場所は場所の名前だけ。別の置き場所には場所名が付く', () => {
    const base = snapshot();
    base.units = [unit(1, 'W'), unit(2, 'C2')];
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(placesLine(locations)).toBe('女子部室 ・ 別倉庫 ラック1-2');
  });

  it('置き場所がなければ空', () => {
    expect(placesLine([])).toBe('');
  });
});

describe('カゴ・箱', () => {
  const box = {
    id: 'b1',
    sectionId: 'A7',
    name: 'カードゲームの箱',
    kind: 'box',
    sort: 1,
  } as const;

  it('箱に入っていない物は、今までと同じ（箱の名前は付かない）', () => {
    const base = snapshot();
    base.units = [unit(1, 'A7')];
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(locations[0]?.boxes).toEqual([]);
    expect(placesLine(locations)).toBe('倉庫 ラックA-7');
  });

  it('箱に入っていれば、区画の札のあとに「 > ▤ 箱の名前」が付く。置き場所は区画のまま', () => {
    const base = snapshot();
    base.boxes = [box];
    base.units = [{ ...unit(1, 'A7'), boxId: 'b1' }, unit(2, 'A7')];
    const locations = itemLocations({ id: 'i', tracking: 'single' }, base);
    expect(locations).toHaveLength(1);
    expect(locations[0]?.sectionId).toBe('A7');
    expect(locations[0]?.boxes.map((entry) => entry.name)).toEqual(['カードゲームの箱']);
    expect(placesLine(locations)).toBe('倉庫 ラックA-7 > ▤ カードゲームの箱');
  });

  it('消耗品も、在庫の行の箱を引く。古いデータ（boxes がない）でも落ちない', () => {
    const base = snapshot();
    base.boxes = [box];
    base.stocks = [{ itemId: 'i', sectionId: 'A7', qty: 3, level: null, boxId: 'b1' }];
    expect(itemLocations({ id: 'i', tracking: 'count' }, base)[0]?.boxes).toHaveLength(1);
    delete base.boxes;
    expect(itemLocations({ id: 'i', tracking: 'count' }, base)[0]?.boxes).toEqual([]);
  });
});
