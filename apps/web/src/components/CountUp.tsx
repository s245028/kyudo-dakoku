import { useCountUp } from '../lib/useCountUp.ts';

/** 最初に表示したときだけ、0 から数が増える数字。`format` で表示の形（小数や % など）にする */
export function CountUp({
  value,
  format = (n) => String(Math.round(n)),
}: {
  value: number;
  format?: (value: number) => string;
}) {
  return <>{format(useCountUp(value))}</>;
}
