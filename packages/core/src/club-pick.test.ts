import { describe, expect, it } from 'vitest';
import {
  copySources,
  cutPick,
  movePick,
  nextPickSlot,
  otherTachiMarks,
  pushPick,
  splitCounts,
  undoPick,
  type PickGroups,
} from './club-pick.ts';
import type { ClubRound } from './selection.ts';

const push = (ids: string[], size = 3): PickGroups =>
  ids.reduce<PickGroups>((groups, id) => pushPick(groups, size, id), []);

describe('名札を押して入れる', () => {
  it('押した順に大前から埋まり、人数に届いたら次の立ちへ進む', () => {
    expect(push(['a', 'b', 'c', 'd', 'e'])).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ]);
  });

  it('同じ人は2回入らない', () => {
    expect(push(['a', 'a', 'b'])).toEqual([['a', 'b']]);
  });

  it('「次はここ」は、満員なら次の立ちの先頭', () => {
    expect(nextPickSlot(push(['a', 'b']), 3)).toEqual({ group: 0, index: 2 });
    expect(nextPickSlot(push(['a', 'b', 'c']), 3)).toEqual({ group: 1, index: 0 });
    expect(nextPickSlot([], 3)).toEqual({ group: 0, index: 0 });
  });

  it('区切ると、少ない人数のまま次の立ちが始まる', () => {
    const cut = cutPick(push(['a', 'b']));
    expect(cut).toEqual([['a', 'b'], []]);
    expect(pushPick(cut, 3, 'c')).toEqual([['a', 'b'], ['c']]);
    expect(cutPick(cut)).toBe(cut);
  });

  it('1人戻すと最後の人を外し、空の立ちは消える', () => {
    expect(undoPick(push(['a', 'b', 'c', 'd']))).toEqual({
      groups: [['a', 'b', 'c']],
      removed: 'd',
    });
    expect(undoPick(cutPick(push(['a', 'b']))).groups).toEqual([['a']]);
    expect(undoPick([]).removed).toBeNull();
  });
});

describe('札を動かす', () => {
  const base = push(['a', 'b', 'c', 'd', 'e']);

  it('札の上で離すと入れ替える（立ちをまたいでもよい）', () => {
    expect(movePick(base, 'a', { kind: 'tag', memberId: 'e', place: 'on' })).toEqual([
      ['e', 'b', 'c'],
      ['d', 'a'],
    ]);
  });

  it('札の間で離すと割り込み。後ろの人は落の方へずれる', () => {
    expect(movePick(base, 'c', { kind: 'tag', memberId: 'a', place: 'after' })).toEqual([
      ['a', 'c', 'b'],
      ['d', 'e'],
    ]);
    expect(movePick(base, 'e', { kind: 'tag', memberId: 'a', place: 'before' })).toEqual([
      ['e', 'a', 'b', 'c'],
      ['d'],
    ]);
  });

  it('割り込みで9人を超えるなら何もしない', () => {
    const full = push(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'x'], 9);
    expect(movePick(full, 'x', { kind: 'tag', memberId: '1', place: 'before' })).toBe(full);
  });

  it('外す。空になった立ちは消える', () => {
    expect(movePick(push(['a']), 'a', { kind: 'remove' })).toEqual([]);
    expect(movePick(base, 'b', { kind: 'remove' })).toEqual([
      ['a', 'c'],
      ['d', 'e'],
    ]);
  });

  it('入っていない人を、札の上へ置くと入れ替わり、枠の末尾へ置くと足される', () => {
    expect(movePick(base, 'z', { kind: 'tag', memberId: 'b', place: 'on' })).toEqual([
      ['a', 'z', 'c'],
      ['d', 'e'],
    ]);
    expect(movePick(base, 'z', { kind: 'end', group: 1 })).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e', 'z'],
    ]);
    expect(movePick(base, 'a', { kind: 'end', group: 2 })).toEqual([['b', 'c'], ['d', 'e'], ['a']]);
  });
});

describe('立ちの人数と印', () => {
  it('合計を人数で割り振る', () => {
    expect(splitCounts(23, 8)).toEqual([8, 8, 7]);
    expect(splitCounts(0, 8)).toEqual([]);
  });

  it('ほかの立ちの人に印がつく', () => {
    const marks = otherTachiMarks(push(['a', 'b', 'c', 'd']), 0);
    expect(marks.get('d')).toBe('2立ち目');
    expect(marks.has('a')).toBe(false);
  });
});

describe('前の記録を写す元', () => {
  const round = (
    date: string,
    tachi: number,
    no: number,
    ids: string[],
    part = 'whole',
  ): ClubRound => ({
    date,
    part: part as ClubRound['part'],
    tachi,
    round: no,
    supplemental: false,
    archers: ids.map((id) => ({
      memberId: id,
      name: id,
      position: '',
      shots: [null, null, null, null],
    })),
  });
  const rounds = [
    round('2026-11-20', 1, 1, ['a', 'b']),
    round('2026-11-20', 1, 2, ['x']),
    round('2026-11-20', 2, 1, ['c']),
    round('2026-11-22', 1, 1, ['d'], 'first'),
    round('2026-12-07', 1, 1, ['e']),
    round('2026-11-25', 1, 1, ['s'], 'squad_male'),
  ];
  const isSquad = (part: string) => part.startsWith('squad');

  it('選んだ日より前の、同じ区分の新しい日から。いちばん若い回の並びを立ちごとに', () => {
    const sources = copySources(rounds, '2026-12-07', 'whole', isSquad);
    expect(sources.map((source) => source.date)).toEqual(['2026-11-20', '2026-11-22']);
    expect(sources[0]!.tachis).toEqual([
      { tachi: 1, memberIds: ['a', 'b'], names: ['a', 'b'] },
      { tachi: 2, memberIds: ['c'], names: ['c'] },
    ]);
  });

  it('強練は元に出さない', () => {
    expect(
      copySources(rounds, '2026-12-07', 'whole', isSquad).some(
        (source) => source.tachis[0]!.memberIds[0] === 's',
      ),
    ).toBe(false);
  });
});
