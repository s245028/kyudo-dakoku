import { MIN_SHOTS_FOR_INSIGHT, rateOf, type Tally } from '@kyudo/core';

export const percentText = (rate: number | null) =>
  rate === null ? '—' : `${(rate * 100).toFixed(1)}%`;
export const tallyText = (tally: Tally) =>
  tally.shots === 0 ? '—' : `${percentText(rateOf(tally))}（${tally.hits}/${tally.shots}）`;
export const isThin = (tally: Tally) => tally.shots < MIN_SHOTS_FOR_INSIGHT;
