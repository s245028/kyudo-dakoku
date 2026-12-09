import {
  FILL_MARKS,
  weekColumnOf,
  weekHeaders,
  type CalendarDay,
  type CalendarFill,
  type WeekStart,
} from '@kyudo/core';

const SATURDAY = 6;
const SUNDAY = 0;
const SQUAD_STATE_NAMES = { join: '参加', absent: '欠席', only: '団体のみ' } as const;
const FILL_NAMES: Record<CalendarFill, string> = { present: '出席', late: '遅刻', absent: '欠席' };

/** 読み上げ用。マスの色や帯を、言葉にして伝える */
function describeDay(day: CalendarDay): string {
  const parts = [`${Number(day.date.slice(5, 7))}月${Number(day.date.slice(8))}日`];
  if (day.fill) parts.push(FILL_NAMES[day.fill]);
  if (day.penalty) parts.push('罰あり');
  parts.push(...day.bands.map((band) => band.label));
  if (day.eventTitle) parts.push(day.eventTitle);
  for (const squad of day.squads) {
    parts.push(`${squad.label}（${SQUAD_STATE_NAMES[squad.state]}）`);
  }
  return parts.join('、');
}

function classOf(day: CalendarDay): string {
  return [
    'cal-cell',
    day.fill && `cal-fill-${day.fill}`,
    day.faded && 'cal-faded',
    day.tap && 'cal-tappable',
    day.tap === 'later' && 'cal-later',
  ]
    .filter(Boolean)
    .join(' ');
}

/** 月のカレンダー。週の始まりは月曜か日曜。マスの中身は core が決める */
export function MonthCalendar({
  days,
  weekStart,
  popDate,
  onSelect,
}: {
  days: CalendarDay[];
  weekStart: WeekStart;
  /** 帯をふわっと出す日 */
  popDate: string | null;
  onSelect: (date: string) => void;
}) {
  const first = days[0];
  const blanks = first ? weekColumnOf(first.date, weekStart) : 0;

  return (
    <div className="cal">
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
      <div className="cal-grid">
        {Array.from({ length: blanks }, (_, index) => (
          <span key={`blank-${index}`} />
        ))}
        {days.map((day) => {
          const content = (
            <>
              <span className={day.today ? 'cal-date cal-today' : 'cal-date'}>
                {Number(day.date.slice(8))}
              </span>
              {day.penalty && <span className="cal-penalty">罰</span>}
              {day.eventTitle && <small className="cal-event">{day.eventTitle}</small>}
              {day.restLabel && <small className="cal-rest">休み</small>}
              {day.squads.map((squad) => (
                <span key={squad.label} className="cal-squad-item">
                  <small className="cal-squad" aria-hidden="true">
                    {squad.short}
                  </small>
                  <span className={`cal-squad-state cal-squad-${squad.state}`}>
                    {SQUAD_STATE_NAMES[squad.state]}
                  </span>
                </span>
              ))}
              {day.bands.map((band) => (
                <span
                  key={band.kind}
                  className={`cal-band cal-band-${band.kind} cal-state-${band.state}${day.date === popDate ? ' pop-in' : ''}`}
                >
                  {band.label}
                </span>
              ))}
              {day.fill && FILL_MARKS[day.fill] && (
                <span className="cal-mark" aria-hidden="true">
                  {FILL_MARKS[day.fill]}
                </span>
              )}
            </>
          );
          return day.tap ? (
            <button
              key={day.date}
              type="button"
              className={classOf(day)}
              aria-label={describeDay(day)}
              onClick={() => onSelect(day.date)}
            >
              {content}
            </button>
          ) : (
            <div key={day.date} className={classOf(day)} aria-label={describeDay(day)}>
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
