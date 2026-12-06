import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { toInstant, toPracticeDate } from '../../packages/core/src/index.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
const TODAY = toPracticeDate(new Date());
const NOW = toInstant(TODAY, '18:00');
type Who = 'vice' | 'captain' | 'member';
const devices = {} as Record<Who, Device>;
const ids = {} as Record<Who | 'starter1' | 'starter2' | 'reserve1', string>;
const roles = { vice: 'vice', captain: 'captain', member: 'member' } as const;

const run = (who: Who, action: string, params: object) =>
  runAction(
    { sql, userId: devices[who].userId, now: NOW },
    action,
    params as Record<string, unknown>,
  );
const rpc = async <T>(who: Who, name: string): Promise<T> => {
  const reply = await devices[who].client.rpc(name);
  if (reply.error) throw reply.error;
  return reply.data as T;
};
const published = () =>
  rpc<
    {
      part: string;
      training: string;
      roster: unknown;
      groups: { id: string }[][];
    }[]
  >;
const order = async () => {
  const [row] = await sql<{ groups: string[][] }[]>`
    select groups from public.lineups where part = 'squad_male'`;
  return row!;
};
const round = (number: number, hits: number) => ({
  date: TODAY,
  part: 'squad_male',
  tachi: 1,
  round: number,
  supplemental: false,
  archers: [
    { memberId: ids.starter1, name: 'a', position: '大前', shots: [hits ? 1 : 0, 1, 1, 0] },
    { memberId: ids.starter2, name: 'b', position: '落', shots: [1, 1, 1, 1] },
  ],
});

beforeEach(async () => {
  await clearRecords(sql);
  await sql`update public.settings set value = ${sql.json(TODAY)} where key = 'hitStartDate'`;
  for (const who of Object.keys(roles) as Who[]) {
    devices[who] = await signInDevice();
    ids[who] = (
      await insertMember(sql, { name: who, role: roles[who], auth_user_id: devices[who].userId })
    ).id;
  }
  for (const key of ['starter1', 'starter2', 'reserve1'] as const) {
    ids[key] = (await insertMember(sql, { name: key })).id;
  }
  // 発表の日を過ぎた選考（強練の立ち順を公開できる）
  await sql`insert into public.selections
    (name, group_name, gender, date_from, date_to, count_shots, required_shots, places, supplement_until,
     revision, updated_at, training_from, training_to, starters, announce_on)
    values ('選考', '選考', 'male', ${TODAY}::date - 9, ${TODAY}::date - 5, 8, 4, 3, ${TODAY}::date - 4,
      nextval('public.selection_revision'), now(), ${TODAY}, ${TODAY}::date + 3, 3, ${TODAY})`;
  // 男子の強練の立ち順：1つ目がスタメン、2つ目が控え（公開）
  expect(
    await run('captain', 'admin-save-lineup', {
      date: TODAY,
      part: 'squad_male',
      format: 'groups',
      groups: [[ids.starter1, ids.starter2], [ids.reserve1]],
      published: true,
      training: 'male',
      trainingRoster: {
        male: { starters: [ids.starter1, ids.starter2], reserves: [ids.reserve1] },
        female: { starters: [], reserves: [] },
      },
      baseUpdatedAt: '',
    }),
  ).toMatchObject({ ok: true });
});
afterAll(async () => {
  await clearRecords(sql);
  await sql`update public.settings set value = 'null'::jsonb where key = 'hitStartDate'`;
  await sql.end();
});

describe('強練の記録', () => {
  it('副務が記録でき、本人の「立ち」に自動で入る', async () => {
    expect(
      await run('vice', 'club-tachi-save', { record: round(1, 1), baseRevision: null }),
    ).toMatchObject({ ok: true, conflict: false });
    const [hit] = await sql<{ source: string; shots: number; hits: number }[]>`
      select source, shots, hits from public.hit_records
      where member_id = ${ids.starter1} and category = 'standing'`;
    expect(hit).toEqual({ source: 'club', shots: 4, hits: 3 });
    expect(
      await run('member', 'club-tachi-save', { record: round(1, 1), baseRevision: null }),
    ).toMatchObject({ ok: false });
  });

  it('消すと、本人の「立ち」からも消える', async () => {
    const saved = (await run('vice', 'club-tachi-save', {
      record: round(1, 1),
      baseRevision: null,
    })) as unknown as { revision: number };
    await run('vice', 'club-tachi-delete', {
      date: TODAY,
      part: 'squad_male',
      tachi: 1,
      round: 1,
      baseRevision: saved.revision,
    });
    const rows = await sql`select 1 from public.hit_records where category = 'standing'`;
    expect(rows).toHaveLength(0);
  });
});

describe('登録メンバーの入れ替え', () => {
  const swap = (who: Who, a: string, b: string) =>
    run(who, 'club-swap', { date: TODAY, part: 'squad_male', a, b });

  it('スタメンと控えの間も、スタメンの中も、入れ替えられる。立ち順にも入り、記録は残さない', async () => {
    expect(await swap('vice', ids.starter2, ids.reserve1)).toMatchObject({ ok: true });
    expect((await order()).groups).toEqual([[ids.starter1, ids.reserve1], [ids.starter2]]);
    expect(await swap('vice', ids.starter1, ids.reserve1)).toMatchObject({ ok: true });
    expect((await order()).groups).toEqual([[ids.reserve1, ids.starter1], [ids.starter2]]);
  });

  it('記録をする人にだけ、登録メンバーが見える', async () => {
    const forVice = await published()('vice', 'published_lineups');
    expect(forVice[0]).toMatchObject({ part: 'squad_male', training: 'male' });
    expect(forVice[0]!.roster).not.toBeNull();
    const forMember = await published()('member', 'published_lineups');
    expect(forMember[0]!.roster).toBeNull();
  });

  it('部員・登録メンバーでない人・自分自身との入れ替えは断る', async () => {
    expect(await swap('member', ids.starter1, ids.reserve1)).toMatchObject({ ok: false });
    expect(await swap('vice', ids.starter1, ids.starter1)).toMatchObject({ ok: false });
    expect(await swap('vice', ids.starter1, ids.member)).toMatchObject({ ok: false });
    expect((await order()).groups).toEqual([[ids.starter1, ids.starter2], [ids.reserve1]]);
  });
});
