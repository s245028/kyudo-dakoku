// 出欠タブのカレンダーに重ねる「部の予定」の計算。DB や画面には触れない。
// 自分の出欠（calendar.ts）と部の予定（club-calendar.ts）を、1つのカレンダーに出すための部品
import { weekColumnOf, monthDates, type Month, type WeekStart } from './calendar.ts';
import type { ClubDay, ClubSpan } from './club-calendar.ts';
import { daysBetween, type PracticeDate } from './date.ts';
import type { Gender } from './member.ts';
import {
  selectionResults,
  type ClubRound,
  type Selection,
  type SelectionResult,
  type Tournament,
} from './selection.ts';
import { trainingPeriod } from './training.ts';

/** マスの左下に出す点の種類。行事・強練（自分が入るもの）・休み */
export type ClubDotKind = 'event' | 'squad' | 'rest';

/** マスに出す点は最大3つ */
export const MAX_CLUB_DOTS = 3;

const DOT_ORDER: ClubDotKind[] = ['event', 'squad', 'rest'];

export type ClubDot = { kind: ClubDotKind; label: string };

export type ClubMarks = {
  date: PracticeDate;
  dots: ClubDot[];
  /** その日の行事の名前（日の中の並び順）。マスには点ではなく、名前の頭を札で出す */
  eventNames: string[];
  /** 大会だけは点ではなく、名前の札で出す */
  tournament: string | null;
  /** 大会が何日かにわたるとき、この日の位置（1日だけなら 'single'）。大会がなければ null */
  tournamentSpan: ClubSpan | null;
};

/**
 * 1日の部の予定から、マスに出すものを選ぶ。
 * 出すのは行事・大会・強練・休み。休講・補講と、自分の入らない強練は出さない。
 * 選考期間・強練期間は、マスではなく、マスのうしろの淡い台で出す（`periodBands`）
 */
export function clubMarksOf(day: ClubDay, mySquadLabels: ReadonlySet<string>): ClubMarks {
  const dots: ClubDot[] = [];
  const eventNames: string[] = [];
  let tournament: string | null = null;
  let tournamentSpan: ClubSpan | null = null;
  for (const item of day.items) {
    // 部活なしの行事・大会の日は、休みと同じ点も出す（名前の札・点は今どおり）
    if (item.clubOff) dots.push({ kind: 'rest', label: '部活なし' });
    if (item.kind === 'tournament') {
      if (tournament === null) {
        tournament = item.label;
        tournamentSpan = item.span;
      }
    } else if (item.kind === 'event') {
      dots.push({ kind: 'event', label: item.label });
      eventNames.push(item.label);
    } else if (item.kind === 'squad' && mySquadLabels.has(item.label))
      dots.push({ kind: 'squad', label: item.label });
    else if (item.kind === 'rest') dots.push({ kind: 'rest', label: item.label });
  }
  dots.sort((a, b) => DOT_ORDER.indexOf(a.kind) - DOT_ORDER.indexOf(b.kind));
  return {
    date: day.date,
    dots: dots.slice(0, MAX_CLUB_DOTS),
    eventNames,
    tournament,
    tournamentSpan,
  };
}

/** マスの行事の札に出す、予定名の文字数。ほかの予定の「+1」が付く日は、その分の幅をあけて少なくする */
export const EVENT_TAG_CHARS = 3;
export const EVENT_TAG_CHARS_WITH_MORE = 2;

/**
 * マスの行事の札。1つ目の予定名の頭 `EVENT_TAG_CHARS` 文字（件数が付くときは `EVENT_TAG_CHARS_WITH_MORE` 文字）と、ほかの予定の件数。
 * 予定がなければ null。名前が空の予定は「予定」と出す
 */
export function eventTagOf(names: readonly string[]): { text: string; more: number } | null {
  const [first] = names;
  if (first === undefined) return null;
  const more = names.length - 1;
  const chars = more > 0 ? EVENT_TAG_CHARS_WITH_MORE : EVENT_TAG_CHARS;
  const text = Array.from(first.trim()).slice(0, chars).join('');
  return { text: text === '' ? '予定' : text, more };
}

/** 何日かにわたる札を、1週の中で1本につないで出すための形 */
export type SpanRun = {
  /** この日が、つないだ札の先頭か（1日だけの日・始まりの日・週の最初の日）。先頭でない日は、札を出さず場所だけ空ける */
  head: boolean;
  /** 先頭から数えて、この週の中でつながる日数（先頭の日を含む） */
  length: number;
  /** 前の週から続いている（左の角を四角にする） */
  openLeft: boolean;
  /** 次の週へ続く（右の角を四角にする） */
  openRight: boolean;
};

/**
 * 札のつなぎ方。`col` は週の中の列（0 から 6）、`span` はこの日の位置、
 * `spanAt(k)` は k 日あとの、同じ札の位置（同じ札でなければ null）
 */
export function spanRun(
  col: number,
  span: ClubSpan,
  spanAt: (offset: number) => ClubSpan | null,
): SpanRun {
  const continued = span === 'middle' || span === 'end';
  const head = !continued || col === 0;
  let length = 1;
  let last: ClubSpan = span;
  if (head && span !== 'single' && span !== 'end') {
    for (let k = 1; col + k <= 6; k++) {
      const next = spanAt(k);
      if (next !== 'middle' && next !== 'end') break;
      length++;
      last = next;
      if (next === 'end') break;
    }
  }
  return { head, length, openLeft: continued, openRight: last !== 'single' && last !== 'end' };
}

/** 本人の性別に合う選考（男女の別がある選考か、男女どちらも対象の選考） */
export function selectionsForGender<T extends Pick<Selection, 'gender'>>(
  selections: readonly T[],
  gender: Gender,
): T[] {
  return selections.filter(
    (selection) => selection.gender === 'both' || selection.gender === gender,
  );
}

/** 1週間ぶんの行。月の外の日は null */
export type MonthWeek = (PracticeDate | null)[];

/** 月を週ごとの行に分ける（週の始まりは月曜か日曜）。月の前後の空きは null */
export function monthWeeks(month: Month, weekStart: WeekStart): MonthWeek[] {
  const dates = monthDates(month);
  const first = dates[0];
  if (!first) return [];
  const cells: (PracticeDate | null)[] = [
    ...Array.from({ length: weekColumnOf(first, weekStart) }, () => null),
    ...dates,
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

export type PeriodKind = 'selection' | 'training';

/** 週ごとの、期間の台1枚 */
export type PeriodBand = {
  kind: PeriodKind;
  /** 帯の名前。「選考期間」「強練期間」 */
  name: string;
  /** 期間の日付（`12/1〜12/12` を作るもと） */
  from: PracticeDate;
  to: PracticeDate;
  /** その週の中の列（0 から 6） */
  startCol: number;
  endCol: number;
  /** 前の週・前の月から続いている（左の端を四角にして、ふわっと消す） */
  openLeft: boolean;
  /** 次の週・次の月へ続く */
  openRight: boolean;
  /** 始まりの週だけ、名前と日付を出す。続きの週は名前だけ */
  startsHere: boolean;
};

export type WeekBands = {
  /** 出す帯（最大 `MAX_BANDS_PER_WEEK` 本） */
  bands: PeriodBand[];
  /** 入りきらなかった帯の数（「+1」） */
  more: number;
};

export const MAX_BANDS_PER_WEEK = 2;

export const PERIOD_NAMES: Record<PeriodKind, string> = {
  selection: '選考期間',
  training: '強練期間',
};

type Period = { kind: PeriodKind; from: PracticeDate; to: PracticeDate };

/** 本人が見られる選考から、期間を集める。同じ期間は1本にまとめ、選考期間を先に並べる */
export function periodsOf(selections: readonly Selection[]): Period[] {
  const periods: Period[] = [];
  const seen = new Set<string>();
  const add = (kind: PeriodKind, from: PracticeDate, to: PracticeDate) => {
    const key = `${kind}|${from}|${to}`;
    if (seen.has(key)) return;
    seen.add(key);
    periods.push({ kind, from, to });
  };
  for (const selection of selections) add('selection', selection.from, selection.to);
  for (const selection of selections) {
    const training = trainingPeriod(selection);
    if (training) add('training', training.from, training.to);
  }
  return periods.sort(
    (a, b) =>
      (a.kind === b.kind ? 0 : a.kind === 'selection' ? -1 : 1) || a.from.localeCompare(b.from),
  );
}

/**
 * 月の各週に、帯を何本どこへ出すか。画面ではマスのうしろの淡い台にのせる。
 * 2本まで出し、超えた分は `more` に数える
 */
export function periodBands(
  month: Month,
  weekStart: WeekStart,
  selections: readonly Selection[],
): WeekBands[] {
  const periods = periodsOf(selections);
  return monthWeeks(month, weekStart).map((week, row) => {
    const inMonth = week.flatMap((date, col) => (date ? [{ date, col }] : []));
    const head = inMonth[0];
    const tail = inMonth.at(-1);
    if (!head || !tail) return { bands: [], more: 0 };
    const all: PeriodBand[] = [];
    for (const period of periods) {
      if (period.to < head.date || period.from > tail.date) continue;
      const from = period.from > head.date ? period.from : head.date;
      const to = period.to < tail.date ? period.to : tail.date;
      const start = inMonth.find((cell) => cell.date >= from);
      const end = [...inMonth].reverse().find((cell) => cell.date <= to);
      if (!start || !end) continue;
      all.push({
        kind: period.kind,
        name: PERIOD_NAMES[period.kind],
        from: period.from,
        to: period.to,
        startCol: start.col,
        endCol: end.col,
        openLeft: period.from < head.date,
        openRight: period.to > tail.date,
        // 月の最初の週は、前の月から続く期間でも、名前と日付を出す
        startsHere: period.from >= head.date || row === 0,
      });
    }
    return {
      bands: all.slice(0, MAX_BANDS_PER_WEEK),
      more: Math.max(0, all.length - MAX_BANDS_PER_WEEK),
    };
  });
}

export type NextTournamentState = 'before' | 'today';

export type NextTournament = {
  name: string;
  from: PracticeDate;
  to: PracticeDate;
  /** 大会の最初の日まであと何日。大会の期間中は 0 */
  daysLeft: number;
  /** 大会の期間中（初日から最終日まで）は 'today' */
  state: NextTournamentState;
  /** 強練期間の進み具合。強練期間が決まっていなければ null */
  training: TrainingProgress | null;
};

export type TrainingProgress =
  | { phase: 'before'; from: PracticeDate; to: PracticeDate; daysUntil: number }
  | {
      phase: 'during';
      from: PracticeDate;
      to: PracticeDate;
      /** 何日目か（1 から） */
      day: number;
      total: number;
      /** 0〜1 */
      ratio: number;
    }
  | { phase: 'done'; from: PracticeDate; to: PracticeDate };

/** 強練期間の、今日の進み具合 */
export function trainingProgress(
  period: { from: PracticeDate; to: PracticeDate },
  today: PracticeDate,
): TrainingProgress {
  if (today < period.from)
    return { phase: 'before', ...period, daysUntil: daysBetween(today, period.from) };
  if (today > period.to) return { phase: 'done', ...period };
  const total = daysBetween(period.from, period.to) + 1;
  const day = daysBetween(period.from, today) + 1;
  return { phase: 'during', ...period, day, total, ratio: day / total };
}

/**
 * 今日以降でいちばん近い大会（本人の性別に合う選考のもの）。なければ null。
 * 登録メンバーかどうかは見せない（メンバー発表の前に分からないように）ので、ここでも扱わない
 */
export function nextTournament(
  selections: readonly Selection[],
  today: PracticeDate,
): NextTournament | null {
  let best: { tournament: Tournament; selection: Selection } | null = null;
  for (const selection of selections) {
    for (const tournament of selection.tournaments) {
      if (tournament.to < today) continue;
      if (!best || tournament.from < best.tournament.from) best = { tournament, selection };
    }
  }
  if (!best) return null;
  const { tournament, selection } = best;
  const period = trainingPeriod(selection);
  const started = tournament.from <= today;
  return {
    name: tournament.name,
    from: tournament.from,
    to: tournament.to,
    daysLeft: started ? 0 : daysBetween(today, tournament.from),
    state: started ? 'today' : 'before',
    training: period ? trainingProgress(period, started ? tournament.from : today) : null,
  };
}

/** 選考期間中の、ある日の自分の記録 */
export type SelectionDayRecord = {
  selectionId: string;
  /** その日に選考に数えた射数と中り */
  dayShots: number;
  dayHits: number;
  /** その日までの累計 */
  totalShots: number;
  totalHits: number;
  /** 数える射数（選考の `countShots`） */
  countShots: number;
  /** あと何射（数える射数まで） */
  remainingShots: number;
};

function resultOf(
  selection: Selection,
  memberId: string,
  rounds: readonly ClubRound[],
  today: PracticeDate,
): SelectionResult | undefined {
  return selectionResults(selection, rounds, today).find(
    (result) => result.member.memberId === memberId,
  );
}

/**
 * 選考期間中の終わった日の、自分の記録。
 * 数え方は選考の集計（`selectionResults`）と同じで、「その日まで」と「前の日まで」の差をその日の分にする。
 * 期間の外の日、選考に自分がいない、まだ終わっていない日は null
 */
export function selectionDayRecord(
  selection: Selection,
  memberId: string,
  rounds: readonly ClubRound[],
  date: PracticeDate,
  today: PracticeDate,
): SelectionDayRecord | null {
  if (date < selection.from || date > selection.to || date > today) return null;
  if (!selection.members.some((member) => member.memberId === memberId)) return null;
  const upTo = resultOf(
    selection,
    memberId,
    rounds.filter((round) => round.date <= date),
    today,
  );
  const before = resultOf(
    selection,
    memberId,
    rounds.filter((round) => round.date < date),
    today,
  );
  if (!upTo) return null;
  return {
    selectionId: selection.id,
    dayShots: upTo.shots - (before?.shots ?? 0),
    dayHits: upTo.hits - (before?.hits ?? 0),
    totalShots: upTo.shots,
    totalHits: upTo.hits,
    countShots: selection.countShots,
    remainingShots: upTo.remainingShots,
  };
}

/** ある日が、その選考期間の中か（強練期間は含まない） */
export const inSelectionPeriod = (
  selection: Pick<Selection, 'from' | 'to'>,
  date: PracticeDate,
): boolean => selection.from <= date && date <= selection.to;
