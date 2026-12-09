import {
  lockState,
  sectionNumbers,
  sectionPathLabels,
  type InventoryBaseline,
  type InventorySection,
  type InventorySnapshot,
} from '@kyudo/core';
import { useCallback, useMemo, useState } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { callFunction } from '../../lib/api.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { PageHead } from './PageHead.tsx';
import { SectionEditor } from './SectionEditor.tsx';
import { SegSwitch } from './SegSwitch.tsx';
import { dateWithWeekday, shortDate } from './inventoryView.ts';
import { useInventory, useInventoryAction } from './useInventory.ts';

type Cell = 'idle' | 'done' | 'mine' | 'busy' | 'stale' | 'provisional';
type Filter = 'all' | 'idle' | 'busy' | 'done';
const CELL_LABELS: Record<Cell, string> = {
  idle: 'まだ',
  done: '済',
  mine: '🔒 あなた',
  busy: '作業中',
  stale: '止まっている',
  provisional: 'まだ',
};
/** 進みの棒は、左から 済（緑）→ 作業中（黄）→ まだ の順にまとめる */
const BAR_ORDER: Record<Filter, number> = { done: 0, busy: 1, idle: 2, all: 3 };
const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'idle', label: 'まだ' },
  { id: 'busy', label: '作業中' },
  { id: 'done', label: '済' },
] as const;

const loadBaseline = () => callFunction<InventoryBaseline | null>('inventory_baseline');

/** 棚卸（役職メニュー）。場所 → 棚 → 区画の番号の一覧。作業中の区画は、ほかの人は見るだけ */
export function StocktakeSection({ onBack, backLabel }: { onBack: () => void; backLabel: string }) {
  const { snapshot, error, reload } = useInventory();
  const { data: baseline } = useRemote(loadBaseline);
  const { sending, error: problem, act } = useInventoryAction(reload);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [now] = useState(() => new Date());
  const labels = useMemo(
    () => (snapshot ? sectionPathLabels(snapshot) : new Map<string, string>()),
    [snapshot],
  );
  const nameOf = useCallback((section: InventorySection) => labels.get(section.id) ?? '', [labels]);

  if (!snapshot) {
    return error ? (
      <p className="form-error" role="alert">
        {error}
      </p>
    ) : (
      <Skeleton shape="blocks" count={2} />
    );
  }
  const open = snapshot.stocktake && snapshot.stocktake.confirmedAt === null;
  if (!open) {
    return (
      <div className="stocktake">
        <PageHead back={backLabel} onBack={onBack} title="棚卸" />
        <p className="inventory-empty">
          いま作業中の棚卸はありません。
          {snapshot.hasConfirmed ? '' : '副務が「備品の管理」から始めます。'}
        </p>
      </div>
    );
  }
  const viewerId = snapshot.memberId ?? '';
  const cellOf = (section: InventorySection): Cell => {
    const work = snapshot.work.find((entry) => entry.sectionId === section.id);
    if (work?.lockedBy) {
      return lockState(
        { lockedBy: work.lockedBy, activeAt: work.activeAt ? new Date(work.activeAt) : null },
        viewerId,
        now,
      ) as Cell;
    }
    if (work?.doneAt) return 'done';
    const hasProvisional = snapshot.stocks.some(
      (stock) =>
        stock.sectionId === section.id &&
        snapshot.items.find((item) => item.id === stock.itemId)?.status === 'provisional',
    );
    return hasProvisional ? 'provisional' : 'idle';
  };
  const group = (cell: Cell): Filter =>
    cell === 'done' ? 'done' : cell === 'idle' || cell === 'provisional' ? 'idle' : 'busy';
  const itemCount = (section: InventorySection) =>
    new Set([
      ...snapshot.stocks.filter((s) => s.sectionId === section.id).map((s) => s.itemId),
      ...snapshot.units
        .filter((u) => u.sectionId === section.id && u.status === 'present')
        .map((u) => u.itemId),
    ]).size;
  const cells = snapshot.sections.map((section) => cellOf(section));
  const done = cells.filter((cell) => cell === 'done').length;
  const busy = cells.filter((cell) => group(cell) === 'busy').length;
  const rest = snapshot.sections.length - done - busy;
  const target = snapshot.sections.find((section) => section.id === openId) ?? null;

  if (target) {
    const state = cellOf(target);
    const doneAt = snapshot.work.find((entry) => entry.sectionId === target.id)?.doneAt ?? null;
    // 次の区画は、一覧に出ている順（場所 → 棚 → 番号）で、まだ手をつけていないもの
    const order = snapshot.places.flatMap((place) =>
      place.hasShelves
        ? snapshot.shelves
            .filter((shelf) => shelf.placeId === place.id)
            .flatMap((shelf) =>
              snapshot.sections
                .filter((entry) => entry.shelfId === shelf.id)
                .sort((a, b) => a.no - b.no),
            )
        : snapshot.sections.filter((entry) => entry.placeId === place.id),
    );
    const next = order.find(
      (entry) => entry.id !== target.id && ['idle', 'provisional'].includes(cellOf(entry)),
    )?.id;
    return (
      <SectionEditor
        key={target.id}
        snapshot={snapshot}
        baseline={baseline}
        section={target}
        title={nameOf(target)}
        readOnly={state === 'busy'}
        doneNote={doneAt && state !== 'busy' ? shortDate(doneAt) : null}
        sending={sending}
        problem={problem}
        act={act}
        onBack={() => setOpenId(null)}
        onNext={next ? () => setOpenId(next) : null}
        busyName={
          snapshot.work.find((entry) => entry.sectionId === target.id)?.lockedByName ?? null
        }
      />
    );
  }

  const shown = (section: InventorySection) =>
    filter === 'all' || group(cellOf(section)) === filter;
  return (
    <div className="stocktake">
      <PageHead back={backLabel} onBack={onBack} title="棚卸" />
      <section className="inventory-block">
        <div className="inventory-block-head">
          <h3>{dateWithWeekday(snapshot.stocktake?.startedAt ?? '')} の棚卸</h3>
          <span className="inventory-tag is-provisional">確定前（仮の数）</span>
        </div>
        <div
          className="inventory-bar"
          role="img"
          aria-label={`${done} / ${snapshot.sections.length} 済`}
        >
          {[...snapshot.sections]
            .map((section, index) => ({ id: section.id, state: group(cells[index]!) }))
            .sort((a, b) => BAR_ORDER[a.state] - BAR_ORDER[b.state])
            .map((entry) => (
              <i key={entry.id} className={`is-${entry.state}`} />
            ))}
        </div>
        <p className="inventory-progress">
          <strong>{done}</strong> / {snapshot.sections.length} 済・作業中 {busy}・まだ {rest}
        </p>
      </section>
      <SegSwitch label="絞り込み" value={filter} onChange={setFilter} options={FILTERS} />
      <p className="form-error" role="alert">
        {problem}
      </p>
      <div className="stocktake-places">
        {snapshot.places.map((place) => {
          const shelves = snapshot.shelves.filter((shelf) => shelf.placeId === place.id);
          const shelfDone = (shelfId: string) =>
            snapshot.sections
              .filter((section) => section.shelfId === shelfId)
              .every((section) => cellOf(section) === 'done');
          return (
            <section key={place.id} className="inventory-block">
              <div className="inventory-block-head">
                <h3>{place.name}</h3>
                {place.hasShelves ? (
                  <span className="inventory-note">
                    {shelves.filter((shelf) => shelfDone(shelf.id)).length} / {shelves.length}棚
                  </span>
                ) : (
                  <span className="inventory-note">棚なし</span>
                )}
              </div>
              {place.hasShelves
                ? shelves.map((shelf) => {
                    const own = snapshot.sections.filter((section) => section.shelfId === shelf.id);
                    if (!own.some(shown)) return null;
                    return (
                      <div key={shelf.id} className="stocktake-shelf">
                        <h4>
                          {shelf.name}
                          <span className="inventory-note">
                            {own.filter((section) => cellOf(section) === 'done').length} /{' '}
                            {own.length}
                          </span>
                        </h4>
                        <div className="stocktake-grid" data-cols={shelf.cols}>
                          {sectionNumbers(shelf.rows, shelf.cols).map(({ no }) => {
                            const section = own.find((entry) => entry.no === no);
                            return section ? (
                              <SectionCell
                                key={no}
                                label={String(no)}
                                cell={cellOf(section)}
                                count={itemCount(section)}
                                name={workerName(snapshot, section.id)}
                                dim={!shown(section)}
                                onOpen={() => setOpenId(section.id)}
                              />
                            ) : null;
                          })}
                        </div>
                      </div>
                    );
                  })
                : snapshot.sections
                    .filter((section) => section.placeId === place.id && shown(section))
                    .map((section) => (
                      <div key={section.id} className="stocktake-grid" data-cols={1}>
                        <SectionCell
                          label={`${place.name}（まるごと）`}
                          cell={cellOf(section)}
                          count={itemCount(section)}
                          name={workerName(snapshot, section.id)}
                          dim={false}
                          onOpen={() => setOpenId(section.id)}
                        />
                      </div>
                    ))}
            </section>
          );
        })}
      </div>
      <p className="inventory-hint">
        黄色の区画は、今だれかが作業中の区画（🔒）。ほかの人は開いて見ることはできるが、押せない。「まだ」の区画へ回る。
      </p>
      {sending && <span className="visually-hidden">送信中</span>}
    </div>
  );
}

function workerName(snapshot: InventorySnapshot, sectionId: string): string {
  return snapshot.work.find((entry) => entry.sectionId === sectionId)?.lockedByName ?? '';
}

function SectionCell({
  label,
  cell,
  count,
  name,
  dim,
  onOpen,
}: {
  label: string;
  cell: Cell;
  count: number;
  name: string;
  dim: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={dim ? `stocktake-cell is-${cell} is-dim` : `stocktake-cell is-${cell}`}
      onClick={onOpen}
    >
      <span className="stocktake-no">{label}</span>
      <span className="stocktake-state">{count > 0 ? `${count}品` : '　'}</span>
      <span className="stocktake-state">
        {cell === 'busy' || cell === 'stale' ? `🔒 ${name}` : CELL_LABELS[cell]}
      </span>
    </button>
  );
}
