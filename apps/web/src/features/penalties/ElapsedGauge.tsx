import { elapsedMarks } from '@kyudo/core';

/** この日数までは、1日を1マスで出す。超えたら細いバー1本にする */
const MARKS_MAX_DAYS = 14;

/**
 * 罰がついてから何日たったかの目盛り。`doublingDays` 個のマスのうち、
 * 次に2倍になるまでに進んだぶんを埋める。2倍の前日は全部埋まって赤くなる。
 * 飾りなので読み上げない（読み上げる文は呼ぶ側で付ける）
 */
export function ElapsedGauge({
  elapsedDays,
  doublingDays,
  urgent,
}: {
  elapsedDays: number;
  doublingDays: number;
  urgent: boolean;
}) {
  const filled = elapsedMarks(elapsedDays, doublingDays);
  const className = urgent ? 'elapsed-gauge elapsed-gauge-urgent' : 'elapsed-gauge';
  if (doublingDays > MARKS_MAX_DAYS) {
    return (
      <span className={`${className} elapsed-bar`} aria-hidden="true">
        <span style={{ width: `${(filled / doublingDays) * 100}%` }} />
      </span>
    );
  }
  return (
    <span className={className} aria-hidden="true">
      {Array.from({ length: doublingDays }, (_, index) => (
        <i key={index} data-filled={index < filled} />
      ))}
    </span>
  );
}
