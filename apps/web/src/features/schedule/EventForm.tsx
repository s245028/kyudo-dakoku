import {
  EVENT_MAX_SHOTS,
  EVENT_MEMO_MAX_LENGTH,
  EVENT_TITLE_MAX_LENGTH,
  SQUAD_SCOPE_LABELS,
  type PracticeEvent,
  type SquadScope,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { TimeField } from '../../components/TimeField.tsx';
import type { RunAction } from '../../lib/useAction.ts';
import { ClubPracticeChoice, type ClubPracticeValue } from './ClubPracticeChoice.tsx';

const AUDIENCE_LABELS = { all: '全員', squad: '団体メンバーだけ' } as const;

/** 行事の日の名前・時刻・射数・内容。`saved` があれば、その行事を直す */
export function EventForm({
  saved,
  today,
  earliest,
  sending,
  run,
}: {
  saved?: { date: string; event: PracticeEvent };
  today: string;
  /** 指定できるいちばん前の日。過ぎた日も変えられる人は、指定なし */
  earliest: string | undefined;
  sending: boolean;
  /** 保存できたら true */
  run: RunAction;
}) {
  const [message, setMessage] = useState('');
  const event = saved?.event;
  const [audience, setAudience] = useState<keyof typeof AUDIENCE_LABELS>(
    event?.squad ? 'squad' : 'all',
  );
  const [scope, setScope] = useState<SquadScope>(event?.squad ?? 'male');
  /** 全員の行事の「この日の部活」。足すときは、はじめは選ばれていない */
  const [club, setClub] = useState<ClubPracticeValue | null>(
    saved ? (event?.clubPractice === false ? 'off' : 'on') : null,
  );
  const everyone = audience === 'all';
  const clubOn = !everyone || club === 'on';

  async function submit(submitted: FormEvent<HTMLFormElement>) {
    submitted.preventDefault();
    const form = submitted.currentTarget;
    const input = Object.fromEntries(new FormData(form));
    setMessage('');
    if (!(await run('event-save', saved ? { ...input, date: saved.date } : input))) return;
    if (!saved) {
      form.reset();
      setClub(null);
    }
    setMessage('保存しました');
  }

  return (
    <form className="form schedule-form" onSubmit={(submitted) => void submit(submitted)}>
      {!saved && (
        <>
          <p className="sub">
            全員の行事の日は、全員がこの時刻で出欠を判定します。曜日の練習や全員の休みより優先し、練習のない日に入れると練習日になります。
          </p>
          <label>
            日付
            <input type="date" name="date" defaultValue={today} min={earliest} required />
          </label>
        </>
      )}
      <input type="hidden" name="participants" value={audience === 'all' ? 'all' : scope} />
      {saved ? (
        <p className="sub">
          参加する人：
          {event?.squad ? `団体メンバーだけ（${SQUAD_SCOPE_LABELS[event.squad]}）` : '全員'}
        </p>
      ) : (
        <div className="field-group">
          <span>参加する人</span>
          <ChoiceRow
            label="参加する人"
            options={AUDIENCE_LABELS}
            value={audience}
            onChange={setAudience}
          />
          {audience === 'squad' && (
            <>
              <ChoiceRow
                label="団体メンバーの対象"
                options={SQUAD_SCOPE_LABELS}
                value={scope}
                onChange={setScope}
              />
              <p className="sub">
                その時期の大会の登録メンバー（選考で決まった人）だけの練習です。ふだんの練習は消さず、同じ日に2つある形になります。団体メンバーは、はじめから参加で、来られないときだけ前日までに欠席を連絡します（承認なし）。出欠の罰はつきません。
              </p>
            </>
          )}
        </div>
      )}
      <label>
        行事の名前
        <input
          name="title"
          defaultValue={event?.title}
          maxLength={EVENT_TITLE_MAX_LENGTH}
          placeholder="例：年末大射会、例会"
          required
        />
      </label>
      {everyone ? (
        <ClubPracticeChoice value={club} onChange={setClub} />
      ) : (
        <input type="hidden" name="clubPractice" value="on" />
      )}
      {clubOn && (
        <>
          <TimeField
            name="deadline"
            label="集合時刻（遅刻の基準）"
            defaultValue={event?.deadline ?? undefined}
            required
            compact
          />
          <div className="date-range">
            <TimeField
              name="startTime"
              label="開始"
              defaultValue={event?.startTime ?? undefined}
              required
              compact
              likeField="deadline"
            />
            <TimeField
              name="endTime"
              label="終了（任意）"
              defaultValue={event?.endTime ?? ''}
              compact
              afterField="startTime"
            />
          </div>
          <label>
            引く射数（任意）
            <span className="unit-input">
              <input
                type="number"
                inputMode="numeric"
                name="shots"
                min={1}
                max={EVENT_MAX_SHOTS}
                defaultValue={event?.shots ?? ''}
              />
              射
            </span>
          </label>
        </>
      )}
      <label>
        内容（任意。部員の画面に出ます）
        <textarea name="memo" defaultValue={event?.memo} maxLength={EVENT_MEMO_MAX_LENGTH} />
      </label>
      <button type="submit" disabled={sending || (everyone && club === null)}>
        {saved ? 'この内容で保存' : '行事を追加する'}
      </button>
      <p className="form-message" role="status">
        {message}
      </p>
    </form>
  );
}
