import { describe, expect, it } from 'vitest';
import {
  buildHistoryEntries,
  filterHistory,
  groupByMonth,
  personTotals,
  type HistoryPerson,
} from './penaltyHistory.ts';
import type { PenaltyRow, TaskRow } from './penaltyQueries.ts';

const people: HistoryPerson[] = [
  { id: 'a', name: '田中 美咲', grade: 'B2' },
  { id: 'b', name: '佐藤 健太', grade: 'B3' },
  { id: 'v', name: '伊藤 さくら', grade: 'B3' },
];
const row = (
  id: string,
  memberId: string,
  date: string,
  extra: Partial<PenaltyRow> = {},
): PenaltyRow => ({
  id,
  practice_date: date,
  member_id: memberId,
  reason: '遅刻',
  base_count: 1,
  memo: '',
  created_by: null,
  completed_on: null,
  counted_from: null,
  canceled_at: null,
  canceled_by: null,
  auto_key: 'k',
  ...extra,
});
const task = (penalty: string, assigned: string, done: string | null): TaskRow => ({
  id: `t-${penalty}-${assigned}`,
  penalty_id: penalty,
  content: '道場の掃除',
  assigned_at: `${assigned}T03:00:00+09:00`,
  assigned_by: 'v',
  done_at: done ? `${done}T03:00:00+09:00` : null,
  done_by: done ? 'v' : null,
});

const TODAY = '2026-12-04';
const entries = buildHistoryEntries({
  penalties: [
    row('p1', 'a', '2026-11-18', { completed_on: '2026-11-29' }),
    row('p2', 'a', '2026-11-28', { memo: 'ゆがけ', auto_key: null, created_by: 'v' }),
    row('p3', 'b', '2026-12-02'),
    row('p4', 'a', '2026-11-02', {
      canceled_at: '2026-11-02T04:00:00+09:00',
      canceled_by: 'v',
      completed_on: '2026-11-02',
    }),
    row('p5', 'b', '2026-06-10', { completed_on: '2026-06-12' }),
  ],
  tasks: [
    task('p1', '2026-11-20', '2026-11-27'),
    task('p1', '2026-11-26', '2026-11-29'),
    task('p5', '2026-06-10', '2026-06-12'),
  ],
  people,
  today: TODAY,
  doublingDays: 7,
});

describe('buildHistoryEntries', () => {
  it('新しい順に並べ、名前と状態を付ける', () => {
    expect(entries.map((entry) => entry.id)).toEqual(['p3', 'p2', 'p1', 'p4', 'p5']);
    expect(entries.map((entry) => entry.history.status)).toEqual([
      'open',
      'open',
      'done',
      'canceled',
      'done',
    ]);
    expect(entries[0]?.name).toBe('佐藤 健太');
  });

  it('名簿にない人も、記録は落とさない', () => {
    const [entry] = buildHistoryEntries({
      penalties: [row('x', 'zzz', '2026-12-01')],
      tasks: [],
      people,
      today: TODAY,
      doublingDays: 7,
    });
    expect(entry?.name).toBe('（名簿にない人）');
  });
});

describe('filterHistory', () => {
  const ids = (list: typeof entries) => list.map((entry) => entry.id);

  it('期間でしぼる（今年度は4月から。すべては全部）', () => {
    expect(
      ids(filterHistory(entries, { period: 'fiscal', status: 'all', query: '' }, TODAY)),
    ).toEqual(['p3', 'p2', 'p1', 'p4', 'p5']);
    expect(
      ids(filterHistory(entries, { period: 'month', status: 'all', query: '' }, TODAY)),
    ).toEqual(['p3'].concat([]));
    expect(
      ids(filterHistory(entries, { period: 'all', status: 'all', query: '' }, TODAY)),
    ).toHaveLength(5);
  });

  it('状態でしぼる', () => {
    expect(
      ids(filterHistory(entries, { period: 'all', status: 'open', query: '' }, TODAY)),
    ).toEqual(['p3', 'p2']);
    expect(
      ids(filterHistory(entries, { period: 'all', status: 'canceled', query: '' }, TODAY)),
    ).toEqual(['p4']);
    expect(
      ids(filterHistory(entries, { period: 'all', status: 'done', query: '' }, TODAY)),
    ).toEqual(['p1', 'p5']);
  });

  it('名前の一部でしぼる', () => {
    expect(
      ids(filterHistory(entries, { period: 'all', status: 'all', query: '田中' }, TODAY)),
    ).toEqual(['p2', 'p1', 'p4']);
  });
});

describe('groupByMonth', () => {
  it('月ごとに、件数つきの見出しで分ける', () => {
    expect(groupByMonth(entries).map((group) => group.label)).toEqual([
      '12月（1件）',
      '11月（3件）',
      '6月（1件）',
    ]);
  });
});

describe('personTotals', () => {
  it('取り消した罰は、つけた件数と最大の合計に数えない', () => {
    const mine = entries.filter((entry) => entry.memberId === 'a');
    expect(personTotals(mine)).toEqual({
      count: 2,
      canceled: 1,
      maxTotal: 3,
      paid: 2,
      remaining: 1,
    });
  });
});
