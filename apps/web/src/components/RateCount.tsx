import { formatHitRate, hitRate, type HitTally } from '@kyudo/core';
import { CountUp } from './CountUp.tsx';

/** 的中率（`57.1%`）。最初に表示したときだけ、0 から数えて増える。引いていなければ `―` */
export function RateCount({ tally }: { tally: HitTally }) {
  const rate = hitRate(tally);
  if (rate === null) return <>{formatHitRate(tally)}</>;
  return <CountUp value={rate * 100} format={(value) => `${value.toFixed(1)}%`} />;
}
