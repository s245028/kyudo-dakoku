import { useState } from 'react';

/**
 * 一覧に、はじめの読み込みのあとで増えた行の印を返す。最初に出た行は含めない。
 * `ids` が null の間（読み込み中）は何もしない
 */
export function useNewRows(ids: readonly string[] | null): ReadonlySet<string> {
  const [known, setKnown] = useState<ReadonlySet<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  if (ids) {
    if (known === null) {
      setKnown(new Set(ids));
    } else {
      const added = ids.filter((id) => !known.has(id));
      if (added.length > 0) {
        setKnown(new Set([...known, ...added]));
        setFresh(new Set([...fresh, ...added]));
      }
    }
  }
  return fresh;
}
