import {
  EVENT_MAX_SHOTS,
  EVENT_TITLE_MAX_LENGTH,
  type ScheduleEntry,
  type StoredClubEvent,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { TimeField } from '../../components/TimeField.tsx';
import type { RunAction } from '../../lib/useAction.ts';
import { ClubPracticeChoice, type ClubPracticeValue } from './ClubPracticeChoice.tsx';

/** 直す予定。休み・休講・補講は期間でまとめて、行事・強練は1日ずつ */
export type Editing =
  | { type: 'range'; label: string; entries: readonly ScheduleEntry[] }
  | { type: 'event'; stored: StoredClubEvent };

/** 足した予定を直す画面。日付（期間）・メモ・行事や強練の時刻と射数を、あとから変えられる */
export function ClubEditSheet({
  editing,
  earliest,
  sending,
  error,
  run,
  onClose,
}: {
  editing: Editing;
  /** 選べる最初の日。過ぎた日を直せる人は未指定 */
  earliest: string | undefined;
  sending: boolean;
  error: string;
  run: RunAction;
  onClose: () => void;
}) {
  /** 全員の行事の「この日の部活」。いまの値から始める */
  const [club, setClub] = useState<ClubPracticeValue | null>(
    editing.type === 'event' && editing.stored.event.clubPractice === false ? 'off' : 'on',
  );
  const squad = editing.type === 'event' && Boolean(editing.stored.event.squad);

  async function submit(submitted: FormEvent<HTMLFormElement>) {
    submitted.preventDefault();
    const form = Object.fromEntries(new FormData(submitted.currentTarget)) as Record<
      string,
      string
    >;
    const ok =
      editing.type === 'range'
        ? await run('schedule-edit', {
            ids: editing.entries.map((entry) => entry.id),
            from: form['from'],
            to: form['to'] || form['from'],
            memo: form['memo'] ?? '',
          })
        : await run('event-edit', {
            id: editing.stored.id,
            date: form['date'],
            title: form['title'],
            clubPractice: squad ? 'on' : (club ?? ''),
            deadline: form['deadline'],
            startTime: form['startTime'],
            endTime: form['endTime'],
            shots: form['shots'],
            memo: form['memo'],
          });
    if (ok) onClose();
  }

  const dates = editing.type === 'range' ? editing.entries.map((entry) => entry.date).sort() : [];
  return (
    <Sheet open label="予定を直す" onClose={onClose}>
      <form className="form club-edit" onSubmit={(event) => void submit(event)}>
        <h2 className="sheet-title">予定を直す</h2>
        {editing.type === 'range' ? (
          <>
            <p className="sub">{editing.label}</p>
            <div className="date-range">
              <label>
                はじめの日
                <input type="date" name="from" defaultValue={dates[0]} min={earliest} required />
              </label>
              <label>
                おわりの日
                <input type="date" name="to" defaultValue={dates.at(-1)} min={earliest} required />
              </label>
            </div>
            <label>
              メモ（任意）
              <input name="memo" defaultValue={editing.entries[0]?.memo ?? ''} />
            </label>
          </>
        ) : (
          <>
            <p className="sub">
              {editing.stored.event.squad ? '強練' : '行事'}
              ：日付を変えると、その日に移ります
            </p>
            <label>
              日付
              <input
                type="date"
                name="date"
                defaultValue={editing.stored.date}
                min={earliest}
                required
              />
            </label>
            {editing.stored.event.squad ? null : (
              <label>
                行事の名前
                <input
                  name="title"
                  maxLength={EVENT_TITLE_MAX_LENGTH}
                  defaultValue={editing.stored.event.title}
                  required
                />
              </label>
            )}
            {squad ? null : <ClubPracticeChoice value={club} onChange={setClub} />}
            {club === 'on' && (
              <>
                <TimeField
                  name="deadline"
                  label="集合時刻（遅刻の基準）"
                  defaultValue={editing.stored.event.deadline ?? undefined}
                  required
                  compact
                />
                <div className="date-range">
                  <TimeField
                    name="startTime"
                    label="開始"
                    defaultValue={editing.stored.event.startTime ?? undefined}
                    required
                    compact
                    likeField="deadline"
                  />
                  <TimeField
                    name="endTime"
                    label="終了（任意）"
                    defaultValue={editing.stored.event.endTime ?? undefined}
                    compact
                    afterField="startTime"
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
                    defaultValue={editing.stored.event.shots ?? ''}
                  />
                </label>
              </>
            )}
            <label>
              メモ（任意）
              <input name="memo" defaultValue={editing.stored.event.memo} />
            </label>
          </>
        )}
        <p className="form-error" role="alert">
          {error}
        </p>
        <div className="club-select-actions">
          <button type="submit" disabled={sending}>
            直す
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            やめる
          </button>
        </div>
      </form>
    </Sheet>
  );
}
