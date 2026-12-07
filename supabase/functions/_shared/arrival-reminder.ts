// 集合時刻を過ぎても入室していない人に、通知を1回だけ送る
import {
  addDays,
  ARRIVAL_REMINDER_MESSAGE,
  isJudgedDate,
  membersToRemind,
  toPracticeDate,
} from '../../../packages/core/src/index.ts';
import { inTransaction, type Sql } from './db.ts';
import { notify, type PushSender } from './push.ts';
import {
  loadExceptions,
  loadKoma,
  loadPunches,
  loadRules,
  loadSettings,
  lockJudgeableMembers,
} from './store.ts';

/** 送った記録を残す日数 */
const KEEP_DAYS = 7;

/**
 * 15分ごとに呼ぶ。集合時刻を過ぎて、まだ入室の打刻がない人に、1人1日1回だけ送る。
 * 先に送った記録を残してから送るので、同時に動いても、失敗しても、2回目は送らない。
 * 戻り値は、送った人数。
 */
export async function runArrivalReminders(
  sql: Sql,
  now: Date,
  sendPush?: PushSender,
): Promise<number> {
  const date = toPracticeDate(now);
  const userIds = await inTransaction(sql, async (tx) => {
    await tx`delete from public.arrival_reminders where practice_date < ${addDays(date, -KEEP_DAYS)}`;
    // 判定を始める日より前は、遅刻の判定をしないので、通知も送らない
    if (!isJudgedDate(date, (await loadSettings(tx)).judgeStartDate)) return [];
    const members = await lockJudgeableMembers(tx, null);
    if (members.length === 0) return [];
    const ids = members.map((member) => member.id);
    const [settings, rules, koma, exceptions, punches] = await Promise.all([
      loadSettings(tx),
      loadRules(tx),
      loadKoma(tx, ids),
      loadExceptions(tx, date),
      loadPunches(tx, date, ids),
    ]);
    const targets = membersToRemind({
      date,
      now,
      members,
      komaOf: (memberId) => koma.get(memberId) ?? null,
      rules,
      exceptions,
      punches,
      settings,
    });
    const claimed: string[] = [];
    for (const target of targets) {
      const [row] = await tx<{ memberId: string }[]>`
        insert into public.arrival_reminders ${tx({
          practice_date: date,
          member_id: target.memberId,
          part: target.part,
          sent_at: now,
        })}
        on conflict (practice_date, member_id) do nothing returning member_id as "memberId"`;
      if (row) claimed.push(row.memberId);
    }
    if (claimed.length === 0) return [];
    const users = await tx<{ id: string }[]>`
      select auth_user_id as id from public.members
      where id in ${tx(claimed)} and auth_user_id is not null`;
    return users.map((user) => user.id);
  });
  await notify(sql, userIds, ARRIVAL_REMINDER_MESSAGE, sendPush);
  return userIds.length;
}
