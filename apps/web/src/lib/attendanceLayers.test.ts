import { describe, expect, it } from 'vitest';
import { parseLayers, toggleLayer } from './attendanceLayers.ts';

describe('attendanceLayers', () => {
  it('はじめは両方オン', () => {
    expect(parseLayers(null)).toEqual({ self: true, club: true });
  });

  it('保存した値を読める', () => {
    expect(parseLayers('{"self":false,"club":true}')).toEqual({ self: false, club: true });
  });

  it('変な値・両方オフは、両方オンに戻す', () => {
    for (const raw of [
      '',
      'x',
      '1',
      '{}',
      '{"self":1,"club":true}',
      '{"self":false,"club":false}',
    ]) {
      expect(parseLayers(raw)).toEqual({ self: true, club: true });
    }
  });

  it('入れ替えられる。最後の1つは消せない', () => {
    const both = { self: true, club: true };
    const clubOnly = toggleLayer(both, 'self');
    expect(clubOnly).toEqual({ self: false, club: true });
    expect(toggleLayer(clubOnly, 'club')).toBe(clubOnly);
    expect(toggleLayer(clubOnly, 'self')).toEqual(both);
  });
});
