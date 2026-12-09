import {
  addMonths,
  canAdminister,
  canEditLineups,
  buildCalendarMonth,
  calendarMonthBounds,
  monthOf,
  type Month,
} from '@kyudo/core';
import { useCallback, useRef, useState } from 'react';
import { SwipePager } from '../../components/SwipePager.tsx';
import { monthNumber } from '../../lib/faceOrder.ts';
import { useRevealSelected } from '../../lib/useRevealSelected.ts';
import { MOTION_MS } from '../../lib/motion.ts';
import { loadFirstRecordDate, loadMonthRecords } from '../../lib/calendarQueries.ts';
import { useWeekStart } from '../../lib/weekStart.ts';
import { useWideScreen } from '../../lib/useWideScreen.ts';
import type { Home, HomeData, HomeView } from '../../lib/home.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { UpcomingDaysCard } from '../notice/UpcomingDaysCard.tsx';
import { SignupSteps } from '../profile/SignupSteps.tsx';
import { CalendarLegend } from './CalendarLegend.tsx';
import { DayDetail } from './DayDetail.tsx';
import { MonthCalendar } from './MonthCalendar.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ClubSchedulePanel } from '../schedule/ClubSchedulePanel.tsx';

type Mode = 'calendar' | 'club' | 'list';
const MODES: Mode[] = ['calendar', 'club', 'list'];
const MODE_LABELS: Record<Mode, string> = {
  calendar: '自分の出欠',
  club: '部の予定',
  list: '一覧',
};

type AttendanceTabProps = {
  home: HomeData;
  view: HomeView;
  onHome: (home: Home) => void;
};

/** 出欠タブ。自分の出欠と連絡を、月のカレンダーか一覧で見て、出す */
export function AttendanceTab({ home, view, onHome }: AttendanceTabProps) {
  const { member } = home;
  const { today } = view;
  const [mode, setMode] = useState<Mode>('calendar');
  const segRow = useRef<HTMLDivElement>(null);
  useRevealSelected(segRow, mode);
  const [month, setMonth] = useState<Month>(monthOf(today));
  /** 開いている日付のシート。閉じる動きの間も、中身を残す。`id` は開くたびに増やして、入力を初期化する */
  const [sheet, setSheet] = useState<{ date: string; id: number; open: boolean } | null>(null);
  /** 月や表示を切り替えるとき、新しい中身が入ってくる向き */
  const [slide, setSlide] = useState<'right' | 'left' | null>(null);
  /** 連絡や申請を送った日。マスの帯を、ふわっと出す */
  const [popDate, setPopDate] = useState<string | null>(null);
  const weekStart = useWeekStart();
  const wide = useWideScreen();
  // PC は、自分の出欠と部の予定を左右に並べる
  const shown = wide && mode === 'club' ? 'calendar' : mode;
  const modes = wide ? MODES.filter((id) => id !== 'club') : MODES;

  const first = useRemote(useCallback(() => loadFirstRecordDate(member.id), [member.id]));
  const records = useRemote(
    useCallback(() => loadMonthRecords(member.id, month), [member.id, month]),
  );
  const bounds = calendarMonthBounds({ today, firstRecordDate: first.data });
  // 月を移した直後は、前の月の記録を使わない
  const loaded = records.data?.month === month ? records.data : null;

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
  const day = days.find((candidate) => candidate.date === sheet?.date);
  const slideClass = slide ? `slide-in-${slide}` : undefined;

  function changed(next: Home) {
    onHome(next);
    void records.reload();
    setPopDate(sheet?.date ?? null);
    setTimeout(() => setPopDate(null), MOTION_MS.reward);
  }

  function moveMonth(delta: number) {
    setSlide(delta > 0 ? 'right' : 'left');
    setMonth(addMonths(month, delta));
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setSlide(MODES.indexOf(next) > MODES.indexOf(mode) ? 'right' : 'left');
    setMode(next);
  }

  return (
    <>
      {!member.approved && <SignupSteps komaSaved={home.koma !== null} />}
      <div ref={segRow} className="seg" role="group" aria-label="表示の切り替え">
        {modes.map((id) => (
          <button
            key={id}
            type="button"
            className={id === shown ? 'seg-current' : undefined}
            aria-pressed={id === shown}
            onClick={() => switchMode(id)}
          >
            {wide && id === 'calendar' ? '自分の出欠と部の予定' : MODE_LABELS[id]}
          </button>
        ))}
      </div>
      {shown === 'club' && member.approved && (
        <div key="club" className={slideClass}>
          <ClubSchedulePanel
            today={today}
            canEdit={canEditLineups(member)}
            canEditPast={canAdminister(member)}
          />
        </div>
      )}
      {shown === 'list' && member.approved && (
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
      {shown === 'calendar' && (
        <div key="calendar" className={wide ? 'attendance-split' : undefined}>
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
                    selectedDate={sheet?.date ?? null}
                    days={days}
                    weekStart={weekStart}
                    popDate={popDate}
                    onSelect={(date) =>
                      setSheet((previous) => ({ date, id: (previous?.id ?? 0) + 1, open: true }))
                    }
                  />
                </div>
              ) : (
                !records.error && <Skeleton shape="blocks" count={3} />
              )}
            </SwipePager>
            <CalendarLegend />
          </div>
          {wide && member.approved && (
            <ClubSchedulePanel
              today={today}
              canEdit={canEditLineups(member)}
              canEditPast={canAdminister(member)}
              month={month}
              onMonth={setMonth}
              onChanged={() => void records.reload()}
            />
          )}
        </div>
      )}
      {shown === 'calendar' && sheet && day && (day.tap || day.squads.length > 0) && loaded && (
        <DayDetail
          key={sheet.id}
          open={sheet.open}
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
          onClose={() => setSheet((previous) => previous && { ...previous, open: false })}
        />
      )}
    </>
  );
}
