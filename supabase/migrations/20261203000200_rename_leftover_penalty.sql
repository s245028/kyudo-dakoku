-- 罰の種類「私物の出しっぱなし」を「出しっぱなし」に短くする（罰タブのタグに収まるように）。
-- 既についている罰の理由も on update cascade で変わる。すでに名前を変えていれば何もしない。
update public.penalty_types set reason = '出しっぱなし' where reason = '私物の出しっぱなし';
