import {
  USAGE_LEVEL_LABELS,
  USAGE_LEVELS,
  USAGE_QUANTITIES,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { NumberInput } from './NumberInput.tsx';
import { noticeOf, stockSummary, unitOf, type UseNotice } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 「使った」を報告するシート。個数の物は数（1・2・5・10 か自由）、残量の物は「残り少ない」「なくなった」 */
export function UseSheet({
  item,
  snapshot,
  sending,
  act,
  onUsed,
  onClose,
}: {
  item: InventoryItem | null;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onUsed: (notice: UseNotice) => void;
  onClose: () => void;
}) {
  const [qty, setQty] = useState(1);
  return (
    <Sheet open={item !== null} label="使った報告" onClose={onClose}>
      {item && (
        <div className="inventory-sheet">
          <div className="inventory-sheet-head">
            <h3>{item.name}を使った</h3>
            <span className="inventory-note">残り {stockSummary(item, snapshot)}</span>
          </div>
          {item.tracking === 'count' ? (
            <>
              <p className="inventory-label">何{unitOf(item)}</p>
              <div className="inventory-amount">
                <NumberInput
                  label={`${item.name}を使った数`}
                  value={qty}
                  min={1}
                  onChange={setQty}
                />
                <div className="inventory-chips" role="group" aria-label="よく使う数">
                  {USAGE_QUANTITIES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={qty === value ? 'chip chip-small is-picked' : 'chip chip-small'}
                      onClick={() => setQty(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
              <p className="inventory-note">押すとすぐ記録。何に使ったかは書かなくてよい。</p>
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  void act('inventory-use', { itemId: item.id, qty }, (reply) => {
                    onUsed(noticeOf(item, { qty }, reply.usageId));
                    setQty(1);
                    onClose();
                  })
                }
              >
                {qty}
                {unitOf(item)}使った
              </button>
            </>
          ) : (
            <>
              <p className="inventory-note">減ってきたら、どちらか1つを押します。</p>
              <div className="inventory-chips" role="group" aria-label="残量の報告">
                {USAGE_LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={`chip chip-wide is-level-${level}`}
                    disabled={sending}
                    onClick={() =>
                      void act('inventory-use', { itemId: item.id, level }, (reply) => {
                        onUsed(noticeOf(item, { level }, reply.usageId));
                        onClose();
                      })
                    }
                  >
                    {USAGE_LEVEL_LABELS[level]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
