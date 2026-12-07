import type { Participant, TrainingRosters } from '@kyudo/core';
import { describe, expect, it } from 'vitest';
import { arrangeResultText, planArrangement } from './arrangePlan.ts';
import type { ArrangeSettings } from './lineupSettings.ts';

const person = (id: string, gender: 'male' | 'female' = 'male') =>
  ({
    person: { id, name: id, gender, role: 'member', status: 'active', grade: 'B1', studentNo: id },
    part: 'first',
    status: 'expected',
  }) as unknown as Participant;

const settings: ArrangeSettings = {
  target: 'both',
  format: 'groups',
  mode: 'all',
  order: 'usual',
  genderSplit: false,
  trainingScope: 'all',
  trainingMembers: 'both',
  restOrder: 'usual',
  groupSize: 8,
};
const rosters = { male: { starters: [], reserves: [] }, female: { starters: [], reserves: [] } };

const base = {
  settings,
  trainingKind: 'all' as const,
  rosters: rosters as unknown as TrainingRosters,
  hasRoster: () => false,
};

describe('arrangeResultText', () => {
  it('人数と立ちの数を言う', () => {
    const people = ['a', 'b', 'c'].map((id) => person(id));
    const text = arrangeResultText({
      ...base,
      parts: ['first'],
      candidatesFor: () => people,
      twoParts: false,
      partLabel: () => '前半',
    });
    expect(text).toBe('3人で1立ち');
  });

  it('前半・後半の2区分のときは、区分の名前を付けて「、」でつなぐ', () => {
    const text = arrangeResultText({
      ...base,
      parts: ['first', 'second'],
      candidatesFor: () => [person('a')],
      twoParts: true,
      partLabel: (part) => (part === 'first' ? '前半' : '後半'),
    });
    expect(text).toBe('前半 1人で1立ち、後半 1人で1立ち');
  });

  it('強練で、登録メンバーのいない区分を「その他の部員だけ」にしないときは、0立ちになる', () => {
    const text = arrangeResultText({
      ...base,
      settings: { ...settings, order: 'training', trainingScope: 'members' },
      parts: ['first'],
      candidatesFor: () => [person('a')],
      twoParts: false,
      partLabel: () => '前半',
    });
    expect(text).toBe('1人で0立ち');
  });
});

describe('planArrangement', () => {
  const run = (patch: Partial<Parameters<typeof planArrangement>[0]> = {}) =>
    planArrangement({
      ...base,
      parts: ['first'],
      candidatesFor: () => [person('a'), person('b')],
      training: false,
      rates: null,
      isPublished: () => false,
      ...patch,
    });

  it('ふつうの並べ方では、区分ごとに立ち順を作り、強練の印を付けない', () => {
    const changes = run();
    expect(changes.first?.format).toBe('groups');
    expect(changes.first?.groups.flat().sort()).toEqual(['a', 'b']);
    expect(changes.first?.training).toBeNull();
  });

  it('並べ直しても、公開の状態は変えない', () => {
    expect(run({ isPublished: () => true }).first?.published).toBe(true);
    expect(run({ isPublished: () => false }).first?.published).toBe(false);
  });

  it('強練で登録メンバーがいない区分は、「その他の部員だけ」のときに限って並べる', () => {
    const training = { training: true, hasRoster: () => false };
    expect(
      run({ ...training, settings: { ...settings, trainingScope: 'all' } }).first,
    ).toBeDefined();
    expect(
      run({ ...training, settings: { ...settings, trainingScope: 'members' } }).first,
    ).toBeUndefined();
  });
});
