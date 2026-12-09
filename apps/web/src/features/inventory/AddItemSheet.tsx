import {
  ADD_REASON_LABELS,
  ADD_REASONS,
  circledNumber,
  nameCandidates,
  defaultSectionFor,
  nextUnitNo,
  normalizeItemName,
  sectionPathLabels,
  stocksElsewhere,
  type AddReason,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { ElsewhereConfirm, ZeroPlaceNote } from './Elsewhere.tsx';
import { NumberInput } from './NumberInput.tsx';
import { SectionPicker } from './SectionPicker.tsx';
import { stockSummary } from './inventoryView.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];
type Kind = 'single' | 'level' | 'count';
/** 置く場所の候補として、最初に出す数 */
const SUGGESTED_MAX = 3;

/** 確定のあとに「備品を足す」。同じ名前を選べば、番号や数がつながる。足した人と日時は残る */
export function AddItemSheet({
  open,
  snapshot,
  sending,
  act,
  onClose,
}: {
  open: boolean;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<AddReason>('bought');
  const [existing, setExisting] = useState<InventoryItem | null>(null);
  const [name, setName] = useState('');
  const [tracking, setTracking] = useState<Kind>('count');
  const [amount, setAmount] = useState(1);
  const [unit, setUnit] = useState('');
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const typed = name.trim();
  const candidates =
    existing || typed === ''
      ? []
      : nameCandidates(
          typed,
          snapshot.items.map((item) => item.name),
        )
          .map((label) => snapshot.items.find((item) => item.name === label))
          .filter((item): item is InventoryItem => item !== undefined);
  const exact = snapshot.items.some(
    (item) => normalizeItemName(item.name) === normalizeItemName(typed),
  );
  const kind: Kind = existing?.tracking ?? tracking;
  const nextNo = existing
    ? nextUnitNo(snapshot.units.filter((entry) => entry.itemId === existing.id).map((u) => u.no))
    : 1;
  // 同じ名前の備品がある場所。なければ、いちばんよく使われている場所（2〜3つ）
  const here = existing
    ? snapshot.sections
        .map((section) => section.id)
        .filter((id) =>
          existing.tracking === 'single'
            ? snapshot.units.some((u) => u.itemId === existing.id && u.sectionId === id)
            : snapshot.stocks.some(
                (stock) => stock.itemId === existing.id && stock.sectionId === id,
              ),
        )
    : [];
  const popular = [...snapshot.sections]
    .map((section) => ({
      id: section.id,
      n:
        snapshot.stocks.filter((stock) => stock.sectionId === section.id).length +
        snapshot.units.filter((u) => u.sectionId === section.id && u.status === 'present').length,
    }))
    .filter((entry) => entry.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((entry) => entry.id);
  const suggested = (here.length > 0 ? here : popular).slice(0, SUGGESTED_MAX);
  const labels = sectionPathLabels(snapshot);
  const elsewhere =
    existing !== null &&
    existing.tracking !== 'single' &&
    sectionId !== null &&
    stocksElsewhere(snapshot.stocks, existing.id, sectionId).stocked.length > 0;
  const missing = !sectionId
    ? '置く場所（棚は番号まで）を選んでください。'
    : !existing && typed === ''
      ? '名前を入れてください。'
      : '';

  function submit(others: 'keep' | 'clear' = 'keep') {
    if (!sectionId) return;
    const entry =
      kind === 'count' ? { qty: amount } : kind === 'single' ? { count: amount } : { level: 'ok' };
    void act(
      'inventory-add-item',
      {
        sectionId,
        reason,
        others,
        entry: {
          itemId: existing?.id ?? null,
          name: existing?.name ?? typed,
          tracking: kind,
          unit: existing?.unit ?? unit,
          ...entry,
        },
      },
      () => {
        setExisting(null);
        setName('');
        setAmount(1);
        setAsking(false);
        onClose();
      },
    );
  }

  return (
    <Sheet open={open} label="備品を足す" onClose={onClose}>
      <div className="inventory-sheet" key={String(open)}>
        <h3>備品を足す</h3>
        <p className="inventory-hint">棚卸のあとに買った物・見つかった物・もらった物</p>
        <label className="inventory-field">
          名前
          <input
            type="text"
            maxLength={60}
            value={existing ? existing.name : name}
            onChange={(event) => {
              setExisting(null);
              setName(event.target.value);
            }}
          />
        </label>
        {(candidates.length > 0 || (typed !== '' && !exact && !existing)) && (
          <ul className="inventory-candidates" aria-label="同じ名前の候補">
            {candidates.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    setExisting(item);
                    setSectionId(defaultSectionFor(snapshot.stocks, item.id));
                    setAsking(false);
                  }}
                >
                  {item.name}（今 {stockSummary(item, snapshot)}）
                </button>
              </li>
            ))}
            {typed !== '' && !exact && (
              <li>
                <span className="inventory-candidate-new">新しい名前として足す</span>
              </li>
            )}
          </ul>
        )}
        {!existing && typed !== '' && (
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
        {kind !== 'level' && (
          <div className="inventory-amount-row">
            <div>
              <p className="inventory-label">{kind === 'single' ? 'いくつ' : '数'}</p>
              <NumberInput label="足す数" value={amount} min={1} onChange={setAmount} />
            </div>
            {kind === 'single' && (
              <p className="inventory-note">番号 {circledNumber(nextNo)} から続けて振ります</p>
            )}
          </div>
        )}
        {!existing && kind === 'count' && typed !== '' && (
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
        <p className="inventory-label">置く場所</p>
        {kind === 'level' && (
          <p className="inventory-note">残量の物は、選んだ場所が「ある」になります。</p>
        )}
        <SectionPicker
          key={existing?.id ?? 'new'}
          layout={snapshot}
          value={sectionId}
          onChange={(id) => {
            setSectionId(id);
            setAsking(false);
          }}
          suggested={suggested}
        />
        {existing && (
          <ZeroPlaceNote
            item={existing}
            stocks={snapshot.stocks}
            sectionId={sectionId}
            labels={labels}
          />
        )}
        <p className="inventory-label">どうして</p>
        <div className="inventory-chips" role="group" aria-label="足す理由">
          {ADD_REASONS.map((value) => (
            <button
              key={value}
              type="button"
              className={reason === value ? 'chip chip-small is-picked' : 'chip chip-small'}
              onClick={() => setReason(value)}
            >
              {ADD_REASON_LABELS[value]}
            </button>
          ))}
        </div>
        <p className="inventory-hint">
          足した人と日時は記録に残り、副務の画面に「新しく足された物」として出る。
        </p>
        {asking && existing && sectionId ? (
          <ElsewhereConfirm
            item={existing}
            stocks={snapshot.stocks}
            sectionId={sectionId}
            labels={labels}
            disabled={sending}
            onChoose={submit}
            onBack={() => setAsking(false)}
          />
        ) : (
          <button
            type="button"
            disabled={sending || !sectionId || (!existing && typed === '')}
            onClick={() => (elsewhere ? setAsking(true) : submit())}
          >
            足す
          </button>
        )}
        {missing !== '' && <p className="inventory-hint">{missing}</p>}
      </div>
    </Sheet>
  );
}
