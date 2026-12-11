import {
  clockRange,
  SQUAD_REASON_MAX_LENGTH,
  squadAbsenceDeadline,
  squadAbsenceOpen,
  SQUAD_SCOPE_LABELS,
  type PracticeEvent,
  type SquadDay,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { dateWithWeekday } from '../../lib/format.ts';
import { useAction } from '../../lib/useAction.ts';

/** `13:15集合・13:30〜16:00`。終わりが決まっていなければ `13:30〜`、射数があれば最後に足す */
function timesText({ deadline, startTime, endTime, shots }: PracticeEvent): string {
  const range = clockRange(startTime, endTime);
  const parts = [...(deadline ? [`${deadline}集合`] : []), ...(range ? [range] : [])];
  if (shots !== null) parts.push(`${shots}射`);
  return parts.join('・');
}

/**
 * 日付のシートの、強練（団体メンバーだけ）の欄。
 * 団体メンバーははじめから「参加」。来られないときだけ、前日までに欠席を連絡する（承認なし・罰なし）
 */
export function SquadCard({
  day,
  today,
  onChanged,
}: {
  day: SquadDay;
  today: string;
  /** 連絡や取り消しができたあと、読み直す */
  onChanged: () => void;
}) {
  const action = useAction();
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState('');
  const { event } = day;
  const open = squadAbsenceOpen(day.date, today);
  const until = dateWithWeekday(squadAbsenceDeadline(day.date));

  async function send(absent: boolean, submitted?: FormEvent) {
    submitted?.preventDefault();
    const ok = await action.run('squad-absence', { id: day.id, absent, reason }, () => onChanged());
    if (ok) {
      setWriting(false);
      setReason('');
    }
  }

  return (
    <section className="squad-card" aria-label={event.title}>
      <h3>
        {event.title}
        <span className="squad-badge">団体メンバー（{SQUAD_SCOPE_LABELS[event.squad]}）</span>
      </h3>
      <p className="sub">
        {timesText(event)}
        {event.memo && <small>{event.memo}</small>}
      </p>
      {!day.mine ? null : day.absent ? (
        <>
          <p>
            <b className="squad-absent">欠席を連絡済み</b>
            {day.reason && `（${day.reason}）`}
          </p>
          {open && (
            <button
              type="button"
              className="link-button sheet-cancel"
              disabled={action.sending}
              onClick={() => void send(false)}
            >
              欠席を取り消す
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            <b className="squad-join">参加</b>・出欠の罰はつきません
          </p>
          {open && !writing && (
            <button type="button" className="sheet-button" onClick={() => setWriting(true)}>
              欠席する
            </button>
          )}
          {open && writing && (
            <form className="squad-form" onSubmit={(submitted) => void send(true, submitted)}>
              <label>
                理由
                <input
                  value={reason}
                  maxLength={SQUAD_REASON_MAX_LENGTH}
                  placeholder="例：授業のため"
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <div className="squad-actions">
                <button type="button" className="secondary" onClick={() => setWriting(false)}>
                  やめる
                </button>
                <button type="submit" disabled={action.sending || !reason.trim()}>
                  送る
                </button>
              </div>
            </form>
          )}
        </>
      )}
      {day.mine && (
        <p className="sub">
          {open
            ? `${until}まで、欠席を連絡できます（承認なし）`
            : '連絡・取り消しができるのは前日までです。変えるときは、主将か女子副将に伝えてください。'}
        </p>
      )}
      <p className="form-error" role="alert">
        {action.error}
      </p>
    </section>
  );
}
