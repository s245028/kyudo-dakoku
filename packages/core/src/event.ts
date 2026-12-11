// 行事の日（例会、射会など）。その日は全員が行事の時刻で練習する
import { isClockTime, isPracticeDate, type ClockTime, type PracticeDate } from './date.ts';
import { invalid, type Validated } from './validation.ts';

export const EVENT_TITLE_MAX_LENGTH = 30;
export const EVENT_MEMO_MAX_LENGTH = 200;
export const EVENT_MAX_SHOTS = 200;

/** 団体メンバーだけの行事（強練）の対象。男子・女子・男女合同 */
export const SQUAD_SCOPES = ['male', 'female', 'both'] as const;
export type SquadScope = (typeof SQUAD_SCOPES)[number];

export const SQUAD_SCOPE_LABELS: Record<SquadScope, string> = {
  male: '男子',
  female: '女子',
  both: '男女合同',
};

export type PracticeEvent = {
  title: string;
  /** 集合時刻。これを過ぎた入室は遅刻。部活なしの行事は null */
  deadline: ClockTime | null;
  /** 練習の開始時刻。部活なしの行事は null */
  startTime: ClockTime | null;
  /** 決めていなければ null */
  endTime: ClockTime | null;
  /** 1人が引く射数。決めていなければ null */
  shots: number | null;
  /** 練習の内容。なければ空 */
  memo: string;
  /**
   * 参加する人。なければ（null）全員で、その日の練習を置き換える。
   * 団体メンバーだけの行事（強練）は、その日の練習を置き換えず、同じ日に2つある形になる
   */
  squad?: SquadScope | null;
  /**
   * この日の部活があるか。なければ（false）全員の休みと同じで、判定・罰・遅刻前の通知・立ち順がない（打刻はできる）。
   * 省略は「あり」。団体メンバーだけの行事（強練）は、いつも「あり」
   */
  clubPractice?: boolean;
};

/** 部活ありの行事。集合・開始の時刻が必ずある */
export type ClubPracticeEvent = PracticeEvent & { deadline: ClockTime; startTime: ClockTime };

/** その行事の日に、部活があるか */
export const hasClubPractice = (event: PracticeEvent): event is ClubPracticeEvent =>
  event.clubPractice !== false;

export type EventInput = { date: PracticeDate; event: PracticeEvent };

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** 行事の入力を確かめる。 */
export function validateEvent(
  input: Readonly<Record<string, unknown>>,
  options: {
    today: PracticeDate;
    /** 過ぎた日を変えられる人（主将と管理者）か */
    allowPast: boolean;
  },
): Validated<EventInput> {
  const date = text(input['date']);
  const title = text(input['title']).replace(/\s+/g, ' ');
  const deadline = text(input['deadline']);
  const startTime = text(input['startTime']);
  const endTime = text(input['endTime']) || null;
  const participants = text(input['participants']) || 'all';
  const squad = SQUAD_SCOPES.find((scope) => scope === participants) ?? null;
  const rawClub = text(input['clubPractice']);
  const clubPractice = squad ? true : rawClub === 'on' ? true : rawClub === 'off' ? false : null;
  const rawShots = text(input['shots']);
  const shots = rawShots === '' ? null : Number(rawShots);

  if (participants !== 'all' && !squad) return invalid('参加する人の指定が正しくありません。');
  if (!isPracticeDate(date)) return invalid('日付を入れてください。');
  if (!options.allowPast && date < options.today) {
    return invalid('今日より前の予定は、主将か管理者が変えます。');
  }
  if (!title || title.length > EVENT_TITLE_MAX_LENGTH) {
    return invalid(`行事の名前を${EVENT_TITLE_MAX_LENGTH}文字までで入れてください。`);
  }
  if (clubPractice === null) return invalid('この日の部活を選んでください。');
  const memo = text(input['memo']).slice(0, EVENT_MEMO_MAX_LENGTH);
  // 部活なしの日は、時刻と射数を持たない（判定しないので）
  if (!clubPractice) {
    return {
      ok: true,
      value: {
        date,
        event: {
          title,
          deadline: null,
          startTime: null,
          endTime: null,
          shots: null,
          memo,
          squad,
          clubPractice: false,
        },
      },
    };
  }
  if (!isClockTime(deadline) || !isClockTime(startTime)) {
    return invalid('集合時刻と練習開始の時刻を入力してください。');
  }
  if (endTime !== null && !(isClockTime(endTime) && endTime > startTime)) {
    return invalid('練習の終了は、開始より後の時刻にしてください。');
  }
  if (shots !== null && !(Number.isInteger(shots) && shots >= 1 && shots <= EVENT_MAX_SHOTS)) {
    return invalid(`射数は1〜${EVENT_MAX_SHOTS}の整数にしてください。`);
  }
  return {
    ok: true,
    value: {
      date,
      event: { title, deadline, startTime, endTime, shots, memo, squad, clubPractice: true },
    },
  };
}

/** 画面に出す行事の時刻と射数。`09:00集合・09:30開始・12:00終了・20射` */
export function describeEvent({
  deadline,
  startTime,
  endTime,
  shots,
  clubPractice,
}: PracticeEvent): string {
  if (clubPractice === false) return '部活なし';
  return [
    ...(deadline ? [`${deadline}集合`] : []),
    ...(startTime ? [`${startTime}開始`] : []),
    ...(endTime ? [`${endTime}終了`] : []),
    ...(shots ? [`${shots}射`] : []),
  ].join('・');
}

/**
 * 開始〜終了の言い方。`13:30〜16:00`、終わりがなければ `13:30〜`、開始がなければ `〜16:00`。
 * どちらもなければ null（「null〜」のような文字を出さないため、呼ぶ側で欄ごと省く）
 */
export function clockRange(
  startTime: ClockTime | null | undefined,
  endTime: ClockTime | null | undefined,
): string | null {
  if (!startTime && !endTime) return null;
  return `${startTime ?? ''}〜${endTime ?? ''}`;
}
