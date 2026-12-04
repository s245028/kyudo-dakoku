// 役職が入れる連絡と授業のコマ（承認なし）。部員ごとの予定を、連絡の承認にまとめたもの
import { MEMO_MAX_LENGTH } from './admin-input.ts';
import { addDays, daysBetween, isPracticeDate, type PracticeDate } from './date.ts';
import { EXCEPTION_LABELS, type ExceptionKind } from './practice.ts';
import { SCHEDULE_MAX_DAYS } from './schedule.ts';
import { invalid, type Validated } from './validation.ts';

/** 役職が入れられる内容。欠席・遅刻は連絡として、コマは授業の都合として入る */
export const ENTERED_KINDS = [
  'absent_notice',
  'late_notice',
  'no_koma',
  'koma4',
  'koma5',
] as const satisfies readonly ExceptionKind[];
export type EnteredKind = (typeof ENTERED_KINDS)[number];

/** 画面の名前。連絡は「連絡済」を付けず、した内容だけを出す */
export const ENTERED_LABELS: Record<EnteredKind, string> = {
  absent_notice: '欠席',
  late_notice: '遅刻',
  no_koma: EXCEPTION_LABELS.no_koma,
  koma4: EXCEPTION_LABELS.koma4,
  koma5: EXCEPTION_LABELS.koma5,
};

/** 連絡を受けた日時を記録する内容 */
const CONTACT_KINDS: readonly EnteredKind[] = ['absent_notice', 'late_notice'];

export const isEnteredKind = (kind: unknown): kind is EnteredKind =>
  ENTERED_KINDS.some((candidate) => candidate === kind);

/** 一覧での名前。前に入れた部員ごとの休みは「公欠」と出す */
export function enteredLabel(kind: ExceptionKind): string {
  if (isEnteredKind(kind)) return ENTERED_LABELS[kind];
  return kind === 'day_off' ? '公欠' : EXCEPTION_LABELS[kind];
}

export type EnteredInput = {
  memberId: string;
  kind: EnteredKind;
  memo: string;
  /** 欠席・遅刻のときだけ。空なら締め切り内の扱い */
  contactedAt: Date | null;
  /** 入れる日。古い順 */
  dates: PracticeDate[];
};

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** 役職が入れる内容を確かめる。おわりの日が空なら1日だけ */
export function validateEntered(
  input: Readonly<Record<string, unknown>>,
  options: { today: PracticeDate; allowPast: boolean },
): Validated<EnteredInput> {
  const memberId = text(input['memberId']);
  const from = text(input['from']);
  const to = text(input['to']) || from;
  const kind = input['kind'];
  const contacted = text(input['contactedAt']);

  if (!memberId) return invalid('部員を選んでください。');
  if (!isPracticeDate(from) || !isPracticeDate(to)) return invalid('日付を入れてください。');
  if (from > to) return invalid('はじめの日は、おわりの日と同じか前の日にしてください。');
  const days = daysBetween(from, to) + 1;
  if (days > SCHEDULE_MAX_DAYS) return invalid(`期間は${SCHEDULE_MAX_DAYS}日以内にしてください。`);
  if (!isEnteredKind(kind)) return invalid('内容を選んでください。');
  if (!options.allowPast && from < options.today) {
    return invalid('今日より前の分は、主将・副将・管理者が入れます。');
  }
  let contactedAt: Date | null = null;
  if (contacted && CONTACT_KINDS.includes(kind)) {
    contactedAt = new Date(contacted);
    if (Number.isNaN(contactedAt.getTime())) return invalid('連絡日時が正しくありません。');
  }
  return {
    ok: true,
    value: {
      memberId,
      kind,
      memo: text(input['memo']).slice(0, MEMO_MAX_LENGTH),
      contactedAt,
      dates: Array.from({ length: days }, (_, index) => addDays(from, index)),
    },
  };
}

export type EnteredEntry = {
  id: string;
  date: PracticeDate;
  memberId: string;
  kind: ExceptionKind;
  memo: string;
  /** 入れた人の識別（同じ人が入れた分だけをまとめる）。管理者ログインは null */
  enteredBy: string | null;
};

export type EnteredRange = Omit<EnteredEntry, 'id' | 'date'> & {
  from: PracticeDate;
  to: PracticeDate;
  ids: string[];
};

/** 同じ人・内容・理由・入れた人で日が続くものを、1つの期間にまとめる。始まる日の順に返す。 */
export function groupEntered(entries: readonly EnteredEntry[]): EnteredRange[] {
  const ranges: EnteredRange[] = [];
  const open = new Map<string, EnteredRange>();
  for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    const { id, date, ...rest } = entry;
    const key = JSON.stringify([rest.memberId, rest.kind, rest.memo, rest.enteredBy]);
    const range = open.get(key);
    if (range && daysBetween(range.to, date) <= 1) {
      range.to = date;
      range.ids.push(id);
    } else {
      const next = { ...rest, from: date, to: date, ids: [id] };
      open.set(key, next);
      ranges.push(next);
    }
  }
  return ranges;
}
