-- 部の立ちの一回ごとの記録と選考。記録の書き込みは Edge Functions に限る。

create sequence public.club_tachi_revision as integer;
create sequence public.selection_revision as integer;

create table public.club_tachi_rounds (
  practice_date date not null,
  -- 区分（前半・後半・全体）。立ちの番号は区分ごとに1から数える
  part text not null check (part in ('first', 'second', 'whole')),
  tachi_no integer not null check (tachi_no > 0),
  round_no integer not null check (round_no > 0),
  supplemental boolean not null default false,
  -- 記録開始時の氏名・位置と、四ツ矢の結果を保存する。部員を削除したあとの欄は memberId が null で、氏名は「削除した部員」
  archers jsonb not null default '[]'::jsonb,
  revision integer not null,
  updated_at timestamptz not null,
  updated_by uuid references public.members (id) on delete set null,
  primary key (practice_date, part, tachi_no, round_no)
);
create index club_tachi_rounds_date on public.club_tachi_rounds (practice_date);

create table public.selections (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  gender text not null check (gender in ('male', 'female', 'both')),
  date_from date not null,
  date_to date not null,
  count_shots integer not null check (count_shots > 0),
  required_shots integer not null check (required_shots > 0 and required_shots <= count_shots),
  places integer not null check (places > 0),
  include_completed boolean not null default false,
  supplement_until date not null,
  memo text not null default '',
  revision integer not null,
  updated_at timestamptz not null,
  updated_by uuid references public.members (id) on delete set null,
  check (date_from <= date_to and date_to <= supplement_until)
);
create index selections_dates on public.selections (date_from, date_to);

create table public.selection_members (
  selection_id uuid not null references public.selections (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  reason text,
  selected boolean not null default false,
  primary key (selection_id, member_id)
);

-- 個人の「立ち」が部の記録から作られたことを区別する。
alter table public.hit_records add column source text not null default 'manual'
  check (source in ('manual', 'club'));

alter table public.club_tachi_rounds enable row level security;
alter table public.selections enable row level security;
alter table public.selection_members enable row level security;
revoke all on public.club_tachi_rounds, public.selections, public.selection_members from anon, authenticated;
revoke all on sequence public.club_tachi_revision, public.selection_revision from anon, authenticated;
grant all on public.club_tachi_rounds, public.selections, public.selection_members to service_role;
grant usage on sequence public.club_tachi_revision, public.selection_revision to service_role;
-- 選考の対象者は、理由と印を隠すため、表を直接読ませない（下の関数で読む）
grant select on public.club_tachi_rounds, public.selections to authenticated;

create policy club_tachi_read on public.club_tachi_rounds for select to authenticated
  using ((select private.is_approved_member()));
create policy selections_read on public.selections for select to authenticated
  using ((select private.is_approved_member()));

-- 選考を作る・直す人（主将・男子副将・女子副将・管理者）。理由と印を読める
create function private.is_selection_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_admin()) or exists (
    select 1 from public.members
    where auth_user_id = (select auth.uid())
      and approved and status in ('active', 'retired')
      and (is_admin or role in ('captain', 'men_vice_captain', 'women_vice_captain'))
  )
$$;
revoke all on function private.is_selection_manager() from public;
grant execute on function private.is_selection_manager() to authenticated, service_role;

-- 選考の対象者。理由の本文は選考を扱う人と本人だけ、メンバーの印は選考を扱う人だけに返す。
-- 理由が「ある」ことは全員に返す（補充中などの状態が、これで決まるため）
create function public.selection_member_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then coalesce((
    select jsonb_agg(jsonb_build_object(
      'selectionId', sm.selection_id,
      'memberId', sm.member_id,
      'hasReason', sm.reason is not null,
      'reason', case
        when (select private.is_selection_manager())
          or sm.member_id = (select private.current_member_id()) then sm.reason
      end,
      'selected', case when (select private.is_selection_manager()) then sm.selected else false end
    ))
    from public.selection_members sm
  ), '[]'::jsonb) else '[]'::jsonb end
$$;
revoke all on function public.selection_member_list() from public, anon, authenticated;
grant execute on function public.selection_member_list() to authenticated, service_role;

-- 部員を削除したら、部の記録のその人の欄を匿名にする（射と位置は残し、ほかの人の欄は変えない）
create function private.anonymize_club_archers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.club_tachi_rounds set archers = (
    select coalesce(jsonb_agg(
      case when a ->> 'memberId' = old.id::text
        then jsonb_set(jsonb_set(a, '{memberId}', 'null'::jsonb), '{name}', '"削除した部員"'::jsonb)
        else a
      end order by ord), '[]'::jsonb)
    from jsonb_array_elements(archers) with ordinality as t (a, ord)
  )
  where archers @> jsonb_build_array(jsonb_build_object('memberId', old.id::text));
  return old;
end $$;
create trigger members_anonymize_club before delete on public.members
  for each row execute function private.anonymize_club_archers();

-- 過去の立ち順は今の編集役職だけが読める。
drop policy lineups_read on public.lineups;
create policy lineups_read on public.lineups for select to authenticated
  using ((select private.is_lineup_editor()));

create function private.notify_club_tachi_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'club-tachi', true);
  return null;
end $$;
create trigger club_tachi_notify after insert or update or delete on public.club_tachi_rounds
  for each statement execute function private.notify_club_tachi_changed();
create trigger selections_notify after insert or update or delete on public.selections
  for each statement execute function private.notify_club_tachi_changed();
create trigger selection_members_notify after insert or update or delete on public.selection_members
  for each statement execute function private.notify_club_tachi_changed();
create policy club_tachi_notice_receive on realtime.messages for select to authenticated using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'club-tachi'
  and (select private.is_approved_member())
);
