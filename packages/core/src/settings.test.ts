import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  isJudgedDate,
  judgeNotStartedMessage,
  judgeStartLabel,
} from './settings.ts';

describe('判定の対象の日', () => {
  it('始める日が空の間は、どの日も対象にしない', () => {
    expect(DEFAULT_SETTINGS.judgeStartDate).toBeNull();
    expect(isJudgedDate('2026-12-20', null)).toBe(false);
  });

  it('始める日の前日は対象外、当日と翌日からは対象', () => {
    expect(isJudgedDate('2026-12-19', '2026-12-20')).toBe(false);
    expect(isJudgedDate('2026-12-20', '2026-12-20')).toBe(true);
    expect(isJudgedDate('2026-12-21', '2026-12-20')).toBe(true);
  });
});

describe('判定を始める日の言い方', () => {
  it('日付なら「○月○日から」、空なら「まだ始まっていません」', () => {
    expect(judgeStartLabel('2026-12-05')).toBe('12月5日から');
    expect(judgeStartLabel(null)).toBe('まだ始まっていません');
    expect(judgeNotStartedMessage('2026-12-05')).toBe('出欠の判定は12月5日から始まります。');
    expect(judgeNotStartedMessage(null)).toBe('出欠の判定は、まだ始まっていません。');
  });
});
