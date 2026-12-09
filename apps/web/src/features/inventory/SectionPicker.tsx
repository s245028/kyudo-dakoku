import { sectionNumbers, sectionPathLabels, type InventorySnapshot } from '@kyudo/core';
import { useMemo, useState } from 'react';

type Layout = Pick<InventorySnapshot, 'places' | 'shelves' | 'sections'>;

/**
 * 置く場所を丸い札で選ぶ。よく使う場所（suggested）が先に出て、「ほかの場所」で
 * 置き場所 → 棚 → 番号の順に選べる。棚のない場所は、場所を選ぶだけ
 */
export function SectionPicker({
  layout,
  value,
  onChange,
  suggested = [],
}: {
  layout: Layout;
  value: string | null;
  onChange: (sectionId: string) => void;
  /** 先に出す区画（いまその備品がある場所など） */
  suggested?: readonly string[];
}) {
  const labels = useMemo(() => sectionPathLabels(layout), [layout]);
  const current = layout.sections.find((section) => section.id === value) ?? null;
  const [more, setMore] = useState(suggested.length === 0);
  const [placeId, setPlaceId] = useState(current?.placeId ?? layout.places[0]?.id ?? '');
  const [shelfId, setShelfId] = useState(current?.shelfId ?? '');
  const place = layout.places.find((entry) => entry.id === placeId);
  const shelves = layout.shelves.filter((shelf) => shelf.placeId === placeId);
  const shelf = shelves.find((entry) => entry.id === shelfId) ?? shelves[0];

  if (layout.places.length === 0) {
    return (
      <p className="inventory-empty">置き場所がまだありません。副務に作ってもらってください。</p>
    );
  }
  const choose = (nextPlaceId: string) => {
    setPlaceId(nextPlaceId);
    setShelfId('');
    const next = layout.places.find((entry) => entry.id === nextPlaceId);
    if (next && !next.hasShelves) {
      const whole = layout.sections.find((section) => section.placeId === nextPlaceId);
      if (whole) onChange(whole.id);
    }
  };
  return (
    <div className="section-picker">
      <div className="inventory-chips" role="group" aria-label="置く場所">
        {suggested.map((id) => (
          <button
            key={id}
            type="button"
            className={value === id ? 'chip is-picked' : 'chip'}
            onClick={() => onChange(id)}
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
          <div className="inventory-chips" role="group" aria-label="置き場所">
            {layout.places.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={
                  entry.id === placeId && (value === null || current?.placeId === entry.id)
                    ? 'chip is-picked'
                    : 'chip'
                }
                onClick={() => choose(entry.id)}
              >
                {entry.name}
              </button>
            ))}
          </div>
          {place?.hasShelves && shelves.length > 0 && (
            <div className="inventory-chips" role="group" aria-label="棚">
              {shelves.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={entry.id === shelf?.id ? 'chip is-picked' : 'chip'}
                  onClick={() => setShelfId(entry.id)}
                >
                  {entry.name}
                </button>
              ))}
            </div>
          )}
          {place?.hasShelves && shelf && (
            <div className="inventory-chips" role="group" aria-label="区画の番号">
              {sectionNumbers(shelf.rows, shelf.cols).map(({ no }) => {
                const section = layout.sections.find(
                  (entry) => entry.shelfId === shelf.id && entry.no === no,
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
          )}
        </>
      )}
    </div>
  );
}
