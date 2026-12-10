import type { ReactNode } from 'react';
import { dateWithWeekday } from '../../lib/format.ts';

/** 日付・「今日」「終わった日」・集合の区分。カレンダーの下の欄でも、下からのシートでも、同じものを出す */
export function DayHeading({
  date,
  today,
  subtitle,
}: {
  date: string;
  today: string;
  subtitle?: ReactNode;
}) {
  const stateLabel = date === today ? '今日' : date < today ? '終わった日' : null;
  return (
    <h2 className="day-panel-title">
      {dateWithWeekday(date)}
      {stateLabel && <span className="day-panel-state">{stateLabel}</span>}
      {subtitle && <span className="sheet-subtitle">{subtitle}</span>}
    </h2>
  );
}

/** 押した日の中身。上に「部の予定」、下に「自分の出欠」の順 */
export function DayBody({ club, self }: { club?: ReactNode; self?: ReactNode }) {
  return (
    <>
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
    </>
  );
}

/** カレンダーのすぐ下の欄（PC は右）。押した日の中身を出す。スマホでは、同じ中身を下からのシートに出す */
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
  return (
    <section className="day-panel" aria-label={dateWithWeekday(date)}>
      <DayHeading date={date} today={today} subtitle={subtitle} />
      <DayBody club={club} self={self} />
    </section>
  );
}
