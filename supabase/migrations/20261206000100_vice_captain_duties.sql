-- 副将が、主将の代わりに毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）をできるようにする。
-- 読み取りの権限と、承認待ちの数の返し方だけを広げる。書き込みは Edge Functions で確かめる。

-- 主将・副務・副将・管理者が、部員・コマ表・臨時変更・打刻・出欠を読める（副将は、出欠の判定と名簿に必要）
create or replace function private.is_officer() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_admin()) or exists (
    select 1 from public.members
    where auth_user_id = (select auth.uid())
      and approved and status in ('active', 'retired')
      and (
        role in ('captain', 'vice', 'men_vice_captain', 'women_vice_captain')
        or is_admin
      )
  )
$$;

-- 毎日の仕事ができるか（主将・副将・管理者）
create function private.is_daily_duty() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_admin()) or exists (
    select 1 from public.members
    where auth_user_id = (select auth.uid())
      and approved and status in ('active', 'retired')
      and (role in ('captain', 'men_vice_captain', 'women_vice_captain') or is_admin)
  )
$$;
revoke all on function private.is_daily_duty() from public;
grant execute on function private.is_daily_duty() to authenticated, service_role;

-- 連絡と授業のコマを入れられるか（毎日の仕事ができる人と、主務）。入れた分を読み返せるようにする
create function private.is_notice_entry() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_daily_duty()) or exists (
    select 1 from public.members
    where auth_user_id = (select auth.uid())
      and approved and status in ('active', 'retired') and role = 'chief_manager'
  )
$$;
revoke all on function private.is_notice_entry() from public;
grant execute on function private.is_notice_entry() to authenticated, service_role;

create policy exceptions_notice_entry_read on public.exceptions for select to authenticated
  using ((select private.is_notice_entry()));

-- 夜の処理の記録は、出欠の判定の画面に出す（主将・副将・管理者）
drop policy nightly_runs_read on public.nightly_runs;
create policy nightly_runs_read on public.nightly_runs for select to authenticated
  using ((select private.is_daily_duty()));

-- 承認待ちの連絡と新しい部員の数は、主将・副将・管理者に返す
create or replace function private.home_snapshot(p_auth_user_id uuid, p_today date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (
    select * from public.members where auth_user_id = p_auth_user_id
  )
  select case
  when exists (select 1 from public.admins where auth_user_id = p_auth_user_id)
    then jsonb_build_object(
      'member', null, 'isAdmin', true, 'settings', private.client_settings(),
      'pendingNotices', private.pending_notice_count(),
      'pendingMembers', private.pending_member_count()
    )
  when not exists (select 1 from me) then jsonb_build_object('member', null)
  else jsonb_build_object(
    'member', (
      select jsonb_build_object(
        'id', id, 'studentNo', student_no, 'name', name, 'grade', grade, 'gender', gender,
        'status', status, 'role', role, 'isAdmin', is_admin, 'approved', approved,
        'retiredOn', retired_on
      ) from me
    ),
    'settings', private.client_settings(),
    'rules', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'weekday', weekday, 'condition', condition, 'part', part,
        'deadline', to_char(deadline, 'HH24:MI'), 'startTime', to_char(start_time, 'HH24:MI'),
        'endTime', to_char(end_time, 'HH24:MI')
      )), '[]'::jsonb) from public.practice_rules
    ),
    'koma', (
      select jsonb_build_object(
        'mon4', mon4, 'mon5', mon5, 'tue4', tue4, 'tue5', tue5, 'thu4', thu4, 'thu5', thu5
      ) from public.koma where member_id = (select id from me)
    ),
    -- 参加の登録と連絡ができる期間（今日から14日先）の、自分と全員の臨時変更
    'exceptions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', date, 'memberId', member_id, 'kind', kind, 'memo', memo,
        'contactedAt', contacted_at, 'approval', approval,
        'rejectionReason', rejection_reason,
        'selfSubmitted', coalesce(created_by = member_id, false),
        'event', private.event_of(e)
      ) order by date, created_at), '[]'::jsonb)
      from public.exceptions e
      where date between p_today and p_today + 14
        and (member_id is null or member_id = (select id from me))
    ),
    'punches', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'at', punched_at, 'kind', kind, 'canceledAt', canceled_at
      ) order by punched_at, id), '[]'::jsonb)
      from public.punches
      where member_id = (select id from me) and practice_date = p_today
    ),
    'penalties', (
      select case when approved and status in ('active', 'retired')
        then private.open_penalties(id) else '[]'::jsonb end
      from me
    ),
    'pendingNotices', (
      select case when approved and status in ('active', 'retired')
          and (role in ('captain', 'men_vice_captain', 'women_vice_captain') or is_admin)
        then private.pending_notice_count() else 0 end
      from me
    ),
    'pendingMembers', (
      select case when approved and status in ('active', 'retired')
          and (role in ('captain', 'men_vice_captain', 'women_vice_captain') or is_admin)
        then private.pending_member_count() else 0 end
      from me
    )
  ) end
$$;
