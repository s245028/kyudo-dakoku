import { describe, expect, it } from 'vitest';
import { pickerView } from './pickerState.ts';

const layout = {
  places: [
    { id: 'p1', name: '男子部室', hasShelves: true, sort: 0 },
    { id: 'p2', name: '倉庫', hasShelves: false, sort: 1 },
    { id: 'p3', name: '道場', hasShelves: true, sort: 2 },
    { id: 'p4', name: '安土', hasShelves: true, sort: 3 },
  ],
  shelves: [
    { id: 'sh1', placeId: 'p1', name: '棚A', rows: 1, cols: 2, sort: 0 },
    { id: 'sh2', placeId: 'p1', name: '棚B', rows: 1, cols: 2, sort: 1 },
    { id: 'sh4', placeId: 'p4', name: 'ラック', rows: 1, cols: 3, sort: 0 },
  ],
  sections: [
    { id: 'c1', placeId: 'p1', shelfId: 'sh1', no: 1 },
    { id: 'c2', placeId: 'p2', shelfId: null, no: 1 },
    { id: 'c3', placeId: 'p4', shelfId: 'sh4', no: 2 },
  ],
};

describe('置く場所の選び方', () => {
  it('開いた直後は、何も選んでいない（緑の札も、棚・番号の段もない）', () => {
    const view = pickerView(layout, null, '', '');
    expect(view.place).toBeNull();
    expect(view.shelf).toBeNull();
    expect(view.showShelves).toBe(false);
    expect(view.showNumbers).toBe(false);
    expect(view.path).toBeNull();
  });

  it('棚のある場所を押すと棚の段が出る。まだ番号は出ない', () => {
    const view = pickerView(layout, null, 'p1', '');
    expect(view.showShelves).toBe(true);
    expect(view.shelf).toBeNull();
    expect(view.showNumbers).toBe(false);
  });

  it('棚が1つだけの場所は、その棚を選んだことにして番号を出す', () => {
    const view = pickerView(layout, null, 'p4', '');
    expect(view.shelf?.id).toBe('sh4');
    expect(view.showNumbers).toBe(true);
  });

  it('「棚あり」で棚がまだ1つもない場所は、説明を出す', () => {
    const view = pickerView(layout, null, 'p3', '');
    expect(view.noShelves).toBe(true);
    expect(view.showShelves).toBe(false);
  });

  it('番号まで選ぶと「場所 > 棚 > 番号」。棚なしの場所は場所だけ', () => {
    expect(pickerView(layout, 'c1', 'p1', 'sh1').path).toBe('男子部室 > 棚A > 1番');
    expect(pickerView(layout, 'c2', 'p2', '').path).toBe('倉庫');
    expect(pickerView(layout, 'c2', 'p2', '').noShelves).toBe(false);
  });
});
