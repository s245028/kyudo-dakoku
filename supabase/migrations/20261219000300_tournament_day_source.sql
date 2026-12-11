-- 大会の日の出欠の自動の変更（exceptions.source = 'tournament'）を持てるようにする。
-- 大会に出る人（登録メンバー・手で足した付き添い）は、その日が「対象外」（公欠と同じ日の休み）、
-- 大会に出ない人の部活を「なし」と決めた大会の日は、全員の休みにする。
-- 強練（source = 'training'）と同じく、システムが入れた行で、人は直さず、夜の処理と選考・大会の日の保存で入れ直す
alter table public.exceptions drop constraint exceptions_source_check;
alter table public.exceptions
  add constraint exceptions_source_check check (source in ('training', 'tournament'));
