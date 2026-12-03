// 動きの長さ（ミリ秒）。`styles/motion.css` の `--motion-*` と同じ値にする
export const MOTION_MS = {
  fast: 150,
  base: 200,
  slow: 250,
  sheet: 280,
  reward: 600,
  flash: 900,
} as const;

/** 端末の「視差効果を減らす」がオンか */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 動きが要らない人には 0 を返す。消える動きを待つ時間に使う */
export const motionMs = (ms: number): number => (prefersReducedMotion() ? 0 : ms);
