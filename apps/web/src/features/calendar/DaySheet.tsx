import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** 開き閉じの長さ。`calendar.css` の `--sheet-duration` と同じにする */
const SLIDE_MS = 280;

/**
 * 下からスライドして出るシート。出るのと同じ速さで、後ろの背景が暗くなる。
 * 外側を押すか、上の棒か、Esc で閉じる（閉じるときも、下へ戻りながら背景が明るくなる）
 */
export function DaySheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const closing = useRef(false);

  // 閉じた状態を1コマ描いてから開くと、スライドして見える
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setOpen(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setOpen(false);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(onClose, reduced ? 0 : SLIDE_MS);
  }, [onClose]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <div className={open ? 'sheet-backdrop is-open' : 'sheet-backdrop'} onClick={close}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="sheet-handle" aria-label="閉じる" onClick={close} />
        <h2 className="sheet-title">
          {title}
          {subtitle && <span className="sheet-subtitle">{subtitle}</span>}
        </h2>
        {children}
      </div>
    </div>
  );
}
