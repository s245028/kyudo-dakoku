import { MAX_GROUP_SIZE } from './lineup.ts';
import { SUPPLEMENT_TACHI_BASE, type ClubRound } from './selection.ts';

/**
 * 立ちの記録で人を入れるときの、1日分の並び。立ちごとの部員の id で、先頭が大前（画面では右端）。
 * 名札を押した順に大前から埋まり、1立ちの人数に届いたら次の立ちへ進む
 */
export type PickGroups = string[][];

/** 札を落とす先。`on` は入れ替え、`before`・`after` はその札の前後への割り込み */
export type PickTarget =
  | { kind: 'tag'; memberId: string; place: 'on' | 'before' | 'after' }
  | { kind: 'end'; group: number }
  | { kind: 'remove' };

const copy = (groups: PickGroups): PickGroups => groups.map((group) => [...group]);
const trimmed = (groups: PickGroups): PickGroups => {
  const next = copy(groups);
  while (next.length > 0 && next[next.length - 1]!.length === 0) next.pop();
  return next;
};

/** 入れた人がいる場所。なければ null */
export function pickPlace(
  groups: PickGroups,
  memberId: string,
): { group: number; index: number } | null {
  for (const [group, ids] of groups.entries()) {
    const index = ids.indexOf(memberId);
    if (index >= 0) return { group, index };
  }
  return null;
}

/** 次に入る場所。いまの立ちが満員（または区切った直後）なら、次の立ちの先頭 */
export function nextPickSlot(groups: PickGroups, size: number): { group: number; index: number } {
  const last = groups.length - 1;
  const current = groups[last];
  if (!current || current.length >= size) return { group: groups.length, index: 0 };
  return { group: last, index: current.length };
}

/** 名札を押した。すでに入っている人は変えない。立ちの数は MAX_GROUPS を気にしない（記録の側で決める） */
export function pushPick(groups: PickGroups, size: number, memberId: string): PickGroups {
  if (pickPlace(groups, memberId)) return groups;
  const next = copy(groups);
  const last = next[next.length - 1];
  if (!last || last.length >= size) next.push([memberId]);
  else last.push(memberId);
  return next;
}

/** 「ここで立ちを区切る」。いまの立ちを今の人数で終わらせ、次の立ちを空で始める */
export function cutPick(groups: PickGroups): PickGroups {
  const last = groups[groups.length - 1];
  if (!last || last.length === 0) return groups;
  return [...copy(groups), []];
}

/** 「1人戻す」。最後に入れた人を外す。外した人も返す */
export function undoPick(groups: PickGroups): { groups: PickGroups; removed: string | null } {
  const next = trimmed(groups);
  const last = next[next.length - 1];
  const removed = last?.pop() ?? null;
  return { groups: trimmed(next), removed };
}

/**
 * 札を動かす。入れ替え・割り込み（後ろの人が1つずつ落の方へずれる）・外す。
 * 立ちをまたいでもよい。1立ちが MAX_GROUP_SIZE を超える割り込みは、何もしない
 */
export function movePick(groups: PickGroups, memberId: string, target: PickTarget): PickGroups {
  const from = pickPlace(groups, memberId);
  if (target.kind === 'remove') {
    if (!from) return groups;
    const next = copy(groups);
    next[from.group]!.splice(from.index, 1);
    return trimmed(next);
  }
  const next = copy(groups);
  if (target.kind === 'end') {
    const into = next[target.group] ?? (target.group >= next.length ? [] : undefined);
    if (!into) return groups;
    if (into.length >= MAX_GROUP_SIZE && from?.group !== target.group) return groups;
    if (from) next[from.group]!.splice(from.index, 1);
    if (!next[target.group]) next[target.group] = into;
    next[target.group]!.push(memberId);
    return trimmed(next);
  }
  if (target.memberId === memberId) return groups;
  const to = pickPlace(next, target.memberId);
  if (!to) return groups;
  if (target.place === 'on') {
    if (from) {
      next[from.group]![from.index] = target.memberId;
      next[to.group]![to.index] = memberId;
    } else next[to.group]![to.index] = memberId;
    return trimmed(next);
  }
  // 割り込み。先に外してから、相手の場所を数え直して入れる
  if (from) next[from.group]!.splice(from.index, 1);
  const at = pickPlace(next, target.memberId)!;
  const column = next[at.group]!;
  if (column.length >= MAX_GROUP_SIZE) return groups;
  column.splice(target.place === 'before' ? at.index : at.index + 1, 0, memberId);
  return trimmed(next);
}

/** 立ちごとの人数を、人数の合計から割り振る（例：23人を8人ずつ → 8・8・7） */
export function splitCounts(total: number, size: number): number[] {
  const counts: number[] = [];
  for (let left = total; left > 0; left -= size) counts.push(Math.min(size, left));
  return counts;
}

/** ほかの立ちに入っている人の、印の文（「2立ち目」）。同じ立ちの人は印なし */
export function otherTachiMarks(groups: PickGroups, current: number): Map<string, string> {
  const marks = new Map<string, string>();
  for (const [group, ids] of groups.entries()) {
    if (group === current) continue;
    for (const id of ids) marks.set(id, `${group + 1}立ち目`);
  }
  return marks;
}

/** 写す元の1日。立ちごとに、その立ちのいちばん若い回の並び（大前から） */
export type CopySource = {
  date: string;
  part: ClubRound['part'];
  tachis: { tachi: number; memberIds: string[]; names: string[] }[];
};

/**
 * 前の記録から、写せる日を新しい順に返す。選んだ日より前の、ふだんの練習（団練）の記録だけ。
 * 強練（団体メンバーだけ）と補充は含めない。同じ区分の日を先に（なければ、ほかの区分の日が続く）。それぞれ新しい順
 */
export function copySources(
  rounds: readonly ClubRound[],
  before: string,
  part: ClubRound['part'],
  isSquadPart: (part: ClubRound['part']) => boolean,
): CopySource[] {
  const keys = new Map<string, ClubRound[]>();
  for (const round of rounds) {
    if (
      round.date >= before ||
      round.supplemental ||
      round.tachi >= SUPPLEMENT_TACHI_BASE ||
      isSquadPart(round.part) ||
      round.archers.length === 0
    )
      continue;
    const key = `${round.date}:${round.part}`;
    keys.set(key, [...(keys.get(key) ?? []), round]);
  }
  const sources: CopySource[] = [...keys.values()].map((list) => {
    const first = list[0]!;
    const tachis = [...new Set(list.map((round) => round.tachi))]
      .sort((a, b) => a - b)
      .map((tachi) => {
        const youngest = list
          .filter((round) => round.tachi === tachi)
          .sort((a, b) => a.round - b.round)[0]!;
        return {
          tachi,
          memberIds: youngest.archers.flatMap((archer) =>
            archer.memberId ? [archer.memberId] : [],
          ),
          names: youngest.archers.map((archer) => archer.name),
        };
      });
    return { date: first.date, part: first.part, tachis };
  });
  return sources.sort(
    (a, b) => Number(b.part === part) - Number(a.part === part) || b.date.localeCompare(a.date),
  );
}
