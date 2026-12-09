import {
  FREQUENT_MODE_LABELS,
  FREQUENT_SWITCH_REPORTS,
  frequentItems,
  frequentSwitchNotice,
  itemLevel,
  LEVEL_LABELS,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { FrequentSorter } from './FrequentSorter.tsx';
import { QuickButton, QuickHint } from './QuickUse.tsx';
import { stockSummary } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/**
 * よく使う消耗品。行の右端の小さな札を押す。個数の物は「使った」（数はシートで）、残量の物は「残り少ない」。
 * 見出しの下に、いまの並び方（副務が選んだ順／報告の多い順）を出す。副務と管理者には「並べ替え」がある
 */
export function Frequent({
  snapshot,
  sending,
  canManage,
  act,
  onUse,
  onQuick,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  canManage: boolean;
  act: Act;
  onUse: (item: InventoryItem) => void;
  onQuick: (item: InventoryItem) => void;
}) {
  const [sorting, setSorting] = useState(false);
  const { mode } = snapshot.frequent;
  const items = frequentItems(snapshot.items, snapshot.usageCounts, mode);
  if (canManage && sorting) {
    return (
      <FrequentSorter
        snapshot={snapshot}
        sending={sending}
        act={act}
        onClose={() => setSorting(false)}
      />
    );
  }
  if (items.length === 0) {
    return <p className="inventory-empty">消耗品は、棚卸のあとにここに並びます。</p>;
  }
  return (
    <>
      {canManage && <SwitchCard snapshot={snapshot} sending={sending} act={act} />}
      <section className="inventory-frequent">
        <div className="frequent-head">
          <p className="inventory-divider">よく使う消耗品（押すだけ）</p>
          {canManage && (
            <button type="button" className="inventory-link" onClick={() => setSorting(true)}>
              並べ替え
            </button>
          )}
        </div>
        <span className="inventory-tag frequent-mode">{FREQUENT_MODE_LABELS[mode]}</span>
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
                    {item.tracking === 'level' && level ? (
                      <>
                        いま{' '}
                        <span className={`inventory-level is-level-${level}`}>
                          {LEVEL_LABELS[level]}
                        </span>
                      </>
                    ) : (
                      `残り ${stockSummary(item, snapshot)}`
                    )}
                  </span>
                </button>
                <span className="inv-act is-always">
                  <QuickButton
                    item={item}
                    snapshot={snapshot}
                    sending={sending}
                    onPress={onQuick}
                  />
                </span>
              </li>
            );
          })}
        </ul>
        {items.some((item) => item.tracking === 'level') && <QuickHint />}
      </section>
    </>
  );
}

/** 使った報告が10件たまったときの知らせ（副務と管理者だけ）。切り替えは、押したときだけ */
function SwitchCard({
  snapshot,
  sending,
  act,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
}) {
  const notice = frequentSwitchNotice(snapshot);
  if (!notice) return null;
  const current = frequentItems(snapshot.items, snapshot.usageCounts, 'manual');
  return (
    <section className="frequent-card" aria-label="報告の多い順への切り替え">
      <h3>使った報告が{FREQUENT_SWITCH_REPORTS}件たまりました</h3>
      <p className="inventory-note">報告の多い順にすると、こう変わります（副務だけに出る知らせ）</p>
      <ol className="frequent-preview">
        {notice.top.map((entry, index) => (
          <li key={entry.item.id}>
            <span className="sorter-no" aria-hidden="true">
              {index + 1}
            </span>
            <strong>{entry.item.name}</strong>
            <span className="inv-sub">
              {entry.count}件・{entry.nowRank === null ? '今は出ていない' : `今 ${entry.nowRank}番`}
            </span>
          </li>
        ))}
        {notice.more > 0 && (
          <li>
            <span className="sorter-no is-more" aria-hidden="true">
              …
            </span>
            <span className="inv-sub">あと{notice.more}つ</span>
          </li>
        )}
      </ol>
      <div className="frequent-card-actions">
        <button
          type="button"
          disabled={sending}
          onClick={() =>
            void act('inventory-frequent-save', {
              ids: current.map((item) => item.id),
              mode: 'auto',
            })
          }
        >
          切り替える
        </button>
        <button
          type="button"
          className="secondary"
          disabled={sending}
          onClick={() => void act('inventory-frequent-snooze')}
        >
          まだ手動で
        </button>
      </div>
    </section>
  );
}
