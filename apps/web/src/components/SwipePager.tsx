import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { MOTION_MS, motionMs, reducedMotion } from '../lib/motion.ts';
import {
  bandDragTransform,
  bandSettleTransform,
  bandStartTransform,
  blockedByHorizontalScroll,
  decideAxis,
  dragOffset,
  isSwipeIgnored,
  overlayIsOpen,
  releaseDecision,
  startsAtEdge,
  type SwipeAxis,
} from '../lib/swipe.ts';

/** 切り替えのあと、親が面を変えるのを待つ時間（ミリ秒） */
const STEP_WAIT_MS = 300;
/** 押して切り替えるとき、帯で動かすのは隣の面（1つ）まで。それより離れたら動かさない */
const DAY_OR_MONTH_STEP = 1;

type Gesture = {
  x: number;
  y: number;
  at: number;
  target: EventTarget | null;
  axis: SwipeAxis;
  dx: number;
};

/**
 * 左右にスワイプして、中の面を切り替える。いちばん内側の切り替えにだけ使う（外側は押して切り替える）。
 * 指に合わせて中身が横に動き、離すと今の面が抜けて、次の面が入る。押して切り替えたときも、同じ向きにスライドする。
 * 最初・最後の面では進まず、指の動きの 1/3 だけ動いて戻る。「視差効果を減らす」では、スライドせずすぐ切り替える。
 * `index` は面の順番を表す数（日付なら日の通し番号など。大小で、入る向きを決める）。
 * ブラウザの戻る操作の端・横にスクロールできる部品の中・入力欄・`data-no-swipe`・シートが開いている間は、動かさない。
 * PC は、面の中にフォーカスがあるとき ← → キーで切り替える。
 *
 * `renderFace` を渡すと、前・今・次の3枚を横に並べた帯にして、指に合わせて隣の面が見える。
 * 離したら隣の位置まで動かし切ってから `onStep` を呼び、中身が入れ替わったら基準に戻す（見た目は変わらない）。
 * 隣の面は、押す・Tab・読み上げが届かない（`inert`）。「軽く」以上（lite-reduce）では、すぐ切り替え、隣は描かない
 */
export function SwipePager({
  index,
  canPrev,
  canNext,
  onStep,
  enabled = true,
  entry = 'slide',
  className,
  renderFace,
  overlay,
  neighbors = 'always',
  children,
}: {
  index: number;
  canPrev: boolean;
  canNext: boolean;
  /** -1 は前の面、1 は次の面 */
  onStep: (step: -1 | 1) => void;
  enabled?: boolean;
  /** 面が変わったときの入り方。slide はここでスライドさせる。none は、中身が自分で動かすとき（抜けるところだけ動かし、入るときは位置を戻すだけ） */
  entry?: 'slide' | 'none';
  className?: string;
  /** 前（-1）・今（0）・次（1）の面を描く。渡すと、3枚の帯になる */
  renderFace?: (offset: -1 | 0 | 1) => ReactNode;
  /** 帯の手前に固定して、動かさないもの（矢印）。面の見出しの行に重ねる */
  overlay?: ReactNode;
  /** 隣の面を描く時機。always は今の面と一緒に、onDrag は指が動き始めてから（重い面向け） */
  neighbors?: 'always' | 'onDrag';
  children?: ReactNode;
}) {
  const band = renderFace !== undefined;
  /** 指が動いている間（onDrag の面の、隣を描く合図） */
  const [moving, setMoving] = useState(false);
  const fromGesture = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const live = useRef({ canPrev, canNext, onStep, enabled, index, band });
  const gesture = useRef<Gesture | null>(null);
  const settle = useRef<number | undefined>(undefined);
  const shownIndex = useRef<number | null>(null);

  useEffect(() => {
    live.current = { canPrev, canNext, onStep, enabled, index, band };
  });

  // 面が変わったら、基準の位置に戻す（帯なら、見た目は変わらない）。
  // 押して切り替えたときは、これまでの面がいる側から、変わった向きへ動かす
  useLayoutEffect(() => {
    const el = face.current;
    const before = shownIndex.current;
    shownIndex.current = index;
    if (!el || before === null || before === index) return;
    const byGesture = fromGesture.current;
    fromGesture.current = false;
    window.clearTimeout(settle.current);
    setMoving(false);
    const animate = !byGesture && entry !== 'none' && !reducedMotion();
    el.classList.add('is-held');
    if (band) {
      el.style.transform =
        animate && Math.abs(index - before) <= DAY_OR_MONTH_STEP
          ? bandStartTransform(index - before)
          : '';
    } else {
      el.style.transform = animate ? `translateX(${index > before ? 100 : -100}%)` : '';
    }
    void el.getBoundingClientRect();
    el.classList.remove('is-held');
    el.style.transform = '';
    // 面が長く、先頭が画面の外にあるときは、先頭を見せる
    if (band && root.current && root.current.getBoundingClientRect().top < 0) {
      root.current.scrollIntoView({ block: 'start' });
    }
  }, [index, entry, band]);

  useEffect(() => {
    const area = root.current;
    const el = face.current;
    if (!area || !el) return;

    const rest = () => {
      el.classList.remove('is-held');
      el.style.transform = '';
      setMoving(false);
    };
    const onStart = (event: TouchEvent) => {
      const state = live.current;
      const touch = event.touches[0];
      gesture.current = null;
      if (!state.enabled || event.touches.length !== 1 || !touch) return;
      if (startsAtEdge(touch.clientX, document.documentElement.clientWidth)) return;
      if (isSwipeIgnored(event.target) || overlayIsOpen()) return;
      window.clearTimeout(settle.current);
      gesture.current = {
        x: touch.clientX,
        y: touch.clientY,
        at: event.timeStamp,
        target: event.target,
        axis: 'none',
        dx: 0,
      };
    };
    const onMove = (event: TouchEvent) => {
      const g = gesture.current;
      const touch = event.touches[0];
      if (!g || !touch) return;
      if (event.touches.length > 1) {
        gesture.current = null;
        rest();
        return;
      }
      const dx = touch.clientX - g.x;
      if (g.axis === 'none') {
        g.axis = decideAxis(dx, touch.clientY - g.y);
        if (g.axis === 'vertical') {
          gesture.current = null;
          return;
        }
        if (g.axis === 'horizontal' && blockedByHorizontalScroll(g.target, area, dx)) {
          gesture.current = null;
          return;
        }
      }
      if (g.axis !== 'horizontal') return;
      g.dx = dx;
      if (reducedMotion()) return;
      const state = live.current;
      setMoving(true);
      el.classList.add('is-held');
      const offset = dragOffset(dx, state.canPrev, state.canNext);
      el.style.transform = state.band ? bandDragTransform(offset) : `translateX(${offset}px)`;
    };
    const onEnd = (event: TouchEvent) => {
      const g = gesture.current;
      gesture.current = null;
      if (!g || g.axis !== 'horizontal') return;
      const state = live.current;
      const decision = releaseDecision({
        dx: g.dx,
        elapsedMs: event.timeStamp - g.at,
        width: area.clientWidth,
        canPrev: state.canPrev,
        canNext: state.canNext,
      });
      el.classList.remove('is-held');
      if (decision === 'stay') {
        el.style.transform = '';
        settle.current = window.setTimeout(() => setMoving(false), motionMs(MOTION_MS.slow));
        return;
      }
      const step = decision === 'next' ? 1 : -1;
      if (reducedMotion()) {
        fromGesture.current = true;
        state.onStep(step);
        return;
      }
      // 隣の面が見える所まで動かし切ってから、切り替える（入れ替わったら、基準に戻す）
      el.style.transform = state.band
        ? bandSettleTransform(step)
        : `translateX(${step === 1 ? -100 : 100}%)`;
      settle.current = window.setTimeout(() => {
        const before = live.current.index;
        fromGesture.current = true;
        state.onStep(step);
        // 親が面を変えなかったときは、元の位置に戻す
        settle.current = window.setTimeout(() => {
          if (live.current.index === before) {
            fromGesture.current = false;
            rest();
          }
        }, STEP_WAIT_MS);
      }, motionMs(MOTION_MS.slow));
    };
    const onCancel = () => {
      gesture.current = null;
      rest();
    };
    area.addEventListener('touchstart', onStart, { passive: true });
    area.addEventListener('touchmove', onMove, { passive: true });
    area.addEventListener('touchend', onEnd, { passive: true });
    area.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      window.clearTimeout(settle.current);
      area.removeEventListener('touchstart', onStart);
      area.removeEventListener('touchmove', onMove);
      area.removeEventListener('touchend', onEnd);
      area.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!enabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (isSwipeIgnored(event.target) || overlayIsOpen()) return;
    if (event.key === 'ArrowLeft' && canPrev) onStep(-1);
    else if (event.key === 'ArrowRight' && canNext) onStep(1);
    else return;
    event.preventDefault();
  };

  // 隣の面を描くか。「軽く」以上では描かない。onDrag は、指が動き始めてから
  const drawSides = band && !reducedMotion() && (neighbors === 'always' || moving);

  return (
    <div
      ref={root}
      className={className ? `swipe-pager ${className}` : 'swipe-pager'}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {band ? (
        <div ref={face} className="swipe-band">
          <div className="swipe-slot swipe-slot-side" inert aria-hidden="true">
            {drawSides && canPrev ? renderFace(-1) : null}
          </div>
          <div className="swipe-slot">{renderFace(0)}</div>
          <div className="swipe-slot swipe-slot-side" inert aria-hidden="true">
            {drawSides && canNext ? renderFace(1) : null}
          </div>
        </div>
      ) : (
        <div ref={face} className="swipe-face">
          {children}
        </div>
      )}
      {overlay}
    </div>
  );
}
