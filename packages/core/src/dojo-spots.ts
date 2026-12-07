import { toInstant, weekdayOf, type ClockTime, type PracticeDate } from './date.ts';

/** 的の数。番号は、射場から見て右端が1番、左端が9番 */
export const DOJO_SPOT_COUNT = 9;
/** 1つの的に置ける人数（合的）。DB の置き場所の上限（Edge Function）と画面で使う */
export const DOJO_SPOT_CAPACITY = 4;
/** 的の番号を、画面の左から並べる順（9 8 7 … 1） */
export const DOJO_SPOT_ORDER: readonly number[] = Array.from(
  { length: DOJO_SPOT_COUNT },
  (_, index) => DOJO_SPOT_COUNT - index,
);

/**
 * 今日の団練の開始時刻のうち、いま以前でいちばん遅いもの。なければ null。
 * `rules` は練習ルール。曜日が今日のものだけを見る。DB の `private.dojo_spot_boundary()` と同じ判定
 */
export function latestStartBefore(
  date: PracticeDate,
  rules: readonly { weekday: number; startTime: ClockTime }[],
  now: Date,
): Date | null {
  const weekday = weekdayOf(date);
  const starts = rules
    .filter((rule) => rule.weekday === weekday)
    .map((rule) => toInstant(date, rule.startTime))
    .filter((start) => start.getTime() <= now.getTime());
  return starts.length === 0 ? null : new Date(Math.max(...starts.map((start) => start.getTime())));
}

/** 札が、団練の開始で外れているか。置いた時刻が、開始時刻より前なら外れている */
export const isSpotCleared = (placedAt: Date, boundary: Date | null): boolean =>
  boundary !== null && placedAt.getTime() < boundary.getTime();

export type DojoPerson = {
  memberId: string;
  name: string;
  since: string;
  gender: 'male' | 'female';
  spot: number | null;
  spotPlacedAt: string | null;
};

/** 画面に出す、的ごとの人と部室の人 */
export type DojoLayout = {
  /** 的の番号 → その的にいる人（置いた順。先に置いた人が1人目） */
  spots: ReadonlyMap<number, DojoPerson[]>;
  femaleRoom: DojoPerson[];
  maleRoom: DojoPerson[];
  /** だれも置かれていない的の番号（小さい順） */
  freeSpots: number[];
};

/**
 * 在室の人を、的と部室に分ける。団練の開始で外れた札は、部室に戻す。
 * 的の番号が正しくない札も、部室に戻す
 */
export function arrangeDojo(people: readonly DojoPerson[], boundary: Date | null): DojoLayout {
  const spots = new Map<number, DojoPerson[]>(
    DOJO_SPOT_ORDER.map((spot) => [spot, [] as DojoPerson[]]),
  );
  const femaleRoom: DojoPerson[] = [];
  const maleRoom: DojoPerson[] = [];
  const placed = (person: DojoPerson) =>
    person.spot !== null &&
    spots.has(person.spot) &&
    person.spotPlacedAt !== null &&
    !isSpotCleared(new Date(person.spotPlacedAt), boundary);
  for (const person of people) {
    if (placed(person)) spots.get(person.spot!)!.push(person);
    else (person.gender === 'female' ? femaleRoom : maleRoom).push(person);
  }
  for (const list of spots.values()) {
    list.sort((a, b) => a.spotPlacedAt!.localeCompare(b.spotPlacedAt!));
  }
  return {
    spots,
    femaleRoom,
    maleRoom,
    freeSpots: [...spots.entries()]
      .filter(([, list]) => list.length === 0)
      .map(([spot]) => spot)
      .sort((a, b) => a - b),
  };
}
