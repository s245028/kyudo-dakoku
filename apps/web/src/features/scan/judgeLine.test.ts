import { describe, expect, it } from 'vitest';
import { judgeLine } from './judgeLine.ts';
import type { ScanResponse } from './scanResult.ts';

type Recorded = Extract<ScanResponse, { duplicate: false }>;

const scan = (patch: Partial<Recorded>): Recorded => ({
  duplicate: false,
  id: 1,
  kind: 'in',
  time: '17:20',
  message: '時間内（前半・17:30基準）',
  lateMinutes: 0,
  missed: false,
  penaltyAdded: false,
  penaltyPending: false,
  undoSeconds: 60,
  ...patch,
});

describe('judgeLine', () => {
  it('判定前の日は、時間内でも「判定なし」と出す', () => {
    expect(judgeLine(scan({}), false, '2026-12-11')).toEqual({
      text: '判定なし（出欠の判定は12月11日から）',
      tone: 'off',
    });
  });

  it('判定前の日は、遅刻でも赤くしない。始める日が空なら「まだ始まっていません」', () => {
    const line = judgeLine(scan({ lateMinutes: 12, message: '遅刻 12分（前半）' }), false, null);
    expect(line).toEqual({
      text: '判定なし（出欠の判定はまだ始まっていません）',
      tone: 'off',
    });
  });

  it('判定後の遅刻は、今までどおり赤で出す', () => {
    const line = judgeLine(
      scan({ lateMinutes: 12, message: '遅刻 12分（前半）' }),
      true,
      '2026-12-01',
    );
    expect(line).toEqual({ text: '遅刻 12分（前半）', tone: 'late' });
  });

  it('引退後の文言は、判定前でもそのまま出す', () => {
    const message = '引退後の参加（参加登録なし・判定なし）';
    expect(judgeLine(scan({ message }), false, '2026-12-11')).toEqual({
      text: message,
      tone: 'ok',
    });
  });
});
