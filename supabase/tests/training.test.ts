import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, toInstant, toPracticeDate } from '../../packages/core/src/index.ts';
import { runNightly } from '../functions/_shared/nightly.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
const TODAY = toPracticeDate(new Date());
const NOW = toInstant(TODAY, '18:00');
const LAST = addDays(TODAY, 2);
let captain: Device;
let ids: { captain: string; picked: string; other: string };

const run = (action: string, params: object) =>
  runAction({ sql, userId: captain.userId, now: NOW }, action, params as Record<string, unknown>);
const selection = (change: object = {}) => ({
  id: '',
  name: '男子選考',
  gender: 'male',
  from: addDays(TODAY, -10),
  to: addDays(TODAY, -5),
  countShots: 8,
  requiredShots: 4,
  places: 3,
  includeCompleted: false,
  supplementUntil: addDays(TODAY, -4),
  memo: '',
  tournaments: [{ name: '選手権', from: LAST, to: LAST }],
  trainingFrom: TODAY,
  starters: 3,
  announceOn: TODAY,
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
  ...change,
});
const autoRows = () =>
  sql<{ date: string; memberId: string; kind: string }[]>`
    select date::text as date, member_id as "memberId", kind
    from public.exceptions where source = 'training' order by date, member_id`;

beforeEach(async () => {
  await clearRecords(sql);
  captain = await signInDevice();
  const made = await insertMember(sql, {
    name: '主将',
    role: 'captain',
    auth_user_id: captain.userId,
  });
  const picked = await insertMember(sql, { name: '登録' });
  const other = await insertMember(sql, { name: 'ほか' });
  ids = { captain: made.id, picked: picked.id, other: other.id };
});
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

describe('メンバー発表の前は、部員の区分を変えない', () => {
  it('発表の日を決めていない、または先の日なら、後半にする変更を入れない。その日になると入る', async () => {
    await run('selection-save', {
      selection: selection({ announceOn: null }),
      baseRevision: null,
    });
    expect(await autoRows()).toEqual([]);
    const [saved] = await sql<{ id: string; revision: number }[]>`
      select id, revision from public.selections`;
    await run('selection-save', {
      selection: selection({ id: saved!.id, announceOn: addDays(TODAY, 1) }),
      baseRevision: saved!.revision,
    });
    expect(await autoRows()).toEqual([]);
    const [later] = await sql<{ revision: number }[]>`select revision from public.selections`;
    await run('selection-save', {
      selection: selection({ id: saved!.id, announceOn: TODAY }),
      baseRevision: later!.revision,
    });
    expect((await autoRows()).length).toBeGreaterThan(0);
  });

  it('夜の定期実行が、明日が発表の日になる選考の変更を入れる', async () => {
    await run('selection-save', {
      selection: selection({ announceOn: addDays(TODAY, 1) }),
      baseRevision: null,
    });
    expect(await autoRows()).toEqual([]);
    await runNightly(sql, toInstant(TODAY, '23:50'));
    expect((await autoRows()).map((row) => row.date)).toEqual([addDays(TODAY, 1)]);
  });
});

describe('大会（男子の選考と女子の選考）', () => {
  const GROUP = '22222222-2222-4222-8222-222222222222';
  const section = (gender: 'male' | 'female', change: object = {}) => ({
    ...selection(),
    groupId: GROUP,
    groupName: '選手権',
    name: gender === 'male' ? '選手権（男子）' : '選手権（女子）',
    gender,
    members: [],
    ...change,
  });
  const rows = () =>
    sql<{ gender: string; announce_on: string | null; revision: number; group_name: string }[]>`
      select gender, announce_on::text as announce_on, revision, group_name
      from public.selections order by gender`;

  it('男女それぞれの選考を、1つの大会にまとめられる。大会の共通項目は、ほかの選考にも写る', async () => {
    const male = await run('selection-save', { selection: section('male'), baseRevision: null });
    const female = await run('selection-save', {
      selection: section('female'),
      baseRevision: null,
    });
    expect([male, female]).toMatchObject([{ ok: true }, { ok: true }]);
    const before = await rows();
    expect(before.map((row) => row.group_name)).toEqual(['選手権', '選手権']);

    const { id, revision } = male as unknown as { id: string; revision: number };
    await run('selection-save', {
      selection: section('male', { id, announceOn: addDays(TODAY, 3), groupName: '選手権2027' }),
      baseRevision: revision,
    });
    const after = await rows();
    // 女子の選考にも、大会の名前と公開する日が写る。女子の選考の番号は変わらない（続けて保存できる）
    expect(after.map((row) => [row.group_name, row.announce_on])).toEqual([
      ['選手権2027', addDays(TODAY, 3)],
      ['選手権2027', addDays(TODAY, 3)],
    ]);
    expect(after.find((row) => row.gender === 'female')!.revision).toBe(
      before.find((row) => row.gender === 'female')!.revision,
    );
  });

  it('同じ大会に、同じ対象の選考は2つ作れない', async () => {
    await run('selection-save', { selection: section('male'), baseRevision: null });
    expect(
      await run('selection-save', {
        selection: section('male', { from: addDays(TODAY, -40), to: addDays(TODAY, -35) }),
        baseRevision: null,
      }),
    ).toMatchObject({ ok: false });
  });
});

describe('強練の期間', () => {
  it('選考を保存すると、登録メンバーの期間中の日に「後半にする」変更が入る', async () => {
    expect(
      await run('selection-save', { selection: selection(), baseRevision: null }),
    ).toMatchObject({
      ok: true,
      conflict: false,
    });
    const rows = await autoRows();
    // 大会の日（LAST）は、強練ではなく大会なので入らない
    expect(rows.map((row) => row.date)).toEqual([TODAY, addDays(TODAY, 1)]);
    expect(rows.every((row) => row.memberId === ids.picked && row.kind === 'koma5')).toBe(true);
  });

  it('人が入れた予定の変更がある日には入れない', async () => {
    await sql`insert into public.exceptions (date, member_id, kind)
      values (${addDays(TODAY, 1)}, ${ids.picked}, 'koma4')`;
    await run('selection-save', { selection: selection(), baseRevision: null });
    expect((await autoRows()).map((row) => row.date)).toEqual([TODAY]);
  });

  it('大会を消して保存し直すと、自動の変更も消える。人が入れた変更は残る', async () => {
    await sql`insert into public.exceptions (date, member_id, kind)
      values (${addDays(TODAY, 1)}, ${ids.picked}, 'koma4')`;
    const saved = await run('selection-save', { selection: selection(), baseRevision: null });
    const { id, revision } = saved as unknown as { id: string; revision: number };
    await run('selection-save', {
      selection: selection({ id, tournaments: [], trainingFrom: null, starters: null }),
      baseRevision: revision,
    });
    expect(await autoRows()).toEqual([]);
    const [manual] = await sql<{ count: number }[]>`
      select count(*)::int as count from public.exceptions where source is null`;
    expect(manual!.count).toBe(1);
  });

  it('選考を削除すると、自動の変更も消える', async () => {
    const saved = await run('selection-save', { selection: selection(), baseRevision: null });
    const { id, revision } = saved as unknown as { id: string; revision: number };
    await run('selection-delete', { id, baseRevision: revision });
    expect(await autoRows()).toEqual([]);
  });

  it('スタメンが登録メンバーの人数を超える設定は保存できない', async () => {
    expect(
      await run('selection-save', {
        selection: selection({ places: 3, starters: 4 }),
        baseRevision: null,
      }),
    ).toMatchObject({ ok: false });
  });

  it('自動の変更の日の区分は後半になる（人が入れた変更と同じ決まりで読める）', async () => {
    await run('selection-save', { selection: selection(), baseRevision: null });
    const [row] = await sql<{ memo: string; source: string }[]>`
      select memo, source from public.exceptions where source = 'training' limit 1`;
    expect(row).toEqual({ memo: '強練', source: 'training' });
  });
});

describe('強練の立ち順', () => {
  it('強練の並べ方を残して保存できる', async () => {
    const lineup = (training: unknown) => ({
      date: TODAY,
      part: 'whole',
      format: 'groups',
      groups: [[ids.picked, ids.other]],
      published: false,
      training,
      trainingRoster: {
        male: { starters: [ids.picked], reserves: [] },
        female: { starters: [], reserves: [] },
      },
      baseUpdatedAt: '',
    });
    expect(await run('admin-save-lineup', lineup('all'))).toMatchObject({ ok: true });
    const [row] = await sql<{ training: string | null }[]>`select training from public.lineups`;
    expect(row!.training).toBe('all');
    expect(await run('admin-save-lineup', lineup('weird'))).toMatchObject({ ok: false });
  });
});
