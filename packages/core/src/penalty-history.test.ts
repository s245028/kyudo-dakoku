import { describe, expect, it } from 'vitest';
import { countPenalty } from './penalty.ts';
import {
  buildPenaltyHistory,
  elapsedMarks,
  penaltyElapsedDays,
  type PenaltyHistoryInput,
} from './penalty-history.ts';

describe('penaltyElapsedDays', () => {
  it('当日は 0、日がたつと増える', () => {
    expect(penaltyElapsedDays({ date: '2026-11-28', today: '2026-11-28' })).toBe(0);
    expect(penaltyElapsedDays({ date: '2026-11-28', today: '2026-12-04' })).toBe(6);
    expect(penaltyElapsedDays({ date: '2026-11-20', today: '2026-12-04' })).toBe(14);
  });

  it('数え直した日があれば、その日から数える', () => {
    expect(
      penaltyElapsedDays({ date: '2026-11-20', countedFrom: '2026-11-30', today: '2026-12-04' }),
    ).toBe(4);
  });

  it('これからの日付なら 0', () => {
    expect(penaltyElapsedDays({ date: '2026-12-10', today: '2026-12-04' })).toBe(0);
  });
});

describe('elapsedMarks', () => {
  it('当日は1マス、前日（6日目）は7マス、倍になる日（7日目）は1マスに戻る', () => {
    expect(elapsedMarks(0, 7)).toBe(1);
    expect(elapsedMarks(2, 7)).toBe(3);
    expect(elapsedMarks(6, 7)).toBe(7);
    expect(elapsedMarks(7, 7)).toBe(1);
    expect(elapsedMarks(14, 7)).toBe(1);
  });

  it('日数が7以外でも、その日数ぶんで回る', () => {
    expect(elapsedMarks(4, 5)).toBe(5);
    expect(elapsedMarks(5, 5)).toBe(1);
  });
});

const base: PenaltyHistoryInput = {
  id: 'p1',
  memberId: 'm1',
  date: '2026-11-18',
  reason: '遅刻',
  memo: '',
  baseCount: 1,
  countedFrom: null,
  automatic: true,
  createdBy: null,
  canceledOn: null,
  canceledBy: null,
  tasks: [],
};
const task = (content: string, assignedOn: string, doneOn: string | null = null) => ({
  content,
  assignedOn,
  assignedBy: '伊藤 さくら',
  doneOn,
  doneBy: doneOn ? '鈴木 遥' : null,
});

describe('buildPenaltyHistory', () => {
  it('つく→やることを決める→2倍→消化の順に、日付どおりに並べる', () => {
    const history = buildPenaltyHistory(
      {
        ...base,
        tasks: [
          task('道場の掃除', '2026-11-20', '2026-11-27'),
          task('巻藁の整理', '2026-11-26', '2026-11-29'),
        ],
      },
      '2026-12-04',
      7,
    );
    expect(history.events.map((event) => [event.date, event.kind])).toEqual([
      ['2026-11-18', 'start'],
      ['2026-11-20', 'assign'],
      ['2026-11-25', 'double'],
      ['2026-11-26', 'assign'],
      ['2026-11-27', 'done'],
      ['2026-11-29', 'done'],
    ]);
    expect(history.events[0]).toMatchObject({
      title: '罰がつく：遅刻 1個',
      detail: '記録：自動（打刻）',
    });
    expect(history.events[2]).toMatchObject({ title: '2倍になる：1個 → 2個' });
    expect(history.events[5]?.title).toContain('罰が終わる');
    expect(history).toMatchObject({
      status: 'done',
      maxCount: 2,
      remaining: 0,
      paid: 2,
      endedOn: '2026-11-29',
      daysToEnd: 11,
    });
  });

  it('倍になる日より前に消化した分は、先に引く', () => {
    const history = buildPenaltyHistory(
      { ...base, baseCount: 2, tasks: [task('a', '2026-11-18', '2026-11-24')] },
      '2026-11-25',
      7,
    );
    expect(history.events.find((event) => event.kind === 'double')?.title).toBe(
      '2倍になる：1個 → 2個',
    );
    expect(history.remaining).toBe(2);
  });

  it('2回2倍になり、残っていれば「いま」を最後に出す', () => {
    const history = buildPenaltyHistory(
      { ...base, date: '2026-11-20', tasks: [task('的貼り3個', '2026-11-21')] },
      '2026-12-04',
      7,
    );
    const doubles = history.events.filter((event) => event.kind === 'double');
    expect(doubles.map((event) => event.title)).toEqual([
      '2倍になる：1個 → 2個',
      '2倍になる：2個 → 4個',
    ]);
    expect(history.status).toBe('open');
    expect(history.maxCount).toBe(4);
    const last = history.events.at(-1);
    expect(last).toMatchObject({ kind: 'now', date: '2026-12-04', title: '残り4個' });
    expect(last?.detail).toBe('やること：的貼り3個、未定3個');
  });

  it('数え直した罰は、その日から倍にし、数え直しの行を入れる', () => {
    const history = buildPenaltyHistory(
      { ...base, date: '2026-11-18', countedFrom: '2026-11-30' },
      '2026-12-04',
      7,
    );
    expect(history.events.map((event) => event.kind)).toEqual(['start', 'recount', 'now']);
    expect(history.events[1]?.title).toBe('11/30から数え直し');
    expect(history.remaining).toBe(1);
  });

  it('取り消した罰は、取り消した日までを出し、残りは 0', () => {
    const history = buildPenaltyHistory(
      { ...base, date: '2026-11-02', canceledOn: '2026-11-02', canceledBy: '伊藤 さくら' },
      '2026-12-04',
      7,
    );
    expect(history.events.map((event) => event.kind)).toEqual(['start', 'cancel']);
    expect(history).toMatchObject({ status: 'canceled', remaining: 0, endedOn: '2026-11-02' });
    expect(history.events[1]?.detail).toBe('取り消した人：伊藤 さくら');
  });

  it('手でつけた罰は、つけた人とメモを出す', () => {
    const history = buildPenaltyHistory(
      { ...base, automatic: false, createdBy: '伊藤 さくら', memo: 'ゆがけ' },
      '2026-11-18',
      7,
    );
    expect(history.events[0]?.detail).toBe('記録：伊藤 さくら　メモ：ゆがけ');
  });

  it('同じ日のできごとは、つく・やることを決める・消化の順に並べる', () => {
    const history = buildPenaltyHistory(
      { ...base, tasks: [task('a', '2026-11-18', '2026-11-18')] },
      '2026-11-18',
      7,
    );
    expect(history.events.map((event) => event.kind)).toEqual(['start', 'assign', 'done']);
  });

  it('倍になる日数が正しくなければ例外', () => {
    expect(() => buildPenaltyHistory(base, '2026-11-18', 0)).toThrow(RangeError);
  });
});

describe('countPenalty との一致', () => {
  const cases: { doneOn: string[]; baseCount: number; doublingDays: number; today: string }[] = [
    { doneOn: [], baseCount: 1, doublingDays: 7, today: '2026-12-31' },
    { doneOn: ['2026-11-20'], baseCount: 2, doublingDays: 7, today: '2026-12-20' },
    { doneOn: ['2026-11-24', '2026-11-25'], baseCount: 2, doublingDays: 7, today: '2026-11-26' },
    { doneOn: ['2026-11-25', '2026-12-01'], baseCount: 1, doublingDays: 7, today: '2026-12-04' },
    { doneOn: ['2026-11-22'], baseCount: 3, doublingDays: 5, today: '2026-12-10' },
    { doneOn: [], baseCount: 4, doublingDays: 14, today: '2027-01-30' },
  ];
  it.each(cases)('残りと個数が一致する %#', ({ doneOn, baseCount, doublingDays, today }) => {
    const history = buildPenaltyHistory(
      {
        ...base,
        baseCount,
        tasks: doneOn.map((day, index) => task(`t${index}`, '2026-11-18', day)),
      },
      today,
      doublingDays,
    );
    const count = countPenalty({
      date: '2026-11-18',
      baseCount,
      completedOn: doneOn,
      today,
      doublingDays,
    });
    expect(history.remaining).toBe(count.remaining);
    expect(history.paid).toBe(count.paid);
  });
});
