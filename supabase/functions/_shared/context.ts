import {
  canAdminister,
  canEditLineups,
  canEnterNotices,
  canManageSelections,
  canRecordClubTachi,
  canRunDailyDuties,
  canManagePenalties,
  canStocktake,
  canViewInventory,
  isEnrolled,
  STATUS_LABELS,
} from '../../../packages/core/src/index.ts';
import type { Sql } from './db.ts';
import { AppError } from './errors.ts';
import type { PushSender } from './push.ts';
import { findMemberByDevice, lockMemberByDevice, type MemberRow } from './store.ts';

/** 1回の操作で使うもの。`userId` はログインを確かめた端末の識別子 */
export type RequestContext = {
  sql: Sql;
  userId: string;
  now: Date;
  /** 通知の送り方。テストで差し替える */
  sendPush?: PushSender;
};

export const UNREGISTERED_MESSAGE = 'この端末は登録されていません。登録し直してください。';

/** この端末の、在籍中の部員をロックして返す。承認が必要な操作は呼び出し側で確かめる。 */
export async function requireEnrolledMember(tx: Sql, userId: string): Promise<MemberRow> {
  const member = await lockMemberByDevice(tx, userId);
  if (!member) throw new AppError(UNREGISTERED_MESSAGE);
  if (!isEnrolled(member.status)) {
    throw new AppError(
      `${STATUS_LABELS[member.status]}のため打刻できません。主将に確認してください。`,
    );
  }
  return member;
}

/**
 * 管理の操作をする人。`id` は部員の id で、管理者ログイン（部員ではない）は null。
 * 記録した人の列には、この `id` をそのまま入れる。
 * `isAdmin` は、管理者ログインか、管理者に指定された部員。
 * `administers` は、主将だけの操作（アプリの設定・代替わり・役職の変更・部員の削除）もできるか。
 * `runsDaily` は、主将の代わりに毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）ができるか。
 */
export type Actor = {
  id: string | null;
  isAdmin: boolean;
  administers: boolean;
  runsDaily: boolean;
};

export async function isAdmin(tx: Sql, userId: string): Promise<boolean> {
  const [admin] = await tx`select 1 from public.admins where auth_user_id = ${userId}`;
  return admin !== undefined;
}

// 管理の操作は、自分の行をロックせずに確かめる。複数の部員をロックする操作は
// id の順にロックするので、先に自分の行をロックすると行き詰まることがある。
async function requireActor(
  tx: Sql,
  userId: string,
  allows: (member: MemberRow) => boolean,
  refusal: string,
): Promise<Actor> {
  if (await isAdmin(tx, userId)) {
    return { id: null, isAdmin: true, administers: true, runsDaily: true };
  }
  const member = await findMemberByDevice(tx, userId);
  if (!member || !allows(member)) throw new AppError(refusal);
  return {
    id: member.id,
    isAdmin: member.isAdmin,
    administers: canAdminister(member),
    runsDaily: canRunDailyDuties(member),
  };
}

export const requireOfficer = (tx: Sql, userId: string) =>
  requireActor(tx, userId, canManagePenalties, 'この操作ができるのは、副務と管理者だけです。');

/** 主将だけの操作（アプリの設定・代替わり・役職の変更・部員の削除） */
export const requireCaptain = (tx: Sql, userId: string) =>
  requireActor(tx, userId, canAdminister, 'この操作ができるのは、主将と管理者だけです。');

/** 毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）。主将の代わりに、副将もできる */
export const requireDailyDuty = (tx: Sql, userId: string) =>
  requireActor(
    tx,
    userId,
    canRunDailyDuties,
    'この操作ができるのは、主将・男子副将・女子副将・管理者だけです。',
  );

/** 連絡と授業のコマを入れる。毎日の仕事ができる人と、主務（承認はしない） */
export const requireNoticeEntry = (tx: Sql, userId: string) =>
  requireActor(
    tx,
    userId,
    canEnterNotices,
    '連絡を入れられるのは、主将・男子副将・女子副将・主務・管理者だけです。',
  );

export const requireLineupEditor = (tx: Sql, userId: string) =>
  requireActor(
    tx,
    userId,
    canEditLineups,
    '立ち順を作れるのは、主将・男子副将・女子副将・主務・管理者だけです。',
  );

/** 部全体と部員ごとの予定を変える人。立ち順を作れる人と同じ */
export const requireScheduleEditor = (tx: Sql, userId: string) =>
  requireActor(
    tx,
    userId,
    canEditLineups,
    '予定を変えられるのは、主将・男子副将・女子副将・主務・管理者だけです。',
  );

export const requireClubRecorder = (tx: Sql, userId: string) =>
  requireActor(
    tx,
    userId,
    canRecordClubTachi,
    '立ちの記録ができるのは、副務・主将・男子副将・女子副将・主務・管理者だけです。',
  );

export const requireSelectionManager = (tx: Sql, userId: string) =>
  requireActor(
    tx,
    userId,
    canManageSelections,
    '選考を作れるのは、主将・男子副将・女子副将・管理者だけです。',
  );

/** 備品の置き場所・棚卸の開始と確定・「買った」・廃棄・CSV。副務と管理者 */
export const requireInventoryManager = (tx: Sql, userId: string) =>
  requireActor(tx, userId, canManagePenalties, '備品の管理ができるのは、副務と管理者だけです。');

/** 棚卸で数を入れる。役職持ちと管理者 */
export const requireStocktaker = (tx: Sql, userId: string) =>
  requireActor(tx, userId, canStocktake, '棚卸ができるのは、役職のある人と管理者だけです。');

/** 備品を借りる・返す・使った報告など。承認済みの部員全員 */
export const requireInventoryUser = (tx: Sql, userId: string) =>
  requireActor(tx, userId, canViewInventory, '承認された部員だけが使えます。');
