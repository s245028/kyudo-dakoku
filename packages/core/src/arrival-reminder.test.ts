import { describe, expect, it } from 'vitest';
import { membersToRemind } from './arrival-reminder.ts';
import { toInstant } from './date.ts';
import { DEFAULT_SETTINGS } from './settings.ts';
import { aMember, anException, aPunch, MONDAY, NO_KOMA, RULES } from './testing.ts';
import type { PracticeException } from './practice.ts';
import type { Punch } from './punch.ts';

/** 月曜・コマなしの集合時刻は17:00（前半） */
function remind(
  time: string,
  options: { exceptions?: PracticeException[]; punches?: Punch[] } = {},
) {
  return membersToRemind({
    date: MONDAY,
    now: toInstant(MONDAY, time),
    members: [aMember({ id: 'm1' }), aMember({ id: 'm2' })],
    komaOf: () => NO_KOMA,
    rules: RULES,
    exceptions: options.exceptions ?? [],
    punches: options.punches ?? [],
    settings: DEFAULT_SETTINGS,
  });
}

describe('集合時刻を過ぎても来ていない人', () => {
  it('集合時刻を過ぎて入室していない人を選ぶ', () => {
    expect(remind('17:10')).toEqual([
      { memberId: 'm1', part: 'first' },
      { memberId: 'm2', part: 'first' },
    ]);
  });

  it('集合時刻の前と、ちょうどの時刻では選ばない', () => {
    expect(remind('16:50')).toEqual([]);
    expect(remind('17:00')).toEqual([]);
  });

  it('入室した人は選ばない', () => {
    expect(remind('17:10', { punches: [aPunch(MONDAY, '16:55:00')] })).toEqual([
      { memberId: 'm2', part: 'first' },
    ]);
  });

  it('遅刻・欠席の連絡がある人と、休みの日は選ばない', () => {
    expect(
      remind('17:10', {
        exceptions: [
          anException(MONDAY, 'late_notice'),
          anException(MONDAY, 'absent_notice', { memberId: 'm2' }),
        ],
      }),
    ).toEqual([]);
    expect(
      remind('17:10', { exceptions: [anException(MONDAY, 'day_off', { memberId: null })] }),
    ).toEqual([]);
  });

  it('集合時刻から長く過ぎたあとは知らせない', () => {
    expect(remind('18:10')).toEqual([]);
  });

  it('参加の対象でない部員は選ばない', () => {
    const result = membersToRemind({
      date: MONDAY,
      now: toInstant(MONDAY, '17:10'),
      members: [aMember({ id: 'm1', status: 'suspended' }), aMember({ id: 'm2', approved: false })],
      komaOf: () => NO_KOMA,
      rules: RULES,
      exceptions: [],
      punches: [],
      settings: DEFAULT_SETTINGS,
    });
    expect(result).toEqual([]);
  });
});
