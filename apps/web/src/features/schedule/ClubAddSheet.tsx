import {
  checkSquadAdditions,
  EVENT_MAX_SHOTS,
  EVENT_TITLE_MAX_LENGTH,
  groupConsecutive,
  KOMA_SCHEDULE_KINDS,
  scheduleLabel,
  squadItemLabel,
  SQUAD_SCOPE_LABELS,
  type ScheduleEntry,
  type SquadScope,
  type StoredClubEvent,
} from '@kyudo/core';
import { useCallback, useState, type FormEvent } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { Switch } from '../../components/Switch.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { TimeField } from '../../components/TimeField.tsx';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadNoticeCount } from '../../lib/queries.ts';
import type { RunAction } from '../../lib/useAction.ts';
import { ADD_KIND_LABELS, type AddKind } from './addKinds.ts';
import { ClubPracticeChoice, type ClubPracticeValue } from './ClubPracticeChoice.tsx';
import { useRemote } from '../../lib/useRemote.ts';

/** 強練のはじめの時間 */
const DAY_MODE_LABELS = { one: '1日だけ', multi: '複数の日を選ぶ' } as const;

const SQUAD_PRESETS = ['13:00', '13:30', '17:00'];

const datesText = (dates: readonly string[]) =>
  dates.length <= 3
    ? dates.map(dateWithWeekday).join('、')
    : `${dateWithWeekday(dates[0]!)}〜 ${dates.length}日`;

/** 足すと変わること */
function effectsOf(
  kind: AddKind,
  scope: SquadScope,
  days: number,
  club: ClubPracticeValue | null,
): string[] {
  switch (kind) {
    case 'rest':
      return [
        `${days}日は練習なし。打刻しても出欠・罰はつきません`,
        '立ち順・立ちの記録は、この日は作りません',
      ];
    case 'koma':
      return ['コマ表の授業の扱いが、この日だけ変わります（出欠の判定の時刻に影響）'];
    case 'squad':
      return [
        `${SQUAD_SCOPE_LABELS[scope]}の団体メンバーだけの練習日になります（ほかの人の練習は変わりません）`,
        'はじめから参加。来られないときだけ前日までに欠席を連絡します（承認なし・出欠の罰なし）',
      ];
    case 'event':
      return club === 'off'
        ? ['この日は練習なし。打刻しても出欠・罰はつきません（行事の名前だけカレンダーに出ます）']
        : ['全員がこの時刻で出欠を判定します。曜日の練習や全員の休みより優先します'];
  }
}

type DayTimes = { deadline: string; startTime: string; endTime: string };

/** 部員に通知で知らせる一言。`12/9〜12/11 休み` */
function summaryOf(kind: AddKind, scope: SquadScope, dates: readonly string[]): string {
  const name = kind === 'squad' ? squadItemLabel(scope) : ADD_KIND_LABELS[kind];
  const first = dateWithWeekday(dates[0]!);
  return dates.length === 1 ? `${first} ${name}` : `${first}ほか${dates.length}日 ${name}`;
}

/** 足す日に、部員から出ている連絡・申請の数。数えられない人・0件のときは何も出さない */
function NoticeCount({ dates }: { dates: string }) {
  const load = useCallback(() => loadNoticeCount(dates.split(',').filter(Boolean)), [dates]);
  const { data } = useRemote(load);
  if (typeof data !== 'number' || data === 0) return null;
  return <li>この日に出ている連絡・申請 {data}件（そのまま残ります）</li>;
}

/**
 * 部の予定を足す画面（シート）。カレンダーで選んだ日に、休み・強練・休講/補講・行事を足す。
 * 足す前に、変わることと、足せない日・重なる日を知らせる
 */
export function ClubAddSheet({
  open,
  initialKind,
  dates,
  earliest,
  events,
  entries,
  sending,
  error,
  run,
  onClose,
  onAdded,
  onKind,
  multi,
  initialScope,
  onPickDays,
}: {
  open: boolean;
  initialKind: AddKind;
  dates: readonly string[];
  earliest: string | undefined;
  events: readonly StoredClubEvent[];
  entries: readonly ScheduleEntry[];
  sending: boolean;
  error: string;
  run: RunAction;
  onClose: () => void;
  onAdded: () => void;
  /** 選んだ種類を、カレンダーの点線の予告に伝える */
  onKind: (kind: AddKind) => void;
  /** 複数の日を選んで開いたか */
  multi: boolean;
  initialScope: SquadScope;
  /** カレンダーで日を選び直す（この画面は一度閉じる） */
  onPickDays: (kind: AddKind, scope: SquadScope) => void;
}) {
  const [kind, setKind] = useState<AddKind>(initialKind);
  const [scope, setScope] = useState<SquadScope>(initialScope);
  const [dayMode, setDayMode] = useState<'one' | 'multi'>(multi ? 'multi' : 'one');
  const [komaKind, setKomaKind] = useState<string>(KOMA_SCHEDULE_KINDS[0]!);
  const [confirming, setConfirming] = useState(false);
  /** 全部の日と違う時間にする日 */
  const [custom, setCustom] = useState<readonly string[]>([]);
  const [announce, setAnnounce] = useState(false);
  /** 行事の「この日の部活」。はじめは選ばれていない */
  const [club, setClub] = useState<ClubPracticeValue | null>(null);
  /** 「1日だけ」の日を、ここで変えたとき（別の月の日にも変えられる）。開いたときの日が変わったら無効 */
  const [changed, setChanged] = useState<{ base: string | undefined; date: string } | null>(null);
  const firstDate = changed && changed.base === dates[0] ? changed.date : dates[0];
  // 行事は1日ずつ。「1日だけ」のときは、はじめの日だけ
  const single = kind === 'event' || dayMode === 'one';
  const chosenDates = single ? (firstDate ? [firstDate] : []) : dates;
  const allowed = chosenDates.filter((date) => !earliest || date >= earliest);
  const check = checkSquadAdditions({ dates: allowed, scope, events, entries });
  const targets =
    kind === 'squad' ? allowed.filter((date) => !check.blocked.includes(date)) : allowed;
  const eventDates = kind === 'event' ? allowed.slice(0, 1) : targets;
  const customDates = custom.filter((date) => eventDates.includes(date));
  /** 部活ありの行事を足す日に、全員の休みがあるとき（行事が優先される）の知らせ */
  const restDatesWithEvent =
    kind === 'event' && club === 'on'
      ? eventDates.filter((date) =>
          entries.some((entry) => entry.date === date && entry.kind === 'day_off'),
        )
      : [];

  const chooseKind = (next: AddKind) => {
    setKind(next);
    setConfirming(false);
    setCustom([]);
    onKind(next);
  };

  async function submit(submitted: FormEvent<HTMLFormElement>) {
    submitted.preventDefault();
    const form = Object.fromEntries(new FormData(submitted.currentTarget)) as Record<
      string,
      string
    >;
    if (kind === 'squad' && !confirming && (check.blocked.length || check.withEvent.length)) {
      setConfirming(true);
      return;
    }
    if (kind === 'rest' || kind === 'koma') {
      for (const range of groupConsecutive(targets)) {
        const ok = await run('schedule-add', {
          from: range.from,
          to: range.to,
          kind: kind === 'rest' ? 'day_off' : komaKind,
          memo: form['memo'] ?? '',
        });
        if (!ok) return;
      }
    } else {
      for (const date of eventDates) {
        const times = (field: keyof DayTimes) =>
          customDates.includes(date) ? form[`${date}:${field}`] : form[field];
        const dayTimes: DayTimes = {
          deadline: times('deadline') ?? '',
          startTime: times('startTime') ?? '',
          endTime: times('endTime') ?? '',
        };
        const ok = await run('event-save', {
          date,
          participants: kind === 'squad' ? scope : 'all',
          title: kind === 'squad' ? squadItemLabel(scope) : form['title'],
          clubPractice: kind === 'squad' ? 'on' : (club ?? ''),
          ...dayTimes,
          shots: form['shots'],
          memo: form['memo'],
        });
        if (!ok) return;
      }
    }
    if (announce) {
      await run('schedule-announce', { summary: summaryOf(kind, scope, eventDates) });
    }
    onAdded();
  }

  return (
    <Sheet open={open} label="予定を足す" onClose={onClose}>
      <form className="club-add" onSubmit={(event) => void submit(event)} key={`${kind}-${scope}`}>
        <h2 className="sheet-title">予定を足す</h2>
        {single ? (
          <label>
            日付
            <input
              type="date"
              value={firstDate ?? ''}
              min={earliest}
              required
              onChange={(event) => {
                if (event.target.value) {
                  setChanged({ base: dates[0], date: event.target.value });
                  setConfirming(false);
                }
              }}
            />
          </label>
        ) : (
          <p className="sub">{datesText(allowed)}</p>
        )}
        <ChoiceRow
          label="予定の種類"
          options={ADD_KIND_LABELS}
          value={kind}
          onChange={chooseKind}
        />
        {kind !== 'event' && (
          <div className="club-day-mode">
            <ChoiceRow
              label="日の選び方"
              options={DAY_MODE_LABELS}
              value={dayMode}
              onChange={(next) => {
                setDayMode(next);
                if (next === 'multi') onPickDays(kind, scope);
              }}
            />
            {dayMode === 'multi' && (
              <button
                type="button"
                className="small secondary"
                onClick={() => onPickDays(kind, scope)}
              >
                日を選び直す
              </button>
            )}
          </div>
        )}
        {kind === 'squad' && (
          <ChoiceRow
            label="団体メンバーの対象"
            options={SQUAD_SCOPE_LABELS}
            value={scope}
            onChange={(next) => {
              setScope(next);
              setConfirming(false);
            }}
          />
        )}
        {kind === 'koma' && (
          <label>
            内容
            <select value={komaKind} onChange={(event) => setKomaKind(event.target.value)}>
              {KOMA_SCHEDULE_KINDS.map((entry) => (
                <option key={entry} value={entry}>
                  {scheduleLabel(entry, null)}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'event' && (
          <>
            <label>
              行事の名前
              <input
                name="title"
                maxLength={EVENT_TITLE_MAX_LENGTH}
                placeholder="例：月例会、部内戦、年末大射会"
                list="club-event-names"
                required
              />
            </label>
            <datalist id="club-event-names">
              {['月例会', '部内戦', '年末大射会', 'そのほか'].map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {allowed.length > 1 && (
              <p className="sub">
                行事は1日ずつ足します。{dateWithWeekday(allowed[0]!)} に足します
              </p>
            )}
            <ClubPracticeChoice value={club} onChange={setClub} />
          </>
        )}
        {(kind === 'squad' || (kind === 'event' && club === 'on')) && (
          <>
            <TimeField
              name="deadline"
              label="集合時刻（遅刻の基準）"
              required
              compact
              presets={kind === 'squad' ? SQUAD_PRESETS : undefined}
            />
            <div className="date-range">
              <TimeField name="startTime" label="開始" required compact likeField="deadline" />
              <TimeField name="endTime" label="終了（任意）" compact afterField="startTime" />
            </div>
            <label>
              引く射数（任意）
              <input type="number" inputMode="numeric" name="shots" min={1} max={EVENT_MAX_SHOTS} />
            </label>
          </>
        )}
        {kind === 'squad' && eventDates.length > 1 && (
          <details className="club-days" open={customDates.length > 0}>
            <summary>
              日ごとに時間を直す
              {customDates.length > 0 && `（${customDates.length}日を変えています）`}
            </summary>
            <p className="sub">祝日など、違う時間の日だけ直します。直した日は色がつきます。</p>
            <ul>
              {eventDates.map((date) => {
                const changed = customDates.includes(date);
                return (
                  <li key={date} className={changed ? 'is-custom' : undefined}>
                    <div className="club-day-head">
                      <strong>{dateWithWeekday(date)}</strong>
                      {changed ? (
                        <button
                          type="button"
                          className="small secondary"
                          onClick={() => setCustom(custom.filter((entry) => entry !== date))}
                        >
                          全部の日と同じに戻す
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="small secondary"
                          onClick={() => setCustom([...custom, date])}
                        >
                          この日だけ直す
                        </button>
                      )}
                    </div>
                    {changed && (
                      <div className="club-day-times">
                        <TimeField
                          name={`${date}:deadline`}
                          label="集合"
                          required
                          compact
                          presets={SQUAD_PRESETS}
                        />
                        <TimeField
                          name={`${date}:startTime`}
                          label="開始"
                          required
                          compact
                          likeField={`${date}:deadline`}
                        />
                        <TimeField
                          name={`${date}:endTime`}
                          label="終了"
                          compact
                          afterField={`${date}:startTime`}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        <label>
          メモ（任意）
          <input name="memo" />
        </label>
        <div className="club-effects" role="note">
          <strong>足すと変わること</strong>
          <ul>
            {effectsOf(kind, scope, targets.length, club).map((line) => (
              <li key={line}>{line}</li>
            ))}
            {(kind === 'rest' || kind === 'koma') && <NoticeCount dates={allowed.join(',')} />}
          </ul>
        </div>
        {kind === 'squad' && check.blocked.length > 0 && (
          <p className="club-warn" role="alert">
            {check.blocked.length}日は足せません（{datesText(check.blocked)} は
            {SQUAD_SCOPE_LABELS[scope]}
            強練がすでにあります）。その日を外すか、その予定を変えてください
          </p>
        )}
        {kind === 'squad' && check.withEvent.length > 0 && (
          <p className="club-warn">
            {check.withEvent
              .map((entry) => `${dateWithWeekday(entry.date)} は${entry.title}`)
              .join('、')}
            と、時間が重なるかもしれません（足すのは止めません）
          </p>
        )}
        {kind === 'squad' && check.onRest.length > 0 && (
          <p className="club-warn">
            全員休みの日にも足せます。{datesText(check.onRest)} は団体メンバーだけの練習日になります
          </p>
        )}
        {restDatesWithEvent.length > 0 && (
          <p className="club-warn">
            {datesText(restDatesWithEvent)} は休みですが、行事（部活あり）が優先されます
          </p>
        )}
        <Switch checked={announce} onChange={setAnnounce}>
          部員に知らせる（通知）
        </Switch>
        <p className="form-error" role="alert">
          {error}
        </p>
        <button
          type="submit"
          disabled={sending || eventDates.length === 0 || (kind === 'event' && club === null)}
        >
          {confirming ? 'このまま足す' : `${eventDates.length}日に足す`}
        </button>
      </form>
    </Sheet>
  );
}
