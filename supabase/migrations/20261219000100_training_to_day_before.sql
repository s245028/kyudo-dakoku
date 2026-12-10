-- 強練の期間の終わりを、最後の大会の最終日から「最後の大会の初日の前日」に変える。
-- 大会の日は強練ではなく大会なので、強練の登録メンバーを大会の日に扱わないため。
-- 保存済みの選考の training_to を、tournaments の from の最大 - 1 日にし直す
-- （開始日より前になる、または大会がなければ null。packages/core の trainingPeriod と同じ決まり）。
-- 強練の自動の変更（exceptions.source = 'training'）は、選考の保存と毎晩の入れ直しで直るので、ここでは触らない
update public.selections s
set training_to = case
  when s.training_from is null then s.training_to
  else (
    select case when last_start - 1 >= s.training_from then last_start - 1 end
    from (
      select max((tournament ->> 'from')::date) as last_start
      from jsonb_array_elements(s.tournaments) as tournament
    ) as last_tournament
  )
end
where s.training_from is not null;
