// 強練の期間に、登録メンバーを後半にする自動の変更（`exceptions.source = 'training'`）を入れ直す
import { trainingDays, type Tournament } from '../../../packages/core/src/index.ts';
import type { Sql } from './db.ts';

/** 自動の変更に付ける、画面の「理由」 */
const TRAINING_MEMO = '強練';

type TrainingSelection = {
  id: string;
  tournaments: Tournament[];
  trainingFrom: string | null;
  starters: number | null;
};

/**
 * 今日以降の自動の変更を消して、選考の設定どおりに入れ直す。
 * 登録メンバー（現役でメンバーの印がある人）に、期間中の日ごとに「5コマ（後半）」を入れる。
 * 同じ日に、人が入れた予定の変更・休み・申請がある人には入れない（人の入力を優先する）。
 * 選考を保存・削除したときに呼ぶ
 */
export async function syncTrainingDays(tx: Sql, today: string): Promise<void> {
  // メンバーを発表した選考だけ。発表の日の前は、出欠の区分が変わって気づかれないよう、何も入れない
  await tx`delete from public.exceptions where source = 'training' and date >= ${today}`;
  const selections = await tx<TrainingSelection[]>`
    select id, tournaments, training_from::text as "trainingFrom", starters
    from public.selections
    where training_from is not null and starters is not null
      and announce_on is not null and announce_on <= ${today}`;
  if (selections.length === 0) return;
  const registered = await Promise.all(
    selections.map(async (selection) => {
      const rows = await tx<{ id: string }[]>`
        select m.id from public.selection_members sm
        join public.members m on m.id = sm.member_id
        where sm.selection_id = ${selection.id} and sm.selected and m.approved and m.status = 'active'`;
      return rows.map((row) => row.id);
    }),
  );
  const days = trainingDays(selections, registered, today);
  if (days.length === 0) return;
  const dates = days.map((day) => day.date);
  const memberIds = days.map((day) => day.memberId);
  await tx`
    insert into public.exceptions (date, member_id, kind, memo, source)
    select d.date, d.member_id, 'koma5', ${TRAINING_MEMO}, 'training'
    from unnest(${dates}::date[], ${memberIds}::uuid[]) as d(date, member_id)
    where not exists (
      select 1 from public.exceptions e
      where e.date = d.date and e.member_id = d.member_id
        and e.kind in ('day_off', 'no_koma', 'koma4', 'koma5')
    )`;
}
