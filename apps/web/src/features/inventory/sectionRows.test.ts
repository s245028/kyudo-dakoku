import type { InventoryItem, InventorySection, InventorySnapshot } from '@kyudo/core';
import { describe, expect, it } from 'vitest';
import type { AddedEntry } from './SectionAddSheet.tsx';
import { addToRows, groupEntries, initialRows } from './sectionRows.ts';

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

describe('棚卸の区画：箱ごとに並べる', () => {
  const box = { id: 'b1', sectionId: 's1', name: '箱', kind: 'box', sort: 1 } as const;
  const cup = { ...item, id: 'i2', name: '弦', tracking: 'count', unit: '本' } as InventoryItem;
  const base = (boxId: string | null) =>
    ({
      items: [item, cup],
      boxes: [box, { ...box, id: 'b2', sectionId: 's2', name: '別の区画' }],
      units: [1, 2, 3].map((no) => ({
        id: `u${no}`,
        itemId: 'i1',
        no,
        sectionId: 's1',
        status: 'present',
        boxId: no === 2 ? boxId : null,
        loan: null,
      })),
      stocks: [{ itemId: 'i2', sectionId: 's1', qty: 4, level: null, boxId }],
    }) as unknown as InventorySnapshot;

  it('箱のない区画は、今までと同じ並びで、全部が「箱に入っていない物」', () => {
    const snapshot = { ...base(null), boxes: [] } as InventorySnapshot;
    const groups = groupEntries(initialRows(snapshot, section, null), snapshot, 's1');
    expect(groups.boxes).toEqual([]);
    expect(groups.loose.map((entry) => entry.key)).toEqual(['i1:1', 'i1:2', 'i1:3', 'i2']);
  });

  it('箱に入っていない物が先、そのあとに箱ごと。ほかの区画の箱は出ず、空の箱も出る', () => {
    const snapshot = base('b1');
    const groups = groupEntries(initialRows(snapshot, section, null), snapshot, 's1');
    expect(groups.loose.map((entry) => entry.key)).toEqual(['i1:1', 'i1:3']);
    expect(groups.boxes.map((group) => group.box.id)).toEqual(['b1']);
    expect(groups.boxes[0]?.entries.map((entry) => entry.key)).toEqual(['i1:2', 'i2']);
    expect(groups.boxes[0]?.entries.map((entry) => entry.target)).toEqual([
      { unitId: 'u2' },
      { itemId: 'i2' },
    ]);
    const empty = { ...snapshot, units: [], stocks: [] } as unknown as InventorySnapshot;
    expect(groupEntries([], empty, 's1').boxes).toHaveLength(1);
  });

  it('まだ保存していない行は、箱に入れる先（target）がない', () => {
    const snapshot = base(null);
    const rows = addToRows([], { ...added(null), name: '新しい物' }, snapshot, section, null);
    expect(groupEntries(rows, snapshot, 's1').loose.every((entry) => entry.target === null)).toBe(
      true,
    );
  });
});
