import { useEffect, useState } from 'react';
import { MOTION_MS } from './motion.ts';

/** 演出を出しておく長さ。チェックを描く時間と、見せておく時間 */
const SHOWN_MS = MOTION_MS.reward * 2.5;

/** 自分の罰の残りが、1個以上から 0 になった瞬間から、少しの間だけ true を返す（開き直しでは出さない） */
export function usePenaltyCleared(remaining: number): boolean {
  const [previous, setPrevious] = useState(remaining);
  const [cleared, setCleared] = useState(false);
  if (remaining !== previous) {
    setPrevious(remaining);
    if (previous > 0 && remaining === 0) setCleared(true);
  }

  useEffect(() => {
    if (!cleared) return;
    const timer = setTimeout(() => setCleared(false), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [cleared]);

  return cleared;
}
