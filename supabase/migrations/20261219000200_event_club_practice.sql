-- 行事に「この日の部活があるか」を持たせる。
-- あり（true、または null＝これまでの行事）：行事の集合時刻で、参加する人を判定する。
-- なし（false）：その日の練習はない。全員の休みと同じで、判定・罰・遅刻前の通知・立ち順がない（打刻はできる）。集合・開始の時刻は持たない。
-- 団体メンバーだけの行事（強練、event_squad あり）は、いつも「あり」。
alter table public.exceptions add column event_club_practice boolean;

alter table public.exceptions drop constraint exceptions_event_fields;
alter table public.exceptions add constraint exceptions_event_fields check (
  case
    when kind = 'event' then
      event_title is not null
      and (event_club_practice is distinct from false or event_squad is null)
      and (
        event_club_practice is false
        or (event_deadline is not null and event_start_time is not null)
      )
      and (
        event_club_practice is distinct from false
        or num_nonnulls(event_deadline, event_start_time, event_end_time, event_shots) = 0
      )
    else
      num_nonnulls(
        event_title, event_deadline, event_start_time, event_end_time, event_shots, event_squad,
        event_club_practice
      ) = 0
  end
);

-- 行事の内容を、アプリと同じ形にする（clubPractice を足す。null は「あり」）
create or replace function private.event_of(exception public.exceptions) returns jsonb
language sql immutable set search_path = '' as $$
  select case when exception.kind = 'event' then jsonb_build_object(
    'title', exception.event_title,
    'deadline', to_char(exception.event_deadline, 'HH24:MI'),
    'startTime', to_char(exception.event_start_time, 'HH24:MI'),
    'endTime', to_char(exception.event_end_time, 'HH24:MI'),
    'shots', exception.event_shots,
    'memo', exception.memo,
    'squad', exception.event_squad,
    'clubPractice', coalesce(exception.event_club_practice, true)
  ) end
$$;
