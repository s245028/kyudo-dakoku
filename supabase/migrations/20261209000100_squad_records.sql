-- 強化練習の記録と、スタメン・控えの入れ替え。

-- 部の立ちの記録の区分に、強化練習（団体メンバーだけ。対象ごと）を足す。
-- 強化練習の記録は、本人の的中の「立ち」には自動で入るが、選考の集計には入れない（アプリ側で外す）
alter table public.club_tachi_rounds drop constraint club_tachi_rounds_part_check;
alter table public.club_tachi_rounds add constraint club_tachi_rounds_part_check
  check (part in ('first', 'second', 'whole', 'squad_male', 'squad_female', 'squad_both'));

-- 強化練習の立ち順を作ったときの登録メンバーと、記録の途中で入れたスタメン⇄控えの入れ替えの記録
alter table public.lineups
  add column training_roster jsonb,
  add column training_swaps jsonb not null default '[]'::jsonb;

-- 部の立ちの記録をする人（副務・立ち順を作る人・管理者）
create function private.is_club_recorder() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_lineup_editor()) or exists (
    select 1 from public.members
    where auth_user_id = (select auth.uid())
      and approved and status in ('active', 'retired') and role = 'vice'
  )
$$;
revoke all on function private.is_club_recorder() from public, anon, authenticated;
grant execute on function private.is_club_recorder() to authenticated, service_role;

-- 公開した立ち順に、強化練習の並べ方・入れ替えの記録を添える。
-- 登録メンバーは、記録をする人にだけ返す（ふつうの部員には、立ち順の氏名と位置だけ）
create or replace function public.published_lineups() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'part', l.part,
      'format', l.format,
      'training', l.training,
      'roster', case when (select private.is_club_recorder()) then l.training_roster end,
      'groups', (
        select jsonb_agg((
          select coalesce(
            jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) order by slot.position),
            '[]'::jsonb
          )
          from jsonb_array_elements_text(col.members) with ordinality slot (id, position)
          join public.members m on m.id = slot.id::uuid
        ) order by col.position)
        from jsonb_array_elements(l.groups) with ordinality col (members, position)
      )
    ) order by case l.part
      when 'first' then 1 when 'second' then 2 when 'whole' then 3
      when 'squad_male' then 4 when 'squad_female' then 5 else 6 end
  ), '[]'::jsonb)
  from public.lineups l
  where l.published and l.practice_date = private.practice_today()
    and (select private.is_approved_member())
$$;

-- 立ち順の画面が、保存した強化練習の登録メンバーも読めるようにする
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
