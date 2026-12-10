// 強練（大会に向けて、選考で決まった登録メンバーが練習する期間）の計算。DB や画面には触れない
import { addDays, daysBetween, type PracticeDate } from './date.ts';
import {
  compareForOrder,
  GROUP_SIZE,
  swapInLineup,
  type GroupSize,
  type LineupGroups,
  type TrainingKind,
} from './lineup.ts';
import type { LineupOrder, Random } from './lineup-arrange.ts';
import type { Gender } from './member.ts';
import type { Participant } from './participants.ts';
import type { Selection, SelectionResult } from './selection.ts';

type TrainingSettings = Pick<Selection, 'tournaments' | 'trainingFrom' | 'starters'>;

/**
 * 強練の期間。開始日から、最後の大会の初日の前日まで（大会の日そのものは、強練ではなく大会）。
 * 大会が2つあるときは、間の日も強練のまま。決まっていなければ null
 */
export function trainingPeriod(
  selection: TrainingSettings,
): { from: PracticeDate; to: PracticeDate } | null {
  const lastStart = selection.tournaments
    .map((tournament) => tournament.from)
    .sort()
    .at(-1);
  if (!selection.trainingFrom || !lastStart || selection.starters === null) return null;
  const to = addDays(lastStart, -1);
  return selection.trainingFrom <= to ? { from: selection.trainingFrom, to } : null;
}

/** 強練期間の何日目か（1 から）と、全部で何日か。その日が期間の外なら null */
export function trainingDayOf(
  selection: TrainingSettings,
  date: PracticeDate,
): { day: number; total: number } | null {
  const period = trainingPeriod(selection);
  if (!period || date < period.from || date > period.to) return null;
  return {
    day: daysBetween(period.from, date) + 1,
    total: daysBetween(period.from, period.to) + 1,
  };
}

export function inTrainingPeriod(selection: TrainingSettings, date: PracticeDate): boolean {
  const period = trainingPeriod(selection);
  return period !== null && period.from <= date && date <= period.to;
}

/** 登録メンバーの内訳。ともに選考の順位の順（先頭が大前） */
export type TrainingRoster = { starters: string[]; reserves: string[] };

export type TrainingRosters = Record<Gender, TrainingRoster>;

export const emptyRosters = (): TrainingRosters => ({
  male: { starters: [], reserves: [] },
  female: { starters: [], reserves: [] },
});

const GENDER_LIST = ['male', 'female'] as const;

/**
 * 選考の結果から、登録メンバー（メンバーの印がある人）をスタメンと控えに分ける。
 * 並びは選考の順位の順。スタメンは上位 `starters` 人（男女の選考なら、性別ごと）
 */
export function trainingRoster(
  selection: Pick<Selection, 'starters'>,
  results: readonly SelectionResult[],
): TrainingRosters {
  const rosters = emptyRosters();
  if (selection.starters === null) return rosters;
  for (const gender of GENDER_LIST) {
    const ids = results
      .filter((result) => result.member.selected && result.member.gender === gender)
      .map((result) => result.member.memberId);
    rosters[gender] = {
      starters: ids.slice(0, selection.starters),
      reserves: ids.slice(selection.starters),
    };
  }
  return rosters;
}

/** 複数の選考の登録メンバーを、1つにまとめる（男子の選考と女子の選考） */
export function mergeRosters(list: readonly TrainingRosters[]): TrainingRosters {
  const merged = emptyRosters();
  for (const rosters of list) {
    for (const gender of GENDER_LIST) {
      merged[gender].starters.push(...rosters[gender].starters);
      merged[gender].reserves.push(...rosters[gender].reserves);
    }
  }
  return merged;
}

export const registeredIds = (rosters: TrainingRosters): Set<string> =>
  new Set(
    GENDER_LIST.flatMap((gender) => [...rosters[gender].starters, ...rosters[gender].reserves]),
  );

export const TRAINING_KIND_LABELS: Record<TrainingKind, string> = {
  all: '部員全員',
  male: '男子',
  female: '女子',
  both: '男女合同',
};

/** 立ちの役割。スタメン、控え（部員全員では「その他」も混ざる）、その他の部員 */
export type TrainingZone = { zone: 'starter' | 'reserve' | 'other'; gender: Gender | null };

const GENDER_LABELS: Record<Gender, string> = { male: '男子', female: '女子' };

/** 立ちの左に出す名前（例「男子スタメン」「女子控え＋その他」） */
export function trainingZoneLabel(zone: TrainingZone, kind: TrainingKind): string {
  const name = zone.gender ? GENDER_LABELS[zone.gender] : '';
  if (zone.zone === 'starter') return `${name}スタメン`;
  if (zone.zone === 'reserve') return `${name}控え${kind === 'all' ? '＋その他' : ''}`;
  return 'その他の部員';
}

/** 強練の立ちが上から順にどの役割か（登録メンバーがいない性別は飛ばす）。その他の立ちは含まない */
function rosterZones(kind: TrainingKind, rosters: TrainingRosters): TrainingZone[] {
  const genders: Gender[] =
    kind === 'male' ? ['male'] : kind === 'female' ? ['female'] : [...GENDER_LIST];
  const has = (gender: Gender, key: keyof TrainingRoster) => rosters[gender][key].length > 0;
  return [
    ...genders
      .filter((gender) => has(gender, 'starters'))
      .map((gender): TrainingZone => ({ zone: 'starter', gender })),
    ...genders
      .filter((gender) => has(gender, 'reserves'))
      .map((gender): TrainingZone => ({ zone: 'reserve', gender })),
  ];
}

export type TrainingArrangeOptions = {
  groupSize?: GroupSize;
  /** 「その他の部員」の並べ方 */
  order?: LineupOrder;
};

/** 「その他の部員」を並べる順。いつもの順か、的中率の高い順（遅刻は後ろ、記録のない人は最後） */
function othersOrder(order: LineupOrder): (a: Participant, b: Participant) => number {
  if (order.kind === 'usual') return compareForOrder;
  return (a, b) => {
    const ra = order.rates.get(a.person.id) ?? null;
    const rb = order.rates.get(b.person.id) ?? null;
    return (
      Number(a.status === 'late') - Number(b.status === 'late') ||
      Number(ra === null) - Number(rb === null) ||
      (rb ?? 0) - (ra ?? 0) ||
      compareForOrder(a, b)
    );
  };
}

/**
 * 強練の立ちを作る。
 * 部員全員：1立ち目＝男子スタメン、2立ち目＝女子スタメン、3立ち目＝男子の控え（大前から）＋その他の部員、
 * 4立ち目＝女子の控え＋その他の部員、5立ち目〜＝残り。
 * 団体メンバーだけ：男子（または女子）はスタメン→控え。合同は男子スタメン→女子スタメン→男子控え→女子控え。
 * `participants` に入っていない登録メンバー（欠席など）は並べない。
 */
export function arrangeTraining(
  participants: readonly Participant[],
  kind: TrainingKind,
  rosters: TrainingRosters,
  options: TrainingArrangeOptions = {},
): LineupGroups {
  const { groupSize = GROUP_SIZE, order = { kind: 'usual' } } = options;
  const people = participants.filter((entry) => entry.status !== 'absent');
  const present = new Set(people.map((entry) => entry.person.id));
  const registered = registeredIds(rosters);
  const here = (ids: readonly string[]) => ids.filter((id) => present.has(id));

  const zones = rosterZones(kind, rosters);
  const groups: LineupGroups = zones.map((zone) =>
    zone.zone === 'starter'
      ? here(rosters[zone.gender!].starters)
      : here(rosters[zone.gender!].reserves),
  );
  if (kind !== 'all') return groups.filter((group) => group.length > 0);

  // 部員全員：控えの立ちの空きに、その他の部員を順に入れる。残りは次の立ちから
  const others = people
    .filter((entry) => !registered.has(entry.person.id))
    .sort(othersOrder(order))
    .map((entry) => entry.person.id);
  let next = 0;
  zones.forEach((zone, index) => {
    if (zone.zone !== 'reserve') return;
    const room = Math.max(0, groupSize - groups[index]!.length);
    groups[index] = [...groups[index]!, ...others.slice(next, next + room)];
    next += room;
  });
  const rest = others.slice(next);
  if (rest.length > 0) {
    const count = Math.ceil(rest.length / groupSize);
    let at = 0;
    for (let index = 0; index < count; index += 1) {
      const size = Math.floor(rest.length / count) + (index < rest.length % count ? 1 : 0);
      groups.push(rest.slice(at, at + size));
      at += size;
    }
  }
  return groups.filter((group) => group.length > 0);
}

/**
 * 並べた強練の立ちが、それぞれ何の立ちか。登録メンバーのいない役割は飛ばし、
 * 余った立ちは「その他の部員」
 */
export function trainingGroupZones(
  kind: TrainingKind,
  rosters: TrainingRosters,
  groups: LineupGroups,
): TrainingZone[] {
  const present = new Set(groups.flat());
  const kept = rosterZones(kind, rosters).filter((zone) => {
    const ids =
      zone.zone === 'starter' ? rosters[zone.gender!].starters : rosters[zone.gender!].reserves;
    return ids.some((id) => present.has(id));
  });
  return groups.map((_, index) => kept[index] ?? { zone: 'other', gender: null });
}

/**
 * 強練の立ちで、札に「控え」の印を付けるか。登録メンバーが控えの立ちにいるとき
 * （スタメンの立ちに入れ替えた控えには付かず、控えの立ちに入れ替えたスタメンには付く）
 */
export const isMarkedReserve = (
  memberId: string,
  zone: TrainingZone | undefined,
  registered: ReadonlySet<string>,
): boolean => zone?.zone === 'reserve' && registered.has(memberId);

/**
 * 強練の立ちのシャッフル。登録メンバー（スタメンと控え）は動かさず、
 * 「その他の部員」だけを、控えとその他の立ちの空きに混ぜる。遅刻の人は後ろの空き
 */
export function shuffleTrainingOthers(
  groups: LineupGroups,
  zones: readonly TrainingZone[],
  registered: ReadonlySet<string>,
  lateOf: (memberId: string) => boolean,
  random: Random,
): LineupGroups {
  const slots: { group: number; at: number }[] = [];
  const movable: string[] = [];
  groups.forEach((group, index) => {
    if (zones[index]?.zone === 'starter') return;
    group.forEach((id, at) => {
      if (registered.has(id)) return;
      slots.push({ group: index, at });
      movable.push(id);
    });
  });
  const shuffled = (items: readonly string[]) => {
    const result = [...items];
    for (let at = result.length - 1; at > 0; at -= 1) {
      const other = Math.floor(random() * (at + 1));
      [result[at], result[other]] = [result[other]!, result[at]!];
    }
    return result;
  };
  const order = [
    ...shuffled(movable.filter((id) => !lateOf(id))),
    ...shuffled(movable.filter(lateOf)),
  ];
  const next = groups.map((group) => [...group]);
  slots.forEach((slot, index) => {
    next[slot.group]![slot.at] = order[index]!;
  });
  return next;
}

/**
 * 強練の期間に、後半にする日と人。サーバーが入れる自動の変更のもと。
 * `registered` は、`selections` と同じ順の、選考ごとの登録メンバーの id。今日より前の日は入れない
 */
export function trainingDays(
  selections: readonly TrainingSettings[],
  registered: readonly (readonly string[])[],
  today: PracticeDate,
): { memberId: string; date: PracticeDate }[] {
  const days = new Map<string, { memberId: string; date: PracticeDate }>();
  selections.forEach((selection, index) => {
    const period = trainingPeriod(selection);
    if (!period) return;
    for (
      let date = period.from < today ? today : period.from;
      date <= period.to;
      date = addDays(date, 1)
    ) {
      for (const memberId of registered[index] ?? []) {
        days.set(`${date}:${memberId}`, { memberId, date });
      }
    }
  });
  return [...days.values()];
}

// ── 強練の記録：入れ替えと記録の順番 ─────────────────────

/**
 * 立ちの順番（位置）から決めた、立ちの役割。記録の画面は、メンバーの印を読めない人（副務）も使うので、
 * 登録メンバーを読まずに、強練の並べ方と立ちの順番だけで決める。
 * 男子・女子はスタメン→控え、男女合同と部員全員は男子スタメン→女子スタメン→男子控え→女子控え→その他
 */
export function trainingZonesByPosition(kind: TrainingKind, count: number): TrainingZone[] {
  const base: TrainingZone[] =
    kind === 'male' || kind === 'female'
      ? [
          { zone: 'starter', gender: kind },
          { zone: 'reserve', gender: kind },
        ]
      : [
          { zone: 'starter', gender: 'male' },
          { zone: 'starter', gender: 'female' },
          { zone: 'reserve', gender: 'male' },
          { zone: 'reserve', gender: 'female' },
        ];
  return Array.from(
    { length: count },
    (_, index) => base[index] ?? { zone: 'other', gender: null },
  );
}

export type SwapCheck = { ok: true; groups: LineupGroups } | { ok: false; message: string };

/**
 * 登録メンバーの2人を入れ替えられるか、できるなら入れ替えたあとの並び。
 * スタメンの中・控えの中・スタメンと控えの間のどれでもよい。ただし、同じ性別の立ちの人どうしで、
 * 2人とも登録メンバー（その他の部員は入れ替えない）
 */
export function swapTrainingMembers(input: {
  kind: TrainingKind;
  groups: LineupGroups;
  registered: ReadonlySet<string>;
  a: string;
  b: string;
}): SwapCheck {
  const { kind, groups, registered, a, b } = input;
  const indexOf = (id: string) => groups.findIndex((group) => group.includes(id));
  const at = indexOf(a);
  const bt = indexOf(b);
  if (a === b || at === -1 || bt === -1 || !registered.has(a) || !registered.has(b)) {
    return { ok: false, message: '入れ替える登録メンバーを2人選んでください。' };
  }
  const zones = trainingZonesByPosition(kind, groups.length);
  const first = zones[at]!;
  const second = zones[bt]!;
  if (first.zone === 'other' || second.zone === 'other' || first.gender !== second.gender) {
    return { ok: false, message: '同じ性別の、スタメンか控えの人どうしだけ、入れ替えられます。' };
  }
  return { ok: true, groups: swapInLineup(groups, a, b) };
}

/** 強練の記録の順番の1つ。例「スタメン1回目」。`tachi` と `round` は記録の番号 */
export type RecordStep = { tachi: number; round: number; label: string };

/**
 * 団体メンバーだけの日の、記録の順番。回ごとに、立ちの順（スタメン → 控え、合同は男子スタメン → 女子スタメン →
 * 男子控え → 女子控え）に進む：スタメン1回目 → 控え1回目 → スタメン2回目 → 控え2回目 …
 */
export function recordSteps(kind: TrainingKind, groupCount: number, rounds: number): RecordStep[] {
  const zones = trainingZonesByPosition(kind, groupCount);
  const single = kind === 'male' || kind === 'female';
  const name = (zone: TrainingZone) =>
    single ? (zone.zone === 'starter' ? 'スタメン' : '控え') : trainingZoneLabel(zone, 'both');
  return Array.from({ length: rounds }, (_, round) =>
    zones.map((zone, index) => ({
      tachi: index + 1,
      round: round + 1,
      label: `${name(zone)}${round + 1}回目`,
    })),
  ).flat();
}

/** メンバーを発表した日になったか。この日になるまで、登録メンバーを部員に見せない */
export const isAnnounced = (
  selection: Pick<Selection, 'announceOn'>,
  today: PracticeDate,
): boolean => selection.announceOn !== null && selection.announceOn <= today;
