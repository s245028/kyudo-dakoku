import {
  INVENTORY_TRACKINGS,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryTracking,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 備品の設定のシート（管理のしかた・目安・単位・並び順）。備品の登録と、備品のくわしい画面から開く */
export function ItemSettingsSheet({
  item,
  snapshot,
  sending,
  act,
  onClose,
}: {
  item: InventoryItem | null;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  return (
    <Sheet open={item !== null} label="備品の設定" onClose={onClose}>
      {item && (
        <ItemForm
          key={item.id}
          item={item}
          used={
            snapshot.stocks.some((stock) => stock.itemId === item.id) ||
            snapshot.units.some((unit) => unit.itemId === item.id)
          }
          sending={sending}
          act={act}
          onClose={onClose}
        />
      )}
    </Sheet>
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
        並び順（小さいほど上）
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
