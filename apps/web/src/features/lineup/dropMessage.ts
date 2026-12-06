import {
  lineupColumnName,
  type LineupFormat,
  type LineupGroups,
  type LineupTarget,
} from '@kyudo/core';

/**
 * ドラッグ中の札を、いまの置き先に落としたらどうなるかを、先に言う文。
 * 置き先がなければ null
 */
export function dropMessage(input: {
  format: LineupFormat;
  groups: LineupGroups;
  target: LineupTarget | null;
  nameOf: (memberId: string) => string;
}): string | null {
  const { format, groups, target, nameOf } = input;
  if (!target) return null;
  if (target.type === 'bench') return '離すと外します（入れていない人へ）';
  if (target.type === 'column') {
    const name = lineupColumnName(format, target.index);
    return format === 'targets'
      ? `${name.endsWith('的') ? name : `${name}の的`}の最後に入れる`
      : `${name}の最後に入れる`;
  }
  const here = nameOf(target.memberId);
  if (!target.side) return `${here}と入れ替える`;
  const column = groups.find((group) => group.includes(target.memberId)) ?? [];
  const at = column.indexOf(target.memberId);
  if (target.side === 'before') {
    const previous = column[at - 1];
    return previous ? `${nameOf(previous)}と${here}の間に入れる` : `${here}の前に入れる`;
  }
  const next = column[at + 1];
  return next ? `${here}と${nameOf(next)}の間に入れる` : `${here}の後ろに入れる`;
}
