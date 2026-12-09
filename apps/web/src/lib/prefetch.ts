// 月・日ごとの読み込みを覚えておく小さなキャッシュ。メモリだけ（画面を閉じたら捨てる）。
// スワイプで隣の面を見せるとき、今の面を出したら前後の分も裏で読んでおき、すぐ出せるようにする。
// キーは「読み込みの種類 + 部員 id + 月/日付」のように、読み込みを区別できる文字列にする
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { messageOf } from './api.ts';

type Entry = { data: unknown; error: string | null; loading: boolean; version: number };

/** 覚えておく数。古いものから捨てる */
export const PREFETCH_LIMIT = 24;

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const NONE: Entry = { data: undefined, error: null, loading: false, version: 0 };

function emit() {
  listeners.forEach((listener) => listener());
}

function touch(key: string, entry: Entry) {
  entries.delete(key);
  entries.set(key, entry);
  while (entries.size > PREFETCH_LIMIT) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/** 覚えてある値（なければ undefined） */
export function peek<T>(key: string): T | undefined {
  return entries.get(key)?.data as T | undefined;
}

/** まだ読んでいなければ、読み始める。読んだ値は覚えておく */
export async function prefetch<T>(key: string, load: () => Promise<T>): Promise<void> {
  const current = entries.get(key);
  if (current && (current.data !== undefined || current.loading)) return;
  touch(key, { ...(current ?? NONE), loading: true, version: (current?.version ?? 0) + 1 });
  emit();
  try {
    const data = await load();
    touch(key, {
      data,
      error: null,
      loading: false,
      version: (entries.get(key)?.version ?? 0) + 1,
    });
  } catch (cause) {
    touch(key, {
      data: undefined,
      error: messageOf(cause),
      loading: false,
      version: (entries.get(key)?.version ?? 0) + 1,
    });
  }
  emit();
}

/** 読み直す。新しい値が来るまで、前の値を出し続ける（画面がちらつかない） */
export async function refresh<T>(key: string, load: () => Promise<T>): Promise<void> {
  const current = entries.get(key);
  touch(key, { ...(current ?? NONE), loading: true, version: (current?.version ?? 0) + 1 });
  try {
    const data = await load();
    touch(key, {
      data,
      error: null,
      loading: false,
      version: (entries.get(key)?.version ?? 0) + 1,
    });
  } catch (cause) {
    touch(key, {
      data: entries.get(key)?.data,
      error: messageOf(cause),
      loading: false,
      version: (entries.get(key)?.version ?? 0) + 1,
    });
  }
  emit();
}

/** 保存した直後など、読み直さずに、手元の新しい値で置き換える */
export function store<T>(key: string, data: T): void {
  touch(key, { data, error: null, loading: false, version: (entries.get(key)?.version ?? 0) + 1 });
  emit();
}

/** 変更のあと、キーの頭が合うものを捨てる */
export function forget(prefix: string): void {
  for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key);
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type Prefetched<T> = {
  data: T | null;
  error: string | null;
  /** 読み直す（変更のあと） */
  reload: () => Promise<void>;
};

/**
 * キャッシュにある値を使う。なければ読み始める。
 * `load` は、キーが同じなら同じ読み込みを表すものにする。`enabled` が false のあいだは読まない（隣の面を、今の面のあとに読むため）
 */
export function usePrefetched<T>(
  key: string,
  load: () => Promise<T>,
  enabled = true,
): Prefetched<T> {
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  const entry = useSyncExternalStore(subscribe, () => entries.get(key) ?? NONE);
  useEffect(() => {
    if (enabled) void prefetch(key, () => latest.current());
  }, [key, enabled]);
  const reload = useCallback(() => refresh(key, () => latest.current()), [key]);
  return { data: (entry.data as T | undefined) ?? null, error: entry.error, reload };
}
