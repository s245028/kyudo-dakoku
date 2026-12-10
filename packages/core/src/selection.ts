// 部の立ちと選考の計算。DB や画面には触れない
import { addDays, isPracticeDate, type PracticeDate } from './date.ts';
import {
  GROUP_SIZE,
  isSquadPart,
  LINEUP_PARTS,
  MAX_GROUP_SIZE,
  groupPositionName,
  type LineupPart,
} from './lineup.ts';
import type { Gender } from './member.ts';
import { SHOTS_PER_ROW, type Shot, type HitTally } from './hit.ts';
import { invalid, type Validated } from './validation.ts';

export const SELECTION_GENDERS = ['male', 'female', 'both'] as const;
/** 新しい選考フォームの初期値。保存前に変更できる。 */
export const DEFAULT_SELECTION_SHOTS = 140;
export const DEFAULT_SELECTION_PLACES = 5;
export type SelectionGender = (typeof SELECTION_GENDERS)[number];

/** 削除した部員の欄に出す名前。射と位置は残し、ほかの人の欄は変えない */
export const ANONYMOUS_ARCHER_NAME = '削除した部員';

export type ClubArcher = {
  /** 部員を削除したあとの欄は null（匿名）。集計には入れない */
  memberId: string | null;
  name: string;
  position: string;
  shots: [Shot, Shot, Shot, Shot];
};

export type ClubRound = {
  date: PracticeDate;
  /** 区分（前半・後半・全体）。立ちの番号は区分ごとに1から数える */
  /** 区分（前半・後半・全体と、強練＝団体メンバーだけの練習） */
  part: LineupPart;
  tachi: number;
  round: number;
  supplemental: boolean;
  archers: ClubArcher[];
};

export type SelectionMember = {
  memberId: string;
  name: string;
  gender: Gender;
  /** 理由の本文。読めるのは選考を扱う人と本人だけで、ほかの人には null */
  reason: string | null;
  /** 理由がある。本文を読めない人にも渡す（補充中などの状態は、これで決まる） */
  hasReason: boolean;
  /** メンバーの印。読めるのは選考を扱う人だけで、ほかの人には false */
  selected: boolean;
};

/** 大会。名前と、開催の期間（1日だけの大会は from と to が同じ） */
export type Tournament = {
  name: string;
  from: PracticeDate;
  to: PracticeDate;
  /**
   * 大会に出ない人の、大会の日の部活。あり（true）はいつもの曜日の時間で判定、なし（false）は判定しない。
   * 決めていなければ（null・省略）、今までどおり、部活あり扱い。同じ大会の男子・女子の選考で共通
   */
  clubPractice?: boolean | null;
  /** 大会に出る人に、手で足した人（付き添い・応援）。登録メンバーのほかに、大会の日の出欠が「対象外」になる */
  extraMemberIds?: string[];
};

/** 手で足せる付き添い・応援の人数の上限 */
export const MAX_EXTRA_MEMBERS = 50;

/** スタメン（何人立ち）の範囲 */
export const STARTERS_RANGE = { min: 3, max: 9 } as const;
/** 登録するメンバーの人数の範囲 */
export const PLACES_RANGE = { min: 3, max: 12 } as const;
/** 1つの選考に書ける大会の数 */
export const MAX_TOURNAMENTS = 6;

export type Selection = {
  id: string;
  /** 大会（男子の選考と女子の選考の組）の id。同じ大会の選考は同じ id */
  groupId: string;
  /** 大会の名前。大会の中の選考で共通 */
  groupName: string;
  name: string;
  gender: SelectionGender;
  from: PracticeDate;
  to: PracticeDate;
  countShots: number;
  requiredShots: number;
  places: number;
  includeCompleted: boolean;
  supplementUntil: PracticeDate;
  memo: string;
  /** 目指す大会。強練は、強練の開始日から最後の大会の最終日まで */
  tournaments: Tournament[];
  /** 強練の開始日。大会がなければ null */
  trainingFrom: PracticeDate | null;
  /** スタメン（何人立ち）。決めていなければ null。登録メンバー（places）のうち上位がスタメン */
  starters: number | null;
  /**
   * メンバー発表の日。この日になるまで、登録メンバーを部員に見せない（強練の参加・期間中の後半への変更・強練の立ち順）。
   * 決めていなければ null（ずっと発表前）
   */
  announceOn: PracticeDate | null;
  members: SelectionMember[];
};

export const SELECTION_STATUS = {
  finished: '終了',
  qualified: '下限OK',
  remaining: 'あと',
  insufficient: '不足',
  supplementing: '補充中',
} as const;
export type SelectionStatus = keyof typeof SELECTION_STATUS;

/**
 * 補充の立ちを保存するときの立ちの番号の始まり。普段の立ち（1立ち目から）と番号が重ならないようにする。
 * 補充の1つめが100、2つめが101になる
 */
export const SUPPLEMENT_TACHI_BASE = 100;

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

const isShot = (value: unknown): value is Shot => value === null || value === 0 || value === 1;

export function validateClubRound(input: unknown): Validated<ClubRound> {
  if (typeof input !== 'object' || input === null) return invalid('立ちの記録が正しくありません。');
  const raw = input as Record<string, unknown>;
  if (
    typeof raw['date'] !== 'string' ||
    !isPracticeDate(raw['date']) ||
    !LINEUP_PARTS.some((part) => part === raw['part']) ||
    !positiveInteger(raw['tachi']) ||
    !positiveInteger(raw['round']) ||
    typeof raw['supplemental'] !== 'boolean' ||
    !Array.isArray(raw['archers']) ||
    raw['archers'].length > MAX_GROUP_SIZE
  )
    return invalid('立ちの記録が正しくありません。');
  const archers: ClubArcher[] = [];
  for (const candidate of raw['archers']) {
    if (typeof candidate !== 'object' || candidate === null)
      return invalid('部員の記録が正しくありません。');
    const archer = candidate as Record<string, unknown>;
    if (
      (typeof archer['memberId'] !== 'string' && archer['memberId'] !== null) ||
      typeof archer['name'] !== 'string' ||
      typeof archer['position'] !== 'string' ||
      !Array.isArray(archer['shots']) ||
      archer['shots'].length !== SHOTS_PER_ROW ||
      !archer['shots'].every(isShot)
    )
      return invalid('部員の記録が正しくありません。');
    archers.push(archer as ClubArcher);
  }
  // 匿名の欄（null）は何人いてもよい
  const named = archers.flatMap((archer) => (archer.memberId === null ? [] : [archer.memberId]));
  if (new Set(named).size !== named.length) {
    return invalid('同じ部員が一つの回に二度入っています。');
  }
  return { ok: true, value: raw as ClubRound };
}

/** 公開した立ち順の1列を写す。groups は右端が大前になるよう右から並んでいる。 */
export function archersFromLineup(
  memberIds: readonly string[],
  names: ReadonlyMap<string, string>,
): ClubArcher[] {
  return memberIds.map((memberId, index) => ({
    memberId,
    name: names.get(memberId) ?? '不明',
    position: groupPositionName(index, memberIds.length),
    shots: [null, null, null, null],
  }));
}

export function roundTally(round: ClubRound): HitTally {
  const values = round.archers.flatMap((archer) => archer.shots).filter((shot) => shot !== null);
  return { shots: values.length, hits: values.filter((shot) => shot === 1).length };
}

export function memberClubRows(rounds: readonly ClubRound[], memberId: string): Shot[][] {
  return [...rounds]
    .sort(compareClubRounds)
    .flatMap((round) =>
      round.archers.filter((archer) => archer.memberId === memberId).map((archer) => archer.shots),
    );
}

/** 数える順番の区分。前半 → 後半 → 全体 */
const PART_ORDER: readonly LineupPart[] = LINEUP_PARTS;

/** 日付 → 区分（前半・後半・全体）→ 立ち → 回 の順 */
export function compareClubRounds(a: ClubRound, b: ClubRound): number {
  return (
    a.date.localeCompare(b.date) ||
    PART_ORDER.indexOf(a.part) - PART_ORDER.indexOf(b.part) ||
    a.tachi - b.tachi ||
    a.round - b.round
  );
}

/** 同じ回の中で2人の場所を入れ替える。射も、その人について動く */
export function swapArchers(archers: readonly ClubArcher[], a: number, b: number): ClubArcher[] {
  const next = [...archers];
  const first = next[a];
  const second = next[b];
  if (!first || !second) return next;
  next[a] = second;
  next[b] = first;
  return withPositions(next);
}

/**
 * ほかの人に差し替える。`keepShots` が true なら名前だけ直し（書き間違いの訂正）、射はそのまま。
 * false なら、前の人の射を消して差し替える
 */
export function replaceArcher(
  archers: readonly ClubArcher[],
  index: number,
  person: { memberId: string; name: string },
  keepShots: boolean,
): ClubArcher[] {
  const current = archers[index];
  if (!current) return [...archers];
  const shots: ClubArcher['shots'] = keepShots ? current.shots : [null, null, null, null];
  return archers.map((archer, at) => (at === index ? { ...archer, ...person, shots } : archer));
}

/** 前の人に射が入っているか。差し替えの確認を出すかどうかに使う */
export const hasShots = (archer: Pick<ClubArcher, 'shots'>): boolean =>
  archer.shots.some((shot) => shot !== null);

/** 並びの順に、立ち順の位置（大前〜落）を付け直す */
export function withPositions(archers: readonly ClubArcher[]): ClubArcher[] {
  return archers.map((archer, index) => ({
    ...archer,
    position: groupPositionName(index, archers.length),
  }));
}

/** 大会・強練の開始日・スタメンの設定を確かめる。問題があれば、その文 */
function validateTraining(input: Selection): string | null {
  if (!Array.isArray(input.tournaments) || input.tournaments.length > MAX_TOURNAMENTS) {
    return `大会は${MAX_TOURNAMENTS}つまでです。`;
  }
  for (const tournament of input.tournaments) {
    if (
      typeof tournament?.name !== 'string' ||
      !tournament.name.trim() ||
      !isPracticeDate(tournament.from) ||
      !isPracticeDate(tournament.to) ||
      tournament.from > tournament.to
    ) {
      return '大会の名前と日付を確認してください。';
    }
    const { clubPractice, extraMemberIds } = tournament;
    if (clubPractice !== undefined && clubPractice !== null && typeof clubPractice !== 'boolean') {
      return '大会の日の部活の指定が正しくありません。';
    }
    if (
      extraMemberIds !== undefined &&
      (!Array.isArray(extraMemberIds) ||
        extraMemberIds.length > MAX_EXTRA_MEMBERS ||
        extraMemberIds.some((id) => typeof id !== 'string'))
    ) {
      return '大会に出る人の指定が正しくありません。';
    }
  }
  if (input.trainingFrom !== null) {
    // 強練の期間は、最後の大会の初日の前日まで（大会の日は強練ではなく大会）
    const lastStart = input.tournaments
      .map((tournament) => tournament.from)
      .sort()
      .at(-1);
    if (
      !isPracticeDate(input.trainingFrom) ||
      !lastStart ||
      input.trainingFrom > addDays(lastStart, -1)
    ) {
      return '強練の開始日は、大会の初日の前日までにしてください。';
    }
  }
  if (input.starters !== null) {
    const { min, max } = STARTERS_RANGE;
    if (!Number.isInteger(input.starters) || input.starters < min || input.starters > max) {
      return `スタメンは${min}〜${max}人立ちにしてください。`;
    }
    if (input.starters > input.places)
      return 'スタメンは、登録するメンバーの人数以下にしてください。';
  }
  return null;
}

export function validateSelection(input: Selection): Validated<Selection> {
  if (!input.name.trim()) return invalid('選考の名前を入れてください。');
  if (!input.groupName?.trim() || input.groupName.length > 30) {
    return invalid('大会の名前を30文字までで入れてください。');
  }
  if (typeof input.groupId !== 'string' || !isUuid(input.groupId)) {
    return invalid('大会の指定が正しくありません。');
  }
  if (!SELECTION_GENDERS.includes(input.gender)) return invalid('選考の対象を選んでください。');
  if (!isPracticeDate(input.from) || !isPracticeDate(input.to) || input.from > input.to) {
    return invalid('選考の期間が正しくありません。');
  }
  if (!isPracticeDate(input.supplementUntil) || input.supplementUntil < input.to) {
    return invalid('補充の期限は選考の終了日以降にしてください。');
  }
  if (
    !positiveInteger(input.countShots) ||
    !positiveInteger(input.requiredShots) ||
    input.requiredShots > input.countShots ||
    !positiveInteger(input.places)
  ) {
    return invalid('規定本数・下限本数・人数を確認してください。');
  }
  if (input.announceOn !== null && !isPracticeDate(input.announceOn)) {
    return invalid('メンバー発表の日が正しくありません。');
  }
  const training = validateTraining(input);
  if (training) return invalid(training);
  if (new Set(input.members.map((member) => member.memberId)).size !== input.members.length) {
    return invalid('同じ部員が対象に二度入っています。');
  }
  return { ok: true, value: input };
}

/** 性別の対象と期間が両方重なる選考は同時に作れない。 */
export function selectionsOverlap(
  a: Pick<Selection, 'gender' | 'from' | 'to'>,
  b: Pick<Selection, 'gender' | 'from' | 'to'>,
): boolean {
  return (
    a.from <= b.to &&
    b.from <= a.to &&
    (a.gender === 'both' || b.gender === 'both' || a.gender === b.gender)
  );
}

export type SelectionResult = HitTally & {
  member: SelectionMember;
  status: SelectionStatus;
  remainingShots: number;
  completeRounds: number;
  breakdown: [number, number, number, number, number];
  highRounds: number;
  rank: number | null;
  cutoffTie: boolean;
};

/** 比率を丸めず比較する。どちらも分母0なら同じと扱う。 */
function compareRates(aHits: number, aShots: number, bHits: number, bShots: number): number {
  if (aShots === 0 && bShots === 0) return 0;
  if (aShots === 0) return -1;
  if (bShots === 0) return 1;
  return aHits * bShots - bHits * aShots;
}

function compareResults(a: SelectionResult, b: SelectionResult): number {
  return (
    compareRates(b.hits, b.shots, a.hits, a.shots) ||
    compareRates(b.highRounds, b.completeRounds, a.highRounds, a.completeRounds)
  );
}

function sameStanding(a: SelectionResult, b: SelectionResult): boolean {
  return compareResults(a, b) === 0;
}

/**
 * 最初の N 射を数え、4射そろった回だけを 0〜4中の内訳に入れる。
 * 補充は理由のある人だけ、終了日の翌日から期限まで数える。
 */
export function selectionResults(
  selection: Selection,
  rounds: readonly ClubRound[],
  today: PracticeDate,
): SelectionResult[] {
  // 強練（団体メンバーだけの練習）の記録は、選考の集計に入れない
  const ordered = rounds.filter((round) => !isSquadPart(round.part)).sort(compareClubRounds);
  const results = selection.members.map((member): SelectionResult => {
    const eligible = ordered.filter(
      (round) =>
        (round.date >= selection.from && round.date <= selection.to) ||
        (member.hasReason && round.date > selection.to && round.date <= selection.supplementUntil),
    );
    let shots = 0;
    let hits = 0;
    const breakdown: SelectionResult['breakdown'] = [0, 0, 0, 0, 0];
    for (const round of eligible) {
      const archer = round.archers.find((person) => person.memberId === member.memberId);
      if (!archer) continue;
      const drawn = archer.shots.filter((shot) => shot !== null);
      const take = drawn.slice(0, Math.max(0, selection.countShots - shots));
      shots += take.length;
      hits += take.filter((shot) => shot === 1).length;
      if (take.length === SHOTS_PER_ROW) breakdown[take.filter((shot) => shot === 1).length]! += 1;
      if (shots >= selection.countShots) break;
    }
    const completeRounds = breakdown.reduce((sum, count) => sum + count, 0);
    const status: SelectionStatus =
      shots >= selection.countShots
        ? 'finished'
        : today <= selection.to
          ? 'remaining'
          : shots >= selection.requiredShots
            ? 'qualified'
            : member.hasReason && today <= selection.supplementUntil
              ? 'supplementing'
              : 'insufficient';
    return {
      member,
      shots,
      hits,
      status,
      remainingShots: Math.max(0, selection.countShots - shots),
      completeRounds,
      breakdown,
      highRounds: breakdown[3] + breakdown[4],
      rank: null,
      cutoffTie: false,
    };
  });
  // 順位が付くのは、下限本数以上を数えた人だけ。届かない人は、期間中も期間後も順位なしで、射数の多い順に下へ並べる
  const ranked = results
    .filter((result) => result.shots >= selection.requiredShots)
    .sort(compareResults);
  ranked.forEach((result, index) => {
    result.rank =
      index > 0 && sameStanding(result, ranked[index - 1]!) ? ranked[index - 1]!.rank : index + 1;
  });
  const before = ranked[selection.places - 1];
  const after = ranked[selection.places];
  if (before && after && sameStanding(before, after)) {
    for (const result of ranked) {
      if (sameStanding(result, before)) result.cutoffTie = true;
    }
  }
  const unranked = results
    .filter((result) => result.rank === null)
    .sort((a, b) => b.shots - a.shots);
  return [...ranked, ...unranked];
}

export const selectionRate = (result: Pick<SelectionResult, 'shots' | 'hits'>) =>
  result.shots ? result.hits / result.shots : null;

export const highRoundRate = (result: Pick<SelectionResult, 'completeRounds' | 'highRounds'>) =>
  result.completeRounds ? result.highRounds / result.completeRounds : null;

export const DEFAULT_CLUB_GROUP_SIZE = GROUP_SIZE;

/** 補充の期間か。選考の終了日の翌日から、補充の期限まで */
export function inSupplementPeriod(
  selection: Pick<Selection, 'to' | 'supplementUntil'>,
  date: PracticeDate,
): boolean {
  return date > selection.to && date <= selection.supplementUntil;
}

/** 補充の立ちか（普段の立ちは SUPPLEMENT_TACHI_BASE より小さい番号） */
export const isSupplementRound = (round: Pick<ClubRound, 'tachi'>): boolean =>
  round.tachi >= SUPPLEMENT_TACHI_BASE;

/**
 * 補充できる人。補充の期間中で、理由があり、規定本数をまだ引き終えていない人。
 * 下限本数に届いた人も、規定本数までは入口を残す
 */
export function supplementTargets(
  selection: Selection,
  results: readonly SelectionResult[],
  today: PracticeDate,
): SelectionResult[] {
  if (!inSupplementPeriod(selection, today)) return [];
  return results.filter((result) => result.member.hasReason && result.shots < selection.countShots);
}

export type SupplementPerson = {
  member: SelectionMember;
  /** その日より前までに数えた射 */
  before: number;
  /** その日までに数えた射 */
  after: number;
};

/** ある日に補充できる人。その日の補充を入れる前に、規定本数へ届いていない人 */
export function supplementPeople(
  selection: Selection,
  rounds: readonly ClubRound[],
  date: PracticeDate,
): SupplementPerson[] {
  if (!inSupplementPeriod(selection, date)) return [];
  const before = selectionResults(
    selection,
    rounds.filter((round) => round.date < date),
    date,
  );
  const after = selectionResults(
    selection,
    rounds.filter((round) => round.date <= date),
    date,
  );
  return before
    .filter((result) => result.member.hasReason && result.shots < selection.countShots)
    .map((result) => ({
      member: result.member,
      before: result.shots,
      after: after.find((entry) => entry.member.memberId === result.member.memberId)!.shots,
    }));
}
