const DAY_MS = 24 * 60 * 60 * 1000;

/** 日付（YYYY-MM-DD）の通し番号。スワイプで面が入る向きを、大小で決めるのに使う */
export function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

/** 月（YYYY-MM か、年と月）の通し番号 */
export function monthNumber(year: number, month: number): number {
  return year * 12 + (month - 1);
}
