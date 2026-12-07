-- 在室の配置図：的に名前を置く。置き場所は今日の在室の人だけが持つ（部室は行なし）。
-- 置く・外すのは Edge Function（dojo-spot）から。1つの的の上限は packages/core の DOJO_SPOT_CAPACITY

create table public.dojo_spots (
  practice_date date not null,
  member_id uuid not null references public.members (id) on delete cascade,
  spot smallint not null check (spot between 1 and 9),
  placed_at timestamptz not null default now(),
  placed_by uuid references public.members (id) on delete set null,
  primary key (practice_date, member_id)
);
create index dojo_spots_spot_idx on public.dojo_spots (practice_date, spot);

alter table public.dojo_spots enable row level security;
revoke all on public.dojo_spots from anon, authenticated;
grant all on public.dojo_spots to service_role;

-- 団練の開始時刻のうち、いま以前でいちばん遅いもの（今日の曜日の練習ルールから）。なければ null。
-- これより前に置いた札は、団練が始まったので外れているとみなす（ジョブは使わず、読むときに判定する）
create function private.dojo_spot_boundary() returns timestamptz
language sql stable set search_path = '' as $$
  select max(starts.at) from (
    select ((private.practice_today() + r.start_time) at time zone 'Asia/Tokyo') as at
    from public.practice_rules r
    where r.weekday = extract(dow from private.practice_today())
  ) starts
  where starts.at <= now()
$$;
revoke all on function private.dojo_spot_boundary() from public, anon, authenticated;
grant execute on function private.dojo_spot_boundary() to service_role;

-- いま道場にいる人と、置き場所（的の番号。部室は null）。団練の開始で外れた札は null で返す
drop function public.presence();
create function public.presence() returns table (
  member_id uuid, name text, since timestamptz, gender text, spot smallint, spot_placed_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select latest.member_id, m.name, latest.punched_at, m.gender,
    case when s.placed_at >= coalesce(private.dojo_spot_boundary(), '-infinity') then s.spot end,
    case when s.placed_at >= coalesce(private.dojo_spot_boundary(), '-infinity') then s.placed_at end
  from (
    select distinct on (p.member_id) p.member_id, p.punched_at, p.kind
    from public.punches p
    where p.practice_date = private.practice_today() and p.canceled_at is null
    order by p.member_id, p.punched_at desc, p.id desc
  ) latest
  join public.members m on m.id = latest.member_id
  left join public.dojo_spots s
    on s.member_id = latest.member_id and s.practice_date = private.practice_today()
  where latest.kind = 'in' and (select private.is_approved_member())
  order by latest.punched_at, m.name
$$;
revoke all on function public.presence() from public, anon, authenticated;
grant execute on function public.presence() to authenticated, service_role;

-- 打刻が入ったとき、取り消されたときに、その人の札を外す（退室・入室し直し・取り消しで部室に戻る）
create function private.clear_dojo_spot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (new.canceled_at is not null and old.canceled_at is null) then
    delete from public.dojo_spots
    where member_id = new.member_id and practice_date = new.practice_date;
  end if;
  return null;
end $$;

create trigger punches_clear_spot
  after insert or update on public.punches
  for each row execute function private.clear_dojo_spot();
