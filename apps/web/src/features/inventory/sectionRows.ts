import {
  LEVEL_LABELS,
  nextUnitNo,
  normalizeItemName,
  type InventoryBaseline,
  type InventoryBox,
  type InventorySection,
  type InventorySnapshot,
  type InventoryTracking,
  type StockLevel,
} from '@kyudo/core';
import type { AddedEntry } from './SectionAddSheet.tsx';

export type UnitRow = { no: number; on: boolean; loanedBy: string | null };
export type Row = {
  key: string;
  itemId: string | null;
  name: string;
  tracking: InventoryTracking;
  unit: string;
  qty: number;
  level: StockLevel;
  units: UnitRow[];
  /** 前回の数・残量（棚卸を始めた時点）。なければ null */
  prev: string | null;
  isNew: boolean;
  /** 作ったばかり（仮）の備品。数え方を変えられる */
  provisional: boolean;
  dirty: boolean;
  rev: number;
};

function prevText(
  baseline: InventoryBaseline | null,
  itemId: string,
  sectionId: string,
  tracking: InventoryTracking,
  unit: string,
): string | null {
  if (!baseline) return null;
  if (tracking === 'single') {
    const count = baseline.units.filter(
      (entry) => entry.itemId === itemId && entry.sectionId === sectionId,
    ).length;
    return count === 0 ? null : `${count}点`;
  }
  const stock = baseline.stocks.find(
    (entry) => entry.itemId === itemId && entry.sectionId === sectionId,
  );
  if (!stock) return null;
  if (tracking === 'count') return `${stock.qty ?? 0}${unit}`;
  return stock.level ? LEVEL_LABELS[stock.level] : null;
}

export function initialRows(
  snapshot: InventorySnapshot,
  section: InventorySection,
  baseline: InventoryBaseline | null,
): Row[] {
  const rows: Row[] = [];
  for (const item of snapshot.items) {
    const stock = snapshot.stocks.find(
      (entry) => entry.itemId === item.id && entry.sectionId === section.id,
    );
    const wasHere = (no: number) =>
      baseline?.units.some(
        (entry) => entry.itemId === item.id && entry.no === no && entry.sectionId === section.id,
      ) ?? false;
    const units = snapshot.units
      .filter(
        (unit) =>
          unit.itemId === item.id &&
          ((unit.sectionId === section.id && unit.status === 'present') ||
            (unit.status === 'missing' && wasHere(unit.no))),
      )
      .map((unit) => ({
        no: unit.no,
        on: unit.status === 'present',
        loanedBy: unit.loan?.memberName ?? null,
      }));
    if (!stock && units.length === 0) continue;
    rows.push({
      key: item.id,
      itemId: item.id,
      name: item.name,
      tracking: item.tracking,
      unit: item.unit,
      qty: stock?.qty ?? 0,
      level: stock?.level ?? 'ok',
      units,
      prev: prevText(baseline, item.id, section.id, item.tracking, item.unit),
      isNew: item.status === 'provisional' && (baseline?.stocks.length ?? 0) > 0,
      provisional: item.status === 'provisional',
      dirty: false,
      rev: 0,
    });
  }
  return rows;
}

/** 次に振る番号。ほかの区画・見つからない物・直前に足した物も含めて、いちばん大きい番号の次 */
export function nextNoIn(
  snapshot: InventorySnapshot,
  rows: readonly Row[],
  itemId: string | null,
): number {
  const local = rows.find((row) => row.itemId === itemId && itemId !== null)?.units ?? [];
  const known = snapshot.units.filter((unit) => unit.itemId === itemId).map((unit) => unit.no);
  return nextUnitNo([...known, ...local.map((unit) => unit.no)]);
}

/** 「足す」を行に反映する。同じ備品の行があればそこへ足し、無ければ（この区画の中身を引き継いで）行を作る */
export function addToRows(
  rows: Row[],
  entry: AddedEntry,
  snapshot: InventorySnapshot,
  section: InventorySection,
  baseline: InventoryBaseline | null,
): Row[] {
  const key = entry.item?.id ?? `new:${entry.name}`;
  {
    const current = rows;
    // 同じ備品の行があれば、そこへ足す。保存のあとで備品の id がついた行も、名前で同じ物と見る
    const sameName = (row: Row) =>
      normalizeItemName(row.name) === normalizeItemName(entry.item?.name ?? entry.name);
    const existing =
      current.find((row) => row.key === key) ??
      current.find((row) => row.itemId === null && sameName(row)) ??
      current.find((row) => entry.item === null && row.itemId !== null && sameName(row));
    // 行が無くても、この区画にすでにある備品なら、いまの中身（番号）を引き継ぐ。無いと、前の物を「ない」にしてしまう
    const seeded =
      existing ??
      (entry.item
        ? initialRows(snapshot, section, baseline).find((row) => row.itemId === entry.item?.id)
        : undefined);
    if (!seeded) {
      const first = nextNoIn(snapshot, current, entry.item?.id ?? null);
      return [
        ...current,
        {
          key,
          itemId: entry.item?.id ?? null,
          name: entry.name,
          tracking: entry.tracking,
          unit: entry.unit,
          qty: entry.amount,
          level: entry.level,
          units: Array.from({ length: entry.tracking === 'single' ? entry.amount : 0 }, (_, i) => ({
            no: first + i,
            on: true,
            loanedBy: null,
          })),
          prev: null,
          isNew: entry.item === null,
          provisional: entry.item === null || entry.item.status === 'provisional',
          dirty: true,
          rev: 1,
        },
      ];
    }
    const itemId = seeded.itemId ?? entry.item?.id ?? null;
    const first = nextNoIn(snapshot, current, itemId);
    const merged: Row = {
      ...seeded,
      itemId,
      qty: seeded.tracking === 'count' ? seeded.qty + entry.amount : seeded.qty,
      level: seeded.tracking === 'level' ? entry.level : seeded.level,
      units:
        seeded.tracking === 'single'
          ? [
              ...seeded.units,
              ...Array.from({ length: entry.amount }, (_, i) => ({
                no: first + i,
                on: true,
                loanedBy: null,
              })),
            ]
          : seeded.units,
      dirty: true,
      rev: seeded.rev + 1,
    };
    return existing
      ? current.map((row) => (row === existing ? merged : row))
      : [...current, merged];
  }
}

/** 数え方を変えた行。いまの数を引き継ぐ（1点物は「ある」の数、残量は1）。サーバーの変え方と同じ */
export function retrackRow(row: Row, tracking: InventoryTracking): Row {
  const amount =
    row.tracking === 'single'
      ? row.units.filter((unit) => unit.on).length
      : row.tracking === 'count'
        ? row.qty
        : 1;
  return {
    ...row,
    tracking,
    unit: row.unit === '' ? '個' : row.unit,
    qty: tracking === 'count' ? amount : 0,
    level: 'ok',
    units:
      tracking === 'single'
        ? Array.from({ length: Math.min(amount, 99) }, (_, i) => ({
            no: i + 1,
            on: true,
            loanedBy: null,
          }))
        : [],
    prev: null,
    dirty: false,
  };
}

/** 区画の中の1つの行（1点物は1つずつ、消耗品は備品1つ）。箱に入っていれば boxId がある */
export type RowEntry = {
  key: string;
  row: Row;
  /** 1点物のときだけ */
  unit: UnitRow | null;
  boxId: string | null;
  /** サーバーでの指し先（まだ保存していない物は null＝箱には入れられない）。1点物は unitId、消耗品は itemId */
  target: { unitId: string } | { itemId: string } | null;
};

export type SectionGroups = {
  /** 箱に入っていない物 */
  loose: RowEntry[];
  /** この区画の箱。空の箱も出す。並びは箱の sort と名前 */
  boxes: { box: InventoryBox; entries: RowEntry[] }[];
};

/** 区画の中身を「箱に入っていない物」→「箱ごと（箱の中身）」に分ける。箱がなければ、今までと同じ並び */
export function groupEntries(
  rows: readonly Row[],
  snapshot: Pick<InventorySnapshot, 'boxes' | 'units' | 'stocks'>,
  sectionId: string,
): SectionGroups {
  const entries: RowEntry[] = rows.flatMap((row): RowEntry[] => {
    if (row.tracking === 'single') {
      return row.units.map((unit) => {
        const saved = row.itemId
          ? snapshot.units.find(
              (entry) =>
                entry.itemId === row.itemId &&
                entry.no === unit.no &&
                entry.sectionId === sectionId,
            )
          : undefined;
        return {
          key: `${row.key}:${unit.no}`,
          row,
          unit,
          boxId: saved?.boxId ?? null,
          target: saved ? { unitId: saved.id } : null,
        };
      });
    }
    const saved = row.itemId
      ? snapshot.stocks.find(
          (entry) => entry.itemId === row.itemId && entry.sectionId === sectionId,
        )
      : undefined;
    return [
      {
        key: row.key,
        row,
        unit: null,
        boxId: saved?.boxId ?? null,
        target: saved && row.itemId ? { itemId: row.itemId } : null,
      },
    ];
  });
  const boxes = (snapshot.boxes ?? [])
    .filter((box) => box.sectionId === sectionId)
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ja'));
  const inBox = new Set(boxes.map((box) => box.id));
  return {
    loose: entries.filter((entry) => entry.boxId === null || !inBox.has(entry.boxId)),
    boxes: boxes.map((box) => ({
      box,
      entries: entries.filter((entry) => entry.boxId === box.id),
    })),
  };
}
