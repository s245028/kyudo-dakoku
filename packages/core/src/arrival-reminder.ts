import { judgeAttendance, lateMinutesOf, type JudgementInput } from './attendance.ts';
import type { Part } from './practice.ts';
import type { Member } from './member.ts';

/** 集合時刻をこの分数より過ぎたら、もう知らせない（夜の処理が止まっていたときに、古い知らせを出さない） */
export const ARRIVAL_REMINDER_WINDOW_MINUTES = 60;

export type ArrivalReminder = { memberId: string; part: Part };

/**
 * 集合時刻を過ぎても、まだ入室の打刻がない人。通知を1回だけ送る相手を決める。
 * 判定は出欠の判定と同じで、「来ていない（連絡なし）」の人だけを選ぶ。
 * 休み・公欠、欠席の連絡がある人、遅刻の連絡がある人、参加しない人は含めない。
 */
export function membersToRemind(
  input: Omit<JudgementInput, 'member' | 'koma'> & {
    members: readonly Member[];
    komaOf: (memberId: string) => JudgementInput['koma'];
  },
): ArrivalReminder[] {
  const { members, komaOf, ...rest } = input;
  const reminders: ArrivalReminder[] = [];
  for (const member of members) {
    const record = judgeAttendance({ ...rest, member, koma: komaOf(member.id) });
    if (record?.result !== 'not_arrived') continue;
    const late = lateMinutesOf(record.date, record.deadline, input.now);
    if (late === 0 || late > ARRIVAL_REMINDER_WINDOW_MINUTES) continue;
    const noticed = input.exceptions.some(
      (exception) =>
        exception.date === input.date &&
        exception.memberId === member.id &&
        (exception.kind === 'late_notice' || exception.kind === 'absent_notice'),
    );
    if (!noticed) reminders.push({ memberId: member.id, part: record.part });
  }
  return reminders;
}
