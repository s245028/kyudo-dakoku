// 罰の履歴。終わった罰も含めて、罰1件の「流れ」（できごとの並び）を組み立てる
import { addDays, daysBetween, shortDate, type PracticeDate } from './date.ts';

/** 罰がついた日（`countedFrom` があればその日）から今日までの日数。まだついていなければ 0 */
export function penaltyElapsedDays(input: {
  date: PracticeDate;
  countedFrom?: PracticeDate | null | undefined;
  today: PracticeDate;
}): number {
  return Math.max(0, daysBetween(input.countedFrom ?? input.date, input.today));
}

/** 経過日数の目盛りで、埋めるマスの数。2倍になった日に1マスに戻り、2倍の前日に全部埋まる */
export function elapsedMarks(elapsedDays: number, doublingDays: number): number {
  return (elapsedDays % doublingDays) + 1;
}

/** 履歴の元になる、罰1件とやることの記録。名前は呼ぶ側で引いておく */
export type PenaltyHistoryInput = {
  id: string;
  memberId: string;
  date: PracticeDate;
  reason: string;
  memo: string;
  baseCount: number;
  countedFrom: PracticeDate | null;
  /** 自動（打刻・夜の判定）でついた罰か */
  automatic: boolean;
  /** つけた人の名前。分からなければ null */
  createdBy: string | null;
  /** 取り消した日。取り消していなければ null */
  canceledOn: PracticeDate | null;
  canceledBy: string | null;
  tasks: readonly {
    content: string;
    assignedOn: PracticeDate;
    assignedBy: string | null;
    doneOn: PracticeDate | null;
    doneBy: string | null;
  }[];
};

export type HistoryEventKind =
  'start' | 'recount' | 'assign' | 'double' | 'done' | 'cancel' | 'now';

export type HistoryEvent = {
  date: PracticeDate;
  kind: HistoryEventKind;
  /** 「罰がつく」「2倍になる」など。1行目 */
  title: string;
  /** 2行目。なければ空 */
  detail: string;
};

export type PenaltyStatus = 'open' | 'done' | 'canceled';

export type PenaltyHistory = {
  status: PenaltyStatus;
  events: HistoryEvent[];
  /** 倍になった分も含めた、いちばん多かったときの個数 */
  maxCount: number;
  /** 今日の残り。終わった罰・取り消した罰は 0 */
  remaining: number;
  /** 消化した個数 */
  paid: number;
  /** 終わった日（最後の消化の日、または取り消した日）。残っていれば null */
  endedOn: PracticeDate | null;
  /** 罰がついた日から終わるまでの日数。残っていれば null */
  daysToEnd: number | null;
};

/** 同じ日のできごとの並び */
const KIND_ORDER: Record<HistoryEventKind, number> = {
  start: 0,
  recount: 1,
  assign: 2,
  double: 3,
  done: 4,
  cancel: 5,
  now: 6,
};

/**
 * 罰1件の流れを組み立てる。2倍になる日と個数は `countPenalty` と同じ規則
 * （倍になる日より前に消化した分は、先に引く）で、最後の残りが一致する。
 */
export function buildPenaltyHistory(
  input: PenaltyHistoryInput,
  today: PracticeDate,
  doublingDays: number,
): PenaltyHistory {
  if (!Number.isInteger(doublingDays) || doublingDays < 1) {
    throw new RangeError(`倍になる日数が正しくありません: ${doublingDays}`);
  }
  const counted = input.countedFrom ?? input.date;
  const doneDates = input.tasks.flatMap((task) => (task.doneOn ? [task.doneOn] : [])).toSorted();
  // 取り消した罰は、取り消した日までの流れだけを見せる
  const horizon = input.canceledOn !== null && input.canceledOn < today ? input.canceledOn : today;
  const elapsed = Math.max(0, daysBetween(counted, horizon));

  const events: HistoryEvent[] = [];
  const recorder = input.automatic ? '自動（打刻）' : input.createdBy;
  events.push({
    date: input.date,
    kind: 'start',
    title: `罰がつく：${input.reason} ${input.baseCount}個`,
    detail: [recorder ? `記録：${recorder}` : '', input.memo ? `メモ：${input.memo}` : '']
      .filter(Boolean)
      .join('　'),
  });
  if (input.countedFrom) {
    events.push({
      date: input.countedFrom,
      kind: 'recount',
      title: `${shortDate(input.countedFrom)}から数え直し`,
      detail: '',
    });
  }
  for (const task of input.tasks) {
    events.push({
      date: task.assignedOn,
      kind: 'assign',
      title: `やることを決める「${task.content}」`,
      detail: task.assignedBy ? `決めた人：${task.assignedBy}` : '',
    });
  }

  let remaining = input.baseCount;
  let maxCount = remaining;
  let settled = 0;
  for (let period = 1; period <= Math.floor(elapsed / doublingDays); period++) {
    const doublesOn = addDays(counted, period * doublingDays);
    while (settled < doneDates.length && doneDates[settled]! < doublesOn) {
      remaining -= 1;
      settled += 1;
    }
    if (remaining <= 0) break;
    events.push({
      date: doublesOn,
      kind: 'double',
      title: `2倍になる：${remaining}個 → ${remaining * 2}個`,
      detail: `${doublingDays}日たっても残っていたため`,
    });
    remaining *= 2;
    maxCount = Math.max(maxCount, remaining);
  }
  remaining -= doneDates.length - settled;
  remaining = Math.max(0, remaining);

  const doneTasks = input.tasks
    .filter((task) => task.doneOn !== null)
    .toSorted((a, b) => (a.doneOn! < b.doneOn! ? -1 : a.doneOn! > b.doneOn! ? 1 : 0));
  const lastDoneIndex = remaining === 0 && !input.canceledOn ? doneTasks.length - 1 : -1;
  doneTasks.forEach((task, index) =>
    events.push({
      date: task.doneOn!,
      kind: 'done',
      title: `消化「${task.content}」${index === lastDoneIndex ? ' → 罰が終わる' : ''}`,
      detail: task.doneBy ? `確認：${task.doneBy}` : '',
    }),
  );

  if (input.canceledOn) {
    events.push({
      date: input.canceledOn,
      kind: 'cancel',
      title: '取り消し',
      detail: input.canceledBy ? `取り消した人：${input.canceledBy}` : '',
    });
  }

  const status: PenaltyStatus = input.canceledOn ? 'canceled' : remaining === 0 ? 'done' : 'open';
  const endedOn =
    status === 'canceled'
      ? input.canceledOn
      : status === 'done'
        ? (doneDates[doneDates.length - 1] ?? null)
        : null;

  if (status === 'open') {
    const open = input.tasks.filter((task) => task.doneOn === null).map((task) => task.content);
    const undecided = Math.max(0, remaining - open.length);
    const parts = [...open, ...(undecided > 0 ? [`未定${undecided}個`] : [])];
    events.push({
      date: today,
      kind: 'now',
      title: `残り${remaining}個`,
      detail: parts.length > 0 ? `やること：${parts.join('、')}` : '',
    });
  }

  events.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : KIND_ORDER[a.kind] - KIND_ORDER[b.kind],
  );
  return {
    status,
    events,
    maxCount,
    remaining: status === 'canceled' ? 0 : remaining,
    paid: doneDates.length,
    endedOn,
    daysToEnd: endedOn ? Math.max(0, daysBetween(input.date, endedOn)) : null,
  };
}
