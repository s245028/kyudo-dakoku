// 左右スワイプの判定。画面に触れない純粋な関数（DOM に触れる2つは最後に分けてある）

/** 横の操作と決めるのは、横の動きが縦の何倍を超えたとき */
export const SWIPE_AXIS_RATIO = 1.5;
/** これだけ動くまでは、縦か横かを決めない（px） */
export const SWIPE_SLOP_PX = 8;
/** 離したとき、画面幅のこの割合を超えていれば切り替える */
export const SWIPE_COMMIT_RATIO = 0.25;
/** 速い払い：この速さ（px/ms）以上で、この距離（px）以上動いたら切り替える */
export const SWIPE_FLICK_SPEED = 0.3;
export const SWIPE_FLICK_MIN_PX = 40;
/** 画面の左右の端からこの幅（px）は、ブラウザの戻る操作に譲る */
export const SWIPE_EDGE_PX = 20;
/** 端（最初・最後の面）では、指の動きのこの分の1だけ動いて戻る */
export const SWIPE_EDGE_RESIST = 3;

export type SwipeAxis = 'none' | 'horizontal' | 'vertical';
export type SwipeRelease = 'prev' | 'next' | 'stay';

/** 横に動いた量が縦の 1.5 倍を超えたら横、そうでなければ縦。少ししか動いていないうちは決めない */
export function decideAxis(dx: number, dy: number): SwipeAxis {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  if (Math.max(x, y) < SWIPE_SLOP_PX) return 'none';
  return x > y * SWIPE_AXIS_RATIO ? 'horizontal' : 'vertical';
}

/** 画面の左右の端から 20px 以内で始まった指か */
export function startsAtEdge(x: number, viewportWidth: number): boolean {
  return x <= SWIPE_EDGE_PX || x >= viewportWidth - SWIPE_EDGE_PX;
}

/** 動きに合わせて動かす量。進める面がない向きは、指の動きの 1/3 だけ */
export function dragOffset(dx: number, canPrev: boolean, canNext: boolean): number {
  const blocked = (dx > 0 && !canPrev) || (dx < 0 && !canNext);
  return blocked ? dx / SWIPE_EDGE_RESIST : dx;
}

/**
 * 指を離したときの判定。右へ動かしたら前の面（prev）、左へなら次の面（next）。
 * 幅の 25% 以上、または速い払い（0.3px/ms 以上・40px 以上）で切り替える。進める面がなければ元に戻る
 */
export function releaseDecision(input: {
  dx: number;
  elapsedMs: number;
  width: number;
  canPrev: boolean;
  canNext: boolean;
}): SwipeRelease {
  const { dx, elapsedMs, width, canPrev, canNext } = input;
  const distance = Math.abs(dx);
  const far = distance >= width * SWIPE_COMMIT_RATIO;
  const flick =
    distance >= SWIPE_FLICK_MIN_PX && elapsedMs > 0 && distance / elapsedMs >= SWIPE_FLICK_SPEED;
  if (!far && !flick) return 'stay';
  if (dx > 0) return canPrev ? 'prev' : 'stay';
  return canNext ? 'next' : 'stay';
}

/**
 * 3枚の帯（前・今・次）の位置。帯の幅は面の3枚ぶんなので、基準（今の面が見える所）は -100%（CSS の `.swipe-band`）。
 * 指に合わせて動かす量（px）を足す
 */
export const bandDragTransform = (offsetPx: number): string =>
  `translateX(calc(-100% + ${offsetPx}px))`;

/** 離したあと、隣の面が見える所まで動かし切った位置。次の面は左（-200%）、前の面は右（0%） */
export const bandSettleTransform = (step: -1 | 1): string =>
  step === 1 ? 'translateX(-200%)' : 'translateX(0%)';

/**
 * 押して切り替えたとき、帯を動かし始める位置。
 * 面が入れ替わった直後は、これまでの面が隣の位置（次へ進んだなら左）にいるので、そこから基準へ動かす
 */
export const bandStartTransform = (delta: number): string =>
  delta > 0 ? 'translateX(0%)' : 'translateX(-200%)';

/** 横にスクロールできる部品が、その向き（dx）に、まだスクロールできるか */
export function canScrollFurther(
  box: { scrollLeft: number; scrollWidth: number; clientWidth: number },
  dx: number,
): boolean {
  if (box.scrollWidth <= box.clientWidth + 1) return false;
  // 指を右へ動かす（dx > 0）と、中身は左（scrollLeft が減る向き）へ戻る
  return dx > 0 ? box.scrollLeft > 0 : box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
}

// ---- DOM に触れる判定 ----

/** 触れたとき、スワイプを始めない部品。入力欄・時間のダイヤル・ドラッグ中の部品など */
const IGNORED = 'input, select, textarea, [contenteditable], [data-no-swipe]';

export function isSwipeIgnored(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(IGNORED) !== null;
}

/** 触れた要素から上へたどって、その向きにまだ横スクロールできる部品があるか（表・カレンダーのはみ出しなど） */
export function blockedByHorizontalScroll(
  target: EventTarget | null,
  root: Element,
  dx: number,
): boolean {
  for (
    let el = target instanceof Element ? target : null;
    el && el !== root;
    el = el.parentElement
  ) {
    const overflowX = getComputedStyle(el).overflowX;
    if ((overflowX === 'auto' || overflowX === 'scroll') && canScrollFurther(el, dx)) return true;
  }
  return false;
}

/** 下から出るシート・役職メニュー・設定の画面が開いているあいだは、スワイプしない */
export function overlayIsOpen(doc: Document = document): boolean {
  return (
    doc.querySelector('.sheet-backdrop, .drawer-layer.is-open, .slide-screen.is-open') !== null
  );
}
