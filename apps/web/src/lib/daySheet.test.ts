import { describe, expect, it } from 'vitest';
import { pressDay, settleSnap, SHEET_FLICK_SPEED } from './daySheet.ts';

const snaps = { half: 400, full: 720 };

describe('settleSnap', () => {
  it('半分から少しだけ動かして離したら、半分のまま', () => {
    expect(settleSnap({ height: 400, dy: 20, velocity: 0.05, snaps })).toBe('half');
    expect(settleSnap({ height: 400, dy: -20, velocity: -0.05, snaps })).toBe('half');
  });

  it('半分から上へ大きく引いたら、大きく', () => {
    expect(settleSnap({ height: 400, dy: -300, velocity: -0.1, snaps })).toBe('full');
  });

  it('半分から上へ速く払ったら、大きく', () => {
    expect(settleSnap({ height: 400, dy: -30, velocity: -SHEET_FLICK_SPEED - 0.1, snaps })).toBe(
      'full',
    );
  });

  it('半分から下へ速く払ったら、閉じる', () => {
    expect(settleSnap({ height: 400, dy: 30, velocity: SHEET_FLICK_SPEED + 0.1, snaps })).toBe(
      'close',
    );
  });

  it('半分から下へ大きく引いたら、閉じる', () => {
    expect(settleSnap({ height: 400, dy: 330, velocity: 0.1, snaps })).toBe('close');
  });

  it('大きくから下へ速く払ったら、閉じずに半分（2段は飛ばさない）', () => {
    expect(settleSnap({ height: 720, dy: 60, velocity: 2, snaps })).toBe('half');
  });

  it('大きくから、半分の高さまで引いたら半分。もっと引いても閉じずに半分まで', () => {
    expect(settleSnap({ height: 720, dy: 320, velocity: 0.1, snaps })).toBe('half');
    expect(settleSnap({ height: 720, dy: 700, velocity: 0.1, snaps })).toBe('half');
  });

  it('大きくから少しだけ下へ引いたら、大きくのまま', () => {
    expect(settleSnap({ height: 720, dy: 40, velocity: 0.1, snaps })).toBe('full');
  });

  it('境い目：半分と大きくのちょうど真ん中より上なら大きく、下なら半分', () => {
    expect(settleSnap({ height: 400, dy: -161, velocity: 0, snaps })).toBe('full');
    expect(settleSnap({ height: 400, dy: -159, velocity: 0, snaps })).toBe('half');
  });

  it('大きくで上へ払っても、大きくのまま', () => {
    expect(settleSnap({ height: 720, dy: -50, velocity: -2, snaps })).toBe('full');
  });
});

describe('pressDay', () => {
  it('閉じているとき、押した日で開く', () => {
    expect(pressDay({ open: false, date: '2026-12-10' }, '2026-12-12')).toEqual({
      open: true,
      date: '2026-12-12',
    });
  });

  it('開いていて別の日を押したら、閉じずに日だけ替わる', () => {
    expect(pressDay({ open: true, date: '2026-12-10' }, '2026-12-12')).toEqual({
      open: true,
      date: '2026-12-12',
    });
  });

  it('開いていて同じ日を押したら、閉じる（日は残る）', () => {
    expect(pressDay({ open: true, date: '2026-12-10' }, '2026-12-10')).toEqual({
      open: false,
      date: '2026-12-10',
    });
  });
});
