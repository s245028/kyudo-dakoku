import { sectionNumbers, sectionPathLabels, type InventorySnapshot } from '@kyudo/core';
import { useMemo, useState } from 'react';
import { pickerView } from './pickerState.ts';

type Layout = Pick<InventorySnapshot, 'places' | 'shelves' | 'sections'>;

/**
 * 置く場所を丸い札で選ぶ。よく使う場所（suggested）が先に出て、「ほかの場所」で
 * 場所 → 棚 → 番号の順に選べる（棚のない場所は、場所を選ぶだけ）。緑の札は、実際に選んだ物だけ。
 * 決まった場所は、札の下に「置く場所：…」と1行で出す
 */
export function SectionPicker({
  layout,
  value,
  onChange,
  suggested = [],
}: {
  layout: Layout;
  value: string | null;
  /** 決まったら区画の id。場所や棚を押し直して、まだ決まらないときは null */
  onChange: (sectionId: string | null) => void;
  /** 先に出す区画（いまその備品がある場所など） */
  suggested?: readonly string[];
}) {
  const labels = useMemo(() => sectionPathLabels(layout), [layout]);
  const current = layout.sections.find((section) => section.id === value) ?? null;
  const [more, setMore] = useState(suggested.length === 0);
  const [placeId, setPlaceId] = useState(current?.placeId ?? '');
  const [shelfId, setShelfId] = useState(current?.shelfId ?? '');
  const view = pickerView(layout, value, placeId, shelfId);

  if (layout.places.length === 0) {
    return (
      <p className="inventory-empty">置き場所がまだありません。副務に作ってもらってください。</p>
    );
  }
  const choosePlace = (nextPlaceId: string) => {
    setPlaceId(nextPlaceId);
    setShelfId('');
    const next = layout.places.find((entry) => entry.id === nextPlaceId);
    const whole = next?.hasShelves
      ? undefined
      : layout.sections.find((section) => section.placeId === nextPlaceId);
    onChange(whole?.id ?? null);
  };
  const chooseSuggested = (id: string) => {
    const section = layout.sections.find((entry) => entry.id === id);
    setPlaceId(section?.placeId ?? '');
    setShelfId(section?.shelfId ?? '');
    onChange(id);
  };
  return (
    <div className="section-picker">
      <div className="inventory-chips" role="group" aria-label="置く場所">
        {suggested.map((id) => (
          <button
            key={id}
            type="button"
            className={value === id ? 'chip is-picked' : 'chip'}
            onClick={() => chooseSuggested(id)}
          >
            {labels.get(id)}
          </button>
        ))}
        {suggested.length > 0 && (
          <button
            type="button"
            className={more ? 'chip chip-more is-open' : 'chip chip-more'}
            onClick={() => setMore(!more)}
          >
            ほかの場所
          </button>
        )}
      </div>
      {more && (
        <>
          <p className="inventory-label">場所</p>
          <div className="inventory-chips" role="group" aria-label="置き場所">
            {layout.places.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={entry.id === view.place?.id ? 'chip is-picked' : 'chip'}
                onClick={() => choosePlace(entry.id)}
              >
                {entry.name}
                {!entry.hasShelves && <span className="chip-note">棚なし</span>}
              </button>
            ))}
          </div>
          {view.noShelves && (
            <p className="inventory-hint" role="status">
              この場所には棚がまだありません。副務が「備品の管理 ›
              置き場所」で棚を作るか、「棚なし」にしてください。
            </p>
          )}
          {view.showShelves && (
            <>
              <p className="inventory-label">棚</p>
              <div className="inventory-chips" role="group" aria-label="棚">
                {view.shelves.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={entry.id === view.shelf?.id ? 'chip is-picked' : 'chip'}
                    onClick={() => {
                      setShelfId(entry.id);
                      onChange(null);
                    }}
                  >
                    {entry.name}
                  </button>
                ))}
              </div>
            </>
          )}
          {view.showNumbers && view.shelf && (
            <>
              <p className="inventory-label">番号</p>
              <div className="inventory-chips" role="group" aria-label="区画の番号">
                {sectionNumbers(view.shelf.rows, view.shelf.cols).map(({ no }) => {
                  const section = layout.sections.find(
                    (entry) => entry.shelfId === view.shelf?.id && entry.no === no,
                  );
                  return (
                    <button
                      key={no}
                      type="button"
                      className={
                        section && section.id === value ? 'chip chip-no is-picked' : 'chip chip-no'
                      }
                      disabled={!section}
                      onClick={() => section && onChange(section.id)}
                    >
                      {no}番
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
      <p className="picker-current">
        置く場所：<strong>{view.path ?? 'まだ選んでいません'}</strong>
      </p>
    </div>
  );
}
