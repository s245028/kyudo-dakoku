import { useEffect, useRef, useState } from 'react';
import { MOTION_MS, prefersReducedMotion } from './motion.ts';

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/**
 * 最初に表示したときだけ、0 から目標の数まで数える。その後に数が変わっても、やり直さず今の数にする。
 * 動きが要らない人には、はじめから目標の数を返す
 */
export function useCountUp(target: number, durationMs: number = MOTION_MS.reward): number {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? target : 0));
  const played = useRef(false);

  useEffect(() => {
    let frame = 0;
    if (played.current || prefersReducedMotion() || target === 0) {
      frame = requestAnimationFrame(() => setShown(target));
      return () => cancelAnimationFrame(frame);
    }
    played.current = true;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      setShown(target * easeOut(progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return shown;
}
