import {
  itemLevel,
  itemTotal,
  nameCandidates,
  sectionPathLabels,
  LEVEL_LABELS,
  type InventoryItem,
  type InventoryShopping,
  type InventorySnapshot,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { BuySheet } from './BuySheet.tsx';
import { PageHead } from './PageHead.tsx';
import { itemPlaces, shortDate } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 買い出しリスト。だれでも見て、書き足せる。「買った」は副務だけ。買い足した記録は消えずに残る */
export function ShoppingList({
  snapshot,
  canBuy,
  sending,
  act,
  back,
  onBack,
}: {
  snapshot: InventorySnapshot;
  canBuy: boolean;
  sending: boolean;
  act: Act;
  back: string;
  onBack: () => void;
}) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [writing, setWriting] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const labels = useMemo(() => sectionPathLabels(snapshot), [snapshot]);
  const waiting = snapshot.shopping.filter((entry) => entry.boughtAt === null);
  const bought = snapshot.shopping.filter((entry) => entry.boughtAt !== null);

  async function copyList() {
    const chosen = waiting.filter((entry) => checked.has(entry.id));
    const lines = (chosen.length > 0 ? chosen : waiting).map((entry) => `・${entry.name}`);
    try {
      await navigator.clipboard.writeText(`買い出しリスト\n${lines.join('\n')}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="inventory-view inventory-shopping">
      <PageHead back={back} onBack={onBack} title="買い出しリスト" />
      <div className="inventory-block-head">
        <p className="inventory-note">{waiting.length}件</p>
        <button
          type="button"
          className="small secondary"
          disabled={waiting.length === 0}
          onClick={() => void copyList()}
        >
          {copied ? 'コピーしました' : 'コピー（LINE用）'}
        </button>
      </div>
      {waiting.length === 0 && <p className="inventory-empty">買うものはありません。</p>}
      <ul className="inv-list inventory-face">
        {waiting.map((entry) => (
          <ShoppingRow
            key={entry.id}
            entry={entry}
            snapshot={snapshot}
            checked={checked.has(entry.id)}
            onCheck={(on) =>
              setChecked((current) => {
                const next = new Set(current);
                if (on) next.add(entry.id);
                else next.delete(entry.id);
                return next;
              })
            }
            canBuy={canBuy}
            onBuy={() => setBuying(entry.id)}
          />
        ))}
      </ul>
      <button type="button" className="secondary inventory-add" onClick={() => setWriting(true)}>
        ＋ リストに書き足す（登録していない物も）
      </button>
      <p className="inventory-hint">「買った」は副務が押す。部員は見る・書き足すだけ。</p>
      {bought.length > 0 && (
        <section>
          <h3 className="inventory-group-title">買い足した記録</h3>
          <ul className="inv-list inventory-face">
            {bought.map((entry) => {
              const item = entry.itemId
                ? snapshot.items.find((row) => row.id === entry.itemId)
                : undefined;
              const place = entry.boughtSectionId ? labels.get(entry.boughtSectionId) : undefined;
              return (
                <li key={entry.id} className="inv-unit">
                  <span className="inv-unit-main">
                    <strong>{entry.name}</strong>
                    <span className="inv-sub">
                      {entry.boughtAt ? shortDate(entry.boughtAt) : ''}
                      {place && `・${place}`}
                      {entry.boughtMemo !== '' && `・${entry.boughtMemo}`}
                    </span>
                    {entry.boughtCleared.length > 0 && (
                      <span className="inv-sub">
                        使い切り：
                        {entry.boughtCleared.map((id) => labels.get(id) ?? '').join('、')}
                      </span>
                    )}
                  </span>
                  <span className="inv-qty">
                    {entry.boughtAmount !== ''
                      ? entry.boughtAmount
                      : item?.tracking === 'level'
                        ? '残量を「ある」に'
                        : ''}
                  </span>
                  <span className="inv-sub">{entry.boughtBy ?? ''}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <WriteSheet
        open={writing}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setWriting(false)}
      />
      <BuySheet
        entryId={buying}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setBuying(null)}
      />
    </div>
  );
}

function ShoppingRow({
  entry,
  snapshot,
  checked,
  onCheck,
  canBuy,
  onBuy,
}: {
  entry: InventoryShopping;
  snapshot: InventorySnapshot;
  checked: boolean;
  onCheck: (on: boolean) => void;
  canBuy: boolean;
  onBuy: () => void;
}) {
  const item = entry.itemId ? snapshot.items.find((row) => row.id === entry.itemId) : undefined;
  const places = item ? itemPlaces(item, snapshot) : [];
  const state = item ? stateTag(item, snapshot) : null;
  return (
    <li className="inv-row inv-shop">
      <label className="inventory-check inv-shop-check">
        <input
          type="checkbox"
          checked={checked}
          aria-label={`${entry.name}を選ぶ`}
          onChange={(event) => onCheck(event.target.checked)}
        />
      </label>
      <span className="inv-row-main">
        <span className="inv-name">
          <strong>{entry.name}</strong>
          {state ? (
            <span className={`inventory-badge ${state.tone}`}>{state.text}</span>
          ) : entry.auto ? null : (
            <span className="inventory-tag">書き足し</span>
          )}
        </span>
        <span className="inv-where">{places[0] ?? '登録していない物'}</span>
        <span className="inv-sub">
          {shortDate(entry.addedAt)}{' '}
          {entry.auto ? '在庫が少なくなって' : `${entry.addedBy ?? ''}さんが書き足し`}
        </span>
      </span>
      {canBuy && (
        <span className="inv-act is-always">
          <button type="button" className="small" onClick={onBuy}>
            買った
          </button>
        </span>
      )}
    </li>
  );
}

function stateTag(
  item: InventoryItem,
  snapshot: InventorySnapshot,
): { text: string; tone: string } | null {
  if (item.tracking === 'count') {
    const total = itemTotal(item, snapshot);
    const target = item.threshold !== null ? `（目安${item.threshold}）` : '';
    return { text: `${total}${item.unit}${target}`, tone: 'is-red' };
  }
  if (item.tracking === 'level') {
    const level = itemLevel(item, snapshot);
    if (level === 'low') return { text: LEVEL_LABELS.low, tone: 'is-yellow' };
    if (level === 'out') return { text: LEVEL_LABELS.out, tone: 'is-red' };
  }
  return null;
}

/** リストに書き足すシート。同じ名前の備品が候補に出る。登録していない物も書ける */
function WriteSheet({
  open,
  snapshot,
  sending,
  act,
  onClose,
}: {
  open: boolean;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [itemId, setItemId] = useState<string | null>(null);
  const onList = new Set(
    snapshot.shopping.flatMap((entry) =>
      entry.boughtAt === null && entry.itemId ? [entry.itemId] : [],
    ),
  );
  const typed = name.trim();
  const candidates = useMemo(
    () =>
      typed === '' || itemId
        ? []
        : nameCandidates(
            typed,
            snapshot.items.map((item) => item.name),
          )
            .map((label) => snapshot.items.find((item) => item.name === label))
            .filter((item): item is InventoryItem => item !== undefined && !onList.has(item.id)),
    // onList は shopping から作るので、shopping で見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [typed, itemId, snapshot.items, snapshot.shopping],
  );
  return (
    <Sheet open={open} label="買い出しリストに書き足す" onClose={onClose}>
      <div className="inventory-sheet">
        <h3>リストに書き足す</h3>
        <label className="inventory-field">
          買うもの
          <input
            type="text"
            maxLength={60}
            value={name}
            onChange={(event) => {
              setItemId(null);
              setName(event.target.value);
            }}
          />
        </label>
        {candidates.length > 0 && (
          <ul className="inventory-candidates" aria-label="登録している備品">
            {candidates.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setItemId(item.id);
                    setName(item.name);
                  }}
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="inventory-hint">
          登録していない物も書けます。LINEに貼れる形でコピーできます。
        </p>
        <button
          type="button"
          disabled={sending || typed === ''}
          onClick={() =>
            void act('inventory-shopping-add', itemId ? { itemId } : { name: typed }, () => {
              setName('');
              setItemId(null);
              onClose();
            })
          }
        >
          書き足す
        </button>
      </div>
    </Sheet>
  );
}
