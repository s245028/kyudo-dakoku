import { afterEach, describe, expect, it } from 'vitest';
import { forgetSelections, SELECTIONS_KEY } from './clubTachiQueries.ts';
import { forget, peek, prefetch } from './prefetch.ts';

afterEach(() => forget(''));

describe('選考のキャッシュ', () => {
  it('保存・削除のあと forgetSelections で古い選考を捨てると、次は新しい選考を読む', async () => {
    await prefetch(SELECTIONS_KEY, () => Promise.resolve(['大会なし']));
    // 保存しても、捨てなければ古いまま
    await prefetch(SELECTIONS_KEY, () => Promise.resolve(['大会あり']));
    expect(peek(SELECTIONS_KEY)).toEqual(['大会なし']);
    forgetSelections();
    expect(peek(SELECTIONS_KEY)).toBeUndefined();
    await prefetch(SELECTIONS_KEY, () => Promise.resolve(['大会あり']));
    expect(peek(SELECTIONS_KEY)).toEqual(['大会あり']);
  });
});
