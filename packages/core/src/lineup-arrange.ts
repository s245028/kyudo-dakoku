// 立ち順の自動の並べ方（的中率の順・男女で分ける）、シャッフル、立ちの入れ替え
import type { PracticeDate } from './date.ts';
import { countRows, type HitTally } from './hit.ts';
import { tallyOf, type HitDay } from './hit-stats.ts';
import {
  arrangeLineup,
  compareForOrder,
  GROUP_SIZE,
  LINEUP_PARTS,
  lineupColumnCount,
  SEPARATION_RULES,
  type GroupSize,
  type LineupGroups,
  type LineupFormat,
} from './lineup.ts';
import type { Gender, Role } from './member.ts';
import type { Participant } from './participants.ts';
import type { ClubRound } from './selection.ts';

/** 並べる順。`usual` は学年の上から（遅刻は後ろ）、`rate` は的中率の高い人から */
export type LineupOrder =
  | { kind: 'usual' }
  /** 部員の id → 的中率（0〜1）。記録のない人は null か、載せない */
  | { kind: 'rate'; rates: ReadonlyMap<string, number | null> };

export type ArrangeOptions = {
  groupSize?: GroupSize;
  order?: LineupOrder;
  /** 男子だけ・女子だけの立ちに分ける（男子の立ちが先） */
  genderSplit?: boolean;
};

const rateOf = (rates: ReadonlyMap<string, number | null>, id: string) => rates.get(id) ?? null;

/** 的中率の高い順。遅刻者は後ろ、記録のない人はその中で最後 */
function compareByRate(rates: ReadonlyMap<string, number | null>) {
  return (a: Participant, b: Participant): number => {
    const ra = rateOf(rates, a.person.id);
    const rb = rateOf(rates, b.person.id);
    return (
      Number(a.status === 'late') - Number(b.status === 'late') ||
      Number(ra === null) - Number(rb === null) ||
      (rb ?? 0) - (ra ?? 0) ||
      compareForOrder(a, b)
    );
  };
}

/** 同じ役職の組が重なった列から、後ろの列の人と入れ替えて分ける。分けられなければそのまま */
function separateRoles(columns: Participant[][], rank: (a: Participant, b: Participant) => number) {
  for (const rule of [...SEPARATION_RULES].sort(
    (a, b) => Number(b.strength === 'hard') - Number(a.strength === 'hard'),
  )) {
    const inRule = (entry: Participant) => rule.roles.includes(entry.person.role);
    const count = (column: readonly Participant[]) => column.filter(inRule).length;
    for (let at = 0; at < columns.length; at += 1) {
      while (count(columns[at]!) > 1) {
        const extra = [...columns[at]!].sort(rank).reverse().find(inRule)!;
        // 後ろの列を先に、なければ前の列から、その役職がいない列を探す
        const order = [
          ...columns.map((_, index) => index).filter((index) => index > at),
          ...columns.map((_, index) => index).filter((index) => index < at),
        ].filter((index) => count(columns[index]!) === 0);
        let swapped = false;
        for (const index of order) {
          const other = [...columns[index]!].sort(rank).find(
            (entry) =>
              !inRule(entry) &&
              (entry.status === 'late') === (extra.status === 'late') &&
              // 四役を分けるとき、副務が動いてまた重ならないようにする
              (rule.strength === 'hard' || entry.person.role !== 'vice'),
          );
          if (!other) continue;
          columns[at] = columns[at]!.map((member) => (member === extra ? other : member));
          columns[index] = columns[index]!.map((member) => (member === other ? extra : member));
          swapped = true;
          break;
        }
        if (!swapped) break;
      }
    }
  }
}

/**
 * 的中率の順に、1立ち目＝上位の人たち、2立ち目＝次の人たち…と立ちを作る。
 * 立ちの中の大前〜落は学年の順。副務・四役は、ほかの立ちの人と入れ替えて分ける。
 */
function arrangeByRate(
  people: readonly Participant[],
  rates: ReadonlyMap<string, number | null>,
  groupSize: GroupSize,
): LineupGroups {
  const count = lineupColumnCount('groups', people, groupSize);
  const ranked = [...people].sort(compareByRate(rates));
  const columns: Participant[][] = [];
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    const size = Math.floor(ranked.length / count) + (index < ranked.length % count ? 1 : 0);
    columns.push(ranked.slice(at, at + size));
    at += size;
  }
  separateRoles(columns, compareByRate(rates));
  return columns.map((column) => column.sort(compareForOrder).map((entry) => entry.person.id));
}

/** 自動で並べる。的割りは今までどおり。立ちは、並べる順と男女の分け方を選べる */
export function arrangeLineupWith(
  format: LineupFormat,
  participants: readonly Participant[],
  options: ArrangeOptions = {},
): LineupGroups {
  const { groupSize = GROUP_SIZE, order = { kind: 'usual' }, genderSplit = false } = options;
  if (format === 'targets') return arrangeLineup(format, participants, groupSize);
  const people = participants.filter((entry) => entry.status !== 'absent');
  const arrange = (subset: readonly Participant[]): LineupGroups =>
    subset.length === 0
      ? []
      : order.kind === 'rate'
        ? arrangeByRate(subset, order.rates, groupSize)
        : arrangeLineup('groups', subset, groupSize);
  if (!genderSplit) return arrange(people);
  return (['male', 'female'] as const).flatMap((gender) =>
    arrange(people.filter((entry) => entry.person.gender === gender)),
  );
}

/** 立ちごとの的中率の幅（％の整数）。記録のある人がいなければ null */
export function groupRateRange(
  group: readonly string[],
  rates: ReadonlyMap<string, number | null>,
): { low: number; high: number } | null {
  const values = group.flatMap((id) => {
    const rate = rateOf(rates, id);
    return rate === null ? [] : [Math.round(rate * 100)];
  });
  return values.length === 0 ? null : { low: Math.min(...values), high: Math.max(...values) };
}

// ── 的中率 ──────────────────────────────────────────────

const rateFrom = (tally: HitTally) => (tally.shots > 0 ? tally.hits / tally.shots : null);

/** 練習した直近 `count` 日（`today` は含めない）の、部員ごとの的中率 */
export function recentPracticeRates(
  days: readonly HitDay[],
  today: PracticeDate,
  count = 3,
): Map<string, number | null> {
  const practiced = [
    ...new Set(
      days
        .filter((day) => day.date < today && tallyOf(day, 'all').shots > 0)
        .map((day) => day.date),
    ),
  ]
    .sort()
    .slice(-count);
  const totals = new Map<string, HitTally>();
  for (const day of days.filter((candidate) => practiced.includes(candidate.date))) {
    const tally = tallyOf(day, 'all');
    const before = totals.get(day.memberId) ?? { shots: 0, hits: 0 };
    totals.set(day.memberId, {
      shots: before.shots + tally.shots,
      hits: before.hits + tally.hits,
    });
  }
  return new Map([...totals].map(([id, tally]) => [id, rateFrom(tally)]));
}

/** 部の立ちの記録で、その人がいちばん最近引いた1回の的中率（`today` は含めない） */
export function lastRoundRates(
  rounds: readonly ClubRound[],
  today: PracticeDate,
): Map<string, number | null> {
  const before = rounds
    .filter((round) => round.date < today)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        LINEUP_PARTS.indexOf(a.part) - LINEUP_PARTS.indexOf(b.part) ||
        a.tachi - b.tachi ||
        a.round - b.round,
    );
  const rates = new Map<string, number | null>();
  for (const round of before) {
    for (const archer of round.archers) {
      if (!archer.memberId) continue;
      rates.set(archer.memberId, rateFrom(countRows([archer.shots])));
    }
  }
  return rates;
}

// ── シャッフル ───────────────────────────────────────────

/** 0以上1未満の乱数を返す関数。テストでは決まった値を返す */
export type Random = () => number;

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let at = result.length - 1; at > 0; at -= 1) {
    const other = Math.floor(random() * (at + 1));
    [result[at], result[other]] = [result[other]!, result[at]!];
  }
  return result;
}

/** シャッフルに必要な、部員1人の情報 */
export type ShuffleInfo = { role: Role; late: boolean; gender: Gender };

/** 立ちのメンバーは変えず、立ちの中の順だけ混ぜる */
export function shuffleWithinGroups(groups: LineupGroups, random: Random): LineupGroups {
  return groups.map((group) => shuffled(group, random));
}

/** 重なりの点数。副務の重なりは四役より重い */
function conflictScore(groups: LineupGroups, infoOf: (id: string) => ShuffleInfo): number {
  return groups.reduce(
    (total, group) =>
      total +
      SEPARATION_RULES.reduce((sum, rule) => {
        const found = group.filter((id) => rule.roles.includes(infoOf(id).role)).length;
        return sum + (found > 1 ? (found - 1) * (rule.strength === 'hard' ? 100 : 1) : 0);
      }, 0),
    0,
  );
}

/** 重なりがないものが見つかるまで試す回数の上限 */
const SHUFFLE_TRIES = 200;

/**
 * 立ちをまたいで全員を混ぜる。立ちの人数は変えない。
 * 遅刻の人は後ろの立ちに残し、副務・四役はできるだけ別々の立ちにする。
 * 男子だけ・女子だけの立ちがあるときは、同じ性別の立ちの中で混ぜる。
 */
export function shuffleAcrossGroups(
  groups: LineupGroups,
  infoOf: (id: string) => ShuffleInfo,
  random: Random,
): LineupGroups {
  const genderOfGroup = groups.map((group) => {
    const genders = new Set(group.map((id) => infoOf(id).gender));
    return genders.size === 1 ? [...genders][0]! : null;
  });
  const pools = new Map<Gender | null, number[]>();
  genderOfGroup.forEach((gender, index) => {
    // 男女混合の立ちだけがあるときは null の1つの組、分けた立ちは性別ごとの組
    pools.set(gender, [...(pools.get(gender) ?? []), index]);
  });
  const result: LineupGroups = groups.map((group) => [...group]);
  for (const indexes of pools.values()) {
    const pool = indexes.map((index) => groups[index]!);
    const ids = pool.flat();
    const sizes = pool.map((group) => group.length);
    const onTime = ids.filter((id) => !infoOf(id).late);
    const late = ids.filter((id) => infoOf(id).late);
    let best: LineupGroups | null = null;
    let bestScore = Infinity;
    for (let attempt = 0; attempt < SHUFFLE_TRIES && bestScore > 0; attempt += 1) {
      // 遅刻の人は、並びの最後（後ろの立ち）に集める
      const order = [...shuffled(onTime, random), ...shuffled(late, random)];
      let at = 0;
      const candidate = sizes.map((size) => {
        const group = order.slice(at, at + size);
        at += size;
        return group;
      });
      const score = conflictScore(candidate, infoOf);
      if (score < bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    best?.forEach((group, position) => {
      result[indexes[position]!] = group;
    });
  }
  return result;
}

// ── 立ちの入れ替え ──────────────────────────────────────

/**
 * 立ちを動かして、立ちの順番を入れ替える。`gap` は立ちと立ちの間の番号
 * （0 は先頭の前、立ちの数は最後のあと）。番号は上から付け直すので、並びの順がそのまま新しい番号になる。
 */
export function moveGroup(groups: LineupGroups, from: number, gap: number): LineupGroups {
  if (from < 0 || from >= groups.length || gap < 0 || gap > groups.length) return groups;
  if (gap === from || gap === from + 1) return groups;
  const moved = groups[from]!;
  const rest = groups.filter((_, index) => index !== from);
  const at = gap > from ? gap - 1 : gap;
  return rest.toSpliced(at, 0, moved);
}

/** 男子だけ・女子だけの立ちの札に付ける性別。男女どちらの立ちもあるときだけ付ける */
export function groupGenderLabels(
  groups: LineupGroups,
  genderOf: (memberId: string) => Gender | undefined,
): (string | null)[] {
  const kinds = groups.map((group) => {
    const genders = new Set(group.map(genderOf));
    return genders.size === 1 ? ([...genders][0] ?? null) : null;
  });
  if (!kinds.includes('male') || !kinds.includes('female')) return groups.map(() => null);
  return kinds.map((kind) => (kind === 'male' ? '男子' : kind === 'female' ? '女子' : null));
}
