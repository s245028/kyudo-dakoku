import {
  duplicateNameGroups,
  isOverdue,
  sectionPathLabels,
  stocktakeDiff,
  type InventoryBaseline,
  type InventorySnapshot,
} from '@kyudo/core';
import { useCallback, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { callFunction } from '../../lib/api.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { CsvPanel } from './CsvPanel.tsx';
import { DiscardPanel } from './DiscardPanel.tsx';
import { dateWithWeekday, dueText } from './inventoryView.ts';
import { ItemSettings } from './ItemSettings.tsx';
import { LayoutPanel } from './LayoutPanel.tsx';
import { PageHead } from './PageHead.tsx';
import { UnitNo } from './UnitNo.tsx';
import { ShoppingList } from './ShoppingList.tsx';
import { useInventory, useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

type UsageSummary = {
  byItem: { itemId: string; itemName: string; month: string; qty: number; times: number }[];
  byMember: { memberId: string; name: string; month: string; times: number }[];
};

/** 備品の管理（副務と管理者）。トップは棚卸の面・期限すぎの貸出・行の一覧。作る入力欄は先のページへ */
export function InventoryManageSection({
  onOpenMenu,
  onOpenStocktake,
}: {
  onOpenMenu: () => void;
  onOpenStocktake: () => void;
}) {
  const { snapshot, error, reload } = useInventory();
  const { data: baseline } = useRemote(loadBaseline);
  const { sending, error: problem, act } = useInventoryAction(reload);
  const [page, setPage] = useState<Page>('top');

  if (!snapshot) {
    return error ? (
      <p className="form-error" role="alert">
        {error}
      </p>
    ) : (
      <Skeleton shape="blocks" count={3} />
    );
  }
  const toTop = () => setPage('top');
  if (page === 'shopping') {
    return (
      <ShoppingList
        snapshot={snapshot}
        canBuy
        sending={sending}
        act={act}
        back="備品の管理"
        onBack={toTop}
      />
    );
  }
  if (page !== 'top') {
    return (
      <div className="inventory-manage inventory-subpage">
        <PageHead back="備品の管理" onBack={toTop} title={PAGE_TITLES[page]} />
        <p className="form-error" role="alert">
          {problem}
        </p>
        {page === 'places' && (
          <LayoutPanel snapshot={snapshot} sending={sending} act={act} problem={problem} />
        )}
        {page === 'items' && <ItemSettings snapshot={snapshot} sending={sending} act={act} />}
        {page === 'discards' && <DiscardPanel snapshot={snapshot} sending={sending} act={act} />}
        {page === 'usage' && <UsagePanel />}
        {page === 'added' && <NewItemsPanel snapshot={snapshot} />}
        {page === 'csv' && <CsvPanel snapshot={snapshot} sending={sending} act={act} />}
      </div>
    );
  }
  const waiting = snapshot.shopping.filter((entry) => entry.boughtAt === null).length;
  const shelfCount = snapshot.shelves.length;
  const unseen = snapshot.reports.filter((report) => report.seenAt === null).length;
  const added = snapshot.items.filter((item) => item.addReason !== 'stocktake').length;
  return (
    <div className="inventory-manage">
      <PageHead back="役職メニュー" onBack={onOpenMenu} title="備品の管理" />
      <p className="form-error" role="alert">
        {problem}
      </p>
      <StocktakePanel
        snapshot={snapshot}
        baseline={baseline}
        sending={sending}
        act={act}
        onOpenStocktake={onOpenStocktake}
      />
      <OverduePanel snapshot={snapshot} sending={sending} act={act} />
      <ul className="inventory-menu">
        <MenuRow
          label="🛒 買い出しリスト"
          meta={`${waiting}件`}
          tone={waiting > 0 ? 'is-yellow' : undefined}
          onOpen={() => setPage('shopping')}
        />
        <MenuRow
          label="置き場所（場所と棚）"
          meta={`${snapshot.places.length}場所 ${shelfCount}棚`}
          onOpen={() => setPage('places')}
        />
        <MenuRow
          label="備品の登録（残量か個数か・目安）"
          meta={`${snapshot.items.length}品`}
          onOpen={() => setPage('items')}
        />
        <MenuRow
          label="廃棄の履歴・壊れた知らせ"
          meta={unseen > 0 ? `知らせ ${unseen}件` : `${snapshot.discards.length}件`}
          tone={unseen > 0 ? 'is-red' : undefined}
          onOpen={() => setPage('discards')}
        />
        <MenuRow label="使った量" meta="" onOpen={() => setPage('usage')} />
        <MenuRow label="新しく足された物" meta={`${added}件`} onOpen={() => setPage('added')} />
        <MenuRow label="CSVの書き出し・取り込み" meta="" onOpen={() => setPage('csv')} />
      </ul>
    </div>
  );
}

/** 場所の名前を省いて、棚と番号だけにする（1行に収める） */
const shortPlace = (label: string) => label.split(' > ').slice(1).join(' > ') || label;

type Page = 'top' | 'shopping' | 'places' | 'items' | 'discards' | 'usage' | 'added' | 'csv';
const PAGE_TITLES: Record<Exclude<Page, 'top' | 'shopping'>, string> = {
  places: '置き場所',
  items: '備品の登録',
  discards: '廃棄の履歴',
  usage: '使った量',
  added: '新しく足された物',
  csv: 'CSVの書き出し・取り込み',
};

const loadBaseline = () => callFunction<InventoryBaseline | null>('inventory_baseline');

function MenuRow({
  label,
  meta,
  tone,
  onOpen,
}: {
  label: string;
  meta: string;
  tone?: string | undefined;
  onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" className="inventory-menu-row" onClick={onOpen}>
        <span>{label}</span>
        <span className={tone ? `inventory-menu-meta ${tone}` : 'inventory-menu-meta'}>{meta}</span>
        <span aria-hidden="true">›</span>
      </button>
    </li>
  );
}

type DiffRowData = ReturnType<typeof stocktakeDiff>[number];

/** 確定前の一覧の見出し。買い出しリストへ入る物と見つからない物は、はじめから開く */
const DIFF_GROUPS = [
  {
    id: 'shopping',
    title: '買い出しリストへ',
    openAtFirst: true,
    match: (row: DiffRowData) => row.kind !== 'missing' && row.toShopping,
  },
  {
    id: 'missing',
    title: '見つからない',
    openAtFirst: true,
    match: (row: DiffRowData) => row.kind === 'missing',
  },
  {
    id: 'changed',
    title: '数が変わった',
    openAtFirst: false,
    match: (row: DiffRowData) => row.kind === 'changed' && !row.toShopping,
  },
  {
    id: 'added',
    title: '新しく足した',
    openAtFirst: false,
    match: (row: DiffRowData) => row.kind === 'added' && !row.toShopping,
  },
] as const;

function DiffGroup({
  group,
  rows,
  labels,
}: {
  group: (typeof DIFF_GROUPS)[number];
  rows: DiffRowData[];
  labels: Map<string, string>;
}) {
  const [open, setOpen] = useState<boolean>(group.openAtFirst);
  const empty = rows.length === 0;
  return (
    <section className={empty ? 'diff-group is-empty' : 'diff-group'}>
      <button
        type="button"
        className="diff-group-head"
        aria-expanded={open && !empty}
        disabled={empty}
        onClick={() => setOpen(!open)}
      >
        <span>{group.title}</span>
        <span className="diff-group-count">{rows.length}件</span>
        {!empty && <span aria-hidden="true">{open ? '▲' : '▼'}</span>}
      </button>
      {open && !empty && (
        <ul className="inv-list inventory-diff">
          <li className="inv-table-head" aria-hidden="true">
            <span>備品</span>
            <span>場所 &gt; 棚</span>
            <span>前回</span>
            <span>今回（仮）</span>
            <span>確定すると</span>
          </li>
          {rows.map((row) => (
            <li key={row.key} className="inv-row inv-diff-row">
              <span className="inv-name">
                <strong>{row.name}</strong>
                {row.unitNo !== null && <UnitNo no={row.unitNo} />}
              </span>
              <span className="inv-where">{row.sectionId ? labels.get(row.sectionId) : ''}</span>
              <span className="inv-prev">{row.before === '' ? '－' : row.before}</span>
              <span className="inv-now">{row.kind === 'missing' ? 'ない' : row.after}</span>
              <span className="inv-state">
                {row.kind === 'missing' ? (
                  <span className="inventory-badge">見つからない（印を残す）</span>
                ) : row.toShopping ? (
                  <span className="inventory-badge is-yellow">買い出しリストへ</span>
                ) : row.kind === 'added' ? (
                  <span className="inventory-badge is-green">新しく足した</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StocktakePanel({
  snapshot,
  baseline,
  sending,
  act,
  onOpenStocktake,
}: {
  snapshot: InventorySnapshot;
  baseline: InventoryBaseline | null;
  sending: boolean;
  act: Act;
  onOpenStocktake: () => void;
}) {
  const open = snapshot.stocktake && snapshot.stocktake.confirmedAt === null;
  const done = snapshot.work.filter((entry) => entry.doneAt !== null).length;
  const total = snapshot.sections.length;
  const groups = duplicateNameGroups(snapshot.items);
  const labels = sectionPathLabels(snapshot);
  const diff = open ? stocktakeDiff(baseline, snapshot) : [];
  const [confirming, setConfirming] = useState(false);
  const people = new Set(snapshot.work.flatMap((entry) => (entry.doneBy ? [entry.doneBy] : [])));
  return (
    <section className="inventory-block inventory-wide">
      <div className="inventory-block-head">
        <h3>{open ? `棚卸 ${dateWithWeekday(snapshot.stocktake?.startedAt ?? '')}` : '棚卸'}</h3>
        {open && <span className="inventory-tag is-provisional">確定前</span>}
      </div>
      {!open ? (
        <>
          <p className="inventory-note">
            {snapshot.hasConfirmed
              ? 'いま作業中の棚卸はありません。'
              : 'まだ1回もしていません。置き場所と棚を作ってから始めます。'}
          </p>
          <button
            type="button"
            disabled={sending || total === 0}
            onClick={() => void act('inventory-stocktake-start')}
          >
            棚卸を始める
          </button>
        </>
      ) : (
        <>
          <p className="inventory-progress">入れた人 {people.size}人</p>
          <ul className="inventory-list">
            {snapshot.work
              .filter((entry) => entry.lockedBy)
              .map((entry) => (
                <li key={entry.sectionId} className="inventory-item inventory-lock-line">
                  🔒 {entry.lockedByName}：{shortPlace(labels.get(entry.sectionId) ?? '')}
                </li>
              ))}
          </ul>
          <h4 className="inventory-group-title">
            {snapshot.hasConfirmed
              ? `前回と違う物 ${diff.length}件`
              : `登録した物 ${diff.length}件`}
          </h4>
          {diff.length === 0 && <p className="inventory-empty">違う物はありません。</p>}
          {DIFF_GROUPS.map((group) => (
            <DiffGroup
              key={group.id}
              group={group}
              rows={diff.filter(group.match)}
              labels={labels}
            />
          ))}
          <button type="button" className="secondary" onClick={onOpenStocktake}>
            区画ごとの入力を見る ›
          </button>
          <div className="stocktake-bar">
            <p className="inventory-progress">
              <strong>{done}</strong> / {total} 区画 済
              {total - done > 0 && `・まだ${total - done}区画`}
            </p>
            {confirming ? (
              <div className="inventory-confirm" role="alertdialog" aria-label="棚卸の確定の確認">
                <p>
                  {done === total
                    ? '棚卸を確定します。よいですか'
                    : `まだの区画が${total - done}あります。それでも確定しますか`}
                </p>
                <div className="inventory-confirm-actions">
                  <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                    やめる
                  </button>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      void act('inventory-stocktake-confirm', { force: done !== total }, () =>
                        setConfirming(false),
                      )
                    }
                  >
                    確定する
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" disabled={sending} onClick={() => setConfirming(true)}>
                棚卸を確定する
              </button>
            )}
          </div>
          <p className="inventory-hint">
            確定すると仮が外れる。「少ない」「ない」や目安より少ない消耗品は買い出しリストへ入る。
          </p>
        </>
      )}
      {groups.length > 0 && (
        <div className="inventory-merge">
          <h4>名前のゆれ</h4>
          {groups.map((group) => (
            <div key={group.map((item) => item.id).join()} className="inventory-merge-row">
              <span>{group.map((item) => item.name).join(' ＝ ')}</span>
              <ConfirmButton
                className="small"
                label="まとめる"
                disabled={sending}
                onConfirm={() => {
                  const [target, ...rest] = group;
                  // 1つずつ順に、まとめる（同時に走らせない）
                  void (async () => {
                    for (const from of rest) {
                      if (!(await act('inventory-merge', { fromId: from.id, toId: target!.id })))
                        break;
                    }
                  })();
                }}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function OverduePanel({
  snapshot,
  sending,
  act,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
}) {
  const names = new Map(snapshot.items.map((item) => [item.id, item.name]));
  const loaned = snapshot.units.filter((unit) => unit.loan);
  const overdue = loaned.filter((unit) => isOverdue(unit.loan?.dueOn ?? null, snapshot.today));
  const within = loaned.filter((unit) => !overdue.includes(unit));
  return (
    <section className="inventory-block">
      <div className="inventory-block-head">
        <h3>
          期限すぎの貸出
          {overdue.length > 0 && <span className="inventory-count">{overdue.length}件</span>}
        </h3>
      </div>
      {overdue.length === 0 && <p className="inventory-empty">ありません。</p>}
      <ul className="inv-list">
        {overdue.map((unit) => (
          <li key={unit.id} className="inv-unit">
            <span className="inv-unit-main">
              <strong>
                {names.get(unit.itemId)} <UnitNo no={unit.no} />
              </strong>
              <span className="inv-sub is-overdue">
                {unit.loan?.memberName}・{dueText(unit.loan?.dueOn ?? null)}
              </span>
            </span>
            <button
              type="button"
              className="small secondary"
              disabled={sending}
              onClick={() => void act('inventory-return', { loanId: unit.loan?.id })}
            >
              返った
            </button>
          </li>
        ))}
      </ul>
      <p className="inventory-hint">
        罰にはつながらない。「返った」は本人が押し忘れたときの代わり。
      </p>
      {within.length > 0 && (
        <>
          <h4 className="inventory-group-title">貸出中（期限内）</h4>
          <ul className="inv-list">
            {within.map((unit) => (
              <li key={unit.id} className="inv-unit">
                <span className="inv-unit-main">
                  <strong>
                    {names.get(unit.itemId)} <UnitNo no={unit.no} />
                  </strong>
                  <span className="inv-sub">
                    {unit.loan?.memberName}・
                    {unit.loan?.dueOn ? `${dueText(unit.loan.dueOn)}まで` : '期限なし'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function NewItemsPanel({ snapshot }: { snapshot: InventorySnapshot }) {
  const added = [...snapshot.items]
    .filter((item) => item.addReason !== 'stocktake')
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    .slice(0, 20);
  const reasons = {
    bought: '買った',
    found: '見つかった',
    received: 'もらった',
    stocktake: '棚卸',
  };
  return (
    <section className="inventory-block">
      <h3>新しく足された物</h3>
      {added.length === 0 && <p className="inventory-empty">ありません。</p>}
      <ul className="inventory-list">
        {added.map((item) => (
          <li key={item.id} className="inventory-item inventory-loan-row">
            <strong>{item.name}</strong>
            <span className="inventory-due">
              {reasons[item.addReason]}・{item.addedBy ?? ''}さん
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 使った量：物ごとの月の合計がメイン。人ごとは小さなリンク */
function UsagePanel() {
  const load = useCallback(() => callFunction<UsageSummary | null>('inventory_usage_summary'), []);
  const { data } = useRemote(load);
  const [byMember, setByMember] = useState(false);
  return (
    <section className="inventory-block">
      <h3>使った量</h3>
      {!data && <p className="inventory-empty">まだありません。</p>}
      {data && !byMember && (
        <ul className="inventory-list">
          {data.byItem.map((row) => (
            <li key={`${row.itemId}${row.month}`} className="inventory-item inventory-loan-row">
              <strong>{row.itemName}</strong>
              <span className="inventory-due">
                {row.month}：{row.qty > 0 ? `${row.qty}（${row.times}回）` : `${row.times}回`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && byMember && (
        <ul className="inventory-list">
          {data.byMember.map((row) => (
            <li key={`${row.memberId}${row.month}`} className="inventory-item inventory-loan-row">
              <strong>{row.name}</strong>
              <span className="inventory-due">
                {row.month}：{row.times}回
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && (
        <button type="button" className="inventory-link" onClick={() => setByMember(!byMember)}>
          {byMember ? '‹ 物ごとの合計' : '人ごとの合計 ›'}
        </button>
      )}
    </section>
  );
}
