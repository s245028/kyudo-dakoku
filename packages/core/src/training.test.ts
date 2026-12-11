import { describe, expect, it } from 'vitest';
import { toInstant } from './date.ts';
import type { Gender, Role } from './member.ts';
import type { Participant } from './participants.ts';
import {
  arrangeTraining,
  inTrainingPeriod,
  isAnnounced,
  isMarkedReserve,
  mergeRosters,
  recordSteps,
  registeredIds,
  shuffleTrainingOthers,
  swapTrainingMembers,
  trainingDays,
  trainingDayOf,
  trainingGroupZones,
  trainingPeriod,
  trainingRoster,
  trainingZoneLabel,
  trainingZonesByPosition,
  type TrainingRosters,
} from './training.ts';
import { validateSelection, type Selection, type SelectionResult } from './selection.ts';
import { listParticipants } from './participants.ts';
import { resolvePracticePlan } from './practice.ts';
import { aMember, anException, MONDAY, NO_KOMA, RULES } from './testing.ts';

const entry = (id: string, gender: Gender = 'male', role: Role = 'member'): Participant => ({
  person: { ...aMember({ id }), studentNo: id, name: id, grade: 'B2', gender, role },
  part: 'second',
  status: 'expected',
  pending: false,
  inRoom: false,
  startsAt: toInstant(MONDAY, '19:45'),
  gatherAt: toInstant(MONDAY, '19:15'),
});

const ids = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

const rosters: TrainingRosters = {
  male: { starters: ids('ms', 3), reserves: ids('mr', 2) },
  female: { starters: ids('fs', 3), reserves: ids('fr', 1) },
};

const tournament = { name: '選手権', from: '2027-01-24', to: '2027-01-25' };
const settings = { tournaments: [tournament], trainingFrom: '2026-12-08', starters: 3 };

describe('強練の期間', () => {
  it('開始日から、最後の大会の初日の前日まで（大会の日は強練ではない）', () => {
    expect(trainingPeriod(settings)).toEqual({ from: '2026-12-08', to: '2027-01-23' });
    expect(inTrainingPeriod(settings, '2026-12-07')).toBe(false);
    expect(inTrainingPeriod(settings, '2026-12-08')).toBe(true);
    expect(inTrainingPeriod(settings, '2027-01-23')).toBe(true);
    expect(inTrainingPeriod(settings, '2027-01-24')).toBe(false);
    expect(inTrainingPeriod(settings, '2027-01-25')).toBe(false);
  });

  it('大会が12/27〜28、開始が12/17なら、12/17〜12/26', () => {
    const one = {
      starters: 3,
      trainingFrom: '2026-12-17',
      tournaments: [{ name: 'a', from: '2026-12-27', to: '2026-12-28' }],
    };
    expect(trainingPeriod(one)).toEqual({ from: '2026-12-17', to: '2026-12-26' });
  });

  it('開始日が大会の初日と同じ（前日までの日がない）なら、期間はない', () => {
    const none = {
      starters: 3,
      trainingFrom: '2026-12-27',
      tournaments: [{ name: 'a', from: '2026-12-27', to: '2026-12-28' }],
    };
    expect(trainingPeriod(none)).toBeNull();
  });

  it('大会・開始日・スタメンのどれかが決まっていなければ、期間はない', () => {
    expect(trainingPeriod({ ...settings, trainingFrom: null })).toBeNull();
    expect(trainingPeriod({ ...settings, tournaments: [] })).toBeNull();
    expect(trainingPeriod({ ...settings, starters: null })).toBeNull();
  });

  it('大会が2つあれば、後のほうの初日の前日まで。間の日も、最初の大会の日も強練のまま', () => {
    const two = {
      ...settings,
      tournaments: [tournament, { name: '全国', from: '2027-02-10', to: '2027-02-12' }],
    };
    expect(trainingPeriod(two)?.to).toBe('2027-02-09');
    expect(inTrainingPeriod(two, '2027-01-24')).toBe(true);
    expect(inTrainingPeriod(two, '2027-02-01')).toBe(true);
    expect(inTrainingPeriod(two, '2027-02-10')).toBe(false);
  });
});

describe('強練期間の何日目か', () => {
  const one = {
    starters: 3,
    trainingFrom: '2026-12-17',
    tournaments: [{ name: 'a', from: '2026-12-27', to: '2026-12-28' }],
  };

  it('12/17〜12/26 の10日のうち、12/20 は4日目', () => {
    expect(trainingDayOf(one, '2026-12-17')).toEqual({ day: 1, total: 10 });
    expect(trainingDayOf(one, '2026-12-20')).toEqual({ day: 4, total: 10 });
    expect(trainingDayOf(one, '2026-12-26')).toEqual({ day: 10, total: 10 });
  });

  it('期間の外（開始の前・大会の日）は null', () => {
    expect(trainingDayOf(one, '2026-12-16')).toBeNull();
    expect(trainingDayOf(one, '2026-12-27')).toBeNull();
    expect(trainingDayOf({ ...one, starters: null }, '2026-12-20')).toBeNull();
  });
});

describe('登録メンバーのスタメンと控え', () => {
  const result = (id: string, gender: Gender, selected: boolean) =>
    ({ member: { memberId: id, name: id, gender, selected } }) as SelectionResult;
  const results = [
    result('a', 'male', true),
    result('b', 'male', false),
    result('c', 'male', true),
    result('d', 'male', true),
    result('e', 'female', true),
  ];

  it('順位の順に、上位をスタメン、残りを控えにする（印のない人は入れない）', () => {
    const roster = trainingRoster({ starters: 2 }, results);
    expect(roster.male).toEqual({ starters: ['a', 'c'], reserves: ['d'] });
    expect(roster.female).toEqual({ starters: ['e'], reserves: [] });
  });

  it('スタメンを決めていなければ、空', () => {
    expect(registeredIds(trainingRoster({ starters: null }, results)).size).toBe(0);
  });

  it('男子の選考と女子の選考をまとめられる', () => {
    const merged = mergeRosters([
      { male: rosters.male, female: { starters: [], reserves: [] } },
      { male: { starters: [], reserves: [] }, female: rosters.female },
    ]);
    expect(merged).toEqual(rosters);
  });
});

describe('強練の立ち', () => {
  const people = [
    ...[...rosters.male.starters, ...rosters.male.reserves].map((id) => entry(id, 'male')),
    ...[...rosters.female.starters, ...rosters.female.reserves].map((id) => entry(id, 'female')),
    ...ids('x', 12).map((id) => entry(id)),
  ];

  it('部員全員：男子スタメン、女子スタメン、男子控え＋その他、女子控え＋その他、残り', () => {
    const groups = arrangeTraining(people, 'all', rosters);
    expect(groups[0]).toEqual(rosters.male.starters);
    expect(groups[1]).toEqual(rosters.female.starters);
    // 控えを大前から、空きにその他の部員（8人まで）
    expect(groups[2]!.slice(0, 2)).toEqual(rosters.male.reserves);
    expect(groups[2]).toHaveLength(8);
    expect(groups[3]!.slice(0, 1)).toEqual(rosters.female.reserves);
    // その他の12人は、男子控えの立ちの空き6つ、女子控えの立ちの空き6つ（残り）に入る
    expect(groups[3]).toHaveLength(7);
    expect(groups.flat().sort()).toEqual(people.map((p) => p.person.id).sort());
    expect(groups).toHaveLength(4);
  });

  it('その他の部員が多ければ、5立ち目以降に回る', () => {
    const many = [...people, ...ids('y', 20).map((id) => entry(id))];
    const groups = arrangeTraining(many, 'all', rosters);
    expect(groups.length).toBeGreaterThan(4);
    expect(groups.every((group) => group.length <= 8)).toBe(true);
    expect(groups.flat()).toHaveLength(many.length);
  });

  it('団体メンバーだけ：男子はスタメン→控え、合同は4つ', () => {
    expect(arrangeTraining(people, 'male', rosters)).toEqual([
      rosters.male.starters,
      rosters.male.reserves,
    ]);
    expect(arrangeTraining(people, 'both', rosters)).toEqual([
      rosters.male.starters,
      rosters.female.starters,
      rosters.male.reserves,
      rosters.female.reserves,
    ]);
  });

  it('欠席の登録メンバーは並べない', () => {
    const absent = people.map((p) =>
      p.person.id === 'ms1' ? { ...p, status: 'absent' as const } : p,
    );
    expect(arrangeTraining(absent, 'male', rosters)[0]).toEqual(['ms2', 'ms3']);
  });

  it('その他の部員を的中率の順に並べられる', () => {
    const rates = new Map<string, number | null>(ids('x', 12).map((id, i) => [id, i / 20]));
    const groups = arrangeTraining(people, 'all', rosters, { order: { kind: 'rate', rates } });
    // 的中率の高い x12 が、控えの立ちの空きのいちばん前
    expect(groups[2]![2]).toBe('x12');
  });

  it('立ちの役割と名前、控えの印は位置で決まる', () => {
    const groups = arrangeTraining(people, 'all', rosters);
    const zones = trainingGroupZones('all', rosters, groups);
    expect(zones.map((zone) => trainingZoneLabel(zone, 'all'))).toEqual([
      '男子スタメン',
      '女子スタメン',
      '男子控え＋その他',
      '女子控え＋その他',
    ]);
    const registered = registeredIds(rosters);
    expect(isMarkedReserve('mr1', zones[2], registered)).toBe(true);
    expect(isMarkedReserve('x1', zones[2], registered)).toBe(false);
    // 控えがスタメンの立ちに入れ替わると印が外れ、スタメンが控えの立ちに入ると付く
    expect(isMarkedReserve('mr1', zones[0], registered)).toBe(false);
    expect(isMarkedReserve('ms1', zones[2], registered)).toBe(true);
  });
});

describe('強練のシャッフル', () => {
  it('スタメンと控えは動かさず、その他の部員だけを混ぜる', () => {
    const groups = [['ms1', 'ms2'], ['fs1'], ['mr1', 'x1', 'x2'], ['fr1', 'x3', 'x4']];
    const zones = [
      { zone: 'starter', gender: 'male' },
      { zone: 'starter', gender: 'female' },
      { zone: 'reserve', gender: 'male' },
      { zone: 'reserve', gender: 'female' },
    ] as const;
    const registered = new Set(['ms1', 'ms2', 'fs1', 'mr1', 'fr1']);
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const next = shuffleTrainingOthers(groups, zones, registered, () => false, random);
    expect(next[0]).toEqual(groups[0]);
    expect(next[1]).toEqual(groups[1]);
    expect(next[2]![0]).toBe('mr1');
    expect(next[3]![0]).toBe('fr1');
    expect([...next[2]!.slice(1), ...next[3]!.slice(1)].sort()).toEqual(['x1', 'x2', 'x3', 'x4']);
  });
});

describe('期間の自動の変更', () => {
  it('期間中の日と登録メンバーごとに1つ。今日より前は入れない', () => {
    const days = trainingDays(
      [
        {
          tournaments: [{ name: 'a', from: '2026-12-10', to: '2026-12-11' }],
          trainingFrom: '2026-12-08',
          starters: 3,
        },
      ],
      [['m1', 'm2']],
      '2026-12-09',
    );
    expect(days.map((day) => `${day.date}:${day.memberId}`).sort()).toEqual([
      '2026-12-09:m1',
      '2026-12-09:m2',
    ]);
  });

  it('同じ人が2つの選考にいても、1日に1つ', () => {
    const one = {
      tournaments: [{ name: 'a', from: '2026-12-10', to: '2026-12-10' }],
      trainingFrom: '2026-12-05',
      starters: 3,
    };
    // 12/5〜12/9 の5日ぶん（大会の日の12/10は入らない）
    expect(trainingDays([one, one], [['m1'], ['m1']], '2026-12-01')).toHaveLength(5);
  });
});

describe('メンバー発表の日', () => {
  it('発表の日になるまでは、発表前', () => {
    expect(isAnnounced({ announceOn: null }, '2026-12-10')).toBe(false);
    expect(isAnnounced({ announceOn: '2026-12-11' }, '2026-12-10')).toBe(false);
    expect(isAnnounced({ announceOn: '2026-12-11' }, '2026-12-11')).toBe(true);
  });
});

describe('選考の大会・強練・スタメンの検証', () => {
  const base: Selection = {
    id: '',
    groupId: '11111111-1111-4111-8111-111111111111',
    groupName: '大会',
    name: '選考',
    gender: 'male',
    from: '2026-12-01',
    to: '2026-12-07',
    countShots: 100,
    requiredShots: 80,
    places: 10,
    includeCompleted: false,
    supplementUntil: '2026-12-10',
    memo: '',
    tournaments: [tournament],
    trainingFrom: '2026-12-08',
    starters: 6,
    announceOn: null,
    members: [],
  };
  const check = (change: Partial<Selection>) => validateSelection({ ...base, ...change });

  it('正しい設定は通る', () => {
    expect(check({}).ok).toBe(true);
    expect(check({ tournaments: [], trainingFrom: null, starters: null }).ok).toBe(true);
  });

  it('スタメンは3〜9人立ちで、登録メンバーの人数以下', () => {
    expect(check({ starters: 2 }).ok).toBe(false);
    expect(check({ starters: 10, places: 12 }).ok).toBe(false);
    expect(check({ starters: 6, places: 5 }).ok).toBe(false);
  });

  it('大会の名前と日付、強練の開始日を確かめる', () => {
    expect(check({ tournaments: [{ name: '', from: '2027-01-24', to: '2027-01-25' }] }).ok).toBe(
      false,
    );
    expect(check({ tournaments: [{ name: 'a', from: '2027-01-25', to: '2027-01-24' }] }).ok).toBe(
      false,
    );
    expect(check({ trainingFrom: '2027-02-01' }).ok).toBe(false);
    expect(check({ announceOn: 'あした' }).ok).toBe(false);
    expect(check({ groupName: ' ' }).ok).toBe(false);
    expect(check({ groupId: 'x' }).ok).toBe(false);
    expect(check({ announceOn: '2026-12-10' }).ok).toBe(true);
    expect(check({ tournaments: [], trainingFrom: '2026-12-08' }).ok).toBe(false);
  });
});

describe('期間中の登録メンバーは後半の区分と集合時刻で判定する', () => {
  const training = anException(MONDAY, 'koma5', { source: 'training', memo: '強練' });
  const plan = (exceptions = [training]) =>
    resolvePracticePlan({ date: MONDAY, memberId: 'm1', rules: RULES, koma: NO_KOMA, exceptions });

  it('コマ表が前半でも、自動の変更があれば後半の集合時刻になる', () => {
    expect(plan([])?.part).toBe('first');
    expect(plan()).toMatchObject({ part: 'second', deadline: '19:15' });
  });

  it('自動の変更は「予定の変更あり」と知らせない。人が入れた変更は知らせる', () => {
    expect(plan()?.notes).not.toContain('予定の変更あり');
    expect(plan([anException(MONDAY, 'koma5')])?.notes).toContain('予定の変更あり');
  });

  it('前後半の変更（主将が承認した申請）で前半に戻せる', () => {
    const request = anException(MONDAY, 'koma4', {
      approval: 'approved',
      basePlan: { part: 'second', deadline: '19:15' },
    });
    expect(plan([training, request])?.part).toBe('first');
  });

  it('参加者の区分も後半になり、期間でない日は前半のまま', () => {
    const input = {
      date: MONDAY,
      members: [
        {
          ...aMember({ id: 'm1' }),
          studentNo: 's',
          name: 'm1',
          grade: 'B2' as const,
          gender: 'male' as const,
          role: 'member' as const,
        },
      ],
      rules: RULES,
      komaByMember: new Map([['m1', NO_KOMA]]),
      punches: [],
    };
    expect(listParticipants({ ...input, exceptions: [training] })[0]).toMatchObject({
      part: 'second',
    });
    expect(listParticipants({ ...input, exceptions: [] })[0]).toMatchObject({ part: 'first' });
  });
});

describe('強練の記録：役割・入れ替え・順番', () => {
  const groups = [
    ['ms1', 'ms2', 'ms3'],
    ['fs1', 'fs2'],
    ['mr1', 'mr2', 'x1'],
    ['fr1', 'x2'],
  ];
  const registered = new Set(['ms1', 'ms2', 'ms3', 'fs1', 'fs2', 'mr1', 'mr2', 'fr1']);

  it('立ちの順番から役割を決める', () => {
    expect(trainingZonesByPosition('male', 2).map((z) => `${z.zone}:${z.gender}`)).toEqual([
      'starter:male',
      'reserve:male',
    ]);
    expect(trainingZonesByPosition('both', 5).map((z) => z.zone)).toEqual([
      'starter',
      'starter',
      'reserve',
      'reserve',
      'other',
    ]);
  });

  it('同じ性別の登録メンバーなら、スタメンの中・控えの中・スタメンと控えの間のどれでも入れ替えられる', () => {
    const swap = (a: string, b: string) =>
      swapTrainingMembers({ kind: 'all', groups, registered, a, b });
    expect(swap('ms3', 'mr1')).toEqual({
      ok: true,
      groups: [
        ['ms1', 'ms2', 'mr1'],
        ['fs1', 'fs2'],
        ['ms3', 'mr2', 'x1'],
        ['fr1', 'x2'],
      ],
    });
    expect(swap('ms1', 'ms3')).toMatchObject({ ok: true });
    expect(swap('mr1', 'mr2')).toMatchObject({ ok: true });
    expect(swap('fs1', 'fr1')).toMatchObject({ ok: true });
  });

  it('男女をまたぐ入れ替えと、その他の部員・知らない人は断る', () => {
    for (const [a, b] of [
      ['ms1', 'fr1'],
      ['ms1', 'fs1'],
      ['ms1', 'x1'],
      ['mr1', 'x1'],
      ['ms1', 'ms1'],
      ['ms1', 'nobody'],
    ] as const) {
      expect(swapTrainingMembers({ kind: 'all', groups, registered, a, b })).toMatchObject({
        ok: false,
      });
    }
  });

  it('記録の順番：スタメン1回目 → 控え1回目 → スタメン2回目 …、合同は4つずつ', () => {
    expect(recordSteps('male', 2, 2).map((step) => step.label)).toEqual([
      'スタメン1回目',
      '控え1回目',
      'スタメン2回目',
      '控え2回目',
    ]);
    expect(recordSteps('both', 4, 1)).toEqual([
      { tachi: 1, round: 1, label: '男子スタメン1回目' },
      { tachi: 2, round: 1, label: '女子スタメン1回目' },
      { tachi: 3, round: 1, label: '男子控え1回目' },
      { tachi: 4, round: 1, label: '女子控え1回目' },
    ]);
  });
});
