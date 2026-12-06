-- 強化練習（強練）：団体メンバーだけの行事。その日の練習は置き換えず、同じ日に2つある形になる。
-- 参加は「はじめから参加」で、来られない人だけが前日までに欠席を連絡する（承認なし・罰なし）。

-- 強化練習の期間の最終日（最後の大会の最終日）。団体メンバーを日付から決めるのに使う
alter table public.selections add column training_to date;
update public.selections set training_to = (
  select max((t ->> 'to')::date) from jsonb_array_elements(tournaments) as t
) where training_from is not null;

alter table public.exceptions
  add column event_squad text check (event_squad in ('male', 'female', 'both'));

alter table public.exceptions drop constraint exceptions_event_fields;
alter table public.exceptions add constraint exceptions_event_fields check (
  case
    when kind = 'event' then
      event_title is not null and event_deadline is not null and event_start_time is not null
    else
      num_nonnulls(
        event_title, event_deadline, event_start_time, event_end_time, event_shots, event_squad
      ) = 0
  end
);
-- 全員の行事は1日1件（練習を置き換える）。団体メンバーだけの行事は、対象（男子・女子・男女合同）ごとに1日1件で、
-- それとは別に持てる（1日に最大3件）
drop index public.exceptions_event_once;
create unique index exceptions_event_once on public.exceptions (date)
  where kind = 'event' and event_squad is null;
create unique index exceptions_squad_once on public.exceptions (date, event_squad)
  where kind = 'event' and event_squad is not null;

create or replace function private.event_of(exception public.exceptions) returns jsonb
language sql immutable set search_path = '' as $$
  select case when exception.kind = 'event' then jsonb_build_object(
    'title', exception.event_title,
    'deadline', to_char(exception.event_deadline, 'HH24:MI'),
    'startTime', to_char(exception.event_start_time, 'HH24:MI'),
    'endTime', to_char(exception.event_end_time, 'HH24:MI'),
    'shots', exception.event_shots,
    'memo', exception.memo,
    'squad', exception.event_squad
  ) end
$$;

-- 欠席の連絡。書き込みは Edge Functions だけ。読むのは下の関数だけ
create table public.squad_absences (
  exception_id uuid not null references public.exceptions (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (exception_id, member_id)
);
alter table public.squad_absences enable row level security;
revoke all on public.squad_absences from anon, authenticated;
grant all on public.squad_absences to service_role;

-- その日の団体メンバー：その日が強化練習の期間にある選考の登録メンバー（メンバーの印がある現役）。
-- 行事の対象（男子・女子・男女合同）にあたる人だけ
create function private.squad_member_ids(p_date date, p_scope text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.id from public.members m
  join public.selection_members sm on sm.member_id = m.id and sm.selected
  join public.selections s on s.id = sm.selection_id
  where m.approved and m.status = 'active'
    and s.training_from is not null and s.starters is not null
    and p_date between s.training_from and s.training_to
    and (s.gender = 'both' or s.gender = m.gender)
    and (p_scope = 'both' or p_scope = m.gender)
$$;
revoke all on function private.squad_member_ids(date, text) from public, anon, authenticated;
grant execute on function private.squad_member_ids(date, text) to service_role;

-- 強練の参加・欠席の取りまとめを見られる人。男子強練は主将、女子強練は女子副将、男女合同は両方、管理者も
create function private.can_view_squad(p_scope text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_admin()) or exists (
    select 1 from public.members me
    where me.auth_user_id = (select auth.uid()) and me.approved and me.status in ('active', 'retired')
      and (me.is_admin
        or (me.role = 'captain' and p_scope in ('male', 'both'))
        or (me.role = 'women_vice_captain' and p_scope in ('female', 'both')))
  )
$$;
revoke all on function private.can_view_squad(text) from public, anon, authenticated;
grant execute on function private.can_view_squad(text) to authenticated, service_role;

-- 強化練習の一覧（カレンダー用）。本人が団体メンバーか、欠席を連絡したかを添える。
-- 団体メンバーかどうかは本人についてだけ返し、ほかの人の欠席の理由は返さない
create function public.squad_days(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'date', e.date,
      'event', private.event_of(e),
      'mine', exists (
        select 1 from private.squad_member_ids(e.date, e.event_squad) as id
        where id = (select private.current_member_id())
      ),
      'absent', a.member_id is not null,
      'reason', coalesce(a.reason, ''),
      -- 取りまとめ（参加・欠席の一覧）を見られる人か
      'canView', private.can_view_squad(e.event_squad)
    ) order by e.date, e.event_start_time, e.event_squad)
    from public.exceptions e
    left join public.squad_absences a
      on a.exception_id = e.id and a.member_id = (select private.current_member_id())
    where e.kind = 'event' and e.event_squad is not null and e.date between p_from and p_to
  ), '[]'::jsonb) else '[]'::jsonb end
$$;
revoke all on function public.squad_days(date, date) from public, anon, authenticated;
grant execute on function public.squad_days(date, date) to authenticated, service_role;

-- 強練の参加・欠席の取りまとめ。男子強練は主将、女子強練は女子副将、男女合同は両方、管理者も
create function public.squad_attendance(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.can_view_squad(e.event_squad) then jsonb_build_object(
    'id', e.id,
    'date', e.date,
    'event', private.event_of(e),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'memberId', m.id, 'name', m.name,
        'absent', a.member_id is not null, 'reason', coalesce(a.reason, '')
      ) order by m.student_no)
      from public.members m
      left join public.squad_absences a on a.exception_id = e.id and a.member_id = m.id
      where m.id in (select private.squad_member_ids(e.date, e.event_squad))
    ), '[]'::jsonb)
  ) end
  from public.exceptions e
  where e.id = p_id and e.kind = 'event' and e.event_squad is not null
$$;
revoke all on function public.squad_attendance(uuid) from public, anon, authenticated;
grant execute on function public.squad_attendance(uuid) to authenticated, service_role;

-- 立ち順の区分に、その日の強化練習を足す（対象ごとに1つ）
alter table public.lineups drop constraint lineups_part_check;
alter table public.lineups add constraint lineups_part_check
  check (part in ('first', 'second', 'whole', 'squad_male', 'squad_female', 'squad_both'));

create or replace function public.lineup_day() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_lineup_editor()) then jsonb_build_object(
    'date', private.practice_today(),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'studentNo', student_no, 'name', name, 'grade', grade, 'gender', gender,
        'status', status, 'role', role, 'isAdmin', is_admin, 'approved', approved,
        'retiredOn', retired_on
      ) order by student_no), '[]'::jsonb)
      from public.members where approved and status in ('active', 'retired')
    ),
    'rules', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'weekday', weekday, 'condition', condition, 'part', part,
        'deadline', to_char(deadline, 'HH24:MI'), 'startTime', to_char(start_time, 'HH24:MI'),
        'endTime', to_char(end_time, 'HH24:MI')
      )), '[]'::jsonb) from public.practice_rules
    ),
    'koma', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'memberId', member_id, 'mon4', mon4, 'mon5', mon5, 'tue4', tue4, 'tue5', tue5,
        'thu4', thu4, 'thu5', thu5
      )), '[]'::jsonb) from public.koma
    ),
    'exceptions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', date, 'memberId', member_id, 'kind', kind, 'approval', approval,
        'event', private.event_of(e)
      ) order by created_at, id), '[]'::jsonb)
      from public.exceptions e where date = private.practice_today()
    ),
    'punches', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'memberId', member_id, 'at', punched_at, 'kind', kind, 'canceledAt', canceled_at
      ) order by punched_at, id), '[]'::jsonb)
      from public.punches where practice_date = private.practice_today()
    ),
    'lineups', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'part', l.part, 'format', l.format, 'groups', l.groups, 'published', l.published,
        'training', l.training,
        'updatedAt', l.updated_at, 'updatedBy', m.name
      )), '[]'::jsonb)
      from public.lineups l
      left join public.members m on m.id = l.updated_by
      where l.practice_date = private.practice_today()
    ),
    -- 今日の強化練習（団体メンバーだけ。対象ごとに最大3つ）。団体メンバーと、欠席を連絡した人
    'squads', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id,
        'event', private.event_of(e),
        'members', coalesce((
          select jsonb_agg(id) from private.squad_member_ids(e.date, e.event_squad) as id
        ), '[]'::jsonb),
        'absent', coalesce((
          select jsonb_agg(a.member_id) from public.squad_absences a where a.exception_id = e.id
        ), '[]'::jsonb)
      ) order by e.event_start_time, e.event_squad), '[]'::jsonb)
      from public.exceptions e
      where e.kind = 'event' and e.event_squad is not null and e.date = private.practice_today()
    )
  ) end
$$;
