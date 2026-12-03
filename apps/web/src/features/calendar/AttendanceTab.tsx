import {
  addMonths,
  buildCalendarMonth,
  calendarMonthBounds,
  monthOf,
  type Month,
} from '@kyudo/core';
import { useCallback, useState } from 'react';
import { loadFirstRecordDate, loadMonthRecords } from '../../lib/calendarQueries.ts';
import { readWeekStart } from '../../lib/weekStart.ts';
import type { Home, HomeData, HomeView } from '../../lib/home.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { UpcomingDaysCard } from '../notice/UpcomingDaysCard.tsx';
import { SignupSteps } from '../profile/SignupSteps.tsx';
import { CalendarLegend } from './CalendarLegend.tsx';
import { DayDetail } from './DayDetail.tsx';
import { MonthCalendar } from './MonthCalendar.tsx';

type Mode = 'calendar' | 'list';
const MODE_LABELS: Record<Mode, string> = { calendar: 'カレンダー', list: '一覧' };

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
  const [month, setMonth] = useState<Month>(monthOf(today));
  const [selected, setSelected] = useState<string | null>(null);
  // 設定で切り替えると、このタブを開き直したときに読み直す
  const [weekStart] = useState(readWeekStart);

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
        },
        month,
      )
    : [];
  const day = days.find((candidate) => candidate.date === selected);

  function changed(next: Home) {
    onHome(next);
    void records.reload();
  }

  return (
    <>
      {!member.approved && <SignupSteps komaSaved={home.koma !== null} />}
      <div className="seg" role="group" aria-label="表示の切り替え">
        {(Object.keys(MODE_LABELS) as Mode[]).map((id) => (
          <button
            key={id}
            type="button"
            className={id === mode ? 'seg-current' : undefined}
            aria-pressed={id === mode}
            onClick={() => setMode(id)}
          >
            {MODE_LABELS[id]}
          </button>
        ))}
      </div>
      {mode === 'list' && member.approved && (
        <UpcomingDaysCard
          retired={view.retired}
          noticeDays={view.noticeDays}
          komaDays={view.komaDays}
          joinDays={view.joinDays}
          noticeLeadMinutes={home.settings.noticeLeadMinutes}
          onChanged={onHome}
        />
      )}
      {mode === 'calendar' && (
        <>
          <div className="cal-nav">
            <button
              type="button"
              aria-label="前の月"
              disabled={month <= bounds.first}
              onClick={() => setMonth(addMonths(month, -1))}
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
              onClick={() => setMonth(addMonths(month, 1))}
            >
              ›
            </button>
          </div>
          <p className="form-error" role="alert">
            {records.error}
          </p>
          {loaded ? (
            <MonthCalendar days={days} weekStart={weekStart} onSelect={setSelected} />
          ) : (
            !records.error && <p className="empty">読み込み中…</p>
          )}
          <CalendarLegend />
        </>
      )}
      {mode === 'calendar' && day?.tap && loaded && (
        <DayDetail
          key={day.date}
          day={day}
          approved={member.approved}
          notice={view.noticeDays.find((candidate) => candidate.date === day.date)}
          koma={view.komaDays.find((candidate) => candidate.date === day.date)}
          join={view.joinDays.find((candidate) => candidate.date === day.date)}
          attendance={loaded.attendance.find((entry) => entry.date === day.date)}
          penalties={loaded.penalties.filter((entry) => entry.date === day.date)}
          onChanged={changed}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
