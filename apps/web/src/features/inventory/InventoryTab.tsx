import {
  frequentItems,
  isOverdue,
  LEVEL_LABELS,
  itemLevel,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryUnit,
} from '@kyudo/core';
import { useEffect, useState } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { AddItemSheet } from './AddItemSheet.tsx';
import { ItemDetail, LoanSheet } from './ItemDetail.tsx';
import { ItemList } from './ItemList.tsx';
import { MyRecords } from './MyRecords.tsx';
import { PageHead } from './PageHead.tsx';
import { SegSwitch } from './SegSwitch.tsx';
import { ShoppingList } from './ShoppingList.tsx';
import { UnitNo } from './UnitNo.tsx';
import { UseSheet } from './UseSheet.tsx';
import { dueText, stockSummary } from './inventoryView.ts';
import { useInventory, useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];
type View = 'home' | 'browse' | 'shopping';
type BrowsePage = 'stock' | 'loans' | 'mine';

/** 道場タブの「備品」。借りている物・よく使う消耗品・探す／買い出しへの入口。探す先は別のページ */
export function InventoryTab({
  canBuy,
  selfName,
  onDeep,
}: {
  canBuy: boolean;
  selfName: string | null;
  /** 探す・買い出しなど、下のページを開いている間は true（上の「道場」の見出しと切り替えを隠す） */
  onDeep: (deep: boolean) => void;
}) {
  const { snapshot, error, reload } = useInventory();
  const { sending, error: problem, act } = useInventoryAction(reload);
  const [view, setView] = useState<View>('home');
  const [page, setPage] = useState<BrowsePage>('stock');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [using, setUsing] = useState<InventoryItem | null>(null);
  const [loaning, setLoaning] = useState<{ item: InventoryItem; unit: InventoryUnit } | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    onDeep(view !== 'home');
    return () => onDeep(false);
  }, [view, onDeep]);

  if (!snapshot) {
    return error ? (
      <p className="form-error" role="alert">
        {error}
      </p>
    ) : (
      <Skeleton shape="blocks" count={2} />
    );
  }
  const detail = detailId ? (snapshot.items.find((item) => item.id === detailId) ?? null) : null;
  const waitingCount = snapshot.shopping.filter((entry) => entry.boughtAt === null).length;
  const mine = snapshot.myLoans.filter((loan) => loan.returnedAt === null);
  const loanFirstFree = (item: InventoryItem) => {
    const unit = snapshot.units.find(
      (entry) => entry.itemId === item.id && entry.status === 'present' && !entry.loan,
    );
    if (unit) setLoaning({ item, unit });
  };

  return (
    <div className="inventory-layout">
      <p className="form-error" role="alert">
        {problem}
      </p>
      {view === 'home' && (
        <>
          <MyLoans loans={mine} today={snapshot.today} sending={sending} act={act} />
          <Frequent snapshot={snapshot} sending={sending} act={act} onUse={setUsing} />
          <div className="inventory-home-links">
            <button type="button" className="secondary" onClick={() => setView('browse')}>
              🔍 備品を探す・借りる
            </button>
            <button type="button" className="secondary" onClick={() => setView('shopping')}>
              🛒 買い出しリスト
              {waitingCount > 0 && <span className="inventory-count">{waitingCount}</span>}
            </button>
          </div>
        </>
      )}
      {view === 'browse' && !detail && (
        <>
          <PageHead
            back="道場"
            onBack={() => {
              setView('home');
              setPage('stock');
            }}
            title="備品"
          />
          <SegSwitch
            label="備品の表示"
            value={page}
            onChange={setPage}
            options={[
              { id: 'stock', label: '在庫' },
              {
                id: 'loans',
                label: (
                  <>
                    借りている物
                    {mine.length > 0 && <span className="inventory-count">{mine.length}</span>}
                  </>
                ),
              },
              { id: 'mine', label: '自分の記録' },
            ]}
          />
          {page === 'stock' && (
            <>
              <ItemList
                snapshot={snapshot}
                sending={sending}
                act={act}
                onOpen={setDetailId}
                onLoan={loanFirstFree}
              />
              {snapshot.hasConfirmed ? (
                <button
                  type="button"
                  className="secondary inventory-add"
                  onClick={() => setAdding(true)}
                >
                  ＋ 備品を足す
                </button>
              ) : (
                <p className="inventory-note">最初の棚卸が確定したら、ここから備品を足せます。</p>
              )}
            </>
          )}
          {page === 'loans' && (
            <MyLoans loans={mine} today={snapshot.today} sending={sending} act={act} always />
          )}
          {page === 'mine' && (
            <MyRecords snapshot={snapshot} selfName={selfName} sending={sending} act={act} />
          )}
        </>
      )}
      {view === 'browse' && detail && (
        <ItemDetail
          item={detail}
          snapshot={snapshot}
          sending={sending}
          act={act}
          onBack={() => setDetailId(null)}
          onLoan={(item, unit) => setLoaning({ item, unit })}
        />
      )}
      {view === 'shopping' && (
        <ShoppingList
          snapshot={snapshot}
          canBuy={canBuy}
          sending={sending}
          act={act}
          back="備品"
          onBack={() => setView('home')}
        />
      )}
      <UseSheet
        item={using}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setUsing(null)}
      />
      <LoanSheet
        target={loaning}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setLoaning(null)}
      />
      <AddItemSheet
        open={adding}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setAdding(false)}
      />
    </div>
  );
}

/** 借りている物。あるときだけ、いちばん上に薄い赤の面で出す（「借りている物」のタブでは0件でも出す） */
function MyLoans({
  loans,
  today,
  sending,
  act,
  always = false,
}: {
  loans: InventorySnapshot['myLoans'];
  today: string;
  sending: boolean;
  act: Act;
  always?: boolean;
}) {
  if (loans.length === 0) {
    return always ? <p className="inventory-empty">借りている物はありません。</p> : null;
  }
  return (
    <section className="inventory-loans">
      <div className="inventory-block-head">
        <h3>
          借りている物<span className="inventory-count">{loans.length}</span>
        </h3>
      </div>
      <ul className="inv-list">
        {loans.map((loan) => {
          const overdue = isOverdue(loan.dueOn, today);
          return (
            <li key={loan.id} className="inv-unit">
              <span className="inv-unit-main">
                <strong>
                  {loan.itemName} <UnitNo no={loan.unitNo} />
                </strong>
                <span className={overdue ? 'inv-sub is-overdue' : 'inv-sub'}>
                  {loan.dueOn ? `${dueText(loan.dueOn)}まで` : '期限なし'}
                  {overdue && <span className="inventory-badge">期限すぎ</span>}
                  {loan.purpose !== '' && `・${loan.purpose}`}
                </span>
              </span>
              <button
                type="button"
                className="push-pill"
                disabled={sending}
                onClick={() => void act('inventory-return', { loanId: loan.id })}
              >
                返した
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** よく使う消耗品。行の右端の小さな札を押す。個数の物は「使った」（数はシートで）、残量の物は「残り少ない」 */
function Frequent({
  snapshot,
  sending,
  act,
  onUse,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onUse: (item: InventoryItem) => void;
}) {
  const items = frequentItems(snapshot.items, snapshot.usageCounts);
  if (items.length === 0) {
    return <p className="inventory-empty">消耗品は、棚卸のあとにここに並びます。</p>;
  }
  return (
    <section className="inventory-frequent">
      <p className="inventory-divider">よく使う消耗品（押すだけ）</p>
      <ul className="inv-list inventory-face">
        {items.map((item) => {
          const level = itemLevel(item, snapshot);
          return (
            <li key={item.id} className="inv-row">
              <button type="button" className="inv-row-main" onClick={() => onUse(item)}>
                <span className="inv-name">
                  <strong>{item.name}</strong>
                  <span className="inventory-tag">{TRACKING_LABELS[item.tracking]}</span>
                </span>
                <span className="inv-where">
                  {item.tracking === 'level' && level
                    ? `いま ${LEVEL_LABELS[level]}`
                    : `残り ${stockSummary(item, snapshot)}`}
                </span>
              </button>
              <span className="inv-act is-always">
                <QuickButton item={item} sending={sending} act={act} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 行の右端の小さな札。個数の物は「−1 使った」（緑）、残量の物は「残り少ない」（黄の枠） */
export function QuickButton({
  item,
  sending,
  act,
}: {
  item: InventoryItem;
  sending: boolean;
  act: Act;
}) {
  return item.tracking === 'count' ? (
    <button
      type="button"
      className="push-pill"
      disabled={sending}
      onClick={() => void act('inventory-use', { itemId: item.id, qty: 1 })}
    >
      −1 使った
    </button>
  ) : (
    <button
      type="button"
      className="push-pill is-level-low"
      disabled={sending}
      onClick={() => void act('inventory-use', { itemId: item.id, level: 'low' })}
    >
      残り少ない
    </button>
  );
}
