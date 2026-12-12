import {
  BOX_KIND_LABELS,
  BOX_KINDS,
  BOX_NAME_MAX,
  LEVEL_LABELS,
  sectionPathLabels,
  visibleStocks,
  type BoxKind,
  type InventoryBox,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { AddressLabel } from './LocationCard.tsx';
import { PageHead } from './PageHead.tsx';
import { UnitNo } from './UnitNo.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 区画の中の1つの物（1点物は1つずつ、消耗品は備品1つ）。箱の中身・入れる物の一覧に使う */
type Entry = {
  key: string;
  itemId: string;
  name: string;
  boxId: string | null;
  unitId: string | null;
  text: string;
  loanedBy: string | null;
  no: number | null;
};

function entriesIn(snapshot: InventorySnapshot, sectionId: string): Entry[] {
  const items = new Map(snapshot.items.map((item) => [item.id, item]));
  const units = snapshot.units
    .filter((unit) => unit.sectionId === sectionId && unit.status === 'present')
    .flatMap((unit): Entry[] => {
      const item = items.get(unit.itemId);
      return item
        ? [
            {
              key: `u:${unit.id}`,
              itemId: item.id,
              name: item.name,
              boxId: unit.boxId ?? null,
              unitId: unit.id,
              text: unit.loan ? `貸出中（${unit.loan.memberName}）` : '空き',
              loanedBy: unit.loan?.memberName ?? null,
              no: unit.no,
            },
          ]
        : [];
    });
  const stocks = visibleStocks(snapshot.stocks)
    .filter((stock) => stock.sectionId === sectionId)
    .flatMap((stock): Entry[] => {
      const item = items.get(stock.itemId);
      if (!item || item.tracking === 'single') return [];
      const text =
        stock.qty !== null
          ? `${stock.qty}${item.unit === '' ? '個' : item.unit}`
          : stock.level
            ? LEVEL_LABELS[stock.level]
            : '';
      return [
        {
          key: `s:${item.id}`,
          itemId: item.id,
          name: item.name,
          boxId: stock.boxId ?? null,
          unitId: null,
          text,
          loanedBy: null,
          no: null,
        },
      ];
    });
  return [...units, ...stocks].sort(
    (a, b) => a.name.localeCompare(b.name, 'ja') || (a.no ?? 0) - (b.no ?? 0),
  );
}

const idsOf = (entries: readonly Entry[]) => ({
  unitIds: entries.flatMap((entry) => (entry.unitId ? [entry.unitId] : [])),
  stockItemIds: entries.flatMap((entry) => (entry.unitId ? [] : [entry.itemId])),
});

/**
 * カゴ・箱の中身。番地ラベルの横に箱の名前、その下に場所。
 * 操作できる人（canOperate）だけ、入れる・出す・名前を変える・消すを出す。ほかは一覧だけ
 */
export function BoxView({
  snapshot,
  box,
  canOperate,
  sending,
  problem,
  act,
  backLabel,
  onBack,
  onOpenItem,
}: {
  snapshot: InventorySnapshot;
  box: InventoryBox;
  canOperate: boolean;
  sending: boolean;
  problem: string;
  act: Act;
  backLabel: string;
  onBack: () => void;
  onOpenItem?: ((itemId: string) => void) | undefined;
}) {
  const [mode, setMode] = useState<'idle' | 'rename' | 'remove'>('idle');
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState(box.name);
  const [kind, setKind] = useState<BoxKind>(box.kind);
  const section = snapshot.sections.find((entry) => entry.id === box.sectionId);
  const place = snapshot.places.find((entry) => entry.id === section?.placeId);
  const shelf = snapshot.shelves.find((entry) => entry.id === section?.shelfId) ?? null;
  const all = entriesIn(snapshot, box.sectionId);
  const inside = all.filter((entry) => entry.boxId === box.id);
  const sectionLabel = sectionPathLabels(snapshot).get(box.sectionId) ?? '';
  const where = sectionLabel.replaceAll(' > ', ' ＞ ');

  return (
    <div className="inventory-view box-view">
      <PageHead back={backLabel} onBack={onBack} title="カゴ・箱" />
      {place && section && (
        <AddressLabel place={place} shelf={shelf} no={shelf ? section.no : 0} boxName={box.name} />
      )}
      <p className="box-where">
        {where} ・ {BOX_KIND_LABELS[box.kind]}
      </p>
      <p className="form-error" role="alert">
        {problem}
      </p>
      <section className="inventory-block">
        <div className="inventory-block-head">
          <h3>中身</h3>
          <span className="inventory-total">{inside.length}品</span>
        </div>
        <ul className="inv-list">
          {inside.length === 0 && <li className="inventory-empty">この箱は空です。</li>}
          {inside.map((entry) => (
            <li key={entry.key} className="inv-unit">
              <span className="inv-unit-main">
                {onOpenItem ? (
                  <button
                    type="button"
                    className="inventory-link box-item"
                    onClick={() => onOpenItem(entry.itemId)}
                  >
                    {entry.name}
                    {entry.no !== null && (
                      <>
                        {' '}
                        <UnitNo no={entry.no} />
                      </>
                    )}
                  </button>
                ) : (
                  <strong>
                    {entry.name}
                    {entry.no !== null && (
                      <>
                        {' '}
                        <UnitNo no={entry.no} />
                      </>
                    )}
                  </strong>
                )}
                <span className="inv-sub">
                  {entry.loanedBy ? <span className="inventory-badge">貸出中</span> : entry.text}
                </span>
              </span>
              {canOperate && (
                <button
                  type="button"
                  className="inventory-link"
                  disabled={sending}
                  onClick={() =>
                    void act('inventory-box-take', { boxId: box.id, ...idsOf([entry]) })
                  }
                >
                  出す
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {canOperate && (
        <>
          <button type="button" className="add-button" onClick={() => setPicking(true)}>
            この箱に入れる物を選ぶ
          </button>
          {mode === 'rename' ? (
            <form
              className="layout-edit box-rename"
              onSubmit={(event) => {
                event.preventDefault();
                void act('inventory-box-rename', { boxId: box.id, name: draft, kind }, () =>
                  setMode('idle'),
                );
              }}
            >
              <input
                type="text"
                maxLength={BOX_NAME_MAX}
                aria-label="箱の新しい名前"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="inventory-chips" role="group" aria-label="種類">
                {BOX_KINDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={kind === value ? 'chip chip-small is-picked' : 'chip chip-small'}
                    aria-pressed={kind === value}
                    onClick={() => setKind(value)}
                  >
                    {BOX_KIND_LABELS[value]}
                  </button>
                ))}
              </div>
              <button type="submit" className="small" disabled={sending || draft.trim() === ''}>
                保存
              </button>
              <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
                やめる
              </button>
            </form>
          ) : mode === 'remove' ? (
            <p className="section-tools box-remove">
              <span className="inv-sub">
                「{box.name}」を消しますか？ 中身{inside.length}品は{where}
                に戻ります。備品は消えません。
              </span>
              <button
                type="button"
                className="inventory-link is-danger"
                disabled={sending}
                onClick={() => void act('inventory-box-remove', { boxId: box.id }, onBack)}
              >
                消す
              </button>
              <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
                やめる
              </button>
            </p>
          ) : (
            <p className="section-tools box-tools">
              <button
                type="button"
                className="inventory-link"
                onClick={() => {
                  setDraft(box.name);
                  setKind(box.kind);
                  setMode('rename');
                }}
              >
                名前を変える
              </button>
              <button
                type="button"
                className="inventory-link is-danger"
                onClick={() => setMode('remove')}
              >
                箱を消す（中身{inside.length}品は{where}に戻る・備品は消えない）
              </button>
            </p>
          )}
          <PickSheet
            open={picking}
            box={box}
            candidates={all.filter((entry) => entry.boxId !== box.id)}
            sending={sending}
            act={act}
            onClose={() => setPicking(false)}
          />
        </>
      )}
    </div>
  );
}

/** 同じ区画の、この箱に入っていない物から選んで、この箱に入れる */
function PickSheet({
  open,
  box,
  candidates,
  sending,
  act,
  onClose,
}: {
  open: boolean;
  box: InventoryBox;
  candidates: readonly Entry[];
  sending: boolean;
  act: Act;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = candidates.filter((entry) => picked.has(entry.key));
  const toggle = (key: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <Sheet open={open} label="この箱に入れる物を選ぶ" onClose={onClose}>
      <div className="inventory-sheet">
        <div className="inventory-sheet-head">
          <h3>この箱に入れる物を選ぶ</h3>
          <span className="inventory-note">▤ {box.name}</span>
        </div>
        <ul className="inv-list box-pick-list">
          {candidates.length === 0 && (
            <li className="inventory-empty">入れられる物がありません。</li>
          )}
          {candidates.map((entry) => (
            <li key={entry.key} className="inv-unit">
              <label className="inventory-check">
                <input
                  type="checkbox"
                  checked={picked.has(entry.key)}
                  onChange={() => toggle(entry.key)}
                />
                <span>
                  {entry.name}
                  {entry.no !== null && (
                    <>
                      {' '}
                      <UnitNo no={entry.no} />
                    </>
                  )}
                  <span className="inv-sub"> {entry.text}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={sending || chosen.length === 0}
          onClick={() =>
            void act('inventory-box-put', { boxId: box.id, ...idsOf(chosen) }, () => {
              setPicked(new Set());
              onClose();
            })
          }
        >
          {chosen.length}品を入れる
        </button>
      </div>
    </Sheet>
  );
}
