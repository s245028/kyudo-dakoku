import {
  INVENTORY_TRACKINGS,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryTracking,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { stockSummary } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 備品の管理のしかた・目安・単位・並び順を決める */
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
  return (
    <section className="inventory-block">
      <h3>備品の設定</h3>
      {snapshot.items.length === 0 && <p className="inventory-empty">備品はまだありません。</p>}
      <ul className="inventory-list">
        {snapshot.items.map((item) => (
          <li key={item.id} className="inventory-item inventory-loan-row">
            <div>
              <strong>{item.name}</strong>
              <span className="inventory-due">
                {TRACKING_LABELS[item.tracking]}
                {item.tracking === 'count' && item.threshold !== null
                  ? `・目安 ${item.threshold}${item.unit}`
                  : ''}
                ・{stockSummary(item, snapshot)}
              </span>
            </div>
            <button type="button" className="small secondary" onClick={() => setEditing(item)}>
              設定
            </button>
          </li>
        ))}
      </ul>
      <Sheet open={editing !== null} label="備品の設定" onClose={() => setEditing(null)}>
        {editing && (
          <ItemForm
            key={editing.id}
            item={editing}
            used={
              snapshot.stocks.some((stock) => stock.itemId === editing.id) ||
              snapshot.units.some((unit) => unit.itemId === editing.id)
            }
            sending={sending}
            act={act}
            onClose={() => setEditing(null)}
          />
        )}
      </Sheet>
    </section>
  );
}

function ItemForm({
  item,
  used,
  sending,
  act,
  onClose,
}: {
  item: InventoryItem;
  used: boolean;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [category, setCategory] = useState(item.category);
  const [tracking, setTracking] = useState<InventoryTracking>(item.tracking);
  const [unit, setUnit] = useState(item.unit);
  const [threshold, setThreshold] = useState(item.threshold === null ? '' : String(item.threshold));
  const [sort, setSort] = useState(String(item.sort));
  return (
    <form
      className="inventory-sheet"
      onSubmit={(event) => {
        event.preventDefault();
        void act(
          'inventory-item-set',
          {
            id: item.id,
            name,
            category,
            tracking,
            unit,
            threshold: threshold === '' ? null : Number(threshold),
            sort: Number(sort) || 0,
          },
          onClose,
        );
      }}
    >
      <h3>{item.name}の設定</h3>
      <label className="inventory-field">
        名前
        <input
          type="text"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="inventory-field">
        分類
        <input
          type="text"
          maxLength={20}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        />
      </label>
      <div className="inventory-chips" role="group" aria-label="管理のしかた">
        {INVENTORY_TRACKINGS.map((value) => (
          <button
            key={value}
            type="button"
            disabled={used && value !== item.tracking}
            className={tracking === value ? 'chip is-picked' : 'chip'}
            onClick={() => setTracking(value)}
          >
            {TRACKING_LABELS[value]}
          </button>
        ))}
      </div>
      {used && (
        <p className="inventory-note">在庫が入っているので、管理のしかたは変えられません。</p>
      )}
      {tracking === 'count' && (
        <>
          <label className="inventory-field">
            単位（例：本・袋）
            <input
              type="text"
              maxLength={10}
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </label>
          <label className="inventory-field">
            目安（この数を下回ると買い出しへ）
            <input
              type="number"
              min={0}
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
            />
          </label>
        </>
      )}
      <label className="inventory-field">
        並び順（小さいほど上。よく使う消耗品の初期の並びになります）
        <input
          type="number"
          min={0}
          max={9999}
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        />
      </label>
      <button type="submit" disabled={sending || name.trim() === ''}>
        保存
      </button>
    </form>
  );
}
