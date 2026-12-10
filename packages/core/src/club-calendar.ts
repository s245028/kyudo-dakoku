// 部の予定のカレンダー（出欠タブの「部の予定」）。DB や画面には触れない
import { monthDates, type Month } from './calendar.ts';
import { addDays, daysBetween, type PracticeDate } from './date.ts';
import { SQUAD_SCOPE_LABELS, type PracticeEvent, type SquadScope } from './event.ts';
import { groupSchedule, scheduleLabel, type ScheduleEntry } from './schedule.ts';
import type { Selection } from './selection.ts';
import { trainingPeriod } from './training.ts';

export const CLUB_ITEM_KINDS = [
  'rest',
  'koma',
  'event',
  'squad',
  'tournament',
  'training',
] as const;
export type ClubItemKind = (typeof CLUB_ITEM_KINDS)[number];

export const CLUB_ITEM_LABELS: Record<ClubItemKind, string> = {
  rest: '休み',
  koma: '休講・補講',
  event: '行事',
  squad: '強練',
  tournament: '大会',
  training: '強練の期間',
};

/** 日をまたぐ帯の、その日の位置 */
export type ClubSpan = 'single' | 'start' | 'middle' | 'end';

export type ClubItem = {
  kind: ClubItemKind;
  label: string;
  span: ClubSpan;
  /** 予定の id（取り消すときに使う）。選考から読んだものは空 */
  ids: string[];
  /** 強練の対象 */
  scope?: SquadScope;
  /** 選考の設定から読んだ、見るだけの帯 */
  readOnly: boolean;
  /** 部活なしの行事・大会の日（マスには、休みと同じ点も出す） */
  clubOff?: boolean;
};

export type ClubDay = { date: PracticeDate; items: ClubItem[] };

export type StoredClubEvent = { id: string; date: PracticeDate; event: PracticeEvent };

type ClubSelection = Pick<Selection, 'tournaments' | 'trainingFrom' | 'starters'>;

const spanOf = (date: PracticeDate, from: PracticeDate, to: PracticeDate): ClubSpan =>
  from === to ? 'single' : date === from ? 'start' : date === to ? 'end' : 'middle';

/** 強練の名前。`男子強練`、`男女合同強練` */
export const squadItemLabel = (scope: SquadScope): string => `${SQUAD_SCOPE_LABELS[scope]}強練`;

/** その月の、部全体の予定。休み・休講/補講・行事・強練に、選考の大会の日と強練の期間（見るだけ）を加える */
export function buildClubMonth(input: {
  month: Month;
  /** 部全体の休み・休講・補講（部員ごとの予定は含めない） */
  entries: readonly ScheduleEntry[];
  events: readonly StoredClubEvent[];
  selections: readonly ClubSelection[];
}): ClubDay[] {
  const days = monthDates(input.month);
  const byDate = new Map<PracticeDate, ClubItem[]>(days.map((date) => [date, []]));
  const push = (date: PracticeDate, item: ClubItem) => byDate.get(date)?.push(item);

  for (const range of groupSchedule(input.entries.filter((entry) => entry.memberId === null))) {
    const kind: ClubItemKind = range.kind === 'day_off' ? 'rest' : 'koma';
    for (const date of days) {
      if (date < range.from || date > range.to) continue;
      push(date, {
        kind,
        label: scheduleLabel(range.kind, null),
        span: spanOf(date, range.from, range.to),
        ids: range.ids,
        readOnly: false,
      });
    }
  }
  for (const stored of input.events) {
    const scope = stored.event.squad ?? undefined;
    push(stored.date, {
      kind: scope ? 'squad' : 'event',
      label: scope ? squadItemLabel(scope) : stored.event.title,
      span: 'single',
      ids: [stored.id],
      ...(scope ? { scope } : {}),
      ...(stored.event.clubPractice === false ? { clubOff: true } : {}),
      readOnly: false,
    });
  }
  const seen = new Set<string>();
  for (const selection of input.selections) {
    const period = trainingPeriod(selection);
    for (const date of days) {
      for (const tournament of selection.tournaments) {
        const key = `t|${tournament.name}|${date}`;
        if (date < tournament.from || date > tournament.to || seen.has(key)) continue;
        seen.add(key);
        push(date, {
          kind: 'tournament',
          label: tournament.name,
          span: spanOf(date, tournament.from, tournament.to),
          ids: [],
          readOnly: true,
          ...(tournament.clubPractice === false ? { clubOff: true } : {}),
        });
      }
      const trainingKey = `p|${date}`;
      if (period && date >= period.from && date <= period.to && !seen.has(trainingKey)) {
        seen.add(trainingKey);
        push(date, {
          kind: 'training',
          label: CLUB_ITEM_LABELS.training,
          span: spanOf(date, period.from, period.to),
          ids: [],
          readOnly: true,
        });
      }
    }
  }
  return days.map((date) => ({ date, items: byDate.get(date) ?? [] }));
}

/** 続く日を、1つの期間にまとめる。日付は古い順に */
export function groupConsecutive(
  dates: readonly PracticeDate[],
): { from: PracticeDate; to: PracticeDate }[] {
  const ranges: { from: PracticeDate; to: PracticeDate }[] = [];
  for (const date of [...new Set(dates)].sort()) {
    const last = ranges.at(-1);
    if (last && daysBetween(last.to, date) === 1) last.to = date;
    else ranges.push({ from: date, to: date });
  }
  return ranges;
}

/** ある曜日の日を、`from` から `to` まで集める（「毎週日曜を選ぶ」） */
export function datesOnWeekday(
  from: PracticeDate,
  to: PracticeDate,
  weekday: number,
): PracticeDate[] {
  const dates: PracticeDate[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === weekday) dates.push(date);
  }
  return dates;
}

export type SquadAdditionCheck = {
  /** すでに同じ対象の強練がある日（足せない） */
  blocked: PracticeDate[];
  /** 全員の行事がある日。足せるが、時間が重なるかもしれない */
  withEvent: { date: PracticeDate; title: string }[];
  /** 全員が休みの日。足せる（団体メンバーだけの練習日になる） */
  onRest: PracticeDate[];
};

/** 強練を足す前の確認。1日1件（対象ごと）の決まりと、同じ日にある行事・休みを知らせる */
export function checkSquadAdditions(input: {
  dates: readonly PracticeDate[];
  scope: SquadScope;
  events: readonly StoredClubEvent[];
  entries: readonly ScheduleEntry[];
}): SquadAdditionCheck {
  const dates = new Set(input.dates);
  const blocked = input.events
    .filter((stored) => dates.has(stored.date) && stored.event.squad === input.scope)
    .map((stored) => stored.date);
  const withEvent = input.events
    .filter((stored) => dates.has(stored.date) && !stored.event.squad)
    .map((stored) => ({ date: stored.date, title: stored.event.title }));
  const onRest = input.entries
    .filter((entry) => entry.memberId === null && entry.kind === 'day_off' && dates.has(entry.date))
    .map((entry) => entry.date);
  return {
    blocked: [...new Set(blocked)].sort(),
    withEvent: withEvent.sort((a, b) => a.date.localeCompare(b.date)),
    onRest: [...new Set(onRest)].sort(),
  };
}

const WEEKDAY_OF = (date: PracticeDate) => new Date(`${date}T00:00:00Z`).getUTCDay();

const sameTimes = (a: PracticeEvent, b: PracticeEvent) =>
  a.deadline === b.deadline &&
  a.startTime === b.startTime &&
  a.endTime === b.endTime &&
  a.shots === b.shots;

/**
 * 「これ以降すべて」。同じ対象・同じ曜日・同じ時間の強練のうち、その日とそれ以降のもの。
 * まとめて足した毎週の強練を、続きごと変える・取り消すために使う
 */
export function squadSeries(
  events: readonly StoredClubEvent[],
  target: StoredClubEvent,
): StoredClubEvent[] {
  if (!target.event.squad) return [target];
  return events
    .filter(
      (stored) =>
        stored.event.squad === target.event.squad &&
        stored.date >= target.date &&
        WEEKDAY_OF(stored.date) === WEEKDAY_OF(target.date) &&
        sameTimes(stored.event, target.event),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}
