-- メンバー発表：主将が決めた日（発表の日）になるまで、登録メンバーを部員に見せない。
-- 登録メンバーのチェック（メンバーの印）は、もともと選考を扱う人にしか見えない。
-- 発表の日より前は、そこから決まる次のものも、部員には見えないようにする：
--   ・強練の参加（団体メンバーかどうか。カレンダーの「参加」の帯・欠席の連絡）
--   ・期間中の「後半にする」自動の変更（出欠の区分が変わると、気づかれてしまうため）
--   ・強練の立ち順の公開

alter table public.selections add column announce_on date;

-- その日の団体メンバー。`p_announced_only` が true なら、発表の日を過ぎた選考の登録メンバーだけ
create function private.squad_member_ids(p_date date, p_scope text, p_announced_only boolean)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.id from public.members m
  join public.selection_members sm on sm.member_id = m.id and sm.selected
  join public.selections s on s.id = sm.selection_id
  where m.approved and m.status = 'active'
    and s.training_from is not null and s.starters is not null
    and p_date between s.training_from and s.training_to
    and (s.gender = 'both' or s.gender = m.gender)
    and (p_scope = 'both' or p_scope = m.gender)
    and (
      not p_announced_only
      or (s.announce_on is not null and s.announce_on <= private.practice_today())
    )
$$;
revoke all on function private.squad_member_ids(date, text, boolean) from public, anon, authenticated;
grant execute on function private.squad_member_ids(date, text, boolean) to service_role;

create or replace function public.squad_days(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'date', e.date,
      'event', private.event_of(e),
      'mine', exists (
        select 1 from private.squad_member_ids(e.date, e.event_squad, true) as id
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

create or replace function public.squad_attendance(p_id uuid) returns jsonb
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
      where m.id in (select private.squad_member_ids(e.date, e.event_squad, false))
    ), '[]'::jsonb)
  ) end
  from public.exceptions e
  where e.id = p_id and e.kind = 'event' and e.event_squad is not null
$$;

-- 立ち順の画面の材料。登録メンバーは、選考を扱う人には発表前から、ほかの人には発表の日から返す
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
        'trainingRoster', l.training_roster,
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
          select jsonb_agg(id) from private.squad_member_ids(
            e.date, e.event_squad, not (select private.is_selection_manager())
          ) as id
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


drop function private.squad_member_ids(date, text);
