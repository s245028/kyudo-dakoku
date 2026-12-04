import { enteredLabel, type EnteredRange } from '@kyudo/core';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { dateWithWeekday } from '../../lib/format.ts';
import type { RunAction } from '../../lib/useAction.ts';

const period = ({ from, to }: EnteredRange) =>
  from === to ? dateWithWeekday(from) : `${dateWithWeekday(from)}〜${dateWithWeekday(to)}`;

/** 役職が入れた連絡・コマ、前に入れた部員ごとの公欠。日が続くものは期間で1行にする */
export function EnteredRow({
  range,
  name,
  enteredBy,
  sending,
  run,
  readOnly,
}: {
  range: EnteredRange;
  name: string;
  /** 入れた人の呼び方（「主将が入力」など） */
  enteredBy: string;
  sending: boolean;
  run: RunAction;
  readOnly: boolean;
}) {
  const legacy = range.kind === 'day_off';
  const days = range.ids.length;
  return (
    <li className="notice-row">
      <p className="notice-row-title">
        <strong>
          {period(range)} {name}
          <small className={legacy ? 'entered-tag entered-tag-legacy' : 'entered-tag'}>
            {legacy ? '前の部員ごとの予定' : enteredBy}
          </small>
        </strong>
        <span className="notice-state notice-state-none">{enteredLabel(range.kind)}</span>
      </p>
      <p className="sub">
        {legacy
          ? '判定しない（前の入れ方のまま）'
          : [range.memo, days > 1 && `${days}日分`].filter(Boolean).join('・')}
      </p>
      {legacy && range.memo && <p className="notice-reason">{range.memo}</p>}
      {!readOnly && (
        <div className="notice-actions">
          <ConfirmButton
            label={days > 1 ? `${days}日分を削除` : '削除'}
            className="small secondary notice-delete"
            disabled={sending}
            onConfirm={() => void run('admin-delete-exceptions', { exceptionIds: range.ids })}
          />
        </div>
      )}
    </li>
  );
}
