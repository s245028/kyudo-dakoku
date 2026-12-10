-- 的中の記録の射数の上限を、200射（50立ち）から400射（100立ち）にする。
-- 1件は、1人の1日の1区分。部の立ちの記録の1日の上限（200射）は、Edge Function 側の決まりのまま
alter table public.hit_records drop constraint hit_records_shots_check;
alter table public.hit_records add constraint hit_records_shots_check check (shots between 1 and 400);
