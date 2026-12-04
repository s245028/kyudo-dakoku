import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ARRIVAL_REMINDER_MESSAGE,
  toInstant,
  type PushMessage,
} from '../../packages/core/src/index.ts';
import { runArrivalReminders } from '../functions/_shared/arrival-reminder.ts';
import type { PushSender } from '../functions/_shared/push.ts';
import { clearRecords, connect, insertMember, signInDevice } from './helpers.ts';

const sql = connect();
// 月曜。コマ表がなければ、集合時刻は17:00（前半）
const DATE = '2026-11-30';

let sent: { endpoint: string; message: PushMessage }[] = [];
const capture: PushSender = (_, target, payload) => {
  sent.push({ endpoint: target.endpoint, message: JSON.parse(payload) as PushMessage });
  return Promise.resolve(201);
};
const at = (time: string) => runArrivalReminders(sql, toInstant(DATE, time), capture);

const ids = {} as Record<'late' | 'arrived' | 'noticed', string>;

beforeEach(async () => {
  await clearRecords(sql);
  sent = [];
  for (const who of ['late', 'arrived', 'noticed'] as const) {
    const device = await signInDevice();
    ids[who] = (await insertMember(sql, { name: who, auth_user_id: device.userId })).id;
    await sql`insert into public.push_subscriptions (endpoint, auth_user_id, p256dh, auth_secret)
      values (${`https://example.test/${who}`}, ${device.userId}, 'p', 'a')`;
  }
  await sql`insert into public.punches (member_id, punched_at, kind, via)
    values (${ids.arrived}, ${toInstant(DATE, '16:55')}, 'in', 'app')`;
  await sql`insert into public.exceptions (date, member_id, kind)
    values (${DATE}, ${ids.noticed}, 'late_notice')`;
});
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

describe('集合時刻を過ぎても来ていない人への通知', () => {
  it('来ていない人にだけ、本文に名前を入れずに届く', async () => {
    expect(await at('17:10')).toBe(1);

    expect(sent).toEqual([
      { endpoint: 'https://example.test/late', message: ARRIVAL_REMINDER_MESSAGE },
    ]);
  });

  it('集合時刻の前は届かない', async () => {
    expect(await at('16:50')).toBe(0);
    expect(sent).toEqual([]);
  });

  it('同じ日に何度呼んでも、1回しか届かない', async () => {
    await at('17:10');
    await at('17:25');
    await Promise.all([at('17:30'), at('17:30')]);

    expect(sent).toHaveLength(1);
    expect(await sql`select 1 from public.arrival_reminders`).toHaveLength(1);
  });

  it('古い記録は消える', async () => {
    await sql`insert into public.arrival_reminders (practice_date, member_id, part, sent_at)
      values ('2026-11-01', ${ids.late}, 'first', now())`;
    await at('17:10');

    expect(
      await sql`select 1 from public.arrival_reminders where practice_date = '2026-11-01'`,
    ).toHaveLength(0);
  });
});
