-- 棚卸：始めた時点の在庫（前回の数）を残し、確定の前に「前回と違う物」を出せるようにする
alter table public.inventory_stocktakes add column baseline jsonb;

-- いま作業中の棚卸の「前回の数」。承認済みの部員だけが読める。作業中の棚卸がなければ null
create function public.inventory_baseline() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then
    (select t.baseline from public.inventory_stocktakes t where t.confirmed_at is null limit 1)
  end
$$;
revoke all on function public.inventory_baseline() from public, anon;
grant execute on function public.inventory_baseline() to authenticated, service_role;

-- 貸出：何に使うか（なくてもよい）。借りるときに書き、貸出中の一覧と自分の記録に出す
alter table public.inventory_loans add column purpose text not null default '';
alter table public.inventory_loans add constraint inventory_loans_purpose_len
  check (char_length(purpose) <= 200);

-- 読み取りの関数に purpose を足す（列が増えただけで、ほかは 20261215000200 と同じ）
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
      'addReason', i.add_reason, 'addedBy', m.name, 'addedAt', i.added_at, 'sort', i.sort)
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
    'today', today
  ) into result;
  return result;
end $$;

-- 貸出・返却の動き（備品のくわしいことの「最近の動き」）。承認済みの部員が読める。返した記録は2週間で消える
create function public.inventory_loan_log() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then coalesce((
    select jsonb_agg(jsonb_build_object(
      'itemId', u.item_id, 'unitNo', u.no, 'memberName', m.name,
      'loanedAt', l.loaned_at, 'returnedAt', l.returned_at) order by l.loaned_at desc)
    from public.inventory_loans l
    join public.inventory_units u on u.id = l.unit_id
    join public.members m on m.id = l.member_id
    where l.loaned_at > now() - interval '14 days' or l.returned_at > now() - interval '14 days'
  ), '[]'::jsonb) end
$$;
revoke all on function public.inventory_loan_log() from public, anon;
grant execute on function public.inventory_loan_log() to authenticated, service_role;
