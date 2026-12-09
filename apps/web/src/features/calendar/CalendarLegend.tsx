import { FILL_MARKS } from '@kyudo/core';

/** カレンダーの見かたの凡例。説明文は書かない。部の予定を重ねているときは、その行も出す */
export function CalendarLegend({ club }: { club: boolean }) {
  return (
    <div className="cal-legend">
      <p>
        <b className="cal-legend-head">自分</b>
        <span className="cal-legend-item">
          <span className="cal-legend-fill cal-fill-present">{FILL_MARKS.present}</span>出席
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-fill cal-fill-late">{FILL_MARKS.late}</span>遅刻
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-fill cal-fill-absent">{FILL_MARKS.absent}</span>欠席
        </span>
        <span className="cal-legend-item">
          <span className="cal-penalty">罰</span>罰
        </span>
        <span className="cal-legend-item">
          <span className="cal-band cal-band-notice cal-state-pending">欠席</span>連絡
        </span>
        <span className="cal-legend-item">
          <span className="cal-band cal-band-koma cal-state-approved">→前半</span>コマ
        </span>
      </p>
      {club && (
        <p>
          <b className="cal-legend-head">部の予定</b>
          <span className="cal-legend-item">
            <i className="cal-dot cal-dot-event" />
            行事
          </span>
          <span className="cal-legend-item">
            <small className="cal-tournament">◎大会</small>大会
          </span>
          <span className="cal-legend-item">
            <i className="cal-dot cal-dot-squad" />
            強練
          </span>
          <span className="cal-legend-item">
            <i className="cal-dot cal-dot-rest" />
            休み
          </span>
          <span className="cal-legend-item">
            <i className="cal-legend-line cal-legend-selection" />
            選考期間
          </span>
          <span className="cal-legend-item">
            <i className="cal-legend-line cal-legend-training" />
            強練期間
          </span>
        </p>
      )}
    </div>
  );
}
