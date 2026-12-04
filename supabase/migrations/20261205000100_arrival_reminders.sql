-- 集合時刻を過ぎても入室していない人への通知を、1人1日1回だけ送るための記録。
-- Edge Function（夜の処理と同じ15分ごとの呼び出し）だけが読み書きする。
create table public.arrival_reminders (
  practice_date date not null,
  member_id uuid not null references public.members (id) on delete cascade,
  part text not null check (part in ('first', 'second', 'whole')),
  sent_at timestamptz not null,
  primary key (practice_date, member_id)
);
alter table public.arrival_reminders enable row level security;
revoke all on public.arrival_reminders from anon, authenticated;
grant all on public.arrival_reminders to service_role;
