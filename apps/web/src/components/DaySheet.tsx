import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { settleSnap } from '../lib/daySheet.ts';
import { MOTION_MS, motionMs } from '../lib/motion.ts';
import { useExitTransition } from '../lib/useExitTransition.ts';

/** 半分のときの高さの上限（px）と、画面に対する割合。中身が少なければ、中身の高さまで */
const HALF_MAX_PX = 420;
const HALF_RATIO = 0.48;
/** 大きくのときの高さ（画面に対する割合）。ふつうの `Sheet` の 85dvh に合わせる */
const FULL_RATIO = 0.85;
/** これだけ動くまでは、タップとみなす（px） */
const DRAG_SLOP_PX = 6;
/** 速さを測る、直近の時間（ms） */
const VELOCITY_WINDOW_MS = 120;

type Point = { y: number; t: number };

/**
 * 押した日の中身を出す、下からのシート。ふつうの `Sheet` とちがい、後ろを暗くせず、後ろの操作も止めない
 * （シートを出したまま、別の日を押したり、月をスワイプしたりできる）。
 * 高さは「半分」と「大きく」の2段。取っ手と見出しの行を引いて動かし、下へ引くと閉じる。
 * 外側（カレンダーのマス `data-day-cell` 以外）・✕・取っ手・Esc で `onClose` を呼ぶ。
 *
 * `body` の直下に出す。スワイプの帯（`transform` がついた要素）や `.app-main` の中に描くと、
 * `position: fixed` が画面でなく帯を基準にして、ページの下の端に出て下のタブに隠れるため（「壊れた」シートと同じ問題）。
 * `.sheet-backdrop` のクラスは使わない（`lib/swipe.ts` の `overlayIsOpen()` が、月のスワイプを止めてしまう）
 */
export function DaySheet({
  open,
  label,
  title,
  actions,
  onClose,
  children,
}: {
  open: boolean;
  /** 読み上げる名前（日付） */
  label: string;
  /** 見出しの左（日付・今日・集合の区分） */
  title: ReactNode;
  /** 見出しの右（「＋予定」など）。✕ はこの右に自動で付く */
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { mounted, shown } = useExitTransition(open, motionMs(MOTION_MS.sheet));
  const [full, setFull] = useState(false);
  // 閉じたら、次は半分から（描画の中で状態をそろえる）
  if (!open && full) setFull(false);
  const [dragging, setDragging] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startH: number; points: Point[]; moved: boolean } | null>(
    null,
  );
  /** 取っ手を引いたあとの click（閉じる）を、引いただけなら無視する */
  const justDragged = useRef(false);
  const returnTo = useRef<Element | null>(null);

  const heights = () => {
    const viewport = window.innerHeight;
    const natural =
      (head.current?.offsetHeight ?? 0) +
      (body.current?.scrollHeight ?? 0) +
      (sheet.current ? parseFloat(getComputedStyle(sheet.current).paddingBottom) || 0 : 0);
    const fullPx = Math.round(viewport * FULL_RATIO);
    const halfPx = Math.min(Math.round(viewport * HALF_RATIO), HALF_MAX_PX, natural, fullPx);
    return { half: halfPx, full: fullPx };
  };

  const setDragHeight = (px: number | null) => {
    const el = sheet.current;
    if (!el) return;
    if (px === null) el.style.removeProperty('--day-sheet-drag-h');
    else el.style.setProperty('--day-sheet-drag-h', `${px}px`);
  };

  const beginDrag = (y: number) => {
    const el = sheet.current;
    if (!el) return;
    drag.current = {
      startY: y,
      startH: el.getBoundingClientRect().height,
      points: [{ y, t: performance.now() }],
      moved: false,
    };
  };

  const moveDrag = (y: number) => {
    const current = drag.current;
    if (!current) return;
    const dy = y - current.startY;
    if (!current.moved && Math.abs(dy) < DRAG_SLOP_PX) return;
    current.moved = true;
    const now = performance.now();
    current.points.push({ y, t: now });
    while (current.points.length > 2 && now - (current.points[0]?.t ?? now) > VELOCITY_WINDOW_MS) {
      current.points.shift();
    }
    const { full: fullPx } = heights();
    let next = current.startH - dy;
    // 大きくより上は、指の動きの 1/3 だけ動く
    if (next > fullPx) next = fullPx + (next - fullPx) / 3;
    setDragHeight(Math.max(0, next));
    setDragging(true);
  };

  const endDrag = (y: number) => {
    const current = drag.current;
    drag.current = null;
    if (!current?.moved) return;
    justDragged.current = true;
    window.setTimeout(() => {
      justDragged.current = false;
    }, 0);
    const first = current.points[0];
    const now = performance.now();
    const elapsed = first ? Math.max(1, now - first.t) : 1;
    const velocity = first ? (y - first.y) / elapsed : 0;
    const result = settleSnap({
      height: current.startH,
      dy: y - current.startY,
      velocity,
      snaps: heights(),
    });
    setDragging(false);
    setDragHeight(null);
    if (result === 'close') onClose();
    else setFull(result === 'full');
  };

  // 取っ手・見出しの行：指（ペン・マウス）で引く
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as Node;
    // 「＋予定」から開いたシートは React の木ではここの中だが、画面では別の場所にある。そこでの操作は引かない
    if (!event.currentTarget.contains(target)) return;
    if ((target as Element).closest('.day-sheet-actions')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    beginDrag(event.clientY);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => moveDrag(event.clientY);
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => endDrag(event.clientY);
  const onPointerCancel = () => {
    drag.current = null;
    setDragging(false);
    setDragHeight(null);
  };

  // 中身：一番上で下へ引く／半分のとき上へ引く、と、シートを動かす（中身のスクロールとぶつからないよう、touch で受ける）
  useEffect(() => {
    const el = body.current;
    if (!mounted || !el) return;
    let startY = 0;
    let active = false;
    const onStart = (event: TouchEvent) => {
      startY = event.touches[0]?.clientY ?? 0;
      active = false;
    };
    const onMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY ?? 0;
      if (!active) {
        const dy = y - startY;
        const pullDown = dy > DRAG_SLOP_PX && el.scrollTop <= 0;
        const pullUp = dy < -DRAG_SLOP_PX && !full;
        if (!pullDown && !pullUp) return;
        active = true;
        beginDrag(startY);
      }
      event.preventDefault();
      moveDrag(y);
    };
    const onEnd = (event: TouchEvent) => {
      if (!active) return;
      active = false;
      endDrag(event.changedTouches[0]?.clientY ?? startY);
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
    // beginDrag・moveDrag・endDrag は refs だけを見るので、毎回つけ直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, full]);

  // Esc で閉じる
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 外を押したら閉じる。ただし、カレンダーのマス（別の日に替える）と、上に開いたシート（足す・直す）は除く
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (sheet.current?.contains(target)) return;
      if (target.closest('[data-day-cell]')) return;
      if (document.querySelector('.sheet-backdrop')) return;
      onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open, onClose]);

  // 開いたら見出しへ、閉じたら押したマスへフォーカスを戻す
  useEffect(() => {
    if (open) {
      returnTo.current = document.activeElement;
      head.current?.focus({ preventScroll: true });
      return;
    }
    const target = returnTo.current;
    returnTo.current = null;
    if (target instanceof HTMLElement && document.contains(target)) {
      target.focus({ preventScroll: true });
    }
  }, [open]);

  // 日が替わったら、中身を上から見せる
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [label]);

  // 入力欄にフォーカスしたら、大きくする（キーボードで隠れないため）
  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    // 上に開いたシート（足す・直す）の入力欄は、ここでは扱わない
    if (!sheet.current?.contains(target)) return;
    if (target.matches('input, textarea, select, [contenteditable="true"]')) setFull(true);
  };

  // iPhone のキーボードが出たぶん、シートの下端を上げる
  useEffect(() => {
    const viewport = window.visualViewport;
    const el = sheet.current;
    if (!mounted || !viewport || !el) return;
    const update = () => {
      const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      el.style.setProperty('--day-sheet-keyboard', `${hidden}px`);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      el.style.removeProperty('--day-sheet-keyboard');
    };
  }, [mounted]);

  if (!mounted) return null;
  const classes = ['day-sheet', shown && 'is-open', full && 'is-full', dragging && 'is-dragging']
    .filter(Boolean)
    .join(' ');
  return createPortal(
    <div
      ref={sheet}
      className={classes}
      role="dialog"
      aria-modal="false"
      aria-label={label}
      onFocus={onFocus}
    >
      <div
        className="day-sheet-grip"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <button
          type="button"
          className="sheet-handle"
          aria-label="閉じる"
          onClick={() => {
            if (!justDragged.current) onClose();
          }}
        />
        <div ref={head} className="day-sheet-head" tabIndex={-1}>
          <div className="day-sheet-title">{title}</div>
          <div className="day-sheet-actions">
            {actions}
            <button type="button" className="day-sheet-close" aria-label="閉じる" onClick={onClose}>
              ✕
            </button>
          </div>
        </div>
      </div>
      <div ref={body} className="day-sheet-body">
        {children}
      </div>
    </div>,
    document.body,
  );
}
