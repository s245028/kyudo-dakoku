import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DOJO_SPOT_CAPACITY } from '../../packages/core/src/index.ts';
import { runAction } from '../functions/_shared/router.ts';
import { clearRecords, connect, insertMember, signInDevice, type Device } from './helpers.ts';

const sql = connect();
let viewer: Device;
let viewerId = '';

type Row = { member_id: string; gender: string; spot: number | null };

beforeEach(async () => {
  await clearRecords(sql);
  viewer = await signInDevice();
  viewerId = (await insertMember(sql, { auth_user_id: viewer.userId })).id;
  await enter(viewerId);
});
afterAll(async () => {
  await clearRecords(sql);
  await sql.end();
});

/** 入室した人にする（いまの時刻に、今日の打刻を入れる） */
async function enter(memberId: string) {
  await sql`insert into public.punches (member_id, punched_at, kind, via)
    values (${memberId}, now(), 'in', 'app')`;
}
const here = async (name?: string) => (await insertMember(sql, name ? { name } : {})).id;

const place = (memberId: string, spot: number | null, userId = viewer.userId) =>
  runAction({ sql, userId, now: new Date() }, 'dojo-spot', { memberId, spot });
const presence = async () => ((await viewer.client.rpc('presence')).data as Row[] | null) ?? [];
const spotOf = async (memberId: string) =>
  (await presence()).find((row) => row.member_id === memberId)?.spot ?? null;

describe('的に置く', () => {
  it('承認済みの部員なら、本人でなくても、部室と的を行き来できる', async () => {
    const other = await here();
    await enter(other);

    expect((await place(other, 3)).ok).toBe(true);
    expect(await spotOf(other)).toBe(3);
    expect((await place(other, 5)).ok).toBe(true);
    expect(await spotOf(other)).toBe(5);
    expect((await place(other, null)).ok).toBe(true);
    expect(await spotOf(other)).toBeNull();
  });

  it('presence は性別も返し、最初は全員が部室（spot が null）', async () => {
    const [row] = await presence();
    expect(row).toMatchObject({ member_id: viewerId, spot: null });
    expect(['male', 'female']).toContain(row?.gender);
  });

  it('いま道場にいない人は置けない', async () => {
    const away = await here();

    expect(await place(away, 2)).toMatchObject({ ok: false });
    await sql`insert into public.punches (member_id, punched_at, kind, via)
      values (${away}, now(), 'in', 'app')`;
    await sql`insert into public.punches (member_id, punched_at, kind, via)
      values (${away}, now(), 'out', 'app')`;
    expect(await place(away, 2)).toMatchObject({ ok: false });
  });

  it('承認していない端末と、未登録の端末は置けない', async () => {
    const pending = await signInDevice();
    await insertMember(sql, { auth_user_id: pending.userId, approved: false });
    const stranger = await signInDevice();

    expect(await place(viewerId, 1, pending.userId)).toMatchObject({ ok: false });
    expect(await place(viewerId, 1, stranger.userId)).toMatchObject({ ok: false });
  });

  it('1つの的には上限まで。上限を超える人は断られ、いる人が動くのは断られない', async () => {
    const people: string[] = [];
    for (let index = 0; index < DOJO_SPOT_CAPACITY + 1; index += 1) {
      const id = await here();
      await enter(id);
      people.push(id);
    }
    for (const id of people.slice(0, DOJO_SPOT_CAPACITY)) {
      expect((await place(id, 4)).ok).toBe(true);
    }

    expect(await place(people.at(-1)!, 4)).toMatchObject({ ok: false });
    // すでにその的にいる人が、もう一度押しても断られない
    expect((await place(people[0]!, 4)).ok).toBe(true);
  });

  it('的の番号は1〜9', async () => {
    expect(await place(viewerId, 0)).toMatchObject({ ok: false });
    expect(await place(viewerId, 10)).toMatchObject({ ok: false });
  });
});

describe('札が外れるとき', () => {
  it('退室の打刻で、札が外れる。入室し直しても部室から', async () => {
    await place(viewerId, 6);
    await sql`insert into public.punches (member_id, punched_at, kind, via)
      values (${viewerId}, now(), 'out', 'app')`;
    expect(await sql`select 1 from public.dojo_spots`).toHaveLength(0);

    await sql`insert into public.punches (member_id, punched_at, kind, via)
      values (${viewerId}, now(), 'in', 'app')`;
    expect(await spotOf(viewerId)).toBeNull();
  });

  it('打刻を取り消したときも、札が外れる', async () => {
    await place(viewerId, 2);
    await sql`update public.punches set canceled_at = now()`;

    expect(await sql`select 1 from public.dojo_spots`).toHaveLength(0);
  });

  it('団練の開始時刻より前に置いた札は、開始のあとは部室に戻る。あとに置いた札は残る', async () => {
    const original = await sql<{ id: string; start: string }[]>`
      select id, start_time::text as start from public.practice_rules
      where weekday = extract(dow from (now() at time zone 'Asia/Tokyo'))`;
    // 練習ルールのない曜日（水・金・日）に流しても確かめられるよう、その日だけ仮のルールを足す
    const added = original.length
      ? []
      : await sql<{ id: string }[]>`
          insert into public.practice_rules (weekday, condition, part, deadline, start_time)
          values (extract(dow from (now() at time zone 'Asia/Tokyo')), 'all', 'whole', '00:00', '00:00')
          returning id`;
    try {
      // 開始は10分前（置いた札は1時間前、あとに置いた札はいま）。
      // 日本時間の0時10分より前は、10分前が前の日の23時台になり「開始はまだ先」と読まれるので、0時にする
      await sql`update public.practice_rules
        set start_time = case
          when (now() at time zone 'Asia/Tokyo')::time < time '00:10' then time '00:00'
          else ((now() at time zone 'Asia/Tokyo') - interval '10 minutes')::time
        end
        where weekday = extract(dow from (now() at time zone 'Asia/Tokyo'))`;
      const late = await here();
      await enter(late);
      await place(viewerId, 7);
      await sql`update public.dojo_spots set placed_at = now() - interval '1 hour'
        where member_id = ${viewerId}`;
      await place(late, 8);

      expect(await spotOf(viewerId)).toBeNull();
      expect(await spotOf(late)).toBe(8);
    } finally {
      for (const rule of original) {
        await sql`update public.practice_rules set start_time = ${rule.start}::time
          where id = ${rule.id}`;
      }
      for (const rule of added) {
        await sql`delete from public.practice_rules where id = ${rule.id}`;
      }
    }
  });
});
