import { LEVEL_LABELS } from '@kyudo/core';
import { gridCells, type ItemLocation } from './locate.ts';

/**
 * 棚を正面から見た、小さな表。上が上段、左が1列目。番号は実物の番号札と同じ。
 * ある区画だけ緑、全部ゼロの物の区画は灰色。区画のない欠番のマスは線だけ
 */
export function ShelfMiniGrid({ location }: { location: ItemLocation }) {
  const { shelf } = location;
  if (!shelf) return null;
  return (
    <div className="shelf-mini-wrap">
      <div
        className={`shelf-mini shelf-mini-cols-${shelf.cols}`}
        role="img"
        aria-label={`${shelf.rows}段×${shelf.cols}列の棚。${location.no}番に${
          location.contents.kind === 'level' ? LEVEL_LABELS[location.contents.level] : 'あります'
        }`}
      >
        {gridCells(shelf).map((cell) => {
          const here = cell.no === location.no;
          const exists = location.existing.has(cell.no);
          const zero = here && 'zero' in location.contents && location.contents.zero;
          return (
            <span
              key={cell.no}
              className={[
                'shelf-mini-cell',
                !exists && 'is-missing',
                here && (zero ? 'is-zero' : 'is-here'),
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {exists && <small>{cell.no}</small>}
            </span>
          );
        })}
      </div>
      <span className="shelf-mini-note">正面から見た並び</span>
    </div>
  );
}
