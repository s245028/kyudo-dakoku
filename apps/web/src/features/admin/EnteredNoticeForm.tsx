import {
  daysBetween,
  ENTERED_KINDS,
  ENTERED_LABELS,
  isPracticeDate,
  MEMO_MAX_LENGTH,
  type EnteredKind,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { MemberPicker, type PickerMember } from '../../components/MemberPicker.tsx';
import type { RunAction } from '../../lib/useAction.ts';

/** 連絡を受けた日時を聞く内容 */
const CONTACT_KINDS: readonly EnteredKind[] = ['absent_notice', 'late_notice'];

/**
 * 役職が入れる連絡と授業のコマ（承認なし）。電話や LINE で聞いた分、前から分かっている休み、授業のコマを、
 * 期間でまとめて入れる
 */
export function EnteredNoticeForm({
  members,
  today,
  earliest,
  sending,
  message,
  run,
}: {
  members: readonly PickerMember[];
  today: string;
  /** 入れられるいちばん前の日。過ぎた日も入れられる人は、指定なし */
  earliest: string | undefined;
  sending: boolean;
  message: string;
  run: RunAction;
}) {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<EnteredKind>('absent_notice');
  const days =
    isPracticeDate(from) && isPracticeDate(to || from) && to >= from
      ? daysBetween(from, to || from) + 1
      : 1;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = new FormData(form);
    const contacted = input.get('contacted');
    const ok = await run('admin-add-exception', {
      memberId: input.get('memberId'),
      from,
      to,
      kind,
      memo: input.get('memo'),
      // 入力は日本時間
      contactedAt: typeof contacted === 'string' && contacted ? `${contacted}:00+09:00` : '',
    });
    if (!ok) return;
    form.reset();
    setFrom(today);
    setTo('');
  }

  return (
    <details className="disclosure entered-disclosure">
      <summary className="add-button">役職が入れる（承認なし）</summary>
      <form className="form fade-in" onSubmit={(event) => void submit(event)}>
        <p className="hint">電話や LINE で聞いた分、前から分かっている休み、授業のコマ</p>
        <MemberPicker members={members} />
        <div className="date-range">
          <label>
            はじめの日
            <input
              type="date"
              value={from}
              min={earliest}
              onChange={(event) => setFrom(event.target.value)}
              required
            />
          </label>
          <label>
            おわりの日（1日なら空）
            <input
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
        </div>
        <fieldset className="kind-choices">
          <legend>内容</legend>
          {ENTERED_KINDS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={candidate === kind}
              onClick={() => setKind(candidate)}
            >
              {ENTERED_LABELS[candidate]}
            </button>
          ))}
        </fieldset>
        <label>
          理由
          <input name="memo" maxLength={MEMO_MAX_LENGTH} />
        </label>
        {CONTACT_KINDS.includes(kind) && (
          <label>
            連絡を受けた日時（空なら締め切り内の扱い）
            <input type="datetime-local" name="contacted" />
          </label>
        )}
        <button type="submit" disabled={sending}>
          {days}日分を入れる
        </button>
        <p className="form-message" role="status">
          {message}
        </p>
      </form>
    </details>
  );
}
