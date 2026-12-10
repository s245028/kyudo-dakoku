import {
  addMonths,
  buildCalendarMonth,
  buildClubMonth,
  calendarMonthBounds,
  canAdminister,
  canEditLineups,
  clubMarksOf,
  monthOf,
  nextTournament,
  periodBands,
  selectionsForGender,
  type ClubMarks,
  type Month,
  type Selection,
  type WeekStart,
} from '@kyudo/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FaceArrows, FaceTitle } from '../../components/FaceNav.tsx';
import { SwipePager } from '../../components/SwipePager.tsx';
import { monthNumber } from '../../lib/faceOrder.ts';
import { useRevealSelected } from '../../lib/useRevealSelected.ts';
import { MOTION_MS } from '../../lib/motion.ts';
import {
  loadFirstRecordDate,
  loadMonthRecords,
  type MonthRecords,
} from '../../lib/calendarQueries.ts';
import { forget, usePrefetched } from '../../lib/prefetch.ts';
import { saveLayers, toggleLayer, useAttendanceLayers } from '../../lib/attendanceLayers.ts';
import { forgetSelections, loadSelections, SELECTIONS_KEY } from '../../lib/clubTachiQueries.ts';
import { loadClubMonth, type ClubMonthData } from '../../lib/clubMonthQueries.ts';
import { useWeekStart } from '../../lib/weekStart.ts';
import { useWideScreen } from '../../lib/useWideScreen.ts';
import type { Home, HomeData, HomeView } from '../../lib/home.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { UpcomingDaysCard } from '../notice/UpcomingDaysCard.tsx';
import { SignupSteps } from '../profile/SignupSteps.tsx';
import { CalendarLegend } from './CalendarLegend.tsx';
import { ClubDayPart } from './ClubDayPart.tsx';
import { DayDetail, DaySubtitle } from './DayDetail.tsx';
import { DayPanel } from './DayPanel.tsx';
import { MonthCalendar } from './MonthCalendar.tsx';
import { NextTournamentCard } from './NextTournamentCard.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ClubAddButton } from '../schedule/ClubAddButton.tsx';
import { ClubSchedulePanel } from '../schedule/ClubSchedulePanel.tsx';

/** 1か月ぶんの、カレンダーに出すもの（自分の出欠・部の予定の点と帯）。今の月と、隣の月で同じものを作る */
function useMonthView({
  home,
  view,
  month,
  weekStart,
  selections,
  enabled,
}: {
  home: HomeData;
  view: HomeView;
  month: Month;
  weekStart: WeekStart;
  selections: Selection[];
  /** 読み込みを始めてよいか（隣の月は、今の月を読み終えてから） */
  enabled: boolean;
}) {
  const { member } = home;
  const { today } = view;
  const records = usePrefetched<MonthRecords>(
    `attendance|${member.id}|${month}`,
    useCallback(() => loadMonthRecords(member.id, month), [member.id, month]),
    enabled,
  );
  const club = usePrefetched<ClubMonthData | null>(
    `club|${month}`,
    useCallback(
      () => (member.approved ? loadClubMonth(month) : Promise.resolve(null)),
      [member.approved, month],
    ),
    enabled,
  );
  const loaded = records.data;
  const clubLoaded = club.data;

  const days = useMemo(
    () =>
      loaded
        ? buildCalendarMonth(
            {
              today,
              member,
              rules: home.rules,
              koma: home.koma,
              exceptions: loaded.exceptions,
              attendance: loaded.attendance,
              penalties: loaded.penalties,
              noticeDays: view.noticeDays,
              komaDays: view.komaDays,
              joinDays: view.joinDays,
              squadDays: loaded.squadDays,
            },
            month,
          )
        : [],
    [
      loaded,
      today,
      member,
      home.rules,
      home.koma,
      view.noticeDays,
      view.komaDays,
      view.joinDays,
      month,
    ],
  );
  // 部の予定を重ねるときの、日ごとの点・札と、週のあいだの期間の帯
  const clubDays = useMemo(
    () =>
      clubLoaded
        ? buildClubMonth({
            month,
            entries: clubLoaded.entries,
            events: clubLoaded.events,
            selections,
          })
        : [],
    [clubLoaded, month, selections],
  );
  const clubMarks = useMemo(() => {
    const marks = new Map<string, ClubMarks>();
    for (const clubDay of clubDays) {
      const mine = new Set(
        days
          .find((day) => day.date === clubDay.date)
          ?.squads.filter((squad) => squad.state !== 'only')
          .map((squad) => squad.label),
      );
      marks.set(clubDay.date, clubMarksOf(clubDay, mine));
    }
    return marks;
  }, [clubDays, days]);
  const weekBands = useMemo(
    () => periodBands(month, weekStart, selections),
    [month, weekStart, selections],
  );
  return { records, club, loaded, clubLoaded, days, clubDays, clubMarks, weekBands };
}

const noop = () => undefined;

type Mode = 'calendar' | 'list';
const MODES: Mode[] = ['calendar', 'list'];
const MODE_LABELS: Record<Mode, string> = {
  calendar: 'カレンダー',
  list: '一覧',
};

type AttendanceTabProps = {
  home: HomeData;
  view: HomeView;
  onHome: (home: Home) => void;
};

/** 出欠タブ。自分の出欠と部の予定を1つのカレンダーに重ねて見て、連絡を出す。「一覧」は、これからの連絡の一覧 */
export function AttendanceTab({ home, view, onHome }: AttendanceTabProps) {
  const { member } = home;
  const { today } = view;
  const [mode, setMode] = useState<Mode>('calendar');
  const layers = useAttendanceLayers();
  const [month, setMonth] = useState<Month>(monthOf(today));
  /** 下の欄に中身を出している日。はじめは今日 */
  const [selected, setSelected] = useState<string | null>(today);
  /** チップの行の右端。「＋足す」を、カレンダーを下げずに置く */
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null);
  /** 月や表示を切り替えるとき、新しい中身が入ってくる向き（一覧とのあいだ） */
  const [slide, setSlide] = useState<'right' | 'left' | null>(null);
  /** 連絡や申請を送った日。マスの帯を、ふわっと出す */
  const [popDate, setPopDate] = useState<string | null>(null);
  const weekStart = useWeekStart();
  const wide = useWideScreen();

  const first = useRemote(useCallback(() => loadFirstRecordDate(member.id), [member.id]));
  const bounds = calendarMonthBounds({ today, firstRecordDate: first.data });
  const canPrev = month > bounds.first;
  const canNext = month < bounds.last;

  // 選考は月に関わらない。本人の性別に合うものだけを使う
  const allSelections = usePrefetched<Selection[]>(
    SELECTIONS_KEY,
    useCallback(
      () => (member.approved ? loadSelections() : Promise.resolve([])),
      [member.approved],
    ),
  );
  const selections = useMemo(
    () => selectionsForGender(allSelections.data ?? [], member.gender),
    [allSelections.data, member.gender],
  );
  // 次の大会は、見ている月に関わらず出す（チップで部の予定を消していても出す）
  const next = useMemo(() => nextTournament(selections, today), [selections, today]);

  // 今の月を読み終えてから、前後の月も裏で読んでおく
  const center = useMonthView({ home, view, month, weekStart, selections, enabled: true });
  const ready = center.loaded !== null;
  const before = useMonthView({
    home,
    view,
    month: addMonths(month, -1),
    weekStart,
    selections,
    enabled: ready && canPrev,
  });
  const after = useMonthView({
    home,
    view,
    month: addMonths(month, 1),
    weekStart,
    selections,
    enabled: ready && canNext,
  });
  const { records, loaded, clubLoaded, days, clubDays } = center;

  // 画面を閉じたら、覚えた月は捨てる
  useEffect(() => () => forget(`attendance|${member.id}|`), [member.id]);
  useEffect(() => () => forget('club|'), []);
  // 選考は、閉じるときに捨て、画面に戻ったときに読み直す（開いたままの端末でも、新しい大会・期間になる）
  useEffect(() => () => forgetSelections(), []);
  const reloadSelections = allSelections.reload;
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) void reloadSelections();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reloadSelections]);

  const day = days.find((candidate) => candidate.date === selected);
  const slideClass = slide ? `slide-in-${slide}` : undefined;
  const overlay = member.approved && layers.club && layers.self;

  function changed(next: Home) {
    onHome(next);
    void records.reload();
    // 隣の月のキャッシュも、読み直しておく
    if (canPrev) void before.records.reload();
    if (canNext) void after.records.reload();
    setPopDate(selected);
    setTimeout(() => setPopDate(null), MOTION_MS.reward);
  }

  /** 部の予定を足したあと、見ている月と前後の月を読み直す */
  async function reloadClub() {
    await center.club.reload();
    if (canPrev) void before.club.reload();
    if (canNext) void after.club.reload();
  }

  function moveMonth(delta: number) {
    const next = addMonths(month, delta);
    setMonth(next);
    setSelected(next === monthOf(today) ? today : null);
  }

  /** 次の大会のカードから、その日のある月を開いて、その日を選ぶ */
  function openDate(date: string) {
    setMonth(monthOf(date));
    setSelected(date);
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setSlide(MODES.indexOf(next) > MODES.indexOf(mode) ? 'right' : 'left');
    setMode(next);
  }

  const calendar = (
    <div key="calendar" className={slideClass}>
      <p className="form-error" role="alert">
        {records.error}
      </p>
      <SwipePager
        className="face-top"
        index={monthNumber(Number(month.slice(0, 4)), Number(month.slice(5)))}
        canPrev={canPrev}
        canNext={canNext}
        onStep={moveMonth}
        overlay={
          <FaceArrows
            prevLabel="前の月"
            nextLabel="次の月"
            canPrev={canPrev}
            canNext={canNext}
            onPrev={() => moveMonth(-1)}
            onNext={() => moveMonth(1)}
          />
        }
        renderFace={(offset) => {
          const shownMonth = addMonths(month, offset);
          const monthView = offset < 0 ? before : offset > 0 ? after : center;
          const title = (
            <FaceTitle>
              {shownMonth.slice(0, 4)}年{Number(shownMonth.slice(5))}月
            </FaceTitle>
          );
          if (!monthView.loaded) {
            return (
              <>
                {title}
                {!(offset === 0 && records.error) && <Skeleton shape="blocks" count={3} />}
              </>
            );
          }
          return (
            <>
              {title}
              <MonthCalendar
                month={shownMonth}
                days={monthView.days}
                weekStart={weekStart}
                popDate={offset === 0 ? popDate : null}
                selectedDate={offset === 0 ? selected : null}
                clubMarks={overlay ? monthView.clubMarks : undefined}
                weekBands={overlay ? monthView.weekBands : undefined}
                onSelect={offset === 0 ? setSelected : noop}
              />
            </>
          );
        }}
      />
      <CalendarLegend club={overlay} />
    </div>
  );

  const panel =
    selected && day && loaded ? (
      <DayPanel
        key={selected}
        date={selected}
        today={today}
        subtitle={
          layers.self ? (
            <DaySubtitle day={day} koma={view.komaDays.find((entry) => entry.date === day.date)} />
          ) : undefined
        }
        club={
          overlay ? (
            <ClubDayPart
              date={selected}
              today={today}
              memberId={member.id}
              clubDay={clubDays.find((entry) => entry.date === selected)}
              events={clubLoaded?.events ?? []}
              mySquadLabels={
                new Set(
                  day.squads.filter((squad) => squad.state !== 'only').map((squad) => squad.label),
                )
              }
              selections={selections}
            />
          ) : undefined
        }
        self={
          <DayDetail
            day={day}
            approved={member.approved}
            notice={view.noticeDays.find((candidate) => candidate.date === day.date)}
            koma={view.komaDays.find((candidate) => candidate.date === day.date)}
            join={view.joinDays.find((candidate) => candidate.date === day.date)}
            attendance={loaded.attendance.find((entry) => entry.date === day.date)}
            penalties={loaded.penalties.filter((entry) => entry.date === day.date)}
            squads={loaded.squadDays.filter((entry) => entry.date === day.date)}
            today={today}
            onChanged={changed}
            onSquadChanged={() => void records.reload()}
          />
        }
      />
    ) : null;

  return (
    <>
      {!member.approved && <SignupSteps komaSaved={home.koma !== null} />}
      <SegRow mode={mode} onSwitch={switchMode} />
      {mode === 'list' && member.approved && (
        <div key="list" className={slideClass}>
          <UpcomingDaysCard
            retired={view.retired}
            noticeDays={view.noticeDays}
            komaDays={view.komaDays}
            joinDays={view.joinDays}
            noticeLeadMinutes={home.settings.noticeLeadMinutes}
            onChanged={onHome}
          />
        </div>
      )}
      {mode === 'calendar' && (
        <>
          {member.approved && (
            <div className="layer-chips" role="group" aria-label="カレンダーに出すもの">
              {(
                [
                  ['self', '自分の出欠'],
                  ['club', '部の予定'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={layers[id] ? 'chip is-picked' : 'chip'}
                  aria-pressed={layers[id]}
                  onClick={() => saveLayers(toggleLayer(layers, id))}
                >
                  {layers[id] ? '✓ ' : ''}
                  {label}
                </button>
              ))}
              <span className="layer-tools" ref={setToolsSlot}>
                {overlay && canEditLineups(member) && clubLoaded && (
                  <ClubAddButton
                    today={today}
                    date={selected}
                    earliest={canAdminister(member) ? undefined : today}
                    events={clubLoaded.events}
                    entries={clubLoaded.entries}
                    onChanged={reloadClub}
                    onPickDays={() => saveLayers({ ...layers, self: false })}
                  />
                )}
              </span>
            </div>
          )}
          {member.approved && next && (
            <NextTournamentCard tournament={next} today={today} onOpen={openDate} />
          )}
          {member.approved && !layers.self ? (
            <div key="club" className={slideClass}>
              <ClubSchedulePanel
                today={today}
                canEdit={canEditLineups(member)}
                canEditPast={canAdminister(member)}
                month={month}
                onMonth={setMonth}
                toolsSlot={toolsSlot}
              />
            </div>
          ) : (
            <div className={wide ? 'attendance-split' : undefined}>
              {calendar}
              {panel}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** 「カレンダー｜一覧」の切り替え */
function SegRow({ mode, onSwitch }: { mode: Mode; onSwitch: (mode: Mode) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useRevealSelected(row, mode);
  return (
    <div ref={row} className="seg" role="group" aria-label="表示の切り替え">
      {MODES.map((id) => (
        <button
          key={id}
          type="button"
          className={id === mode ? 'seg-current' : undefined}
          aria-pressed={id === mode}
          onClick={() => onSwitch(id)}
        >
          {MODE_LABELS[id]}
        </button>
      ))}
    </div>
  );
}
