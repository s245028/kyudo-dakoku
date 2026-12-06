// 強練（団体メンバーだけの行事）の欠席の連絡。承認はいらず、前日まで連絡・取り消しができる
import {
  squadAbsenceOpen,
  toPracticeDate,
  validateSquadAbsence,
} from '../../../../packages/core/src/index.ts';
import { requireEnrolledMember, type RequestContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { AppError } from '../errors.ts';
import { stringParam, uuidParam, type Params } from '../params.ts';

/** 自分の欠席を連絡する／取り消す。団体メンバーでない人は連絡できない（参加しないので） */
export async function setSquadAbsence({ sql, userId, now }: RequestContext, params: Params) {
  const id = uuidParam(params, 'id');
  const input = validateSquadAbsence({
    absent: params['absent'],
    reason: params['reason'] === undefined ? '' : stringParam(params, 'reason'),
  });
  if (!input.ok) throw new AppError(input.message);
  await inTransaction(sql, async (tx) => {
    const member = await requireEnrolledMember(tx, userId);
    const [event] = await tx<{ date: string; squad: string }[]>`
      select date::text as date, event_squad as squad from public.exceptions
      where id = ${id} and kind = 'event' and event_squad is not null`;
    if (!event) throw new AppError('その強練が見つかりません。画面を開き直してください。');
    if (!squadAbsenceOpen(event.date, toPracticeDate(now))) {
      throw new AppError('欠席の連絡と取り消しは、前日までです。主将か女子副将に伝えてください。');
    }
    const [mine] = await tx<{ id: string }[]>`
      select id from private.squad_member_ids(${event.date}, ${event.squad}, true) as id
      where id = ${member.id}`;
    if (!mine) throw new AppError('団体メンバーではないので、連絡はいりません。');
    if (input.value.absent) {
      await tx`insert into public.squad_absences (exception_id, member_id, reason, created_at)
        values (${id}, ${member.id}, ${input.value.reason}, ${now})
        on conflict (exception_id, member_id) do update set reason = excluded.reason`;
    } else {
      await tx`delete from public.squad_absences
        where exception_id = ${id} and member_id = ${member.id}`;
    }
  });
  return {};
}
