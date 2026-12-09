import type { PracticeRule } from '@kyudo/core';
import { useRef, useState } from 'react';
import { useRevealSelected } from '../../lib/useRevealSelected.ts';
import { SwipePager } from '../../components/SwipePager.tsx';
import { SwipeSide } from '../../components/SwipeSide.tsx';
import { InventoryTab } from '../inventory/InventoryTab.tsx';
import { PresenceTab } from './PresenceTab.tsx';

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
        neighbors="onDrag"
        renderFace={(offset) =>
          offset !== 0 ? (
            <SwipeSide title={page === 'presence' ? '備品' : '在室'} />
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
