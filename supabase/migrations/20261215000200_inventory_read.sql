-- 備品の読み取り：承認済みの部員が、関数を通してだけ読める。変わったときは開いている画面に通知する

-- 備品を管理できるか（副務・管理者）
create function private.is_inventory_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select private.is_admin()) or exists (
    select 1 from public.members
    where auth_user_id = (select auth.uid())
      and approved and status in ('active', 'retired')
      and (role = 'vice' or is_admin)
  )
$$;
revoke all on function private.is_inventory_manager() from public, anon;
grant execute on function private.is_inventory_manager() to authenticated, service_role;

-- 在庫・貸出・買い出しの全体。部員の画面と、棚卸・管理の画面が同じものを読む
create function public.inventory_snapshot() returns jsonb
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
      'addReason', i.add_reason, 'addedBy', m.name, 'addedAt', i.added_at, 'sort', i.sort)
      order by i.sort, i.name)
      from public.inventory_items i left join public.members m on m.id = i.added_by
      where i.merged_into is null), '[]'),
    'units', coalesce((select jsonb_agg(jsonb_build_object(
      'id', u.id, 'itemId', u.item_id, 'no', u.no, 'sectionId', u.section_id,
      'status', u.status,
      'loan', (select jsonb_build_object('id', l.id, 'memberId', l.member_id,
        'memberName', lm.name, 'loanedAt', l.loaned_at, 'dueOn', l.due_on)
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
      'note', d.note, 'by', dm.name, 'at', d.discarded_at, 'restoredAt', d.restored_at)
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
      'loanedAt', l.loaned_at, 'dueOn', l.due_on, 'returnedAt', l.returned_at)
      order by l.loaned_at desc)
      from (select * from public.inventory_loans where member_id = me
        order by loaned_at desc limit 100) l
      join public.inventory_units u on u.id = l.unit_id
      join public.inventory_items i on i.id = u.item_id), '[]'),
    'usageCounts', coalesce((select jsonb_agg(jsonb_build_object('itemId', c.item_id, 'count', c.n))
      from (select item_id, count(*)::int as n from public.inventory_usage
        where canceled_at is null and used_at > now() - interval '90 days'
        group by item_id) c), '[]'),
    'today', today
  ) into result;
  return result;
end $$;
revoke all on function public.inventory_snapshot() from public, anon;
grant execute on function public.inventory_snapshot() to authenticated, service_role;

-- 使った量。物ごとの月の合計と、人ごとの合計（副務と管理者だけ）
create function public.inventory_usage_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_inventory_manager()) then jsonb_build_object(
    'byItem', coalesce((select jsonb_agg(jsonb_build_object(
      'itemId', x.item_id, 'itemName', x.name, 'month', x.month, 'qty', x.qty, 'times', x.times)
      order by x.month desc, x.name)
      from (
        select g.item_id, i.name, to_char(g.practice_date, 'YYYY-MM') as month,
          coalesce(sum(g.qty), 0)::int as qty, count(*)::int as times
        from public.inventory_usage g join public.inventory_items i on i.id = g.item_id
        where g.canceled_at is null
        group by g.item_id, i.name, to_char(g.practice_date, 'YYYY-MM')) x), '[]'),
    'byMember', coalesce((select jsonb_agg(jsonb_build_object(
      'memberId', y.member_id, 'name', y.name, 'month', y.month, 'times', y.times)
      order by y.month desc, y.times desc)
      from (
        select g.member_id, m.name, to_char(g.practice_date, 'YYYY-MM') as month,
          count(*)::int as times
        from public.inventory_usage g join public.members m on m.id = g.member_id
        where g.canceled_at is null
        group by g.member_id, m.name, to_char(g.practice_date, 'YYYY-MM')) y), '[]')
  ) end
$$;
revoke all on function public.inventory_usage_summary() from public, anon;
grant execute on function public.inventory_usage_summary() to authenticated, service_role;

-- 変わったことを、開いている画面に知らせる（中身は送らない）
create function private.notify_inventory_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'inventory', true);
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array[
    'inventory_places', 'inventory_shelves', 'inventory_sections', 'inventory_items',
    'inventory_units', 'inventory_stocks', 'inventory_stocktakes', 'inventory_section_work',
    'inventory_loans', 'inventory_usage', 'inventory_shopping', 'inventory_discards',
    'inventory_broken_reports'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
       for each statement execute function private.notify_inventory_changed()',
      t || '_notify', t);
  end loop;
end $$;
create policy inventory_notice_receive on realtime.messages for select to authenticated using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) = 'inventory'
  and (select private.is_approved_member())
);
