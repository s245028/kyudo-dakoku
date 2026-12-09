import {
  LEVEL_LABELS,
  nextUnitNo,
  STOCK_LEVELS,
  TRACKING_LABELS,
  type InventoryBaseline,
  type InventorySection,
  type InventorySnapshot,
  type InventoryTracking,
  type StockLevel,
} from '@kyudo/core';
import { useEffect, useRef, useState } from 'react';
import { NumberInput } from './NumberInput.tsx';
import { SectionAddSheet, type AddedEntry } from './SectionAddSheet.tsx';
import { UnitNo } from './UnitNo.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 鍵を持っている間、動きがなくても取りっぱなしにならないよう、この間隔で鍵の時刻を更新する（ms） */
const LOCK_REFRESH_MS = 5 * 60 * 1000;
/** 押してから、この間なにも押さなければ、その場で保存する（ms） */
const AUTOSAVE_MS = 600;

type UnitRow = { no: number; on: boolean; loanedBy: string | null };
type Row = {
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

function initialRows(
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
      dirty: false,
      rev: 0,
    });
  }
  return rows;
}

/** 区画の中。名前＋種類の札＋前回、右端に操作。押したらその場で保存。足すときはシート */
export function SectionEditor({
  snapshot,
  baseline,
  section,
  title,
  readOnly,
  busyName,
  sending,
  problem,
  act,
  onBack,
  onNext,
}: {
  snapshot: InventorySnapshot;
  baseline: InventoryBaseline | null;
  section: InventorySection;
  title: string;
  readOnly: boolean;
  busyName: string | null;
  sending: boolean;
  problem: string;
  act: Act;
  onBack: () => void;
  onNext: (() => void) | null;
}) {
  const [rows, setRows] = useState(() => initialRows(snapshot, section, baseline));
  const [locked, setLocked] = useState(false);
  const [adding, setAdding] = useState(false);
  const lockError = useLockHolder(section.id, readOnly, act, setLocked);
  // 1回目の棚卸（前回がない）では、全部が新規なので「新規」の札は出さない
  const showNew = snapshot.hasConfirmed;

  const patch = (key: string, change: (row: Row) => Row) =>
    setRows((current) =>
      current.map((row) =>
        row.key === key ? { ...change(row), dirty: true, rev: row.rev + 1 } : row,
      ),
    );

  const entryOf = (row: Row) => ({
    itemId: row.itemId,
    name: row.name,
    tracking: row.tracking,
    unit: row.unit,
    qty: row.tracking === 'count' ? row.qty : null,
    level: row.tracking === 'level' ? row.level : null,
    unitNos:
      row.tracking === 'single'
        ? row.units.filter((unit) => unit.on || unit.loanedBy !== null).map((unit) => unit.no)
        : null,
  });

  const savedRevs = useRef(new Map<string, number>());
  async function save(): Promise<boolean> {
    const sent = rows.filter((row) => row.dirty);
    if (sent.length === 0) return true;
    return act('inventory-stock-set', { sectionId: section.id, entries: sent.map(entryOf) }, () => {
      for (const row of sent) savedRevs.current.set(row.key, row.rev);
      setRows((current) =>
        current.map((row) =>
          savedRevs.current.get(row.key) === row.rev ? { ...row, dirty: false } : row,
        ),
      );
    });
  }

  // 押してから少し待って、その場で保存する（保存のボタンはない）
  const pending = rows
    .filter((row) => row.dirty)
    .map((row) => `${row.key}:${row.rev}`)
    .join();
  useEffect(() => {
    if (!locked || pending === '') return;
    const timer = window.setTimeout(() => void save(), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
    // 押した内容（pending）が変わったときだけ、待ち直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, locked]);

  async function finish() {
    if (!(await save())) return;
    await act('inventory-done', { sectionId: section.id }, () => (onNext ? onNext() : onBack()));
  }

  async function leave() {
    if (locked) await act('inventory-release', { sectionId: section.id });
    onBack();
  }

  const nextNoFor = (itemId: string | null) => {
    const local = rows.find((row) => row.itemId === itemId && itemId !== null)?.units ?? [];
    const known = snapshot.units.filter((unit) => unit.itemId === itemId).map((unit) => unit.no);
    return nextUnitNo([...known, ...local.map((unit) => unit.no)]);
  };

  function addEntry(entry: AddedEntry) {
    const key = entry.item?.id ?? `new:${entry.name}`;
    setRows((current) => {
      const existing = current.find((row) => row.key === key);
      if (!existing) {
        const first = nextNoFor(entry.item?.id ?? null);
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
            units: Array.from(
              { length: entry.tracking === 'single' ? entry.amount : 0 },
              (_, i) => ({
                no: first + i,
                on: true,
                loanedBy: null,
              }),
            ),
            prev: null,
            isNew: entry.item === null,
            dirty: true,
            rev: 1,
          },
        ];
      }
      return current.map((row) => {
        if (row.key !== key) return row;
        const first = nextNoFor(row.itemId);
        return {
          ...row,
          qty: row.tracking === 'count' ? row.qty + entry.amount : row.qty,
          level: row.tracking === 'level' ? entry.level : row.level,
          units:
            row.tracking === 'single'
              ? [
                  ...row.units,
                  ...Array.from({ length: entry.amount }, (_, i) => ({
                    no: first + i,
                    on: true,
                    loanedBy: null,
                  })),
                ]
              : row.units,
          dirty: true,
          rev: row.rev + 1,
        };
      });
    });
  }

  const count = rows.reduce(
    (sum, row) => sum + (row.tracking === 'single' ? row.units.length : 1),
    0,
  );
  return (
    <div className="section-editor">
      <button type="button" className="inventory-back" onClick={() => void leave()}>
        ‹ 棚卸
      </button>
      <div className={locked ? 'inventory-lock is-mine' : 'inventory-lock'}>
        <span>
          {locked
            ? '🔒 あなたが作業中　ほかの人はこの区画を見るだけ'
            : readOnly
              ? '見るだけ'
              : '鍵を取っています…'}
        </span>
        {locked && (
          <button type="button" className="inventory-link" onClick={() => void leave()}>
            作業をやめる
          </button>
        )}
      </div>
      {readOnly && busyName && (
        <p className="inventory-note">{busyName}さんが作業中です。見るだけにしています。</p>
      )}
      <div className="section-editor-head">
        <h3>{title}</h3>
        <span className="inventory-total">{count}品</span>
      </div>
      <p className="form-error" role="alert">
        {lockError || problem}
      </p>
      <ul className="section-list">
        {rows.length === 0 && (
          <li className="inventory-empty">この区画には、まだ何も入れていません。</li>
        )}
        {rows.flatMap((row) =>
          row.tracking === 'single'
            ? row.units.map((unit) => (
                <li key={`${row.key}:${unit.no}`} className="section-row">
                  <span className="section-main">
                    <span className="section-name">
                      {row.name} <UnitNo no={unit.no} />
                      <span className="inventory-tag">{TRACKING_LABELS.single}</span>
                      {showNew && row.isNew && <span className="inventory-tag">新規</span>}
                    </span>
                    <span className="inv-sub">
                      {unit.loanedBy
                        ? `貸出中（${unit.loanedBy}）・数えなくてよい`
                        : row.prev
                          ? `前回 ${row.prev}`
                          : ''}
                    </span>
                  </span>
                  {unit.loanedBy ? (
                    <span className="inventory-badge">貸出中</span>
                  ) : (
                    <div className="level-switch" role="group" aria-label={`${row.name}${unit.no}`}>
                      <button
                        type="button"
                        disabled={!locked}
                        className={unit.on ? 'level-item is-picked is-level-ok' : 'level-item'}
                        onClick={() =>
                          patch(row.key, (current) => ({
                            ...current,
                            units: current.units.map((u) =>
                              u.no === unit.no ? { ...u, on: true } : u,
                            ),
                          }))
                        }
                      >
                        あった
                      </button>
                      <button
                        type="button"
                        disabled={!locked}
                        className={!unit.on ? 'level-item is-picked is-level-out' : 'level-item'}
                        onClick={() =>
                          patch(row.key, (current) => ({
                            ...current,
                            units: current.units.map((u) =>
                              u.no === unit.no ? { ...u, on: false } : u,
                            ),
                          }))
                        }
                      >
                        ない
                      </button>
                    </div>
                  )}
                </li>
              ))
            : [
                <li key={row.key} className="section-row">
                  <span className="section-main">
                    <span className="section-name">
                      {row.name}
                      <span className="inventory-tag">{TRACKING_LABELS[row.tracking]}</span>
                      {showNew && row.isNew && <span className="inventory-tag">新規</span>}
                    </span>
                    <span className="inv-sub">
                      {row.prev ? `前回 ${row.prev}` : row.dirty ? 'いま足した' : ''}
                    </span>
                  </span>
                  {row.tracking === 'level' ? (
                    <div className="level-switch" role="group" aria-label={`${row.name}の残量`}>
                      {STOCK_LEVELS.map((level) => (
                        <button
                          key={level}
                          type="button"
                          disabled={!locked}
                          className={
                            row.level === level
                              ? `level-item is-picked is-level-${level}`
                              : 'level-item'
                          }
                          onClick={() => patch(row.key, (current) => ({ ...current, level }))}
                        >
                          {LEVEL_LABELS[level]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="section-count">
                      <NumberInput
                        label={`${row.name}の数`}
                        value={row.qty}
                        disabled={!locked}
                        onChange={(qty) => patch(row.key, (current) => ({ ...current, qty }))}
                      />
                      <span className="inv-sub">{row.unit}</span>
                    </span>
                  )}
                </li>,
              ],
        )}
      </ul>
      {!readOnly && (
        <button
          type="button"
          className="inventory-dashed"
          disabled={!locked}
          onClick={() => setAdding(true)}
        >
          ＋ この区画で見つけた備品を足す
        </button>
      )}
      {!readOnly && (
        <div className="section-footer">
          <span className="inventory-hint">押したらその場で保存</span>
          <button type="button" disabled={sending || !locked} onClick={() => void finish()}>
            {onNext ? '済にして次へ' : '済にする'}
          </button>
        </div>
      )}
      <SectionAddSheet
        open={adding}
        snapshot={snapshot}
        sectionTitle={title}
        nextNoFor={nextNoFor}
        disabled={!locked}
        onAdd={addEntry}
        onClose={() => setAdding(false)}
      />
    </div>
  );
}

/** 区画の鍵を取り、持っている間は一定の間隔で更新する。閉じるときに放す */
function useLockHolder(
  sectionId: string,
  readOnly: boolean,
  act: Act,
  onLocked: (ok: boolean) => void,
) {
  const [error, setError] = useState('');
  useEffect(() => {
    if (readOnly) return;
    let alive = true;
    const take = async (takeOver: boolean) => {
      const ok = await act('inventory-lock', { sectionId, takeOver });
      if (alive) onLocked(ok);
      return ok;
    };
    void take(true).then((ok) => {
      if (alive && !ok) setError('この区画の鍵を取れませんでした。');
    });
    const timer = window.setInterval(() => void take(true), LOCK_REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // 区画を開いている間だけ動かす
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionId, readOnly]);
  return error;
}
