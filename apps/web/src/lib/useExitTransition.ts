import { useEffect, useState } from 'react';

/**
 * 出る・消えるときの動きのために、要素を動きが終わるまで残す。
 * `mounted` が true の間は要素を出し、`shown` が true になると「出た状態」のクラスをつける。
 * 開くときは1コマ待ってから `shown` にするので、閉じた状態から動いて見える
 */
export function useExitTransition(open: boolean, durationMs: number) {
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(false);
  // 開いたら、すぐ要素を出す（描画の中で状態をそろえる）
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open) {
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setEntered(true));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    const timer = setTimeout(() => {
      setMounted(false);
      setEntered(false);
    }, durationMs);
    return () => clearTimeout(timer);
  }, [open, durationMs]);

  return { mounted, shown: open && entered };
}
