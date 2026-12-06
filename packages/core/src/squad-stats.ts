// 強練のまとめ（分析）。強練の記録だけを使い、選考の集計には入れない。DB や画面には触れない
import type { PracticeDate } from './date.ts';
import { SHOTS_PER_ROW, type Shot } from './hit.ts';
import type { ClubArcher, ClubRound } from './selection.ts';

/** この射数に届かない所は、気づきに使わず、薄く出す */
export const MIN_SHOTS_FOR_INSIGHT = 8;
/** 「当たった並び」に出す、同じ並びで引いた回数の下限 */
export const MIN_PATTERN_ROUNDS = 2;
/** 「隣どうし」に出す、並んで引いた回数の下限 */
export const MIN_PAIR_ROUNDS = 3;
/** 「隣どうし」の、高い組・低い組それぞれに出す数 */
const PAIRS_SHOWN = 3;

export type Tally = { hits: number; shots: number };
export const emptyTally = (): Tally => ({ hits: 0, shots: 0 });
export const rateOf = (tally: Tally): number | null =>
  tally.shots === 0 ? null : tally.hits / tally.shots;

const add = (tally: Tally, shot: Shot): void => {
  if (shot === null) return;
  tally.shots += 1;
  if (shot === 1) tally.hits += 1;
};

/** 団体の射の順の1射。1本目の大前→落、2本目の大前→落…の順 */
export type TeamShot = { archer: number; shotIndex: number; shot: Shot };

/** 団体の射の順（落の次は、次の本目の大前につなぐ） */
export function teamShotOrder(archers: readonly ClubArcher[]): TeamShot[] {
  const order: TeamShot[] = [];
  for (let shotIndex = 0; shotIndex < SHOTS_PER_ROW; shotIndex += 1) {
    archers.forEach((archer, index) => {
      order.push({ archer: index, shotIndex, shot: archer.shots[shotIndex] ?? null });
    });
  }
  return order;
}

/** 団体の射の順で、2本続けて外した（×が続いた）所のキー（`人の番号:何本目`） */
export function consecutiveMissCells(archers: readonly ClubArcher[]): Set<string> {
  const cells = new Set<string>();
  const order = teamShotOrder(archers);
  for (let index = 1; index < order.length; index += 1) {
    const before = order[index - 1]!;
    const current = order[index]!;
    if (before.shot === 0 && current.shot === 0) {
      cells.add(`${before.archer}:${before.shotIndex}`);
      cells.add(`${current.archer}:${current.shotIndex}`);
    }
  }
  return cells;
}

export const cellKey = (archer: number, shotIndex: number) => `${archer}:${shotIndex}`;

export type PositionPerson = { memberId: string; name: string; position: string };

export type PersonStats = {
  memberId: string;
  name: string;
  tally: Tally;
  /** 日ごとの的中（日付の順） */
  byDate: { date: PracticeDate; tally: Tally }[];
  /** 位置ごとの的中 */
  byPosition: Map<string, Tally>;
  /** 8射以上引いた位置のうち、いちばん高い位置 */
  bestPosition: { position: string; rate: number } | null;
};

export type PatternStats = {
  /** 大前→落の順の人 */
  people: PositionPerson[];
  rounds: number;
  tally: Tally;
};

export type PairStats = {
  /** 隣どうし（前の人・後ろの人） */
  first: PositionPerson;
  second: PositionPerson;
  rounds: number;
  tally: Tally;
};

export type Insight =
  | { kind: 'position-gap'; name: string; bestPosition: string; worstPosition: string; gap: number }
  | { kind: 'best-pattern'; names: string[]; rate: number; rounds: number }
  | { kind: 'weak-shot'; shotIndex: number; rate: number };

export type SquadSummary = {
  rounds: number;
  team: Tally;
  /** 1回（1立ち）あたりの的中数 */
  hitsPerRound: number | null;
  bestPosition: { position: string; rate: number } | null;
  topPerson: { name: string; rate: number } | null;
  /** 何本目（1〜4本目）の的中 */
  byShotIndex: Tally[];
  /** 位置ごとの的中。位置は、記録に出てくる順 */
  byPosition: { position: string; tally: Tally }[];
  people: PersonStats[];
  /** 人×位置の的中 */
  matrix: { memberId: string; name: string; cells: { position: string; tally: Tally }[] }[];
  patterns: PatternStats[];
  pairs: { high: PairStats[]; low: PairStats[] };
  insights: Insight[];
};

const tallyOf = (shots: readonly Shot[]): Tally => {
  const tally = emptyTally();
  for (const shot of shots) add(tally, shot);
  return tally;
};

const merge = (into: Tally, from: Tally): void => {
  into.hits += from.hits;
  into.shots += from.shots;
};

const getTally = <K>(map: Map<K, Tally>, key: K): Tally => {
  let tally = map.get(key);
  if (!tally) {
    tally = emptyTally();
    map.set(key, tally);
  }
  return tally;
};

const roundPeople = (round: ClubRound): PositionPerson[] =>
  round.archers.flatMap((archer) =>
    archer.memberId
      ? [{ memberId: archer.memberId, name: archer.name, position: archer.position }]
      : [],
  );

/** 強練の記録からまとめを作る。削除した部員の欄（memberId なし）は数えない */
export function summarizeSquad(rounds: readonly ClubRound[]): SquadSummary {
  const team = emptyTally();
  const byShotIndex = Array.from({ length: SHOTS_PER_ROW }, emptyTally);
  const positionTallies = new Map<string, Tally>();
  const positionOrder: string[] = [];
  const persons = new Map<string, PersonStats>();
  const patterns = new Map<string, PatternStats>();
  const pairs = new Map<string, PairStats>();
  let counted = 0;

  for (const round of [...rounds].sort((a, b) => a.date.localeCompare(b.date))) {
    const shots = round.archers.flatMap((archer) => archer.shots);
    if (shots.every((shot) => shot === null)) continue;
    counted += 1;
    const roundTally = tallyOf(shots);
    merge(team, roundTally);

    round.archers.forEach((archer) => {
      archer.shots.forEach((shot, index) => add(byShotIndex[index]!, shot));
      if (!positionOrder.includes(archer.position)) positionOrder.push(archer.position);
      for (const shot of archer.shots) add(getTally(positionTallies, archer.position), shot);
      if (!archer.memberId) return;
      let person = persons.get(archer.memberId);
      if (!person) {
        person = {
          memberId: archer.memberId,
          name: archer.name,
          tally: emptyTally(),
          byDate: [],
          byPosition: new Map(),
          bestPosition: null,
        };
        persons.set(archer.memberId, person);
      }
      const mine = tallyOf(archer.shots);
      merge(person.tally, mine);
      merge(getTally(person.byPosition, archer.position), mine);
      const day = person.byDate.find((entry) => entry.date === round.date);
      if (day) merge(day.tally, mine);
      else person.byDate.push({ date: round.date, tally: { ...mine } });
    });

    const people = roundPeople(round);
    if (people.length >= 2 && people.length === round.archers.length) {
      const key = people.map((person) => person.memberId).join('>');
      const pattern = patterns.get(key) ?? { people, rounds: 0, tally: emptyTally() };
      pattern.rounds += 1;
      merge(pattern.tally, roundTally);
      patterns.set(key, pattern);
    }
    for (let index = 0; index + 1 < round.archers.length; index += 1) {
      const first = round.archers[index]!;
      const second = round.archers[index + 1]!;
      if (!first.memberId || !second.memberId) continue;
      const key = `${first.memberId}>${second.memberId}`;
      const pair = pairs.get(key) ?? {
        first: { memberId: first.memberId, name: first.name, position: first.position },
        second: { memberId: second.memberId, name: second.name, position: second.position },
        rounds: 0,
        tally: emptyTally(),
      };
      pair.rounds += 1;
      merge(pair.tally, tallyOf([...first.shots, ...second.shots]));
      pairs.set(key, pair);
    }
  }

  const byPosition = positionOrder.map((position) => ({
    position,
    tally: positionTallies.get(position)!,
  }));
  const bestOf = (map: Map<string, Tally>) => {
    let best: { position: string; rate: number } | null = null;
    for (const [position, tally] of map) {
      const rate = rateOf(tally);
      if (rate !== null && tally.shots >= MIN_SHOTS_FOR_INSIGHT && (!best || rate > best.rate)) {
        best = { position, rate };
      }
    }
    return best;
  };
  const personList = [...persons.values()].map((person) => ({
    ...person,
    bestPosition: bestOf(person.byPosition),
  }));
  personList.sort((a, b) => (rateOf(b.tally) ?? -1) - (rateOf(a.tally) ?? -1));

  const patternList = [...patterns.values()]
    .filter((pattern) => pattern.rounds >= MIN_PATTERN_ROUNDS)
    .sort((a, b) => (rateOf(b.tally) ?? 0) - (rateOf(a.tally) ?? 0) || b.rounds - a.rounds);

  const pairRows = [...pairs.values()].filter((pair) => pair.rounds >= MIN_PAIR_ROUNDS);
  pairRows.sort((a, b) => (rateOf(b.tally) ?? 0) - (rateOf(a.tally) ?? 0));
  const pairsHigh = pairRows.slice(0, PAIRS_SHOWN);
  const pairsLow = pairRows.slice(PAIRS_SHOWN).slice(-PAIRS_SHOWN).reverse();

  const topPerson = personList.find((person) => person.tally.shots >= MIN_SHOTS_FOR_INSIGHT);
  const insights: Insight[] = [];
  for (const person of personList) {
    const rated = [...person.byPosition]
      .filter(([, tally]) => tally.shots >= MIN_SHOTS_FOR_INSIGHT)
      .map(([position, tally]) => ({ position, rate: rateOf(tally)! }))
      .sort((a, b) => b.rate - a.rate);
    if (rated.length >= 2) {
      const gap = rated[0]!.rate - rated.at(-1)!.rate;
      insights.push({
        kind: 'position-gap',
        name: person.name,
        bestPosition: rated[0]!.position,
        worstPosition: rated.at(-1)!.position,
        gap,
      });
    }
  }
  insights.sort((a, b) =>
    a.kind === 'position-gap' && b.kind === 'position-gap' ? b.gap - a.gap : 0,
  );
  const bigGaps = insights.filter((entry) => entry.kind === 'position-gap').slice(0, 1);
  const result: Insight[] = [...bigGaps];
  const bestPattern = patternList.find((pattern) => pattern.tally.shots >= MIN_SHOTS_FOR_INSIGHT);
  if (bestPattern) {
    result.push({
      kind: 'best-pattern',
      names: bestPattern.people.map((person) => person.name),
      rate: rateOf(bestPattern.tally)!,
      rounds: bestPattern.rounds,
    });
  }
  const weak = byShotIndex
    .map((tally, shotIndex) => ({ shotIndex, tally, rate: rateOf(tally) }))
    .filter((entry) => entry.rate !== null && entry.tally.shots >= MIN_SHOTS_FOR_INSIGHT)
    .sort((a, b) => a.rate! - b.rate!)[0];
  if (weak) result.push({ kind: 'weak-shot', shotIndex: weak.shotIndex, rate: weak.rate! });

  return {
    rounds: counted,
    team,
    hitsPerRound: counted === 0 ? null : team.hits / counted,
    bestPosition: bestOf(positionTallies),
    topPerson: topPerson ? { name: topPerson.name, rate: rateOf(topPerson.tally)! } : null,
    byShotIndex,
    byPosition,
    people: personList,
    matrix: personList.map((person) => ({
      memberId: person.memberId,
      name: person.name,
      cells: positionOrder.map((position) => ({
        position,
        tally: person.byPosition.get(position) ?? emptyTally(),
      })),
    })),
    patterns: patternList,
    pairs: { high: pairsHigh, low: pairsLow },
    insights: result,
  };
}
