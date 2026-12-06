-- 強化練習：大会・強化練習の開始日・スタメンの人数を選考に持たせ、期間中の登録メンバーを後半にする。
-- 立ち順に、強化練習の並べ方（部員全員・男子・女子・男女合同）を残す。

alter table public.selections
  add column tournaments jsonb not null default '[]'::jsonb,
  add column training_from date,
  add column starters integer check (starters is null or starters between 3 and 9),
  add constraint selections_starters_places check (starters is null or starters <= places);

-- 強化練習の期間に、システムが入れた「後半にする」変更（人が入れた変更と区別する）
alter table public.exceptions add column source text check (source = 'training');

alter table public.lineups add column training text
  check (training is null or training in ('all', 'male', 'female', 'both'));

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
    )
  ) end
$$;
