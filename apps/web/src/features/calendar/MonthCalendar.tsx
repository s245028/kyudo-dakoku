import {
  FILL_MARKS,
  monthWeeks,
  weekHeaders,
  type CalendarDay,
  type CalendarFill,
  type ClubMarks,
  type Month,
  type WeekBands,
  type WeekStart,
} from '@kyudo/core';
import { PeriodBands } from './PeriodBands.tsx';

/** マスに出す、文字の札・帯の数。入りきらない分は「+1」にする */
const MAX_CELL_TAGS = 2;

const SATURDAY = 6;
const SUNDAY = 0;
const SQUAD_STATE_NAMES = { join: '参加', absent: '欠席', only: '団体のみ' } as const;
const FILL_NAMES: Record<CalendarFill, string> = { present: '出席', late: '遅刻', absent: '欠席' };

/** 読み上げ用。マスの色や帯を、言葉にして伝える */
function describeDay(day: CalendarDay, clubMarks?: ReadonlyMap<string, ClubMarks>): string {
  const parts = [`${Number(day.date.slice(5, 7))}月${Number(day.date.slice(8))}日`];
  if (day.fill) parts.push(FILL_NAMES[day.fill]);
  if (day.penalty) parts.push('罰あり');
  parts.push(...day.bands.map((band) => band.label));
  const marks = clubMarks?.get(day.date);
  if (marks?.tournament) parts.push(`大会 ${marks.tournament}`);
  parts.push(...(marks?.dots.map((dot) => dot.label) ?? []));
  for (const squad of day.squads) {
    parts.push(`${squad.label}（${SQUAD_STATE_NAMES[squad.state]}）`);
  }
  return parts.join('、');
}

function classOf(day: CalendarDay, selected: boolean): string {
  return [
    'cal-cell',
    selected && 'cal-selected',
    day.fill && `cal-fill-${day.fill}`,
    day.faded && 'cal-faded',
    day.tap && 'cal-tappable',
    day.tap === 'later' && 'cal-later',
  ]
    .filter(Boolean)
    .join(' ');
}

/** 月のカレンダー。週の始まりは月曜か日曜。マスの中身は core が決める。部の予定は、点・札・期間の台で重ねる */
export function MonthCalendar({
  month,
  days,
  weekStart,
  popDate,
  selectedDate,
  clubMarks,
  weekBands,
  onSelect,
}: {
  month: Month;
  days: CalendarDay[];
  weekStart: WeekStart;
  /** 帯をふわっと出す日 */
  popDate: string | null;
  /** 下の欄に中身を出している日（緑の枠で囲む） */
  selectedDate: string | null;
  /** 部の予定を重ねるとき、日ごとの点と札。重ねないときは渡さない */
  clubMarks?: ReadonlyMap<string, ClubMarks> | undefined;
  /** 部の予定を重ねるとき、週ごとの期間の帯 */
  weekBands?: readonly WeekBands[] | undefined;
  onSelect: (date: string) => void;
}) {
  const byDate = new Map(days.map((day) => [day.date, day]));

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
      {monthWeeks(month, weekStart).map((week, row) => (
        <div
          key={row}
          className={weekBands?.[row]?.bands.length ? 'cal-week cal-week-plated' : 'cal-week'}
        >
          {weekBands?.[row] && <PeriodBands week={weekBands[row]} />}
          <div className="cal-grid">
            {week.map((date, col) => {
              const day = date ? byDate.get(date) : undefined;
              if (!day) return <span key={`blank-${row}-${col}`} />;
              const marks = clubMarks?.get(day.date);
              // 文字の札・帯（大会の札・連絡の帯・コマの帯）。マスに出すのは2つまで。全部は押した日の欄と読み上げに出る
              const tags = [
                ...(marks?.tournament
                  ? [
                      {
                        key: 'tournament',
                        node: (
                          <small key="tournament" className="cal-tournament">
                            ◎{marks.tournament}
                          </small>
                        ),
                      },
                    ]
                  : []),
                ...day.bands.map((band) => ({
                  key: band.kind,
                  node: (
                    <span
                      key={band.kind}
                      className={`cal-band cal-band-${band.kind} cal-state-${band.state}${day.date === popDate ? ' pop-in' : ''}`}
                    >
                      {band.label}
                    </span>
                  ),
                })),
              ];
              const content = (
                <>
                  <span className={day.today ? 'cal-date cal-today' : 'cal-date'}>
                    {Number(day.date.slice(8))}
                  </span>
                  {day.penalty && <span className="cal-penalty">罰</span>}
                  {tags.slice(0, MAX_CELL_TAGS).map((tag) => tag.node)}
                  {tags.length > MAX_CELL_TAGS && (
                    <span className="cal-more" aria-hidden="true">
                      +{tags.length - MAX_CELL_TAGS}
                    </span>
                  )}
                  {marks && marks.dots.length > 0 && (
                    <span className="cal-dots" aria-hidden="true">
                      {marks.dots.map((dot, index) => (
                        <i key={index} className={`cal-dot cal-dot-${dot.kind}`} />
                      ))}
                    </span>
                  )}
                  {day.fill && FILL_MARKS[day.fill] && (
                    <span className="cal-mark" aria-hidden="true">
                      {FILL_MARKS[day.fill]}
                    </span>
                  )}
                </>
              );
              // 部の予定がある日は、連絡のない日でも押して中身を見られる
              const pressable = day.tap !== null || marks !== undefined;
              return pressable ? (
                <button
                  key={day.date}
                  type="button"
                  className={classOf(day, day.date === selectedDate)}
                  aria-label={describeDay(day, clubMarks)}
                  aria-pressed={day.date === selectedDate}
                  onClick={() => onSelect(day.date)}
                >
                  {content}
                </button>
              ) : (
                <div
                  key={day.date}
                  className={classOf(day, false)}
                  aria-label={describeDay(day, clubMarks)}
                >
                  {content}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
