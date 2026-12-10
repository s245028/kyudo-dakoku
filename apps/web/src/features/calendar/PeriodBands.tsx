import { shortDate, type WeekBands } from '@kyudo/core';

/** 日付まで書くには、台がこの列の数（3列）以上ないと、文字がはみ出して読めない。短い台は名前だけにする（日付は、押した日の欄に出る） */
const DATES_MIN_COLS = 3;

/** 台が始まる列・終わる列（0 から 6）。CSS の `.cal-from-N` `.cal-to-N` が、グリッドの位置を決める */
const classOf = (band: WeekBands['bands'][number]) =>
  [
    'cal-plate',
    `cal-plate-${band.kind}`,
    `cal-from-${band.startCol}`,
    `cal-to-${band.endCol}`,
    band.openLeft && 'cal-open-left',
    band.openRight && 'cal-open-right',
  ]
    .filter(Boolean)
    .join(' ');

/**
 * その週の、選考期間・強練期間の台。期間の日のマスのうしろに敷く、ごく淡い色の面。
 * 名前と日付は、台の下にはみ出した余白に、始まりの週だけ出す。
 * 同じ日に重なるときは、選考期間の台を上にする（bands は選考期間が先）
 */
export function PeriodBands({ week }: { week: WeekBands }) {
  if (week.bands.length === 0) return null;
  return (
    <div className="cal-plates" aria-hidden="true">
      {[...week.bands].reverse().map((band) => (
        <span key={`${band.kind}|${band.from}`} className={classOf(band)}>
          {band.startsHere && (
            <>
              {band.name}
              {band.endCol - band.startCol + 1 >= DATES_MIN_COLS && (
                <span className="cal-plate-dates">
                  {shortDate(band.from)}〜{shortDate(band.to)}
                </span>
              )}
            </>
          )}
        </span>
      ))}
      {week.more > 0 && <span className="cal-plate-more">+{week.more}</span>}
    </div>
  );
}
