-- 備品の在庫管理：置き場所・棚・区画、備品、1点物、数と残量、棚卸、貸出、使った報告、買い出し、廃棄、「壊れた」の知らせ。
-- 書き込みはすべて Edge Functions（service_role）から。読みは security definer の関数（次のマイグレーション）から。

-- 置き場所（男子部室・女子部室など）。棚を持たない場所は、場所まるごとが1区画
create table public.inventory_places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 40),
  has_shelves boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.inventory_shelves (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.inventory_places (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  row_count smallint not null check (row_count between 1 and 20),
  col_count smallint not null check (col_count between 1 and 20),
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

-- 区画。番号は上段の左から 1, 2, 3…（棚のない場所は 1 つだけ）
create table public.inventory_sections (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.inventory_places (id) on delete cascade,
  shelf_id uuid references public.inventory_shelves (id) on delete cascade,
  no smallint not null check (no >= 1)
);
create unique index inventory_sections_no_idx
  on public.inventory_sections (coalesce(shelf_id, place_id), no);

-- 備品。名前のゆれをまとめたときは、まとめられた側に merged_into を残す
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  category text not null default '' check (length(category) <= 20),
  tracking text not null check (tracking in ('single', 'level', 'count')),
  threshold integer check (threshold is null or threshold >= 0),
  unit text not null default '' check (length(unit) <= 10),
  status text not null default 'confirmed' check (status in ('provisional', 'confirmed')),
  add_reason text not null default 'stocktake'
    check (add_reason in ('stocktake', 'bought', 'found', 'received')),
  added_by uuid references public.members (id) on delete set null,
  added_at timestamptz not null default now(),
  merged_into uuid references public.inventory_items (id) on delete set null,
  sort integer not null default 0
);
create index inventory_items_name_idx on public.inventory_items (name);

-- 1点物の1つずつ（①②③）。番号は同じ名前の中で振り、欠番は詰めない
create table public.inventory_units (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  no integer not null check (no >= 1),
  section_id uuid references public.inventory_sections (id) on delete set null,
  status text not null default 'present' check (status in ('present', 'missing', 'discarded')),
  unique (item_id, no)
);

-- 数の物（qty）と残量の物（level）の、区画ごとの在庫
create table public.inventory_stocks (
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  section_id uuid not null references public.inventory_sections (id) on delete cascade,
  qty integer check (qty is null or qty >= 0),
  level text check (level is null or level in ('ok', 'low', 'out')),
  primary key (item_id, section_id)
);

create table public.inventory_stocktakes (
  id uuid primary key default gen_random_uuid(),
  started_by uuid references public.members (id) on delete set null,
  started_at timestamptz not null default now(),
  confirmed_by uuid references public.members (id) on delete set null,
  confirmed_at timestamptz
);
-- 作業中の棚卸は同時に1つだけ
create unique index inventory_stocktakes_open_idx
  on public.inventory_stocktakes ((true)) where confirmed_at is null;

-- 区画ごとの鍵（作業中の人・最後に動いた時刻）と済
create table public.inventory_section_work (
  stocktake_id uuid not null references public.inventory_stocktakes (id) on delete cascade,
  section_id uuid not null references public.inventory_sections (id) on delete cascade,
  locked_by uuid references public.members (id) on delete set null,
  active_at timestamptz,
  done_by uuid references public.members (id) on delete set null,
  done_at timestamptz,
  primary key (stocktake_id, section_id)
);

create table public.inventory_loans (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.inventory_units (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  loaned_at timestamptz not null default now(),
  due_on date,
  returned_at timestamptz,
  returned_by uuid references public.members (id) on delete set null
);
create unique index inventory_loans_open_idx on public.inventory_loans (unit_id)
  where returned_at is null;
create index inventory_loans_member_idx on public.inventory_loans (member_id, loaned_at desc);

-- 使った報告。取り消すときに在庫を戻せるよう、へらした分を effect に残す
create table public.inventory_usage (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  used_at timestamptz not null default now(),
  practice_date date not null,
  qty integer check (qty is null or qty >= 1),
  level text check (level is null or level in ('low', 'out')),
  effect jsonb not null default '[]'::jsonb,
  canceled_at timestamptz
);
create index inventory_usage_item_idx on public.inventory_usage (item_id, used_at desc);
create index inventory_usage_member_idx on public.inventory_usage (member_id, used_at desc);

create table public.inventory_shopping (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.inventory_items (id) on delete cascade,
  free_name text check (free_name is null or length(free_name) between 1 and 60),
  added_by uuid references public.members (id) on delete set null,
  added_at timestamptz not null default now(),
  auto boolean not null default false,
  bought_at timestamptz,
  bought_by uuid references public.members (id) on delete set null,
  bought_amount text not null default '' check (length(bought_amount) <= 40),
  bought_section_id uuid references public.inventory_sections (id) on delete set null,
  bought_memo text not null default '' check (length(bought_memo) <= 200),
  check (item_id is not null or free_name is not null)
);
-- 同じ備品が「買う前」のまま重ならない
create unique index inventory_shopping_open_idx on public.inventory_shopping (item_id)
  where bought_at is null and item_id is not null;

create table public.inventory_discards (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  unit_id uuid references public.inventory_units (id) on delete cascade,
  section_id uuid references public.inventory_sections (id) on delete set null,
  qty integer check (qty is null or qty >= 1),
  reason text not null check (reason in ('broken', 'worn', 'lost', 'other')),
  note text not null default '' check (length(note) <= 200),
  discarded_by uuid references public.members (id) on delete set null,
  discarded_at timestamptz not null default now(),
  restored_by uuid references public.members (id) on delete set null,
  restored_at timestamptz
);

create table public.inventory_broken_reports (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete cascade,
  unit_id uuid references public.inventory_units (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  note text not null default '' check (length(note) <= 200),
  reported_at timestamptz not null default now(),
  seen_by uuid references public.members (id) on delete set null,
  seen_at timestamptz
);

-- どの表も、アプリからは直接読み書きできない
do $$
declare t text;
begin
  foreach t in array array[
    'inventory_places', 'inventory_shelves', 'inventory_sections', 'inventory_items',
    'inventory_units', 'inventory_stocks', 'inventory_stocktakes', 'inventory_section_work',
    'inventory_loans', 'inventory_usage', 'inventory_shopping', 'inventory_discards',
    'inventory_broken_reports'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
