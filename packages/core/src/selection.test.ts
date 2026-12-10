import { describe, expect, it } from 'vitest';
import type { LineupPart } from './lineup.ts';
import {
  ANONYMOUS_ARCHER_NAME,
  archersFromLineup,
  hasShots,
  inSupplementPeriod,
  isSupplementRound,
  replaceArcher,
  selectionResults,
  selectionsOverlap,
  supplementPeople,
  supplementTargets,
  SUPPLEMENT_TACHI_BASE,
  swapArchers,
  validateClubRound,
  validateSelection,
  type ClubArcher,
  type ClubRound,
  type Selection,
} from './selection.ts';

const member = (id: string, reason: string | null = null) => ({
  memberId: id,
  name: id,
  gender: 'male' as const,
  reason,
  hasReason: reason !== null,
  selected: false,
});

const selection = (change: Partial<Selection> = {}): Selection => ({
  id: 's',
  groupId: '11111111-1111-4111-8111-111111111111',
  groupName: '大会',
  name: '選考',
  gender: 'male',
  from: '2026-12-01',
  to: '2026-12-10',
  countShots: 8,
  requiredShots: 4,
  places: 1,
  includeCompleted: false,
  supplementUntil: '2026-12-15',
  memo: '',
  tournaments: [],
  trainingFrom: null,
  starters: null,
  announceOn: null,
  members: [member('a'), member('b')],
  ...change,
});

const round = (
  date: string,
  roundNumber: number,
  people: Record<string, (0 | 1 | null)[]>,
  part: LineupPart = 'whole',
): ClubRound => ({
  date,
  part,
  tachi: 1,
  round: roundNumber,
  supplemental: false,
  archers: Object.entries(people).map(([memberId, shots], index) => ({
    memberId,
    name: memberId,
    position: `${index + 1}的`,
    shots: shots as [0 | 1 | null, 0 | 1 | null, 0 | 1 | null, 0 | 1 | null],
  })),
});

describe('部の立ちと選考', () => {
  it('公開した立ち順の順と位置を写す', () => {
    const archers = archersFromLineup(
      ['a', 'b'],
      new Map([
        ['a', '甲'],
        ['b', '乙'],
      ]),
    );
    expect(archers.map((person) => [person.name, person.position])).toEqual([
      ['甲', '大前'],
      ['乙', '落'],
    ]);
  });

  it('性別が重なる選考だけ期間の重複を拒む', () => {
    const men = selection();
    expect(selectionsOverlap(men, selection({ id: 'other' }))).toBe(true);
    expect(selectionsOverlap(men, selection({ gender: 'female' }))).toBe(false);
    expect(selectionsOverlap(men, selection({ gender: 'both' }))).toBe(true);
    expect(selectionsOverlap(men, selection({ from: '2026-12-11', to: '2026-12-20' }))).toBe(false);
    expect(validateSelection(selection({ requiredShots: 9 })).ok).toBe(false);
  });

  it('強練の開始日は、最後の大会の初日の前日までにする', () => {
    const tournaments = [{ name: '大会', from: '2026-12-27', to: '2026-12-28' }];
    const base = { tournaments, starters: 3, places: 5 };
    expect(validateSelection(selection({ ...base, trainingFrom: '2026-12-26' })).ok).toBe(true);
    expect(validateSelection(selection({ ...base, trainingFrom: '2026-12-27' }))).toMatchObject({
      ok: false,
      message: '強練の開始日は、大会の初日の前日までにしてください。',
    });
  });

  it('日をまたいで最初のN射だけ数え、途中で切れた回を内訳に入れない', () => {
    const chosen = selection({ countShots: 6, requiredShots: 4, members: [member('a')] });
    const rounds = [
      round('2026-12-02', 1, { a: [1, 1, 0, 1] }),
      round('2026-12-03', 1, { a: [1, 0, 1, 1] }),
      round('2026-12-04', 1, { a: [0, 0, 0, 0] }),
    ];
    const [result] = selectionResults(chosen, rounds, '2026-12-05');
    expect(result).toMatchObject({ shots: 6, hits: 4, status: 'finished', completeRounds: 1 });
    expect(result?.breakdown).toEqual([0, 0, 0, 1, 0]);
  });

  it('強練（団体メンバーだけ）の記録は、選考の集計に入れない', () => {
    const chosen = selection({ countShots: 8, requiredShots: 4, members: [member('a')] });
    const rounds = [
      round('2026-12-02', 1, { a: [1, 1, 1, 1] }),
      round('2026-12-02', 1, { a: [0, 0, 0, 0] }, 'squad_male'),
    ];
    const [result] = selectionResults(chosen, rounds, '2026-12-03');
    expect(result).toMatchObject({ shots: 4, hits: 4 });
  });

  it('終了後は下限OK・不足・補充中を分け、期限後に不足へ戻す', () => {
    const chosen = selection({ members: [member('a'), member('b', '公欠')] });
    const rounds = [round('2026-12-03', 1, { a: [1, 1, 1, 1], b: [1, null, null, null] })];
    expect(selectionResults(chosen, rounds, '2026-12-11').map((item) => item.status)).toEqual([
      'qualified',
      'supplementing',
    ]);
    const after = round('2026-12-12', 1, { b: [1, 1, 1, 0] });
    expect(
      selectionResults(chosen, [...rounds, after], '2026-12-13').find(
        (item) => item.member.memberId === 'b',
      ),
    ).toMatchObject({ shots: 5, hits: 4, status: 'qualified' });
    expect(
      selectionResults(chosen, rounds, '2026-12-16').find((item) => item.member.memberId === 'b'),
    ).toMatchObject({ shots: 1, status: 'insufficient', rank: null });
  });

  it('的中率が同じなら3中・4中率で並べ、境界をまたぐ同率を示す', () => {
    const chosen = selection({ members: [member('a'), member('b'), member('c')], places: 1 });
    const rounds = [
      round('2026-12-02', 1, { a: [1, 1, 1, 0], b: [1, 1, 0, 0], c: [1, 1, 1, 0] }),
      round('2026-12-02', 2, { a: [1, 0, 0, 0], b: [1, 1, 0, 0], c: [1, 0, 0, 0] }),
    ];
    const results = selectionResults(chosen, rounds, '2026-12-03');
    expect(results.map((item) => [item.member.memberId, item.rank, item.cutoffTie])).toEqual([
      ['a', 1, true],
      ['c', 1, true],
      ['b', 3, false],
    ]);
    expect(results[0]?.breakdown).toEqual([0, 1, 0, 1, 0]);
  });

  it('未記録の人に順位と同率の警告を付けない', () => {
    const results = selectionResults(selection(), [], '2026-12-03');
    expect(results.map((item) => [item.rank, item.cutoffTie])).toEqual([
      [null, false],
      [null, false],
    ]);
  });

  it('下限本数に届かない人には、期間中も順位を付けず、射数の多い順に下へ並べる', () => {
    const chosen = selection({
      requiredShots: 4,
      members: [member('a'), member('b'), member('c')],
    });
    const rounds = [
      round('2026-12-02', 1, { a: [1, 1, 1, 1], b: [1, 1, null, null], c: [1, null, null, null] }),
      round('2026-12-02', 2, { b: [1, null, null, null] }),
    ];
    const results = selectionResults(chosen, rounds, '2026-12-03');
    expect(results.map((item) => [item.member.memberId, item.rank, item.status])).toEqual([
      ['a', 1, 'remaining'],
      ['b', null, 'remaining'],
      ['c', null, 'remaining'],
    ]);
    expect(results[1]).toMatchObject({ shots: 3, remainingShots: 5 });
  });

  it('数える順番は、日付 → 前半・後半・全体 → 立ち → 回 → 射順', () => {
    const chosen = selection({ countShots: 4, requiredShots: 4, members: [member('a')] });
    // 配列では後半が先にあっても、前半の回から4射を数える
    const rounds = [
      round('2026-12-02', 1, { a: [0, 0, 0, 0] }, 'second'),
      round('2026-12-02', 1, { a: [1, 1, 1, 1] }, 'first'),
    ];
    const [result] = selectionResults(chosen, rounds, '2026-12-03');
    expect(result).toMatchObject({ shots: 4, hits: 4, status: 'finished' });
  });

  it('理由は読めなくても、理由の有無で補充中が決まる', () => {
    const hidden = { ...member('b'), hasReason: true, reason: null };
    const chosen = selection({ members: [member('a'), hidden] });
    const rounds = [round('2026-12-03', 1, { b: [1, null, null, null] })];
    const result = selectionResults(chosen, rounds, '2026-12-11').find(
      (item) => item.member.memberId === 'b',
    );
    expect(result?.status).toBe('supplementing');
  });
});

describe('立ちの記録の入力', () => {
  const archer = (memberId: string | null, shots: ClubArcher['shots']): ClubArcher => ({
    memberId,
    name: memberId ?? ANONYMOUS_ARCHER_NAME,
    position: '',
    shots,
  });
  const base = (archers: ClubArcher[], part: unknown = 'whole') => ({
    date: '2026-12-02',
    part,
    tachi: 1,
    round: 1,
    supplemental: false,
    archers,
  });

  it('同じ回で2人の場所を入れ替えると、射もその人について動き、位置は付け直す', () => {
    const swapped = swapArchers(
      [
        archer('a', [1, 1, 1, 1]),
        archer('b', [0, 0, null, null]),
        archer('c', [null, null, null, null]),
      ],
      0,
      2,
    );
    expect(swapped.map((item) => [item.memberId, item.position])).toEqual([
      ['c', '大前'],
      ['b', '落前'],
      ['a', '落'],
    ]);
    expect(swapped[2]?.shots).toEqual([1, 1, 1, 1]);
  });

  it('差し替えは、射を消すか、名前だけ直すかを選べる', () => {
    const before = [archer('a', [1, 0, null, null])];
    const person = { memberId: 'z', name: '丙' };
    expect(replaceArcher(before, 0, person, false)[0]).toMatchObject({
      memberId: 'z',
      name: '丙',
      shots: [null, null, null, null],
    });
    expect(replaceArcher(before, 0, person, true)[0]).toMatchObject({
      memberId: 'z',
      shots: [1, 0, null, null],
    });
    expect(hasShots(before[0]!)).toBe(true);
    expect(hasShots(archer('b', [null, null, null, null]))).toBe(false);
  });

  it('匿名の欄は何人いてもよく、同じ部員の重複と区分の誤りは拒む', () => {
    const blank: ClubArcher['shots'] = [null, null, null, null];
    expect(
      validateClubRound(base([archer(null, [1, 1, 0, 0]), archer(null, blank), archer('a', blank)]))
        .ok,
    ).toBe(true);
    expect(validateClubRound(base([archer('a', blank), archer('a', blank)])).ok).toBe(false);
    expect(validateClubRound(base([archer('a', blank)], 'noon')).ok).toBe(false);
  });

  describe('補充', () => {
    const withReason = (change: Partial<Selection> = {}) =>
      selection({
        members: [{ ...member('a', '授業のため') }, member('b'), { ...member('c', '病気のため') }],
        ...change,
      });
    const rounds = [
      round('2026-12-02', 1, { a: [1, 1, 0, 1], b: [1, 0, 0, 0], c: [1, 1, 1, 1] }),
      round('2026-12-03', 1, { c: [1, 1, 1, 0] }),
    ];

    it('期間は、終了日の翌日から期限まで', () => {
      const target = withReason();
      expect(inSupplementPeriod(target, '2026-12-10')).toBe(false);
      expect(inSupplementPeriod(target, '2026-12-11')).toBe(true);
      expect(inSupplementPeriod(target, '2026-12-15')).toBe(true);
      expect(inSupplementPeriod(target, '2026-12-16')).toBe(false);
    });

    it('補充できるのは、理由があり、規定本数まで引いていない人だけ（下限本数に届いた人も残す）', () => {
      const target = withReason({ requiredShots: 4 });
      const results = selectionResults(target, rounds, '2026-12-12');
      // a: 4射（下限OK、数える8射には届かない）、b: 理由なし、c: 8射（終了）
      expect(
        supplementTargets(target, results, '2026-12-12').map((r) => r.member.memberId),
      ).toEqual(['a']);
      expect(supplementTargets(target, results, '2026-12-10')).toEqual([]);
      expect(supplementTargets(target, results, '2026-12-16')).toEqual([]);
    });

    it('その日に補充する人の、前と後の射数を返す', () => {
      const target = withReason();
      const supplement = {
        ...round('2026-12-12', 1, { a: [1, 1, 1, 1] }),
        tachi: SUPPLEMENT_TACHI_BASE,
        supplemental: true,
      };
      const people = supplementPeople(target, [...rounds, supplement], '2026-12-12');
      expect(people.map((person) => [person.member.memberId, person.before, person.after])).toEqual(
        [['a', 4, 8]],
      );
      expect(isSupplementRound(supplement)).toBe(true);
      expect(isSupplementRound(rounds[0]!)).toBe(false);
    });
  });
});
