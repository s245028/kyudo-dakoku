// 指で押すボタンを、click に頼らず、指が触れた場所で決める。
// iOS Safari は、短い間隔で近い場所を2回タップすると「ダブルタップ」と見て、
// 2回目の click を、1回目に触れたボタンへ出し直すことがある。続けて打つマスが、前のマスを押したことになってしまう。
// 指（タッチ・ペン）は、同じボタンの上で押して離したときに1回だけ押し、そのあとに来る click は捨てる。
// マウスとキーボード（Enter・Space）は、今までどおり click で押す
import { useEffect, useState } from 'react';

/** 指で押したあとの click を捨てる、待つ長さ（ミリ秒）。来なかったときに、あとのキー操作を捨てないため */
export const TAP_CLICK_WINDOW_MS = 1000;

type PointerLike = { pointerId: number; pointerType: string };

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
  let down: { pointerId: number; key: string } | null = null;
  const swallow = new Map<string, number>();

  const handlers = (key: string): TapHandlers => ({
    onPointerDown: (event) => {
      down = event.pointerType === 'mouse' ? null : { pointerId: event.pointerId, key };
    },
    onPointerUp: (event) => {
      const started = down;
      down = null;
      if (!started || started.pointerId !== event.pointerId || started.key !== key) return;
      swallow.set(key, now());
      press(key);
    },
    // 指が動いてスクロールになったときは、押さない
    onPointerCancel: () => {
      down = null;
    },
    onClick: () => {
      const at = swallow.get(key);
      swallow.delete(key);
      if (at !== undefined && now() - at <= TAP_CLICK_WINDOW_MS) return;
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
