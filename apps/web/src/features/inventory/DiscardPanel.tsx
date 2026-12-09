import {
  circledNumber,
  DISCARD_REASON_LABELS,
  LEVEL_LABELS,
  sectionLabels,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import { DiscardSheet, type DiscardTarget } from './DiscardSheet.tsx';
import { searchItems } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

const dateText = (iso: string) => {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
};

/** 廃棄できる1行：1点物の1つ、個数の物の区画の数、残量の物の区画 */
type Row = { key: string; item: InventoryItem; sectionId: string; unitId?: string; text: string };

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
  const [target, setTarget] = useState<DiscardTarget | null>(null);
  const [query, setQuery] = useState('');
  const labels = useMemo(() => sectionLabels(snapshot), [snapshot]);
  const unseen = snapshot.reports.filter((report) => report.seenAt === null);

  const rows: Row[] = [
    ...snapshot.units
      .filter((unit) => unit.status === 'present' && !unit.loan)
      .flatMap((unit): Row[] => {
        const item = snapshot.items.find((entry) => entry.id === unit.itemId);
        return item
          ? [
              {
                key: unit.id,
                item,
                sectionId: unit.sectionId ?? '',
                unitId: unit.id,
                text: circledNumber(unit.no),
              },
            ]
          : [];
      }),
    ...snapshot.stocks.flatMap((stock): Row[] => {
      const item = snapshot.items.find((entry) => entry.id === stock.itemId);
      if (!item || item.tracking === 'single') return [];
      if (item.tracking === 'count' && (stock.qty ?? 0) <= 0) return [];
      const text =
        item.tracking === 'count'
          ? `${stock.qty ?? 0}${item.unit}`
          : stock.level
            ? LEVEL_LABELS[stock.level]
            : '';
      return [{ key: `${item.id}${stock.sectionId}`, item, sectionId: stock.sectionId, text }];
    }),
  ];
  const keep = new Set(
    searchItems(
      rows.map((row) => row.item),
      query,
    ).map((item) => item.id),
  );
  const targets = rows.filter((row) => keep.has(row.item.id));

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
      <input
        type="search"
        className="inventory-search"
        placeholder="🔍 名前で探す"
        aria-label="廃棄する備品を名前で探す"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <ul className="inventory-list">
        {targets.length === 0 && (
          <li className="inventory-empty">
            {rows.length === 0 ? '廃棄できる備品がありません。' : '見つかりません。'}
          </li>
        )}
        {targets.map((entry) => (
          <li key={entry.key} className="inventory-item inventory-loan-row">
            <div>
              <strong>
                {entry.item.name}
                {entry.unitId ? entry.text : ''}
              </strong>
              <span className="inventory-due">
                {labels.get(entry.sectionId)}
                {entry.unitId ? '' : `：${entry.text}`}
              </span>
            </div>
            <button
              type="button"
              className="small secondary"
              onClick={() =>
                setTarget(
                  entry.unitId
                    ? { item: entry.item, unitId: entry.unitId }
                    : { item: entry.item, sectionId: entry.sectionId },
                )
              }
            >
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
                {discard.level ? `（${LEVEL_LABELS[discard.level]}）` : ''}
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
      <DiscardSheet
        target={target}
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setTarget(null)}
      />
    </section>
  );
}
