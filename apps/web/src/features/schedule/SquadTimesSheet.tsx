import { EVENT_MAX_SHOTS, type StoredClubEvent } from '@kyudo/core';
import type { FormEvent } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { TimeField } from '../../components/TimeField.tsx';
import { dateWithWeekday } from '../../lib/format.ts';
import type { RunAction } from '../../lib/useAction.ts';

const datesText = (events: readonly StoredClubEvent[]) =>
  events.length <= 3
    ? events.map((stored) => dateWithWeekday(stored.date)).join('、')
    : `${dateWithWeekday(events[0]!.date)}〜 ${events.length}日`;

/** 強練の時間を、選んだ全部の日にまとめて入れ直す（これ以降すべて・一覧からのまとめて変更） */
export function SquadTimesSheet({
  open,
  events,
  sending,
  error,
  run,
  onClose,
  onSaved,
}: {
  open: boolean;
  events: readonly StoredClubEvent[];
  sending: boolean;
  error: string;
  run: RunAction;
  onClose: () => void;
  onSaved: () => void;
}) {
  const first = events[0]?.event;

  async function submit(submitted: FormEvent<HTMLFormElement>) {
    submitted.preventDefault();
    const form = Object.fromEntries(new FormData(submitted.currentTarget)) as Record<
      string,
      string
    >;
    for (const stored of events) {
      const ok = await run('event-save', {
        date: stored.date,
        participants: stored.event.squad,
        title: stored.event.title,
        deadline: form['deadline'],
        startTime: form['startTime'],
        endTime: form['endTime'],
        shots: form['shots'],
        memo: stored.event.memo,
      });
      if (!ok) return;
    }
    onSaved();
  }

  return (
    <Sheet open={open} label="強練の時間を変える" onClose={onClose}>
      {first && (
        <form className="club-add" onSubmit={(event) => void submit(event)}>
          <h2 className="sheet-title">時間をまとめて変える</h2>
          <p className="sub">
            {datesText(events)}（{events.length}日）
          </p>
          <TimeField
            name="deadline"
            label="集合時刻（遅刻の基準）"
            defaultValue={first.deadline ?? undefined}
            required
            compact
          />
          <div className="date-range">
            <TimeField
              name="startTime"
              label="開始"
              defaultValue={first.startTime ?? undefined}
              required
              compact
            />
            <TimeField
              name="endTime"
              label="終了（任意）"
              defaultValue={first.endTime ?? ''}
              compact
            />
          </div>
          <label>
            引く射数（任意）
            <input
              type="number"
              inputMode="numeric"
              name="shots"
              min={1}
              max={EVENT_MAX_SHOTS}
              defaultValue={first.shots ?? ''}
            />
          </label>
          <p className="form-error" role="alert">
            {error}
          </p>
          <button type="submit" disabled={sending}>
            {events.length}日の時間を変える
          </button>
        </form>
      )}
    </Sheet>
  );
}
