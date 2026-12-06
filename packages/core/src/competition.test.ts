import { describe, expect, it } from 'vitest';
import { competitionAnnounced, competitionScope, groupCompetitions } from './competition.ts';
import type { Selection } from './selection.ts';

const selection = (change: Partial<Selection>): Selection => ({
  id: 's',
  groupId: 'g1',
  groupName: '選手権',
  name: '選考',
  gender: 'male',
  from: '2026-11-01',
  to: '2026-11-20',
  countShots: 64,
  requiredShots: 48,
  places: 10,
  includeCompleted: false,
  supplementUntil: '2026-11-25',
  memo: '',
  tournaments: [{ name: '選手権', from: '2027-01-24', to: '2027-01-25' }],
  trainingFrom: '2026-12-08',
  starters: 6,
  announceOn: null,
  members: [],
  ...change,
});

describe('大会', () => {
  it('同じ大会の選考（男子・女子）をまとめ、男子を先にする', () => {
    const list = groupCompetitions([
      selection({ id: 'f', gender: 'female' }),
      selection({ id: 'm', gender: 'male' }),
      selection({ id: 'x', groupId: 'g2', groupName: '全国', tournaments: [], from: '2025-01-01' }),
    ]);
    expect(list.map((entry) => [entry.name, entry.selections.map((s) => s.id)])).toEqual([
      ['選手権', ['m', 'f']],
      ['全国', ['x']],
    ]);
  });

  it('新しい大会を先にする', () => {
    const list = groupCompetitions([
      selection({
        id: 'a',
        groupId: 'old',
        groupName: '古い',
        tournaments: [],
        from: '2025-01-01',
      }),
      selection({ id: 'b', groupId: 'new', groupName: '新しい' }),
    ]);
    expect(list.map((entry) => entry.name)).toEqual(['新しい', '古い']);
  });

  it('対象は、男女の選考が両方あれば「男女」、片方なら、その性別', () => {
    expect(competitionScope({ selections: [selection({}), selection({ gender: 'female' })] })).toBe(
      'both',
    );
    expect(competitionScope({ selections: [selection({})] })).toBe('male');
    expect(competitionScope({ selections: [selection({ gender: 'female' })] })).toBe('female');
  });

  it('公開済みは、大会の選考がどれも、公開する日になっているとき', () => {
    const competition = {
      selections: [
        selection({ announceOn: '2026-12-10' }),
        selection({ announceOn: '2026-12-10' }),
      ],
    };
    expect(competitionAnnounced(competition, '2026-12-09')).toBe(false);
    expect(competitionAnnounced(competition, '2026-12-10')).toBe(true);
    expect(competitionAnnounced({ selections: [selection({})] }, '2026-12-10')).toBe(false);
    expect(competitionAnnounced({ selections: [] }, '2026-12-10')).toBe(false);
  });
});
