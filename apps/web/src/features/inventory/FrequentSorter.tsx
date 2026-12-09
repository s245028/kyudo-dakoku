import {
  FREQUENT_ITEM_COUNT,
  FREQUENT_SWITCH_REPORTS,
  frequentItems,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';
import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { Switch } from '../../components/Switch.tsx';
import { searchItems, stockSummary } from './inventoryView.ts';
import { moveItem } from './reorder.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/**
 * 「よく使う消耗品」をその場で並べ替える（副務と管理者だけ）。つまみをつかんで動かす／▲▼／✕で外す。
 * 「できた」で並びとモードを一度に保存する。保存するまで、部員の見え方は変えない
 */
export function FrequentSorter({
  snapshot,
  sending,
  act,
  onClose,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const { frequent, items, usageCounts, usageTotal } = snapshot;
  // 自動のときは、いまの自動の並びを初期値にして開く
  const [ids, setIds] = useState(() =>
    frequentItems(items, usageCounts, frequent.mode).map((item) => item.id),
  );
  // 自動のときに開いても、スイッチはオフで始める（「できた」で手動に戻る。自動のままにするならオンにする）
  const [auto, setAuto] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const byId = new Map(items.map((item) => [item.id, item]));
  const rows = ids.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const left = FREQUENT_ITEM_COUNT - rows.length;

  // つまみをつかんでいるあいだ、指（マウス）の位置にある行へ動かす
  useEffect(() => {
    if (dragging === null) return;
    const move = (event: PointerEvent) => {
      const children = Array.from(listRef.current?.children ?? []);
      if (children.length === 0) return;
      let target = children.findIndex((child) => {
        const box = child.getBoundingClientRect();
        return event.clientY >= box.top && event.clientY <= box.bottom;
      });
      if (target < 0) {
        const first = children[0]?.getBoundingClientRect();
        target = first && event.clientY < first.top ? 0 : children.length - 1;
      }
      setIds((current) => moveItem(current, current.indexOf(dragging), target));
    };
    const stop = () => setDragging(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [dragging]);

  const shift = (index: number, to: number) => setIds((current) => moveItem(current, index, to));
  return (
    <section className="frequent-sorter" data-no-swipe>
      <p className="frequent-band" role="status">
        <strong>並べ替え中</strong>（副務だけ）。⋮⋮
        をつかんで動かす。部員には『できた』を押すまで今の並びのまま。
      </p>
      <p className="inventory-divider">よく使う消耗品</p>
      <ul ref={listRef} className="inv-list inventory-face">
        {rows.map((item, index) => (
          <li
            key={item.id}
            className={dragging === item.id ? 'sorter-row is-dragging' : 'sorter-row'}
          >
            <button
              type="button"
              className="sorter-handle"
              aria-label={`${item.name}をつかんで動かす`}
              onPointerDown={(event) => {
                event.preventDefault();
                setDragging(item.id);
              }}
            >
              ⋮⋮
            </button>
            <span className="sorter-no" aria-hidden="true">
              {index + 1}
            </span>
            <span className="sorter-name">
              <strong>{item.name}</strong>
              <span className="inv-sub">
                {item.tracking === 'level' ? 'いま ' : '残り '}
                {stockSummary(item, snapshot)}
              </span>
            </span>
            <span className="sorter-moves">
              <button
                type="button"
                className="sorter-step"
                aria-label={`${item.name}を上へ`}
                disabled={index === 0}
                onClick={() => shift(index, index - 1)}
              >
                ▲
              </button>
              <button
                type="button"
                className="sorter-step"
                aria-label={`${item.name}を下へ`}
                disabled={index === rows.length - 1}
                onClick={() => shift(index, index + 1)}
              >
                ▼
              </button>
            </span>
            <button
              type="button"
              className="sorter-remove"
              aria-label={`${item.name}を外す`}
              onClick={() => setIds((current) => current.filter((id) => id !== item.id))}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="inventory-dashed"
        disabled={left <= 0}
        onClick={() => setAdding(true)}
      >
        ＋ 消耗品を足す（あと{Math.max(left, 0)}）
      </button>
      <div className="sorter-mode">
        <Switch checked={auto} onChange={setAuto}>
          報告の多い順にする
        </Switch>
        <span className="inv-sub">
          報告 {usageTotal}/{FREQUENT_SWITCH_REPORTS}件
        </span>
      </div>
      {auto && (
        <p className="inventory-note">
          オンのあいだは、使った報告の多い順に自動で並びます。上の並びは、オフに戻したときに使います。
        </p>
      )}
      <div className="sorter-actions">
        <button
          type="button"
          disabled={sending}
          onClick={() =>
            void act(
              'inventory-frequent-save',
              { ids: rows.map((item) => item.id), mode: auto ? 'auto' : 'manual' },
              onClose,
            )
          }
        >
          できた
        </button>
        <button type="button" className="inventory-link" onClick={onClose}>
          やめる
        </button>
      </div>
      <AddFrequentSheet
        open={adding}
        candidates={items.filter((item) => item.tracking !== 'single' && !ids.includes(item.id))}
        onPick={(item) => {
          setIds((current) => [...current, item.id].slice(0, FREQUENT_ITEM_COUNT));
          setAdding(false);
        }}
        onClose={() => setAdding(false)}
      />
    </section>
  );
}

/** 足す消耗品を、名前で探して選ぶ（1点物は出さない） */
function AddFrequentSheet({
  open,
  candidates,
  onPick,
  onClose,
}: {
  open: boolean;
  candidates: InventoryItem[];
  onPick: (item: InventoryItem) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const found = searchItems(candidates, query);
  return (
    <Sheet open={open} label="消耗品を足す" onClose={onClose}>
      <div className="inventory-sheet">
        <h3>消耗品を足す</h3>
        <input
          type="search"
          className="inventory-search"
          placeholder="名前で探す"
          aria-label="消耗品を名前で探す"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {found.length === 0 && <p className="inventory-empty">足せる備品がありません。</p>}
        <ul className="inv-list">
          {found.map((item) => (
            <li key={item.id} className="inv-unit">
              <span className="inv-unit-main">
                <strong>{item.name}</strong>
              </span>
              <button type="button" className="small secondary" onClick={() => onPick(item)}>
                足す
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
