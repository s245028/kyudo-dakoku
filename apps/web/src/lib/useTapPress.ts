// 指で押すボタンを、click に頼らず、指が触れた場所で決める。
// iOS Safari は、短い間隔で近い場所を2回タップすると「ダブルタップ」と見て、
// 2回目の click を、1回目に触れたボタンへ出し直すことがある。続けて打つマスが、前のマスを押したことになってしまう。
// 指（タッチ・ペン）は、同じボタンの上で押して離したときに1回だけ押し、そのあと短い間に来る click は、どのボタンへ来ても捨てる。
// マウスとキーボード（Enter・Space）は、今までどおり click で押す
import { useEffect, useState } from 'react';

/** 指で押したあとの click を捨てる、待つ長さ（ミリ秒）。来なかったときに、あとのキー操作を捨てないため */
export const TAP_CLICK_WINDOW_MS = 1000;

/** これ以上動いたら、タップでなく、スクロールや払いとみなして押さない（px） */
export const TAP_MOVE_MAX_PX = 10;

type PointerLike = { pointerId: number; pointerType: string; clientX?: number; clientY?: number };

/** ボタンに付ける4つの操作 */
export type TapHandlers = {
  onPointerDown: (event: PointerLike) => void;
  onPointerUp: (event: PointerLike) => void;
  onPointerCancel: (event: PointerLike) => void;
  onClick: () => void;
};

/** 押し方の状態を持つ入れ物。画面に触れない（テストはこれを直接呼ぶ） */
export function createTapPress(initial: (key: string) => void, now: () => number = Date.now) {
  let press = initial;
  let down: { pointerId: number; key: string; x: number; y: number } | null = null;
  // 指で最後に押した時刻。そのあとの click は、どのボタンへ来ても捨てる（出し直しは前のボタンへ来るため）
  let lastTapAt: number | null = null;

  const handlers = (key: string): TapHandlers => ({
    onPointerDown: (event) => {
      down =
        event.pointerType === 'mouse'
          ? null
          : { pointerId: event.pointerId, key, x: event.clientX ?? 0, y: event.clientY ?? 0 };
    },
    onPointerUp: (event) => {
      const started = down;
      down = null;
      if (!started || started.pointerId !== event.pointerId || started.key !== key) return;
      // 指が動いていたら、スクロールのつもり。押さない
      const moved = Math.hypot((event.clientX ?? 0) - started.x, (event.clientY ?? 0) - started.y);
      if (moved > TAP_MOVE_MAX_PX) return;
      lastTapAt = now();
      press(key);
    },
    // 指が動いてスクロールになったときは、押さない
    onPointerCancel: () => {
      down = null;
    },
    onClick: () => {
      if (lastTapAt !== null && now() - lastTapAt <= TAP_CLICK_WINDOW_MS) return;
      press(key);
    },
  });
  /** 押したときの処理を、最新のものに差し替える */
  handlers.setPress = (next: (key: string) => void) => {
    press = next;
  };
  return handlers;
}

/** ボタンごとの操作を返す。`press` は、描き直すたびに最新のものに差し替える */
export function useTapPress(press: (key: string) => void) {
  const [tap] = useState(() => createTapPress(press));
  useEffect(() => {
    tap.setPress(press);
  });
  return tap;
}
