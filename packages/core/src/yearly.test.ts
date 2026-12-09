import { describe, expect, it } from 'vitest';
import {
  adminOnlyRefusal,
  canAdminister,
  canEnterNotices,
  canRunDailyDuties,
  canViewNotices,
  waitingCount,
  canEditLineups,
  canManagePenalties,
  canManageSelections,
  canRecordClubTachi,
  canViewSelections,
  canViewStats,
  OFFICER_SECTIONS,
  officerSections,
  roleLabels,
  ROLES,
  type Role,
} from './member.ts';
import { validateRegistration } from './registration.ts';
import { aMember, MONDAY } from './testing.ts';
import {
  parseStudentNos,
  planGenerationChange,
  planGradePromotion,
  type RosterMember,
} from './yearly.ts';

const roster = (
  id: string,
  grade: RosterMember['grade'],
  overrides: Partial<RosterMember> = {},
): RosterMember => ({
  ...aMember({ id }),
  studentNo: id.toUpperCase(),
  grade,
  role: 'member',
  isAdmin: false,
  ...overrides,
});

const members = [
  roster('cap', 'B3', { role: 'captain' }),
  roster('vice', 'B3', { role: 'vice' }),
  roster('next', 'B2'),
  roster('sub', 'B2'),
  roster('old', 'B4', { status: 'retired', retiredOn: '2025-10-01' }),
];

const change = (captainNos: string[], viceNos: string[] = []) =>
  planGenerationChange({ members, retiringGrade: 'B3', captainNos, viceNos, today: MONDAY });

describe('代替わり', () => {
  it('学年の現役を引退にして、役職を入れ替える', () => {
    const result = change(['NEXT'], ['SUB']);

    expect(result).toMatchObject({ ok: true, value: { retiringIds: ['cap', 'vice'] } });
    expect(result.ok && result.value.updated).toMatchObject([
      { id: 'cap', status: 'retired', retiredOn: MONDAY, role: 'member' },
      { id: 'vice', status: 'retired', role: 'member' },
      { id: 'next', role: 'captain' },
      { id: 'sub', role: 'vice' },
    ]);
  });

  it('主将がいなくなる指定は拒否する', () => {
    expect(change([])).toMatchObject({ ok: false });
  });

  it('名簿にない学生番号は拒否する', () => {
    expect(change(['NOBODY'])).toEqual({
      ok: false,
      message: '名簿にない学生番号があります：NOBODY',
    });
  });

  it('現役がいない学年は拒否する', () => {
    expect(
      planGenerationChange({
        members,
        retiringGrade: 'M1',
        captainNos: [],
        viceNos: [],
        today: MONDAY,
      }),
    ).toMatchObject({ ok: false });
  });

  it('学生番号は区切り文字と大文字小文字を問わない', () => {
    expect(parseStudentNos(' s1234、s5678, S9 ')).toEqual(['S1234', 'S5678', 'S9']);
  });
});

describe('ほかの役職がある場合の代替わり', () => {
  it('引退する人の役職は外し、残る人の役職は変えない', () => {
    const result = planGenerationChange({
      members: [
        ...members,
        roster('money', 'B3', { role: 'treasurer' }),
        roster('chief', 'B2', { role: 'chief_manager' }),
      ],
      retiringGrade: 'B3',
      captainNos: ['NEXT'],
      viceNos: [],
      today: MONDAY,
    });

    expect(result.ok && result.value.updated).toContainEqual(
      expect.objectContaining({ id: 'money', status: 'retired', role: 'member' }),
    );
    expect(result.ok && result.value.updated.map((member) => member.id)).not.toContain('chief');
  });
});

describe('管理者がいる場合の代替わり', () => {
  const run = (captainNos: string[], role: Role = 'member') =>
    planGenerationChange({
      members: [...members, roster('dev', 'B3', { role, isAdmin: true })],
      retiringGrade: 'B3',
      captainNos,
      viceNos: [],
      today: MONDAY,
    });

  it('引退すると役職は外れて管理者の指定は残り、主将の指定がなくても実行できる', () => {
    const result = run([], 'treasurer');

    expect(result.ok && result.value.updated).toContainEqual(
      expect.objectContaining({ id: 'dev', status: 'retired', role: 'member', isAdmin: true }),
    );
  });

  it('管理者の人も、新しい主将に指定できる', () => {
    const result = run(['DEV']);

    expect(result.ok && result.value.updated).toContainEqual(
      expect.objectContaining({ id: 'dev', role: 'captain', isAdmin: true }),
    );
  });
});

describe('学年の繰り上げ（受け入れテスト26）', () => {
  const promote = (today: string, lastFiscalYear: number | null) =>
    planGradePromotion({
      members: [
        roster('cap', 'B2', { role: 'captain' }),
        roster('senior', 'B4'),
        roster('master', 'M2', { status: 'retired' }),
        roster('rest', 'B1', { status: 'suspended' }),
        roster('grad', 'B4', { status: 'graduated' }),
      ],
      today,
      lastFiscalYear,
    });

  it('学年を上げ、4年と院2年は卒業にする', () => {
    const result = promote('2027-04-01', null);

    expect(result.ok && result.value).toMatchObject({
      fiscalYear: 2027,
      graduatingIds: ['senior', 'master'],
      updated: [
        { id: 'cap', grade: 'B3', status: 'active' },
        { id: 'senior', grade: 'B4', status: 'graduated' },
        { id: 'master', grade: 'M2', status: 'graduated' },
      ],
    });
  });

  it('26: 同じ年度の2回目は拒否する', () => {
    expect(promote('2028-03-31', 2027)).toMatchObject({ ok: false });
    expect(promote('2028-04-01', 2027)).toMatchObject({ ok: true });
  });

  it('主将が卒業して誰もいなくなる場合は拒否する', () => {
    const result = planGradePromotion({
      members: [roster('cap', 'B4', { role: 'captain' })],
      today: '2027-04-01',
      lastFiscalYear: null,
    });

    expect(result).toMatchObject({ ok: false });
  });
});

const as = (role: Role, options: { isAdmin?: boolean; approved?: boolean } = {}) => ({
  ...aMember({ approved: options.approved ?? true }),
  role,
  isAdmin: options.isAdmin ?? false,
});

describe('権限', () => {
  it('管理者は、役職が何でも主将の操作と罰の操作ができる', () => {
    for (const role of ROLES) {
      const admin = as(role, { isAdmin: true });
      expect([canAdminister(admin), canManagePenalties(admin)]).toEqual([true, true]);
    }
    expect(canAdminister(as('member', { isAdmin: true, approved: false }))).toBe(false);
  });

  it('管理者の付け外しと、管理者の変更は管理者だけ', () => {
    const refusal = (actorIsAdmin: boolean, targetIsAdmin: boolean, nextIsAdmin?: boolean) =>
      adminOnlyRefusal({ actorIsAdmin, targetIsAdmin, nextIsAdmin });

    expect(refusal(false, true)).not.toBeNull();
    expect(refusal(false, false, true)).not.toBeNull();
    expect(refusal(false, false, false)).toBeNull();
    expect(refusal(false, false)).toBeNull();
    expect(refusal(true, true, false)).toBeNull();
  });

  it('部員の役職のうち、管理は主将、罰の操作は副務', () => {
    expect([canAdminister(as('captain')), canAdminister(as('vice'))]).toEqual([true, false]);
    expect([canManagePenalties(as('vice')), canManagePenalties(as('captain'))]).toEqual([
      true,
      false,
    ]);
    expect(canManagePenalties(as('member'))).toBe(false);
    expect(canAdminister(as('captain', { approved: false }))).toBe(false);
  });

  it('画面の役職の名前は、管理者を後ろに足す', () => {
    expect(roleLabels(as('captain', { isAdmin: true }))).toEqual(['主将', '管理者']);
    expect(roleLabels(as('member', { isAdmin: true }))).toEqual(['管理者']);
    expect(roleLabels(as('member'))).toEqual([]);
  });
});

describe('部員登録の入力', () => {
  const input = {
    studentNo: ' s 1234 ',
    familyName: ' 山　田 ',
    givenName: '太 郎',
    familyKana: 'ヤマダ',
    givenKana: 'たろう',
    gender: 'male',
    grade: 'B1',
  };

  it('学生番号を整え、苗字と名前は空白を取って「苗字 名前」にする。ふりがなはひらがなにする', () => {
    expect(validateRegistration(input)).toMatchObject({
      ok: true,
      value: {
        studentNo: 'S1234',
        familyName: '山田',
        givenName: '太郎',
        name: '山田 太郎',
        familyKana: 'やまだ',
        givenKana: 'たろう',
      },
    });
  });

  it('くっつけて入れても、全角の空白を入れても、同じ形にそろう', () => {
    const joined = validateRegistration({ ...input, familyName: '山田太郎', givenName: '　' });
    expect(joined.ok).toBe(false);
    expect(
      validateRegistration({ ...input, familyName: '山田\u3000', givenName: '\u3000太郎' }),
    ).toMatchObject({ ok: true, value: { name: '山田 太郎' } });
  });

  it.each([
    { studentNo: 'ab' },
    { familyName: ' ' },
    { givenName: '　' },
    { familyName: 'あ'.repeat(15) },
    { givenName: 'あ'.repeat(15) },
    { familyKana: '' },
    { givenKana: '　' },
    { familyKana: '山田' },
    { givenKana: 'taro' },
    { familyKana: 'あ'.repeat(21) },
    { gender: '' },
    { grade: 'B5' },
  ])('%o は拒否する', (change) => {
    expect(validateRegistration({ ...input, ...change }).ok).toBe(false);
  });
});

describe('役職と権限', () => {
  it('会計の権限は部員と同じ。ただし役職があるので、棚卸には入れる', () => {
    const treasurer = as('treasurer');

    expect([canAdminister(treasurer), canManagePenalties(treasurer)]).toEqual([false, false]);
    expect(officerSections(treasurer)).toEqual(['squadStats', 'stocktake']);
  });

  it('立ち順と予定を扱えるのは4役と管理者', () => {
    expect(canEditLineups(as('chief_manager'))).toBe(true);
    expect(canEditLineups(as('vice'))).toBe(false);
    expect(canEditLineups(as('vice', { isAdmin: true }))).toBe(true);
  });

  it('集計を見られるのは主将・副務・男女の副将・管理者', () => {
    const viewers = ROLES.filter((role) => canViewStats(as(role)));

    expect(viewers).toEqual(['captain', 'men_vice_captain', 'women_vice_captain', 'vice']);
    expect(canViewStats(as('chief_manager', { isAdmin: true }))).toBe(true);
  });
});

describe('毎日の仕事の権限', () => {
  it('主将・副将・管理者が毎日の仕事ができ、主将と管理者だけが主将だけの操作ができる', () => {
    const daily = ROLES.filter((role) => canRunDailyDuties(as(role)));
    const captainOnly = ROLES.filter((role) => canAdminister(as(role)));

    expect(daily).toEqual(['captain', 'men_vice_captain', 'women_vice_captain']);
    expect(captainOnly).toEqual(['captain']);
    expect(canRunDailyDuties(as('member', { isAdmin: true }))).toBe(true);
    expect(canAdminister(as('men_vice_captain', { isAdmin: true }))).toBe(true);
    expect(canRunDailyDuties(as('men_vice_captain', { approved: false }))).toBe(false);
  });

  it('主務は連絡を入れられるが承認はできない。副務は見るだけ。部員ごとの予定は、だれにも出ない', () => {
    expect(canEnterNotices(as('chief_manager'))).toBe(true);
    expect(canRunDailyDuties(as('chief_manager'))).toBe(false);
    expect(canEnterNotices(as('vice'))).toBe(false);
    expect(canViewNotices(as('vice'))).toBe(true);
    expect(canViewNotices(as('treasurer'))).toBe(false);
    for (const role of ROLES) {
      expect(officerSections(as(role, { isAdmin: true }))).not.toContain('memberSchedule');
    }
  });

  it('主将と副将だけが、連絡と新しい部員の承認待ちを数える。罰の管理は副務と管理者だけ', () => {
    const counts = { notices: 2, members: 1, tasks: 3 };

    expect(waitingCount(as('captain'), counts)).toBe(3);
    expect(waitingCount(as('women_vice_captain'), counts)).toBe(3);
    expect(waitingCount(as('chief_manager'), counts)).toBe(0);
    expect(waitingCount(as('vice'), counts)).toBe(3);
    expect(canManagePenalties(as('captain'))).toBe(false);
    expect(canManagePenalties(as('men_vice_captain'))).toBe(false);
  });
});

describe('選考の権限', () => {
  it('選考を扱えるのは主将・男女の副将・管理者。副務は見るだけで、補充は入れられる', () => {
    const managers = ROLES.filter((role) => canManageSelections(as(role)));

    expect(managers).toEqual(['captain', 'men_vice_captain', 'women_vice_captain']);
    expect(canManageSelections(as('vice'))).toBe(false);
    expect(canViewSelections(as('vice'))).toBe(true);
    expect(canRecordClubTachi(as('vice'))).toBe(true);
    expect(canViewSelections(as('chief_manager'))).toBe(false);
    expect(canViewSelections(as('vice', { approved: false }))).toBe(false);
  });
});

describe('役職の画面の項目', () => {
  it('管理者はすべてで、主将は罰の管理を除くすべて', () => {
    const admin = officerSections(as('member', { isAdmin: true }));

    expect(admin).toEqual([...OFFICER_SECTIONS]);
    expect(officerSections(as('captain'))).toEqual(
      admin.filter((section) => section !== 'penalties' && section !== 'inventory'),
    );
  });

  it('役職ごとに出すものが違う', () => {
    // 副将は、主将の代わりに毎日の仕事（連絡の承認・出欠の判定・名簿・練習の時間）ができる
    const vices = [
      'notices',
      'lineup',
      'clubTachi',
      'attendance',
      'clubSchedule',
      'roster',
      'selections',
      'squadStats',
      'squadLineup',
      'squadAttendance',
      'squadSchedule',
      'stats',
      'export',
      'stocktake',
      'practiceTimes',
    ];
    expect(officerSections(as('men_vice_captain'))).toEqual(vices);
    expect(officerSections(as('women_vice_captain'))).toEqual(vices);
    // 主務は、連絡の承認の画面から連絡とコマを入れられる（承認はしない）
    expect(officerSections(as('chief_manager'))).toEqual([
      'notices',
      'lineup',
      'clubTachi',
      'clubSchedule',
      'squadStats',
      'squadLineup',
      'squadAttendance',
      'squadSchedule',
      'stocktake',
    ]);
    expect(officerSections(as('vice'))).toEqual([
      'notices',
      'clubTachi',
      'penalties',
      'selections',
      'squadStats',
      'squadAttendance',
      'stats',
      'export',
      'inventory',
      'stocktake',
    ]);
    expect(officerSections(as('member'))).toEqual([]);
    // 強練のまとめだけでは、役職の画面を出さない（役職のない部員）
    expect(officerSections(as('member', { approved: false }))).toEqual([]);
    expect(officerSections(as('captain', { approved: false }))).toEqual([]);
  });
});
