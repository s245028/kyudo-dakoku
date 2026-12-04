import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, toInstant, toPracticeDate, type Role } from '../../packages/core/src/index.ts';
import { runNightly } from '../functions/_shared/nightly.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
const TODAY = toPracticeDate(new Date());
const NOW = toInstant(TODAY, '18:00');
type Who = 'member' | 'vice' | 'captain' | 'menVice' | 'womenVice' | 'chief';
const devices = {} as Record<Who, Device>;
const ids = {} as Record<Who, string>;
const roles: Record<Who, Role> = {
  member: 'member',
  vice: 'vice',
  captain: 'captain',
  menVice: 'men_vice_captain',
  womenVice: 'women_vice_captain',
  chief: 'chief_manager',
};
const run = (who: Who, action: string, params: object) =>
  runAction(
    { sql, userId: devices[who].userId, now: NOW },
    action,
    params as Record<string, unknown>,
  );
const record = (hits: number, round = 1, part = 'whole') => ({
  date: TODAY,
  part,
  tachi: 1,
  round,
  supplemental: false,
  archers: [
    { memberId: ids.member, name: '部員', position: '大前', shots: [hits ? 1 : 0, 0, 1, 1] },
  ],
});
const selection = () => ({
  id: '',
  name: '男子選考',
  gender: 'male',
  from: TODAY,
  to: TODAY,
  countShots: 8,
  requiredShots: 4,
  places: 1,
  includeCompleted: false,
  supplementUntil: addDays(TODAY, 1),
  memo: '',
  members: [
    {
      memberId: ids.member,
      name: '部員',
      gender: 'male',
      reason: null,
      hasReason: false,
      selected: false,
    },
  ],
});
const rounds = () =>
  sql<
    { part: string; tachi: number; round: number; archers: { memberId: string | null }[] }[]
  >`select part, tachi_no as tachi, round_no as round, archers from public.club_tachi_rounds
    order by part, tachi_no, round_no`;
const revisionOf = async () => {
  const [row] = await sql<{ revision: number }[]>`select revision from public.club_tachi_rounds`;
  return row!.revision;
};
/** 個人の立ちの手入力をやめる前に入れられた記録（過去のデータ）を作る */
const legacyStanding = (shots: number, hits: number) =>
  sql`insert into public.hit_records
    (member_id, practice_date, category, mode, shots, hits, revision, updated_at, updated_by)
    values (${ids.member}, ${TODAY}, 'standing', 'total', ${shots}, ${hits},
      nextval('public.hit_revision'), now(), ${ids.member})`;
const standing = () =>
  sql<
    { source: string; hits: number; shots: number }[]
  >`select source, hits, shots from public.hit_records where member_id = ${ids.member} and category = 'standing'`;

beforeEach(async () => {
  await clearRecords(sql);
  await sql`update public.settings set value = ${sql.json(TODAY)} where key = 'hitStartDate'`;
  for (const who of Object.keys(roles) as Who[]) {
    devices[who] = await signInDevice();
    ids[who] = (
      await insertMember(sql, { name: who, role: roles[who], auth_user_id: devices[who].userId })
    ).id;
  }
});
afterAll(async () => {
  await clearRecords(sql);
  await sql`update public.settings set value = 'null'::jsonb where key = 'hitStartDate'`;
  await sql.end();
});

describe('部の立ちの記録', () => {
  it('副務と立ち順の担当者が記録し、一般部員は書けない', async () => {
    expect(
      await run('member', 'club-tachi-save', { record: record(1), baseRevision: null }),
    ).toMatchObject({ ok: false });
    for (const who of ['vice', 'captain', 'menVice', 'womenVice', 'chief'] as const) {
      const [existing] = await sql<
        { revision: number }[]
      >`select revision from public.club_tachi_rounds where practice_date = ${TODAY}`;
      expect(
        await run(who, 'club-tachi-save', {
          record: record(1),
          baseRevision: existing?.revision ?? null,
        }),
      ).toMatchObject({ ok: true, conflict: false });
    }
  });

  it('本人の立ちを置き換え、本人からの修正を拒否し、削除も連動する', async () => {
    await legacyStanding(4, 0);
    const saved = await run('vice', 'club-tachi-save', { record: record(1), baseRevision: null });
    expect(saved).toMatchObject({ ok: true, conflict: false });
    const [hit] = await sql<
      { source: string; hits: number; shots: number }[]
    >`select source, hits, shots from public.hit_records where member_id = ${ids.member} and category = 'standing'`;
    expect(hit).toMatchObject({ source: 'club', hits: 3, shots: 4 });
    expect(
      await run('member', 'save-hits', {
        date: TODAY,
        entries: [{ category: 'standing', mode: 'total', shots: 4, hits: 4, baseRevision: null }],
      }),
    ).toMatchObject({ ok: false });
    const [row] = await sql<
      { revision: number }[]
    >`select revision from public.club_tachi_rounds where practice_date = ${TODAY}`;
    await run('vice', 'club-tachi-delete', {
      date: TODAY,
      part: 'whole',
      tachi: 1,
      round: 1,
      baseRevision: row!.revision,
    });
    expect(
      await sql`select 1 from public.hit_records where member_id = ${ids.member} and category = 'standing'`,
    ).toHaveLength(0);
    expect(
      await sql`select 1 from public.hit_record_history where member_id = ${ids.member} and category = 'standing'`,
    ).not.toHaveLength(0);
  });

  it('名前だけで射が0の回は、本人の手入力を外さない。射が入れば置き換え、全部消えたら部の記録からの分だけ消す', async () => {
    await legacyStanding(4, 2);
    const archer = (shots: (0 | 1 | null)[]) => ({
      ...record(1),
      archers: [{ memberId: ids.member, name: '部員', position: '大前', shots }],
    });
    const empty = await run('vice', 'club-tachi-save', {
      record: archer([null, null, null, null]),
      baseRevision: null,
    });
    expect(empty).toMatchObject({ ok: true, conflict: false });
    expect(await standing()).toEqual([{ source: 'manual', hits: 2, shots: 4 }]);

    const revision = await revisionOf();
    await run('vice', 'club-tachi-save', { record: archer([1, 1, 0, 0]), baseRevision: revision });
    expect(await standing()).toEqual([{ source: 'club', hits: 2, shots: 4 }]);

    const next = await revisionOf();
    await run('vice', 'club-tachi-save', {
      record: archer([null, null, null, null]),
      baseRevision: next,
    });
    // 部の記録から作った分だけ消える。手入力は戻さない（履歴には残る）
    expect(await standing()).toHaveLength(0);
    expect(
      await sql`select 1 from public.hit_record_history where member_id = ${ids.member} and category = 'standing'`,
    ).not.toHaveLength(0);
  });

  it('先に保存された変更は、古い revision での保存と削除を拒否する', async () => {
    await run('vice', 'club-tachi-save', { record: record(1), baseRevision: null });
    const revision = await revisionOf();
    await run('captain', 'club-tachi-save', { record: record(0), baseRevision: revision });
    expect(
      await run('vice', 'club-tachi-save', { record: record(1), baseRevision: revision }),
    ).toMatchObject({ ok: true, conflict: true });
    expect(
      await run('vice', 'club-tachi-delete', {
        date: TODAY,
        part: 'whole',
        tachi: 1,
        round: 1,
        baseRevision: revision,
      }),
    ).toMatchObject({ ok: true, conflict: true });
    expect(await rounds()).toHaveLength(1);
  });

  it('区分ごとに、同じ番号の立ちと回を別々に持てる', async () => {
    await run('vice', 'club-tachi-save', { record: record(1, 1, 'first'), baseRevision: null });
    await run('vice', 'club-tachi-save', { record: record(1, 1, 'second'), baseRevision: null });
    expect((await rounds()).map((row) => [row.part, row.tachi, row.round])).toEqual([
      ['first', 1, 1],
      ['second', 1, 1],
    ]);
    // 同じ日の本人の立ちは、区分をまたいで合計する
    expect(await standing()).toEqual([{ source: 'club', hits: 6, shots: 8 }]);
    expect(
      await run('vice', 'club-tachi-save', { record: record(1, 1, 'noon'), baseRevision: null }),
    ).toMatchObject({ ok: false });
  });

  it('名簿にいない人、休部の人、記録の開始日より前、1日200射の超過は拒否する', async () => {
    const withArcher = (memberId: string) => ({
      ...record(1),
      archers: [{ memberId, name: '誰か', position: '大前', shots: [1, 1, 1, 1] }],
    });
    expect(
      await run('vice', 'club-tachi-save', {
        record: withArcher('00000000-0000-0000-0000-000000000000'),
        baseRevision: null,
      }),
    ).toMatchObject({ ok: false });
    const away = await insertMember(sql, { name: '休部', status: 'suspended' });
    expect(
      await run('vice', 'club-tachi-save', { record: withArcher(away.id), baseRevision: null }),
    ).toMatchObject({ ok: false });

    await sql`update public.settings set value = ${sql.json(TODAY)} where key = 'hitStartDate'`;
    expect(
      await run('vice', 'club-tachi-save', {
        record: { ...record(1), date: addDays(TODAY, -1) },
        baseRevision: null,
      }),
    ).toMatchObject({ ok: false });

    // 同じ日に50回（200射）入れた人に、もう1回は入れられない
    for (let round = 1; round <= 50; round += 1) {
      await sql`insert into public.club_tachi_rounds
        (practice_date, part, tachi_no, round_no, supplemental, archers, revision, updated_at)
        values (${TODAY}, 'whole', 1, ${round}, false,
          ${sql.json([{ memberId: ids.member, name: '部員', position: '大前', shots: [1, 1, 1, 1] }])},
          nextval('public.club_tachi_revision'), ${NOW})`;
    }
    expect(
      await run('vice', 'club-tachi-save', { record: record(1, 51), baseRevision: null }),
    ).toMatchObject({ ok: false });
  });

  it('部員を削除すると、その人の欄だけが匿名になり、射と位置とほかの人は変わらない', async () => {
    const two = {
      ...record(1),
      archers: [
        { memberId: ids.member, name: '部員', position: '大前', shots: [1, 0, 1, 1] },
        { memberId: ids.chief, name: 'chief', position: '落', shots: [1, 1, 1, 1] },
      ],
    };
    await run('vice', 'club-tachi-save', { record: two, baseRevision: null });
    expect(
      await run('captain', 'admin-delete-member', { memberId: ids.member, deleteRecords: true }),
    ).toMatchObject({ ok: true });
    const [row] = await sql<
      { archers: { memberId: string | null; name: string; position: string; shots: unknown[] }[] }[]
    >`select archers from public.club_tachi_rounds`;
    expect(row!.archers).toEqual([
      { memberId: null, name: '削除した部員', position: '大前', shots: [1, 0, 1, 1] },
      { memberId: ids.chief, name: 'chief', position: '落', shots: [1, 1, 1, 1] },
    ]);
    // 匿名の欄を含む回も、そのまま保存し直せる。匿名の欄は増やせない
    const revision = await revisionOf();
    const again = { ...record(1), archers: row!.archers };
    expect(
      await run('vice', 'club-tachi-save', { record: again, baseRevision: revision }),
    ).toMatchObject({ ok: true, conflict: false });
    const extra = {
      ...again,
      archers: [
        ...row!.archers,
        { memberId: null, name: '削除した部員', position: '', shots: [null, null, null, null] },
      ],
    };
    const latest = await revisionOf();
    expect(
      await run('vice', 'club-tachi-save', { record: extra, baseRevision: latest }),
    ).toMatchObject({ ok: false });
  });

  it('承認済み部員は読めるが表を直接書けない', async () => {
    await run('vice', 'club-tachi-save', { record: record(1), baseRevision: null });
    const client = devices.member.client;
    expect((await client.from('club_tachi_rounds').select('tachi_no')).data).toHaveLength(1);
    expect(
      (await client.from('club_tachi_rounds').delete().eq('practice_date', TODAY)).error,
    ).not.toBeNull();
  });
});

describe('選考', () => {
  it('管理役職だけが作成し、重なる対象と期間を拒否する', async () => {
    for (const who of ['member', 'vice', 'chief'] as const)
      expect(
        await run(who, 'selection-save', { selection: selection(), baseRevision: null }),
      ).toMatchObject({ ok: false });
    expect(
      await run('captain', 'selection-save', { selection: selection(), baseRevision: null }),
    ).toMatchObject({ ok: true, conflict: false });
    expect(
      await run('menVice', 'selection-save', { selection: selection(), baseRevision: null }),
    ).toMatchObject({ ok: false });
    const female = { ...selection(), gender: 'female', members: [] };
    expect(
      await run('womenVice', 'selection-save', { selection: female, baseRevision: null }),
    ).toMatchObject({ ok: true, conflict: false });
    expect((await devices.member.client.from('selections').select('id')).data).toHaveLength(2);
    expect(
      (await devices.member.client.from('selections').delete().eq('name', '男子選考')).error,
    ).not.toBeNull();
  });

  it('対象の性別と合わない部員がいると、その名前を添えて拒否する', async () => {
    const woman = await insertMember(sql, { name: '女子の部員' });
    await sql`update public.members set gender = 'female' where id = ${woman.id}`;
    const mixed = {
      ...selection(),
      members: [
        ...selection().members,
        {
          memberId: woman.id,
          name: '女子の部員',
          gender: 'female',
          reason: null,
          hasReason: false,
          selected: false,
        },
      ],
    };
    const refused = await run('captain', 'selection-save', {
      selection: mixed,
      baseRevision: null,
    });
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).toContain('女子の部員');
  });

  it('理由の本文は選考を扱う人と本人だけが読め、印は選考を扱う人だけが読める', async () => {
    const chosen = {
      ...selection(),
      gender: 'both',
      members: [
        {
          memberId: ids.member,
          name: '部員',
          gender: 'male',
          reason: '公欠',
          hasReason: true,
          selected: true,
        },
        {
          memberId: ids.chief,
          name: 'chief',
          gender: 'male',
          reason: '病気',
          hasReason: true,
          selected: true,
        },
        {
          memberId: ids.vice,
          name: 'vice',
          gender: 'male',
          reason: null,
          hasReason: false,
          selected: false,
        },
      ],
    };
    await run('captain', 'selection-save', { selection: chosen, baseRevision: null });
    const list = async (who: Who) => {
      const reply = await devices[who].client.rpc('selection_member_list');
      const rows = reply.data as {
        memberId: string;
        hasReason: boolean;
        reason: string | null;
        selected: boolean;
      }[];
      return (id: string) => rows.find((row) => row.memberId === id);
    };
    const asMember = await list('member');
    expect(asMember(ids.member)).toMatchObject({
      hasReason: true,
      reason: '公欠',
      selected: false,
    });
    expect(asMember(ids.chief)).toMatchObject({ hasReason: true, reason: null, selected: false });
    expect(asMember(ids.vice)).toMatchObject({ hasReason: false, reason: null });
    const asManager = await list('menVice');
    expect(asManager(ids.chief)).toMatchObject({ hasReason: true, reason: '病気', selected: true });
    // 表は直接読めない
    expect(
      (await devices.member.client.from('selection_members').select('reason')).error,
    ).not.toBeNull();
  });

  it('古い revision での選考の更新と削除は、上書きせず知らせる', async () => {
    await run('captain', 'selection-save', { selection: selection(), baseRevision: null });
    const [first] = await sql<
      { id: string; revision: number }[]
    >`select id, revision from public.selections`;
    const { id, revision } = first!;
    await run('menVice', 'selection-save', {
      selection: { ...selection(), id, name: '直した' },
      baseRevision: revision,
    });
    expect(
      await run('captain', 'selection-save', {
        selection: { ...selection(), id, name: '古い' },
        baseRevision: revision,
      }),
    ).toMatchObject({ ok: true, conflict: true });
    expect(await run('captain', 'selection-delete', { id, baseRevision: revision })).toMatchObject({
      ok: true,
      conflict: true,
    });
    expect(await sql`select name from public.selections`).toEqual([{ name: '直した' }]);
    const [last] = await sql<{ revision: number }[]>`select revision from public.selections`;
    const latest = last!.revision;
    expect(await run('captain', 'selection-delete', { id, baseRevision: latest })).toMatchObject({
      ok: true,
      conflict: false,
    });
  });

  it('選考の比較は選考を扱う人だけが読め、手入力の的中と罰を返す', async () => {
    const saved = await run('captain', 'selection-save', {
      selection: selection(),
      baseRevision: null,
    });
    expect(saved).toMatchObject({ ok: true, conflict: false });
    const [row] = await sql<{ id: string }[]>`select id from public.selections`;
    await run('member', 'save-hits', {
      date: TODAY,
      entries: [{ category: 'drill', mode: 'total', shots: 20, hits: 12, baseRevision: null }],
    });
    await sql`insert into public.penalties (practice_date, member_id, reason, base_count)
      values (${TODAY}, ${ids.member}, '遅刻', 1)`;
    const ask = { selectionId: row!.id, memberIds: [ids.member] };
    for (const who of ['member', 'vice', 'chief'] as const)
      expect(await run(who, 'selection-compare', ask)).toMatchObject({ ok: false });
    expect(await run('menVice', 'selection-compare', ask)).toMatchObject({
      ok: true,
      members: [
        {
          memberId: ids.member,
          hits: [{ category: 'drill', shots: 20, hits: 12 }],
          penalties: [{ date: TODAY, reason: '遅刻', baseCount: 1, completed: false }],
        },
      ],
    });
    const many = Array.from({ length: 9 }, () => ids.member);
    expect(await run('captain', 'selection-compare', { ...ask, memberIds: many })).toMatchObject({
      ok: false,
    });
  });

  it('立ち順は翌日の夜間処理でも残る', async () => {
    await sql`insert into public.lineups (practice_date, part, format, groups, published, updated_at, updated_by) values (${TODAY}, 'first', 'groups', ${sql.json([[ids.member]])}, true, ${NOW}, ${ids.captain})`;
    await runNightly(sql, toInstant(addDays(TODAY, 1), '22:15'));
    expect(await sql`select 1 from public.lineups where practice_date = ${TODAY}`).toHaveLength(1);
  });
});
