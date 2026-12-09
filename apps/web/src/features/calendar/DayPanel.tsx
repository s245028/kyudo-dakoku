import type { ReactNode } from 'react';
import { dateWithWeekday } from '../../lib/format.ts';

/** カレンダーのすぐ下の欄。押した日の中身を、上に「部の予定」、下に「自分の出欠」の順で出す */
export function DayPanel({
  date,
  today,
  subtitle,
  club,
  self,
}: {
  date: string;
  today: string;
  subtitle?: ReactNode;
  /** 部の予定の中身。出さないときは渡さない */
  club?: ReactNode;
  /** 自分の出欠の中身。出さないときは渡さない */
  self?: ReactNode;
}) {
  const stateLabel = date === today ? '今日' : date < today ? '終わった日' : null;
  return (
    <section className="day-panel" aria-label={dateWithWeekday(date)}>
      <h2 className="day-panel-title">
        {dateWithWeekday(date)}
        {stateLabel && <span className="day-panel-state">{stateLabel}</span>}
        {subtitle && <span className="sheet-subtitle">{subtitle}</span>}
      </h2>
      {club !== undefined && (
        <>
          <h3 className="day-panel-head">部の予定</h3>
          {club}
        </>
      )}
      {self !== undefined && (
        <>
          <h3 className="day-panel-head">自分の出欠</h3>
          {self}
        </>
      )}
    </section>
  );
}
