import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { MOTION_MS, motionMs, prefersReducedMotion } from '../lib/motion.ts';
import {
  blockedByHorizontalScroll,
  decideAxis,
  dragOffset,
  isSwipeIgnored,
  overlayIsOpen,
  releaseDecision,
  startsAtEdge,
  type SwipeAxis,
} from '../lib/swipe.ts';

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
 * PC は、面の中にフォーカスがあるとき ← → キーで切り替える
 */
export function SwipePager({
  index,
  canPrev,
  canNext,
  onStep,
  enabled = true,
  entry = 'slide',
  className,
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
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const live = useRef({ canPrev, canNext, onStep, enabled, index });
  const gesture = useRef<Gesture | null>(null);
  const settle = useRef<number | undefined>(undefined);
  const shownIndex = useRef<number | null>(null);

  useEffect(() => {
    live.current = { canPrev, canNext, onStep, enabled, index };
  });

  // 面が変わったら、変わった向きから入る（押して切り替えたときも、スワイプで抜けたあとも同じ）
  useLayoutEffect(() => {
    const el = face.current;
    const before = shownIndex.current;
    shownIndex.current = index;
    if (!el || before === null || before === index) return;
    if (entry === 'none' || prefersReducedMotion()) {
      el.classList.add('is-held');
      el.style.transform = '';
      void el.getBoundingClientRect();
      el.classList.remove('is-held');
      return;
    }
    const from = index > before ? 100 : -100;
    window.clearTimeout(settle.current);
    el.classList.add('is-held');
    el.style.transform = `translateX(${from}%)`;
    void el.getBoundingClientRect();
    el.classList.remove('is-held');
    el.style.transform = '';
  }, [index, entry]);

  useEffect(() => {
    const area = root.current;
    const el = face.current;
    if (!area || !el) return;

    const rest = () => {
      el.classList.remove('is-held');
      el.style.transform = '';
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
      if (prefersReducedMotion()) return;
      const state = live.current;
      el.classList.add('is-held');
      el.style.transform = `translateX(${dragOffset(dx, state.canPrev, state.canNext)}px)`;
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
        return;
      }
      const step = decision === 'next' ? 1 : -1;
      if (prefersReducedMotion()) {
        state.onStep(step);
        return;
      }
      // 今の面が抜けてから、次の面へ（次の面は、面が変わったときに入ってくる）
      el.style.transform = `translateX(${step === 1 ? -100 : 100}%)`;
      settle.current = window.setTimeout(() => {
        const before = live.current.index;
        state.onStep(step);
        // 親が面を変えなかったときは、元の位置に戻す
        settle.current = window.setTimeout(() => {
          if (live.current.index === before) rest();
        }, 300);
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

  return (
    <div
      ref={root}
      className={className ? `swipe-pager ${className}` : 'swipe-pager'}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div ref={face} className="swipe-face">
        {children}
      </div>
    </div>
  );
}
