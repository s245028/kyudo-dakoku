import { spanRun, type ClubSpan } from '@kyudo/core';

/**
 * 大会の札。何日かにわたる大会は、同じ週の中で1本につないで、名前を1回だけ書く。
 * 先頭でない日は、場所だけ空けて（ほかの札の高さをそろえるため）何も描かない。
 * 次の日の位置を返す `spanAt(k)` は、k 日あとに同じ大会が続くとき、その位置を返す
 */
export function TournamentTag({
  name,
  col,
  span,
  spanAt,
}: {
  name: string;
  col: number;
  span: ClubSpan;
  spanAt: (offset: number) => ClubSpan | null;
}) {
  const run = spanRun(col, span, spanAt);
  if (!run.head) return <span className="cal-tag-spacer" aria-hidden="true" />;
  const classes = [
    'cal-tournament',
    `cal-run-${run.length}`,
    run.openLeft && 'cal-open-left-edge',
    run.openRight && 'cal-open-right-edge',
  ]
    .filter(Boolean)
    .join(' ');
  return <small className={classes}>{name}</small>;
}
