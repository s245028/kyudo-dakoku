import type { PersonStats } from '@kyudo/core';
import { rateOf } from '@kyudo/core';

const WIDTH = 120;
const HEIGHT = 28;

/** 日ごとの的中率の線。2日以上あるときだけ出す */
export function PersonLine({ person }: { person: PersonStats }) {
  const points = person.byDate.map((entry) => rateOf(entry.tally));
  if (points.length < 2) return <span className="person-line-none">—</span>;
  const step = WIDTH / (points.length - 1);
  const path = points
    .map(
      (rate, index) =>
        `${index === 0 ? 'M' : 'L'}${(index * step).toFixed(1)},${(
          HEIGHT -
          (rate ?? 0) * HEIGHT
        ).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg
      className="person-line"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`${person.name}の日ごとの的中率`}
    >
      <path d={path} />
    </svg>
  );
}
