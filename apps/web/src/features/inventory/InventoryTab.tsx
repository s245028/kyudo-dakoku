import {
  isOverdue,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryUnit,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { AddItemSheet } from './AddItemSheet.tsx';
import { BoxView } from './BoxView.tsx';
import { ItemDetail, LoanSheet } from './ItemDetail.tsx';
import { ItemList } from './ItemList.tsx';
import { MyRecords } from './MyRecords.tsx';
import { PageHead } from './PageHead.tsx';
import { SegSwitch } from './SegSwitch.tsx';
import { ShoppingList } from './ShoppingList.tsx';
import { UnitNo } from './UnitNo.tsx';
import { Frequent } from './Frequent.tsx';
import { UseNoticeBar } from './QuickUse.tsx';
import { UseSheet } from './UseSheet.tsx';
import { dueText, noticeOf, type UseNotice } from './inventoryView.ts';
import { useInventory, useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];
type View = 'home' | 'browse' | 'shopping';
type BrowsePage = 'stock' | 'loans' | 'mine';

/** 道場タブの「備品」。借りている物・よく使う消耗品・探す／買い出しへの入口。探す先は別のページ */
export function InventoryTab({
  canBuy,
  selfName,
  onDeep,
  preview = false,
}: {
  canBuy: boolean;
  selfName: string | null;
  /** 探す・買い出しなど、下のページを開いている間は true（上の「道場」の見出しと切り替えを隠す） */
  onDeep: (deep: boolean) => void;
  /** スワイプで隣に見えるだけの面。読み直しも、上の見出しの出し入れも、持たない */
  preview?: boolean;
}) {
  const { snapshot, error, reload } = useInventory(preview);
  const { sending, error: problem, act } = useInventoryAction(reload);
  const [view, setView] = useState<View>('home');
  const [page, setPage] = useState<BrowsePage>('stock');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [boxId, setBoxId] = useState<string | null>(null);
  const [using, setUsing] = useState<InventoryItem | null>(null);
  const [loaning, setLoaning] = useState<{ item: InventoryItem; unit: InventoryUnit } | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<UseNotice | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);
  useEffect(() => {
    if (preview) return;
    onDeep(view !== 'home');
    return () => onDeep(false);
  }, [view, onDeep, preview]);

  if (!snapshot) {
    return error ? (
      <p className="form-error" role="alert">
        {error}
      </p>
    ) : (
      <Skeleton shape="blocks" count={2} />
    );
  }
  const box = boxId ? ((snapshot.boxes ?? []).find((entry) => entry.id === boxId) ?? null) : null;
  const stocktakeOpen = snapshot.stocktake !== null && snapshot.stocktake.confirmedAt === null;
  const detail = detailId ? (snapshot.items.find((item) => item.id === detailId) ?? null) : null;
  const waitingCount = snapshot.shopping.filter((entry) => entry.boughtAt === null).length;
  const mine = snapshot.myLoans.filter((loan) => loan.returnedAt === null);
  const loanFirstFree = (item: InventoryItem) => {
    const unit = snapshot.units.find(
      (entry) => entry.itemId === item.id && entry.status === 'present' && !entry.loan,
    );
    if (unit) setLoaning({ item, unit });
  };

  /** 行の札を押したとき。個数の物は1つ、残量の物は「少ない」を報告して、知らせを出す */
  const quickUse = (item: InventoryItem) => {
    const report = item.tracking === 'count' ? { qty: 1 } : { level: 'low' as const };
    void act('inventory-use', { itemId: item.id, ...report }, (reply) =>
      setNotice(noticeOf(item, report, reply.usageId)),
    );
  };
  const undoUse = (usageId: string) =>
    void act('inventory-use-cancel', { usageId }, () => setNotice(null));

  return (
    <div className="inventory-layout">
      <p className="form-error" role="alert">
        {problem}
      </p>
      <UseNoticeBar notice={notice} sending={sending} onUndo={undoUse} onClose={closeNotice} />
      {view === 'home' && (
        <>
          <MyLoans loans={mine} today={snapshot.today} sending={sending} act={act} />
          <Frequent
            snapshot={snapshot}
            sending={sending}
            canManage={canBuy}
            act={act}
            onUse={setUsing}
            onQuick={quickUse}
          />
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
      {view === 'browse' && !detail && !box && (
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
                onQuick={quickUse}
                onOpen={setDetailId}
                onLoan={loanFirstFree}
              />
              {snapshot.hasConfirmed ? (
                <button
                  type="button"
                  className="add-button inventory-add"
                  onClick={() => setAdding(true)}
                >
                  備品を足す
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
      {view === 'browse' && box && (
        <BoxView
          snapshot={snapshot}
          box={box}
          // 棚卸が開いていないときは、副務と管理者だけ。棚卸中の操作は棚卸の画面で
          canOperate={canBuy && !stocktakeOpen}
          sending={sending}
          problem={problem}
          act={act}
          backLabel={detail ? detail.name : '備品'}
          onBack={() => setBoxId(null)}
          onOpenItem={(itemId) => {
            setBoxId(null);
            setDetailId(itemId);
          }}
        />
      )}
      {view === 'browse' && detail && !box && (
        <ItemDetail
          item={detail}
          snapshot={snapshot}
          sending={sending}
          act={act}
          canManage={canBuy}
          problem={problem}
          onBack={() => setDetailId(null)}
          onLoan={(item, unit) => setLoaning({ item, unit })}
          onOpenBox={setBoxId}
          onOpenItem={setDetailId}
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
        onUsed={setNotice}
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
