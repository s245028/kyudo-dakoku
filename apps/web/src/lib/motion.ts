// 動きの長さ（ミリ秒）。`styles/motion.css` の `--motion-*` と同じ値にする
export const MOTION_MS = {
  fast: 150,
  base: 200,
  slow: 250,
  sheet: 280,
  reward: 600,
  flash: 900,
} as const;

const hasRoot = (): boolean => typeof document !== 'undefined';

/**
 * 動きを「軽く」相当に減らすか。端末の「視差効果を減らす」がオンのときと、
 * 設定で「軽く」以上を選んだときに true（`lib/liteMode.ts` が `<html>` に付けるクラス）
 */
export function reducedMotion(): boolean {
  return hasRoot() && document.documentElement.classList.contains('lite-reduce');
}

/**
 * 数え上げ・グラフが伸びる・跳ねる・揺れる・点滅をやめるか。
 * 設定で「少し軽く」以上を選んだとき、または端末の「視差効果を減らす」がオンのときに true
 */
export function calmMotion(): boolean {
  return hasRoot() && document.documentElement.classList.contains('lite-calm');
}

/** 動きが要らない人には 0 を返す。消える動きを待つ時間に使う */
export const motionMs = (ms: number): number => (reducedMotion() ? 0 : ms);
