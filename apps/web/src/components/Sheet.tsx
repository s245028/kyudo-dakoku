import { useEffect, type ReactNode } from 'react';
import { MOTION_MS, motionMs } from '../lib/motion.ts';
import { useExitTransition } from '../lib/useExitTransition.ts';

/**
 * 下からスライドして出るシート。出るのと同じ速さで、後ろの背景が暗くなり、閉じるときは明るくなる。
 * 外側・上の棒・Esc で `onClose` を呼ぶ。閉じる動きが終わるまで、要素は残る
 */
export function Sheet({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean;
  /** 読み上げる名前 */
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { mounted, shown } = useExitTransition(open, motionMs(MOTION_MS.sheet));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!mounted) return null;
  return (
    <div className={shown ? 'sheet-backdrop is-open' : 'sheet-backdrop'} onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="sheet-handle" aria-label="閉じる" onClick={onClose} />
        {children}
      </div>
    </div>
  );
}
