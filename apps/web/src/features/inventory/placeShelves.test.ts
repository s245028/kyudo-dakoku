import { describe, expect, it } from 'vitest';
import { placeShelvesView } from './placeShelves.ts';

const place = (id: string, hasShelves: boolean) => ({ id, name: id, hasShelves, sort: 0 });
const shelf = (placeId: string) => ({
  id: `${placeId}-s`,
  placeId,
  name: '棚',
  rows: 1,
  cols: 1,
  sort: 0,
});
const none = { shelves: [], sections: [], stocks: [], units: [] };

describe('置き場所の棚あり／棚なしの切り替えの出し方', () => {
  it('棚あり・棚0：「棚なしにする」が出る。説明は「棚がまだありません」', () => {
    const view = placeShelvesView(place('a', true), none);
    expect(view.canMakeFlat).toBe(true);
    expect(view.canMakeShelved).toBe(false);
    expect(view.detail).toBe('棚がまだありません');
  });

  it('棚がある場所：「棚なしにする」は出ない。説明は「棚 2つ」', () => {
    const view = placeShelvesView(place('a', true), {
      ...none,
      shelves: [shelf('a'), { ...shelf('a'), id: 'x' }],
    });
    expect(view.canMakeFlat).toBe(false);
    expect(view.detail).toBe('棚 2つ');
  });

  it('棚なしで空：「棚ありにする」が出る', () => {
    const view = placeShelvesView(place('b', false), {
      ...none,
      sections: [{ id: 'c', placeId: 'b', shelfId: null, no: 1 }],
    });
    expect(view.canMakeShelved).toBe(true);
    expect(view.detail).toBe('まるごと1区画');
  });

  it('棚なしで中に在庫の行（0の行も）や1点物がある：「棚ありにする」は出ない。品数を出す', () => {
    const sections = [{ id: 'c', placeId: 'b', shelfId: null, no: 1 }];
    const zero = placeShelvesView(place('b', false), {
      ...none,
      sections,
      stocks: [{ itemId: 'i', sectionId: 'c', qty: 0, level: null }],
    });
    expect(zero.canMakeShelved).toBe(false);
    expect(zero.detail).toBe('まるごと1区画・中に1品');
    const single = placeShelvesView(place('b', false), {
      ...none,
      sections,
      units: [{ id: 'u', itemId: 'j', no: 1, sectionId: 'c', status: 'present', loan: null }],
    });
    expect(single.canMakeShelved).toBe(false);
  });
});
