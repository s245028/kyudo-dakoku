import {
  circledNumber,
  DISCARD_REASON_LABELS,
  DISCARD_REASONS,
  LEVEL_LABELS,
  sectionPathLabels,
  type DiscardReason,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { NumberInput } from './NumberInput.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 廃棄のシートを開くときの対象。どれ（1点物の番号）／どの区画かを先に選んだ状態で開ける */
export type DiscardTarget = { item: InventoryItem; unitId?: string; sectionId?: string };

/** 廃棄のシート（副務と管理者だけ）。1点物は「どれ」、個数の物は区画と数、残量の物は区画を選ぶ。履歴は消えず、戻せる */
export function DiscardSheet({
  target,
  snapshot,
  sending,
  act,
  onClose,
}: {
  target: DiscardTarget | null;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  return (
    <Sheet open={target !== null} label="廃棄する" onClose={onClose}>
      {target && (
        <DiscardForm
          key={target.item.id}
          target={target}
          snapshot={snapshot}
          sending={sending}
          act={act}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function DiscardForm({
  target,
  snapshot,
  sending,
  act,
  onClose,
}: {
  target: DiscardTarget;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const { item } = target;
  const labels = sectionPathLabels(snapshot);
  const units = snapshot.units.filter(
    (unit) => unit.itemId === item.id && unit.status === 'present',
  );
  const places = snapshot.stocks.filter(
    (stock) => stock.itemId === item.id && (item.tracking === 'level' || (stock.qty ?? 0) > 0),
  );
  const firstFree = units.find((unit) => !unit.loan)?.id ?? null;
  const [unitId, setUnitId] = useState<string | null>(target.unitId ?? firstFree);
  const [sectionId, setSectionId] = useState<string | null>(
    target.sectionId ?? places[0]?.sectionId ?? null,
  );
  const [reason, setReason] = useState<DiscardReason>('broken');
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const [shop, setShop] = useState(false);
  const stock = places.find((entry) => entry.sectionId === sectionId);
  const max = stock?.qty ?? 1;
  const unit = units.find((entry) => entry.id === unitId);
  const unitName = item.unit === '' ? '個' : item.unit;
  const ready =
    item.tracking === 'single'
      ? unit !== undefined
      : item.tracking === 'count'
        ? stock !== undefined && qty >= 1
        : stock !== undefined;
  const label =
    item.tracking === 'single'
      ? unit
        ? `${circledNumber(unit.no)}を廃棄する`
        : '廃棄する'
      : item.tracking === 'count'
        ? `${qty}${unitName}を廃棄する`
        : 'この区画の分を廃棄する';
  const params =
    item.tracking === 'single'
      ? { unitId }
      : item.tracking === 'count'
        ? { itemId: item.id, sectionId, qty }
        : { itemId: item.id, sectionId };

  return (
    <div className="inventory-sheet">
      <h3>{item.name}を廃棄する</h3>
      {item.tracking === 'single' && (
        <div className="inventory-group">
          <span className="inventory-label">どれ</span>
          <div className="inventory-chips" role="group" aria-label="どれ">
            {units.map((entry) => (
              <button
                key={entry.id}
                type="button"
                disabled={entry.loan !== null}
                className={unitId === entry.id ? 'chip chip-no is-picked' : 'chip chip-no'}
                onClick={() => setUnitId(entry.id)}
              >
                {circledNumber(entry.no)}
                {entry.loan ? ' 貸出中' : ''}
              </button>
            ))}
          </div>
          {units.length === 0 && <p className="inventory-empty">廃棄できる物がありません。</p>}
        </div>
      )}
      {item.tracking !== 'single' && (
        <div className="inventory-group">
          <span className="inventory-label">区画</span>
          <div className="inventory-chips" role="group" aria-label="区画">
            {places.map((entry) => (
              <button
                key={entry.sectionId}
                type="button"
                className={sectionId === entry.sectionId ? 'chip is-picked' : 'chip'}
                onClick={() => {
                  setSectionId(entry.sectionId);
                  setQty(1);
                }}
              >
                {labels.get(entry.sectionId) ?? ''}・
                {item.tracking === 'count'
                  ? `${entry.qty ?? 0}${unitName}`
                  : entry.level
                    ? LEVEL_LABELS[entry.level]
                    : ''}
              </button>
            ))}
          </div>
          {places.length === 0 && <p className="inventory-empty">廃棄できる在庫がありません。</p>}
        </div>
      )}
      {item.tracking === 'count' && stock && (
        <div className="inventory-group">
          <span className="inventory-label">数（最大{max}）</span>
          <NumberInput
            label="廃棄する数"
            value={qty}
            min={1}
            onChange={(value) => setQty(Math.min(max, Math.max(1, value)))}
          />
        </div>
      )}
      <div className="inventory-group">
        <span className="inventory-label">理由</span>
        <div className="inventory-chips" role="group" aria-label="理由">
          {DISCARD_REASONS.map((value) => (
            <button
              key={value}
              type="button"
              className={reason === value ? 'chip is-picked' : 'chip'}
              onClick={() => setReason(value)}
            >
              {DISCARD_REASON_LABELS[value]}
            </button>
          ))}
        </div>
      </div>
      <label className="inventory-field">
        ひとこと（なくてもよい）
        <input
          type="text"
          maxLength={200}
          placeholder="例：つまみが割れた"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <label className="inventory-check">
        <input type="checkbox" checked={shop} onChange={(event) => setShop(event.target.checked)} />
        買い出しリストにも入れる
      </label>
      <p className="inventory-hint">履歴は消えず、「廃棄の履歴」から戻せます。</p>
      <button
        type="button"
        disabled={sending || !ready}
        onClick={() =>
          void act('inventory-discard', { ...params, reason, note, addToShopping: shop }, onClose)
        }
      >
        {label}
      </button>
    </div>
  );
}
