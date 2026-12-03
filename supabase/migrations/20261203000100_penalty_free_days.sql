-- 部全体の罰ゼロの日数。夜の処理で、その日の終わりに残りのある罰がなかったかを記録する。
-- 以前の夜の処理の行は分からないので null のまま（続いていないものとして数える）

alter table public.nightly_runs add column penalty_free boolean;

-- 承認済みの部員が、罰ゼロの記録を日付順に読む
create function public.penalty_free_days() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then coalesce((
    select jsonb_agg(
      jsonb_build_object('date', r.practice_date, 'free', r.penalty_free)
      order by r.practice_date
    )
    from public.nightly_runs r
    where r.penalty_free is not null
  ), '[]'::jsonb) else '[]'::jsonb end
$$;

revoke all on function public.penalty_free_days() from public, anon, authenticated;
grant execute on function public.penalty_free_days() to authenticated, service_role;
