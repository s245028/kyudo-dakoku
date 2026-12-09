import {
  LEVEL_LABELS,
  nameCandidates,
  normalizeItemName,
  STOCK_LEVELS,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryTracking,
  type StockLevel,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { NumberInput } from './NumberInput.tsx';
import { UnitNo } from './UnitNo.tsx';
import { itemPlaces } from './inventoryView.ts';

/** 区画に足す1つぶんの入力（SectionEditor が行にする） */
export type AddedEntry = {
  item: InventoryItem | null;
  name: string;
  tracking: InventoryTracking;
  unit: string;
  amount: number;
  level: StockLevel;
};

const QUICK_AMOUNTS = [1, 2, 3, 5, 10] as const;

/** 区画の中で「この区画で見つけた備品を足す」。閉じずに続けて足せる。同じ名前は、ほかの区画の物も候補に出る */
export function SectionAddSheet({
  open,
  snapshot,
  sectionTitle,
  nextNoFor,
  disabled,
  onAdd,
  onClose,
}: {
  open: boolean;
  snapshot: InventorySnapshot;
  sectionTitle: string;
  /** 1点物を足したときの次の番号（この区画の画面でまだ保存していない分も数える） */
  nextNoFor: (itemId: string | null) => number;
  disabled: boolean;
  onAdd: (entry: AddedEntry) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<InventoryItem | null>(null);
  const [tracking, setTracking] = useState<InventoryTracking>('count');
  const [amount, setAmount] = useState(1);
  const [unit, setUnit] = useState('');
  const [level, setLevel] = useState<StockLevel>('ok');
  const typed = name.trim();
  const found = snapshot.items.find(
    (item) => normalizeItemName(item.name) === normalizeItemName(typed),
  );
  const target = picked ?? found ?? null;
  const candidates =
    typed === '' || picked
      ? []
      : nameCandidates(
          typed,
          snapshot.items.map((item) => item.name),
        )
          .map((label) => snapshot.items.find((item) => item.name === label))
          .filter((item): item is InventoryItem => item !== undefined);
  const kind = target?.tracking ?? tracking;
  const first = nextNoFor(target?.id ?? null);

  function submit() {
    if (typed === '' && !target) return;
    onAdd({
      item: target,
      name: target?.name ?? typed,
      tracking: kind,
      unit: target?.unit ?? unit.trim(),
      amount,
      level,
    });
    setName('');
    setPicked(null);
    setAmount(1);
    setUnit('');
    setLevel('ok');
  }

  return (
    <Sheet open={open} label="備品を足す" onClose={onClose}>
      <div className="inventory-sheet">
        <div className="inventory-sheet-head">
          <h3>この区画に備品を足す</h3>
          <span className="inventory-note">{sectionTitle}</span>
        </div>
        <label className="inventory-field">
          名前
          <input
            type="text"
            maxLength={60}
            autoComplete="off"
            value={picked ? picked.name : name}
            onChange={(event) => {
              setPicked(null);
              setName(event.target.value);
            }}
          />
        </label>
        {candidates.length > 0 && (
          <>
            <p className="inventory-label">同じ名前の候補（ほかの区画・棚で足された物）</p>
            <ul className="inventory-candidates" aria-label="同じ名前の候補">
              {candidates.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => setPicked(item)}>
                    {item.name}
                    <span className="inventory-candidate-sub">
                      {TRACKING_LABELS[item.tracking]}
                      {itemPlaces(item, snapshot)[0] ? `・${itemPlaces(item, snapshot)[0]}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {typed !== '' && !target && (
          <>
            <p className="inventory-label">管理のしかた</p>
            <div className="inventory-chips" role="group" aria-label="管理のしかた">
              {(
                [
                  ['single', '1点ずつ（貸せる）'],
                  ['level', '残量で'],
                  ['count', '個数で'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={tracking === value ? 'chip is-picked' : 'chip'}
                  onClick={() => setTracking(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {kind === 'level' ? (
          <div className="level-switch" role="group" aria-label="いまの残量">
            {STOCK_LEVELS.map((value) => (
              <button
                key={value}
                type="button"
                className={
                  level === value ? `level-item is-picked is-level-${value}` : 'level-item'
                }
                onClick={() => setLevel(value)}
              >
                {LEVEL_LABELS[value]}
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="inventory-label">{kind === 'single' ? 'この区画にある数' : '数'}</p>
            <div className="inventory-amount">
              <NumberInput label="足す数" value={amount} min={1} onChange={setAmount} />
              <div className="inventory-chips" role="group" aria-label="よく使う数">
                {QUICK_AMOUNTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={amount === value ? 'chip chip-small is-picked' : 'chip chip-small'}
                    onClick={() => setAmount(value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {kind === 'single' && (
          <p className="inventory-note">
            番号：
            {Array.from({ length: Math.min(amount, 5) }, (_, index) => (
              <UnitNo key={index} no={first + index} />
            ))}
            {amount > 5 ? ' …' : ''} になる
          </p>
        )}
        {kind === 'count' && !target && typed !== '' && (
          <label className="inventory-field">
            単位（例：本・袋。なくてもよい）
            <input
              type="text"
              maxLength={10}
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </label>
        )}
        <button type="button" disabled={disabled || typed === ''} onClick={submit}>
          足して次へ
        </button>
        {(disabled || typed === '') && (
          <p className="inventory-hint">
            {disabled ? '区画の鍵を取っているあいだだけ足せます。' : '名前を入れてください。'}
          </p>
        )}
        <p className="inventory-note">閉じるまで何個でも続けて足せます。</p>
      </div>
    </Sheet>
  );
}
