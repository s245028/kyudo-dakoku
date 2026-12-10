import {
  formatHitRate,
  HIT_CATEGORY_LABELS,
  sumTallies,
  type HitCategory,
  type HitTally,
} from '@kyudo/core';
import { CARD_ORDER } from './hitOrder.ts';

function Figures({ tally }: { tally: HitTally }) {
  return (
    <>
      <b>
        {tally.shots ? (
          <>
            {tally.hits}
            <span className="hit-card-of">/{tally.shots}</span>
          </>
        ) : (
          '―'
        )}
      </b>
      <small>{tally.shots ? formatHitRate(tally) : ' '}</small>
    </>
  );
}

/** その日の合計と、区分ごとの数（的中／射数）。合計を押すとまとめ、区分を押すとその区分 */
export function CategoryCards({
  tallies,
  selected,
  summary,
  onSelect,
  onSummary,
}: {
  tallies: Record<HitCategory, HitTally>;
  selected: HitCategory;
  summary: boolean;
  onSelect: (category: HitCategory) => void;
  onSummary: () => void;
}) {
  return (
    <div className="hit-cards">
      <button
        type="button"
        className="hit-card hit-card-total"
        aria-pressed={summary}
        onClick={onSummary}
      >
        合計
        <Figures tally={sumTallies(Object.values(tallies))} />
        <span className="summary-tag">{summary ? '表示中' : 'まとめ ›'}</span>
      </button>
      {CARD_ORDER.map((category) => (
        <button
          key={category}
          type="button"
          className="hit-card"
          aria-pressed={!summary && category === selected}
          onClick={() => onSelect(category)}
        >
          {HIT_CATEGORY_LABELS[category]}
          <Figures tally={tallies[category]} />
        </button>
      ))}
    </div>
  );
}
