import { useSyncExternalStore } from 'react';

/** PC の幅（この幅以上では、画面を左右に並べる） */
const WIDE_QUERY = '(min-width: 900px)';

const subscribe = (listener: () => void) => {
  const query = matchMedia(WIDE_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

/** 幅が PC の広さか */
export const useWideScreen = (): boolean =>
  useSyncExternalStore(subscribe, () => matchMedia(WIDE_QUERY).matches);
