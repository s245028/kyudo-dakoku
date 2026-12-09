import type { InventoryItem, InventorySection, InventorySnapshot } from '@kyudo/core';
import { describe, expect, it } from 'vitest';
import type { AddedEntry } from './SectionAddSheet.tsx';
import { addToRows, initialRows } from './sectionRows.ts';

const section = { id: 's1', placeId: 'p1', shelfId: null, no: 1 } as unknown as InventorySection;
const item = {
  id: 'i1',
  name: 'ちいかわ',
  tracking: 'single',
  unit: '',
  status: 'provisional',
} as InventoryItem;

function snapshotWith(nos: number[]): InventorySnapshot {
  return {
    items: [item],
    stocks: [],
    units: nos.map((no) => ({
      id: `u${no}`,
      itemId: 'i1',
      no,
      sectionId: 's1',
      status: 'present',
      loan: null,
    })),
  } as unknown as InventorySnapshot;
}

const added = (target: InventoryItem | null): AddedEntry => ({
  item: target,
  name: 'ちいかわ',
  tracking: 'single',
  unit: '',
  amount: 2,
  level: 'ok',
});

describe('棚卸の区画：同じ名前を続けて足す', () => {
  it('1回目の保存のあとで足しても、前の1・2を残して3・4を増やす', () => {
    // 1回目：まだ備品がない。名前だけで足す
    const first = addToRows([], added(null), snapshotWith([]), section, null);
    expect(first[0]?.units.map((unit) => unit.no)).toEqual([1, 2]);
    // 保存で備品ができたあと、候補の「ちいかわ」を選んで足す
    const second = addToRows(first, added(item), snapshotWith([1, 2]), section, null);
    expect(second).toHaveLength(1);
    expect(second[0]?.itemId).toBe('i1');
    expect(second[0]?.units.map((unit) => [unit.no, unit.on])).toEqual([
      [1, true],
      [2, true],
      [3, true],
      [4, true],
    ]);
  });

  it('行が無くても、この区画にある物は中身を引き継ぐ（前の物を「ない」にしない）', () => {
    const rows = addToRows([], added(item), snapshotWith([1, 2]), section, null);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.units.map((unit) => unit.no)).toEqual([1, 2, 3, 4]);
    expect(initialRows(snapshotWith([1, 2]), section, null)[0]?.units).toHaveLength(2);
  });
});
