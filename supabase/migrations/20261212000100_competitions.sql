-- 大会：男子の選考と女子の選考を、1つの大会にまとめる。
-- 大会の名前・日程・強練の開始日・メンバーを公開する日は、大会の中の選考（男子・女子）で共通。
-- 順位・メンバー数・スタメン・期間・規定本数・下限本数は、選考（男子・女子）ごとに別々に持つ。
-- 大会は、同じ `group_id` を持つ選考の組で表す（男子だけ・女子だけの大会は、選考が1つ）。

alter table public.selections
  add column group_id uuid not null default gen_random_uuid(),
  add column group_name text;
update public.selections set group_name = name;
alter table public.selections
  alter column group_name set not null,
  add constraint selections_group_name_check check (char_length(group_name) between 1 and 30);
create index selections_group on public.selections (group_id);
