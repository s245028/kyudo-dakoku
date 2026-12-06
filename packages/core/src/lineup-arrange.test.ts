import { describe, expect, it } from 'vitest';
import { toInstant } from './date.ts';
import {
  arrangeLineupWith,
  groupGenderLabels,
  groupRateRange,
  lastRoundRates,
  moveGroup,
  recentPracticeRates,
  shuffleAcrossGroups,
  shuffleWithinGroups,
  type ShuffleInfo,
} from './lineup-arrange.ts';
import { SEPARATION_RULES } from './lineup.ts';
import type { Gender, Grade, Role } from './member.ts';
import type { Participant } from './participants.ts';
import type { ClubRound } from './selection.ts';
import { aMember, MONDAY } from './testing.ts';

const entry = (
  id: string,
  extra: Partial<{ role: Role; gender: Gender; status: Participant['status']; grade: Grade }> = {},
): Participant => ({
  person: {
    ...aMember({ id }),
    studentNo: id,
    name: id,
    grade: extra.grade ?? 'B2',
    gender: extra.gender ?? 'male',
    role: extra.role ?? 'member',
  },
  part: 'first',
  status: extra.status ?? 'expected',
  pending: false,
  inRoom: false,
  startsAt: toInstant(MONDAY, '17:30'),
  gatherAt: toInstant(MONDAY, '17:00'),
});

const many = (count: number, gender: Gender = 'male') =>
  Array.from({ length: count }, (_, index) =>
    entry(`${gender[0]}${String(index).padStart(2, '0')}`, { gender }),
  );

/** 決まった順に値を返す乱数 */
const seeded = (seed: number) => () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};

describe('的中率の順に並べる', () => {
  it('1立ち目＝上位の人たち、2立ち目＝次の人たち', () => {
    const people = many(16);
    const rates = new Map(people.map((p, i) => [p.person.id, 1 - i / 100]));
    const groups = arrangeLineupWith('groups', people, { order: { kind: 'rate', rates } });
    expect(groups).toHaveLength(2);
    const top = new Set(people.slice(0, 8).map((p) => p.person.id));
    expect(groups[0]!.every((id) => top.has(id))).toBe(true);
    expect(groups[1]!.every((id) => !top.has(id))).toBe(true);
  });

  it('記録のない人は最後の立ち、遅刻の人はさらに後ろ', () => {
    const people = [...many(14), entry('late', { status: 'late' }), entry('none')];
    const rates = new Map<string, number | null>(
      many(14).map((p, i) => [p.person.id, 0.9 - i / 100]),
    );
    rates.set('late', 1);
    const groups = arrangeLineupWith('groups', people, { order: { kind: 'rate', rates } });
    expect(groups[1]).toContain('late');
    expect(groups[1]).toContain('none');
  });

  it('副務は別の立ちにする（次の立ちの副務でない最上位の人と入れ替える）', () => {
    const vices = ['v1', 'v2'].map((id) => entry(id, { role: 'vice' }));
    const people = [...vices, ...many(14)];
    const rates = new Map<string, number | null>(
      [...vices, ...many(14)].map((p, i) => [p.person.id, 1 - i / 100]),
    );
    const groups = arrangeLineupWith('groups', people, { order: { kind: 'rate', rates } });
    for (const group of groups) {
      expect(group.filter((id) => id === 'v1' || id === 'v2').length).toBeLessThanOrEqual(1);
    }
    expect(groups.flat().sort()).toEqual(people.map((p) => p.person.id).sort());
  });

  it('男女で分けると、男子の立ちのあとに女子の立ち', () => {
    const people = [...many(10, 'male'), ...many(9, 'female')];
    const groups = arrangeLineupWith('groups', people, { genderSplit: true });
    const genderOf = (id: string) => (id.startsWith('m') ? 'male' : 'female');
    expect(groups.every((group) => new Set(group.map(genderOf)).size === 1)).toBe(true);
    expect(genderOf(groups[0]![0]!)).toBe('male');
    expect(genderOf(groups.at(-1)![0]!)).toBe('female');
    expect(groups.flat()).toHaveLength(19);
  });

  it('欠席の人は並べない。的割りは今までどおり', () => {
    const people = [...many(3), entry('x', { status: 'absent' })];
    expect(arrangeLineupWith('groups', people).flat()).not.toContain('x');
    expect(arrangeLineupWith('targets', people)).toHaveLength(9);
  });
});

describe('立ちごとの的中率の幅', () => {
  it('記録のある人の最大と最小を％で返す', () => {
    const rates = new Map<string, number | null>([
      ['a', 0.82],
      ['b', 0.71],
      ['c', null],
    ]);
    expect(groupRateRange(['a', 'b', 'c'], rates)).toEqual({ low: 71, high: 82 });
    expect(groupRateRange(['c'], rates)).toBeNull();
  });
});

describe('的中率の集め方', () => {
  const day = (memberId: string, date: string, shots: number, hits: number) => ({
    memberId,
    date,
    tallies: {
      standing: { shots, hits },
      drill: { shots: 0, hits: 0 },
      self: { shots: 0, hits: 0 },
    },
  });

  it('練習した直近3日（今日は含めない）を合わせる', () => {
    const days = [
      day('a', '2026-12-01', 10, 1),
      day('a', '2026-12-02', 10, 5),
      day('a', '2026-12-03', 10, 5),
      day('a', '2026-12-04', 10, 9),
      day('a', '2026-12-06', 10, 0),
      day('b', '2026-12-04', 0, 0),
    ];
    const rates = recentPracticeRates(days, '2026-12-06');
    expect(rates.get('a')).toBeCloseTo(19 / 30);
    expect(rates.get('b')).toBeNull();
  });

  it('立ちの記録は、その人が最後に引いた1回の率（今日は含めない）', () => {
    const round = (date: string, tachi: number, hits: number): ClubRound => ({
      date,
      part: 'whole',
      tachi,
      round: 1,
      supplemental: false,
      archers: [
        {
          memberId: 'a',
          name: 'a',
          position: '大前',
          shots: [1, 1, 1, 1].map((_, i) => (i < hits ? 1 : 0)) as [0 | 1, 0 | 1, 0 | 1, 0 | 1],
        },
      ],
    });
    const rates = lastRoundRates(
      [
        round('2026-12-01', 1, 4),
        round('2026-12-04', 1, 1),
        round('2026-12-04', 2, 2),
        round('2026-12-06', 1, 4),
      ],
      '2026-12-06',
    );
    expect(rates.get('a')).toBe(0.5);
  });
});

describe('シャッフル', () => {
  const infos: Record<string, ShuffleInfo> = {};
  const people = [
    ...['c1', 'c2', 'c3'].map((id) => entry(id, { role: 'captain' })),
    ...['v1', 'v2'].map((id) => entry(id, { role: 'vice' })),
    entry('late1', { status: 'late' }),
    ...many(14),
  ];
  for (const p of people) {
    infos[p.person.id] = {
      role: p.person.role,
      late: p.status === 'late',
      gender: p.person.gender,
    };
  }
  const infoOf = (id: string) => infos[id]!;
  const groups = arrangeLineupWith('groups', people);

  it('立ちの中だけ混ぜると、立ちのメンバーは変わらない', () => {
    const next = shuffleWithinGroups(groups, seeded(7));
    expect(next.map((g) => [...g].sort())).toEqual(groups.map((g) => [...g].sort()));
  });

  it('立ちをまたぐと、人数は変えず、副務は別々・遅刻は後ろの立ち', () => {
    for (let seed = 1; seed < 20; seed += 1) {
      const next = shuffleAcrossGroups(groups, infoOf, seeded(seed));
      expect(next.map((g) => g.length)).toEqual(groups.map((g) => g.length));
      expect(next.flat().sort()).toEqual(groups.flat().sort());
      const rule = SEPARATION_RULES.find((r) => r.strength === 'hard')!;
      for (const group of next) {
        expect(group.filter((id) => rule.roles.includes(infoOf(id).role)).length).toBeLessThan(2);
      }
      expect(next.at(-1)).toContain('late1');
    }
  });

  it('同じ乱数なら同じ結果になる', () => {
    expect(shuffleAcrossGroups(groups, infoOf, seeded(3))).toEqual(
      shuffleAcrossGroups(groups, infoOf, seeded(3)),
    );
  });

  it('男子だけ・女子だけの立ちは、性別を混ぜない', () => {
    const mixed = [...many(9, 'male'), ...many(8, 'female')];
    for (const p of mixed) {
      infos[p.person.id] = { role: 'member', late: false, gender: p.person.gender };
    }
    const split = arrangeLineupWith('groups', mixed, { genderSplit: true });
    const next = shuffleAcrossGroups(split, infoOf, seeded(5));
    for (const group of next) {
      expect(new Set(group.map((id) => infoOf(id).gender)).size).toBe(1);
    }
  });
});

describe('立ちの入れ替え', () => {
  const groups = [['a'], ['b'], ['c'], ['d']];

  it('間に置くと順番が入れ替わる', () => {
    expect(moveGroup(groups, 2, 0)).toEqual([['c'], ['a'], ['b'], ['d']]);
    expect(moveGroup(groups, 0, 3)).toEqual([['b'], ['c'], ['a'], ['d']]);
    expect(moveGroup(groups, 0, 4)).toEqual([['b'], ['c'], ['d'], ['a']]);
  });

  it('元の場所の前後に置いても変わらない', () => {
    expect(moveGroup(groups, 1, 1)).toBe(groups);
    expect(moveGroup(groups, 1, 2)).toBe(groups);
  });
});

describe('男子・女子の札', () => {
  const genderOf = (id: string) => (id.startsWith('m') ? 'male' : 'female');

  it('男女どちらの立ちもあるときだけ性別を付ける', () => {
    expect(groupGenderLabels([['m1'], ['m2'], ['f1']], genderOf)).toEqual(['男子', '男子', '女子']);
    expect(groupGenderLabels([['m1'], ['m2']], genderOf)).toEqual([null, null]);
    expect(groupGenderLabels([['m1', 'f1'], ['m2']], genderOf)).toEqual([null, null]);
  });
});
