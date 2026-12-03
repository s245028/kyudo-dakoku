import type { ReactNode } from 'react';
import { MOTION_MS, motionMs } from '../lib/motion.ts';
import { useExitTransition } from '../lib/useExitTransition.ts';

/** 右から入ってきて、閉じるときは右へ抜ける全面の画面（設定など）。上の緑のバーも覆う */
export function SlideScreen({ open, children }: { open: boolean; children: ReactNode }) {
  const { mounted, shown } = useExitTransition(open, motionMs(MOTION_MS.sheet));
  if (!mounted) return null;
  return (
    <div className={shown ? 'slide-screen is-open' : 'slide-screen'} inert={!shown}>
      {children}
    </div>
  );
}
