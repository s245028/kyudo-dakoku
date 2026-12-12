import {
  addDays,
  isOverdue,
  LEVEL_LABELS,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryUnit,
} from '@kyudo/core';
import { useEffect, useMemo, useState } from 'react';
import { callFunction } from '../../lib/api.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { Sheet } from '../../components/Sheet.tsx';
import { BoxSheet } from './BoxSheet.tsx';
import { DiscardSheet } from './DiscardSheet.tsx';
import { ItemSettingsSheet } from './ItemForm.tsx';
import { LocationCard } from './LocationCard.tsx';
import { itemLocations, locationChips } from './locate.ts';
import { PageHead } from './PageHead.tsx';
import { UnitNo } from './UnitNo.tsx';
import {
  dueText,
  itemPlaces,
  shortDate,
  stockBreakdown,
  stockSummary,
  unitStats,
} from './inventoryView.ts';
import { sectionPathLabels } from '@kyudo/core';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

type LoanLog = {
  itemId: string;
  unitNo: number;
  memberName: string;
  loanedAt: string;
  returnedAt: string | null;
}[];
const loadLog = () => callFunction<LoanLog | null>('inventory_loan_log');

const THREE_DAYS = 3;
const ONE_WEEK = 7;

/** 備品の詳細。1点ずつの物は番号ごとの場所と貸出を見て「借りる」。消耗品は区画ごとの内訳 */
export function ItemDetail({
  item,
  snapshot,
  sending,
  act,
  canManage,
  problem = '',
  onBack,
  onLoan,
  onOpenBox,
  onOpenItem,
}: {
  item: InventoryItem;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  /** 副務と管理者。設定を直す・廃棄するの枠を出す */
  canManage: boolean;
  /** 直前の操作のエラー（カゴ・箱に入れるシートに出す） */
  problem?: string;
  onBack: () => void;
  onLoan: (item: InventoryItem, unit: InventoryUnit) => void;
  /** カゴ・箱の中身の画面を開く */
  onOpenBox?: ((boxId: string) => void) | undefined;
  /** 同じ箱に入っている別の備品のくわしい画面を開く */
  onOpenItem?: ((itemId: string) => void) | undefined;
}) {
  const labels = useMemo(() => sectionPathLabels(snapshot), [snapshot]);
  const [reporting, setReporting] = useState<InventoryUnit | null>(null);
  const [editing, setEditing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const { data: log, reload: reloadLog } = useRemote(loadLog);
  useEffect(() => {
    void reloadLog();
  }, [snapshot.units, reloadLog]);
  const moves = (log ?? [])
    .filter((entry) => entry.itemId === item.id)
    .flatMap((entry) => [
      { at: entry.loanedAt, text: '借りた', unitNo: entry.unitNo, who: entry.memberName },
      ...(entry.returnedAt
        ? [{ at: entry.returnedAt, text: '返した', unitNo: entry.unitNo, who: entry.memberName }]
        : []),
    ])
    .sort((a, b) => b.at.localeCompare(a.at));
  const stats = unitStats(item, snapshot);
  const units = snapshot.units.filter((unit) => unit.itemId === item.id);
  // 置き場所の図。区画が2つ以上なら、札で切り替える（はじめは先頭）
  const locations = useMemo(() => itemLocations(item, snapshot), [item, snapshot]);
  const chips = locationChips(locations);
  const [pickedSection, setPickedSection] = useState<string | null>(null);
  const location = locations.find((entry) => entry.sectionId === pickedSection) ?? locations[0];
  const [boxing, setBoxing] = useState(false);
  const stocktakeOpen = snapshot.stocktake !== null && snapshot.stocktake.confirmedAt === null;
  // 棚卸が開いていないときは、副務と管理者だけが、ここからカゴ・箱に入れられる
  const canBox = canManage && !stocktakeOpen && location !== undefined;
  const mates = (() => {
    const box = location?.boxes[0];
    if (!box) return [];
    const ids = new Set([
      ...snapshot.units
        .filter((unit) => unit.boxId === box.id && unit.status === 'present')
        .map((unit) => unit.itemId),
      ...snapshot.stocks.filter((stock) => stock.boxId === box.id).map((stock) => stock.itemId),
    ]);
    ids.delete(item.id);
    return snapshot.items.filter((entry) => ids.has(entry.id));
  })();
  return (
    <div className="inventory-view inventory-detail">
      <PageHead back="備品" onBack={onBack} title="備品の詳細" />
      <section className="inventory-block">
        <div className="inventory-block-head">
          <h3>
            {item.name}
            <span className="inventory-tag">{TRACKING_LABELS[item.tracking]}</span>
          </h3>
          <span className="inventory-total">
            {item.tracking === 'single'
              ? `空き ${stats.free} / ${stats.total}`
              : stockSummary(item, snapshot)}
          </span>
        </div>
        {location && (
          <>
            {locations.length > 1 && (
              <div
                className="inventory-chips location-picker"
                role="group"
                aria-label="置いてある場所"
              >
                {locations.map((entry, index) => (
                  <button
                    key={entry.sectionId}
                    type="button"
                    className={
                      entry.sectionId === location.sectionId
                        ? 'chip chip-small is-picked'
                        : 'chip chip-small'
                    }
                    aria-pressed={entry.sectionId === location.sectionId}
                    onClick={() => setPickedSection(entry.sectionId)}
                  >
                    {chips[index]}
                  </button>
                ))}
              </div>
            )}
            <LocationCard item={item} location={location} onOpenBox={onOpenBox} />
            {canBox && (
              <button
                type="button"
                className="inventory-link box-put-link"
                onClick={() => setBoxing(true)}
              >
                カゴ・箱に入れる
              </button>
            )}
            {mates.length > 0 && (
              <>
                <p className="inventory-label">同じ箱に入っている物</p>
                <div className="inventory-chips" role="group" aria-label="同じ箱に入っている物">
                  {mates.map((mate) => (
                    <button
                      key={mate.id}
                      type="button"
                      className="chip chip-small"
                      disabled={!onOpenItem}
                      onClick={() => onOpenItem?.(mate.id)}
                    >
                      {mate.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {item.tracking === 'single' ? (
          <ul className="inv-list">
            {units.map((unit) => {
              const overdue = unit.loan && isOverdue(unit.loan.dueOn, snapshot.today);
              return (
                <li key={unit.id} className="inv-unit">
                  <span className="inv-unit-main">
                    <button
                      type="button"
                      className="inv-locate"
                      disabled={!unit.sectionId || unit.status !== 'present'}
                      onClick={() => setPickedSection(unit.sectionId)}
                    >
                      <span className="inv-name">
                        <UnitNo no={unit.no} />
                        <span className="inv-where">
                          {unit.status === 'missing'
                            ? '見つからない'
                            : unit.sectionId
                              ? (labels.get(unit.sectionId) ?? '')
                              : ''}
                        </span>
                      </span>
                    </button>
                    {unit.loan && (
                      <span className="inv-loaned">
                        <span className="inventory-badge">貸出中</span>
                        {overdue && <span className="inventory-badge">期限すぎ</span>}
                        <span className="inv-sub">
                          {unit.loan.memberName}・
                          {unit.loan.dueOn ? `${dueText(unit.loan.dueOn)}まで` : '期限なし'}
                        </span>
                      </span>
                    )}
                    {unit.status === 'present' && (
                      <button
                        type="button"
                        className="inventory-quiet"
                        onClick={() => setReporting(unit)}
                      >
                        壊れた
                      </button>
                    )}
                  </span>
                  {!unit.loan && unit.status === 'present' && (
                    <button type="button" className="small" onClick={() => onLoan(item, unit)}>
                      借りる
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="inv-list">
            {stockBreakdown(item, snapshot).map((line) => (
              <li key={line} className="inv-unit">
                {line}
              </li>
            ))}
            {item.tracking === 'level' && (
              <li className="inventory-note">
                いまの残量：
                {itemPlaces(item, snapshot).length > 0
                  ? stockSummary(item, snapshot)
                  : LEVEL_LABELS.out}
              </li>
            )}
          </ul>
        )}
      </section>
      {canManage && (
        <section className="inventory-manager-box" aria-label="副務だけ">
          <p className="inventory-label">副務だけ</p>
          <div className="inventory-manager-actions">
            <button type="button" className="secondary" onClick={() => setEditing(true)}>
              設定を直す
            </button>
            <button
              type="button"
              className="secondary is-danger"
              onClick={() => setDiscarding(true)}
            >
              廃棄する
            </button>
          </div>
        </section>
      )}
      <section className="inventory-block">
        <h3 className="inventory-group-title">履歴</h3>
        {moves.length === 0 ? (
          <p className="inventory-empty">まだありません。</p>
        ) : (
          <ul className="inv-list">
            {moves.map((move) => (
              <li key={`${move.at}${move.text}${move.unitNo}`} className="inv-moves">
                <span className="inv-sub">{shortDate(move.at)}</span>
                <span>
                  {item.name} <UnitNo no={move.unitNo} /> {move.text}
                </span>
                <span className="inv-sub">{move.who}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {canManage && (
        <>
          <ItemSettingsSheet
            item={editing ? item : null}
            snapshot={snapshot}
            sending={sending}
            act={act}
            onClose={() => setEditing(false)}
          />
          <DiscardSheet
            target={discarding ? { item } : null}
            snapshot={snapshot}
            sending={sending}
            act={act}
            onClose={() => setDiscarding(false)}
          />
        </>
      )}
      {canBox && location && (
        <BoxSheet
          open={boxing}
          snapshot={snapshot}
          sectionId={location.sectionId}
          sectionTitle={labels.get(location.sectionId) ?? ''}
          unitIds={units
            .filter((unit) => unit.sectionId === location.sectionId && unit.status === 'present')
            .map((unit) => unit.id)}
          stockItemIds={item.tracking === 'single' ? [] : [item.id]}
          sending={sending}
          problem={problem}
          act={act}
          onDone={() => setBoxing(false)}
          onClose={() => setBoxing(false)}
        />
      )}
      <BrokenSheet
        item={item}
        unit={reporting}
        sending={sending}
        act={act}
        onClose={() => setReporting(null)}
      />
    </div>
  );
}

/** 借りるシート：返す日は札で選ぶ（最初は1週間）。何に使うかは書かなくてもよい。承認はいらない */
export function LoanSheet({
  target,
  snapshot,
  sending,
  act,
  onClose,
}: {
  target: { item: InventoryItem; unit: InventoryUnit } | null;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  type Due = 'today' | 'days3' | 'week' | 'none' | 'pick';
  const [due, setDue] = useState<Due>('week');
  const [picked, setPicked] = useState('');
  const [purpose, setPurpose] = useState('');
  const today = snapshot.today;
  const labels = useMemo(() => sectionPathLabels(snapshot), [snapshot]);
  const days3 = addDays(today, THREE_DAYS);
  const week = addDays(today, ONE_WEEK);
  const dueOn =
    due === 'today'
      ? today
      : due === 'days3'
        ? days3
        : due === 'week'
          ? week
          : due === 'pick'
            ? picked
            : null;
  const options: { id: Due; label: string }[] = [
    { id: 'today', label: '今日' },
    { id: 'days3', label: '3日後' },
    { id: 'week', label: `1週間 ${dueText(week)}` },
    { id: 'none', label: '期限なし' },
  ];
  const invalid = due === 'pick' && (picked === '' || picked < today);
  return (
    <Sheet open={target !== null} label="備品を借りる" onClose={onClose}>
      {target && (
        <div className="inventory-sheet">
          <h3>
            {target.item.name} <UnitNo no={target.unit.no} /> を借りる
          </h3>
          {target.unit.sectionId && (
            <p className="inventory-note">{labels.get(target.unit.sectionId)} から持っていく</p>
          )}
          <p className="inventory-label">いつ返す</p>
          <div className="inventory-chips" role="group" aria-label="返す日">
            {options.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={due === entry.id ? 'chip is-picked' : 'chip'}
                onClick={() => setDue(entry.id)}
              >
                {entry.label}
              </button>
            ))}
            <button
              type="button"
              className={due === 'pick' ? 'chip chip-more is-open' : 'chip chip-more'}
              onClick={() => setDue('pick')}
            >
              日を選ぶ
            </button>
          </div>
          {due === 'pick' && (
            <input
              type="date"
              aria-label="返す日"
              value={picked}
              min={today}
              onChange={(event) => setPicked(event.target.value)}
            />
          )}
          <label className="inventory-field">
            何に使う（なくてよい）
            <input
              type="text"
              maxLength={200}
              value={purpose}
              onChange={(event) => setPurpose(event.target.value)}
            />
          </label>
          <p className="inventory-hint">
            承認はいらない。押したらすぐ貸出中になり、副務の画面にも出る。
          </p>
          <button
            type="button"
            disabled={sending || invalid}
            onClick={() =>
              void act('inventory-loan', { unitId: target.unit.id, dueOn, purpose }, () => {
                setPurpose('');
                setDue('week');
                onClose();
              })
            }
          >
            借りる
          </button>
        </div>
      )}
    </Sheet>
  );
}

function BrokenSheet({
  item,
  unit,
  sending,
  act,
  onClose,
}: {
  item: InventoryItem;
  unit: InventoryUnit | null;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const [note, setNote] = useState('');
  return (
    <Sheet open={unit !== null} label="壊れたことを知らせる" onClose={onClose}>
      {unit && (
        <div className="inventory-sheet">
          <h3>
            {item.name} <UnitNo no={unit.no} /> が壊れた
          </h3>
          <label className="inventory-field">
            ひとこと（なくてよい）
            <input
              type="text"
              maxLength={200}
              value={note}
              placeholder="例：取っ手が取れた"
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <p className="inventory-hint">副務に知らせます。廃棄は副務が決めます。</p>
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              void act('inventory-broken', { itemId: item.id, unitId: unit.id, note }, () => {
                setNote('');
                onClose();
              })
            }
          >
            知らせる
          </button>
        </div>
      )}
    </Sheet>
  );
}
