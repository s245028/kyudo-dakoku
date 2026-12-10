// 部の立ちを一回ずつ保存し、各人の「立ち」の的中へ反映する
import {
  ANONYMOUS_ARCHER_NAME,
  countRows,
  groupPositionName,
  CLUB_DAY_MAX_SHOTS,
  isPracticeDate,
  memberClubRows,
  LINEUP_PARTS,
  toPracticeDate,
  registeredIds,
  swapTrainingMembers,
  trimRows,
  validateClubRound,
  type ClubArcher,
  type ClubRound,
  type HitContent,
  type LineupPart,
  type LineupRoster,
  type TrainingKind,
} from '../../../../packages/core/src/index.ts';
import { requireClubRecorder, type RequestContext } from '../context.ts';
import { inTransaction, type Sql } from '../db.ts';
import { AppError } from '../errors.ts';
import { stringParam, uuidParam, type Params } from '../params.ts';
import { loadSettings } from '../store.ts';
import { writeHistory } from './hits.ts';

type StoredRound = ClubRound & { revision: number; updatedAt: Date; updatedBy: string | null };

const validRevision = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isInteger(value));

async function currentRound(
  tx: Sql,
  date: string,
  part: LineupPart,
  tachi: number,
  round: number,
): Promise<StoredRound | null> {
  const [row] = await tx<
    {
      date: string;
      part: LineupPart;
      tachi: number;
      round: number;
      supplemental: boolean;
      archers: ClubArcher[];
      revision: number;
      updatedAt: Date;
      updatedBy: string | null;
    }[]
  >`
    select practice_date::text as date, part, tachi_no as tachi, round_no as round,
      supplemental, archers, revision, updated_at as "updatedAt", updated_by as "updatedBy"
    from public.club_tachi_rounds
    where practice_date = ${date} and part = ${part} and tachi_no = ${tachi}
      and round_no = ${round}`;
  return row ?? null;
}

async function syncStanding(
  tx: Sql,
  date: string,
  changedIds: readonly string[],
  actorId: string | null,
  now: Date,
) {
  if (changedIds.length === 0) return;
  const ids = [...new Set(changedIds)].sort();
  // save-hits と同じ部員行を順にロックする。
  await tx`select id from public.members where id in ${tx(ids)} order by id for update`;
  const stored = await tx<
    {
      date: string;
      part: LineupPart;
      tachi: number;
      round: number;
      supplemental: boolean;
      archers: ClubArcher[];
    }[]
  >`
    select practice_date::text as date, part, tachi_no as tachi, round_no as round,
      supplemental, archers
    from public.club_tachi_rounds where practice_date = ${date}`;
  for (const memberId of ids) {
    const rows = trimRows(memberClubRows(stored, memberId));
    const tally = countRows(rows);
    if (tally.shots > CLUB_DAY_MAX_SHOTS)
      throw new AppError(`1日の立ちの射数は${CLUB_DAY_MAX_SHOTS}射までです。`);
    const [existing] = await tx<(HitContent & { source: string })[]>`
      select mode, shots, hits, rows, source from public.hit_records
      where member_id = ${memberId} and practice_date = ${date} and category = 'standing'`;
    const after: HitContent | null = tally.shots === 0 ? null : { mode: 'shots', rows, ...tally };
    if (
      after &&
      existing?.source === 'club' &&
      existing.mode === 'shots' &&
      JSON.stringify(existing.rows) === JSON.stringify(after.rows)
    )
      continue;
    if (after === null) {
      // 射が1つもなければ、部の記録から作った「立ち」だけを消す。本人の手入力は外さない
      if (existing?.source !== 'club') continue;
      await tx`delete from public.hit_records
        where member_id = ${memberId} and practice_date = ${date} and category = 'standing'`;
    } else {
      // 既存の本人入力があっても、部の記録を正とする。
      await tx`insert into public.hit_records
        (member_id, practice_date, category, mode, shots, hits, rows, revision,
         updated_at, updated_by, source)
        values (${memberId}, ${date}, 'standing', 'shots', ${after.shots}, ${after.hits},
          ${tx.json(after.rows)}, nextval('public.hit_revision'), ${now}, ${actorId}, 'club')
        on conflict (member_id, practice_date, category) do update set
          mode = excluded.mode, shots = excluded.shots, hits = excluded.hits,
          rows = excluded.rows, revision = excluded.revision, updated_at = excluded.updated_at,
          updated_by = excluded.updated_by, source = excluded.source`;
    }
    await writeHistory(tx, {
      memberId,
      date,
      category: 'standing',
      before: existing ?? null,
      after,
      actorId,
      now,
    });
  }
}

function dateParam(params: Params, now: Date): string {
  const date = stringParam(params, 'date');
  if (!isPracticeDate(date) || date > toPracticeDate(now)) {
    throw new AppError('日付を確認してください。');
  }
  return date;
}

async function validateClubDate(tx: Sql, date: string) {
  const settings = await loadSettings(tx);
  if (settings.hitStartDate === null || date < settings.hitStartDate) {
    throw new AppError('的中の記録を始める日より前は記録できません。');
  }
}

/** 1立ち・1回だけを保存する。別の立ちへの同時入力は順に処理して合計する。 */
export async function saveClubTachi(context: RequestContext, params: Params) {
  const checked = validateClubRound(params['record']);
  if (!checked.ok) throw new AppError(checked.message);
  const input = checked.value;
  if (!Object.hasOwn(params, 'baseRevision') || !validRevision(params['baseRevision']))
    throw new AppError('記録の番号が正しくありません。');
  const base = params['baseRevision'];
  return inTransaction(context.sql, async (tx) => {
    const actor = await requireClubRecorder(tx, context.userId);
    const date = dateParam({ date: input.date }, context.now);
    await validateClubDate(tx, date);
    await tx`select pg_advisory_xact_lock(hashtext(${`club-tachi:${date}`}))`;
    const current = await currentRound(tx, date, input.part, input.tachi, input.round);
    if ((current?.revision ?? null) !== base) return { conflict: true, current };
    const ids = input.archers.flatMap((archer) =>
      archer.memberId === null ? [] : [archer.memberId],
    );
    // 匿名の欄（部員を削除した人）は、いまの記録にある数までしか残せない
    const anonymousBefore =
      current?.archers.filter((archer) => archer.memberId === null).length ?? 0;
    if (input.archers.length - ids.length > anonymousBefore) {
      throw new AppError('匿名の欄は増やせません。');
    }
    const members = ids.length
      ? await tx<{ id: string; name: string; enrolled: boolean }[]>`
      select id, name, (approved and status in ('active', 'retired')) as enrolled
      from public.members where id in ${tx(ids)}`
      : [];
    // すでに記録にいる人は、休部・卒業になっても、そのまま残せる
    const already = new Set(current?.archers.flatMap((archer) => archer.memberId ?? []));
    if (
      members.length !== ids.length ||
      members.some((member) => !member.enrolled && !already.has(member.id))
    ) {
      throw new AppError('名簿にいない人が入っています。');
    }
    const names = new Map(members.map((member) => [member.id, member.name]));
    const archers: ClubArcher[] = input.archers.map((archer, index) => ({
      memberId: archer.memberId,
      name: archer.memberId === null ? ANONYMOUS_ARCHER_NAME : names.get(archer.memberId)!,
      position: groupPositionName(index, input.archers.length),
      shots: archer.shots,
    }));
    const [saved] = await tx<{ revision: number }[]>`
      insert into public.club_tachi_rounds
        (practice_date, part, tachi_no, round_no, supplemental, archers, revision, updated_at,
         updated_by)
      values (${date}, ${input.part}, ${input.tachi}, ${input.round}, ${input.supplemental},
        ${tx.json(archers)}, nextval('public.club_tachi_revision'), ${context.now}, ${actor.id})
      on conflict (practice_date, part, tachi_no, round_no) do update set
        supplemental = excluded.supplemental, archers = excluded.archers,
        revision = excluded.revision, updated_at = excluded.updated_at, updated_by = excluded.updated_by
      returning revision`;
    await syncStanding(
      tx,
      date,
      [...(current?.archers.flatMap((archer) => archer.memberId ?? []) ?? []), ...ids],
      actor.id,
      context.now,
    );
    return { conflict: false, revision: saved!.revision };
  });
}

export async function deleteClubTachi(context: RequestContext, params: Params) {
  const date = dateParam(params, context.now);
  const part = params['part'];
  const tachi = params['tachi'];
  const round = params['round'];
  if (
    !LINEUP_PARTS.some((candidate) => candidate === part) ||
    typeof tachi !== 'number' ||
    !Number.isSafeInteger(tachi) ||
    tachi < 1 ||
    typeof round !== 'number' ||
    !Number.isSafeInteger(round) ||
    round < 1 ||
    !Object.hasOwn(params, 'baseRevision') ||
    !validRevision(params['baseRevision'])
  )
    throw new AppError('立ちの指定が正しくありません。');
  return inTransaction(context.sql, async (tx) => {
    const actor = await requireClubRecorder(tx, context.userId);
    await validateClubDate(tx, date);
    await tx`select pg_advisory_xact_lock(hashtext(${`club-tachi:${date}`}))`;
    const current = await currentRound(tx, date, part as LineupPart, tachi, round);
    if ((current?.revision ?? null) !== params['baseRevision']) return { conflict: true, current };
    if (!current) return { conflict: false };
    await tx`delete from public.club_tachi_rounds
      where practice_date = ${date} and part = ${part as LineupPart} and tachi_no = ${tachi}
        and round_no = ${round}`;
    await syncStanding(
      tx,
      date,
      current.archers.flatMap((archer) => archer.memberId ?? []),
      actor.id,
      context.now,
    );
    return { conflict: false };
  });
}

// ── 登録メンバーの入れ替え ─────────────────────────────────

/** 強練の立ち順（今日の分）を、入れ替えのためにロックして読む */
async function lockTrainingLineup(
  tx: Sql,
  date: string,
  part: LineupPart,
): Promise<{ groups: string[][]; training: TrainingKind; roster: LineupRoster }> {
  await tx`select pg_advisory_xact_lock(hashtext(${`lineup:${date}:${part}`}))`;
  const [row] = await tx<
    { groups: string[][]; training: TrainingKind | null; roster: LineupRoster | null }[]
  >`
    select groups, training, training_roster as roster
    from public.lineups where practice_date = ${date} and part = ${part} for update`;
  if (!row?.training || !row.roster) {
    throw new AppError('強練の立ち順がありません。立ち順を作ってから入れ替えてください。');
  }
  return { groups: row.groups, training: row.training, roster: row.roster };
}

/**
 * 登録メンバーの2人を入れ替える（次の回から）。スタメンの中・控えの中・スタメンと控えの間のどれでもよい。
 * 立ち順にも同じ入れ替えが入る（その日だけ）。入れ替えの記録は残さず、今の並びだけが残る
 */
export async function swapClubMembers(context: RequestContext, params: Params) {
  const date = stringParam(params, 'date');
  if (date !== toPracticeDate(context.now)) {
    throw new AppError('日付が変わりました。画面を開き直してください。');
  }
  const part = LINEUP_PARTS.find((candidate) => candidate === params['part']);
  if (!part) throw new AppError('立ち順の指定が正しくありません。');
  const first = uuidParam(params, 'a');
  const second = uuidParam(params, 'b');
  await inTransaction(context.sql, async (tx) => {
    const actor = await requireClubRecorder(tx, context.userId);
    const lineup = await lockTrainingLineup(tx, date, part);
    const checked = swapTrainingMembers({
      kind: lineup.training,
      groups: lineup.groups,
      registered: registeredIds(lineup.roster),
      a: first,
      b: second,
    });
    if (!checked.ok) throw new AppError(checked.message);
    await tx`update public.lineups set groups = ${tx.json(checked.groups)},
      updated_at = ${context.now}, updated_by = ${actor.id}
      where practice_date = ${date} and part = ${part}`;
  });
  return {};
}
