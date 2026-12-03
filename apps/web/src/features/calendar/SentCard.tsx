import {
  KOMA_REQUEST_LABELS,
  NOTICE_KIND_LABELS,
  NOTICE_REASON_MAX_LENGTH,
  PART_LABELS,
  toClockTime,
  type KomaRequestDay,
  type NoticeDay,
  type NoticeKind,
  type NoticeState,
} from '@kyudo/core';
import { useState, type FormEvent, type ReactNode } from 'react';
import { APPROVAL_LABELS } from '../../lib/noticeLabels.ts';

const KINDS = Object.keys(NOTICE_KIND_LABELS) as NoticeKind[];

/** 札に出す連絡の状態。締め切り後の連絡は「連絡遅れ」 */
const STATE_LABELS: Record<NoticeState, string> = { ...APPROVAL_LABELS, overdue: '連絡遅れ' };

const CLOSED_MESSAGE = '締め切りを過ぎたので、変更・取り消しはできません';

type Mode = 'view' | 'edit' | 'cancel';

type SentCardProps = {
  title: string;
  state: NoticeState;
  /** 札の色を、前後半の変更（青）にする */
  koma?: boolean;
  /** 「理由：〜」など、札の下に1行ずつ出す内容 */
  lines: string[];
  canChange: boolean;
  canCancel: boolean;
  /** 却下された連絡と申請は、「内容を変える」を「出し直す」にする */
  rejected: boolean;
  /** カードの下に出す1行 */
  footer: string;
  sending: boolean;
  renderEdit: (close: () => void) => ReactNode;
  cancelTitle: string;
  cancelBody: ReactNode;
  /** 取り消せたら true */
  onCancel: () => Promise<boolean>;
};

/**
 * 出した連絡・申請の1枚のカード。ふだんは内容と「内容を変える」「取り消す」、
 * 押すとカードの中身がその場で入力・確認に切り替わる
 */
function SentCard(props: SentCardProps) {
  const [mode, setMode] = useState<Mode>('view');
  const { canChange, canCancel, sending } = props;
  const view = () => setMode('view');

  return (
    <>
      <div className="sent-card">
        <div key={mode} className="fade-in">
          {mode === 'view' && (
            <>
              <p className="sent-head">
                <b>{props.title}</b>
                <span
                  className={`sheet-chip sheet-chip-${props.state}${props.koma ? ' sheet-chip-koma' : ''}`}
                >
                  {STATE_LABELS[props.state]}
                </span>
              </p>
              {props.lines.map((line) => (
                <p key={line} className="sent-line">
                  {line}
                </p>
              ))}
              {(canChange || canCancel) && (
                <div className="sent-buttons">
                  {canChange && (
                    <button
                      type="button"
                      className="sent-button sent-button-green"
                      disabled={sending}
                      onClick={() => setMode('edit')}
                    >
                      {props.rejected ? '出し直す' : '内容を変える'}
                    </button>
                  )}
                  {canCancel && (
                    <button
                      type="button"
                      className="sent-button sent-button-red"
                      disabled={sending}
                      onClick={() => setMode('cancel')}
                    >
                      取り消す
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {mode === 'edit' && props.renderEdit(view)}
          {mode === 'cancel' && (
            <>
              <h3 className="sent-title">{props.cancelTitle}</h3>
              <p className="sent-warn">{props.cancelBody}</p>
              <div className="sent-buttons">
                <button type="button" className="sent-button sent-button-green" onClick={view}>
                  やめる
                </button>
                <button
                  type="button"
                  className="sent-button sent-button-red-fill"
                  disabled={sending}
                  onClick={() => void props.onCancel()}
                >
                  取り消す
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {mode === 'view' && props.footer && <p className="sheet-limit">{props.footer}</p>}
    </>
  );
}

/** カードの下の1行。変えられるときは締め切りを、変えられないときは理由を出す */
function footerOf(options: {
  limit: Date;
  canChange: boolean;
  canCancel: boolean;
  /** 変えられない理由。上から順に使う */
  blocked: string[];
}): string {
  const { limit, canChange, canCancel, blocked } = options;
  const time = `${toClockTime(limit)}（締め切り）`;
  if (canChange) return `${time}まで変更・取り消しができます`;
  if (canCancel) return `${time}まで取り消しができます`;
  return blocked[0] ?? CLOSED_MESSAGE;
}

type CardActions = {
  sending: boolean;
  run: (name: string, params: object) => Promise<boolean>;
};

/** 出した欠席・遅刻の連絡 */
export function NoticeCard({ day, sending, run }: { day: NoticeDay } & CardActions) {
  const { notice } = day;
  if (!notice) return null;
  const rejected = notice.state === 'rejected';
  const blocked = [
    ...(notice.selfSubmitted ? [] : ['主将が入力した連絡のため、変更できません']),
    CLOSED_MESSAGE,
  ];

  return (
    <SentCard
      title={`${NOTICE_KIND_LABELS[notice.kind]}の連絡`}
      state={notice.state}
      lines={[
        ...(notice.reason ? [`理由：${notice.reason}`] : []),
        ...(notice.rejectionReason ? [`却下の理由：${notice.rejectionReason}`] : []),
      ]}
      canChange={day.canSubmit}
      canCancel={day.canCancel}
      rejected={rejected}
      footer={footerOf({
        limit: day.limit,
        canChange: day.canSubmit,
        canCancel: day.canCancel,
        blocked,
      })}
      sending={sending}
      renderEdit={(close) => (
        <NoticeEditForm
          initialKind={notice.kind}
          initialReason={notice.reason}
          sending={sending}
          onClose={close}
          onSubmit={async (kind, reason) => {
            if (await run('submit-notice', { date: day.date, kind, reason })) close();
          }}
        />
      )}
      cancelTitle={`${NOTICE_KIND_LABELS[notice.kind]}の連絡を取り消しますか？`}
      cancelBody={
        <>
          取り消すと、<strong>連絡を出していない</strong>
          状態に戻ります。このまま遅刻・欠席すると罰がつきます。
        </>
      }
      onCancel={() => run('cancel-notice', { date: day.date })}
    />
  );
}

/** 出した前後半の変更（コマ変更の申請） */
export function KomaCard({ day, sending, run }: { day: KomaRequestDay } & CardActions) {
  const { request } = day;
  if (!request) return null;
  const part = day.choices.find((choice) => choice.kind === request.kind)?.part;

  return (
    <SentCard
      title={part ? `${PART_LABELS[part]}に変更` : '前後半の変更'}
      state={request.state}
      koma
      lines={[
        `理由：${request.reason}`,
        ...(request.rejectionReason ? [`却下の理由：${request.rejectionReason}`] : []),
      ]}
      canChange={day.canSubmit}
      canCancel={day.canCancel}
      rejected={request.state === 'rejected'}
      footer={footerOf({
        limit: day.limit,
        canChange: day.canSubmit,
        canCancel: day.canCancel,
        blocked: [],
      })}
      sending={sending}
      renderEdit={(close) => (
        <KomaEditForm
          day={day}
          sending={sending}
          onClose={close}
          onSubmit={async (kind, reason) => {
            if (await run('submit-koma-change', { date: day.date, kind, reason })) close();
          }}
        />
      )}
      cancelTitle="前後半の変更を取り消しますか？"
      cancelBody={
        <>
          取り消すと、<strong>前後半の変更を出していない</strong>状態に戻ります。
        </>
      }
      onCancel={() => run('cancel-koma-change', { date: day.date })}
    />
  );
}

type EditButtonsProps = { sending: boolean; disabled: boolean; onClose: () => void };

function EditButtons({ sending, disabled, onClose }: EditButtonsProps) {
  return (
    <div className="sent-buttons">
      <button type="button" className="sent-button sent-button-green" onClick={onClose}>
        やめる
      </button>
      <button
        type="submit"
        className="sent-button sent-button-green-fill"
        disabled={sending || disabled}
      >
        変更して送る
      </button>
    </div>
  );
}

function NoticeEditForm(props: {
  initialKind: NoticeKind;
  initialReason: string;
  sending: boolean;
  onClose: () => void;
  onSubmit: (kind: NoticeKind, reason: string) => unknown;
}) {
  const [kind, setKind] = useState(props.initialKind);
  const [reason, setReason] = useState(props.initialReason);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void props.onSubmit(kind, reason);
  }

  return (
    <form className="sent-edit" onSubmit={submit}>
      <h3 className="sent-title">連絡を変更</h3>
      <div className="seg" role="group" aria-label="欠席か遅刻か">
        {KINDS.map((id) => (
          <button
            key={id}
            type="button"
            className={id === kind ? 'seg-current' : undefined}
            aria-pressed={id === kind}
            onClick={() => setKind(id)}
          >
            {NOTICE_KIND_LABELS[id]}
          </button>
        ))}
      </div>
      <label>
        理由
        <textarea
          value={reason}
          maxLength={NOTICE_REASON_MAX_LENGTH}
          onChange={(event) => setReason(event.target.value)}
          required
        />
      </label>
      <p className="sent-note">送ると、主将の承認待ちに戻ります。</p>
      <EditButtons sending={props.sending} disabled={!reason.trim()} onClose={props.onClose} />
    </form>
  );
}

function KomaEditForm(props: {
  day: KomaRequestDay;
  sending: boolean;
  onClose: () => void;
  onSubmit: (kind: string, reason: string) => unknown;
}) {
  const { day } = props;
  const current = day.request;
  const [kind, setKind] = useState<string>(
    day.choices.find((choice) => choice.kind === current?.kind)?.kind ?? day.choices[0]?.kind ?? '',
  );
  const [reason, setReason] = useState(current?.reason ?? '');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void props.onSubmit(kind, reason);
  }

  return (
    <form className="sent-edit" onSubmit={submit}>
      <h3 className="sent-title">前後半の変更を変更</h3>
      <label>
        変更後の内容
        <select value={kind} onChange={(event) => setKind(event.target.value)}>
          {day.choices.map((choice) => (
            <option key={choice.kind} value={choice.kind}>
              {KOMA_REQUEST_LABELS[choice.kind]}（{choice.deadline}集合）
            </option>
          ))}
        </select>
      </label>
      <label>
        理由
        <textarea
          value={reason}
          maxLength={NOTICE_REASON_MAX_LENGTH}
          onChange={(event) => setReason(event.target.value)}
          required
        />
      </label>
      <p className="sent-note">送ると、主将の承認待ちに戻ります。</p>
      <EditButtons sending={props.sending} disabled={!reason.trim()} onClose={props.onClose} />
    </form>
  );
}
