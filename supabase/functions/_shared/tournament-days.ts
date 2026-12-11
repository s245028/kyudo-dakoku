// 大会の日の出欠の自動の変更（`exceptions.source = 'tournament'`）を入れ直す。
// 大会に出る人 → その日が「対象外」（`day_off`）。大会に出ない人の部活が「なし」の大会 → その日は全員の休み。
// 人が入れた同じ日・同じ人の休みがあれば、入れない（人の入力を優先する）
import {
  tournamentClubOffMemo,
  tournamentDays,
  tournamentMemo,
  type Tournament,
  type TournamentDaySource,
} from '../../../packages/core/src/index.ts';
import type { Sql } from './db.ts';

type GroupRow = {
  id: string;
  groupId: string;
  tournaments: Tournament[];
  announceOn: string | null;
};

/**
 * 今日以降の自動の変更を消して、選考の大会どおりに入れ直す。
 * 同じ大会（`group_id`）の男子・女子の選考は、大会の日程・出ない人の部活・手で足した人を共有しているので、
 * 1つの大会として扱い、登録メンバーは男子・女子の選考の分を合わせる。
 * 選考・大会の日の保存と、夜の処理で呼ぶ
 */
export async function syncTournamentDays(tx: Sql, today: string): Promise<void> {
  await tx`delete from public.exceptions where source = 'tournament' and date >= ${today}`;
  const rows = await tx<GroupRow[]>`
    select id, group_id as "groupId", tournaments, announce_on::text as "announceOn"
    from public.selections where jsonb_array_length(tournaments) > 0 order by date_from`;
  if (rows.length === 0) return;
  const registered = new Map<string, Set<string>>();
  for (const row of rows) {
    const members = await tx<{ id: string }[]>`
      select m.id from public.selection_members sm
      join public.members m on m.id = sm.member_id
      where sm.selection_id = ${row.id} and sm.selected and m.approved and m.status = 'active'`;
    const ids = registered.get(row.groupId) ?? new Set<string>();
    for (const member of members) ids.add(member.id);
    registered.set(row.groupId, ids);
  }
  const sources: TournamentDaySource[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    // 大会の日程などは、同じ大会の選考で同じ。1つの大会として1回だけ数える
    if (seen.has(row.groupId)) continue;
    seen.add(row.groupId);
    const announced = row.announceOn !== null && row.announceOn <= today;
    for (const tournament of row.tournaments) {
      sources.push({
        name: tournament.name,
        from: tournament.from,
        to: tournament.to,
        clubPractice: tournament.clubPractice ?? null,
        extraMemberIds: tournament.extraMemberIds ?? [],
        announced,
        registeredIds: [...(registered.get(row.groupId) ?? [])],
      });
    }
  }
  const { attending, clubOff } = tournamentDays(sources, today);
  if (attending.length > 0) {
    await tx`
      insert into public.exceptions (date, member_id, kind, memo, source)
      select d.date, d.member_id, 'day_off', d.memo, 'tournament'
      from unnest(${attending.map((day) => day.date)}::date[], ${attending.map((day) => day.memberId)}::uuid[],
        ${attending.map((day) => tournamentMemo(day))}::text[]) as d(date, member_id, memo)
      where exists (select 1 from public.members m where m.id = d.member_id and m.approved)
        and not exists (
          select 1 from public.exceptions e
          where e.date = d.date and e.member_id = d.member_id and e.kind = 'day_off'
        )`;
  }
  if (clubOff.length > 0) {
    await tx`
      insert into public.exceptions (date, member_id, kind, memo, source)
      select d.date, null, 'day_off', d.memo, 'tournament'
      from unnest(${clubOff.map((day) => day.date)}::date[],
        ${clubOff.map((day) => tournamentClubOffMemo(day))}::text[]) as d(date, memo)
      where not exists (
        select 1 from public.exceptions e
        where e.date = d.date and e.member_id is null and e.kind = 'day_off'
      )`;
  }
}
