// 立ち順を的中率の順に並べるための、部員ごとの的中率を読む
import { addDays, lastRoundRates, recentPracticeRates } from '@kyudo/core';
import { loadClubRounds } from './clubTachiQueries.ts';
import { loadHitDays } from './hitQueries.ts';

/** 的中率を探す、さかのぼる日数。練習の間があいても、直近の記録に届くようにする */
const LOOKBACK_DAYS = 60;

export type RateOrder = 'recent3' | 'last';

/** 部員の id → 的中率（0〜1）。記録のない人は載らないか null */
export async function loadRates(
  order: RateOrder,
  today: string,
): Promise<Map<string, number | null>> {
  const from = addDays(today, -LOOKBACK_DAYS);
  if (order === 'recent3') return recentPracticeRates(await loadHitDays(from, today), today);
  return lastRoundRates(await loadClubRounds(from, today), today);
}
