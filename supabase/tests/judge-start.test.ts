import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { toInstant } from '../../packages/core/src/index.ts';
import { runArrivalReminders } from '../functions/_shared/arrival-reminder.ts';
import { runNightly } from '../functions/_shared/nightly.ts';
import { runAction } from '../functions/_shared/router.ts';
import type { PushSender } from '../functions/_shared/push.ts';
import { clearRecords, connect, insertMember, signInDevice } from './helpers.ts';

const sql = connect();
/** 月曜日 */
const DATE = '2026-11-30';
const at = (time: string) => toInstant(DATE, time);

const setStart = (value: string | null) =>
  sql`update public.settings set value = coalesce(${value === null ? null : sql.json(value)}, 'null'::jsonb) where key = 'judgeStartDate'`;

beforeEach(() => clearRecords(sql));
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

const counts = async () => {
  const [row] = await sql<{ attendance: number; penalties: number }[]>`
    select (select count(*) from public.attendance)::int as attendance,
      (select count(*) from public.penalties)::int as penalties`;
  return row!;
};

describe('出欠の判定を始める日', () => {
  it('空の間は、夜の処理を動かしても、出欠も罰も増えない。罰ゼロの日数も数えない', async () => {
    await insertMember(sql);
    await setStart(null);

    const result = await runNightly(sql, at('22:15'));

    expect(result).toMatchObject({ ran: true, judged: 0 });
    expect(await counts()).toEqual({ attendance: 0, penalties: 0 });
    const [run] = await sql`select penalty_free from public.nightly_runs`;
    expect(run?.['penalty_free']).toBeNull();
  });

  it('始める日の前日は判定せず、当日から今まで通り判定して罰をつける', async () => {
    await insertMember(sql);
    await setStart('2026-12-01');
    await runNightly(sql, at('22:15'));
    expect(await counts()).toEqual({ attendance: 0, penalties: 0 });

    await sql`delete from public.nightly_runs`;
    await setStart(DATE);
    const result = await runNightly(sql, at('22:15'));

    expect(result).toMatchObject({ ran: true, judged: 1 });
    expect(await counts()).toEqual({ attendance: 1, penalties: 1 });
    const [run] = await sql`select penalty_free from public.nightly_runs`;
    expect(run?.['penalty_free']).not.toBeNull();
  });

  it('打刻と自動退室は、判定の前でもふつうに動く', async () => {
    const { id } = await insertMember(sql);
    await sql`insert into public.punches (member_id, punched_at, kind, via)
      values (${id}, ${at('16:50')}, 'in', 'app')`;
    await setStart(null);

    const result = await runNightly(sql, at('22:15'));

    expect(result).toMatchObject({ ran: true, checkedOut: 1 });
    expect(await sql`select kind from public.punches where kind = 'auto_out'`).toHaveLength(1);
  });

  it('遅刻前の通知は、判定を始める日より前は送らない', async () => {
    const device = await signInDevice();
    await insertMember(sql, { auth_user_id: device.userId });
    await sql`insert into public.push_subscriptions (endpoint, auth_user_id, p256dh, auth_secret)
      values ('https://example.test/late', ${device.userId}, 'p', 'a')`;
    const sent: string[] = [];
    const capture: PushSender = (_, target) => {
      sent.push(target.endpoint);
      return Promise.resolve(201);
    };
    await setStart(null);
    expect(await runArrivalReminders(sql, at('17:10'), capture)).toBe(0);

    await setStart(DATE);
    expect(await runArrivalReminders(sql, at('17:10'), capture)).toBe(1);
    expect(sent).toEqual(['https://example.test/late']);
  });

  it('役職の「出欠」から、始める日より前の日を判定しようとすると、始まる日を知らせる', async () => {
    const device = await signInDevice();
    await insertMember(sql, { role: 'captain', auth_user_id: device.userId });
    await setStart('2026-12-20');

    const result = await runAction(
      { sql, userId: device.userId, now: at('12:00') },
      'admin-rejudge',
      { date: DATE },
    );

    expect(result).toMatchObject({ ok: false, error: '出欠の判定は12月20日から始まります。' });
    expect(await counts()).toEqual({ attendance: 0, penalties: 0 });
  });
});
