import { toInstant } from '@kyudo/core';
import { describe, expect, it } from 'vitest';
import {
  describeHome,
  oldestFirst,
  penaltyCards,
  penaltyHolders,
  penaltyTotals,
  totalRemaining,
  type CountedPenalty,
  type HomeData,
} from './home.ts';

const MONDAY = '2026-11-30';

const home: HomeData = {
  member: {
    id: 'm1',
    studentNo: 'S0001',
    name: '島根 太郎',
    grade: 'B1',
    gender: 'male',
    status: 'active',
    role: 'member',
    isAdmin: false,
    approved: true,
    retiredOn: null,
  },
  settings: {
    komaLocked: false,
    noticeLeadMinutes: 60,
    penaltyDoublingDays: 7,
    undoSeconds: 60,
    requiresLocation: false,
    hitStartDate: null,
    judgeStartDate: null,
    leaderPenaltyMultiplier: 2,
  },
  rules: [
    {
      weekday: 1,
      condition: 'no_koma',
      part: 'first',
      deadline: '17:00',
      startTime: '17:30',
      endTime: null,
    },
  ],
  koma: null,
  exceptions: [],
  punches: [{ id: 1, at: '2026-11-30T07:50:00Z', kind: 'in', canceledAt: null }],
  penalties: [
    {
      id: 'p1',
      date: '2026-11-16',
      memberId: 'm1',
      name: '島根 太郎',
      studentNo: 'S0001',
      reason: '遅刻',
      memo: '',
      baseCount: 1,
      tasks: [],
    },
  ],
};

const at = (date: string, time = '17:00') => toInstant(date, time);

describe('describeHome', () => {
  it('今日の予定、在室、罰の数を返す', () => {
    const view = describeHome(home, at(MONDAY));

    expect(view.plan?.deadline).toBe('17:00');
    expect(view.inRoomSince).toEqual(at(MONDAY, '16:50'));
    expect(totalRemaining(view.penalties)).toBe(4);
  });

  it('保存した内容を翌日に表示しても、前の日の打刻で在室にしない', () => {
    expect(describeHome(home, at('2026-12-01')).inRoomSince).toBeNull();
    expect(describeHome(home, at('2026-12-01')).todayPunches).toEqual([]);
  });

  it('今日の入退室を古い順に返し、取り消した打刻は含めない', () => {
    const punched: HomeData = {
      ...home,
      punches: [
        { id: 3, at: '2026-11-30T09:00:00Z', kind: 'in', canceledAt: null },
        { id: 1, at: '2026-11-30T07:50:00Z', kind: 'in', canceledAt: null },
        { id: 2, at: '2026-11-30T08:30:00Z', kind: 'out', canceledAt: null },
        { id: 4, at: '2026-11-30T09:10:00Z', kind: 'out', canceledAt: '2026-11-30T09:10:30Z' },
      ],
    };

    expect(describeHome(punched, at(MONDAY, '19:00')).todayPunches).toEqual([
      { at: at(MONDAY, '16:50'), kind: 'in' },
      { at: at(MONDAY, '17:30'), kind: 'out' },
      { at: at(MONDAY, '18:00'), kind: 'in' },
    ]);
  });

  it('引退した人は、参加を登録した日だけ予定を出す', () => {
    const retired: HomeData = { ...home, member: { ...home.member, status: 'retired' } };
    const joined: HomeData = {
      ...retired,
      exceptions: [{ date: MONDAY, memberId: 'm1', kind: 'join', memo: '', contactedAt: null }],
    };

    expect(describeHome(retired, at(MONDAY, '12:00')).plan).toBeNull();
    expect(describeHome(joined, at(MONDAY, '12:00')).plan?.deadline).toBe('17:00');
    expect(describeHome(retired, at(MONDAY, '12:00')).joinDays.length).toBeGreaterThan(0);
  });
});

describe('penaltyHolders', () => {
  const penalty = (id: string, memberId: string, name: string, remaining: number) =>
    ({ id, memberId, name, remaining }) as CountedPenalty;

  it('人ごとに残りの数を足し、いちばん古い罰の順に並べる', () => {
    expect(
      penaltyHolders([
        penalty('p1', 'm2', '江津 蓮', 2),
        penalty('p2', 'm1', '島根 太郎', 1),
        penalty('p3', 'm2', '江津 蓮', 1),
      ]),
    ).toEqual([
      { memberId: 'm2', name: '江津 蓮', remaining: 3 },
      { memberId: 'm1', name: '島根 太郎', remaining: 1 },
    ]);
  });

  it('罰がなければ空', () => {
    expect(penaltyHolders([])).toEqual([]);
  });
});

describe('oldestFirst', () => {
  const penalty = (id: string, date: string) => ({ id, date }) as CountedPenalty;

  it('罰になった日の古い順に並べ、同じ日は渡された順を保つ', () => {
    const sorted = oldestFirst([
      penalty('p1', '2026-12-02'),
      penalty('p2', '2026-11-30'),
      penalty('p3', '2026-12-02'),
      penalty('p4', '2026-11-29'),
    ]);

    expect(sorted.map((entry) => entry.id)).toEqual(['p4', 'p2', 'p1', 'p3']);
  });
});

describe('penaltyCards', () => {
  const penalty = (
    id: string,
    memberId: string,
    date: string,
    extra: Partial<CountedPenalty> = {},
  ) =>
    ({
      id,
      memberId,
      date,
      name: `名前${memberId}`,
      remaining: 1,
      unassigned: 0,
      openTasks: [],
      daysToDouble: 5,
      ...extra,
    }) as CountedPenalty;
  const task = { id: 't', content: 'x' } as CountedPenalty['openTasks'][number];

  const penalties = [
    penalty('p1', 'm2', '2026-12-01', { remaining: 2, openTasks: [task, task] }),
    penalty('p2', 'm1', '2026-11-20', { remaining: 4, unassigned: 3, openTasks: [task] }),
    penalty('p3', 'm1', '2026-12-02', { remaining: 2, unassigned: 2 }),
    penalty('p4', 'm3', '2026-11-28', { unassigned: 1, daysToDouble: 1 }),
  ];

  it('人ごとにまとめ、その人のいちばん古い罰の日付の順に並べる', () => {
    const cards = penaltyCards(penalties, null);
    expect(cards.map((card) => card.memberId)).toEqual(['m1', 'm3', 'm2']);
    expect(cards[0]?.penalties.map((entry) => entry.id)).toEqual(['p2', 'p3']);
  });

  it('残り・未定・消化待ちを人ごとに足す', () => {
    const [first] = penaltyCards(penalties, null);
    expect(first).toMatchObject({ remaining: 6, unassigned: 5, openTasks: 1 });
  });

  it('明日2倍になる罰がある人にだけ印を付ける', () => {
    const cards = penaltyCards(penalties, null);
    expect(cards.map((card) => card.doublesTomorrow)).toEqual([false, true, false]);
  });

  it('見ている人自身の罰に印を付ける', () => {
    const cards = penaltyCards(penalties, 'm2');
    expect(cards.map((card) => card.mine)).toEqual([false, false, true]);
  });

  it('全員の合計と、明日2倍の人数を出す', () => {
    expect(penaltyTotals(penaltyCards(penalties, null))).toEqual({
      unassigned: 6,
      openTasks: 3,
      doublingPeople: 1,
    });
  });

  it('罰がなければ空と0', () => {
    expect(penaltyCards([], null)).toEqual([]);
    expect(penaltyTotals([])).toEqual({ unassigned: 0, openTasks: 0, doublingPeople: 0 });
  });
});
