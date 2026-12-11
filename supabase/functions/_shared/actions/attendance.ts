// 臨時変更と出欠一覧の操作（主将と副将。連絡とコマを入れるのは主務も）
import {
  isJudgedDate,
  isPracticeDate,
  judgeNotStartedMessage,
  toPracticeDate,
  isEnteredKind,
  validateEntered,
  validateException,
  validateManualJudgement,
  type Judgement,
} from '../../../../packages/core/src/index.ts';
import { requireDailyDuty, requireNoticeEntry, type RequestContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { AppError } from '../errors.ts';
import { judgeDate, syncAutoPenalties } from '../judge.ts';
import { stringParam, uuidListParam, uuidParam, type Params } from '../params.ts';
import { notifyPenaltyWaiting } from '../push.ts';
import { loadSettings } from '../store.ts';

/**
 * 役職が入れる連絡と授業のコマ（承認なし）を、期間の日数ぶん入れる。同じ日・人・内容を入れ直したときは置き換える。
 * 部員が自分で出した連絡・申請がある日は、そのままにして入れない。
 * 引退した人の参加（OB・OG）は、これまでどおり1日ずつ入れる。
 */
export async function addException({ sql, userId, now }: RequestContext, params: Params) {
  // 引退した人の参加や、全員の休みなど、役職が入れる内容でないものは、1日ずつ入れる
  if (!isEnteredKind(params['kind'])) return addSingle({ sql, userId, now }, params);

  const count = await inTransaction(sql, async (tx) => {
    const actor = await requireNoticeEntry(tx, userId);
    const input = validateEntered(params, {
      today: toPracticeDate(now),
      allowPast: actor.runsDaily,
    });
    if (!input.ok) throw new AppError(input.message);
    const { memberId, kind, memo, contactedAt, dates } = input.value;
    uuidParam(params, 'memberId');
    const [target] = await tx`select 1 from public.members where id = ${memberId}`;
    if (!target) throw new AppError('部員が見つかりません。');

    // 役職が入れた分は置き換える。部員が自分で出した分（承認の対象か、連絡遅れ）は残す
    await tx`delete from public.exceptions
      where date in ${tx(dates)} and member_id = ${memberId} and kind = ${kind}
        and approval is null and created_by is distinct from member_id`;
    const own = await tx<{ date: string }[]>`
      select date::text from public.exceptions
      where date in ${tx(dates)} and member_id = ${memberId} and kind = ${kind}`;
    const taken = new Set(own.map((row) => row.date));
    const free = dates.filter((date) => !taken.has(date));
    if (free.length === 0) {
      throw new AppError(
        'この期間は、本人がすでに連絡を出しています。連絡の承認で確かめてください。',
      );
    }
    await tx`insert into public.exceptions ${tx(
      free.map((date) => ({
        date,
        member_id: memberId,
        kind,
        memo,
        contacted_at: contactedAt,
        created_by: actor.id,
        created_at: now,
      })),
    )}`;
    return { entered: free.length, skipped: dates.length - free.length };
  });
  return count;
}

/** 引退した人の参加（OB・OG）など、期間でない臨時変更を1日入れる。同じ日の参加がすでにあれば何もしない。 */
async function addSingle({ sql, userId, now }: RequestContext, params: Params) {
  const input = validateException(params);
  if (!input.ok) throw new AppError(input.message);
  const { date, memberId, kind, memo, contactedAt } = input.value;
  if (memberId !== null) uuidParam(params, 'memberId');

  await inTransaction(sql, async (tx) => {
    const actor = await requireDailyDuty(tx, userId);
    if (memberId !== null) {
      const [target] = await tx`select 1 from public.members where id = ${memberId}`;
      if (!target) throw new AppError('部員が見つかりません。');
    }
    await tx`insert into public.exceptions ${tx({
      date,
      member_id: memberId,
      kind,
      memo,
      contacted_at: contactedAt,
      created_by: actor.id,
      created_at: now,
    })} on conflict (date, member_id) where kind = 'join' do nothing`;
  });
  return {};
}

export async function deleteException({ sql, userId }: RequestContext, params: Params) {
  const id = uuidParam(params, 'exceptionId');
  await inTransaction(sql, async (tx) => {
    await requireDailyDuty(tx, userId);
    await tx`delete from public.exceptions where id = ${id}`;
  });
  return {};
}

/** 期間でまとめて入れた連絡・コマを、まとめて消す。 */
export async function deleteExceptions({ sql, userId }: RequestContext, params: Params) {
  const ids = uuidListParam(params, 'exceptionIds');
  await inTransaction(sql, async (tx) => {
    await requireDailyDuty(tx, userId);
    // システムが入れた行（強練・大会の日）は、人が消さない
    await tx`delete from public.exceptions where id in ${tx(ids)} and source is null`;
  });
  return {};
}

/** 指定した日の出欠を判定し直す。 */
export async function rejudge(context: RequestContext, params: Params) {
  const { sql, userId, now } = context;
  const date = stringParam(params, 'date');
  if (!isPracticeDate(date)) throw new AppError('日付が正しくありません。');
  if (date > toPracticeDate(now)) throw new AppError('先の日付は判定できません。');

  const { judged, addedPenalties } = await inTransaction(sql, async (tx) => {
    await requireDailyDuty(tx, userId);
    // 判定を始める日より前は、何も起きないのではなく、いつから始まるかを知らせる
    const { judgeStartDate } = await loadSettings(tx);
    if (!isJudgedDate(date, judgeStartDate))
      throw new AppError(judgeNotStartedMessage(judgeStartDate));
    return judgeDate(tx, { date, now, memberIds: null });
  });
  if (addedPenalties > 0) await notifyPenaltyWaiting(context);
  return { count: judged };
}

/**
 * 今日の出欠一覧を、今の状態にする。画面を開いたときに呼ぶ。罰は打刻と夜の処理でつけるので、
 * ここでは変えない。夜の処理のあとは、罰と食い違わないように何もしない。
 */
export async function refreshAttendance({ sql, userId, now }: RequestContext) {
  const date = toPracticeDate(now);
  await inTransaction(sql, async (tx) => {
    await requireDailyDuty(tx, userId);
    const [done] = await tx`select 1 from public.nightly_runs where practice_date = ${date}`;
    if (!done) await judgeDate(tx, { date, now, memberIds: null, keepPenalties: true });
  });
  return {};
}

/**
 * 手動判定で上書きする。自動判定は計算し直さず、最終判定に合わせて自動の罰だけを直す。
 * 過去の日を、今のコマ表で判定し直してしまわないため。
 */
export async function setManualJudgement(context: RequestContext, params: Params) {
  const { sql, userId, now } = context;
  const date = stringParam(params, 'date');
  if (!isPracticeDate(date)) throw new AppError('日付が正しくありません。');
  const memberId = uuidParam(params, 'memberId');
  const input = validateManualJudgement(params);
  if (!input.ok) throw new AppError(input.message);
  const { judgement, reason } = input.value;

  const added = await inTransaction(sql, async (tx) => {
    await requireDailyDuty(tx, userId);
    const { judgeStartDate } = await loadSettings(tx);
    if (!isJudgedDate(date, judgeStartDate))
      throw new AppError(judgeNotStartedMessage(judgeStartDate));
    await tx`select 1 from public.members where id = ${memberId} for update`;
    const [row] = await tx<{ result: Judgement }[]>`
      update public.attendance
      set manual_result = ${judgement}, manual_reason = ${reason}, updated_at = ${now}
      where practice_date = ${date} and member_id = ${memberId}
      returning final_result as result`;
    if (!row) throw new AppError('出欠一覧にありません。先にこの日の出欠を計算し直してください。');
    return syncAutoPenalties(tx, date, [{ memberId, result: row.result }]);
  });
  if (added > 0) await notifyPenaltyWaiting(context);
  return {};
}
