// 札を落とす先の識別子と、板の上の場所の対応
import type { LineupPart } from '@kyudo/core';

export const dropIds = {
  tag: (memberId: string) => `tag:${memberId}`,
  /** 列の最後の「＋」 */
  column: (part: LineupPart, index: number) => `column:${part}:${index}`,
  /** 入れていない人の置き場（区分ごと） */
  bench: (part: LineupPart) => `bench:${part}`,
  /** 立ちと立ちの間（立ちを動かすときの落とし先）。`index` は間の番号 */
  gap: (part: LineupPart, index: number) => `gap:${part}:${index}`,
  /** 立ちを持ち上げる取っ手 */
  group: (part: LineupPart, index: number) => `group:${part}:${index}`,
};

export type DropRef =
  | { kind: 'tag'; memberId: string }
  | { kind: 'column'; part: LineupPart; index: number }
  | { kind: 'bench'; part: LineupPart }
  | { kind: 'gap'; part: LineupPart; index: number };

export function parseDrop(id: string): DropRef | null {
  const [kind, first, second] = id.split(':');
  if (kind === 'tag' && first) return { kind, memberId: first };
  if (kind === 'bench' && first) return { kind, part: first as LineupPart };
  if ((kind === 'column' || kind === 'gap') && first && second !== undefined) {
    return { kind, part: first as LineupPart, index: Number(second) };
  }
  return null;
}

/** 持ち上げた立ちの識別子から、区分と立ちの番号を取り出す */
export function parseGroup(id: string): { part: LineupPart; index: number } | null {
  const [kind, part, index] = id.split(':');
  return kind === 'group' && part && index !== undefined
    ? { part: part as LineupPart, index: Number(index) }
    : null;
}
