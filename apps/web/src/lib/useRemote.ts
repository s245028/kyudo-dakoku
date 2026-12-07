import { useCallback, useEffect, useState } from 'react';
import { messageOf } from './api.ts';
import { createLatestOnly } from './latestOnly.ts';

/** 画面を開いたときに読み込む値。`load` は同じ関数を渡し続けること。 */
export function useRemote<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** 読み直しが重なったとき、最後に始めたものの結果だけを表示に使う */
  const [requests] = useState(createLatestOnly);

  const reload = useCallback(async () => {
    const isLatest = requests.begin();
    try {
      const next = await load();
      if (!isLatest()) return;
      setData(next);
      setError(null);
    } catch (cause) {
      if (isLatest()) setError(messageOf(cause));
    }
  }, [load, requests]);

  useEffect(() => {
    const isLatest = requests.begin();
    load().then(
      (next) => {
        if (isLatest()) setData(next);
      },
      (cause: unknown) => {
        if (isLatest()) setError(messageOf(cause));
      },
    );
    return () => requests.cancel();
  }, [load, requests]);

  return { data, error, reload, setData };
}
