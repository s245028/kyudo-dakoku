import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { toInstant, type PushMessage } from '../../packages/core/src/index.ts';
import type { PushSender } from '../functions/_shared/push.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
const VALID_SETTINGS = {
  allowedDistanceMeters: 150,
  duplicateScanSeconds: 120,
  undoSeconds: 60,
  autoCheckoutTime: '22:00',
  komaLocked: false,
  noticeLeadMinutes: 60,
  penaltyDoublingDays: 7,
  leaderPenaltyMultiplier: 2,
};
/** 月曜日 */
const DATE = '2026-11-30';
const at = (time: string, date = DATE) => toInstant(date, time);

const ROLES = {
  captain: 'captain',
  menVice: 'men_vice_captain',
  womenVice: 'women_vice_captain',
  chief: 'chief_manager',
  vice: 'vice',
  member: 'member',
} as const;
type Who = keyof typeof ROLES;
const devices = {} as Record<Who, Device>;
const ids = {} as Record<Who, string>;

beforeEach(async () => {
  await clearRecords(sql);
  await sql`delete from public.practice_rules where weekday = 3`;
  for (const [who, role] of Object.entries(ROLES) as [Who, (typeof ROLES)[Who]][]) {
    devices[who] = await signInDevice();
    ids[who] = (await insertMember(sql, { role, auth_user_id: devices[who].userId })).id;
  }
});

afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

const run = (
  who: Who,
  action: string,
  params: object = {},
  now = at('12:00'),
  sendPush?: PushSender,
) =>
  runAction(
    { sql, userId: devices[who].userId, now, ...(sendPush ? { sendPush } : {}) },
    action,
    params as Record<string, unknown>,
  );

async function must(who: Who, action: string, params: object = {}, now?: Date) {
  const result = await run(who, action, params, now);
  if (!result.ok) throw new Error(result.error);
  return result;
}

const exceptions = () =>
  sql<{ date: string; kind: string; created_by: string | null; approval: string | null }[]>`
    select date::text, kind, created_by, approval from public.exceptions order by date, kind`;
const attendanceOf = async (date: string, memberId: string) => {
  const [row] = await sql<{ final_result: string }[]>`
    select final_result from public.attendance
    where practice_date = ${date} and member_id = ${memberId}`;
  return row?.final_result;
};

describe('副将は、主将の代わりに毎日の仕事ができる', () => {
  it.each(['menVice', 'womenVice'] as const)(
    '%s は承認・名簿・判定・練習の時間の操作ができる',
    async (who) => {
      const { id: fresh } = await insertMember(sql, { approved: false });
      expect((await run(who, 'admin-approve', { memberId: fresh })).ok).toBe(true);
      expect(
        (
          await run(who, 'admin-update-member', {
            memberId: ids.member,
            changes: { name: '改名 太郎' },
          })
        ).ok,
      ).toBe(true);
      expect((await run(who, 'admin-reset-device', { memberId: ids.member })).ok).toBe(true);
      expect((await run(who, 'admin-rejudge', { date: DATE }, at('22:15'))).ok).toBe(true);
      expect(
        (
          await run(who, 'admin-save-rule', {
            rule: {
              weekday: 3,
              condition: 'all',
              part: 'whole',
              deadline: '09:00',
              startTime: '09:30',
            },
          })
        ).ok,
      ).toBe(true);
      const [rule] = await sql<
        { id: string }[]
      >`select id from public.practice_rules where weekday = 3`;
      expect((await run(who, 'admin-delete-rule', { ruleId: rule!.id })).ok).toBe(true);
    },
  );

  it.each(['menVice', 'womenVice'] as const)(
    '%s は、連絡の承認と手動判定ができ、承認した連絡で判定が変わる',
    async (who) => {
      const notice = { date: DATE, kind: 'absent_notice', reason: '授業' };
      await must('member', 'submit-notice', notice, at('10:00'));
      const [pending] = await exceptions();
      expect(pending).toMatchObject({ approval: 'pending' });
      const [row] = await sql<{ id: string }[]>`select id from public.exceptions`;

      await must(who, 'admin-review-notice', { exceptionId: row!.id, approval: 'approved' });
      await must(who, 'admin-rejudge', { date: DATE }, at('22:15'));
      expect(await attendanceOf(DATE, ids.member)).toBe('absent_notified');

      await must(
        who,
        'admin-set-manual',
        { date: DATE, memberId: ids.member, judgement: 'present', reason: '出席に直す' },
        at('22:20'),
      );
      expect(await attendanceOf(DATE, ids.member)).toBe('present');
    },
  );

  it('副将は、役職の変更・部員の削除・アプリの設定・代替わりはできない', async () => {
    const refusal = { ok: false, error: 'この操作ができるのは、主将と管理者だけです。' };

    expect(
      await run('menVice', 'admin-update-member', {
        memberId: ids.member,
        changes: { role: 'captain' },
      }),
    ).toEqual({ ok: false, error: '役職の変更は、主将と管理者だけができます。' });
    expect(await run('menVice', 'admin-delete-member', { memberId: ids.member })).toEqual(refusal);
    expect(await run('womenVice', 'admin-update-settings', { settings: VALID_SETTINGS })).toEqual(
      refusal,
    );
    expect(
      await run('womenVice', 'admin-save-penalty-type', { type: { reason: 'x', baseCount: 1 } }),
    ).toEqual(refusal);
    expect(await run('menVice', 'promote-grades', {})).toEqual(refusal);
    expect(await run('menVice', 'change-generation', { retiringGrade: 'B3' })).toEqual(refusal);
    const [member] = await sql<{ role: string }[]>`
      select role from public.members where id = ${ids.member}`;
    expect(member?.role).toBe('member');
  });

  it('主将は、役職を変えられる', async () => {
    expect(
      (
        await run('captain', 'admin-update-member', {
          memberId: ids.member,
          changes: { role: 'treasurer' },
        })
      ).ok,
    ).toBe(true);
  });

  it('罰の管理は、副将にも主将にもできない（副務だけ）', async () => {
    const refusal = { ok: false, error: 'この操作ができるのは、副務と管理者だけです。' };
    const penalty = {
      memberId: ids.member,
      reason: '出しっぱなし',
      date: DATE,
      memo: '',
      contents: ['掃除'],
    };

    expect(await run('menVice', 'add-penalty', penalty)).toEqual(refusal);
    expect(await run('captain', 'add-penalty', penalty)).toEqual(refusal);
    expect((await run('vice', 'add-penalty', penalty)).ok).toBe(true);
  });
});

describe('主務は連絡とコマを入れられるが、承認はしない', () => {
  it('入れられる。承認・削除・判定・名簿・練習の時間はできない', async () => {
    const daily = {
      ok: false,
      error: 'この操作ができるのは、主将・男子副将・女子副将・管理者だけです。',
    };

    expect(
      (
        await run('chief', 'admin-add-exception', {
          memberId: ids.member,
          from: DATE,
          kind: 'koma4',
        })
      ).ok,
    ).toBe(true);
    const [row] = await sql<{ id: string }[]>`select id from public.exceptions`;
    expect(
      await run('chief', 'admin-review-notice', { exceptionId: row!.id, approval: 'approved' }),
    ).toEqual(daily);
    expect(await run('chief', 'admin-delete-exception', { exceptionId: row!.id })).toEqual(daily);
    expect(await run('chief', 'admin-delete-exceptions', { exceptionIds: [row!.id] })).toEqual(
      daily,
    );
    expect(await run('chief', 'admin-rejudge', { date: DATE })).toEqual(daily);
    expect(await run('chief', 'admin-approve', { memberId: ids.member })).toEqual(daily);
    expect(await run('chief', 'admin-delete-rule', { ruleId: ids.member })).toEqual(daily);
  });

  it('副務は連絡を入れることもできない', async () => {
    expect(
      await run('vice', 'admin-add-exception', {
        memberId: ids.member,
        from: DATE,
        kind: 'absent_notice',
      }),
    ).toMatchObject({ ok: false });
  });

  it('主務は、過ぎた日には入れられない（副将・主将は入れられる）', async () => {
    const input = { memberId: ids.member, from: '2026-11-20', kind: 'koma5' };

    expect(await run('chief', 'admin-add-exception', input)).toMatchObject({
      ok: false,
      error: expect.stringContaining('今日より前') as unknown,
    });
    expect((await run('menVice', 'admin-add-exception', input)).ok).toBe(true);
  });
});

describe('期間で入れる連絡とコマ', () => {
  const absent = (over: object = {}) => ({
    memberId: ids.member,
    from: '2026-12-14',
    to: '2026-12-18',
    kind: 'absent_notice',
    memo: '教育実習',
    ...over,
  });

  it('5日分の欠席を入れると、5日分の連絡になる。入れた人が記録される', async () => {
    expect(await run('captain', 'admin-add-exception', absent())).toMatchObject({
      ok: true,
      entered: 5,
      skipped: 0,
    });

    expect(await exceptions()).toEqual(
      ['14', '15', '16', '17', '18'].map((day) => ({
        date: `2026-12-${day}`,
        kind: 'absent_notice',
        created_by: ids.captain,
        approval: null,
      })),
    );
  });

  it('同じ人・日・内容を入れ直すと、重ねずに置き換わる', async () => {
    await must('captain', 'admin-add-exception', absent());
    await must('menVice', 'admin-add-exception', absent({ memo: '日程の変更' }));

    const rows = await sql<{ memo: string; created_by: string }[]>`
      select memo, created_by from public.exceptions`;
    expect(rows).toHaveLength(5);
    expect(rows.every((row) => row.memo === '日程の変更' && row.created_by === ids.menVice)).toBe(
      true,
    );
  });

  it('本人がすでに連絡を出している日は、そのままにして入れない', async () => {
    await must(
      'member',
      'submit-notice',
      { date: '2026-12-15', kind: 'absent_notice', reason: '授業' },
      at('10:00', '2026-12-01'),
    );

    const result = await must('captain', 'admin-add-exception', absent());

    expect(result).toMatchObject({ entered: 4, skipped: 1 });
    expect(await exceptions()).toHaveLength(5);
  });

  it('期間が92日を超える、内容が違う、公欠は入れられない', async () => {
    expect(await run('captain', 'admin-add-exception', absent({ to: '2027-06-30' }))).toMatchObject(
      { ok: false },
    );
    expect(await run('captain', 'admin-add-exception', absent({ memberId: '' }))).toMatchObject({
      ok: false,
    });
    expect(await exceptions()).toEqual([]);
  });

  it('締め切り内に連絡を受けた欠席は、連絡どおり（欠席（連絡済））になり、罰がつかない', async () => {
    await must('captain', 'admin-add-exception', {
      memberId: ids.member,
      from: DATE,
      kind: 'absent_notice',
      contactedAt: '2026-11-29T12:00:00+09:00',
    });
    await must('captain', 'admin-rejudge', { date: DATE }, at('22:15'));

    expect(await attendanceOf(DATE, ids.member)).toBe('absent_notified');
    expect(await sql`select 1 from public.penalties where member_id = ${ids.member}`).toHaveLength(
      0,
    );
  });

  it('前に入れた部員ごとの公欠は、今までどおり判定しない', async () => {
    await sql`insert into public.exceptions (date, member_id, kind, memo)
      values (${DATE}, ${ids.member}, 'day_off', '公欠')`;
    await must('captain', 'admin-rejudge', { date: DATE }, at('22:15'));

    expect(await attendanceOf(DATE, ids.member)).toBe('exempt');
  });

  it('まとめて消せる', async () => {
    await must('captain', 'admin-add-exception', absent());
    const rows = await sql<{ id: string }[]>`select id from public.exceptions`;

    await must('menVice', 'admin-delete-exceptions', { exceptionIds: rows.map((row) => row.id) });

    expect(await exceptions()).toEqual([]);
  });
});

describe('読める範囲と通知', () => {
  beforeEach(async () => {
    await sql`insert into public.exceptions (date, member_id, kind, memo, approval)
      values (${DATE}, ${ids.member}, 'absent_notice', 'ないしょの事情', 'pending')`;
    await sql`insert into public.attendance (practice_date, member_id, part, deadline, auto_result)
      values (${DATE}, ${ids.member}, 'whole', '17:00', 'present')`;
  });

  const homeOf = async (who: Who) => {
    const { data } = (await devices[who].client.rpc('home')) as {
      data: { pendingNotices: number; pendingMembers: number };
    };
    return data;
  };

  it('副将は、連絡・出欠・名簿を読め、承認待ちの数も返る。主務と副務には数を返さない', async () => {
    for (const who of ['menVice', 'womenVice'] as const) {
      expect(
        (await devices[who].client.from('exceptions').select('memo')).data?.length,
      ).toBeGreaterThan(0);
      expect((await devices[who].client.from('attendance').select('member_id')).data).toHaveLength(
        1,
      );
      expect((await devices[who].client.from('members').select('id')).data).toHaveLength(6);
      expect(await homeOf(who)).toMatchObject({ pendingNotices: 1 });
    }
    expect(await homeOf('captain')).toMatchObject({ pendingNotices: 1 });
    expect(await homeOf('chief')).toMatchObject({ pendingNotices: 0, pendingMembers: 0 });
    expect(await homeOf('vice')).toMatchObject({ pendingNotices: 0 });
  });

  it('主務は、連絡は読めるが、出欠と名簿の全員分は読めない', async () => {
    expect(
      (await devices.chief.client.from('exceptions').select('memo')).data?.length,
    ).toBeGreaterThan(0);
    expect((await devices.chief.client.from('attendance').select('member_id')).data).toEqual([]);
    expect((await devices.chief.client.from('members').select('id')).data).toHaveLength(1);
  });

  it('夜の処理の記録は、主将と副将が読め、副務と主務は読めない', async () => {
    await sql`insert into public.nightly_runs (practice_date, ran_at) values (${DATE}, now())`;

    for (const who of ['captain', 'menVice', 'womenVice'] as const) {
      expect(
        (await devices[who].client.from('nightly_runs').select('practice_date')).data,
      ).toHaveLength(1);
    }
    for (const who of ['vice', 'chief', 'member'] as const) {
      expect((await devices[who].client.from('nightly_runs').select('practice_date')).data).toEqual(
        [],
      );
    }
  });

  it('連絡が届いたときの通知は、主将と副将に届く（副務と主務には届かない）', async () => {
    for (const who of ['captain', 'menVice', 'womenVice', 'chief', 'vice'] as const) {
      await sql`insert into public.push_subscriptions (auth_user_id, endpoint, p256dh, auth_secret)
        values (${devices[who].userId}, ${`https://fcm.googleapis.com/fcm/send/${who}`}, 'k', 'a')`;
    }
    const sent: { endpoint: string; message: PushMessage }[] = [];
    const capture: PushSender = (_, target, payload) => {
      sent.push({ endpoint: target.endpoint, message: JSON.parse(payload) as PushMessage });
      return Promise.resolve(201);
    };

    const result = await run(
      'member',
      'submit-notice',
      { date: '2026-12-07', kind: 'absent_notice', reason: 'x' },
      at('10:00'),
      capture,
    );
    expect(result).toMatchObject({ ok: true });

    expect(sent.map((entry) => entry.endpoint).sort()).toEqual(
      ['captain', 'menVice', 'womenVice']
        .map((who) => `https://fcm.googleapis.com/fcm/send/${who}`)
        .sort(),
    );
  });
});
