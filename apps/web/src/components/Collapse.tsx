import type { ReactNode } from 'react';
import { MOTION_MS, motionMs } from '../lib/motion.ts';
import { useExitTransition } from '../lib/useExitTransition.ts';

/**
 * 高さがなめらかに伸び縮みする開閉。`grid-template-rows` を 0fr → 1fr に変えるので、
 * iPhone の Safari でも動く。閉じる動きが終わるまで、中身は残る
 */
export function Collapse({
  open,
  className,
  children,
}: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { mounted, shown } = useExitTransition(open, motionMs(MOTION_MS.slow));
  if (!mounted) return null;
  const classes = ['collapse', shown && 'is-open', className].filter(Boolean).join(' ');
  return (
    <div className={classes} inert={!shown}>
      <div className="collapse-inner">{children}</div>
    </div>
  );
}
