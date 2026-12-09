import type { PracticeDate } from './date.ts';

export const MEMBER_STATUSES = ['active', 'retired', 'suspended', 'graduated'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/**
 * 役職は1人1つ。会計の権限は部員と同じ。
 * アプリを管理する「管理者」は役職とは別の指定（`isAdmin`）で、どの役職にも重ねられる。
 */
export const ROLES = [
  'member',
  'captain',
  'men_vice_captain',
  'women_vice_captain',
  'chief_manager',
  'vice',
  'treasurer',
] as const;
export type Role = (typeof ROLES)[number];

export const GRADES = ['B1', 'B2', 'B3', 'B4', 'M1', 'M2'] as const;
export type Grade = (typeof GRADES)[number];

export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

export const STATUS_LABELS: Record<MemberStatus, string> = {
  active: '現役',
  retired: '引退',
  suspended: '休部・退部',
  graduated: '卒業',
};

export const ROLE_LABELS: Record<Role, string> = {
  member: '部員',
  captain: '主将',
  men_vice_captain: '男子副将',
  women_vice_captain: '女子副将',
  chief_manager: '主務',
  vice: '副務',
  treasurer: '会計',
};

export const ADMIN_LABEL = '管理者';

export const GRADE_LABELS: Record<Grade, string> = {
  B1: '1年',
  B2: '2年',
  B3: '3年',
  B4: '4年',
  M1: '院1年',
  M2: '院2年',
};

export const GENDER_LABELS: Record<Gender, string> = {
  male: '男',
  female: '女',
};

export type Member = {
  id: string;
  status: MemberStatus;
  approved: boolean;
  retiredOn: PracticeDate | null;
};

/** 在籍中（現役・引退）か。休部・退部と卒業の人は打刻も判定もしない。 */
export function isEnrolled(status: MemberStatus): boolean {
  return status === 'active' || status === 'retired';
}

/** 判定・打刻・管理の対象になる部員（承認済みで在籍中）か。 */
export function isApprovedMember(member: Pick<Member, 'status' | 'approved'>): boolean {
  return member.approved && isEnrolled(member.status);
}

type WithRole = Pick<Member, 'status' | 'approved'> & { role: Role; isAdmin: boolean };

/** 部の中心の4役。立ち順を作れ、立ち順では互いに別の列にする */
export const LEADER_ROLES: readonly Role[] = [
  'captain',
  'men_vice_captain',
  'women_vice_captain',
  'chief_manager',
];

/** 画面に出す役職の名前。役職のない部員は空、管理者は後ろに足す */
export function roleLabels(member: Pick<WithRole, 'role' | 'isAdmin'>): string[] {
  return [
    ...(member.role === 'member' ? [] : [ROLE_LABELS[member.role]]),
    ...(member.isAdmin ? [ADMIN_LABEL] : []),
  ];
}

/**
 * 主将だけの操作（アプリの設定・代替わり・役職の変更・部員の削除）ができるか。主将と管理者。
 * 毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）は `canRunDailyDuties`。
 */
export function canAdminister(member: WithRole): boolean {
  return isApprovedMember(member) && (member.role === 'captain' || member.isAdmin);
}

/** 主将の代わりに、毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）ができるか。主将・副将・管理者。 */
export function canRunDailyDuties(member: WithRole): boolean {
  return (
    canAdminister(member) ||
    (isApprovedMember(member) &&
      (member.role === 'men_vice_captain' || member.role === 'women_vice_captain'))
  );
}

/** 連絡と授業のコマを、承認なしで入れられるか。毎日の仕事ができる人と、主務（承認はしない）。 */
export function canEnterNotices(member: WithRole): boolean {
  return canRunDailyDuties(member) || (isApprovedMember(member) && member.role === 'chief_manager');
}

/** 連絡の承認の画面を開けるか。入れられる人に加えて、副務（見るだけ）。 */
export function canViewNotices(member: WithRole): boolean {
  return canEnterNotices(member) || (isApprovedMember(member) && member.role === 'vice');
}

/** 立ち順を作り、部全体の予定を変えられるか。4役と管理者。 */
export function canEditLineups(member: WithRole): boolean {
  return canAdminister(member) || (isApprovedMember(member) && LEADER_ROLES.includes(member.role));
}

/** 部の立ちの的中を記録する人。副務に加えて立ち順を作れる役職。 */
export function canRecordClubTachi(member: WithRole): boolean {
  return canEditLineups(member) || (isApprovedMember(member) && member.role === 'vice');
}

/** 選考を作り、設定やメンバーの印を変更する人。主務と副務は含めない。 */
export function canManageSelections(member: WithRole): boolean {
  return (
    canAdminister(member) ||
    (isApprovedMember(member) &&
      (member.role === 'men_vice_captain' || member.role === 'women_vice_captain'))
  );
}

/** 選考の画面を役職の項目から開けるか。選考を扱う人に加えて、副務（見るだけ。補充は入れられる）。 */
export function canViewSelections(member: WithRole): boolean {
  return canManageSelections(member) || (isApprovedMember(member) && member.role === 'vice');
}

const STATS_ROLES: readonly Role[] = ['vice', 'men_vice_captain', 'women_vice_captain'];

/** 部全体の集計を見られるか。主将・副務・男子副将・女子副将・管理者。 */
export function canViewStats(member: WithRole): boolean {
  return canAdminister(member) || (isApprovedMember(member) && STATS_ROLES.includes(member.role));
}

/** 役職の画面の項目。並びは、項目の一覧に出す順 */
export const OFFICER_SECTIONS = [
  'notices',
  'lineup',
  'clubTachi',
  'attendance',
  'penalties',
  'clubSchedule',
  'roster',
  'selections',
  'squadStats',
  'squadLineup',
  'squadAttendance',
  'squadSchedule',
  'stats',
  'export',
  'inventory',
  'stocktake',
  'practiceTimes',
  'appSettings',
  'yearly',
] as const;
export type OfficerSection = (typeof OFFICER_SECTIONS)[number];

/** その人の役職の画面に出す項目。空なら、役職の画面そのものを出さない。 */
export function officerSections(member: WithRole): OfficerSection[] {
  const penalties = canManagePenalties(member);
  if (canAdminister(member)) {
    // 罰と備品の管理は、主将は扱わない（副務と管理者だけ）
    return OFFICER_SECTIONS.filter(
      (section) =>
        (section !== 'penalties' || penalties) &&
        (section !== 'inventory' || canManageInventory(member)),
    );
  }
  const daily = canRunDailyDuties(member);
  const allowed: Partial<Record<OfficerSection, boolean>> = {
    // 副務は見るだけ、主務は入れるだけ、主将と副将は承認もする
    notices: canViewNotices(member),
    attendance: daily,
    penalties,
    lineup: canEditLineups(member),
    clubTachi: canRecordClubTachi(member),
    roster: daily,
    selections: canViewSelections(member),
    clubSchedule: canEditLineups(member),
    // 大会の段の強練の項目。立ち順と予定は立ち順を作る人、出欠は連絡を見られる人
    squadLineup: canEditLineups(member),
    squadSchedule: canEditLineups(member),
    squadAttendance: canViewNotices(member),
    stats: canViewStats(member),
    // 張り出す順位は、集計を見られる人が出せる。データの書き出しは、毎日の仕事ができる人が出せる
    export: canViewStats(member),
    practiceTimes: daily,
    inventory: canManageInventory(member),
    stocktake: canStocktake(member),
  };
  const sections = OFFICER_SECTIONS.filter((section) => allowed[section]);
  // 強練のまとめは、役職の画面を開ける人なら誰でも見られる（ほかに項目がない人には、画面そのものを出さない）
  return sections.length > 0
    ? OFFICER_SECTIONS.filter((section) => section === 'squadStats' || sections.includes(section))
    : sections;
}

/** 備品の在庫・貸出中・買い出しリストを見られるか。承認済みの部員全員 */
export function canViewInventory(member: Pick<Member, 'status' | 'approved'>): boolean {
  return isApprovedMember(member);
}

/** 備品を借りる・返す・使った報告・確定後に足す・買い出しに書く・壊れたを知らせる。承認済みの部員全員 */
export const canUseInventory = canViewInventory;

/** 棚卸で数を入れられるか。役職持ち（部員以外の承認済み）と管理者 */
export function canStocktake(member: WithRole): boolean {
  return isApprovedMember(member) && (member.role !== 'member' || member.isAdmin);
}

/** 備品の管理（置き場所・棚卸の開始と確定・「買った」・廃棄・CSV）。副務と管理者 */
export function canManageInventory(member: WithRole): boolean {
  return isApprovedMember(member) && (member.role === 'vice' || member.isAdmin);
}

/** 罰をつける・割り当てる・消化する・取り消すことができるか。主将はできない。 */
export function canManagePenalties(member: WithRole): boolean {
  return isApprovedMember(member) && (member.role === 'vice' || member.isAdmin);
}

/** 対応を待っているものの数。承認待ちの連絡と部員、やることを割り当てていない罰 */
export type WaitingCounts = { notices: number; members: number; tasks: number };

/** その人が対応する分の合計。3本線の赤丸とアイコンの数字に出す。 */
export function waitingCount(member: WithRole, counts: WaitingCounts): number {
  const approvals = canRunDailyDuties(member) ? counts.notices + counts.members : 0;
  return approvals + (canManagePenalties(member) ? counts.tasks : 0);
}

/** 管理できる人が1人は残るか。いなくなると、アプリから誰も管理できなくなる。 */
export function hasActingManager(members: readonly WithRole[]): boolean {
  return members.some(canAdminister);
}

/**
 * 管理者の指定を付け外しすることと、管理者の部員を変えることは、管理者だけができる。
 * できない理由を返す。できるなら null。
 */
export function adminOnlyRefusal(input: {
  actorIsAdmin: boolean;
  targetIsAdmin: boolean;
  /** 管理者の指定を変えるときの、変更後の値 */
  nextIsAdmin?: boolean | undefined;
}): string | null {
  const { actorIsAdmin, targetIsAdmin, nextIsAdmin } = input;
  if (actorIsAdmin || (!targetIsAdmin && nextIsAdmin !== true)) return null;
  return '管理者の指定と、管理者の部員の変更は、管理者だけができます。';
}

/** その日を引退後として扱うか。引退日がなければ、引退にした人は常に引退後。 */
export function isRetiredOn(
  member: Pick<Member, 'status' | 'retiredOn'>,
  date: PracticeDate,
): boolean {
  if (member.status !== 'retired') return false;
  return member.retiredOn === null || member.retiredOn <= date;
}
