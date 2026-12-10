// 出欠カレンダー：1か月ぶんのマスに何を出すかを決める。画面では計算しない
import { JUDGEMENT_LABELS, type Judgement } from './attendance.ts';
import { addDays, daysBetween, WEEKDAY_LABELS, weekdayOf, type PracticeDate } from './date.ts';
import type { JoinDay } from './join.ts';
import type { KomaRequestDay } from './koma-request.ts';
import { isRetiredOn, type Member } from './member.ts';
import { NOTICE_DAYS_AHEAD, NOTICE_KIND_LABELS, type NoticeDay } from './notice.ts';
import { squadLabel, squadShortLabel, type SquadDay } from './squad.ts';
import {
  wholeEventOn,
  PART_LABELS,
  resolvePracticePlan,
  type Koma,
  type PracticeException,
  type PracticePlan,
  type PracticeRule,
} from './practice.ts';

/** `2026-12` */
export type Month = string;

export const monthOf = (date: PracticeDate): Month => date.slice(0, 7);

export function addMonths(month: Month, delta: number): Month {
  const index = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** その月の全部の日。1日から月末まで */
export function monthDates(month: Month): PracticeDate[] {
  const first = `${month}-01`;
  const length = daysBetween(first, `${addMonths(month, 1)}-01`);
  return Array.from({ length }, (_, index) => addDays(first, index));
}

/** カレンダーの週の始まり */
export type WeekStart = 'monday' | 'sunday';

export const WEEK_START_LABELS: Record<WeekStart, string> = {
  monday: '月曜はじまり',
  sunday: '日曜はじまり',
};

/** 週の中での列。月曜はじまりなら 0=月曜 … 6=日曜、日曜はじまりなら 0=日曜 … 6=土曜 */
export const weekColumnOf = (date: PracticeDate, start: WeekStart): number =>
  (weekdayOf(date) + (start === 'monday' ? 6 : 0)) % 7;

/** 見出しの曜日を、左から順に。`weekday` は 0=日曜 … 6=土曜 */
export function weekHeaders(start: WeekStart): { label: string; weekday: number }[] {
  const first = start === 'monday' ? 1 : 0;
  return Array.from({ length: 7 }, (_, index) => {
    const weekday = (first + index) % 7;
    return { label: WEEKDAY_LABELS[weekday] ?? '', weekday };
  });
}

/** 今月から、先に何か月まで開けるか。部の予定（大会・期間・休み）は、連絡できる日より先まで見たい */
export const CALENDAR_MONTHS_AHEAD = 12;

/**
 * 開ける月の範囲。前は出欠の記録がある最初の月（記録がなければ今月）、
 * 先は連絡できる最後の日を含む月と、今月から `CALENDAR_MONTHS_AHEAD` か月先のうち、遅いほう。
 */
export function calendarMonthBounds(input: {
  today: PracticeDate;
  firstRecordDate: PracticeDate | null;
}): { first: Month; last: Month } {
  const current = monthOf(input.today);
  const recorded = input.firstRecordDate ? monthOf(input.firstRecordDate) : current;
  return {
    first: recorded < current ? recorded : current,
    last: [
      monthOf(addDays(input.today, NOTICE_DAYS_AHEAD)),
      addMonths(current, CALENDAR_MONTHS_AHEAD),
    ].reduce((later, month) => (month > later ? month : later)),
  };
}

/** マスを塗る色。出席・遅刻・欠席 */
export type CalendarFill = 'present' | 'late' | 'absent';

/** 色だけで分からない人のために、塗ったマスに出す印。出席は、何もない＝ふつうに出た日なので印なし */
export const FILL_MARKS: Record<CalendarFill, string> = {
  present: '',
  late: '△',
  absent: 'ー',
};

/** 連絡の有無や承認の状態を問わず、結果の種類で3つに分ける。対象外・未判定は塗らない */
export function fillOf(result: Judgement): CalendarFill | null {
  switch (result) {
    case 'present':
      return 'present';
    case 'late':
    case 'late_notified':
    case 'late_notice_overdue':
    case 'late_pending':
      return 'late';
    case 'absent_unexcused':
    case 'absent_notified':
    case 'absent_notice_overdue':
    case 'absent_pending':
      return 'absent';
    case 'exempt':
    case 'not_arrived':
    case 'unregistered':
      return null;
  }
}

const LATE_UNNOTIFIED_LABEL = '遅刻（連絡なし）';

/** 日付を開いたときに出す結果。例：`遅刻（連絡なし）・12分` */
export function describeAttendanceResult(result: Judgement, lateMinutes: number | null): string {
  const label = result === 'late' ? LATE_UNNOTIFIED_LABEL : JUDGEMENT_LABELS[result];
  return fillOf(result) === 'late' && lateMinutes ? `${label}・${lateMinutes}分` : label;
}

export type CalendarAttendance = {
  date: PracticeDate;
  /** 手動判定があればその結果 */
  result: Judgement;
  lateMinutes: number | null;
};

export type CalendarPenalty = { date: PracticeDate; reason: string };

/** マスの中の帯。承認待ちは点線、承認済みは実線、却下は赤い枠 */
export type CalendarBand = {
  kind: 'notice' | 'koma' | 'join';
  label: string;
  state: 'pending' | 'approved' | 'rejected';
};

/** 日付を押したときに開くもの */
export type CalendarTap =
  /** 連絡・申請・参加の登録ができる日 */
  | 'edit'
  /** 終わった日の結果と罰 */
  | 'result'
  /** まだ連絡できない練習日 */
  | 'later'
  /** 強練（団体メンバーだけ）だけがある日 */
  | 'squad'
  | null;

/** その日の強練（団体メンバーだけ）。団体メンバーには「参加」か「欠席」、ほかの人には「団体のみ」 */
export type CalendarSquad = {
  label: string;
  /** マスの中に出す短い名前（男子強練） */
  short: string;
  state: 'join' | 'absent' | 'only';
};

export type CalendarDay = {
  date: PracticeDate;
  /** その日の区分と集合時刻。練習がない日は null */
  plan: Pick<PracticePlan, 'part' | 'deadline' | 'event'> | null;
  today: boolean;
  fill: CalendarFill | null;
  penalty: boolean;
  bands: CalendarBand[];
  /** その日の強練（対象ごとに最大3つ）。ふだんの練習のマスの上に重ねて出す */
  squads: CalendarSquad[];
  eventTitle: string | null;
  /** 日付を薄くする日（休み・対象外・まだ連絡できない日など） */
  faded: boolean;
  /** 小さく「休み」と書く日（部全体の休み）。日曜など練習のない曜日は、薄くするだけ */
  restLabel: boolean;
  tap: CalendarTap;
};

export type CalendarInput = {
  today: PracticeDate;
  member: Pick<Member, 'id' | 'status' | 'approved' | 'retiredOn'>;
  rules: readonly PracticeRule[];
  koma: Koma | null;
  /** 表示する月の、本人と全員向けの臨時変更 */
  exceptions: readonly PracticeException[];
  attendance: readonly CalendarAttendance[];
  penalties: readonly CalendarPenalty[];
  /** 今日から連絡できる日までの、今の状態 */
  noticeDays: readonly NoticeDay[];
  komaDays: readonly KomaRequestDay[];
  joinDays: readonly JoinDay[];
  /** 表示する月の、団体メンバーだけの強練。なければ空 */
  squadDays?: readonly SquadDay[];
};

const REJECTED_LABEL = '却下';
const JOIN_BAND: CalendarBand = { kind: 'join', label: '参加', state: 'approved' };

function noticeBand(day: NoticeDay): CalendarBand | null {
  const { notice } = day;
  if (!notice) return null;
  if (notice.state === 'rejected')
    return { kind: 'notice', label: REJECTED_LABEL, state: 'rejected' };
  return {
    kind: 'notice',
    label: NOTICE_KIND_LABELS[notice.kind],
    state: notice.state === 'pending' ? 'pending' : 'approved',
  };
}

function komaBand(day: KomaRequestDay): CalendarBand | null {
  const { request } = day;
  if (!request) return null;
  if (request.state === 'rejected')
    return { kind: 'koma', label: REJECTED_LABEL, state: 'rejected' };
  const part = day.choices.find((choice) => choice.kind === request.kind)?.part;
  return {
    kind: 'koma',
    label: part ? `→${PART_LABELS[part]}` : 'コマ変更',
    state: request.state,
  };
}

function squadOf(day: SquadDay): CalendarSquad {
  return {
    label: squadLabel(day.event),
    short: squadShortLabel(day.event),
    state: !day.mine ? 'only' : day.absent ? 'absent' : 'join',
  };
}

/** カレンダーの1日分。終わった日は結果、これからの日は連絡・申請の帯を出す */
export function buildCalendarDay(input: CalendarInput, date: PracticeDate): CalendarDay {
  const { today, member } = input;
  const plan = resolvePracticePlan({
    date,
    memberId: member.id,
    rules: input.rules,
    koma: input.koma,
    exceptions: input.exceptions,
  });
  const record = input.attendance.find((entry) => entry.date === date);
  // 判定が出るまでは、今日も帯を出す
  const decided = record !== undefined && record.result !== 'not_arrived' && date <= today;
  const fill = decided ? fillOf(record.result) : null;
  const penalty = input.penalties.some((entry) => entry.date === date);
  const eventTitle = wholeEventOn(date, input.exceptions)?.title ?? null;
  const everyoneOff = input.exceptions.some(
    (exception) =>
      exception.date === date && exception.memberId === null && exception.kind === 'day_off',
  );

  const notice = input.noticeDays.find((day) => day.date === date);
  const koma = input.komaDays.find((day) => day.date === date);
  const join = input.joinDays.find((day) => day.date === date);
  const upcoming = date >= today && !decided;
  const bands = upcoming
    ? [
        notice ? noticeBand(notice) : null,
        koma ? komaBand(koma) : null,
        join?.joined ? JOIN_BAND : null,
      ].filter((band): band is CalendarBand => band !== null)
    : [];

  const practiceDay = plan !== null && !plan.exempt && !(isRetiredOn(member, date) && !plan.joined);
  const beyond = date > addDays(today, NOTICE_DAYS_AHEAD) || !member.approved;
  const editable = upcoming && (notice !== undefined || koma !== undefined || join !== undefined);

  let tap: CalendarTap = null;
  if (decided || penalty) tap = 'result';
  if (editable) tap = 'edit';
  else if (upcoming && practiceDay && beyond) tap = 'later';

  const squads = (input.squadDays ?? [])
    .filter((candidate) => candidate.date === date)
    .map(squadOf);
  if (tap === null && squads.length > 0) tap = 'squad';

  // 判定が出た日は、対象外などの塗らない日だけ薄くする。そのほかは、操作できる日だけ濃く出す
  const faded = decided ? fill === null : !editable;

  return {
    date,
    plan: plan && { part: plan.part, deadline: plan.deadline, event: plan.event },
    today: date === today,
    fill,
    penalty,
    bands,
    squads,
    eventTitle,
    faded,
    restLabel: !eventTitle && everyoneOff,
    tap,
  };
}

/** 表示する月の全部の日 */
export function buildCalendarMonth(input: CalendarInput, month: Month): CalendarDay[] {
  return monthDates(month).map((date) => buildCalendarDay(input, date));
}
