import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, toInstant, toPracticeDate } from '../../packages/core/src/index.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
const TODAY = toPracticeDate(new Date());
const NOW = toInstant(TODAY, '18:00');
const SESSION = addDays(TODAY, 2);
type Who = 'captain' | 'womenVice' | 'menVice' | 'chief' | 'picked' | 'other';
const devices = {} as Record<Who, Device>;
const ids = {} as Record<Who, string>;
const roles = {
  captain: 'captain',
  womenVice: 'women_vice_captain',
  menVice: 'men_vice_captain',
  chief: 'chief_manager',
  picked: 'member',
  other: 'member',
} as const;

const run = (who: Who, action: string, params: object, now = NOW) =>
  runAction({ sql, userId: devices[who].userId, now }, action, params as Record<string, unknown>);
const rpc = async <T>(who: Who, name: string, args: object): Promise<T> => {
  const reply = await devices[who].client.rpc(name, args);
  if (reply.error) throw reply.error;
  return reply.data as T;
};
const event = (change: object = {}) => ({
  date: SESSION,
  title: '男子強練',
  deadline: '13:15',
  startTime: '13:30',
  endTime: '16:00',
  participants: 'male',
  clubPractice: 'on',
  ...change,
});
const selection = () => ({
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
  tournaments: [{ name: '選手権', from: addDays(TODAY, 5), to: addDays(TODAY, 6) }],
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
});
const sessionId = async () => {
  const [row] = await sql<{ id: string }[]>`
    select id from public.exceptions where kind = 'event' and event_squad is not null`;
  return row!.id;
};

beforeEach(async () => {
  await clearRecords(sql);
  for (const who of Object.keys(roles) as Who[]) {
    devices[who] = await signInDevice();
    ids[who] = (
      await insertMember(sql, { name: who, role: roles[who], auth_user_id: devices[who].userId })
    ).id;
  }
  await run('captain', 'selection-save', { selection: selection(), baseRevision: null });
});
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

describe('団体メンバーだけの行事', () => {
  it('同じ日に、全員の行事と団体メンバーだけの行事を1つずつ持てる', async () => {
    expect(await run('captain', 'event-save', event())).toMatchObject({ ok: true });
    expect(
      await run('captain', 'event-save', event({ title: '納射会', participants: 'all' })),
    ).toMatchObject({ ok: true });
    // 同じ日の団体メンバーだけの行事は、書き換える
    const before = await sessionId();
    await run('captain', 'event-save', event({ title: '男子強練（変更）' }));
    expect(await sessionId()).toBe(before);
    const rows = await sql<{ squad: string | null }[]>`
      select event_squad as squad from public.exceptions where kind = 'event' order by event_squad nulls first`;
    expect(rows.map((row) => row.squad)).toEqual([null, 'male']);
    expect(await run('captain', 'event-save', event({ participants: 'weird' }))).toMatchObject({
      ok: false,
    });
  });

  it('同じ日に、男子・女子・男女合同を別の時間で1件ずつ、最大3件持てる', async () => {
    const day = (scope: string, start: string) =>
      event({
        participants: scope,
        title: `${scope}強練`,
        deadline: start,
        startTime: start,
        endTime: '23:00',
      });
    for (const [scope, start] of [
      ['male', '13:30'],
      ['female', '17:00'],
      ['both', '19:00'],
    ] as const) {
      expect(await run('captain', 'event-save', day(scope, start))).toMatchObject({ ok: true });
    }
    // 同じ対象は書き換える（4件目にはならない）
    await run('captain', 'event-save', { ...day('male', '14:00'), endTime: '' });
    const rows = await sql<{ squad: string; start: string }[]>`
      select event_squad as squad, to_char(event_start_time, 'HH24:MI') as start
      from public.exceptions where kind = 'event' order by event_start_time`;
    expect(rows).toEqual([
      { squad: 'male', start: '14:00' },
      { squad: 'female', start: '17:00' },
      { squad: 'both', start: '19:00' },
    ]);
  });

  it('カレンダー用の一覧：団体メンバーには「mine」、ほかの人には付かない', async () => {
    await run('captain', 'event-save', event());
    type Day = { date: string; mine: boolean; absent: boolean; event: { squad: string } };
    const mine = await rpc<Day[]>('picked', 'squad_days', { p_from: TODAY, p_to: SESSION });
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ date: SESSION, mine: true, absent: false });
    expect(mine[0]!.event.squad).toBe('male');
    const other = await rpc<Day[]>('other', 'squad_days', { p_from: TODAY, p_to: SESSION });
    expect(other[0]).toMatchObject({ mine: false });
  });

  it('女子強練には、男子の登録メンバーは入らない', async () => {
    await run('captain', 'event-save', event({ participants: 'female' }));
    const days = await rpc<{ mine: boolean }[]>('picked', 'squad_days', {
      p_from: TODAY,
      p_to: SESSION,
    });
    expect(days[0]!.mine).toBe(false);
  });
});

describe('メンバー発表の前', () => {
  const unannounce = async () => {
    const [row] = await sql<{ id: string; revision: number }[]>`
      select id, revision from public.selections`;
    await run('captain', 'selection-save', {
      selection: { ...selection(), id: row!.id, announceOn: null },
      baseRevision: row!.revision,
    });
  };

  it('団体メンバーかどうかを、部員に見せない。欠席の連絡もできない。取りまとめには、主将には見える', async () => {
    await run('captain', 'event-save', event());
    await unannounce();
    const id = await sessionId();
    const days = await rpc<{ mine: boolean }[]>('picked', 'squad_days', {
      p_from: TODAY,
      p_to: SESSION,
    });
    expect(days[0]!.mine).toBe(false);
    expect(
      await run('picked', 'squad-absence', { id, absent: true, reason: '授業のため' }),
    ).toMatchObject({ ok: false });
    const list = await rpc<{ members: unknown[] }>('captain', 'squad_attendance', { p_id: id });
    expect(list.members).toHaveLength(1);
  });

  it('登録メンバーは、立ち順の画面の材料でも、選考を扱う人にしか返さない', async () => {
    await run('captain', 'event-save', event({ date: TODAY }));
    await unannounce();
    type Day = { squads: { members: string[] }[] };
    expect((await rpc<Day>('captain', 'lineup_day', {})).squads[0]!.members).toEqual([ids.picked]);
    expect((await rpc<Day>('chief', 'lineup_day', {})).squads[0]!.members).toEqual([]);
  });

  it('強練の立ち順は、発表の前には公開できない。発表のあとは公開できる', async () => {
    await run('captain', 'event-save', event({ date: TODAY }));
    const save = (published: boolean) =>
      run('captain', 'admin-save-lineup', {
        date: TODAY,
        part: 'squad_male',
        format: 'groups',
        groups: [[ids.picked]],
        published,
        training: 'male',
        trainingRoster: {
          male: { starters: [ids.picked], reserves: [] },
          female: { starters: [], reserves: [] },
        },
        baseUpdatedAt: '',
      });
    await unannounce();
    expect(await save(true)).toMatchObject({ ok: false });
    expect(await save(false)).toMatchObject({ ok: true });
    const [row] = await sql<{ id: string; revision: number }[]>`
      select id, revision from public.selections`;
    await run('captain', 'selection-save', {
      selection: { ...selection(), id: row!.id, announceOn: TODAY },
      baseRevision: row!.revision,
    });
    const [saved] = await sql<{ updatedAt: Date }[]>`
      select updated_at as "updatedAt" from public.lineups`;
    expect(
      await run('captain', 'admin-save-lineup', {
        date: TODAY,
        part: 'squad_male',
        format: 'groups',
        groups: [[ids.picked]],
        published: true,
        training: 'male',
        trainingRoster: {
          male: { starters: [ids.picked], reserves: [] },
          female: { starters: [], reserves: [] },
        },
        baseUpdatedAt: saved!.updatedAt.toISOString(),
      }),
    ).toMatchObject({ ok: true });
  });
});

describe('欠席の連絡', () => {
  it('団体メンバーは前日まで連絡・取り消しができ、取りまとめの人に見える', async () => {
    await run('captain', 'event-save', event());
    const id = await sessionId();
    expect(
      await run('picked', 'squad-absence', { id, absent: true, reason: '授業のため' }),
    ).toMatchObject({ ok: true });
    const list = await rpc<{ members: { name: string; absent: boolean; reason: string }[] }>(
      'captain',
      'squad_attendance',
      { p_id: id },
    );
    expect(list.members).toEqual([
      { memberId: ids.picked, name: 'picked', absent: true, reason: '授業のため' },
    ]);
    expect(await run('picked', 'squad-absence', { id, absent: false })).toMatchObject({ ok: true });
    const again = await rpc<{ members: { absent: boolean }[] }>('captain', 'squad_attendance', {
      p_id: id,
    });
    expect(again.members[0]!.absent).toBe(false);
  });

  it('当日は連絡できない。理由がなければ連絡できない。団体メンバーでない人は連絡できない', async () => {
    await run('captain', 'event-save', event());
    const id = await sessionId();
    const onTheDay = toInstant(SESSION, '08:00');
    expect(
      await run('picked', 'squad-absence', { id, absent: true, reason: '授業' }, onTheDay),
    ).toMatchObject({ ok: false });
    expect(await run('picked', 'squad-absence', { id, absent: true, reason: '' })).toMatchObject({
      ok: false,
    });
    expect(await run('other', 'squad-absence', { id, absent: true, reason: '授業' })).toMatchObject(
      { ok: false },
    );
  });

  it('罰や判定の対象にならない（出欠の記録が作られない）', async () => {
    await run('captain', 'event-save', event());
    const id = await sessionId();
    await run('picked', 'squad-absence', { id, absent: true, reason: '授業' });
    const [row] = await sql<{ count: number }[]>`
      select count(*)::int as count from public.penalties`;
    expect(row!.count).toBe(0);
  });
});

describe('取りまとめを見られる人', () => {
  it('男子強練は主将と管理者。女子副将・男子副将・部員は見られない', async () => {
    await run('captain', 'event-save', event());
    const id = await sessionId();
    expect(await rpc('captain', 'squad_attendance', { p_id: id })).not.toBeNull();
    expect(await rpc('womenVice', 'squad_attendance', { p_id: id })).toBeNull();
    expect(await rpc('menVice', 'squad_attendance', { p_id: id })).toBeNull();
    expect(await rpc('picked', 'squad_attendance', { p_id: id })).toBeNull();
  });

  it('男女合同は主将と女子副将の両方が見られる', async () => {
    await run('captain', 'event-save', event({ participants: 'both' }));
    const id = await sessionId();
    expect(await rpc('captain', 'squad_attendance', { p_id: id })).not.toBeNull();
    expect(await rpc('womenVice', 'squad_attendance', { p_id: id })).not.toBeNull();
  });
});

describe('強練の立ち順', () => {
  it('区分「強練（男子）」で保存でき、立ち順の画面の材料に団体メンバーと欠席が入る', async () => {
    await run('captain', 'event-save', event({ date: TODAY }));
    const id = await sessionId();
    await sql`insert into public.squad_absences (exception_id, member_id, reason)
      values (${id}, ${ids.picked}, '授業')`;
    expect(
      await run('captain', 'admin-save-lineup', {
        date: TODAY,
        part: 'squad_male',
        format: 'groups',
        groups: [[ids.picked]],
        published: false,
        training: 'male',
        trainingRoster: {
          male: { starters: [ids.picked], reserves: [] },
          female: { starters: [], reserves: [] },
        },
        baseUpdatedAt: '',
      }),
    ).toMatchObject({ ok: true });
    const day = await rpc<{
      squads: { members: string[]; absent: string[] }[];
      lineups: { part: string; training: string }[];
    }>('captain', 'lineup_day', {});
    expect(day.squads).toHaveLength(1);
    expect(day.squads[0]!.members).toEqual([ids.picked]);
    expect(day.squads[0]!.absent).toEqual([ids.picked]);
    expect(day.lineups).toMatchObject([{ part: 'squad_male', training: 'male' }]);
  });
});
