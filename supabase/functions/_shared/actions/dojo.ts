// 在室の配置図：的に名前を置く・部室に戻す。承認済みの部員なら、だれの名前でも動かせる
import {
  DOJO_SPOT_CAPACITY,
  DOJO_SPOT_COUNT,
  isApprovedMember,
  toPracticeDate,
} from '../../../../packages/core/src/index.ts';
import { isAdmin, UNREGISTERED_MESSAGE, type RequestContext } from '../context.ts';
import { inTransaction } from '../db.ts';
import { AppError } from '../errors.ts';
import { uuidParam, type Params } from '../params.ts';
import { findMemberByDevice } from '../store.ts';

/** 古い置き場所を残す日数 */
const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function spotParam(params: Params): number | null {
  const spot = params['spot'];
  if (spot === null || spot === undefined) return null;
  if (typeof spot !== 'number' || !Number.isInteger(spot) || spot < 1 || spot > DOJO_SPOT_COUNT) {
    throw new AppError('的の番号が正しくありません。');
  }
  return spot;
}

export async function setDojoSpot({ sql, userId, now }: RequestContext, params: Params) {
  const memberId = uuidParam(params, 'memberId');
  const spot = spotParam(params);
  const today = toPracticeDate(now);
  await inTransaction(sql, async (tx) => {
    let actorId: string | null = null;
    if (!(await isAdmin(tx, userId))) {
      const member = await findMemberByDevice(tx, userId);
      if (!member) throw new AppError(UNREGISTERED_MESSAGE);
      if (!isApprovedMember(member)) throw new AppError('承認された部員だけが動かせます。');
      actorId = member.id;
    }
    // 同じ的に同時に置いても、上限を超えないようにする
    await tx`select pg_advisory_xact_lock(hashtext('dojo_spots'))`;
    const [latest] = await tx<{ kind: string }[]>`
      select kind from public.punches
      where member_id = ${memberId} and practice_date = ${today} and canceled_at is null
      order by punched_at desc, id desc limit 1`;
    if (latest?.kind !== 'in') throw new AppError('いま道場にいる人だけが動かせます。');

    if (spot === null) {
      await tx`delete from public.dojo_spots where practice_date = ${today} and member_id = ${memberId}`;
    } else {
      // 団練の開始で外れた札は、いない人として数える
      const [crowd] = await tx<{ count: number }[]>`
        select count(*)::int as count from public.dojo_spots
        where practice_date = ${today} and spot = ${spot} and member_id <> ${memberId}
          and placed_at >= coalesce(private.dojo_spot_boundary(), '-infinity')`;
      if ((crowd?.count ?? 0) >= DOJO_SPOT_CAPACITY) throw new AppError('この的はいっぱいです。');
      await tx`insert into public.dojo_spots ${tx({
        practice_date: today,
        member_id: memberId,
        spot,
        placed_at: now,
        placed_by: actorId,
      })}
        on conflict (practice_date, member_id)
        do update set spot = excluded.spot, placed_at = excluded.placed_at,
          placed_by = excluded.placed_by`;
    }
    const oldest = toPracticeDate(new Date(now.getTime() - KEEP_DAYS * DAY_MS));
    await tx`delete from public.dojo_spots where practice_date < ${oldest}`;
    await tx`select realtime.send('{}'::jsonb, 'changed', 'presence', true)`;
  });
  return {};
}
