import { describe, expect, it } from 'vitest';
import { addDays } from './date.ts';
import { isPenaltyFree, penaltyFreeStreak, type PenaltyFreeDay } from './penalty-streak.ts';
import { MONDAY, WEDNESDAY } from './testing.ts';

const TODAY = WEDNESDAY;

/** 今日の何日前から何日前までを、free で埋める */
const days = (from: number, to: number, free: boolean): PenaltyFreeDay[] =>
  Array.from({ length: from - to + 1 }, (_, index) => ({
    date: addDays(TODAY, -(from - index)),
    free,
  }));

describe('isPenaltyFree', () => {
  it('終わっていない罰がなければ罰ゼロ', () => {
    expect(isPenaltyFree([], TODAY, 7)).toBe(true);
  });

  it('残りのある罰があれば罰ゼロではない', () => {
    const penalty = { date: MONDAY, baseCount: 1, tasks: [] };
    expect(isPenaltyFree([penalty], TODAY, 7)).toBe(false);
  });

  it('やることを全部消化した罰は数えない', () => {
    const penalty = {
      date: MONDAY,
      baseCount: 1,
      tasks: [{ id: 't1', content: '的貼り', completedOn: TODAY }],
    };
    expect(isPenaltyFree([penalty], TODAY, 7)).toBe(true);
  });
});

describe('penaltyFreeStreak', () => {
  it('記録がなく、いま罰がなければ1日目', () => {
    expect(penaltyFreeStreak({ days: [], today: TODAY, freeNow: true })).toEqual({
      current: 1,
      best: 1,
    });
  });

  it('昨日まで罰ゼロが続いていれば、今日を足して数える', () => {
    const history = [...days(5, 5, false), ...days(4, 1, true)];
    expect(penaltyFreeStreak({ days: history, today: TODAY, freeNow: true })).toEqual({
      current: 5,
      best: 5,
    });
  });

  it('いま罰が残っていれば 0 に戻り、最長は残る', () => {
    const history = [...days(10, 3, true), ...days(2, 1, false)];
    expect(penaltyFreeStreak({ days: history, today: TODAY, freeNow: false })).toEqual({
      current: 0,
      best: 8,
    });
  });

  it('罰が残った日のあとは、また1日目から', () => {
    const history = [...days(10, 3, true), ...days(2, 2, false), ...days(1, 1, true)];
    expect(penaltyFreeStreak({ days: history, today: TODAY, freeNow: true })).toEqual({
      current: 2,
      best: 8,
    });
  });

  it('今日の夜の処理が済んでいれば、その記録を使う', () => {
    const history = [...days(1, 0, true)];
    expect(penaltyFreeStreak({ days: history, today: TODAY, freeNow: true }).current).toBe(2);
  });

  it('夜の処理の記録がない日は、続いていないものとして扱う', () => {
    const history = [...days(5, 3, true), ...days(1, 1, true)];
    expect(penaltyFreeStreak({ days: history, today: TODAY, freeNow: true })).toEqual({
      current: 2,
      best: 3,
    });
  });
});
