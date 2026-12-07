// `home()` が返す内容の型と、画面に出す値への変換。計算は packages/core を使う。
import {
  isRetiredOn,
  resolvePracticePlan,
  summarizePenalty,
  toPracticeDate,
  upcomingJoinDays,
  upcomingKomaDays,
  upcomingNoticeDays,
  validPunches,
  type Gender,
  type Grade,
  type Koma,
  type MemberStatus,
  type PenaltyState,
  type PenaltyTask,
  type PracticeException,
  type PracticeRule,
  type PunchKind,
  type Role,
} from '@kyudo/core';

export type HomeMember = {
  id: string;
  studentNo: string;
  name: string;
  grade: Grade;
  gender: Gender;
  status: MemberStatus;
  role: Role;
  isAdmin: boolean;
  approved: boolean;
  retiredOn: string | null;
};

export type Penalty = {
  id: string;
  date: string;
  /** 倍になる日数を、`date` より後から数えるときの起算日 */
  countedFrom?: string | null;
  memberId: string;
  name: string;
  studentNo: string;
  reason: string;
  memo: string;
  baseCount: number;
  tasks: PenaltyTask[];
};

export type HomeData = {
  member: HomeMember;
  settings: {
    komaLocked: boolean;
    noticeLeadMinutes: number;
    penaltyDoublingDays: number;
    undoSeconds: number;
    requiresLocation: boolean;
    hitStartDate: string | null;
    /** 出欠の判定と自動の罰を始める日。空の間は判定しない */
    judgeStartDate: string | null;
    leaderPenaltyMultiplier: number;
  };
  rules: PracticeRule[];
  koma: Koma | null;
  exceptions: (Omit<PracticeException, 'contactedAt'> & { contactedAt: string | null })[];
  punches: { id: number; at: string; kind: PunchKind; canceledAt: string | null }[];
  penalties: Penalty[];
  /** 承認を待っている連絡の数。主将・副将・管理者以外は 0 */
  pendingNotices?: number;
  /** 承認を待っている部員の数。主将・副将・管理者以外は 0 */
  pendingMembers?: number;
};

/** 管理者（部員ではないログイン）に返る内容 */
export type AdminHome = {
  member: null;
  isAdmin: true;
  settings: HomeData['settings'];
  pendingNotices?: number;
  pendingMembers?: number;
};

/** 登録していない端末は member が null */
export type Home = HomeData | AdminHome | { member: null };

export function isAdminHome(home: Home): home is AdminHome {
  return 'isAdmin' in home;
}

export type CountedPenalty = Penalty & PenaltyState;

/** 残りのある罰だけを、今日時点の数つきで返す。順番は保つ。 */
export function countPenalties(
  penalties: readonly Penalty[],
  today: string,
  doublingDays: number,
): CountedPenalty[] {
  return penalties
    .map((penalty) => ({ ...penalty, ...summarizePenalty({ ...penalty, today, doublingDays }) }))
    .filter((penalty) => penalty.remaining > 0);
}

/** 罰がある人1人ぶん。打刻画面では名前と残りの数だけを見せる */
export type PenaltyHolder = { memberId: string; name: string; remaining: number };

/** 残っている罰を人ごとにまとめる。並びは、その人のいちばん古い罰の順（渡された順）を保つ */
export function penaltyHolders(penalties: readonly CountedPenalty[]): PenaltyHolder[] {
  const holders = new Map<string, PenaltyHolder>();
  for (const penalty of penalties) {
    const holder = holders.get(penalty.memberId);
    if (holder) holder.remaining += penalty.remaining;
    else
      holders.set(penalty.memberId, {
        memberId: penalty.memberId,
        name: penalty.name,
        remaining: penalty.remaining,
      });
  }
  return [...holders.values()];
}

/** 罰になった日の古い順に並べる。同じ日は渡された順を保つ */
export function oldestFirst(penalties: readonly CountedPenalty[]): CountedPenalty[] {
  return penalties.toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** 罰を人ごとにまとめた1枚のカード（副務の「罰の管理」） */
export type PenaltyCard = {
  memberId: string;
  name: string;
  /** 残りの合計 */
  remaining: number;
  /** やることが決まっていない数の合計 */
  unassigned: number;
  /** 決まったやることで、まだ消化していない数の合計 */
  openTasks: number;
  /** 明日、残りが2倍になる罰がある */
  doublesTomorrow: boolean;
  /** 見ている人自身の罰 */
  mine: boolean;
  /** その人の罰。古い順 */
  penalties: CountedPenalty[];
};

/** 残りが2倍になるまでの日数が、この日数以下なら「明日2倍」 */
const DOUBLES_TOMORROW_DAYS = 1;

/** 残っている罰を人ごとにまとめる。並びは、その人のいちばん古い罰の日付の順 */
export function penaltyCards(
  penalties: readonly CountedPenalty[],
  viewerId: string | null,
): PenaltyCard[] {
  const cards = new Map<string, PenaltyCard>();
  for (const penalty of oldestFirst(penalties)) {
    let card = cards.get(penalty.memberId);
    if (!card) {
      card = {
        memberId: penalty.memberId,
        name: penalty.name,
        remaining: 0,
        unassigned: 0,
        openTasks: 0,
        doublesTomorrow: false,
        mine: penalty.memberId === viewerId,
        penalties: [],
      };
      cards.set(penalty.memberId, card);
    }
    card.remaining += penalty.remaining;
    card.unassigned += penalty.unassigned;
    card.openTasks += penalty.openTasks.length;
    card.doublesTomorrow ||= doublesTomorrow(penalty);
    card.penalties.push(penalty);
  }
  return [...cards.values()];
}

/** 副務の画面の上に出す、今やることの数 */
export function penaltyTotals(cards: readonly PenaltyCard[]) {
  return {
    unassigned: cards.reduce((sum, card) => sum + card.unassigned, 0),
    openTasks: cards.reduce((sum, card) => sum + card.openTasks, 0),
    doublingPeople: cards.filter((card) => card.doublesTomorrow).length,
  };
}

/** 罰1件が、明日2倍になるか */
export function doublesTomorrow(penalty: Pick<CountedPenalty, 'daysToDouble'>): boolean {
  return penalty.daysToDouble <= DOUBLES_TOMORROW_DAYS;
}

export function totalRemaining(penalties: readonly CountedPenalty[]): number {
  return penalties.reduce((total, penalty) => total + penalty.remaining, 0);
}

/** ホーム画面に出す、今の状態。 */
export function describeHome(home: HomeData, now: Date) {
  const today = toPracticeDate(now);
  const { member, rules, koma } = home;
  const exceptions = home.exceptions.map((exception) => ({
    ...exception,
    contactedAt: exception.contactedAt === null ? null : new Date(exception.contactedAt),
  }));
  const plan = resolvePracticePlan({
    date: today,
    memberId: member.id,
    rules,
    koma,
    exceptions,
  });
  const retired = isRetiredOn(member, today);
  const judged = plan !== null && !plan.exempt && (!retired || plan.joined);

  // 保存しておいた内容を表示するときもあるので、今日の打刻だけを見る
  const punches = validPunches(
    home.punches.map((punch) => ({
      memberId: member.id,
      kind: punch.kind,
      at: new Date(punch.at),
      canceledAt: punch.canceledAt === null ? null : new Date(punch.canceledAt),
    })),
  ).filter((punch) => toPracticeDate(punch.at) === today);
  const last = punches.at(-1);

  const requestContext = {
    member,
    now,
    rules,
    koma,
    exceptions,
    settings: home.settings,
    enteredToday: punches.some((punch) => punch.kind === 'in'),
  };

  return {
    today,
    retired,
    noticeDays: upcomingNoticeDays(requestContext),
    komaDays: upcomingKomaDays(requestContext),
    /** 今日判定される場合の予定。判定されなければ null */
    plan: judged ? plan : null,
    inRoomSince: last?.kind === 'in' ? last.at : null,
    /** 今日の入退室（取り消した打刻は含めない）。古い順 */
    todayPunches: punches.map(({ at, kind }) => ({ at, kind })),
    penalties: countPenalties(home.penalties, today, home.settings.penaltyDoublingDays),
    joinDays: retired
      ? upcomingJoinDays({
          memberId: member.id,
          now,
          rules,
          koma,
          exceptions,
          settings: home.settings,
        })
      : [],
  };
}

export type HomeView = ReturnType<typeof describeHome>;
