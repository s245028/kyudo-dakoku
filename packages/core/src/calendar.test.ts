import { describe, expect, it } from 'vitest';
import {
  addMonths,
  buildCalendarDay,
  buildCalendarMonth,
  calendarMonthBounds,
  describeAttendanceResult,
  fillOf,
  monthDates,
  weekColumnOf,
  weekHeaders,
  type CalendarInput,
} from './calendar.ts';
import { toInstant } from './date.ts';
import { upcomingJoinDays } from './join.ts';
import { upcomingKomaDays } from './koma-request.ts';
import { upcomingNoticeDays, type NoticeContext } from './notice.ts';
import type { PracticeException } from './practice.ts';
import { DEFAULT_SETTINGS } from './settings.ts';
import { aMember, anException, NO_KOMA, RULES, TUESDAY } from './testing.ts';

/** 練習のある火曜日 */
const TODAY = TUESDAY;
const THURSDAY = '2026-12-03';
/** 今日から16日先の練習日。連絡できる範囲の外 */
const LATER = '2026-12-17';
/** 連絡できる最後の日（14日先）の練習日 */
const LAST_DAY = '2026-12-15';
const PAST_SUNDAY = '2026-11-29';
const PAST_MONDAY = '2026-11-30';

/** 火曜の昼を今として、本人の画面と同じ作り方でカレンダーの入力を作る */
function inputOf(
  exceptions: PracticeException[] = [],
  overrides: Partial<CalendarInput> = {},
): CalendarInput {
  const member = overrides.member ?? aMember();
  const context: NoticeContext = {
    member,
    now: toInstant(TODAY, '12:00'),
    rules: RULES,
    koma: NO_KOMA,
    exceptions,
    settings: DEFAULT_SETTINGS,
    enteredToday: false,
  };
  return {
    today: TODAY,
    member,
    rules: RULES,
    koma: NO_KOMA,
    exceptions,
    attendance: [],
    penalties: [],
    noticeDays: upcomingNoticeDays(context),
    komaDays: upcomingKomaDays(context),
    joinDays:
      member.status === 'retired' ? upcomingJoinDays({ ...context, memberId: member.id }) : [],
    ...overrides,
  };
}

const sentNotice = (
  date: string,
  kind: 'absent_notice' | 'late_notice',
  approval: 'pending' | 'approved' | 'rejected' | null,
) =>
  anException(date, kind, {
    memo: '授業のため',
    contactedAt: toInstant(TODAY, '09:00'),
    approval,
    selfSubmitted: true,
  });

const komaRequest = (date: string, approval: 'pending' | 'approved' | 'rejected') =>
  anException(date, 'koma5', { memo: '補講', approval, contactedAt: toInstant(TODAY, '09:00') });

const attended = (date: string, result: CalendarInput['attendance'][number]['result']) => ({
  date,
  result,
  lateMinutes: null,
});

describe('月', () => {
  it('月の全部の日を、1日から月末まで返す', () => {
    const days = monthDates('2026-12');

    expect(days).toHaveLength(31);
    expect(days[0]).toBe('2026-12-01');
    expect(days.at(-1)).toBe('2026-12-31');
    expect(monthDates('2028-02')).toHaveLength(29);
  });

  it('月を移動する。年をまたぐ', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', 0)).toBe('2026-12');
  });

  it('週の中での列を返す。月曜はじまりと日曜はじまり', () => {
    expect(weekColumnOf('2026-11-30', 'monday')).toBe(0);
    expect(weekColumnOf('2026-12-06', 'monday')).toBe(6);
    expect(weekColumnOf('2026-12-06', 'sunday')).toBe(0);
    expect(weekColumnOf('2026-12-05', 'sunday')).toBe(6);
  });

  it('見出しの曜日を、週の始まりの順に返す', () => {
    expect(
      weekHeaders('monday')
        .map((header) => header.label)
        .join(''),
    ).toBe('月火水木金土日');
    expect(
      weekHeaders('sunday')
        .map((header) => header.label)
        .join(''),
    ).toBe('日月火水木金土');
    expect(weekHeaders('sunday')[0]?.weekday).toBe(0);
  });

  it('前は記録のある最初の月まで、先は今月から12か月先まで（部の予定を先まで見られる）', () => {
    expect(calendarMonthBounds({ today: TODAY, firstRecordDate: '2026-09-14' })).toEqual({
      first: '2026-09',
      last: '2027-12',
    });
    expect(calendarMonthBounds({ today: TODAY, firstRecordDate: null })).toEqual({
      first: '2026-12',
      last: '2027-12',
    });
    expect(calendarMonthBounds({ today: '2026-12-25', firstRecordDate: null }).last).toBe(
      '2027-12',
    );
  });
});

describe('終わった日の塗りと印', () => {
  it('出席は出席、遅刻は連絡の有無を問わず遅刻、欠席も同じ', () => {
    expect(fillOf('present')).toBe('present');
    for (const result of ['late', 'late_notified', 'late_notice_overdue'] as const) {
      expect(fillOf(result)).toBe('late');
    }
    for (const result of [
      'absent_unexcused',
      'absent_notified',
      'absent_notice_overdue',
    ] as const) {
      expect(fillOf(result)).toBe('absent');
    }
  });

  it('対象外と未判定は塗らず、日付を薄くする', () => {
    expect(fillOf('exempt')).toBeNull();
    const day = buildCalendarDay(
      inputOf([], { attendance: [attended(PAST_MONDAY, 'exempt')] }),
      PAST_MONDAY,
    );

    expect(day).toMatchObject({ fill: null, faded: true, tap: 'result' });
  });

  it('塗った日は濃いまま、押すと結果が開く', () => {
    const day = buildCalendarDay(
      inputOf([], { attendance: [attended(PAST_MONDAY, 'late_notified')] }),
      PAST_MONDAY,
    );

    expect(day).toMatchObject({ fill: 'late', faded: false, tap: 'result', bands: [] });
  });

  it('手動判定の結果は、渡された最終の結果で塗る', () => {
    const day = buildCalendarDay(
      inputOf([], { attendance: [attended(PAST_MONDAY, 'present')] }),
      PAST_MONDAY,
    );

    expect(day.fill).toBe('present');
  });

  it('結果の文字。遅刻は分も出す', () => {
    expect(describeAttendanceResult('late', 12)).toBe('遅刻（連絡なし）・12分');
    expect(describeAttendanceResult('late_notified', 5)).toBe('遅刻（連絡済）・5分');
    expect(describeAttendanceResult('absent_unexcused', null)).toBe('無断欠席');
    expect(describeAttendanceResult('present', null)).toBe('出席');
  });
});

describe('罰', () => {
  it('部活のない日についた罰も出し、塗りは変えない', () => {
    const day = buildCalendarDay(
      inputOf([], { penalties: [{ date: PAST_SUNDAY, reason: '出しっぱなし' }] }),
      PAST_SUNDAY,
    );

    expect(day).toMatchObject({ penalty: true, fill: null, tap: 'result' });
  });

  it('出席した日に罰がついても、塗りは出席のまま', () => {
    const day = buildCalendarDay(
      inputOf([], {
        attendance: [attended(PAST_MONDAY, 'present')],
        penalties: [{ date: PAST_MONDAY, reason: '出しっぱなし' }],
      }),
      PAST_MONDAY,
    );

    expect(day).toMatchObject({ penalty: true, fill: 'present' });
  });

  it('罰のない日は印を出さない', () => {
    expect(buildCalendarDay(inputOf(), PAST_MONDAY).penalty).toBe(false);
  });
});

describe('これからの日の帯', () => {
  it('連絡は、承認待ちが点線・承認済みが実線・却下が赤い枠', () => {
    const band = (approval: 'pending' | 'approved' | 'rejected') =>
      buildCalendarDay(inputOf([sentNotice(THURSDAY, 'late_notice', approval)]), THURSDAY).bands;

    expect(band('pending')).toEqual([{ kind: 'notice', label: '遅刻', state: 'pending' }]);
    expect(band('approved')).toEqual([{ kind: 'notice', label: '遅刻', state: 'approved' }]);
    expect(band('rejected')).toEqual([{ kind: 'notice', label: '却下', state: 'rejected' }]);
  });

  it('締め切り後の連絡は、承認済みと同じ扱い', () => {
    const late = anException(TODAY, 'absent_notice', {
      memo: '寝坊',
      contactedAt: toInstant(TODAY, '16:30'),
      approval: null,
      selfSubmitted: true,
    });
    const day = buildCalendarDay(inputOf([late]), TODAY);

    expect(day.bands).toEqual([{ kind: 'notice', label: '欠席', state: 'approved' }]);
  });

  it('前後半の変更は、変更後の区分を出す。いつもの区分は出さない', () => {
    const day = buildCalendarDay(inputOf([komaRequest(THURSDAY, 'pending')]), THURSDAY);

    expect(day.bands).toEqual([{ kind: 'koma', label: '→後半', state: 'pending' }]);
    expect(buildCalendarDay(inputOf(), THURSDAY).bands).toEqual([]);
  });

  it('却下された申請は赤い枠', () => {
    const day = buildCalendarDay(inputOf([komaRequest(THURSDAY, 'rejected')]), THURSDAY);

    expect(day.bands).toEqual([{ kind: 'koma', label: '却下', state: 'rejected' }]);
  });

  it('連絡と申請の両方があれば2本並べる', () => {
    const day = buildCalendarDay(
      inputOf([sentNotice(THURSDAY, 'late_notice', 'approved'), komaRequest(THURSDAY, 'approved')]),
      THURSDAY,
    );

    expect(day.bands.map((band) => band.kind)).toEqual(['notice', 'koma']);
  });

  it('何も出していない練習日は帯がなく、押すと操作が開く', () => {
    expect(buildCalendarDay(inputOf(), THURSDAY)).toMatchObject({
      bands: [],
      faded: false,
      tap: 'edit',
    });
  });

  it('今日は判定が出るまでは帯、判定が出たら塗りに変わる', () => {
    const exceptions = [sentNotice(TODAY, 'late_notice', 'approved')];
    const before = buildCalendarDay(inputOf(exceptions), TODAY);
    const after = buildCalendarDay(
      inputOf(exceptions, { attendance: [attended(TODAY, 'late_notified')] }),
      TODAY,
    );

    expect(before).toMatchObject({ today: true, fill: null });
    expect(before.bands).toHaveLength(1);
    expect(after).toMatchObject({ today: true, fill: 'late', bands: [], tap: 'result' });
  });

  it('今日の「未到着」は、まだ判定が出ていない', () => {
    const day = buildCalendarDay(
      inputOf([], { attendance: [attended(TODAY, 'not_arrived')] }),
      TODAY,
    );

    expect(day).toMatchObject({ fill: null, tap: 'edit' });
  });
});

describe('練習のない日・行事・先の日', () => {
  it('部全体の休みは日付を薄くして「休み」。押しても何も開かない', () => {
    const day = buildCalendarDay(
      inputOf([anException(THURSDAY, 'day_off', { memberId: null })]),
      THURSDAY,
    );

    expect(day).toMatchObject({ faded: true, restLabel: true, tap: null, bands: [] });
  });

  it('日曜など練習のない曜日は、薄くするだけで「休み」とは書かない', () => {
    expect(buildCalendarDay(inputOf(), '2026-12-06')).toMatchObject({
      faded: true,
      restLabel: false,
      tap: null,
    });
  });

  it('行事の日は行事名を出し、「休み」とは書かない', () => {
    const event = anException('2026-12-06', 'event', {
      memberId: null,
      event: {
        title: '納射会',
        deadline: '09:00',
        startTime: '09:30',
        endTime: null,
        shots: null,
        memo: '',
      },
    });
    const day = buildCalendarDay(inputOf([event]), '2026-12-06');

    expect(day).toMatchObject({ eventTitle: '納射会', restLabel: false });
  });

  it('15日より先の練習日は薄くして、押すと「まだ連絡できません」', () => {
    expect(buildCalendarDay(inputOf(), LATER)).toMatchObject({
      faded: true,
      tap: 'later',
      bands: [],
      restLabel: false,
    });
  });

  it('連絡できる最後の日（14日先）は、まだ操作できる', () => {
    expect(buildCalendarDay(inputOf(), LAST_DAY).tap).toBe('edit');
  });

  it('個人の休みの日は塗らず、薄くする', () => {
    const day = buildCalendarDay(inputOf([anException(THURSDAY, 'day_off')]), THURSDAY);

    expect(day).toMatchObject({ faded: true, tap: null });
  });
});

describe('引退した人と承認前の人', () => {
  const retired = aMember({ status: 'retired', retiredOn: '2026-11-01' });

  it('参加を登録した日に「参加」の帯を出す', () => {
    const joined = anException(THURSDAY, 'join');
    const day = buildCalendarDay(inputOf([joined], { member: retired }), THURSDAY);

    expect(day.bands).toEqual([{ kind: 'join', label: '参加', state: 'approved' }]);
  });

  it('参加を登録していない日は帯がなく、押すと登録できる', () => {
    expect(buildCalendarDay(inputOf([], { member: retired }), THURSDAY)).toMatchObject({
      bands: [],
      tap: 'edit',
    });
  });

  it('承認前の人は、練習日を押しても「まだ連絡できません」', () => {
    const pending = aMember({ approved: false });

    expect(buildCalendarDay(inputOf([], { member: pending }), THURSDAY)).toMatchObject({
      tap: 'later',
      bands: [],
    });
  });
});

describe('月ぶんの組み立て', () => {
  it('その月の日数ぶん、日付の順に返す', () => {
    const days = buildCalendarMonth(inputOf(), '2026-12');

    expect(days).toHaveLength(31);
    expect(days.map((day) => day.date)).toEqual(monthDates('2026-12'));
    expect(days.filter((day) => day.today).map((day) => day.date)).toEqual([TODAY]);
  });
});
