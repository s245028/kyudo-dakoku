import {
  circledNumber,
  defaultSectionFor,
  nextUnitNo,
  sectionPathLabels,
  stocksElsewhere,
  type InventoryItem,
  type InventoryShopping,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { ElsewhereConfirm, ZeroPlaceNote } from './Elsewhere.tsx';
import { NumberInput } from './NumberInput.tsx';
import { SectionPicker } from './SectionPicker.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];
const PURCHASE_UNITS = ['袋', '大袋', '個', '本', '巻'] as const;

/**
 * 「買った」のシート（副務と管理者）。記録（どれくらい・置いた場所・メモ）を残して、登録している備品は在庫にも足す。
 * 個数の物は選んだ区画の数に足し、残量の物は選んだ区画を「ある」に戻し（数は聞かない）、1点物は番号を続けて振る
 */
export function BuySheet({
  entryId,
  snapshot,
  sending,
  act,
  onClose,
}: {
  entryId: string | null;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const entry = snapshot.shopping.find((row) => row.id === entryId);
  return (
    <Sheet open={entryId !== null} label="買った記録" onClose={onClose}>
      {entry && (
        <BuyForm
          key={entry.id}
          entry={entry}
          snapshot={snapshot}
          sending={sending}
          act={act}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function BuyForm({
  entry,
  snapshot,
  sending,
  act,
  onClose,
}: {
  entry: InventoryShopping;
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const item: InventoryItem | undefined = entry.itemId
    ? snapshot.items.find((row) => row.id === entry.itemId)
    : undefined;
  const labels = sectionPathLabels(snapshot);
  // 置き場所の初期値は、その備品がいまある区画（いくつもあるなら、ゼロの区画を先に）
  const here = item
    ? [
        ...new Set([
          ...snapshot.stocks.filter((s) => s.itemId === item.id).map((s) => s.sectionId),
          ...snapshot.units
            .filter((u) => u.itemId === item.id && u.status === 'present' && u.sectionId)
            .map((u) => u.sectionId as string),
        ]),
      ]
    : [];
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState('');
  const [sectionId, setSectionId] = useState<string | null>(
    item ? defaultSectionFor(snapshot.stocks, item.id) : null,
  );
  const [memo, setMemo] = useState('');
  const [asking, setAsking] = useState(false);
  const unitName = unit || item?.unit || '';
  const tracking = item?.tracking ?? null;
  const needsPlace = item !== undefined;
  const nextNo =
    item?.tracking === 'single'
      ? nextUnitNo(snapshot.units.filter((u) => u.itemId === item.id).map((u) => u.no))
      : 1;

  function submit(others: 'keep' | 'clear') {
    const amount =
      tracking === 'level' ? '' : tracking === 'single' ? `${qty}点` : `${qty}${unitName}`;
    void act(
      'inventory-bought',
      {
        id: entry.id,
        amount,
        sectionId,
        memo,
        others,
        ...(tracking === 'level' ? {} : { qty }),
      },
      onClose,
    );
  }
  const elsewhere =
    item && sectionId && item.tracking !== 'single'
      ? stocksElsewhere(snapshot.stocks, item.id, sectionId).stocked.length > 0
      : false;

  return (
    <div className="inventory-sheet">
      <h3>{entry.name}を買った</h3>
      {tracking === 'level' ? (
        <p className="inventory-note">
          残量を「ある」に戻します。どれくらい買ったかは、メモに書きます。
        </p>
      ) : (
        <>
          <p className="inventory-label">
            {tracking === 'single' ? 'いくつ買った' : 'どれくらい買った'}
          </p>
          <div className="inventory-amount">
            <NumberInput label="買った数" value={qty} min={1} onChange={setQty} />
            {tracking !== 'single' && (
              <div className="inventory-chips" role="group" aria-label="単位">
                {PURCHASE_UNITS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={unitName === value ? 'chip chip-small is-picked' : 'chip chip-small'}
                    onClick={() => setUnit(value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
            )}
          </div>
          {tracking === 'single' && (
            <p className="inventory-note">番号 {circledNumber(nextNo)} から続けて振ります</p>
          )}
        </>
      )}
      <p className="inventory-label">{needsPlace ? '置いた場所' : '置いた場所（なくてよい）'}</p>
      <SectionPicker
        layout={snapshot}
        value={sectionId}
        onChange={(id) => {
          setSectionId(id);
          setAsking(false);
        }}
        suggested={here}
      />
      {item && (
        <ZeroPlaceNote item={item} stocks={snapshot.stocks} sectionId={sectionId} labels={labels} />
      )}
      {!item && (
        <p className="inventory-hint">
          登録していない物は在庫には入りません。在庫に入れるなら「＋ 備品を足す」から。
        </p>
      )}
      <label className="inventory-field">
        メモ（なくてよい）
        <input
          type="text"
          maxLength={200}
          value={memo}
          placeholder={
            tracking === 'level'
              ? '例：大袋1つ・ホームセンター・1,580円'
              : '例：ホームセンター・1,580円'
          }
          onChange={(event) => setMemo(event.target.value)}
        />
      </label>
      {asking && item && sectionId ? (
        <ElsewhereConfirm
          item={item}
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
          disabled={sending || (needsPlace && !sectionId)}
          onClick={() => (elsewhere ? setAsking(true) : submit('keep'))}
        >
          {item ? '買った（在庫に足す）' : '記録してリストから消す'}
        </button>
      )}
      {needsPlace && !sectionId && (
        <p className="inventory-hint">置いた場所（棚は番号まで）を選んでください。</p>
      )}
    </div>
  );
}
