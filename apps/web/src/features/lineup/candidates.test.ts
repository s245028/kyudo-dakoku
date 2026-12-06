import { describe, expect, it } from 'vitest';
import type { Participant } from '@kyudo/core';
import { lineupCandidates } from './candidates.ts';

const entry = (id: string, extra: Partial<Participant> = {}) =>
  ({
    person: { id },
    part: 'first',
    status: 'expected',
    pending: false,
    inRoom: false,
    startsAt: new Date('2026-12-05T08:30:00+09:00'),
    gatherAt: new Date('2026-12-05T08:20:00+09:00'),
    ...extra,
  }) as unknown as Participant;

const people = [entry('a'), entry('b'), entry('c')];
const sources = {
  pending: new Set(['a']),
  selection: new Set(['a', 'b']),
  manual: new Set(['b', 'c']),
};
const before = new Date('2026-12-05T08:00:00+09:00');
const ids = (list: Participant[]) => list.map((item) => item.person.id);

describe('lineupCandidates', () => {
  it('選び方ごとに、対象の人だけを返す', () => {
    expect(ids(lineupCandidates(people, 'all', sources, before))).toEqual(['a', 'b', 'c']);
    expect(ids(lineupCandidates(people, 'pending', sources, before))).toEqual(['a']);
    expect(ids(lineupCandidates(people, 'selection', sources, before))).toEqual(['a', 'b']);
    expect(ids(lineupCandidates(people, 'manual', sources, before))).toEqual(['b', 'c']);
  });

  it('練習が始まったあとは、道場にいない人を除く', () => {
    const started = new Date('2026-12-05T09:00:00+09:00');
    const room = [entry('a', { inRoom: true }), entry('b')];
    expect(ids(lineupCandidates(room, 'all', sources, started))).toEqual(['a']);
  });
});
