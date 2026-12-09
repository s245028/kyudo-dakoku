import {
  circledNumber,
  DISCARD_REASON_LABELS,
  DISCARD_REASONS,
  sectionLabels,
  type DiscardReason,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryUnit,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

const dateText = (iso: string) => {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
};

type Target =
  | { kind: 'unit'; item: InventoryItem; unit: InventoryUnit }
  | { kind: 'count'; item: InventoryItem; sectionId: string; max: number };

/** 「壊れた」の知らせと、廃棄・戻す（履歴は消えない）。写真は今回はつけない */
export function DiscardPanel({
  snapshot,
  sending,
  act,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const labels = useMemo(() => sectionLabels(snapshot), [snapshot]);
  const unseen = snapshot.reports.filter((report) => report.seenAt === null);

  const targets: Target[] = [
    ...snapshot.units
      .filter((unit) => unit.status === 'present' && !unit.loan)
      .flatMap((unit): Target[] => {
        const item = snapshot.items.find((entry) => entry.id === unit.itemId);
        return item ? [{ kind: 'unit', item, unit }] : [];
      }),
    ...snapshot.stocks.flatMap((stock): Target[] => {
      const item = snapshot.items.find((entry) => entry.id === stock.itemId);
      return item && item.tracking === 'count' && (stock.qty ?? 0) > 0
        ? [{ kind: 'count', item, sectionId: stock.sectionId, max: stock.qty ?? 0 }]
        : [];
    }),
  ];

  return (
    <section className="inventory-block">
      <h3>壊れた知らせ・廃棄</h3>
      <h4>「壊れた」の知らせ</h4>
      {unseen.length === 0 && <p className="inventory-empty">新しい知らせはありません。</p>}
      <ul className="inventory-list">
        {unseen.map((report) => (
          <li key={report.id} className="inventory-item">
            <div className="inventory-item-head">
              <strong>
                {report.itemName}
                {report.unitNo ? circledNumber(report.unitNo) : ''}
              </strong>
              <span className="inventory-total">{dateText(report.at)}</span>
            </div>
            <p className="inventory-note">
              {report.by}さん{report.note ? `：${report.note}` : ''}
            </p>
            <button
              type="button"
              className="small secondary"
              disabled={sending}
              onClick={() => void act('inventory-broken-seen', { id: report.id })}
            >
              確認した
            </button>
          </li>
        ))}
      </ul>

      <h4>廃棄する</h4>
      <ul className="inventory-list">
        {targets.length === 0 && <p className="inventory-empty">廃棄できる備品がありません。</p>}
        {targets.map((entry) => (
          <li
            key={entry.kind === 'unit' ? entry.unit.id : `${entry.item.id}${entry.sectionId}`}
            className="inventory-item inventory-loan-row"
          >
            <div>
              <strong>
                {entry.item.name}
                {entry.kind === 'unit' ? circledNumber(entry.unit.no) : ''}
              </strong>
              <span className="inventory-due">
                {labels.get(entry.kind === 'unit' ? (entry.unit.sectionId ?? '') : entry.sectionId)}
                {entry.kind === 'count' ? `：${entry.max}${entry.item.unit}` : ''}
              </span>
            </div>
            <button type="button" className="small secondary" onClick={() => setTarget(entry)}>
              廃棄
            </button>
          </li>
        ))}
      </ul>

      <h4>履歴</h4>
      {snapshot.discards.length === 0 && (
        <p className="inventory-empty">廃棄の履歴はありません。</p>
      )}
      <ul className="inventory-list">
        {snapshot.discards.map((discard) => (
          <li key={discard.id} className="inventory-item">
            <div className="inventory-item-head">
              <strong className={discard.restoredAt ? 'is-canceled' : undefined}>
                {discard.itemName}
                {discard.unitNo ? circledNumber(discard.unitNo) : ''}
                {discard.qty ? `×${discard.qty}` : ''}
              </strong>
              <span className="inventory-total">{dateText(discard.at)}</span>
            </div>
            <p className="inventory-note">
              {DISCARD_REASON_LABELS[discard.reason]}
              {discard.note ? `・${discard.note}` : ''}・{discard.by}
              {discard.restoredAt ? '（戻しました）' : ''}
            </p>
            {!discard.restoredAt && (
              <button
                type="button"
                className="small secondary"
                disabled={sending}
                onClick={() => void act('inventory-restore', { discardId: discard.id })}
              >
                戻す
              </button>
            )}
          </li>
        ))}
      </ul>
      <DiscardSheet target={target} sending={sending} act={act} onClose={() => setTarget(null)} />
    </section>
  );
}

function DiscardSheet({
  target,
  sending,
  act,
  onClose,
}: {
  target: Target | null;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<DiscardReason>('broken');
  const [note, setNote] = useState('');
  const [qty, setQty] = useState(1);
  const [shop, setShop] = useState(false);
  return (
    <Sheet open={target !== null} label="廃棄する" onClose={onClose}>
      {target && (
        <div className="inventory-sheet">
          <h3>{target.item.name}を廃棄する</h3>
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
          {target.kind === 'count' && (
            <label className="inventory-field">
              数（最大{target.max}）
              <input
                type="number"
                min={1}
                max={target.max}
                value={qty}
                onChange={(event) =>
                  setQty(Math.min(target.max, Math.max(1, Number(event.target.value) || 1)))
                }
              />
            </label>
          )}
          <label className="inventory-field">
            ひとこと（任意）
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <label className="inventory-check">
            <input
              type="checkbox"
              checked={shop}
              onChange={(event) => setShop(event.target.checked)}
            />
            買い出しリストにも入れる
          </label>
          <button
            type="button"
            disabled={sending}
            onClick={() =>
              void act(
                'inventory-discard',
                target.kind === 'unit'
                  ? { unitId: target.unit.id, reason, note, addToShopping: shop }
                  : {
                      itemId: target.item.id,
                      sectionId: target.sectionId,
                      qty,
                      reason,
                      note,
                      addToShopping: shop,
                    },
                () => {
                  setNote('');
                  setShop(false);
                  onClose();
                },
              )
            }
          >
            廃棄する
          </button>
        </div>
      )}
    </Sheet>
  );
}
