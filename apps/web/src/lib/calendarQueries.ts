// 出欠カレンダーが読む、本人の1か月ぶんの記録。読めるのは本人と全員向けの分だけ（行単位の権限）
import {
  monthDates,
  type CalendarAttendance,
  type CalendarPenalty,
  type Judgement,
  type Month,
  type PracticeException,
  type SquadAttendee,
  type SquadDay,
  type PracticeEvent,
  type SquadScope,
} from '@kyudo/core';
import { read } from './queries.ts';
import { supabase } from './supabase.ts';

export type MonthRecords = {
  month: Month;
  exceptions: PracticeException[];
  attendance: CalendarAttendance[];
  penalties: CalendarPenalty[];
  /** この月の強練（団体メンバーだけ）。自分が団体メンバーか、欠席を連絡したかを添える */
  squadDays: SquadDay[];
};

type ExceptionRow = Omit<PracticeException, 'contactedAt' | 'event' | 'selfSubmitted'> & {
  contactedAt: string | null;
  createdBy: string | null;
  title: string | null;
  deadline: string | null;
  startTime: string | null;
  endTime: string | null;
  shots: number | null;
  squad: SquadScope | null;
  clubPractice: boolean | null;
};

const EXCEPTION_COLUMNS =
  'date, memberId:member_id, kind, memo, contactedAt:contacted_at, approval, rejectionReason:rejection_reason, createdBy:created_by, title:event_title, deadline:event_deadline, startTime:event_start_time, endTime:event_end_time, shots:event_shots, squad:event_squad, clubPractice:event_club_practice, source';

/** データベースの時刻は秒まであるので、`HH:mm` にそろえる */
const clock = (time: string) => time.slice(0, 5);

function toException(row: ExceptionRow): PracticeException {
  const {
    createdBy,
    title,
    deadline,
    startTime,
    endTime,
    shots,
    squad,
    clubPractice,
    contactedAt,
    ...rest
  } = row;
  const event =
    rest.kind === 'event' && title && (clubPractice === false || (deadline && startTime))
      ? {
          title,
          deadline: deadline ? clock(deadline) : null,
          startTime: startTime ? clock(startTime) : null,
          endTime: endTime ? clock(endTime) : null,
          shots,
          memo: rest.memo,
          squad,
          clubPractice: clubPractice ?? true,
        }
      : null;
  return {
    ...rest,
    contactedAt: contactedAt === null ? null : new Date(contactedAt),
    selfSubmitted: createdBy !== null && createdBy === rest.memberId,
    event,
  };
}

/** 1か月の、本人の出欠・罰と、本人と全員向けの臨時変更（休み・行事など） */
export async function loadMonthRecords(memberId: string, month: Month): Promise<MonthRecords> {
  const dates = monthDates(month);
  const from = dates[0] ?? `${month}-01`;
  const to = dates.at(-1) ?? from;
  const [exceptions, attendance, penalties, squadDays] = await Promise.all([
    read<ExceptionRow[]>(() =>
      supabase()
        .from('exceptions')
        .select(EXCEPTION_COLUMNS)
        .gte('date', from)
        .lte('date', to)
        .or(`member_id.eq.${memberId},member_id.is.null`),
    ),
    read<{ date: string; result: Judgement; lateMinutes: number | null }[]>(() =>
      supabase()
        .from('attendance')
        .select('date:practice_date, result:final_result, lateMinutes:late_minutes')
        .eq('member_id', memberId)
        .gte('practice_date', from)
        .lte('practice_date', to),
    ),
    read<CalendarPenalty[]>(() =>
      supabase()
        .from('penalties')
        .select('date:practice_date, reason')
        .eq('member_id', memberId)
        .is('canceled_at', null)
        .gte('practice_date', from)
        .lte('practice_date', to),
    ),
    loadSquadDays(from, to),
  ]);
  return { month, exceptions: exceptions.map(toException), attendance, penalties, squadDays };
}

/** 出欠の記録がある、いちばん古い日。なければ null */
export async function loadFirstRecordDate(memberId: string): Promise<string | null> {
  const rows = await read<{ date: string }[]>(() =>
    supabase()
      .from('attendance')
      .select('date:practice_date')
      .eq('member_id', memberId)
      .order('practice_date')
      .limit(1),
  );
  return rows[0]?.date ?? null;
}

/** 強練の一覧。団体メンバーの印は、本人についてだけ返る */
export const loadSquadDays = (from: string, to: string) =>
  read<SquadDay[]>(() => supabase().rpc('squad_days', { p_from: from, p_to: to }));

/** 強練の参加・欠席の一覧（取りまとめ）。見られない人には null */
export type SquadAttendance = {
  id: string;
  date: string;
  event: PracticeEvent & { squad: SquadScope };
  members: SquadAttendee[];
};

export const loadSquadAttendance = (id: string) =>
  read<SquadAttendance | null>(() => supabase().rpc('squad_attendance', { p_id: id }));
