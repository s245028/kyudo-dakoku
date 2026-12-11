import { describe, expect, it } from 'vitest';
import {
  carryTournamentFields,
  tournamentClubOffMemo,
  tournamentsOn,
  tournamentDays,
  tournamentMemo,
  tournamentStanding,
  type TournamentDaySource,
} from './tournament-day.ts';

const source = (change: Partial<TournamentDaySource> = {}): TournamentDaySource => ({
  name: '県大会',
  from: '2026-12-20',
  to: '2026-12-21',
  clubPractice: null,
  extraMemberIds: [],
  announced: true,
  registeredIds: ['a', 'b'],
  ...change,
});
const keys = (days: { memberId: string; date: string }[]) =>
  days.map((day) => `${day.date}:${day.memberId}`).sort();

describe('大会の日の出欠', () => {
  it('発表後は、登録メンバーが大会の全部の日に出る人になる', () => {
    expect(keys(tournamentDays([source()], '2026-12-01').attending)).toEqual([
      '2026-12-20:a',
      '2026-12-20:b',
      '2026-12-21:a',
      '2026-12-21:b',
    ]);
  });

  it('発表前は、登録メンバーを入れず、手で足した人だけ（書き方は「公欠」）', () => {
    const days = tournamentDays(
      [source({ announced: false, extraMemberIds: ['x'] })],
      '2026-12-01',
    ).attending;
    expect(keys(days)).toEqual(['2026-12-20:x', '2026-12-21:x']);
    expect(tournamentMemo(days[0]!)).toBe('公欠');
  });

  it('発表後は、手で足した人も「大会：名前」と書いてよい。登録メンバーでもある人は1件', () => {
    const days = tournamentDays([source({ extraMemberIds: ['x', 'a'] })], '2026-12-01').attending;
    expect(days.filter((day) => day.memberId === 'a')).toHaveLength(2);
    expect(tournamentMemo(days.find((day) => day.memberId === 'x')!)).toBe('大会：県大会');
  });

  it('今日より前の日は入れない', () => {
    expect(keys(tournamentDays([source()], '2026-12-21').attending)).toEqual([
      '2026-12-21:a',
      '2026-12-21:b',
    ]);
  });

  it('同じ人が2つの大会に出ても、1日に1件', () => {
    const two = [source(), source({ name: '全国', from: '2026-12-21', to: '2026-12-22' })];
    const days = tournamentDays(two, '2026-12-01').attending;
    expect(days.filter((day) => day.date === '2026-12-21' && day.memberId === 'a')).toHaveLength(1);
  });

  it('部活なしの日は、出ない人を決めた大会（false）だけ。未決・部活ありは入れない', () => {
    const off = tournamentDays([source({ clubPractice: false })], '2026-12-01').clubOff;
    expect(off.map((day) => day.date)).toEqual(['2026-12-20', '2026-12-21']);
    expect(tournamentClubOffMemo(off[0]!)).toBe('大会：県大会（部活なし）');
    expect(tournamentDays([source({ clubPractice: null })], '2026-12-01').clubOff).toEqual([]);
    expect(tournamentDays([source({ clubPractice: true })], '2026-12-01').clubOff).toEqual([]);
  });

  it('男子だけの大会は、渡された登録メンバー（男子だけ）だけが出る人になる', () => {
    const only = tournamentDays([source({ registeredIds: ['men'] })], '2026-12-01').attending;
    expect(new Set(only.map((day) => day.memberId))).toEqual(new Set(['men']));
  });
});

describe('その日の大会', () => {
  const tournaments = [{ name: '県大会', from: '2026-12-20', to: '2026-12-21' }];

  it('日が大会の期間に入る大会を返す。男子・女子の選考の同じ大会は1つ', () => {
    const selections = [
      { groupId: 'g', tournaments },
      { groupId: 'g', tournaments },
    ];
    expect(tournamentsOn(selections, '2026-12-21')).toEqual([
      { groupId: 'g', tournament: tournaments[0] },
    ]);
    expect(tournamentsOn(selections, '2026-12-22')).toEqual([]);
  });
});

describe('選考の保存で、大会の日の設定を引き継ぐ', () => {
  const stored = [
    {
      name: '県大会',
      from: '2026-12-20',
      to: '2026-12-21',
      clubPractice: false,
      extraMemberIds: ['x'],
    },
  ];

  it('送られてこなかった大会に、初日が同じ保存済みの値を写す', () => {
    expect(
      carryTournamentFields(
        [{ name: '県大会（名前を直した）', from: '2026-12-20', to: '2026-12-22' }],
        stored,
      ),
    ).toEqual([
      {
        name: '県大会（名前を直した）',
        from: '2026-12-20',
        to: '2026-12-22',
        clubPractice: false,
        extraMemberIds: ['x'],
      },
    ]);
  });

  it('初日が変わった大会・新しい大会には写さない。送られてきた値は、そのまま', () => {
    const fresh = { name: '新', from: '2027-01-10', to: '2027-01-11' };
    expect(carryTournamentFields([fresh], stored)).toEqual([fresh]);
    const given = { ...fresh, from: '2026-12-20', clubPractice: true };
    expect(carryTournamentFields([given], stored)).toEqual([given]);
  });
});

describe('大会の日の、自分の扱い', () => {
  it('自分の自動の変更（大会：…）があれば、大会に出る', () => {
    expect(
      tournamentStanding({ tournamentName: '県大会', clubPractice: null, ownMemo: '大会：県大会' }),
    ).toEqual({ kind: 'attending', name: '県大会' });
  });

  it('発表前に手で足された人は、「公欠」とだけ', () => {
    expect(
      tournamentStanding({ tournamentName: '県大会', clubPractice: null, ownMemo: '公欠' }),
    ).toEqual({ kind: 'leave' });
  });

  it('出ない人：部活あり（未決も同じ）、部活なし', () => {
    const base = { tournamentName: '県大会', ownMemo: null };
    expect(tournamentStanding({ ...base, clubPractice: true })).toEqual({ kind: 'practice' });
    expect(tournamentStanding({ ...base, clubPractice: null })).toEqual({ kind: 'practice' });
    expect(tournamentStanding({ ...base, clubPractice: false })).toEqual({
      kind: 'no_practice',
      name: '県大会',
    });
  });

  it('大会の日でなければ null', () => {
    expect(
      tournamentStanding({ tournamentName: null, clubPractice: null, ownMemo: null }),
    ).toBeNull();
  });
});
