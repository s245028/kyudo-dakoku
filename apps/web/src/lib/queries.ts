// 主将・副将・副務が表を直接読む。読めるかどうかは、データベースの行単位の権限が決める。
import {
  NOTICE_KINDS,
  SCHEDULE_KINDS,
  type EditableSettings,
  type Gender,
  type Grade,
  type Judgement,
  type ManualJudgement,
  type MemberStatus,
  type PenaltyType,
  type PracticeEvent,
  type PracticeException,
  type PracticeRule,
  type Role,
  type ScheduleEntry,
} from '@kyudo/core';
import { ApiError, OFFLINE_MESSAGE } from './api.ts';
import { readEveryRow } from './exportQueries.ts';
import { ensureSession, supabase } from './supabase.ts';

export type RosterEntry = {
  id: string;
  studentNo: string;
  name: string;
  /** 苗字・名前と、それぞれのふりがな（ひらがな）。入れていなければ null */
  familyName: string | null;
  givenName: string | null;
  familyKana: string | null;
  givenKana: string | null;
  grade: Grade;
  gender: Gender;
  status: MemberStatus;
  role: Role;
  isAdmin: boolean;
  approved: boolean;
  retiredOn: string | null;
  linked: boolean;
};

/** 承認済みの部員なら読める、名前と区別の内容 */
export type DirectoryEntry = Pick<RosterEntry, 'id' | 'name' | 'grade' | 'gender' | 'status'> & {
  /** 「苗字のふりがな 名前のふりがな」（ひらがな）。どちらかが未入力なら null */
  nameKana: string | null;
};

export type StoredException = Omit<PracticeException, 'contactedAt' | 'basePlan'> & {
  id: string;
  contactedAt: string | null;
  /** コマ変更を申請したときの、変更前の集合時刻 */
  baseDeadline: string | null;
  /** 入れた人（部員の id）。管理者ログインは null */
  enteredBy: string | null;
};

const EXCEPTION_COLUMNS =
  'id, date, memberId:member_id, kind, memo, contactedAt:contacted_at, approval, rejectionReason:rejection_reason, createdBy:created_by, baseDeadline:base_deadline';

type ExceptionReply = Omit<StoredException, 'selfSubmitted' | 'enteredBy'> & {
  createdBy: string | null;
};

const toStoredException = ({ createdBy, ...exception }: ExceptionReply): StoredException => ({
  ...exception,
  enteredBy: createdBy,
  selfSubmitted: createdBy !== null && createdBy === exception.memberId,
});

export type AttendanceEntry = {
  memberId: string;
  deadline: string;
  firstIn: string | null;
  lastOut: string | null;
  autoResult: Judgement;
  manualResult: ManualJudgement | null;
  manualReason: string;
  finalResult: Judgement;
  note: string;
};

export type StoredRule = PracticeRule & { id: string };

type Reply = { data: unknown; error: unknown };

export async function read<T>(query: () => PromiseLike<Reply>): Promise<T> {
  await ensureSession();
  const { data, error } = await query();
  if (error) throw new ApiError(OFFLINE_MESSAGE);
  return data as T;
}

export const loadRoster = () =>
  read<RosterEntry[]>(() =>
    supabase()
      .from('members')
      .select(
        'id, studentNo:student_no, name, familyName:family_name, givenName:given_name, familyKana:family_kana, givenKana:given_kana, grade, gender, status, role, isAdmin:is_admin, approved, retiredOn:retired_on, linked',
      )
      .order('student_no'),
  );

export const loadDirectory = () => read<DirectoryEntry[]>(() => supabase().rpc('member_directory'));

export const loadPenaltyTypes = () =>
  read<PenaltyType[]>(() =>
    supabase()
      .from('penalty_types')
      .select('reason, baseCount:base_count, assignedBy:assigned_by, description')
      .order('assigned_by')
      .order('reason'),
  );

/** 割り当てたやること（新しい順）。入力候補に使う */
export async function loadRecentTaskContents(): Promise<string[]> {
  const rows = await read<{ content: string }[]>(() =>
    supabase()
      .from('penalty_tasks')
      .select('content')
      .order('assigned_at', { ascending: false })
      .limit(200),
  );
  return rows.map((row) => row.content);
}

/** 役職の側が入れた予定。部全体か部員ごとの、`since` 以降のもの */
/** 部全体の予定（全員の休み・休講・補講）。部員ごとの予定は、連絡の承認で読む */
export const loadSchedule = (since: string) =>
  readEveryRow<ScheduleEntry>(
    'exceptions',
    'id, date, memberId:member_id, kind, memo',
    ['date', 'id'],
    (query) =>
      query
        .in('kind', [...SCHEDULE_KINDS])
        .is('approval', null)
        .is('member_id', null)
        // システムが入れた行（大会の日の「部活なし」など）は、休みとしては出さない
        .is('source', null)
        .gte('date', since),
  );

export type StoredEvent = { id: string; date: string; event: PracticeEvent };

type EventRow = PracticeEvent & { id: string; date: string };

/** `since` 以降の行事。古い順 */
export async function loadEvents(since: string): Promise<StoredEvent[]> {
  const rows = await read<EventRow[]>(() =>
    supabase()
      .from('exceptions')
      .select(
        'id, date, memo, title:event_title, deadline:event_deadline, startTime:event_start_time, endTime:event_end_time, shots:event_shots, squad:event_squad, clubPractice:event_club_practice',
      )
      .eq('kind', 'event')
      .gte('date', since)
      .order('date'),
  );
  // データベースの時刻は秒まであるので、`HH:mm` にそろえる
  return rows.map(({ id, date, ...event }) => ({
    id,
    date,
    event: {
      ...event,
      deadline: event.deadline?.slice(0, 5) ?? null,
      startTime: event.startTime?.slice(0, 5) ?? null,
      endTime: event.endTime?.slice(0, 5) ?? null,
      clubPractice: event.clubPractice ?? true,
    },
  }));
}

/** 今日以降の、引退した人の参加の登録 */
export async function loadJoins(since: string): Promise<StoredException[]> {
  const rows = await read<ExceptionReply[]>(() =>
    supabase()
      .from('exceptions')
      .select(EXCEPTION_COLUMNS)
      .eq('kind', 'join')
      .gte('date', since)
      .order('date')
      .order('created_at'),
  );
  return rows.map(toStoredException);
}

export async function loadExceptionsOn(date: string): Promise<StoredException[]> {
  const rows = await read<ExceptionReply[]>(() =>
    supabase().from('exceptions').select(EXCEPTION_COLUMNS).eq('date', date),
  );
  return rows.map(toStoredException);
}

/**
 * 部員の欠席・遅刻の連絡とコマ変更の申請、役職が入れた連絡・授業のコマ・前の部員ごとの公欠。
 * 指定した日以降のものと、それより前の承認待ち。
 */
export async function loadNotices(since: string): Promise<StoredException[]> {
  const rows = await read<ExceptionReply[]>(() =>
    supabase()
      .from('exceptions')
      .select(EXCEPTION_COLUMNS)
      // 強練の期間に自動で入れた変更（登録メンバーを後半にする）は、人が入れた連絡ではない
      .is('source', null)
      .or(
        `kind.in.(${NOTICE_KINDS.join(',')}),approval.not.is.null,and(kind.in.(no_koma,koma4,koma5,day_off),member_id.not.is.null)`,
      )
      .or(`approval.eq.pending,date.gte.${since}`)
      .order('date')
      .order('created_at'),
  );
  return rows.map(toStoredException);
}

export const loadAttendance = (date: string) =>
  read<AttendanceEntry[]>(() =>
    supabase()
      .from('attendance')
      .select(
        'memberId:member_id, deadline, firstIn:first_in, lastOut:last_out, autoResult:auto_result, manualResult:manual_result, manualReason:manual_reason, finalResult:final_result, note',
      )
      .eq('practice_date', date)
      .order('deadline'),
  );

export async function loadSettings(): Promise<EditableSettings> {
  const rows = await read<{ key: string; value: unknown }[]>(() =>
    supabase().from('settings').select('key, value').neq('key', 'entranceQr'),
  );
  return Object.fromEntries(rows.map((row) => [row.key, row.value])) as EditableSettings;
}

export async function loadRules(): Promise<StoredRule[]> {
  const rows = await read<StoredRule[]>(() =>
    supabase()
      .from('practice_rules')
      .select('id, weekday, condition, part, deadline, startTime:start_time, endTime:end_time')
      .order('weekday')
      .order('deadline'),
  );
  // データベースの時刻は秒まであるので、`HH:mm` にそろえる
  return rows.map((rule) => ({
    ...rule,
    deadline: rule.deadline.slice(0, 5),
    startTime: rule.startTime.slice(0, 5),
    endTime: rule.endTime?.slice(0, 5) ?? null,
  }));
}

export type NightlyRun = { date: string; ranAt: string; checkedOut: number; judged: number };

export async function loadLastNightlyRun(): Promise<NightlyRun | null> {
  const rows = await read<NightlyRun[]>(() =>
    supabase()
      .from('nightly_runs')
      .select('date:practice_date, ranAt:ran_at, checkedOut:checked_out, judged')
      .order('practice_date', { ascending: false })
      .limit(1),
  );
  return rows[0] ?? null;
}

export async function loadLastPromotionYear(): Promise<number | null> {
  const rows = await read<{ year: number }[]>(() =>
    supabase()
      .from('grade_promotions')
      .select('year:fiscal_year')
      .order('fiscal_year', { ascending: false })
      .limit(1),
  );
  return rows[0]?.year ?? null;
}

/** 指定した日に、部員から出ている欠席・遅刻の連絡と申請の数。数えられなければ null */
export async function loadNoticeCount(dates: readonly string[]): Promise<number | null> {
  try {
    await ensureSession();
    const { count, error } = await supabase()
      .from('exceptions')
      .select('id', { count: 'exact', head: true })
      .in('date', [...dates])
      .in('kind', [...NOTICE_KINDS])
      .not('member_id', 'is', null);
    return error ? null : (count ?? 0);
  } catch {
    return null;
  }
}
