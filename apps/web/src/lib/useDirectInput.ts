import { useSyncExternalStore } from 'react';

/** PC（マウスなど細かい操作ができ、幅が広い）。時刻は、キーボードで直接入れられるようにする */
const DIRECT_INPUT_QUERY = '(pointer: fine) and (min-width: 900px)';

const subscribe = (listener: () => void) => {
  const query = matchMedia(DIRECT_INPUT_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

export const useDirectInput = (): boolean =>
  useSyncExternalStore(subscribe, () => matchMedia(DIRECT_INPUT_QUERY).matches);
