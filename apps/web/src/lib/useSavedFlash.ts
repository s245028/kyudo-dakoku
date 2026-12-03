import { useCallback, useState } from 'react';
import { MOTION_MS } from './motion.ts';

/** 保存できた直後だけ、行を一瞬光らせる。`flashing` を行のクラスに使い、保存できたら `mark` を呼ぶ */
export function useSavedFlash(): { flashing: boolean; mark: () => void } {
  const [flashing, setFlashing] = useState(false);
  const mark = useCallback(() => {
    setFlashing(true);
    setTimeout(() => setFlashing(false), MOTION_MS.flash);
  }, []);
  return { flashing, mark };
}
