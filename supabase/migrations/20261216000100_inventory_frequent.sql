-- 備品：よく使う消耗品の並び（副務が選ぶ）・並びのモード・残量の物の廃棄
-- 適用するのは「反映して」と言われたあと（開発用 DB から）。反映済みのマイグレーションは直さない。

-- 手動の並び。null は選ばれていない。1〜6（選んだ順）
alter table public.inventory_items add column frequent_rank smallint
  check (frequent_rank is null or frequent_rank between 1 and 6);
create unique index inventory_items_frequent_rank_idx on public.inventory_items (frequent_rank)
  where frequent_rank is not null;

-- 1行だけの設定。モードは「副務が選んだ順（手動）」か「報告の多い順（自動）」
create table public.inventory_settings (
  id boolean primary key default true check (id),
  frequent_mode text not null default 'manual' check (frequent_mode in ('manual', 'auto')),
  -- 「まだ手動で」を押したときの、過去90日の報告の件数。そこからさらに10件たまるまで知らせない
  frequent_snooze_count integer not null default 0 check (frequent_snooze_count >= 0)
);
insert into public.inventory_settings (id) values (true);
alter table public.inventory_settings enable row level security;
revoke all on public.inventory_settings from anon, authenticated;
grant all on public.inventory_settings to service_role;

-- 初期値は手動で、「並び順」の小さい順から1点物以外の6つ
update public.inventory_items i set frequent_rank = r.n
from (select id, row_number() over (order by sort, name, id) as n
  from public.inventory_items where tracking <> 'single' and merged_into is null
  order by sort, name, id limit 6) r
where i.id = r.id;

-- 残量の物を廃棄した記録に、そのときの残量を残す（戻すときに同じ残量で戻す）
alter table public.inventory_discards add column level text
  check (level is null or level in ('ok', 'low', 'out'));

-- 読み取りの関数：備品に frequentRank、廃棄に level、ほかに frequent・usageTotal・recordedItemIds を足す
create or replace function public.inventory_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select private.current_member_id());
  today date := private.practice_today();
  result jsonb;
begin
  if not (select private.is_approved_member()) then
    return null;
  end if;
  select jsonb_build_object(
    'memberId', me,
    'places', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'hasShelves', p.has_shelves, 'sort', p.sort)
      order by p.sort, p.created_at) from public.inventory_places p), '[]'),
    'shelves', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'placeId', s.place_id, 'name', s.name, 'rows', s.row_count,
      'cols', s.col_count, 'sort', s.sort) order by s.sort, s.created_at)
      from public.inventory_shelves s), '[]'),
    'sections', coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'placeId', c.place_id, 'shelfId', c.shelf_id, 'no', c.no)
      order by c.no) from public.inventory_sections c), '[]'),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'category', i.category, 'tracking', i.tracking,
      'threshold', i.threshold, 'unit', i.unit, 'status', i.status,
      'addReason', i.add_reason, 'addedBy', m.name, 'addedAt', i.added_at, 'sort', i.sort,
      'frequentRank', i.frequent_rank)
      order by i.sort, i.name)
      from public.inventory_items i left join public.members m on m.id = i.added_by
      where i.merged_into is null), '[]'),
    'units', coalesce((select jsonb_agg(jsonb_build_object(
      'id', u.id, 'itemId', u.item_id, 'no', u.no, 'sectionId', u.section_id,
      'status', u.status,
      'loan', (select jsonb_build_object('id', l.id, 'memberId', l.member_id,
        'memberName', lm.name, 'loanedAt', l.loaned_at, 'dueOn', l.due_on,
        'purpose', l.purpose)
        from public.inventory_loans l join public.members lm on lm.id = l.member_id
        where l.unit_id = u.id and l.returned_at is null)
      ) order by u.item_id, u.no)
      from public.inventory_units u join public.inventory_items i on i.id = u.item_id
      where u.status <> 'discarded' and i.merged_into is null), '[]'),
    'stocks', coalesce((select jsonb_agg(jsonb_build_object(
      'itemId', k.item_id, 'sectionId', k.section_id, 'qty', k.qty, 'level', k.level))
      from public.inventory_stocks k join public.inventory_items i on i.id = k.item_id
      where i.merged_into is null), '[]'),
    'stocktake', (select jsonb_build_object('id', t.id, 'startedAt', t.started_at,
        'confirmedAt', t.confirmed_at)
      from public.inventory_stocktakes t
      order by (t.confirmed_at is null) desc, t.started_at desc limit 1),
    'hasConfirmed', exists (select 1 from public.inventory_stocktakes where confirmed_at is not null),
    'work', coalesce((select jsonb_agg(jsonb_build_object(
      'sectionId', w.section_id, 'lockedBy', w.locked_by, 'lockedByName', lm.name,
      'activeAt', w.active_at, 'doneBy', w.done_by, 'doneAt', w.done_at))
      from public.inventory_section_work w
      join public.inventory_stocktakes t on t.id = w.stocktake_id and t.confirmed_at is null
      left join public.members lm on lm.id = coalesce(w.locked_by, w.done_by)), '[]'),
    'shopping', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'itemId', s.item_id, 'name', coalesce(i.name, s.free_name),
      'addedBy', am.name, 'addedAt', s.added_at, 'auto', s.auto,
      'boughtAt', s.bought_at, 'boughtBy', bm.name, 'boughtAmount', s.bought_amount,
      'boughtSectionId', s.bought_section_id, 'boughtMemo', s.bought_memo)
      order by s.added_at desc)
      from public.inventory_shopping s
      left join public.inventory_items i on i.id = s.item_id
      left join public.members am on am.id = s.added_by
      left join public.members bm on bm.id = s.bought_by
      where s.bought_at is null or s.bought_at > now() - interval '90 days'), '[]'),
    'discards', coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'itemId', d.item_id, 'itemName', i.name, 'unitId', d.unit_id,
      'unitNo', u.no, 'sectionId', d.section_id, 'qty', d.qty, 'reason', d.reason,
      'note', d.note, 'level', d.level, 'by', dm.name, 'at', d.discarded_at,
      'restoredAt', d.restored_at)
      order by d.discarded_at desc)
      from (select * from public.inventory_discards order by discarded_at desc limit 200) d
      join public.inventory_items i on i.id = d.item_id
      left join public.inventory_units u on u.id = d.unit_id
      left join public.members dm on dm.id = d.discarded_by), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'itemId', r.item_id, 'itemName', i.name, 'unitId', r.unit_id,
      'unitNo', u.no, 'note', r.note, 'by', rm.name, 'at', r.reported_at, 'seenAt', r.seen_at)
      order by r.reported_at desc)
      from (select * from public.inventory_broken_reports order by reported_at desc limit 100) r
      join public.inventory_items i on i.id = r.item_id
      left join public.inventory_units u on u.id = r.unit_id
      left join public.members rm on rm.id = r.member_id), '[]'),
    'myUsage', coalesce((select jsonb_agg(jsonb_build_object(
      'id', g.id, 'itemId', g.item_id, 'itemName', i.name, 'at', g.used_at,
      'practiceDate', g.practice_date, 'qty', g.qty, 'level', g.level,
      'canceledAt', g.canceled_at) order by g.used_at desc)
      from (select * from public.inventory_usage where member_id = me
        order by used_at desc limit 100) g
      join public.inventory_items i on i.id = g.item_id), '[]'),
    'myLoans', coalesce((select jsonb_agg(jsonb_build_object(
      'id', l.id, 'unitId', l.unit_id, 'itemId', u.item_id, 'itemName', i.name, 'unitNo', u.no,
      'loanedAt', l.loaned_at, 'dueOn', l.due_on, 'purpose', l.purpose,
      'returnedAt', l.returned_at)
      order by l.loaned_at desc)
      from (select * from public.inventory_loans where member_id = me
        order by loaned_at desc limit 100) l
      join public.inventory_units u on u.id = l.unit_id
      join public.inventory_items i on i.id = u.item_id), '[]'),
    'usageCounts', coalesce((select jsonb_agg(jsonb_build_object('itemId', c.item_id, 'count', c.n))
      from (select item_id, count(*)::int as n from public.inventory_usage
        where canceled_at is null and used_at > now() - interval '90 days'
        group by item_id) c), '[]'),
    'usageTotal', (select count(*)::int from public.inventory_usage
      where canceled_at is null and used_at > now() - interval '90 days'),
    'frequent', (select jsonb_build_object('mode', s.frequent_mode, 'snoozeCount', s.frequent_snooze_count)
      from public.inventory_settings s),
    'recordedItemIds', coalesce((select jsonb_agg(r.item_id) from (
      select item_id from public.inventory_usage
      union select item_id from public.inventory_discards
      union select item_id from public.inventory_shopping where item_id is not null
      union select item_id from public.inventory_broken_reports
      union select u.item_id from public.inventory_loans l
        join public.inventory_units u on u.id = l.unit_id) r), '[]'),
    'today', today
  ) into result;
  return result;
end $$;
