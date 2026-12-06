// 団体メンバーだけの強練（強練）。参加は「はじめから参加」で、来られないときだけ欠席を連絡する
import type { PracticeDate } from './date.ts';
import { SQUAD_SCOPE_LABELS, type PracticeEvent, type SquadScope } from './event.ts';
import { isApprovedMember, type Member, type Role } from './member.ts';
import { invalid, type Validated } from './validation.ts';

/** 欠席の理由の長さの上限 */
export const SQUAD_REASON_MAX_LENGTH = 100;

/** ある日の強練と、見ている本人から見た状態 */
export type SquadDay = {
  /** 行事の id（欠席の連絡の宛先） */
  id: string;
  date: PracticeDate;
  event: PracticeEvent & { squad: SquadScope };
  /** 本人が団体メンバー（その時期の大会の登録メンバー）で、行事の対象にあたる */
  mine: boolean;
  absent: boolean;
  /** 欠席の理由。本人にだけ返す */
  reason: string;
  /** 参加・欠席の一覧（取りまとめ）を見られる人か。一覧の呼び出しのときだけ付く */
  canView?: boolean;
};

/** マスの中に出す短い名前。例「男子強練」「女子強練」「合同強練」 */
export function squadShortLabel(event: Pick<PracticeEvent, 'squad'>): string {
  return `${event.squad === 'both' ? '合同' : SQUAD_SCOPE_LABELS[event.squad ?? 'both']}強練`;
}

/** 画面に出す名前。例「男子強練」「男女合同強練」（時刻の言葉は付けない。時刻は行事の時刻を見る） */
export function squadLabel(event: Pick<PracticeEvent, 'squad'>): string {
  return `${SQUAD_SCOPE_LABELS[event.squad ?? 'both']}強練`;
}

/** 欠席を連絡・取り消せるのは、前日まで。承認はいらない */
export const squadAbsenceOpen = (date: PracticeDate, today: PracticeDate): boolean => today < date;

/** 連絡できる最後の日（前日） */
export function squadAbsenceDeadline(date: PracticeDate): PracticeDate {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return previous.toISOString().slice(0, 10);
}

/** 欠席の理由を確かめる。取り消すときは理由はいらない */
export function validateSquadAbsence(input: {
  absent: unknown;
  reason: unknown;
}): Validated<{ absent: boolean; reason: string }> {
  if (typeof input.absent !== 'boolean') return invalid('欠席の指定が正しくありません。');
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!input.absent) return { ok: true, value: { absent: false, reason: '' } };
  if (!reason) return invalid('欠席の理由を入れてください。');
  if (reason.length > SQUAD_REASON_MAX_LENGTH) {
    return invalid(`理由は${SQUAD_REASON_MAX_LENGTH}文字までで入れてください。`);
  }
  return { ok: true, value: { absent: true, reason } };
}

type WithRole = Pick<Member, 'status' | 'approved'> & { role: Role; isAdmin: boolean };

/**
 * 強練の参加・欠席の一覧を見られる人。男子強練は主将、女子強練は女子副将、男女合同は両方。管理者も見られる
 */
export function canViewSquadAttendance(member: WithRole, scope: SquadScope): boolean {
  if (!isApprovedMember(member)) return false;
  if (member.isAdmin) return true;
  if (member.role === 'captain') return scope === 'male' || scope === 'both';
  if (member.role === 'women_vice_captain') return scope === 'female' || scope === 'both';
  return false;
}

/** 強練の一覧（取りまとめ）の1人ぶん */
export type SquadAttendee = { memberId: string; name: string; absent: boolean; reason: string };

/** 参加・欠席の人数。団体メンバーの人数は、はじめから参加の人を含む */
export function squadCounts(attendees: readonly SquadAttendee[]): {
  joining: number;
  absent: number;
  members: number;
} {
  const absent = attendees.filter((attendee) => attendee.absent).length;
  return { joining: attendees.length - absent, absent, members: attendees.length };
}
