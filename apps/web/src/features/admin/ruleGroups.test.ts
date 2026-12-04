import { describe, expect, it } from 'vitest';
import { groupRulesByWeekday } from './ruleGroups.ts';
import type { StoredRule } from '../../lib/queries.ts';

const rule = (
  id: string,
  weekday: number,
  condition: StoredRule['condition'],
  endTime: string | null = null,
) =>
  ({
    id,
    weekday,
    condition,
    part: 'first',
    deadline: '17:00',
    startTime: '17:30',
    endTime,
  }) as StoredRule;

describe('groupRulesByWeekday', () => {
  it('月→日の順に並べ、日曜は最後に回す。ルールのない曜日は出さない', () => {
    const days = groupRulesByWeekday([
      rule('a', 0, 'all'),
      rule('b', 6, 'all'),
      rule('c', 1, 'all'),
    ]);
    expect(days.map((day) => day.weekday)).toEqual([1, 6, 0]);
  });

  it('1日の中は、条件の順に並べる', () => {
    const [day] = groupRulesByWeekday([
      rule('k5', 1, 'koma5'),
      rule('all', 1, 'all'),
      rule('k4', 1, 'koma4'),
      rule('no', 1, 'no_koma'),
    ]);
    expect(day?.rules.map((entry) => entry.condition)).toEqual([
      'all',
      'no_koma',
      'koma4',
      'koma5',
    ]);
  });

  it('終了時刻：全部未設定なら未設定、全部同じならその時刻、ばらばらなら出さない', () => {
    const days = groupRulesByWeekday([
      rule('a', 1, 'all'),
      rule('b', 1, 'koma4'),
      rule('c', 2, 'all', '21:00'),
      rule('d', 2, 'koma4', '21:00'),
      rule('e', 3, 'all', '21:00'),
      rule('f', 3, 'koma4'),
    ]);
    expect(days.map((day) => day.end)).toEqual([
      { kind: 'unset' },
      { kind: 'same', time: '21:00' },
      { kind: 'mixed' },
    ]);
  });

  it('ルールがなければ空', () => {
    expect(groupRulesByWeekday([])).toEqual([]);
  });
});
