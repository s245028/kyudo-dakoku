-- 入れ替えの履歴は残さないことにしたので、使わなくなった列を消す
alter table public.lineups drop column training_swaps;
