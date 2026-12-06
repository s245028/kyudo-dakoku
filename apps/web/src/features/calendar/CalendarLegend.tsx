import { FILL_MARKS } from '@kyudo/core';

/** カレンダーの見かたの凡例。説明文は書かない */
export function CalendarLegend() {
  return (
    <div className="cal-legend">
      <p>
        <span className="cal-legend-fill cal-fill-present">{FILL_MARKS.present}</span>出席
        <span className="cal-legend-fill cal-fill-late">{FILL_MARKS.late}</span>遅刻
        <span className="cal-legend-fill cal-fill-absent">{FILL_MARKS.absent}</span>欠席
        <span className="cal-penalty">罰</span>罰
      </p>
      <p>
        <span className="cal-band cal-band-notice cal-state-pending">欠席</span>承認待ち
        <span className="cal-band cal-band-notice cal-state-approved">遅刻</span>承認済み
        <span className="cal-band cal-band-notice cal-state-rejected">却下</span>却下
        <span className="cal-band cal-band-koma cal-state-approved">→前半</span>前後半の変更
      </p>
      <p>
        <span className="cal-squad">男子強練</span>団体メンバーだけの強練
      </p>
    </div>
  );
}
