import { describe, expect, it } from 'vitest';
import { toInstant } from './date.ts';
import {
  arrangeDojo,
  DOJO_SPOT_COUNT,
  DOJO_SPOT_ORDER,
  isSpotCleared,
  latestStartBefore,
  type DojoPerson,
} from './dojo-spots.ts';

// 2026-11-30 は月曜日（曜日 1）
const DATE = '2026-11-30';
const RULES = [
  { weekday: 1, startTime: '17:30' },
  { weekday: 1, startTime: '19:15' },
  { weekday: 2, startTime: '17:00' },
];
const at = (time: string) => toInstant(DATE, time);

describe('団練の開始', () => {
  it('開始の前は null。前半のあとは前半の開始、後半のあとは後半の開始', () => {
    expect(latestStartBefore(DATE, RULES, at('17:00'))).toBeNull();
    expect(latestStartBefore(DATE, RULES, at('18:00'))).toEqual(at('17:30'));
    expect(latestStartBefore(DATE, RULES, at('20:00'))).toEqual(at('19:15'));
  });

  it('別の曜日の練習ルールは見ない', () => {
    expect(latestStartBefore(DATE, [{ weekday: 2, startTime: '17:00' }], at('20:00'))).toBeNull();
  });

  it('開始より前に置いた札は外れ、あとに置いた札は残る', () => {
    expect(isSpotCleared(at('17:20'), at('17:30'))).toBe(true);
    expect(isSpotCleared(at('17:30'), at('17:30'))).toBe(false);
    expect(isSpotCleared(at('17:20'), null)).toBe(false);
  });
});

const person = (id: string, over: Partial<DojoPerson> = {}): DojoPerson => ({
  memberId: id,
  name: id,
  since: at('17:00').toISOString(),
  gender: 'male',
  spot: null,
  spotPlacedAt: null,
  ...over,
});

describe('配置図', () => {
  it('的は 9 から 1 の順。最初は全員が部室で、男女に分かれる', () => {
    expect(DOJO_SPOT_ORDER).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    const layout = arrangeDojo([person('a'), person('b', { gender: 'female' })], null);
    expect(layout.maleRoom.map((entry) => entry.name)).toEqual(['a']);
    expect(layout.femaleRoom.map((entry) => entry.name)).toEqual(['b']);
    expect(layout.freeSpots).toHaveLength(DOJO_SPOT_COUNT);
  });

  it('置いた人は的に入り、合的は置いた順（1人目が先）。空き的は番号の小さい順', () => {
    const layout = arrangeDojo(
      [
        person('late', { spot: 3, spotPlacedAt: at('17:10').toISOString() }),
        person('early', { spot: 3, spotPlacedAt: at('17:05').toISOString() }),
      ],
      null,
    );
    expect(layout.spots.get(3)?.map((entry) => entry.name)).toEqual(['early', 'late']);
    expect(layout.freeSpots).toEqual([1, 2, 4, 5, 6, 7, 8, 9]);
  });

  it('団練の開始で外れた札は、部室に戻る', () => {
    const placed = person('a', { spot: 5, spotPlacedAt: at('17:10').toISOString() });
    expect(arrangeDojo([placed], at('17:30')).maleRoom).toHaveLength(1);
    expect(arrangeDojo([placed], at('17:30')).freeSpots).toHaveLength(DOJO_SPOT_COUNT);
    expect(arrangeDojo([placed], null).spots.get(5)).toHaveLength(1);
  });

  it('範囲外の的は、部室に戻す', () => {
    const layout = arrangeDojo(
      [person('x', { spot: 12, spotPlacedAt: at('17:10').toISOString() })],
      null,
    );
    expect(layout.maleRoom).toHaveLength(1);
  });
});
