import {
  KOMA_REQUEST_LABELS,
  NOTICE_KIND_LABELS,
  NOTICE_REASON_MAX_LENGTH,
  toClockTime,
  toPracticeDate,
  weekdayOf,
  type KomaChangeKind,
  type NoticeKind,
  type PracticeRule,
} from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { dateWithWeekday, shortDate } from '../../lib/format.ts';
import { APPROVAL_LABELS } from '../../lib/noticeLabels.ts';
import type { StoredException } from '../../lib/queries.ts';
import type { RunAction } from '../../lib/useAction.ts';
import { Collapse } from '../../components/Collapse.tsx';

/** 承認の対象でない連絡（部員が締め切り後に出したもの）の説明 */
const OVERDUE_LABEL = '締め切り後（連絡遅れ）';

function contactText(contactedAt: string): string {
  const at = new Date(contactedAt);
  return `連絡 ${shortDate(toPracticeDate(at))} ${toClockTime(at)}`;
}

/** 連絡の種類か、申請したコマ変更の内容 */
function summaryOf(notice: StoredException, rules: readonly PracticeRule[]): string {
  if (notice.kind in NOTICE_KIND_LABELS) return NOTICE_KIND_LABELS[notice.kind as NoticeKind];
  const kind = notice.kind as KomaChangeKind;
  const rule = rules.find(
    (candidate) => candidate.weekday === weekdayOf(notice.date) && candidate.condition === kind,
  );
  const before = notice.baseDeadline?.slice(0, 5);
  const times = rule && before ? `（集合 ${before} → ${rule.deadline}）` : '';
  return `コマ変更：${KOMA_REQUEST_LABELS[kind]}${times}`;
}

type NoticeRowProps = {
  notice: StoredException;
  rules: readonly PracticeRule[];
  name: string;
  sending: boolean;
  run: RunAction;
  readOnly: boolean;
};

export function NoticeRow({ notice, rules, name, sending, run, readOnly }: NoticeRowProps) {
  const [rejecting, setRejecting] = useState(false);
  const { approval } = notice;
  const review = (decision: 'approved' | 'rejected', rejectionReason = '') =>
    run('admin-review-notice', {
      exceptionId: notice.id,
      approval: decision,
      rejectionReason,
    });

  async function reject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('rejectionReason');
    if (await review('rejected', typeof reason === 'string' ? reason : '')) setRejecting(false);
  }

  return (
    <li className="notice-row">
      <p className="notice-row-title">
        <strong>
          {dateWithWeekday(notice.date)} {name}
          {notice.selfSubmitted && <small className="entered-tag">本人</small>}
        </strong>
        <span className={`notice-state notice-state-${approval ?? 'none'}`}>
          {approval ? APPROVAL_LABELS[approval] : OVERDUE_LABEL}
        </span>
      </p>
      <p className="sub">
        {summaryOf(notice, rules)}
        {notice.contactedAt && `・${contactText(notice.contactedAt)}`}
      </p>
      {notice.memo && <p className="notice-reason">{notice.memo}</p>}
      {notice.rejectionReason && <p className="sub">却下の理由：{notice.rejectionReason}</p>}
      {!readOnly && !rejecting && (
        <div className="notice-actions">
          {approval && approval !== 'approved' && (
            <button
              type="button"
              className="small"
              disabled={sending}
              onClick={() => void review('approved')}
            >
              承認する
            </button>
          )}
          {approval && approval !== 'rejected' && (
            <button
              type="button"
              className="small secondary"
              disabled={sending}
              onClick={() => setRejecting(true)}
            >
              却下する
            </button>
          )}
          <ConfirmButton
            label="削除"
            className="small secondary notice-delete"
            disabled={sending}
            onConfirm={() => void run('admin-delete-exception', { exceptionId: notice.id })}
          />
        </div>
      )}
      <Collapse open={rejecting}>
        <form className="form notice-form" onSubmit={(event) => void reject(event)}>
          <label>
            却下の理由（任意。本人に表示します）
            <input name="rejectionReason" maxLength={NOTICE_REASON_MAX_LENGTH} />
          </label>
          <button type="submit" className="danger" disabled={sending}>
            却下を確定する
          </button>
          <button type="button" className="secondary" onClick={() => setRejecting(false)}>
            やめる
          </button>
        </form>
      </Collapse>
    </li>
  );
}
