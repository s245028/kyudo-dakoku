import { monthWeeks, weekHeaders, type Month, type WeekBands, type WeekStart } from '@kyudo/core';
import type { ReactNode } from 'react';
import { PeriodBands } from './PeriodBands.tsx';

const SATURDAY = 6;
const SUNDAY = 0;

/**
 * 月のカレンダーの枠。曜日の見出し・週ごとの行・期間の台を描き、マスの中身は `renderCell` に任せる。
 * 出欠タブと、役職の「部全体の予定」が同じ枠を使う（見た目をそろえるため）。
 * `renderCell` が null を返した日は、空きのマスになる
 */
export function CalendarFrame({
  month,
  weekStart,
  weekBands,
  className,
  renderCell,
}: {
  month: Month;
  weekStart: WeekStart;
  /** 週ごとの期間の台。出さないときは渡さない */
  weekBands?: readonly WeekBands[] | undefined;
  className?: string;
  /** `col` は週の中の列（0 から 6） */
  renderCell: (date: string, col: number) => ReactNode;
}) {
  return (
    <div className={className ? `cal ${className}` : 'cal'}>
      <div className="cal-grid cal-weekdays" aria-hidden="true">
        {weekHeaders(weekStart).map(({ label, weekday }) => (
          <span
            key={label}
            className={
              weekday === SATURDAY ? 'cal-sat' : weekday === SUNDAY ? 'cal-sun' : undefined
            }
          >
            {label}
          </span>
        ))}
      </div>
      {monthWeeks(month, weekStart).map((week, row) => (
        <div
          key={row}
          className={weekBands?.[row]?.bands.length ? 'cal-week cal-week-plated' : 'cal-week'}
        >
          {weekBands?.[row] && <PeriodBands week={weekBands[row]} />}
          <div className="cal-grid">
            {week.map((date, col) => {
              const cell = date ? renderCell(date, col) : null;
              return cell ?? <span key={`blank-${row}-${col}`} />;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
