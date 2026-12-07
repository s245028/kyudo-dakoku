import { highRoundRate, selectionRate, type SelectionResult } from '@kyudo/core';
import { useState } from 'react';
import { ConfirmButton } from '../../../components/ConfirmButton.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { type StoredSelection } from '../../../lib/clubTachiQueries.ts';
import { percent, statusLabel } from './labels.ts';
import { BreakdownBand } from './BreakdownBand.tsx';

function ReasonEditor({
  reason,
  onChange,
}: {
  reason: string | null;
  onChange: (reason: string | null) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async (next: string | null) => {
    setBusy(true);
    try {
      await onChange(next);
      setText('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="club-reason-edit">
      <h4>理由</h4>
      {reason ? (
        <>
          <p className="club-reason-text">{reason}</p>
          <ConfirmButton
            label="理由ありを外す"
            className="small secondary"
            disabled={busy}
            onConfirm={() => void change(null)}
          />
        </>
      ) : (
        <>
          <p className="hint">
            理由がある人は、選考の終了日のあと、補充の期限まで足りない射を補充できます。
          </p>
          <label>
            理由
            <input
              value={text}
              placeholder="例：けがで練習を休んだ"
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="small"
            disabled={busy || !text.trim()}
            onClick={() => void change(text.trim())}
          >
            理由ありにする
          </button>
        </>
      )}
    </div>
  );
}

/** 名前を押したときに開く、その人の詳細。内訳と、（選考を扱う人は）理由の付け外し */
export function PersonSheet({
  selection,
  result,
  manageable,
  onClose,
  onChange,
}: {
  selection: StoredSelection;
  result: SelectionResult | undefined;
  manageable: boolean;
  onClose: () => void;
  onChange: (memberId: string, next: { reason: string | null }) => Promise<void>;
}) {
  const member = result?.member;
  return (
    <Sheet open={!!result} label={`${member?.name ?? ''}の詳細`} onClose={onClose}>
      {result && member && (
        <div className="club-person-sheet">
          <h3>
            {member.name}
            {member.hasReason && <small className="club-reason-tag">理由あり</small>}
          </h3>
          <p className="club-person-status">
            <span className={`club-status club-status-${result.status}`}>
              {statusLabel(result)}
            </span>
            <span>
              {result.shots}/{selection.countShots}射・的中 {result.hits}・
              {percent(selectionRate(result))}
            </span>
          </p>
          <BreakdownBand breakdown={result.breakdown} />
          <p className="club-band-legend">
            {[0, 1, 2, 3, 4].map((index) => (
              <span key={index}>
                <i className={`club-band-${index}`} />
                {index}中 {result.breakdown[index]}回
              </span>
            ))}
          </p>
          <dl className="club-breakdown-rates">
            <div className="club-rate-low">
              <dt>0中・1中をした率</dt>
              <dd>
                {percent(
                  result.completeRounds
                    ? (result.breakdown[0] + result.breakdown[1]) / result.completeRounds
                    : null,
                )}
                <small>
                  （{result.breakdown[0] + result.breakdown[1]}/{result.completeRounds}立）
                </small>
              </dd>
            </div>
            <div className="club-rate-high">
              <dt>3中・4中をした率</dt>
              <dd>
                {percent(highRoundRate(result))}
                <small>
                  （{result.highRounds}/{result.completeRounds}立）
                </small>
              </dd>
            </div>
            <div>
              <dt>皆中率</dt>
              <dd>
                {percent(
                  result.completeRounds ? result.breakdown[4] / result.completeRounds : null,
                )}
                <small>
                  （{result.breakdown[4]}/{result.completeRounds}立）
                </small>
              </dd>
            </div>
          </dl>
          {manageable && (
            <ReasonEditor
              key={member.memberId}
              reason={member.reason}
              onChange={(reason) => onChange(member.memberId, { reason })}
            />
          )}
        </div>
      )}
    </Sheet>
  );
}
