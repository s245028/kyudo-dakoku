import { isClockTime, toClockTime, type ClockTime } from './date.ts';

/** ダイヤルの分は、ふだん5分きざみ */
export const DIAL_MINUTE_STEP = 5;
/** 長押し・矢印キーのときの、細かいきざみ */
export const DIAL_FINE_STEP = 1;
/** 空欄を開いたときの「終わり」は、開始のこれだけあと */
export const DIAL_END_AFTER_MINUTES = 60;

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const LAST_MINUTE_OF_DAY = MINUTES_PER_DAY - 1;

/** 選べる範囲（両端を含む）。どちらも省けば、1日じゅう */
export type DialRange = { min?: ClockTime | undefined; max?: ClockTime | undefined };

const pad = (value: number) => String(value).padStart(2, '0');

/** `HH:MM` を、0時からの分にする。形が違えば null */
export function toMinutes(time: string): number | null {
  if (!isClockTime(time)) return null;
  return Number(time.slice(0, 2)) * MINUTES_PER_HOUR + Number(time.slice(3, 5));
}

/** 0時からの分を `HH:MM` にする。範囲の外は、0:00〜23:59 に収める */
export function fromMinutes(minutes: number): ClockTime {
  const clamped = Math.min(LAST_MINUTE_OF_DAY, Math.max(0, Math.round(minutes)));
  return `${pad(Math.floor(clamped / MINUTES_PER_HOUR))}:${pad(clamped % MINUTES_PER_HOUR)}`;
}

function bounds(range: DialRange): { low: number; high: number } {
  return {
    low: (range.min ? toMinutes(range.min) : null) ?? 0,
    high: (range.max ? toMinutes(range.max) : null) ?? LAST_MINUTE_OF_DAY,
  };
}

/** 範囲に収める */
export function clampTime(time: ClockTime, range: DialRange = {}): ClockTime {
  const { low, high } = bounds(range);
  const minutes = toMinutes(time) ?? low;
  return fromMinutes(Math.min(high, Math.max(low, minutes)));
}

/** 範囲の中か */
export function isTimeSelectable(time: ClockTime, range: DialRange = {}): boolean {
  const { low, high } = bounds(range);
  const minutes = toMinutes(time);
  return minutes !== null && minutes >= low && minutes <= high;
}

/** 時を変える。分はそのままで、範囲の外になれば範囲の端に寄せる */
export function withHour(time: ClockTime, hour: number, range: DialRange = {}): ClockTime {
  const minute = (toMinutes(time) ?? 0) % MINUTES_PER_HOUR;
  return clampTime(fromMinutes(hour * MINUTES_PER_HOUR + minute), range);
}

/** 分を変える。時はそのまま */
export function withMinute(time: ClockTime, minute: number, range: DialRange = {}): ClockTime {
  const hour = Math.floor((toMinutes(time) ?? 0) / MINUTES_PER_HOUR);
  return clampTime(fromMinutes(hour * MINUTES_PER_HOUR + minute), range);
}

/** 矢印キーなど。`delta` 分だけ動かす（0:00・23:59 では止まる） */
export function shiftTime(time: ClockTime, delta: number, range: DialRange = {}): ClockTime {
  return clampTime(fromMinutes((toMinutes(time) ?? 0) + delta), range);
}

/** 今の時刻を、5分きざみに切り上げる。23:56 などは 23:55 に収める */
export function roundUpToStep(time: ClockTime, step = DIAL_MINUTE_STEP): ClockTime {
  const minutes = toMinutes(time) ?? 0;
  const rounded = Math.ceil(minutes / step) * step;
  return fromMinutes(Math.min(rounded, LAST_MINUTE_OF_DAY - (LAST_MINUTE_OF_DAY % step)));
}

/**
 * 空欄を開いたときの、ダイヤルの初期位置。
 * 「終わり」の欄なら開始の1時間後、そうでなければ直前の欄の値、なければ今の時刻の切り上げ
 */
export function initialDialTime({
  previous,
  endAfter,
  now,
  range = {},
}: {
  previous?: string | undefined;
  /** 開始の欄の値。「終わり」の欄にだけ渡す */
  endAfter?: string | undefined;
  now: Date;
  range?: DialRange;
}): ClockTime {
  const start = endAfter ? toMinutes(endAfter) : null;
  const before = previous ? toMinutes(previous) : null;
  const base =
    start !== null
      ? fromMinutes(start + DIAL_END_AFTER_MINUTES)
      : before !== null
        ? fromMinutes(before)
        : roundUpToStep(toClockTime(now));
  return clampTime(base, range);
}

/** 時のホイールに並べる 0〜23。範囲の外は `selectable: false`（灰色で止まる） */
export function hourOptions(range: DialRange = {}): { value: number; selectable: boolean }[] {
  const { low, high } = bounds(range);
  return Array.from({ length: 24 }, (_, hour) => ({
    value: hour,
    selectable:
      hour * MINUTES_PER_HOUR + MINUTES_PER_HOUR - 1 >= low && hour * MINUTES_PER_HOUR <= high,
  }));
}

/**
 * 分のホイールに並べる分。ふだんは5分きざみ。
 * 5分きざみでない保存済みの値（19:07）は、そのまま並べる。`fine` なら1分きざみ
 */
export function minuteOptions(
  time: ClockTime,
  { fine = false, range = {} }: { fine?: boolean; range?: DialRange } = {},
): { value: number; selectable: boolean }[] {
  const hour = Math.floor((toMinutes(time) ?? 0) / MINUTES_PER_HOUR);
  const current = (toMinutes(time) ?? 0) % MINUTES_PER_HOUR;
  const step = fine ? DIAL_FINE_STEP : DIAL_MINUTE_STEP;
  const values = new Set<number>();
  for (let minute = 0; minute < MINUTES_PER_HOUR; minute += step) values.add(minute);
  if (toMinutes(time) !== null) values.add(current);
  return [...values]
    .sort((a, b) => a - b)
    .map((minute) => ({
      value: minute,
      selectable: isTimeSelectable(fromMinutes(hour * MINUTES_PER_HOUR + minute), range),
    }));
}
