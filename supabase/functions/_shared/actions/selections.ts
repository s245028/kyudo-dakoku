// 選考の設定、対象者、補充理由とメンバーの印
import {
  carryTournamentFields,
  selectionsOverlap,
  toPracticeDate,
  trainingPeriod,
  validateSelection,
  type Selection,
  type SelectionMember,
  type Tournament,
} from '../../../../packages/core/src/index.ts';
import { requireSelectionManager, type RequestContext } from '../context.ts';
import { inTransaction, type Sql } from '../db.ts';
import { syncTournamentDays } from '../tournament-days.ts';
import { syncTrainingDays } from '../training-days.ts';
import { AppError } from '../errors.ts';
import { stringParam, uuidListParam, uuidParam, type Params } from '../params.ts';

type StoredSelection = {
  id: string;
  groupId: string;
  gender: Selection['gender'];
  from: string;
  to: string;
  revision: number;
};

const validRevision = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isInteger(value));
const validId = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function parseInput(params: Params): Selection {
  const raw = params['selection'];
  if (typeof raw !== 'object' || raw === null) throw new AppError('選考の設定が正しくありません。');
  const input = raw as Selection;
  // 強練の項目がない古い画面からの保存は、「決めていない」として扱う
  input.tournaments ??= [];
  input.trainingFrom ??= null;
  input.starters ??= null;
  input.announceOn ??= null;
  // 大会の項目がない古い画面からの保存は、その選考だけの大会として扱う
  input.groupId ??= crypto.randomUUID();
  input.groupName ??= typeof input.name === 'string' ? input.name.trim().slice(0, 30) : '';
  if (typeof input.id !== 'string' || (input.id && !validId(input.id)))
    throw new AppError('選考の指定が正しくありません。');
  if (
    !Array.isArray(input.members) ||
    typeof input.name !== 'string' ||
    typeof input.memo !== 'string' ||
    typeof input.includeCompleted !== 'boolean'
  ) {
    throw new AppError('選考の設定が正しくありません。');
  }
  const checked = validateSelection(input);
  if (!checked.ok) throw new AppError(checked.message);
  for (const member of input.members) {
    if (
      typeof member.memberId !== 'string' ||
      (member.reason !== null && typeof member.reason !== 'string') ||
      typeof member.selected !== 'boolean'
    )
      throw new AppError('対象者の設定が正しくありません。');
  }
  return input;
}

async function validateMembers(tx: Sql, input: Selection): Promise<SelectionMember[]> {
  const ids = input.members.map((member) => member.memberId);
  if (ids.length === 0) return [];
  const found = await tx<{ id: string; name: string; gender: 'male' | 'female' }[]>`
    select id, name, gender from public.members
    where id in ${tx(ids)} and approved and status in ('active', 'retired')`;
  if (found.length !== ids.length) throw new AppError('対象者に名簿にいない人がいます。');
  const byId = new Map(found.map((member) => [member.id, member]));
  // 性別が対象と合わない人は、名前を出して知らせる（どの人を外せばよいか分かるように）
  const mismatched =
    input.gender === 'both'
      ? []
      : found.filter((person) => person.gender !== input.gender).map((person) => person.name);
  if (mismatched.length > 0) {
    throw new AppError(`対象の性別と一致しない部員がいます：${mismatched.join('、')}`);
  }
  return input.members.map((member) => {
    const person = byId.get(member.memberId)!;
    return {
      ...member,
      name: person.name,
      gender: person.gender,
      reason: member.reason?.trim() || null,
    };
  });
}

async function readStored(tx: Sql, id: string): Promise<StoredSelection | null> {
  const [row] = await tx<StoredSelection[]>`
    select id, group_id as "groupId", gender, date_from::text as "from", date_to::text as "to", revision
    from public.selections where id = ${id}`;
  return row ?? null;
}

export async function saveSelection(context: RequestContext, params: Params) {
  const input = parseInput(params);
  if (!Object.hasOwn(params, 'baseRevision') || !validRevision(params['baseRevision']))
    throw new AppError('選考の番号が正しくありません。');
  return inTransaction(context.sql, async (tx) => {
    const actor = await requireSelectionManager(tx, context.userId);
    await tx`select pg_advisory_xact_lock(hashtext('selection-config'))`;
    const existing = input.id ? await readStored(tx, input.id) : null;
    if ((existing?.revision ?? null) !== params['baseRevision']) {
      return { conflict: true, current: existing };
    }
    const overlaps = await tx<StoredSelection[]>`
      select id, gender, date_from::text as "from", date_to::text as "to", revision
      from public.selections where id <> ${input.id || '00000000-0000-0000-0000-000000000000'}`;
    if (overlaps.some((other) => selectionsOverlap(input, other))) {
      throw new AppError('期間と対象が重なる選考があります。');
    }
    // 大会に出ない人の部活・手で足した人は、選考の画面からは変えないので、保存済みの値を引き継ぐ（日付が同じ大会）
    const [groupStored] = await tx<{ tournaments: Tournament[] }[]>`
      select tournaments from public.selections
      where group_id = ${existing?.groupId ?? input.groupId} limit 1`;
    input.tournaments = carryTournamentFields(input.tournaments, groupStored?.tournaments ?? []);
    const members = await validateMembers(tx, input);
    // 同じ大会に、同じ対象（男子・女子）の選考を2つ作らない
    const [sameGender] = await tx<{ id: string }[]>`
      select id from public.selections
      where group_id = ${existing?.groupId ?? input.groupId} and gender = ${input.gender}
        and id <> ${input.id || '00000000-0000-0000-0000-000000000000'}`;
    if (sameGender) throw new AppError('この大会に、同じ対象の選考がすでにあります。');
    const [saved] = existing
      ? await tx<{ id: string; revision: number }[]>`
      update public.selections set
        name = ${input.name.trim()}, group_name = ${input.groupName.trim()},
        gender = ${input.gender}, date_from = ${input.from},
        date_to = ${input.to}, count_shots = ${input.countShots},
        required_shots = ${input.requiredShots}, places = ${input.places},
        include_completed = ${input.includeCompleted}, supplement_until = ${input.supplementUntil},
        memo = ${input.memo}, tournaments = ${tx.json(input.tournaments)},
        training_from = ${input.trainingFrom}, starters = ${input.starters},
        training_to = ${trainingPeriod(input)?.to ?? null}, announce_on = ${input.announceOn},
        revision = nextval('public.selection_revision'),
        updated_at = ${context.now}, updated_by = ${actor.id}
      where id = ${input.id} returning id, revision`
      : await tx<{ id: string; revision: number }[]>`
      insert into public.selections
        (name, group_id, group_name, gender, date_from, date_to, count_shots, required_shots, places,
         include_completed, supplement_until, memo, tournaments, training_from, starters,
         training_to, announce_on, revision, updated_at, updated_by)
      values (${input.name.trim()}, ${input.groupId}, ${input.groupName.trim()}, ${input.gender},
        ${input.from}, ${input.to},
        ${input.countShots}, ${input.requiredShots}, ${input.places}, ${input.includeCompleted},
        ${input.supplementUntil}, ${input.memo}, ${tx.json(input.tournaments)},
        ${input.trainingFrom}, ${input.starters}, ${trainingPeriod(input)?.to ?? null},
        ${input.announceOn},
        nextval('public.selection_revision'),
        ${context.now}, ${actor.id}) returning id, revision`;
    // 大会の名前・日程・強練の開始日・公開する日は、同じ大会の選考（男子・女子）で共通。
    // 順番を待たずに保存できるよう、ほかの選考の番号は変えない
    await tx`update public.selections set
        group_name = ${input.groupName.trim()}, tournaments = ${tx.json(input.tournaments)},
        training_from = ${input.trainingFrom}, training_to = ${trainingPeriod(input)?.to ?? null},
        announce_on = ${input.announceOn}
      where group_id = (select group_id from public.selections where id = ${saved!.id})
        and id <> ${saved!.id}`;
    await tx`delete from public.selection_members where selection_id = ${saved!.id}`;
    for (const member of members) {
      await tx`insert into public.selection_members (selection_id, member_id, reason, selected)
        values (${saved!.id}, ${member.memberId}, ${member.reason}, ${member.selected})`;
    }
    await syncTrainingDays(tx, toPracticeDate(context.now));
    await syncTournamentDays(tx, toPracticeDate(context.now));
    return { conflict: false, id: saved!.id, revision: saved!.revision };
  });
}

export async function deleteSelection(context: RequestContext, params: Params) {
  const id = stringParam(params, 'id');
  if (
    !validId(id) ||
    !Object.hasOwn(params, 'baseRevision') ||
    !validRevision(params['baseRevision'])
  )
    throw new AppError('選考の指定が正しくありません。');
  return inTransaction(context.sql, async (tx) => {
    await requireSelectionManager(tx, context.userId);
    await tx`select pg_advisory_xact_lock(hashtext('selection-config'))`;
    const existing = await readStored(tx, id);
    if ((existing?.revision ?? null) !== params['baseRevision']) {
      return { conflict: true, current: existing };
    }
    if (existing) await tx`delete from public.selections where id = ${id}`;
    await syncTrainingDays(tx, toPracticeDate(context.now));
    await syncTournamentDays(tx, toPracticeDate(context.now));
    return { conflict: false };
  });
}

/** 一度に比べられる人数 */
const COMPARE_MAX = 8;

type CompareCategory = 'standing' | 'drill' | 'self';

/**
 * 選考の比較用に、選んだ人の普段の練習の的中と罰の記録を返す。
 * 他の人の的中の内訳や罰は、ふだんは読めないので、選考を扱う人だけに渡す。
 * 期間は、選考の開始日から補充の期限まで。
 */
export async function compareSelectionMembers(context: RequestContext, params: Params) {
  const id = uuidParam(params, 'selectionId');
  const memberIds = uuidListParam(params, 'memberIds');
  if (memberIds.length > COMPARE_MAX)
    throw new AppError(`比べられるのは${COMPARE_MAX}人までです。`);
  return inTransaction(context.sql, async (tx) => {
    await requireSelectionManager(tx, context.userId);
    const [selection] = await tx<{ from: string; until: string }[]>`
      select date_from::text as "from", supplement_until::text as until
      from public.selections where id = ${id}`;
    if (!selection) throw new AppError('選考が見つかりません。');
    const hits = await tx<
      { memberId: string; category: CompareCategory; shots: number; hits: number }[]
    >`
      select member_id as "memberId", category, sum(shots)::int as shots, sum(hits)::int as hits
      from public.hit_records
      where member_id in ${tx(memberIds)}
        and practice_date between ${selection.from} and ${selection.until}
        -- 部の立ちの記録は選考の集計に入っているので、普段の練習からは外す
        and source = 'manual'
      group by member_id, category`;
    const penalties = await tx<
      {
        memberId: string;
        date: string;
        reason: string;
        baseCount: number;
        completed: boolean;
      }[]
    >`
      select member_id as "memberId", practice_date::text as date, reason,
        base_count as "baseCount", completed_on is not null as completed
      from public.penalties
      where member_id in ${tx(memberIds)}
        and practice_date between ${selection.from} and ${selection.until}
      order by practice_date, created_at`;
    return {
      members: memberIds.map((memberId) => ({
        memberId,
        hits: hits
          .filter((row) => row.memberId === memberId)
          .map(({ category, shots, hits: count }) => ({ category, shots, hits: count })),
        penalties: penalties
          .filter((row) => row.memberId === memberId)
          .map(({ date, reason, baseCount, completed }) => ({
            date,
            reason,
            baseCount,
            completed,
          })),
      })),
    };
  });
}
