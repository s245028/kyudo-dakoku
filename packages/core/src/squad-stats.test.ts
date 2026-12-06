import { describe, expect, it } from 'vitest';
import type { Shot } from './hit.ts';
import type { ClubArcher, ClubRound } from './selection.ts';
import { consecutiveMissCells, rateOf, summarizeSquad, teamShotOrder } from './squad-stats.ts';

const POSITIONS = ['大前', '2的', '3的', '落'];
const archer = (id: string, position: string, shots: string): ClubArcher => ({
  memberId: id,
  name: `人${id}`,
  position,
  shots: [...shots].map((c) => (c === 'o' ? 1 : c === 'x' ? 0 : null)) as [Shot, Shot, Shot, Shot],
});
const round = (
  date: string,
  round: number,
  shots: string[],
  ids = ['a', 'b', 'c', 'd'],
): ClubRound => ({
  date,
  part: 'squad_male',
  tachi: 1,
  round,
  supplemental: false,
  archers: ids.map((id, index) => archer(id, POSITIONS[index]!, shots[index]!)),
});

describe('団体の射の順', () => {
  it('1本目の大前→落、2本目の大前→落…の順に並べる', () => {
    const order = teamShotOrder(round('2026-12-07', 1, ['oooo', 'oooo', 'oooo', 'oooo']).archers);
    expect(order).toHaveLength(16);
    expect(order.slice(0, 5).map((s) => [s.archer, s.shotIndex])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [0, 1],
    ]);
  });

  it('2本続けて×の所だけ囲む。落の次の大前もつながる', () => {
    // 落の1本目と、大前の2本目が続けて×
    const cells = consecutiveMissCells(
      round('2026-12-07', 1, ['oxoo', 'oooo', 'oooo', 'xooo']).archers,
    );
    expect([...cells].sort()).toEqual(['0:1', '3:0']);
  });

  it('×のあとが未記入や○なら囲まない', () => {
    expect(consecutiveMissCells(round('d', 1, ['xooo', 'o---', 'oooo', 'oooo']).archers).size).toBe(
      0,
    );
  });
});

describe('強練のまとめ', () => {
  const rounds = [
    round('2026-12-07', 1, ['oooo', 'ooxx', 'oxxx', 'oooo']),
    round('2026-12-07', 2, ['oooo', 'oooo', 'xxxx', 'ooox']),
    round('2026-12-08', 1, ['ooxo', 'oooo', 'oxxx', 'oooo']),
  ];
  const summary = summarizeSquad(rounds);

  it('団体の的中と、1回あたりを出す', () => {
    expect(summary.rounds).toBe(3);
    expect(summary.team).toEqual({ hits: 34, shots: 48 });
    expect(summary.hitsPerRound).toBeCloseTo(34 / 3);
  });

  it('何本目・位置ごとに数える', () => {
    expect(summary.byShotIndex).toHaveLength(4);
    expect(summary.byShotIndex.reduce((n, t) => n + t.shots, 0)).toBe(48);
    expect(summary.byPosition.map((e) => e.position)).toEqual(POSITIONS);
    expect(summary.byPosition[0]!.tally).toEqual({ hits: 11, shots: 12 });
  });

  it('いちばん高い位置と人は、8射以上のものから選ぶ', () => {
    expect(summary.bestPosition?.position).toBe('大前');
    expect(summary.topPerson?.name).toBe('人a');
  });

  it('一人ずつ、日ごとと得意な位置を持つ', () => {
    const a = summary.people.find((p) => p.memberId === 'a')!;
    expect(a.byDate.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-08']);
    expect(a.bestPosition?.position).toBe('大前');
    expect(summary.matrix[0]!.cells).toHaveLength(4);
  });

  it('同じ並びが2回以上のものを出す。回数が足りない並びは出さない', () => {
    expect(summary.patterns).toHaveLength(1);
    expect(summary.patterns[0]).toMatchObject({ rounds: 3 });
    const other = summarizeSquad([
      ...rounds,
      round('2026-12-09', 1, ['oooo', 'oooo', 'oooo', 'oooo'], ['a', 'b', 'c', 'e']),
    ]);
    expect(other.patterns).toHaveLength(1);
  });

  it('隣どうしは3回以上並んだ組だけ。高い組と低い組に分ける', () => {
    const pairs = summary.pairs;
    expect(pairs.high.length).toBeGreaterThan(0);
    expect([...pairs.high, ...pairs.low].every((pair) => pair.rounds >= 3)).toBe(true);
    expect(rateOf(pairs.high[0]!.tally)!).toBeGreaterThanOrEqual(
      rateOf(pairs.low[0]?.tally ?? pairs.high[0]!.tally)!,
    );
  });

  it('気づきは、8射未満の所からは出さない', () => {
    const small = summarizeSquad([round('2026-12-07', 1, ['oooo', 'oooo', 'xxxx', 'oooo'])]);
    expect(small.insights).toEqual([]);
    expect(small.topPerson).toBeNull();
    // 位置を替えて8射ずつ引いた人がいれば、位置による差を出す
    const swapped = summarizeSquad([
      ...rounds,
      round('2026-12-09', 1, ['oooo', 'xxxx', 'oooo', 'oooo'], ['b', 'a', 'c', 'd']),
      round('2026-12-09', 2, ['oooo', 'xxoo', 'oooo', 'oooo'], ['b', 'a', 'c', 'd']),
    ]);
    expect(swapped.insights.some((i) => i.kind === 'position-gap')).toBe(true);
  });

  it('削除した部員の欄は数えない。記録がなければ空', () => {
    const anonymous = round('2026-12-07', 1, ['oooo', 'oooo', 'oooo', 'oooo']);
    anonymous.archers[1]!.memberId = null;
    expect(summarizeSquad([anonymous]).people).toHaveLength(3);
    expect(summarizeSquad([]).hitsPerRound).toBeNull();
  });
});
