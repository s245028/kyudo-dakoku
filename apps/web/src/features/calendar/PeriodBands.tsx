import { shortDate, type WeekBands } from '@kyudo/core';

/** 日付まで書くには、帯がこの列の数（4列）以上ないと、文字がはみ出して読めない。短い帯は名前だけにする（日付は、押した日の欄に出る） */
const DATES_MIN_COLS = 4;

/** 帯が始まる列・終わる列（0 から 6）。CSS の `.cal-from-N` `.cal-to-N` が、グリッドの位置を決める */
const classOf = (band: WeekBands['bands'][number]) =>
  [
    'cal-period',
    `cal-period-${band.kind}`,
    `cal-from-${band.startCol}`,
    `cal-to-${band.endCol}`,
    band.openLeft && 'cal-open-left',
    band.openRight && 'cal-open-right',
  ]
    .filter(Boolean)
    .join(' ');

/** 週のあいだに出す、選考期間・強練期間のやわらかい帯。名前と日付は、始まりの週だけ */
export function PeriodBands({ week }: { week: WeekBands }) {
  if (week.bands.length === 0) return null;
  return (
    <div className="cal-periods">
      {week.bands.map((band) => (
        <div key={`${band.kind}|${band.from}`} className="cal-period-row">
          <span className={classOf(band)}>
            <b>{band.name}</b>
            {band.startsHere && band.endCol - band.startCol + 1 >= DATES_MIN_COLS && (
              <span className="cal-period-dates">
                {shortDate(band.from)}〜{shortDate(band.to)}
              </span>
            )}
          </span>
        </div>
      ))}
      {week.more > 0 && <span className="cal-period-more">+{week.more}</span>}
    </div>
  );
}
