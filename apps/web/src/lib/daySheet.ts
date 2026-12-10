// 出欠カレンダーで、押した日の中身を出す「下からのシート」の判定。画面に触れない純粋な関数

/** 指を離したとき、この速さ（px/ms）以上なら「払い」とみなして、1段だけ動かす */
export const SHEET_FLICK_SPEED = 0.5;

/** シートの段。閉じる・半分・大きく */
export type SheetSnap = 'close' | 'half' | 'full';

const STEPS: SheetSnap[] = ['close', 'half', 'full'];

/**
 * 指を離したとき、どの段に止めるか。
 * - `height`：引き始めたときのシートの高さ（px）、`dy`：指の動き（下が正）、`velocity`：離す直前の速さ（px/ms、下が正）
 * - `snaps`：半分・大きくのときの高さ（px）
 * 速く払ったら、払った向きに1段。ゆっくりなら、離した位置に近い段（閉じる＝高さ0）。
 * 引き始めの段からの1段だけで、2段は飛ばさない
 */
export function settleSnap(input: {
  height: number;
  dy: number;
  velocity: number;
  snaps: { half: number; full: number };
}): SheetSnap {
  const { height, dy, velocity, snaps } = input;
  const heights = [0, snaps.half, snaps.full];
  // 引き始めに近い段
  const startIndex = nearestIndex(height, heights);
  if (Math.abs(velocity) >= SHEET_FLICK_SPEED && velocity !== 0) {
    const step = velocity > 0 ? -1 : 1;
    const index = Math.min(2, Math.max(0, startIndex + step));
    return STEPS[index] ?? 'half';
  }
  const released = height - dy;
  const index = nearestIndex(released, heights);
  // 1回の操作で飛ばせるのは、1段まで
  const bounded = Math.min(startIndex + 1, Math.max(startIndex - 1, index));
  return STEPS[bounded] ?? 'half';
}

function nearestIndex(value: number, heights: readonly number[]): number {
  let best = 0;
  heights.forEach((candidate, index) => {
    if (Math.abs(candidate - value) < Math.abs((heights[best] ?? 0) - value)) best = index;
  });
  return best;
}

/** シートの開き閉じと、選んでいる日 */
export type DaySheetState = { open: boolean; date: string | null };

/**
 * マスを押したとき。閉じていれば、その日で開く。開いていて別の日なら、閉じずに日だけ替える。
 * 開いていて同じ日なら閉じる（選んだ日は残す）
 */
export function pressDay(state: DaySheetState, date: string): DaySheetState {
  if (!state.open) return { open: true, date };
  if (state.date === date) return { open: false, date };
  return { open: true, date };
}
