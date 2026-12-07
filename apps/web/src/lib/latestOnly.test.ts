import { describe, expect, it } from 'vitest';
import { createLatestOnly } from './latestOnly.ts';

describe('createLatestOnly', () => {
  it('始めたものが1つだけなら、最新として扱う', () => {
    const guard = createLatestOnly();
    const isLatest = guard.begin();
    expect(isLatest()).toBe(true);
  });

  it('あとから始めたものがあれば、先に始めたものは古い扱いになる', () => {
    const guard = createLatestOnly();
    const first = guard.begin();
    const second = guard.begin();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });

  it('先に始めたものが後から終わっても、最新の判定は変わらない', () => {
    const guard = createLatestOnly();
    const results: string[] = [];
    const first = guard.begin();
    const second = guard.begin();
    // 後から始めた方が先に終わり、そのあと古い方が終わる順番
    if (second()) results.push('second');
    if (first()) results.push('first');
    expect(results).toEqual(['second']);
  });

  it('cancel すると、走っているものはすべて古い扱いになる', () => {
    const guard = createLatestOnly();
    const isLatest = guard.begin();
    guard.cancel();
    expect(isLatest()).toBe(false);
  });
});
