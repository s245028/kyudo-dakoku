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
} from '@kyudo/core';
import { useCallback, useMemo, useRef, useState } from 'react';
import { SwipePager } from '../../components/SwipePager.tsx';
import { monthNumber } from '../../lib/faceOrder.ts';
import { useRevealSelected } from '../../lib/useRevealSelected.ts';
import { MOTION_MS } from '../../lib/motion.ts';
import { loadFirstRecordDate, loadMonthRecords } from '../../lib/calendarQueries.ts';
import { saveLayers, toggleLayer, useAttendanceLayers } from '../../lib/attendanceLayers.ts';
import { loadClubMonth } from '../../lib/clubMonthQueries.ts';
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
import { ClubSchedulePanel } from '../schedule/ClubSchedulePanel.tsx';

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
  /** 月や表示を切り替えるとき、新しい中身が入ってくる向き */
  const [slide, setSlide] = useState<'right' | 'left' | null>(null);
  /** 連絡や申請を送った日。マスの帯を、ふわっと出す */
  const [popDate, setPopDate] = useState<string | null>(null);
  const weekStart = useWeekStart();
  const wide = useWideScreen();

  const first = useRemote(useCallback(() => loadFirstRecordDate(member.id), [member.id]));
  const records = useRemote(
    useCallback(() => loadMonthRecords(member.id, month), [member.id, month]),
  );
  const club = useRemote(
    useCallback(
      () => (member.approved ? loadClubMonth(month) : Promise.resolve(null)),
      [member.approved, month],
    ),
  );
  const bounds = calendarMonthBounds({ today, firstRecordDate: first.data });
  // 月を移した直後は、前の月の記録を使わない
  const loaded = records.data?.month === month ? records.data : null;
  const clubLoaded = club.data?.month === month ? club.data : null;
  const selections = useMemo(
    () => selectionsForGender(clubLoaded?.selections ?? [], member.gender),
    [clubLoaded, member.gender],
  );

  // 次の大会は、見ている月に関わらず、全部の選考から探す（チップで部の予定を消していても出す）
  const next = useMemo(
    () => nextTournament(selectionsForGender(club.data?.selections ?? [], member.gender), today),
    [club.data, member.gender, today],
  );

  const days = loaded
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
    : [];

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
    // days は loaded から作り直されるので、loaded を見れば足りる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clubDays, loaded]);
  const weekBands = useMemo(
    () => periodBands(month, weekStart, selections),
    [month, weekStart, selections],
  );

  const day = days.find((candidate) => candidate.date === selected);
  const slideClass = slide ? `slide-in-${slide}` : undefined;
  const overlay = member.approved && layers.club && layers.self;

  function changed(next: Home) {
    onHome(next);
    void records.reload();
    setPopDate(selected);
    setTimeout(() => setPopDate(null), MOTION_MS.reward);
  }

  function moveMonth(delta: number) {
    const next = addMonths(month, delta);
    setSlide(delta > 0 ? 'right' : 'left');
    setMonth(next);
    setSelected(next === monthOf(today) ? today : null);
  }

  /** 次の大会のカードから、その日のある月を開いて、その日を選ぶ */
  function openDate(date: string) {
    setSlide(date > `${month}-31` ? 'right' : 'left');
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
      <div className="cal-nav">
        <button
          type="button"
          aria-label="前の月"
          disabled={month <= bounds.first}
          onClick={() => moveMonth(-1)}
        >
          ‹
        </button>
        <strong>
          {month.slice(0, 4)}年{Number(month.slice(5))}月
        </strong>
        <button
          type="button"
          aria-label="次の月"
          disabled={month >= bounds.last}
          onClick={() => moveMonth(1)}
        >
          ›
        </button>
      </div>
      <p className="form-error" role="alert">
        {records.error}
      </p>
      <SwipePager
        index={monthNumber(Number(month.slice(0, 4)), Number(month.slice(5)))}
        canPrev={month > bounds.first}
        canNext={month < bounds.last}
        entry="none"
        onStep={moveMonth}
      >
        {loaded ? (
          <div key={month} className={slideClass}>
            <MonthCalendar
              month={month}
              days={days}
              weekStart={weekStart}
              popDate={popDate}
              selectedDate={selected}
              clubMarks={overlay ? clubMarks : undefined}
              weekBands={overlay ? weekBands : undefined}
              onSelect={setSelected}
            />
          </div>
        ) : (
          !records.error && <Skeleton shape="blocks" count={3} />
        )}
      </SwipePager>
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
