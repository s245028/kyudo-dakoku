import {
  addDays,
  describeEvent,
  squadCounts,
  squadLabel,
  SQUAD_SCOPE_LABELS,
  type SquadDay,
} from '@kyudo/core';
import { useCallback, useState } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { loadSquadAttendance, loadSquadDays } from '../../lib/calendarQueries.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { useRemote } from '../../lib/useRemote.ts';

/** これから何日先の強練まで、取りまとめに出すか */
const AHEAD_DAYS = 120;

const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

/**
 * 強練の出欠（取りまとめ）。団体メンバーだけの強練の、参加・欠席の人数と一人ずつの一覧。
 * 見られるのは、男子強練＝主将、女子強練＝女子副将、男女合同＝両方（管理者も）
 */
export function SquadAttendanceSection({
  today,
  standalone = false,
}: {
  today: string;
  /** 役職の項目として単独で開いたとき（見られる強練がなくても、案内を出す） */
  standalone?: boolean;
}) {
  const days = useRemote(
    useCallback(() => loadSquadDays(today, addDays(today, AHEAD_DAYS)), [today]),
  );
  const visible: SquadDay[] = (days.data ?? []).filter((day) => day.canView);
  const [chosen, setChosen] = useState<string | null>(null);
  const current = visible.find((day) => day.id === chosen) ?? visible[0];
  if (days.data && visible.length === 0) {
    return standalone ? <p className="empty">これから見られる強練の出欠はありません</p> : null;
  }

  return (
    <section className="squad-attendance" aria-label="強練の出欠">
      <h3>
        強練の出欠<small>取りまとめ</small>
      </h3>
      {!days.data && !days.error && <Skeleton shape="rows" count={2} />}
      <p className="form-error" role="alert">
        {days.error}
      </p>
      {visible.length > 0 && (
        <div className="seg squad-tabs" role="group" aria-label="強練の日">
          {visible.map((day) => (
            <button
              key={day.id}
              type="button"
              className={day.id === current?.id ? 'seg-current' : undefined}
              aria-pressed={day.id === current?.id}
              onClick={() => setChosen(day.id)}
            >
              {shortDate(day.date)} {SQUAD_SCOPE_LABELS[day.event.squad]}
            </button>
          ))}
        </div>
      )}
      {current && (
        <p className="sub">
          {dateWithWeekday(current.date)} {current.event.title}（{squadLabel(current.event)}）・
          {describeEvent(current.event)}
        </p>
      )}
      {current && <SquadAttendees id={current.id} />}
      <p className="hint">
        男子強練は主将、女子強練は女子副将、男女合同は両方が見られます。団体メンバーははじめから参加で、欠席の連絡に承認はいりません。
      </p>
    </section>
  );
}

/** 1日ぶんの、参加・欠席の人数と一人ずつの一覧 */
function SquadAttendees({ id }: { id: string }) {
  const attendance = useRemote(useCallback(() => loadSquadAttendance(id), [id]));
  const counts = attendance.data ? squadCounts(attendance.data.members) : null;
  return (
    <>
      <p className="form-error" role="alert">
        {attendance.error}
      </p>
      {counts && (
        <div className="squad-counts">
          <p>
            <b>{counts.joining}</b>
            <span>参加</span>
          </p>
          <p>
            <b>{counts.absent}</b>
            <span>欠席</span>
          </p>
          <p>
            <b>{counts.members}</b>
            <span>団体メンバー</span>
          </p>
        </div>
      )}
      {attendance.data && (
        <ul className="list squad-list">
          {attendance.data.members.map((member) => (
            <li key={member.memberId}>
              <span>{member.name}</span>
              <span className={member.absent ? 'squad-absent' : 'squad-join'}>
                {member.absent ? '欠席' : '参加'}
              </span>
              {member.absent && member.reason && <small className="sub">{member.reason}</small>}
            </li>
          ))}
          {attendance.data.members.length === 0 && (
            <li className="empty">
              団体メンバーがいません（選考のメンバーの印を確かめてください）
            </li>
          )}
        </ul>
      )}
    </>
  );
}
