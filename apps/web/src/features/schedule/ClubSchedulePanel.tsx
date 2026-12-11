import {
  addDays,
  addMonths,
  buildClubMonth,
  CLUB_ITEM_LABELS,
  datesOnWeekday,
  monthOf,
  nextTournament,
  periodBands,
  squadSeries,
  trainingPeriod,
  type SquadScope,
  type ClubDay,
  type ClubItem,
  type ScheduleEntry,
  type Month,
  type StoredClubEvent,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { FaceArrows, FaceTitle } from '../../components/FaceNav.tsx';
import { CalendarFrame } from '../calendar/CalendarFrame.tsx';
import { TournamentTag } from '../calendar/TournamentTag.tsx';
import { NextTournamentCard } from '../calendar/NextTournamentCard.tsx';
import { SwipePager } from '../../components/SwipePager.tsx';
import {
  forgetSelections,
  loadSelections,
  type StoredSelection,
} from '../../lib/clubTachiQueries.ts';
import { monthNumber } from '../../lib/faceOrder.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadEvents, loadSchedule } from '../../lib/queries.ts';
import { useAction } from '../../lib/useAction.ts';
import { forget, usePrefetched } from '../../lib/prefetch.ts';
import { useWeekStart } from '../../lib/weekStart.ts';
import { ADD_KIND_LABELS, type AddKind } from './addKinds.ts';
import { ClubEditSheet, type Editing } from './ClubEditSheet.tsx';
import { ClubAddSheet } from './ClubAddSheet.tsx';
import { SquadTimesSheet } from './SquadTimesSheet.tsx';
import { TournamentDayLinks } from './TournamentDaySheet.tsx';

/** 何か月前・先まで動かせるか */
const MONTH_RANGE = 12;
const SUNDAY = 0;
const SATURDAY = 6;
/** 「毎週○曜を選ぶ」で、さかのぼらない・先に進む日数の範囲は、見ている月 */
/** マスに出す文字の札の数（出欠タブと同じ）。入りきらない分は「+1」 */
const MAX_CELL_TAGS = 2;

/** 帯・ラベルの文字。日をまたぐ帯は、始まりの日と日曜だけ名前を出す */
function itemText(item: ClubItem, date: string, weekStartDay: number): string {
  if (item.span === 'middle' || item.span === 'end') {
    return new Date(`${date}T00:00:00Z`).getUTCDay() === weekStartDay ? cellLabel(item) : '';
  }
  return cellLabel(item);
}

/** マスの中の名前。強練は色と凡例で分かるので「強練」を省き、「男子」「女子」「男女」だけにして、切れにくくする */
function cellLabel(item: ClubItem): string {
  return item.kind === 'squad' ? item.label.replace('合同', '').replace(/強練$/, '') : item.label;
}

type MonthData = {
  entries: ScheduleEntry[];
  events: StoredClubEvent[];
  selections: StoredSelection[];
};

/** 1か月ぶんの部の予定を読む。前の月から続く休み・行事も見るため、1か月前から読む */
function useClubMonth(month: Month, enabled: boolean) {
  return usePrefetched<MonthData>(
    `club-panel|${month}`,
    useCallback(async () => {
      const since = `${addMonths(month, -1)}-01`;
      const [entries, events, selections] = await Promise.all([
        loadSchedule(since),
        loadEvents(since),
        loadSelections(),
      ]);
      return { entries, events, selections };
    }, [month]),
    enabled,
  );
}

/** その月の日ごとの予定。強練だけを出すときは、強練・大会・強練期間に絞る */
function monthDays(month: Month, data: MonthData | null, squadOnly: boolean): ClubDay[] {
  if (!data) return [];
  return buildClubMonth({
    month,
    entries: data.entries,
    events: data.events,
    selections: data.selections,
  }).map((day) => ({
    ...day,
    items: squadOnly
      ? day.items.filter((item) => ['squad', 'tournament', 'training'].includes(item.kind))
      : day.items,
  }));
}

/**
 * 部の予定のカレンダー。出欠タブの「部の予定」・役職の「部全体の予定」・大会の「強練の予定」が、同じものを使う。
 * 部員は見るだけ。`canEdit` の人は、日を選んで予定を足せる
 */
export function ClubSchedulePanel({
  today,
  canEdit,
  canEditPast,
  squadOnly = false,
  month: controlledMonth,
  onMonth,
  onChanged,
}: {
  today: string;
  canEdit: boolean;
  canEditPast: boolean;
  /** 強練だけを出す（大会の「強練の予定」）。足すときも、はじめは強練 */
  squadOnly?: boolean;
  /** 月を外から決める（PC で自分の出欠と並べるとき、月の移動を一緒に動かす） */
  month?: Month;
  onMonth?: (month: Month) => void;
  /** 予定を足す・消すなどで変わったあとに呼ぶ */
  onChanged?: () => void;
}) {
  const [ownMonth, setOwnMonth] = useState<Month>(monthOf(today));
  const month = controlledMonth ?? ownMonth;
  const setMonth = onMonth ?? setOwnMonth;
  const weekStart = useWeekStart();
  const canPrev = month > monthOf(addDays(today, -MONTH_RANGE * 31));
  const canNext = month < monthOf(addDays(today, MONTH_RANGE * 31));
  // 今の月を読み終えてから、前後の月も裏で読んでおく
  const { data, error, reload: reloadMonth } = useClubMonth(month, true);
  const before = useClubMonth(addMonths(month, -1), data !== null && canPrev);
  const after = useClubMonth(addMonths(month, 1), data !== null && canNext);
  // 予定を変えたあとは、前後の月も読み直しておく
  const reload = async () => {
    await reloadMonth();
    if (canPrev) void before.reload();
    if (canNext) void after.reload();
  };
  // 画面を閉じたら、覚えた月は捨てる
  useEffect(() => () => forget('club-panel|'), []);
  const action = useAction();
  /** カレンダーで複数の日を選んでいるとき、続けて足す予定の種類と対象 */
  const [selecting, setSelecting] = useState<{ kind: AddKind; scope: SquadScope } | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [detail, setDetail] = useState<string | null>(null);
  const [add, setAdd] = useState<{
    kind: AddKind;
    dates: readonly string[];
    multi: boolean;
    scope: SquadScope;
  } | null>(null);
  /** 時間をまとめて変える強練 */
  const [retime, setRetime] = useState<readonly StoredClubEvent[] | null>(null);
  /** 足した予定を直している */
  const [editing, setEditing] = useState<Editing | null>(null);

  const days = monthDays(month, data, squadOnly);
  // 次の大会（出欠タブと同じカード）。強練だけの画面には出さない
  const next = !squadOnly && data ? nextTournament(data.selections, today) : null;
  const openDate = (date: string) => {
    setMonth(monthOf(date));
    setDetail(date);
  };
  const weekStartDay = weekStart === 'monday' ? 1 : SUNDAY;
  const detailDay = days.find((day) => day.date === detail);
  const earliest = canEditPast ? undefined : today;
  const takenBySquad = (date: string) =>
    selecting?.kind === 'squad' &&
    (data?.events ?? []).some(
      (stored) => stored.date === date && stored.event.squad === selecting.scope,
    );
  const selectable = (date: string) => (canEditPast || date >= today) && !takenBySquad(date);

  const toggle = (date: string) =>
    setPicked((current) =>
      current.includes(date)
        ? current.filter((entry) => entry !== date)
        : [...current, date].sort(),
    );
  const pickWeekday = (weekday: number) => {
    const first = days[0]?.date;
    const last = days.at(-1)?.date;
    if (!first || !last) return;
    const dates = datesOnWeekday(first, last, weekday).filter(selectable);
    setPicked((current) => [...new Set([...current, ...dates])].sort());
  };
  const openAdd = (
    kind: AddKind,
    dates: readonly string[],
    options: { multi?: boolean; scope?: SquadScope } = {},
  ) => setAdd({ kind, dates, multi: options.multi ?? false, scope: options.scope ?? 'male' });
  // 日を選び直すとき：足す画面を閉じて、カレンダーで選ぶ
  const pickDays = (kind: AddKind, scope: SquadScope) => {
    setPicked(add?.dates ?? []);
    setSelecting({ kind, scope });
    setAdd(null);
  };
  const stopSelecting = () => {
    setSelecting(null);
    setPicked([]);
  };

  const run = async (name: string, params: object) => {
    const ok = await action.run(name, params, reload);
    if (ok) onChanged?.();
    return ok;
  };

  return (
    <div className="club-schedule">
      {canEdit && !selecting && (
        <div className="club-schedule-tools">
          <button
            type="button"
            className="small"
            onClick={() => openAdd(squadOnly ? 'squad' : 'rest', [today])}
          >
            ＋{squadOnly ? '強練の予定' : '予定'}
          </button>
        </div>
      )}
      <p className="form-error" role="alert">
        {action.error || error}
      </p>
      {next && <NextTournamentCard tournament={next} today={today} onOpen={openDate} />}
      <SwipePager
        className="face-top"
        index={monthNumber(Number(month.slice(0, 4)), Number(month.slice(5)))}
        canPrev={canPrev}
        canNext={canNext}
        onStep={(step) => setMonth(addMonths(month, step))}
        overlay={
          <FaceArrows
            prevLabel="前の月"
            nextLabel="次の月"
            canPrev={canPrev}
            canNext={canNext}
            onPrev={() => setMonth(addMonths(month, -1))}
            onNext={() => setMonth(addMonths(month, 1))}
          />
        }
        renderFace={(offset) => {
          const shownMonth = addMonths(month, offset);
          const faceData = offset < 0 ? before.data : offset > 0 ? after.data : data;
          const faceDays = offset === 0 ? days : monthDays(shownMonth, faceData, squadOnly);
          const title = (
            <FaceTitle>
              {shownMonth.slice(0, 4)}年{Number(shownMonth.slice(5))}月
            </FaceTitle>
          );
          if (!faceData) {
            return (
              <>
                {title}
                {!(error && offset === 0) && <Skeleton shape="blocks" count={3} />}
              </>
            );
          }
          return (
            <>
              {title}
              <CalendarFrame
                month={shownMonth}
                weekStart={weekStart}
                weekBands={periodBands(shownMonth, weekStart, faceData.selections)}
                className="club-cal"
                renderCell={(date, col) => {
                  const day = faceDays.find((entry) => entry.date === date);
                  if (!day) return null;
                  const isPicked = picked.includes(day.date);
                  // 文字の札は、出欠タブと同じく2つまで。入りきらない分は「+1」（全部は押した日の欄に出る）
                  // 大会の札は、何日かにわたるとき1本につなぐので、場所をそろえるために先頭に置く
                  const tags = day.items
                    .filter((item) => item.kind !== 'training')
                    .sort(
                      (a, b) => Number(b.kind === 'tournament') - Number(a.kind === 'tournament'),
                    );
                  const preview = add?.dates.includes(day.date) ? ADD_KIND_LABELS[add.kind] : null;
                  const shown = tags.slice(0, preview ? MAX_CELL_TAGS - 1 : MAX_CELL_TAGS);
                  const hidden = tags.length + (preview ? 1 : 0) - MAX_CELL_TAGS;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      className={`cal-cell cal-tappable club-cell${isPicked ? ' is-picked' : ''}${selecting && !selectable(day.date) ? ' is-locked' : ''}`}
                      aria-pressed={selecting !== null ? isPicked : undefined}
                      aria-label={`${dateWithWeekday(day.date)}${tags.map((item) => `、${item.label}`).join('')}`}
                      disabled={selecting !== null && !selectable(day.date)}
                      onClick={() => (selecting ? toggle(day.date) : setDetail(day.date))}
                    >
                      <span className={day.date === today ? 'cal-date cal-today' : 'cal-date'}>
                        {Number(day.date.slice(8))}
                      </span>
                      {preview && <span className="club-item club-item-preview">{preview}</span>}
                      {shown.map((item, index) =>
                        item.kind === 'tournament' ? (
                          <TournamentTag
                            key={`${item.kind}-${index}`}
                            name={item.label}
                            col={col}
                            span={item.span}
                            spanAt={(offset) =>
                              faceDays
                                .find((entry) => entry.date === addDays(day.date, offset))
                                ?.items.find(
                                  (later) =>
                                    later.kind === 'tournament' && later.label === item.label,
                                )?.span ?? null
                            }
                          />
                        ) : (
                          <span
                            key={`${item.kind}-${index}`}
                            className={`club-item club-item-${item.kind} club-span-${item.span}`}
                          >
                            {itemText(item, day.date, weekStartDay)}
                          </span>
                        ),
                      )}
                      {hidden > 0 && (
                        <span className="cal-more" aria-hidden="true">
                          +{hidden}
                        </span>
                      )}
                    </button>
                  );
                }}
              />

              {offset === 0 && <Legend squadOnly={squadOnly} />}
              {offset === 0 && (
                <MonthList
                  days={days}
                  events={faceData.events}
                  sending={action.sending}
                  canEdit={canEdit}
                  onCancel={(ids) => void run('schedule-delete', { ids })}
                  onRetime={setRetime}
                />
              )}
            </>
          );
        }}
      />
      {data && <PeriodLine selections={data.selections} />}
      {selecting && (
        <div className="club-select-bar" role="region" aria-label="選んだ日">
          <p>
            <strong>{picked.length}日</strong>を選択中（{ADD_KIND_LABELS[selecting.kind]}）
          </p>
          <div className="club-shortcuts">
            <button type="button" className="small secondary" onClick={() => pickWeekday(SUNDAY)}>
              毎週日曜を選ぶ
            </button>
            <button type="button" className="small secondary" onClick={() => pickWeekday(SATURDAY)}>
              毎週土曜を選ぶ
            </button>
            <button type="button" className="small secondary" onClick={() => setPicked([])}>
              全部外す
            </button>
          </div>
          <div className="club-select-actions">
            <button
              type="button"
              className="small"
              disabled={picked.length === 0}
              onClick={() => {
                openAdd(selecting.kind, picked, { multi: true, scope: selecting.scope });
                setSelecting(null);
              }}
            >
              次へ（内容を入れる）
            </button>
            <button type="button" className="small secondary" onClick={stopSelecting}>
              やめる
            </button>
          </div>
        </div>
      )}
      <Sheet
        open={detail !== null && selecting === null}
        label="この日の予定"
        onClose={() => setDetail(null)}
      >
        {detailDay && (
          <div className="club-detail">
            <h2 className="sheet-title">{dateWithWeekday(detailDay.date)}</h2>
            {detailDay.items.filter((item) => item.kind !== 'training').length === 0 && (
              <p className="empty">予定はありません</p>
            )}
            <ul className="list club-detail-list">
              {detailDay.items
                .filter((item) => item.kind !== 'training')
                .map((item, index) => (
                  <li key={`${item.kind}-${index}`} className="club-detail-item">
                    <strong>{item.label}</strong>
                    <small className="sub">{CLUB_ITEM_LABELS[item.kind]}</small>
                    {canEdit && !item.readOnly && (
                      <div className="club-detail-actions">
                        <ConfirmButton
                          label={item.kind === 'squad' ? 'この日だけ取り消す' : '取り消す'}
                          className="small secondary"
                          disabled={action.sending}
                          onConfirm={() => void run('schedule-delete', { ids: item.ids })}
                        />
                        <button
                          type="button"
                          className="small secondary"
                          onClick={() => {
                            const edit = editingOf(item, data?.entries ?? [], data?.events ?? []);
                            if (!edit) return;
                            setDetail(null);
                            setEditing(edit);
                          }}
                        >
                          編集
                        </button>
                        {item.kind === 'squad' && (
                          <SeriesActions
                            stored={data?.events.find((entry) => entry.id === item.ids[0])}
                            events={data?.events ?? []}
                            sending={action.sending}
                            onRetime={(events) => {
                              setDetail(null);
                              setRetime(events);
                            }}
                            onCancel={(ids) => void run('schedule-delete', { ids })}
                          />
                        )}
                      </div>
                    )}
                  </li>
                ))}
            </ul>
            {detailDay.items.some((item) => item.kind === 'training') && (
              <p className="sub">強練の期間中（選考で設定）</p>
            )}
            {canEdit && data && !squadOnly && (
              <TournamentDayLinks
                date={detailDay.date}
                selections={data.selections}
                today={today}
                onSaved={async () => {
                  forgetSelections();
                  await reload();
                  onChanged?.();
                }}
              />
            )}
            {canEdit && selectable(detailDay.date) && (
              <button
                type="button"
                className="small secondary"
                onClick={() => {
                  setDetail(null);
                  openAdd(squadOnly ? 'squad' : 'rest', [detailDay.date]);
                }}
              >
                ＋この日にほかの予定を足す
              </button>
            )}
          </div>
        )}
      </Sheet>
      {editing && (
        <ClubEditSheet
          editing={editing}
          earliest={earliest}
          sending={action.sending}
          error={action.error}
          run={run}
          onClose={() => setEditing(null)}
        />
      )}
      {retime && (
        <SquadTimesSheet
          open
          events={retime}
          sending={action.sending}
          error={action.error}
          run={run}
          onClose={() => setRetime(null)}
          onSaved={() => {
            setRetime(null);
            void reload();
          }}
        />
      )}
      {add && data && (
        <ClubAddSheet
          open
          initialKind={add.kind}
          dates={add.dates}
          multi={add.multi}
          initialScope={add.scope}
          onPickDays={pickDays}
          earliest={earliest}
          events={data.events}
          entries={data.entries}
          sending={action.sending}
          error={action.error}
          run={run}
          onClose={() => setAdd(null)}
          onKind={(kind) => setAdd((previous) => previous && { ...previous, kind })}
          onAdded={() => {
            setAdd(null);
            stopSelecting();
          }}
        />
      )}
    </div>
  );
}

/** 詳細の1件を、直す画面に渡す形にする。見つからなければ null */
function editingOf(
  item: ClubItem,
  entries: readonly ScheduleEntry[],
  events: readonly StoredClubEvent[],
): Editing | null {
  if (item.kind === 'event' || item.kind === 'squad') {
    const stored = events.find((entry) => entry.id === item.ids[0]);
    return stored ? { type: 'event', stored } : null;
  }
  const found = entries.filter((entry) => item.ids.includes(entry.id));
  return found.length ? { type: 'range', label: item.label, entries: found } : null;
}

/** 「これ以降すべて」の変更・取り消し（毎週まとめて足した強練の続きを、まとめて扱う） */
function SeriesActions({
  stored,
  events,
  sending,
  onRetime,
  onCancel,
}: {
  stored: StoredClubEvent | undefined;
  events: readonly StoredClubEvent[];
  sending: boolean;
  onRetime: (events: StoredClubEvent[]) => void;
  onCancel: (ids: string[]) => void;
}) {
  if (!stored) return null;
  const series = squadSeries(events, stored);
  return (
    <span className="row-actions club-series">
      <button type="button" className="small secondary" onClick={() => onRetime([stored])}>
        この日だけ時間を変える
      </button>
      {series.length > 1 && (
        <>
          <button type="button" className="small secondary" onClick={() => onRetime(series)}>
            これ以降すべて時間を変える（{series.length}日）
          </button>
          <ConfirmButton
            label={`これ以降すべて取り消す（${series.length}日）`}
            className="small secondary"
            disabled={sending}
            onConfirm={() => onCancel(series.map((entry) => entry.id))}
          />
        </>
      )}
    </span>
  );
}

/** カレンダーの下の、その月の予定の一覧。強練は、複数選んでまとめて変える・取り消せる */
function MonthList({
  days,
  events,
  sending,
  canEdit,
  onCancel,
  onRetime,
}: {
  days: ClubDay[];
  events: readonly StoredClubEvent[];
  sending: boolean;
  canEdit: boolean;
  onCancel: (ids: string[]) => void;
  onRetime: (events: StoredClubEvent[]) => void;
}) {
  const [checked, setChecked] = useState<readonly string[]>([]);
  const rows = days.flatMap((day) =>
    day.items
      .filter((item) => item.kind !== 'training')
      .filter((item) => item.span === 'single' || item.span === 'start')
      .map((item) => ({ day, item })),
  );
  if (rows.length === 0) return <p className="empty">この月の予定はありません</p>;
  const toggle = (id: string) =>
    setChecked((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  const chosen = events.filter((stored) => checked.includes(stored.id));
  return (
    <>
      {canEdit && checked.length > 0 && (
        <div className="club-bulk" role="region" aria-label="選んだ強練">
          <strong>{checked.length}件を選択中</strong>
          <button type="button" className="small" onClick={() => onRetime(chosen)}>
            時間をまとめて変える
          </button>
          <ConfirmButton
            label="まとめて取り消す"
            className="small secondary"
            disabled={sending}
            onConfirm={() => {
              onCancel(chosen.map((entry) => entry.id));
              setChecked([]);
            }}
          />
        </div>
      )}
      <ul className="list club-month-list">
        {rows.map(({ day, item }, index) => (
          <li key={`${day.date}-${item.kind}-${index}`} className="list-row">
            {canEdit && item.kind === 'squad' && item.ids[0] && (
              <input
                type="checkbox"
                aria-label={`${dateWithWeekday(day.date)} ${item.label}を選ぶ`}
                checked={checked.includes(item.ids[0])}
                onChange={() => toggle(item.ids[0]!)}
              />
            )}
            <span>
              <strong>
                {dateWithWeekday(day.date)} {item.label}
              </strong>
              <small className="sub">{CLUB_ITEM_LABELS[item.kind]}</small>
            </span>
            {canEdit && !item.readOnly && (
              <ConfirmButton
                label="取り消す"
                className="small secondary"
                disabled={sending}
                onConfirm={() => onCancel(item.ids)}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** 凡例。出欠タブの凡例と同じ作りで、カレンダーの下に出す */
function Legend({ squadOnly }: { squadOnly: boolean }) {
  const kinds = (['rest', 'koma', 'event', 'squad', 'tournament'] as const).filter(
    (kind) => !squadOnly || ['squad', 'tournament'].includes(kind),
  );
  return (
    <div className="cal-legend" aria-label="色の見かた">
      <p>
        <b className="cal-legend-head">部の予定</b>
        {kinds.map((kind) => (
          <span key={kind} className="cal-legend-item">
            <i
              className={
                kind === 'tournament' ? 'club-item cal-tournament' : `club-item club-item-${kind}`
              }
              aria-hidden="true"
            />
            {CLUB_ITEM_LABELS[kind]}
          </span>
        ))}
        {!squadOnly && (
          <span className="cal-legend-item">
            <i className="cal-legend-line cal-legend-selection" />
            選考期間
          </span>
        )}
        <span className="cal-legend-item">
          <i className="cal-legend-line cal-legend-training" />
          強練期間
        </span>
      </p>
    </div>
  );
}

/** 強練の期間を、カレンダーの上に1行で。終わりの日が分からなければ「から」 */
function PeriodLine({ selections }: { selections: Parameters<typeof trainingPeriod>[0][] }) {
  const periods = selections.flatMap((selection) => {
    const period = trainingPeriod(selection);
    return period ? [period] : [];
  });
  const from = periods.map((period) => period.from).sort()[0];
  const to = periods
    .map((period) => period.to)
    .sort()
    .at(-1);
  if (!from) return null;
  return (
    <p className="club-period">
      強練の期間：{dateWithWeekday(from)}
      {to ? `〜${dateWithWeekday(to)}` : 'から'}
    </p>
  );
}
