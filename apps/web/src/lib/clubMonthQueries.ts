// 出欠タブのカレンダーに重ねる、部の予定の1か月ぶん（休み・行事・強練・選考の大会と期間）
import { addMonths, type Month, type ScheduleEntry, type StoredClubEvent } from '@kyudo/core';
import { loadSelections, type StoredSelection } from './clubTachiQueries.ts';
import { loadEvents, loadSchedule } from './queries.ts';

export type ClubMonthData = {
  month: Month;
  entries: ScheduleEntry[];
  events: StoredClubEvent[];
  selections: StoredSelection[];
};

/** 休みと行事は、前の月から続くものも見るため、1か月前から読む */
export async function loadClubMonth(month: Month): Promise<ClubMonthData> {
  const since = `${addMonths(month, -1)}-01`;
  const [entries, events, selections] = await Promise.all([
    loadSchedule(since),
    loadEvents(since),
    loadSelections(),
  ]);
  return { month, entries, events, selections };
}
