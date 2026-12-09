import {
  INVENTORY_TRACKINGS,
  itemDeleteBlock,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryTracking,
} from '@kyudo/core';
import { useState } from 'react';
import { DiscardSheet, type DiscardTarget } from './DiscardSheet.tsx';
import { ItemSettingsSheet } from './ItemForm.tsx';
import { searchItems, stockSummary } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];
type Kind = 'all' | InventoryTracking;
type Mode = { id: string; kind: 'menu' | 'delete' } | null;

/** 備品の登録（副務と管理者）。名前で探して、行ごとの「…」から、設定を直す・廃棄する・登録を消す */
export function ItemSettings({
  snapshot,
  sending,
  act,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
}) {
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [discarding, setDiscarding] = useState<DiscardTarget | null>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [mode, setMode] = useState<Mode>(null);
  const items = searchItems(snapshot.items, query).filter(
    (item) => kind === 'all' || item.tracking === kind,
  );
  return (
    <section className="inventory-block">
      <h3>備品の登録</h3>
      <input
        type="search"
        className="inventory-search"
        placeholder="🔍 名前で探す"
        aria-label="備品を名前で探す"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="inventory-chips" role="group" aria-label="種類で絞る">
        {(['all', ...INVENTORY_TRACKINGS] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={kind === value ? 'chip chip-small is-picked' : 'chip chip-small'}
            onClick={() => setKind(value)}
          >
            {value === 'all' ? 'すべて' : TRACKING_LABELS[value]}
          </button>
        ))}
      </div>
      {snapshot.items.length === 0 && <p className="inventory-empty">備品はまだありません。</p>}
      {snapshot.items.length > 0 && items.length === 0 && (
        <p className="inventory-empty">見つかりません。</p>
      )}
      <ul className="inv-list inventory-face">
        {items.map((item) => {
          const block = itemDeleteBlock(item, snapshot);
          const open = mode?.id === item.id ? mode.kind : null;
          return (
            <li key={item.id} className="item-row">
              <div className="item-row-main">
                <span className="item-row-name">
                  <strong>{item.name}</strong>
                  <span className="inv-sub">
                    {TRACKING_LABELS[item.tracking]}
                    {item.tracking === 'count' && item.threshold !== null
                      ? `・目安 ${item.threshold}${item.unit}`
                      : ''}
                    ・{stockSummary(item, snapshot)}
                  </span>
                </span>
                <button
                  type="button"
                  className={open === 'menu' ? 'item-more is-open' : 'item-more'}
                  aria-label={`${item.name}の操作`}
                  aria-expanded={open === 'menu'}
                  onClick={() => setMode(open === 'menu' ? null : { id: item.id, kind: 'menu' })}
                >
                  …
                </button>
              </div>
              {open === 'menu' && (
                <div className="item-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMode(null);
                      setEditing(item);
                    }}
                  >
                    設定を直す
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMode(null);
                      setDiscarding({ item });
                    }}
                  >
                    廃棄する（数・理由）
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="is-danger"
                    aria-disabled={block !== null}
                    onClick={() => block === null && setMode({ id: item.id, kind: 'delete' })}
                  >
                    登録を消す
                  </button>
                  {block !== null && <p className="inventory-note">{block}</p>}
                </div>
              )}
              {open === 'delete' && (
                <div className="item-menu" role="alertdialog" aria-label="登録を消す確認">
                  <p className="inv-sub">
                    「{item.name}」の登録を消しますか？（記録がない物だけ消せます）
                  </p>
                  <span className="section-tools">
                    <button
                      type="button"
                      className="inventory-link is-danger"
                      disabled={sending}
                      onClick={() =>
                        void act('inventory-item-delete', { itemId: item.id }, () => setMode(null))
                      }
                    >
                      消す
                    </button>
                    <button type="button" className="inventory-link" onClick={() => setMode(null)}>
                      やめる
                    </button>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ItemSettingsSheet
        item={editing}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setEditing(null)}
      />
      <DiscardSheet
        target={discarding}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setDiscarding(null)}
      />
    </section>
  );
}
