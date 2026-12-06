-- 名簿の画面が読む、苗字・名前・ふりがなの列を、読める権限に足す（20261211000100_name_kana.sql で足した列）。
-- 列ごとの権限にしているので、足した列には権限が付いておらず、名簿と罰の管理が「通信できませんでした」になっていた。
-- 行を読める人（自分の行と、主将・副将・副務・管理者）は、これまでの権限の決まりのままで変わらない
grant select (family_name, given_name, family_kana, given_kana) on public.members to authenticated;
