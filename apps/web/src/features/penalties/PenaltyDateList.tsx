import { shortDate } from '../../lib/format.ts';
import type { CountedPenalty } from '../../lib/home.ts';
import { Skeleton } from '../../components/Skeleton.tsx';

/** 残っている罰を、罰になった日の古い順に並べる。名前・理由・残りの数だけで、やることやメモは見せない */
export function PenaltyDateList({
  penalties,
  viewerId,
}: {
  /** 古い順。読み込み中は null */
  penalties: CountedPenalty[] | null;
  viewerId: string | null;
}) {
  if (!penalties) return <Skeleton shape="rows" />;
  if (penalties.length === 0)
    return <p className="list empty penalty-dates-empty">いま罰がある人はいません</p>;
  return (
    <ul className="penalty-dates">
      {penalties.map((penalty) => (
        <li
          key={penalty.id}
          className={penalty.memberId === viewerId ? 'penalty-date-mine' : undefined}
        >
          <span className="penalty-date">{shortDate(penalty.date)}</span>
          <b className="penalty-date-name">{penalty.name}</b>
          <small className="penalty-date-reason">{penalty.reason}</small>
          <strong aria-label={`罰${penalty.remaining}個`}>{penalty.remaining}</strong>
        </li>
      ))}
    </ul>
  );
}
