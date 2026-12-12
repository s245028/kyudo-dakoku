-- 備品：区画の中にカゴ・箱を作れるようにする（足すだけ）
-- 新しい表 inventory_boxes と、inventory_units / inventory_stocks に null を許す box_id を足す。
-- 既存の行には触れない（box_id は全部 null ＝ どの箱にも入っていない）。
-- 区画が変わった・見つからなくなったときに箱を外すのは、今の action を直さずに済むよう、トリガーで行う。
-- 適用するのは「反映して」と言われたあと（開発用 DB から）。反映済みのマイグレーションは直さない。

create table public.inventory_boxes (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.inventory_sections (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  kind text not null default 'box' check (kind in ('box', 'basket', 'bag', 'other')),
  sort integer not null default 0,
  created_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (section_id, name)
);

alter table public.inventory_boxes enable row level security;
revoke all on public.inventory_boxes from anon, authenticated;
grant all on public.inventory_boxes to service_role;

alter table public.inventory_units
  add column box_id uuid references public.inventory_boxes (id) on delete set null;
alter table public.inventory_stocks
  add column box_id uuid references public.inventory_boxes (id) on delete set null;

create index inventory_units_box_idx on public.inventory_units (box_id) where box_id is not null;
create index inventory_stocks_box_idx on public.inventory_stocks (box_id) where box_id is not null;

-- 区画が変わった・区画がなくなった（見つからない）ときは箱を外す。箱を指すときは、箱と区画が合っていること
create function private.inventory_box_guard() returns trigger
language plpgsql set search_path = '' as $$
declare box_section uuid;
begin
  if new.section_id is null then
    new.box_id := null;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.section_id is distinct from old.section_id
     and new.box_id is not distinct from old.box_id then
    new.box_id := null;
    return new;
  end if;
  if new.box_id is not null then
    select b.section_id into box_section from public.inventory_boxes b where b.id = new.box_id;
    if box_section is distinct from new.section_id then
      raise exception '箱と区画が合いません';
    end if;
  end if;
  return new;
end $$;

create trigger inventory_units_box_guard before insert or update on public.inventory_units
  for each row execute function private.inventory_box_guard();
create trigger inventory_stocks_box_guard before insert or update on public.inventory_stocks
  for each row execute function private.inventory_box_guard();

-- 読み取りの関数：今のキーと形はそのままに、boxes と、units[]・stocks[] の boxId を足す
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
    'boxes', coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'sectionId', b.section_id, 'name', b.name, 'kind', b.kind, 'sort', b.sort)
      order by b.sort, b.name) from public.inventory_boxes b), '[]'),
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
      'status', u.status, 'boxId', u.box_id,
      'loan', (select jsonb_build_object('id', l.id, 'memberId', l.member_id,
        'memberName', lm.name, 'loanedAt', l.loaned_at, 'dueOn', l.due_on,
        'purpose', l.purpose)
        from public.inventory_loans l join public.members lm on lm.id = l.member_id
        where l.unit_id = u.id and l.returned_at is null)
      ) order by u.item_id, u.no)
      from public.inventory_units u join public.inventory_items i on i.id = u.item_id
      where u.status <> 'discarded' and i.merged_into is null), '[]'),
    'stocks', coalesce((select jsonb_agg(jsonb_build_object(
      'itemId', k.item_id, 'sectionId', k.section_id, 'qty', k.qty, 'level', k.level,
      'boxId', k.box_id))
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
      'boughtSectionId', s.bought_section_id, 'boughtMemo', s.bought_memo,
      'boughtCleared', s.bought_cleared_sections)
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
