import {
  BOX_KIND_LABELS,
  LEVEL_LABELS,
  normalizeItemName,
  STOCK_LEVELS,
  TRACKING_LABELS,
  type InventoryBaseline,
  type InventorySection,
  type InventorySnapshot,
  type InventoryTracking,
} from '@kyudo/core';
import { useEffect, useRef, useState } from 'react';
import { BoxSheet } from './BoxSheet.tsx';
import { BoxView } from './BoxView.tsx';
import { NumberInput } from './NumberInput.tsx';
import { SectionAddSheet, type AddedEntry } from './SectionAddSheet.tsx';
import { SectionRowTools } from './SectionRowTools.tsx';
import {
  addToRows,
  groupEntries,
  initialRows,
  nextNoIn,
  retrackRow,
  type Row,
  type RowEntry,
} from './sectionRows.ts';
import { UnitNo } from './UnitNo.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 鍵を持っている間、動きがなくても取りっぱなしにならないよう、この間隔で鍵の時刻を更新する（ms） */
const LOCK_REFRESH_MS = 5 * 60 * 1000;
/** 押してから、この間なにも押さなければ、その場で保存する（ms） */
const AUTOSAVE_MS = 600;
/** 行をこの間おさえつづけると、まとめて選ぶモードになる（ms） */
const LONG_PRESS_MS = 500;

/** 区画の中。名前＋種類の札＋前回、右端に操作。押したらその場で保存。足すときはシート */
export function SectionEditor({
  snapshot,
  baseline,
  section,
  title,
  readOnly,
  doneNote,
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
  /** 済にしていた区画を直しているときの案内（済にした日） */
  doneNote: string | null;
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
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [boxing, setBoxing] = useState<'put' | 'make' | null>(null);
  const [openBoxId, setOpenBoxId] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const pressTimer = useRef<number | null>(null);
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

  const nextNoFor = (itemId: string | null) => nextNoIn(snapshot, rows, itemId);

  /** サーバーが知っている備品の id（保存のあとで id のついた、この画面の行も同じ物と見る） */
  const serverId = (row: Row) =>
    row.itemId ??
    snapshot.items.find((item) => normalizeItemName(item.name) === normalizeItemName(row.name))
      ?.id ??
    null;

  /** この区画から消す。1点物は番号を渡せば、その1つだけ */
  async function removeRow(row: Row, no?: number) {
    const itemId = serverId(row);
    if (itemId !== null) {
      if (!(await save())) return;
      const params =
        no === undefined
          ? { sectionId: section.id, itemId }
          : { sectionId: section.id, itemId, no };
      if (!(await act('inventory-stock-remove', params))) return;
    }
    setRows((current) =>
      current.flatMap((entry) => {
        if (entry.key !== row.key) return [entry];
        if (no === undefined) return [];
        const units = entry.units.filter((unit) => unit.no !== no);
        return units.length === 0 ? [] : [{ ...entry, units }];
      }),
    );
  }

  /** 数え方を変える。サーバーで数を引き継いでから、この画面の行も同じに直す */
  async function retrack(row: Row, tracking: InventoryTracking) {
    const itemId = serverId(row);
    if (itemId === null) {
      setRows((current) =>
        current.map((entry) =>
          entry.key === row.key
            ? { ...retrackRow(entry, tracking), dirty: true, rev: entry.rev + 1 }
            : entry,
        ),
      );
      return;
    }
    if (!(await save())) return;
    const changed = retrackRow(row, tracking);
    const done = await act('inventory-stock-retrack', {
      sectionId: section.id,
      itemId,
      tracking,
      unit: changed.unit,
    });
    if (!done) return;
    setRows((current) =>
      current.map((entry) =>
        entry.key === row.key ? { ...retrackRow(entry, tracking), itemId } : entry,
      ),
    );
  }

  const addEntry = (entry: AddedEntry) =>
    setRows((current) => addToRows(current, entry, snapshot, section, baseline));

  const groups = groupEntries(rows, snapshot, section.id);
  const allEntries = [...groups.loose, ...groups.boxes.flatMap((group) => group.entries)];
  const pickedEntries = allEntries.filter((entry) => picked.has(entry.key) && entry.target);
  const idsOf = (entries: readonly RowEntry[]) => ({
    unitIds: entries.flatMap((entry) =>
      entry.target && 'unitId' in entry.target ? [entry.target.unitId] : [],
    ),
    stockItemIds: entries.flatMap((entry) =>
      entry.target && 'itemId' in entry.target ? [entry.target.itemId] : [],
    ),
  });
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const togglePick = (key: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  /** 選んだ物を、いまの箱から出す（箱ごとに出す） */
  async function takeOut() {
    const byBox = new Map<string, RowEntry[]>();
    for (const entry of pickedEntries) {
      if (entry.boxId) byBox.set(entry.boxId, [...(byBox.get(entry.boxId) ?? []), entry]);
    }
    for (const [boxId, entries] of byBox) {
      if (!(await act('inventory-box-take', { boxId, ...idsOf(entries) }))) return;
    }
    stopSelecting();
  }
  const clearPress = () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  /** 行を長押しすると、選ぶモードになる */
  const startPress = (key: string) => {
    if (readOnly || !locked || selecting) return;
    clearPress();
    pressTimer.current = window.setTimeout(() => {
      setSelecting(true);
      setPicked(new Set([key]));
    }, LONG_PRESS_MS);
  };
  const toggleFold = (boxId: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(boxId)) next.add(boxId);
      return next;
    });

  /** 区画の中の1行。選ぶモードでは、入力の部品のかわりにチェックを出す */
  const renderEntry = (entry: RowEntry) => {
    const { row, unit } = entry;
    const press = {
      onPointerDown: () => startPress(entry.key),
      onPointerUp: clearPress,
      onPointerLeave: clearPress,
      onPointerCancel: clearPress,
    };
    const check = selecting && (
      <input
        type="checkbox"
        className="section-pick"
        aria-label={`${row.name}${unit ? `${unit.no}番` : ''}を選ぶ`}
        checked={picked.has(entry.key)}
        disabled={entry.target === null}
        onChange={() => togglePick(entry.key)}
      />
    );
    if (unit) {
      return (
        <li key={entry.key} className="section-row" {...press}>
          {check}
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
            {!readOnly && !selecting && !unit.loanedBy && (
              <SectionRowTools
                tracking={row.tracking}
                canRetrack={row.provisional && row.units[0]?.no === unit.no}
                removeLabel={`${row.name}${unit.no}番`}
                disabled={!locked || sending}
                onRemove={() => void removeRow(row, unit.no)}
                onRetrack={(tracking) => void retrack(row, tracking)}
              />
            )}
          </span>
          {selecting ? null : unit.loanedBy ? (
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
                    units: current.units.map((u) => (u.no === unit.no ? { ...u, on: true } : u)),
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
                    units: current.units.map((u) => (u.no === unit.no ? { ...u, on: false } : u)),
                  }))
                }
              >
                ない
              </button>
            </div>
          )}
        </li>
      );
    }
    return (
      <li key={entry.key} className="section-row" {...press}>
        {check}
        <span className="section-main">
          <span className="section-name">
            {row.name}
            <span className="inventory-tag">{TRACKING_LABELS[row.tracking]}</span>
            {showNew && row.isNew && <span className="inventory-tag">新規</span>}
          </span>
          <span className="inv-sub">
            {row.prev ? `前回 ${row.prev}` : row.dirty ? 'いま足した' : ''}
          </span>
          {!readOnly && !selecting && (
            <SectionRowTools
              tracking={row.tracking}
              canRetrack={row.provisional}
              removeLabel={row.name}
              disabled={!locked || sending}
              onRemove={() => void removeRow(row)}
              onRetrack={(tracking) => void retrack(row, tracking)}
            />
          )}
        </span>
        {selecting ? null : row.tracking === 'level' ? (
          <div className="level-switch" role="group" aria-label={`${row.name}の残量`}>
            {STOCK_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                disabled={!locked}
                className={
                  row.level === level ? `level-item is-picked is-level-${level}` : 'level-item'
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
      </li>
    );
  };

  const count = rows.reduce(
    (sum, row) => sum + (row.tracking === 'single' ? row.units.length : 1),
    0,
  );
  const openBox = openBoxId ? snapshot.boxes?.find((entry) => entry.id === openBoxId) : undefined;
  if (openBox) {
    return (
      <BoxView
        snapshot={snapshot}
        box={openBox}
        canOperate={locked && !readOnly}
        sending={sending}
        problem={problem}
        act={act}
        backLabel={title}
        onBack={() => setOpenBoxId(null)}
      />
    );
  }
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
      {doneNote && !readOnly && (
        <p className="inventory-note">
          {doneNote}に済にした区画です。直したら、もう一度「済にする」を押します。
        </p>
      )}
      {readOnly && busyName && (
        <p className="inventory-note">{busyName}さんが作業中です。見るだけにしています。</p>
      )}
      <div className="section-editor-head">
        <h3>{title}</h3>
        <span className="inventory-total">{count}品</span>
        {!readOnly && !selecting && allEntries.length > 0 && (
          <button
            type="button"
            className="inventory-link"
            disabled={!locked}
            onClick={() => setSelecting(true)}
          >
            選ぶ
          </button>
        )}
      </div>
      <p className="form-error" role="alert">
        {lockError || problem}
      </p>
      {(groups.loose.length > 0 || groups.boxes.length === 0) && (
        <ul className="section-list">
          {rows.length === 0 && (
            <li className="inventory-empty">この区画には、まだ何も入れていません。</li>
          )}
          {groups.loose.map(renderEntry)}
        </ul>
      )}
      {groups.boxes.map(({ box, entries }) => (
        <section
          key={box.id}
          className="section-box"
          aria-label={`${box.name}（${BOX_KIND_LABELS[box.kind]}）`}
        >
          <div className="section-box-head">
            <button
              type="button"
              className="section-box-toggle"
              aria-expanded={!folded.has(box.id)}
              onClick={() => toggleFold(box.id)}
            >
              <span aria-hidden="true">{folded.has(box.id) ? '▸' : '▾'}</span>
              <strong>▤ {box.name}</strong>
              <small>
                {BOX_KIND_LABELS[box.kind]} ・ {entries.length}品
              </small>
            </button>
            <button type="button" className="inventory-link" onClick={() => setOpenBoxId(box.id)}>
              中身 ›
            </button>
          </div>
          {!folded.has(box.id) && (
            <ul className="section-list section-box-list">
              {entries.length === 0 && <li className="inventory-empty">この箱は空です。</li>}
              {entries.map(renderEntry)}
            </ul>
          )}
        </section>
      ))}
      {!readOnly && (
        <button
          type="button"
          className="add-button"
          disabled={!locked}
          onClick={() => setAdding(true)}
        >
          この区画で見つけた備品を足す
        </button>
      )}
      {!readOnly && !selecting && (
        <button
          type="button"
          className="add-button"
          disabled={!locked}
          onClick={() => setBoxing('make')}
        >
          カゴ・箱を作る
        </button>
      )}
      {selecting && (
        <div className="select-bar" role="region" aria-label="選んだ物">
          <span className="select-bar-count">{pickedEntries.length}品を選択中</span>
          {pickedEntries.some((entry) => entry.boxId !== null) && (
            <button
              type="button"
              className="secondary"
              disabled={sending}
              onClick={() => void takeOut()}
            >
              箱から出す
            </button>
          )}
          <button
            type="button"
            disabled={sending || pickedEntries.length === 0}
            onClick={() => setBoxing('put')}
          >
            カゴ・箱に入れる
          </button>
          <button type="button" className="inventory-link" onClick={stopSelecting}>
            やめる
          </button>
        </div>
      )}
      {!readOnly && !selecting && (
        <div className="section-footer">
          <span className="inventory-hint">押したらその場で保存</span>
          <button type="button" disabled={sending || !locked} onClick={() => void finish()}>
            {onNext ? '済にして次へ' : '済にする'}
          </button>
        </div>
      )}
      <BoxSheet
        open={boxing !== null}
        createOnly={boxing === 'make'}
        snapshot={snapshot}
        sectionId={section.id}
        sectionTitle={title}
        unitIds={boxing === 'put' ? idsOf(pickedEntries).unitIds : []}
        stockItemIds={boxing === 'put' ? idsOf(pickedEntries).stockItemIds : []}
        sending={sending}
        problem={problem}
        act={act}
        onDone={() => {
          setBoxing(null);
          stopSelecting();
        }}
        onClose={() => setBoxing(null)}
      />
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
