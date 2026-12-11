// 大会の日の出欠。大会に出る人は「対象外」（公欠と同じ）、出ない人は大会ごとに、部活あり・なしを決める。
// DB や画面に触れない。サーバーが入れる自動の変更のもと（`syncTournamentDays`）と、画面の言葉の判定
import { addDays, type PracticeDate } from './date.ts';
import type { Selection, Tournament } from './selection.ts';

/** 大会の日の出欠を決めるための、1つの大会 */
export type TournamentDaySource = {
  name: string;
  from: PracticeDate;
  to: PracticeDate;
  /** 大会に出ない人の部活。決めていなければ null（今までどおり、部活あり扱い） */
  clubPractice: boolean | null;
  /** 手で足した人（付き添い・応援） */
  extraMemberIds: readonly string[];
  /** メンバーを発表した日になったか。発表前は、登録メンバーを大会に出る人に入れない */
  announced: boolean;
  /** 登録メンバー（男子だけの大会なら男子だけ）。現役・承認済みの人だけを渡す */
  registeredIds: readonly string[];
};

/** 大会に出る人の、大会の1日 */
export type AttendingDay = {
  memberId: string;
  date: PracticeDate;
  name: string;
  /** 部員の画面に「大会に出る」と書いてよいか。発表前に手で足した人は false（「公欠」とだけ出す） */
  disclosed: boolean;
};

/** 部活なしの大会の日（出ない人も練習はない） */
export type ClubOffDay = { date: PracticeDate; name: string };

/**
 * 大会の日ごとに、出る人（対象外）と、部活なしの日を数える。今日より前の日は入れない。
 * 出る人＝発表後は登録メンバーと手で足した人、発表前は手で足した人だけ。同じ人・同じ日は1件
 */
export function tournamentDays(
  sources: readonly TournamentDaySource[],
  today: PracticeDate,
): { attending: AttendingDay[]; clubOff: ClubOffDay[] } {
  const attending = new Map<string, AttendingDay>();
  const clubOff = new Map<string, ClubOffDay>();
  for (const source of sources) {
    for (
      let date = source.from < today ? today : source.from;
      date <= source.to;
      date = addDays(date, 1)
    ) {
      if (source.clubPractice === false) clubOff.set(date, { date, name: source.name });
      const registered = source.announced ? source.registeredIds : [];
      for (const memberId of registered) {
        attending.set(`${date}:${memberId}`, {
          memberId,
          date,
          name: source.name,
          disclosed: true,
        });
      }
      for (const memberId of source.extraMemberIds) {
        const key = `${date}:${memberId}`;
        // 登録メンバーでもある人は、登録メンバーとして（書いてよい）
        if (!attending.has(key)) {
          attending.set(key, { memberId, date, name: source.name, disclosed: source.announced });
        }
      }
    }
  }
  return { attending: [...attending.values()], clubOff: [...clubOff.values()] };
}

/** その日に開かれている大会。同じ大会（男子・女子の選考）は1つにまとめる */
export function tournamentsOn(
  selections: readonly Pick<Selection, 'groupId' | 'tournaments'>[],
  date: PracticeDate,
): { groupId: string; tournament: Tournament }[] {
  const found = new Map<string, { groupId: string; tournament: Tournament }>();
  for (const selection of selections) {
    for (const tournament of selection.tournaments) {
      if (tournament.from <= date && date <= tournament.to) {
        const key = `${selection.groupId}|${tournament.from}`;
        if (!found.has(key)) found.set(key, { groupId: selection.groupId, tournament });
      }
    }
  }
  return [...found.values()];
}

/**
 * 選考を保存するとき、大会に出ない人の部活・手で足した人を引き継ぐ。
 * 選考の画面はこの2つを送らないので、保存済みの大会（初日が同じもの）の値を、送られてこなかった大会に写す。
 * 送られてきた大会は、そのまま
 */
export function carryTournamentFields(
  input: readonly Tournament[],
  stored: readonly Tournament[],
): Tournament[] {
  return input.map((tournament) => {
    if ('clubPractice' in tournament || 'extraMemberIds' in tournament) return tournament;
    const before = stored.find((entry) => entry.from === tournament.from);
    if (!before) return tournament;
    return {
      ...tournament,
      ...(before.clubPractice === undefined ? {} : { clubPractice: before.clubPractice }),
      ...(before.extraMemberIds === undefined ? {} : { extraMemberIds: before.extraMemberIds }),
    };
  });
}

/** 大会の日の自動の変更に付ける、画面の「理由」（`exceptions.memo`） */
export const TOURNAMENT_MEMO_PREFIX = '大会：';
/** 発表前に手で足した人の理由。「大会に出る」とは書かない */
export const TOURNAMENT_UNDISCLOSED_MEMO = '公欠';

export const tournamentMemo = (day: AttendingDay): string =>
  day.disclosed ? `${TOURNAMENT_MEMO_PREFIX}${day.name}` : TOURNAMENT_UNDISCLOSED_MEMO;

export const tournamentClubOffMemo = (day: ClubOffDay): string =>
  `${TOURNAMENT_MEMO_PREFIX}${day.name}（部活なし）`;

/** 大会の日の、自分の扱い。部員の「押した日の欄」に出す一言のもと */
export type TournamentStanding =
  /** 大会に出る（対象外）。連絡はいらない */
  | { kind: 'attending'; name: string }
  /** 公欠（発表前に手で足された。大会とは書かない） */
  | { kind: 'leave' }
  /** 大会に出ない。部活あり（いつもの練習で判定） */
  | { kind: 'practice' }
  /** 大会に出ない。部活なし */
  | { kind: 'no_practice'; name: string };

/**
 * その日のその人の、大会の日の扱い。大会の日でなければ null。
 * `own` は、その人の `source = 'tournament'` の自動の変更（理由）、`clubOffName` は、その日が部活なしの大会の名前
 */
export function tournamentStanding(input: {
  tournamentName: string | null;
  clubPractice: boolean | null;
  ownMemo: string | null;
}): TournamentStanding | null {
  const { tournamentName, clubPractice, ownMemo } = input;
  if (ownMemo !== null) {
    return ownMemo.startsWith(TOURNAMENT_MEMO_PREFIX)
      ? { kind: 'attending', name: ownMemo.slice(TOURNAMENT_MEMO_PREFIX.length) }
      : { kind: 'leave' };
  }
  if (tournamentName === null) return null;
  return clubPractice === false
    ? { kind: 'no_practice', name: tournamentName }
    : { kind: 'practice' };
}
