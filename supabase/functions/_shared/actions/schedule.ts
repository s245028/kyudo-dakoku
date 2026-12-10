// 部全体の予定（休み・休講補講・行事）と、部員ごとの予定（4役と管理者）。臨時変更の表に記録する
import {
  scheduleMessage,
  SCHEDULE_KINDS,
  toPracticeDate,
  validateEvent,
  validateSchedule,
} from '../../../../packages/core/src/index.ts';
import { requireScheduleEditor, type RequestContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { AppError } from '../errors.ts';
import { allMemberUserIds, notify } from '../push.ts';
import { stringParam, uuidListParam, uuidParam, type Params } from '../params.ts';

export async function addSchedule({ sql, userId, now }: RequestContext, params: Params) {
  const count = await inTransaction(sql, async (tx) => {
    const actor = await requireScheduleEditor(tx, userId);
    const input = validateSchedule(params, {
      today: toPracticeDate(now),
      allowPast: actor.administers,
    });
    if (!input.ok) throw new AppError(input.message);
    const { memberId, kind, memo, dates } = input.value;
    if (memberId !== null) {
      uuidParam(params, 'memberId');
      const [target] = await tx`select 1 from public.members where id = ${memberId}`;
      if (!target) throw new AppError('部員が見つかりません。');
    }
    // 同じ日・人・内容を入れ直したときは、置き換える
    await tx`delete from public.exceptions
      where date in ${tx(dates)} and kind = ${kind} and approval is null
        and member_id is not distinct from ${memberId}::uuid`;
    await tx`insert into public.exceptions ${tx(
      dates.map((date) => ({
        date,
        member_id: memberId,
        kind,
        memo,
        created_by: actor.id,
        created_at: now,
      })),
    )}`;
    return dates.length;
  });
  return { count };
}

/** 行事を入れる。同じ日の行事は置き換える。 */
export async function saveEvent({ sql, userId, now }: RequestContext, params: Params) {
  await inTransaction(sql, async (tx) => {
    const actor = await requireScheduleEditor(tx, userId);
    const input = validateEvent(params, {
      today: toPracticeDate(now),
      allowPast: actor.administers,
    });
    if (!input.ok) throw new AppError(input.message);
    const { date, event } = input.value;
    const squad = event.squad ?? null;
    const row = {
      memo: event.memo,
      event_title: event.title,
      event_deadline: event.deadline,
      event_start_time: event.startTime,
      event_end_time: event.endTime,
      event_shots: event.shots,
      event_squad: squad,
      event_club_practice: event.clubPractice ?? true,
    };
    if (squad) {
      // 団体メンバーだけの行事は、同じ日・同じ対象のものを書き換える（欠席の連絡を残すため、消して入れ直さない）
      const [existing] = await tx<{ id: string }[]>`
        select id from public.exceptions
        where date = ${date} and kind = 'event' and event_squad = ${squad}`;
      if (existing) {
        await tx`update public.exceptions set ${tx(row)} where id = ${existing.id}`;
        return;
      }
    } else {
      await tx`delete from public.exceptions
        where date = ${date} and kind = 'event' and event_squad is null`;
    }
    await tx`insert into public.exceptions ${tx({
      date,
      member_id: null,
      kind: 'event',
      ...row,
      created_by: actor.id,
      created_at: now,
    })}`;
  });
  return {};
}

/**
 * 足した休み・休講・補講を、期間とメモを直して入れ直す。期間でまとめて入れたものは、まとめて直す。
 * 直した先の日に同じ予定があれば、置き換える
 */
export async function editSchedule({ sql, userId, now }: RequestContext, params: Params) {
  const ids = uuidListParam(params, 'ids');
  const today = toPracticeDate(now);
  await inTransaction(sql, async (tx) => {
    const actor = await requireScheduleEditor(tx, userId);
    const old = await tx<{ id: string; date: string; kind: string }[]>`
      select id, date::text as date, kind from public.exceptions
      where id in ${tx(ids)} and kind in ${tx([...SCHEDULE_KINDS])} and approval is null
        and member_id is null
      for update`;
    const kind = old[0]?.kind;
    if (!kind || old.length !== ids.length || old.some((row) => row.kind !== kind)) {
      throw new AppError('予定が見つかりません。');
    }
    if (!actor.administers && old.some((row) => row.date < today)) {
      throw new AppError('今日より前の予定は、主将か管理者が変えます。');
    }
    const input = validateSchedule(
      { from: params['from'], to: params['to'], kind, memo: params['memo'] },
      { today, allowPast: actor.administers },
    );
    if (!input.ok) throw new AppError(input.message);
    const { memo, dates } = input.value;
    await tx`delete from public.exceptions where id in ${tx(ids)}`;
    await tx`delete from public.exceptions
      where date in ${tx(dates)} and kind = ${kind} and approval is null and member_id is null`;
    await tx`insert into public.exceptions ${tx(
      dates.map((date) => ({
        date,
        member_id: null,
        kind,
        memo,
        created_by: actor.id,
        created_at: now,
      })),
    )}`;
  });
  return {};
}

/** 足した行事・強練を直す（日付も変えられる）。強練の対象は変えない */
export async function editEvent({ sql, userId, now }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  const today = toPracticeDate(now);
  await inTransaction(sql, async (tx) => {
    const actor = await requireScheduleEditor(tx, userId);
    const [old] = await tx<{ date: string; squad: string | null; title: string }[]>`
      select date::text as date, event_squad as squad, event_title as title
      from public.exceptions where id = ${id} and kind = 'event' for update`;
    if (!old) throw new AppError('予定が見つかりません。');
    if (!actor.administers && old.date < today) {
      throw new AppError('今日より前の予定は、主将か管理者が変えます。');
    }
    const input = validateEvent(
      {
        ...params,
        participants: old.squad ?? 'all',
        // 強練の名前は、対象で決まる
        title: old.squad ? old.title : params['title'],
      },
      { today, allowPast: actor.administers },
    );
    if (!input.ok) throw new AppError(input.message);
    const { date, event } = input.value;
    const [other] = await tx`
      select 1 from public.exceptions
      where id <> ${id} and date = ${date} and kind = 'event'
        and event_squad is not distinct from ${old.squad}`;
    if (other) throw new AppError('その日には、同じ対象の予定がすでにあります。');
    await tx`update public.exceptions set ${tx({
      date,
      memo: event.memo,
      event_title: event.title,
      event_deadline: event.deadline,
      event_start_time: event.startTime,
      event_end_time: event.endTime,
      event_shots: event.shots,
      event_club_practice: event.clubPractice ?? true,
    })} where id = ${id}`;
  });
  return {};
}

/** まとめて消す。部員が申請したコマ変更と、連絡・参加はここでは消せない。 */
export async function deleteSchedule({ sql, userId, now }: RequestContext, params: Params) {
  const ids = uuidListParam(params, 'ids');
  const today = toPracticeDate(now);
  await inTransaction(sql, async (tx) => {
    const actor = await requireScheduleEditor(tx, userId);
    const rows = await tx<{ date: string }[]>`
      delete from public.exceptions
      where id in ${tx(ids)} and kind in ${tx([...SCHEDULE_KINDS, 'event'])} and approval is null
      returning date::text as date`;
    // 断るときは、消した分も取り消される
    if (!actor.administers && rows.some((row) => row.date < today)) {
      throw new AppError('今日より前の予定は、主将か管理者が変えます。');
    }
  });
  return {};
}

/** 足した予定を、部員全員に通知で知らせる（足した人が、スイッチを入れたときだけ呼ばれる） */
export async function announceSchedule(context: RequestContext, params: Params) {
  const { sql, userId } = context;
  const summary = stringParam(params, 'summary');
  await inTransaction(sql, (tx) => requireScheduleEditor(tx, userId));
  if (summary.trim() === '') throw new AppError('知らせる内容を入れてください。');
  await notify(
    sql,
    await allMemberUserIds(sql, userId),
    scheduleMessage(summary),
    context.sendPush,
  );
  return {};
}
