-- 名簿に、苗字・名前と、それぞれのふりがなを分けて持たせる。
-- 苗字と名前をくっつけて登録する人や、全角の空白で登録する人が出ても、並びや表示がそろうようにする。
-- `name` は「苗字 名前」（半角の空白1つ）として、これまでどおり残す。ふりがなはメンバー発表を五十音順に並べるのに使う

alter table public.members
  add column family_name text check (family_name is null or char_length(family_name) between 1 and 14),
  add column given_name text check (given_name is null or char_length(given_name) between 1 and 14),
  add column family_kana text check (family_kana is null or char_length(family_kana) between 1 and 20),
  add column given_kana text check (given_kana is null or char_length(given_kana) between 1 and 20);

-- いまの名簿は、名前の最初の空白（半角・全角）で、苗字と名前に分ける。空白がない人は、このままにする
update public.members set
  family_name = split_part(regexp_replace(name, '[[:space:]　]+', ' ', 'g'), ' ', 1),
  given_name = nullif(
    substr(
      regexp_replace(name, '[[:space:]　]+', ' ', 'g'),
      length(split_part(regexp_replace(name, '[[:space:]　]+', ' ', 'g'), ' ', 1)) + 2
    ),
    ''
  )
where regexp_replace(name, '[[:space:]　]+', ' ', 'g') like '% %'
  and char_length(split_part(regexp_replace(name, '[[:space:]　]+', ' ', 'g'), ' ', 1)) <= 14;

-- 部員の一覧（名前の引き当て用）にも、ふりがなを足す。苗字と名前の両方があるときだけ「苗字 名前」の形にする
create or replace function public.member_directory() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select private.is_approved_member()) then (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.name,
      'nameKana', case when m.family_kana is not null and m.given_kana is not null
        then m.family_kana || ' ' || m.given_kana end,
      'grade', m.grade, 'gender', m.gender, 'status', m.status
    ) order by m.student_no), '[]'::jsonb)
    from public.members m
    where m.approved
      or exists (select 1 from public.hit_records h where h.member_id = m.id)
  ) else '[]'::jsonb end
$$;
