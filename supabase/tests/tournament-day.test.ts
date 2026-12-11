// 大会の日の出欠：大会に出る人は「対象外」、出ない人は大会ごとに部活あり・なし
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { toInstant } from '../../packages/core/src/index.ts';
import { runNightly } from '../functions/_shared/nightly.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
/** 月曜（曜日のルールがある日） */
const DAY = '2026-11-30';
const NOW = toInstant(DAY, '12:00');
type Who = 'captain' | 'vice' | 'picked' | 'other' | 'extra';
const ROLES = {
  captain: 'captain',
  vice: 'vice',
  picked: 'member',
  other: 'member',
  extra: 'member',
} as const;
const devices = {} as Record<Who, Device>;
const ids = {} as Record<Who, string>;

const run = (who: Who, action: string, params: object) =>
  runAction(
    { sql, userId: devices[who].userId, now: NOW },
    action,
    params as Record<string, unknown>,
  );

const selection = (announceOn: string | null) => ({
  id: '',
  name: '男子選考',
  gender: 'male',
  from: '2026-11-10',
  to: '2026-11-20',
  countShots: 8,
  requiredShots: 4,
  places: 3,
  includeCompleted: false,
  supplementUntil: '2026-11-21',
  memo: '',
  tournaments: [{ name: '県大会', from: DAY, to: DAY }],
  trainingFrom: null,
  starters: null,
  announceOn,
  members: [
    {
      memberId: ids.picked,
      name: '',
      gender: 'male',
      reason: null,
      hasReason: false,
      selected: true,
    },
    {
      memberId: ids.other,
      name: '',
      gender: 'male',
      reason: null,
      hasReason: false,
      selected: false,
    },
  ],
});

const saveSelection = (announceOn: string | null) =>
  run('captain', 'selection-save', { selection: selection(announceOn), baseRevision: null });

const groupId = async () => {
  const [row] = await sql<{ id: string }[]>`select group_id as id from public.selections`;
  return row!.id;
};
const saveDay = async (change: object, who: Who = 'captain') =>
  run(who, 'tournament-day-save', {
    groupId: await groupId(),
    from: DAY,
    clubPractice: 'on',
    extraMemberIds: [],
    ...change,
  });

const tournamentRows = () =>
  sql<{ member: string | null; memo: string }[]>`
    select member_id::text as member, memo from public.exceptions
    where source = 'tournament' and date = ${DAY} order by member_id nulls first`;
const judge = async () => {
  await runNightly(sql, toInstant(DAY, '22:15'));
  return sql<{ member: string; result: string }[]>`
    select member_id::text as member, final_result as result from public.attendance
    where practice_date = ${DAY}`;
};
const penaltyOf = async (who: Who) => {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.penalties where member_id = ${ids[who]}`;
  return row!.count;
};

beforeEach(async () => {
  await clearRecords(sql);
  for (const who of Object.keys(ROLES) as Who[]) {
    devices[who] = await signInDevice();
    ids[who] = (
      await insertMember(sql, { name: who, role: ROLES[who], auth_user_id: devices[who].userId })
    ).id;
  }
});
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

describe('大会に出る人', () => {
  it('発表後は登録メンバーが、大会の日の「対象外」になり、来なくても罰がつかない。出ない人（未決）は今までどおり判定される', async () => {
    await saveSelection('2026-11-25');

    expect(await tournamentRows()).toEqual([{ member: ids.picked, memo: '大会：県大会' }]);
    const judged = await judge();
    expect(judged.find((row) => row.member === ids.picked)?.result).toBe('exempt');
    expect(await penaltyOf('picked')).toBe(0);
    expect(judged.find((row) => row.member === ids.other)?.result).not.toBe('exempt');
    expect(await penaltyOf('other')).toBeGreaterThan(0);
  });

  it('発表前は登録メンバーを入れない。手で足した人だけが「公欠」と書かれて対象外になる', async () => {
    await saveSelection(null);
    await saveDay({ extraMemberIds: [ids.extra] });

    expect(await tournamentRows()).toEqual([{ member: ids.extra, memo: '公欠' }]);
    await judge();
    expect(await penaltyOf('extra')).toBe(0);
    expect(await penaltyOf('picked')).toBeGreaterThan(0);
  });

  it('発表後に手で足した人は「大会：県大会」と書かれる', async () => {
    await saveSelection('2026-11-25');
    await saveDay({ extraMemberIds: [ids.extra] });

    const rows = await tournamentRows();
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        { member: ids.extra, memo: '大会：県大会' },
        { member: ids.picked, memo: '大会：県大会' },
      ]),
    );
  });

  it('人が入れた同じ日の休みがあれば、大会の対象外は入れない', async () => {
    await sql`insert into public.exceptions (date, member_id, kind, memo)
      values (${DAY}, ${ids.picked}, 'day_off', '試験')`;
    await saveSelection('2026-11-25');

    expect(await tournamentRows()).toEqual([]);
  });
});

describe('大会に出ない人', () => {
  it('部活なしにすると、その日は全員の休み。出欠の行も罰もできない', async () => {
    await saveSelection('2026-11-25');
    await saveDay({ clubPractice: 'off' });

    expect(await tournamentRows()).toEqual([
      { member: null, memo: '大会：県大会（部活なし）' },
      { member: ids.picked, memo: '大会：県大会' },
    ]);
    expect(await judge()).toEqual([]);
    expect(await penaltyOf('other')).toBe(0);
  });

  it('部活ありを選ぶと、出ない人はいつもの時間で判定される', async () => {
    await saveSelection('2026-11-25');
    await saveDay({ clubPractice: 'on' });

    const judged = await judge();
    expect(judged.find((row) => row.member === ids.other)).toBeDefined();
    expect(await penaltyOf('other')).toBeGreaterThan(0);
  });

  it('選考を保存し直しても、出ない人の部活と手で足した人は残る', async () => {
    await saveSelection('2026-11-25');
    await saveDay({ clubPractice: 'off', extraMemberIds: [ids.extra] });
    const [row] = await sql<{ id: string; revision: number }[]>`
      select id, revision from public.selections`;

    await run('captain', 'selection-save', {
      selection: { ...selection('2026-11-25'), id: row!.id },
      baseRevision: row!.revision,
    });

    const [saved] = await sql`select tournaments from public.selections`;
    expect(saved!['tournaments']).toMatchObject([
      { name: '県大会', clubPractice: false, extraMemberIds: [ids.extra] },
    ]);
  });
});

describe('権限と、システムが入れた行', () => {
  it('副務・部員は大会の日の出欠を決められない', async () => {
    await saveSelection('2026-11-25');
    expect((await saveDay({ clubPractice: 'off' }, 'vice')).ok).toBe(false);
    expect((await saveDay({ clubPractice: 'off' }, 'picked')).ok).toBe(false);
  });

  it('出ない人の部活を選ばないと保存できない', async () => {
    await saveSelection('2026-11-25');
    expect((await saveDay({ clubPractice: '' })).ok).toBe(false);
  });

  it('システムが入れた大会の行は、予定の削除では消せない', async () => {
    await saveSelection('2026-11-25');
    await saveDay({ clubPractice: 'off' });
    const rows = await sql<{ id: string }[]>`
      select id from public.exceptions where source = 'tournament'`;

    await run('captain', 'schedule-delete', { ids: rows.map((row) => row.id) });

    expect(await tournamentRows()).toHaveLength(2);
  });
});
