import { describe, expect, it } from 'vitest';
import { buildCalendarDay, type CalendarInput } from './calendar.ts';
import { describeEvent, validateEvent, type PracticeEvent } from './event.ts';
import { eventOn, squadEventsOn, resolvePracticePlan, type PracticeException } from './practice.ts';
import {
  canViewSquadAttendance,
  squadAbsenceDeadline,
  squadAbsenceOpen,
  squadCounts,
  squadLabel,
  squadShortLabel,
  validateSquadAbsence,
  type SquadDay,
} from './squad.ts';
import { aMember, anException, NO_KOMA, RULES, TUESDAY } from './testing.ts';

const SATURDAY = '2026-12-12';
const event = (overrides: Partial<PracticeEvent> = {}): PracticeEvent => ({
  title: '男子強練',
  deadline: '13:15',
  startTime: '13:30',
  endTime: '16:00',
  shots: null,
  memo: '',
  squad: 'male',
  ...overrides,
});
const squadException = (date = SATURDAY): PracticeException =>
  anException(date, 'event', { memberId: null, event: event() });
const normalEvent = (date = SATURDAY): PracticeException =>
  anException(date, 'event', {
    memberId: null,
    event: event({ title: '納射会', squad: null, deadline: '09:00', startTime: '09:30' }),
  });

describe('団体メンバーだけの行事', () => {
  it('その日の練習を置き換えない。全員の行事とは別に数える', () => {
    expect(eventOn(SATURDAY, [squadException()])).toBeNull();
    expect(squadEventsOn(SATURDAY, [squadException()]).map((e) => e.title)).toEqual(['男子強練']);
    expect(eventOn(SATURDAY, [squadException(), normalEvent()])?.title).toBe('納射会');
    expect(squadEventsOn(SATURDAY, [squadException(), normalEvent()])).toHaveLength(1);
  });

  it('強練だけの日は、ふだんの練習日にならない（団体メンバーでない人の判定はしない）', () => {
    const plan = resolvePracticePlan({
      date: SATURDAY,
      memberId: 'm1',
      rules: [],
      koma: NO_KOMA,
      exceptions: [squadException()],
    });
    expect(plan).toBeNull();
  });

  it('ふだんの練習がある日は、ふだんの練習のまま', () => {
    const plan = resolvePracticePlan({
      date: TUESDAY,
      memberId: 'm1',
      rules: RULES,
      koma: NO_KOMA,
      exceptions: [squadException(TUESDAY)],
    });
    expect(plan?.event).toBeNull();
    expect(plan?.part).toBe('first');
  });

  it('入力の「参加する人」を確かめる', () => {
    const base = {
      date: SATURDAY,
      title: '強練',
      deadline: '09:00',
      startTime: '09:30',
      clubPractice: 'on',
    };
    const options = { today: TUESDAY, allowPast: false };
    expect(validateEvent({ ...base, participants: 'male' }, options)).toMatchObject({
      ok: true,
      value: { event: { squad: 'male' } },
    });
    expect(validateEvent({ ...base, participants: 'all' }, options)).toMatchObject({
      ok: true,
      value: { event: { squad: null } },
    });
    expect(validateEvent(base, options)).toMatchObject({
      ok: true,
      value: { event: { squad: null } },
    });
    expect(validateEvent({ ...base, participants: 'weird' }, options)).toMatchObject({ ok: false });
  });

  it('画面に出す名前と時刻', () => {
    expect(squadLabel(event())).toBe('男子強練');
    expect(squadLabel(event({ squad: 'both' }))).toBe('男女合同強練');
    expect(squadLabel(event({ squad: 'female' }))).toBe('女子強練');
    expect(squadShortLabel(event({ squad: 'both' }))).toBe('合同強練');
    expect(describeEvent(event())).toBe('13:15集合・13:30開始・16:00終了');
  });
});

describe('1日に最大3つの強練', () => {
  const female = anException(SATURDAY, 'event', {
    memberId: null,
    event: event({ title: '女子強練', squad: 'female', startTime: '17:00' }),
  });

  it('男子・女子・男女合同を、別々の行事として数える', () => {
    const both = anException(SATURDAY, 'event', {
      memberId: null,
      event: event({ title: '合同', squad: 'both' }),
    });
    const list = squadEventsOn(SATURDAY, [squadException(), female, both, normalEvent()]);
    expect(list.map((entry) => entry.squad)).toEqual(['male', 'female', 'both']);
    expect(eventOn(SATURDAY, [squadException(), female])).toBeNull();
  });

  it('カレンダーは、強練を時刻の順に重ねて出す。団体メンバーの対象ごとに「参加」か「団体のみ」', () => {
    const days: SquadDay[] = [
      {
        id: 'e1',
        date: SATURDAY,
        event: event() as SquadDay['event'],
        mine: true,
        absent: false,
        reason: '',
      },
      {
        id: 'e2',
        date: SATURDAY,
        event: female.event as SquadDay['event'],
        mine: false,
        absent: false,
        reason: '',
      },
    ];
    const input: CalendarInput = {
      today: TUESDAY,
      member: aMember(),
      rules: RULES,
      koma: NO_KOMA,
      exceptions: [squadException(), female],
      attendance: [],
      penalties: [],
      noticeDays: [],
      komaDays: [],
      joinDays: [],
      squadDays: days,
    };
    expect(buildCalendarDay(input, SATURDAY).squads.map((entry) => entry.state)).toEqual([
      'join',
      'only',
    ]);
  });
});

describe('欠席の連絡', () => {
  it('前日まで連絡・取り消しができる', () => {
    expect(squadAbsenceOpen(SATURDAY, '2026-12-11')).toBe(true);
    expect(squadAbsenceOpen(SATURDAY, SATURDAY)).toBe(false);
    expect(squadAbsenceDeadline(SATURDAY)).toBe('2026-12-11');
    expect(squadAbsenceDeadline('2027-01-01')).toBe('2026-12-31');
  });

  it('欠席には理由がいる。取り消しには、いらない', () => {
    expect(validateSquadAbsence({ absent: true, reason: ' 授業のため ' })).toEqual({
      ok: true,
      value: { absent: true, reason: '授業のため' },
    });
    expect(validateSquadAbsence({ absent: true, reason: '  ' })).toMatchObject({ ok: false });
    expect(validateSquadAbsence({ absent: true, reason: 'あ'.repeat(101) })).toMatchObject({
      ok: false,
    });
    expect(validateSquadAbsence({ absent: false, reason: '' })).toEqual({
      ok: true,
      value: { absent: false, reason: '' },
    });
    expect(validateSquadAbsence({ absent: 'yes', reason: '' })).toMatchObject({ ok: false });
  });
});

describe('取りまとめを見られる人', () => {
  const who = (role: Parameters<typeof canViewSquadAttendance>[0]['role'], isAdmin = false) => ({
    ...aMember(),
    role,
    isAdmin,
  });

  it('男子強練は主将、女子強練は女子副将、男女合同は両方。管理者も', () => {
    expect(canViewSquadAttendance(who('captain'), 'male')).toBe(true);
    expect(canViewSquadAttendance(who('captain'), 'female')).toBe(false);
    expect(canViewSquadAttendance(who('women_vice_captain'), 'female')).toBe(true);
    expect(canViewSquadAttendance(who('women_vice_captain'), 'male')).toBe(false);
    expect(canViewSquadAttendance(who('captain'), 'both')).toBe(true);
    expect(canViewSquadAttendance(who('women_vice_captain'), 'both')).toBe(true);
    expect(canViewSquadAttendance(who('member', true), 'female')).toBe(true);
    expect(canViewSquadAttendance(who('men_vice_captain'), 'male')).toBe(false);
    expect(canViewSquadAttendance(who('vice'), 'male')).toBe(false);
  });

  it('参加・欠席の人数', () => {
    expect(
      squadCounts([
        { memberId: 'a', name: 'a', absent: false, reason: '' },
        { memberId: 'b', name: 'b', absent: true, reason: '授業' },
        { memberId: 'c', name: 'c', absent: false, reason: '' },
      ]),
    ).toEqual({ joining: 2, absent: 1, members: 3 });
  });
});

describe('出欠カレンダーの強練', () => {
  const day = (overrides: Partial<SquadDay> = {}): SquadDay => ({
    id: 'e1',
    date: SATURDAY,
    event: event() as SquadDay['event'],
    mine: true,
    absent: false,
    reason: '',
    ...overrides,
  });
  const input = (squadDays: SquadDay[]): CalendarInput => ({
    today: TUESDAY,
    member: aMember(),
    rules: RULES,
    koma: NO_KOMA,
    exceptions: [squadException()],
    attendance: [],
    penalties: [],
    noticeDays: [],
    komaDays: [],
    joinDays: [],
    squadDays,
  });

  it('団体メンバーははじめから「参加」。欠席を連絡したら「欠席」。ほかの人は「団体のみ」', () => {
    expect(buildCalendarDay(input([day()]), SATURDAY).squads[0]).toEqual({
      label: '男子強練',
      short: '男子強練',
      state: 'join',
    });
    expect(buildCalendarDay(input([day({ absent: true })]), SATURDAY).squads[0]?.state).toBe(
      'absent',
    );
    expect(buildCalendarDay(input([day({ mine: false })]), SATURDAY).squads[0]?.state).toBe('only');
    expect(buildCalendarDay(input([]), SATURDAY).squads).toEqual([]);
  });

  it('強練がある日は押して開ける', () => {
    expect(buildCalendarDay(input([day()]), SATURDAY).tap).toBe('squad');
    expect(buildCalendarDay(input([day({ date: TUESDAY })]), TUESDAY).squads[0]?.state).toBe(
      'join',
    );
  });
});
