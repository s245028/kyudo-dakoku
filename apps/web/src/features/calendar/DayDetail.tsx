import {
  describeAttendanceResult,
  NOTICE_KIND_LABELS,
  PART_LABELS,
  toClockTime,
  type CalendarAttendance,
  type CalendarDay,
  type CalendarPenalty,
  type JoinDay,
  type KomaRequestDay,
  type NoticeDay,
  type NoticeKind,
  type PlanTime,
  type SquadDay,
} from '@kyudo/core';
import { useState, type ReactNode } from 'react';
import type { Home } from '../../lib/home.ts';
import { useAction, type RunAction } from '../../lib/useAction.ts';
import { KomaChangeForm } from '../notice/KomaChange.tsx';
import { NoticeForm } from '../notice/NoticeForm.tsx';
import { KomaCard, NoticeCard } from './SentCard.tsx';
import { SquadCard } from './SquadCard.tsx';

const KINDS = Object.keys(NOTICE_KIND_LABELS) as NoticeKind[];

const planText = (plan: PlanTime) => `${PART_LABELS[plan.part]} ${plan.deadline}`;

type DayDetailProps = {
  day: CalendarDay;
  approved: boolean;
  notice: NoticeDay | undefined;
  koma: KomaRequestDay | undefined;
  join: JoinDay | undefined;
  attendance: CalendarAttendance | undefined;
  penalties: CalendarPenalty[];
  /** その日の強練（団体メンバーだけ。対象ごとに最大3つ） */
  squads: SquadDay[];
  today: string;
  onChanged: (home: Home) => void;
  onSquadChanged: () => void;
};

/** 前後半を変えた日は「変更前 → 変更後」。そのほかは、集合の区分と時刻 */
export function DaySubtitle({
  day,
  koma,
}: {
  day: CalendarDay;
  koma: KomaRequestDay | undefined;
}): ReactNode {
  const request = koma?.request && koma.request.state !== 'rejected' ? koma.request : null;
  const changed = request && koma?.choices.find((choice) => choice.kind === request.kind);
  if (koma && changed) {
    return (
      <>
        {planText(koma.base)}集合 → <b className="sheet-changed">{planText(changed)}</b>
      </>
    );
  }
  return day.plan
    ? `${day.plan.event?.title ?? PART_LABELS[day.plan.part]} ${day.plan.deadline}集合`
    : null;
}

/** 押した日の「自分の出欠」。これからの日は連絡・申請、終わった日は結果と罰 */
export function DayDetail(props: DayDetailProps) {
  const {
    day,
    approved,
    notice,
    koma,
    join,
    attendance,
    penalties,
    squads,
    today,
    onChanged,
    onSquadChanged,
  } = props;
  const action = useAction();
  const run: RunAction = (name, params) =>
    action.run<{ home: Home }>(name, params, ({ home }) => onChanged(home));

  return (
    <>
      {day.tap === 'edit' && (
        <EditBody
          date={day.date}
          notice={notice}
          koma={koma}
          join={join}
          sending={action.sending}
          error={action.error}
          run={run}
        />
      )}
      {day.tap === 'result' && <ResultBody attendance={attendance} penalties={penalties} />}
      {day.tap === 'later' && (
        <p className="sheet-note">{approved ? 'まだ連絡できません' : '承認されると連絡できます'}</p>
      )}
      {day.tap === null && squads.length === 0 && (
        <p className="day-none">連絡や記録はありません</p>
      )}
      {squads.map((squad) => (
        <SquadCard key={squad.id} day={squad} today={today} onChanged={onSquadChanged} />
      ))}
      {squads.some((squad) => !squad.mine) && (
        <p className="sheet-note">団体メンバーの練習です。あなたの出欠には関係ありません。</p>
      )}
    </>
  );
}

function ResultBody({
  attendance,
  penalties,
}: {
  attendance: CalendarAttendance | undefined;
  penalties: CalendarPenalty[];
}) {
  return (
    <>
      {attendance && (
        <p className="sheet-result">
          {describeAttendanceResult(attendance.result, attendance.lateMinutes)}
        </p>
      )}
      {penalties.map((penalty, index) => (
        <p key={index} className="sheet-penalty">
          <span className="cal-penalty">罰</span>
          {penalty.reason}
        </p>
      ))}
    </>
  );
}

type EditBodyProps = {
  date: string;
  notice: NoticeDay | undefined;
  koma: KomaRequestDay | undefined;
  join: JoinDay | undefined;
  sending: boolean;
  error: string;
  run: RunAction;
};

function EditBody({ date, notice, koma, join, sending, error, run }: EditBodyProps) {
  const [writing, setWriting] = useState<NoticeKind | null>(null);
  const [komaOpen, setKomaOpen] = useState(false);
  const sent = notice?.notice ?? null;
  const request = koma?.request ?? null;
  const limit = notice?.limit ?? koma?.limit;
  const errorLine = (
    <p className="form-error" role="alert">
      {error}
    </p>
  );

  // はじめて出すときの入力。出した連絡の変更は、カードの中で行う
  if (writing && notice) {
    return (
      <>
        {errorLine}
        <NoticeForm
          day={notice}
          kind={writing}
          sending={sending}
          onClose={() => setWriting(null)}
          onSubmit={async (reason) => {
            if (await run('submit-notice', { date, kind: writing, reason })) setWriting(null);
          }}
        />
      </>
    );
  }
  if (komaOpen && koma) {
    return (
      <>
        {errorLine}
        <KomaChangeForm
          day={koma}
          sending={sending}
          onClose={() => setKomaOpen(false)}
          onSubmit={async (kind, reason) => {
            if (await run('submit-koma-change', { date, kind, reason })) setKomaOpen(false);
          }}
        />
      </>
    );
  }

  const firstButtons = (!sent && notice?.canSubmit) || (!request && koma?.canSubmit);

  return (
    <>
      {errorLine}
      {join && (
        <div className="sheet-row">
          <div>
            <b>{join.joined ? '参加予定' : '参加の登録なし'}</b>
          </div>
          {join.joined && join.canCancel && (
            <button
              type="button"
              className="link-button sheet-cancel"
              disabled={sending}
              onClick={() => void run('unjoin', { date })}
            >
              参加を取り消す
            </button>
          )}
        </div>
      )}
      {sent && notice && <NoticeCard day={notice} sending={sending} run={run} />}
      {request && koma && <KomaCard day={koma} sending={sending} run={run} />}
      {firstButtons && (
        <div className="sheet-buttons">
          {!sent &&
            notice?.canSubmit &&
            KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                className="sheet-button"
                disabled={sending}
                onClick={() => setWriting(kind)}
              >
                {NOTICE_KIND_LABELS[kind]}
              </button>
            ))}
          {!request && koma?.canSubmit && (
            <button
              type="button"
              className="sheet-button sheet-button-koma"
              disabled={sending}
              onClick={() => setKomaOpen(true)}
            >
              前後半を変える
            </button>
          )}
        </div>
      )}
      {join && !join.joined && join.canJoin && (
        <button type="button" disabled={sending} onClick={() => void run('join', { date })}>
          参加する
        </button>
      )}
      {/* 出した連絡・申請は、カードの下に締め切りを出す */}
      {limit && !sent && !request && <p className="sheet-limit">締め切り {toClockTime(limit)}</p>}
    </>
  );
}
