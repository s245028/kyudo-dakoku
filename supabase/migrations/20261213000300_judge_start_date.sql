-- 出欠の判定と自動の罰を始める日（運用開始日）。空の間は判定しない。
-- 判定を始める日より前の日は、出欠の行も自動の罰も作らない（打刻はできる）

alter table public.settings drop constraint settings_key_check;
alter table public.settings add constraint settings_key_check check (key in (
  'entranceQr', 'dojoLatitude', 'dojoLongitude', 'allowedDistanceMeters',
  'duplicateScanSeconds', 'undoSeconds', 'autoCheckoutTime', 'komaLocked',
  'noticeLeadMinutes', 'penaltyDoublingDays', 'hitStartDate', 'leaderPenaltyMultiplier',
  'judgeStartDate'
));

-- 夜の処理の記録がある環境（開発用）は、いちばん古い日を入れて、今の動きを変えない。
-- 記録がない環境（これから作る本番）は、空にする
insert into public.settings (key, value)
select 'judgeStartDate', coalesce(to_jsonb(min(practice_date)::text), 'null'::jsonb)
from public.nightly_runs;

create or replace function private.client_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (
    select jsonb_object_agg(key, value) from public.settings
    where key in (
      'komaLocked', 'noticeLeadMinutes', 'penaltyDoublingDays', 'undoSeconds', 'hitStartDate',
      'leaderPenaltyMultiplier', 'judgeStartDate'
    )
  ) || jsonb_build_object('requiresLocation', (
    select count(*) = 2 from public.settings
    where key in ('dojoLatitude', 'dojoLongitude') and value <> 'null'::jsonb
  ))
$$;
