import { afterEach, describe, expect, it, vi } from 'vitest';
import { forget, peek, PREFETCH_LIMIT, prefetch, refresh } from './prefetch.ts';

afterEach(() => forget(''));

describe('prefetch', () => {
  it('読んだ値を覚え、同じキーは読み直さない', async () => {
    const load = vi.fn().mockResolvedValue('a');
    await prefetch('m|1', load);
    await prefetch('m|1', load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(peek('m|1')).toBe('a');
  });

  it('読み込み中に同じキーを頼まれても、1回だけ読む', async () => {
    const load = vi.fn().mockResolvedValue('a');
    await Promise.all([prefetch('m|2', load), prefetch('m|2', load)]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('refresh は、新しい値が来るまで前の値を残す', async () => {
    await prefetch('m|3', () => Promise.resolve('old'));
    const pending = refresh('m|3', () => Promise.resolve('new'));
    expect(peek('m|3')).toBe('old');
    await pending;
    expect(peek('m|3')).toBe('new');
  });

  it('forget は、キーの頭が合うものを捨てる', async () => {
    await prefetch('m|4', () => Promise.resolve(1));
    await prefetch('n|4', () => Promise.resolve(2));
    forget('m|');
    expect(peek('m|4')).toBeUndefined();
    expect(peek('n|4')).toBe(2);
  });

  it('読み込みに失敗しても値は入らず、あとで読み直せる', async () => {
    await prefetch('m|5', () => Promise.reject(new Error('x')));
    expect(peek('m|5')).toBeUndefined();
    await prefetch('m|5', () => Promise.resolve('ok'));
    expect(peek('m|5')).toBe('ok');
  });

  it('覚える数に上限がある（古いものから捨てる）', async () => {
    for (let i = 0; i < PREFETCH_LIMIT + 3; i += 1)
      await prefetch(`k|${i}`, () => Promise.resolve(i));
    expect(peek('k|0')).toBeUndefined();
    expect(peek(`k|${PREFETCH_LIMIT + 2}`)).toBe(PREFETCH_LIMIT + 2);
  });
});
