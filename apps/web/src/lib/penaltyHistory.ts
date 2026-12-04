// 副務の「罰の管理」の履歴。終わった罰も含めて、読み込んだ記録から一覧と1人ぶんのまとめを作る
import {
  buildPenaltyHistory,
  matchesMember,
  presetPeriod,
  toPracticeDate,
  type Grade,
  type PenaltyHistory,
  type PracticeDate,
} from '@kyudo/core';
import type { PenaltyRow, TaskRow } from './penaltyQueries.ts';

/** 履歴の1件。罰1件とその流れ */
export type HistoryEntry = {
  id: string;
  memberId: string;
  name: string;
  grade: Grade | null;
  date: PracticeDate;
  reason: string;
  memo: string;
  baseCount: number;
  history: PenaltyHistory;
};

export type HistoryPerson = { id: string; name: string; grade: Grade };

/** 日時を、日本時間の日付にする */
const dayOf = (instant: string | null): PracticeDate | null =>
  instant ? toPracticeDate(new Date(instant)) : null;

/** 読み込んだ罰・やること・名簿から、履歴の一覧を作る。新しい順 */
export function buildHistoryEntries(input: {
  penalties: readonly PenaltyRow[];
  tasks: readonly TaskRow[];
  people: readonly HistoryPerson[];
  today: PracticeDate;
  doublingDays: number;
}): HistoryEntry[] {
  const person = new Map(input.people.map((entry) => [entry.id, entry]));
  const nameOf = (id: string | null) => (id ? (person.get(id)?.name ?? null) : null);
  const tasksOf = new Map<string, TaskRow[]>();
  for (const task of input.tasks) {
    const list = tasksOf.get(task.penalty_id);
    if (list) list.push(task);
    else tasksOf.set(task.penalty_id, [task]);
  }
  const entries = input.penalties.map((row): HistoryEntry => {
    const owner = person.get(row.member_id);
    const history = buildPenaltyHistory(
      {
        id: row.id,
        memberId: row.member_id,
        date: row.practice_date,
        reason: row.reason,
        memo: row.memo,
        baseCount: row.base_count,
        countedFrom: row.counted_from,
        automatic: row.auto_key !== null,
        createdBy: nameOf(row.created_by),
        canceledOn: dayOf(row.canceled_at),
        canceledBy: nameOf(row.canceled_by),
        tasks: (tasksOf.get(row.id) ?? []).map((task) => ({
          content: task.content,
          assignedOn: dayOf(task.assigned_at) ?? row.practice_date,
          assignedBy: nameOf(task.assigned_by),
          doneOn: dayOf(task.done_at),
          doneBy: nameOf(task.done_by),
        })),
      },
      input.today,
      input.doublingDays,
    );
    return {
      id: row.id,
      memberId: row.member_id,
      name: owner?.name ?? '（名簿にない人）',
      grade: owner?.grade ?? null,
      date: row.practice_date,
      reason: row.reason,
      memo: row.memo,
      baseCount: row.base_count,
      history,
    };
  });
  return newestFirst(entries);
}

/** 罰になった日の新しい順。同じ日は id の順 */
export function newestFirst(entries: readonly HistoryEntry[]): HistoryEntry[] {
  return entries.toSorted((a, b) =>
    a.date > b.date ? -1 : a.date < b.date ? 1 : a.id < b.id ? -1 : 1,
  );
}

export const HISTORY_PERIODS = { fiscal: '今年度', month: '今月', all: 'すべて' } as const;
export type HistoryPeriod = keyof typeof HISTORY_PERIODS;

export const HISTORY_STATUSES = {
  all: '全部',
  open: '残り',
  done: '消化済み',
  canceled: '取り消し',
} as const;
export type HistoryStatus = keyof typeof HISTORY_STATUSES;

/** 罰になった日が、期間に入るか。「すべて」は常に入る */
export function inHistoryPeriod(date: PracticeDate, period: HistoryPeriod, today: PracticeDate) {
  if (period === 'all') return true;
  const range = presetPeriod(period === 'month' ? 'this_month' : 'fiscal_year', today);
  return date >= range.from && date <= range.to;
}

/** 期間・状態・名前でしぼる。並びは渡された順を保つ */
export function filterHistory(
  entries: readonly HistoryEntry[],
  filter: { period: HistoryPeriod; status: HistoryStatus; query: string },
  today: PracticeDate,
): HistoryEntry[] {
  return entries.filter(
    (entry) =>
      inHistoryPeriod(entry.date, filter.period, today) &&
      (filter.status === 'all' || entry.history.status === filter.status) &&
      matchesMember({ name: entry.name }, filter.query),
  );
}

/** 月ごとに分ける（「12月（6件）」）。並びは渡された順を保つ */
export function groupByMonth(
  entries: readonly HistoryEntry[],
): { month: string; label: string; entries: HistoryEntry[] }[] {
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    const list = groups.get(month);
    if (list) list.push(entry);
    else groups.set(month, [entry]);
  }
  return [...groups].map(([month, list]) => ({
    month,
    label: `${Number(month.slice(5, 7))}月（${list.length}件）`,
    entries: list,
  }));
}

/** 1人の、期間内の罰のまとめ。取り消した罰は「つけた」「最大の合計」に数えない */
export function personTotals(entries: readonly HistoryEntry[]) {
  const live = entries.filter((entry) => entry.history.status !== 'canceled');
  return {
    count: live.length,
    canceled: entries.length - live.length,
    maxTotal: live.reduce((sum, entry) => sum + entry.history.maxCount, 0),
    paid: live.reduce((sum, entry) => sum + entry.history.paid, 0),
    remaining: live.reduce((sum, entry) => sum + entry.history.remaining, 0),
  };
}

/** 「1個→4個」。倍になっていなければ「1個」 */
export const countText = (entry: HistoryEntry) =>
  entry.history.maxCount > entry.baseCount
    ? `${entry.baseCount}個→${entry.history.maxCount}個`
    : `${entry.baseCount}個`;
