import { addDays, type PracticeDate } from './date.ts';
import { summarizePenalty, type OpenPenalty } from './penalty.ts';

/** 夜の処理で記録した、その日の終わりに部全体で罰が残っていなかったか */
export type PenaltyFreeDay = { date: PracticeDate; free: boolean };

/** 残りのある罰がひとつもないか */
export function isPenaltyFree(
  penalties: readonly OpenPenalty[],
  today: PracticeDate,
  doublingDays: number,
): boolean {
  return penalties.every(
    (penalty) => summarizePenalty({ ...penalty, today, doublingDays }).remaining === 0,
  );
}

export type PenaltyFreeStreak = {
  /** 今日を含めて何日目か。いま罰が残っていれば 0 */
  current: number;
  /** これまでの最長（今の連続も含む） */
  best: number;
};

/**
 * 部全体で罰ゼロが続いている日数。練習日に限らず毎日数える。
 * 罰が残った日があれば 0 に戻る。夜の処理の記録がない日も、続いていないものとして扱う。
 * 今日の分は、まだ記録がなければ今の状態（`freeNow`）で数える。
 */
export function penaltyFreeStreak(input: {
  days: readonly PenaltyFreeDay[];
  today: PracticeDate;
  freeNow: boolean;
}): PenaltyFreeStreak {
  const freeOn = new Map(input.days.map((day) => [day.date, day.free]));
  if (!freeOn.has(input.today)) freeOn.set(input.today, input.freeNow);

  let current = 0;
  if (input.freeNow) {
    for (let date = input.today; freeOn.get(date) === true; date = addDays(date, -1)) current += 1;
  }

  let best = current;
  let run = 0;
  let previous: PracticeDate | null = null;
  const dates = [...freeOn.keys()].filter((date) => date <= input.today).sort();
  for (const date of dates) {
    const continues = previous !== null && addDays(previous, 1) === date;
    run = freeOn.get(date) ? (continues ? run + 1 : 1) : 0;
    best = Math.max(best, run);
    previous = date;
  }
  return { current, best };
}
