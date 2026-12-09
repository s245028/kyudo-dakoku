import type { PracticeRule } from '@kyudo/core';
import { useRef, useState } from 'react';
import { useRevealSelected } from '../../lib/useRevealSelected.ts';
import { SwipePager } from '../../components/SwipePager.tsx';
import { SwipeSide } from '../../components/SwipeSide.tsx';
import { usePrefetched } from '../../lib/prefetch.ts';
import { InventoryTab } from '../inventory/InventoryTab.tsx';
import { INVENTORY_KEY, loadSnapshot } from '../inventory/useInventory.ts';
import { PresenceTab } from './PresenceTab.tsx';
import { loadPresence, PRESENCE_KEY } from './presenceQueries.ts';

type Page = 'presence' | 'inventory';

/** 下のタブの「道場」。上の切り替えで「在室」（配置図）と「備品」を行き来する */
export function DojoTab({
  selfId,
  selfName,
  rules,
  canBuy,
}: {
  selfId: string | null;
  /** 自分の名前（「自分が足した備品」を探すのに使う）。管理者ログインは null */
  selfName: string | null;
  rules: readonly PracticeRule[];
  /** 買い出しリストの「買った」を押せるか（副務と管理者） */
  canBuy: boolean;
}) {
  const [page, setPage] = useState<Page>('presence');
  const [deep, setDeep] = useState(false);
  // 在室を読み終えてから、備品も先に読んでおく。そろったら、隣の面にも本物の中身を見せる
  const presence = usePrefetched(PRESENCE_KEY, loadPresence);
  const inventory = usePrefetched(INVENTORY_KEY, loadSnapshot, presence.data !== null);
  const ready = presence.data !== null && inventory.data !== null;
  const switchRow = useRef<HTMLDivElement>(null);
  useRevealSelected(switchRow, page);
  return (
    <div className="dojo-tab">
      {!(page === 'inventory' && deep) && (
        <>
          <h2 className="inventory-title">道場</h2>
          <div ref={switchRow} className="dojo-switch" role="tablist" aria-label="道場の表示">
            {(
              [
                ['presence', '在室'],
                ['inventory', '備品'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={page === id}
                className={page === id ? 'dojo-switch-item is-current' : 'dojo-switch-item'}
                onClick={() => setPage(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <SwipePager
        index={page === 'presence' ? 0 : 1}
        canPrev={page === 'inventory'}
        canNext={page === 'presence'}
        enabled={!(page === 'inventory' && deep)}
        onStep={(step) => setPage(step === 1 ? 'inventory' : 'presence')}
        neighbors={ready ? 'always' : 'onDrag'}
        renderFace={(offset) =>
          offset !== 0 ? (
            ready ? (
              page === 'presence' ? (
                <InventoryTab canBuy={canBuy} selfName={selfName} onDeep={setDeep} preview />
              ) : (
                <PresenceTab selfId={selfId} rules={rules} preview />
              )
            ) : (
              <SwipeSide title={page === 'presence' ? '備品' : '在室'} />
            )
          ) : page === 'presence' ? (
            <PresenceTab selfId={selfId} rules={rules} />
          ) : (
            <InventoryTab canBuy={canBuy} selfName={selfName} onDeep={setDeep} />
          )
        }
      />
    </div>
  );
}
