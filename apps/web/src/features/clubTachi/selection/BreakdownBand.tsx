import { type SelectionResult } from '@kyudo/core';

/** 0中〜4中の回数を、左から順に1本の帯にする */
export function BreakdownBand({ breakdown }: { breakdown: SelectionResult['breakdown'] }) {
  const total = breakdown.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const starts = breakdown.map((_, index) =>
    breakdown.slice(0, index).reduce((sum, count) => sum + count, 0),
  );
  return (
    <svg
      className="club-breakdown-band grow-right"
      viewBox={`0 0 ${total} 1`}
      preserveAspectRatio="none"
      role="img"
      aria-label={breakdown.map((count, index) => `${index}中 ${count}回`).join('、')}
    >
      {breakdown.map((count, index) =>
        count ? (
          <rect
            key={index}
            className={`club-band-${index}`}
            x={starts[index]}
            width={count}
            height="1"
          />
        ) : null,
      )}
    </svg>
  );
}
