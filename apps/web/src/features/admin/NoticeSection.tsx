import {
  addDays,
  groupEntered,
  ROLE_LABELS,
  type EnteredEntry,
  type EnteredRange,
} from '@kyudo/core';
import { useCallback, useState } from 'react';
import type { Home } from '../../lib/home.ts';
import {
  loadDirectory,
  loadJoins,
  loadNotices,
  loadRoster,
  loadRules,
  type StoredException,
} from '../../lib/queries.ts';
import { useAction } from '../../lib/useAction.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { EnteredNoticeForm } from './EnteredNoticeForm.tsx';
import { EnteredRow } from './EnteredRow.tsx';
import { JoinSection } from './JoinSection.tsx';
import { NoticeRow } from './NoticeRow.tsx';
import { SquadAttendanceSection } from './SquadAttendanceSection.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';

/** 過ぎた連絡をさかのぼって出す日数 */
const HISTORY_DAYS = 30;

/** 役職が入れた連絡・授業のコマ・前の公欠（承認の対象でなく、部員が出した連絡遅れでもないもの） */
const isEntered = (notice: StoredException) =>
  notice.approval === null && !notice.selfSubmitted && notice.memberId !== null;

/** 一覧の1件。部員が出した連絡か、役職が入れた期間 */
type Item = { from: string; to: string } & ({ notice: StoredException } | { range: EnteredRange });

/**
 * 連絡の承認。部員がアプリで出した連絡・申請を承認・却下し、役職が連絡や授業のコマを入れる。
 * 引退した人の参加（OB・OGの参加）もここ。
 */
export function NoticeSection({
  today,
  onHome,
  canReview,
  canEnter,
  canEnterPast,
}: {
  today: string;
  onHome: (home: Home) => void;
  /** 承認・却下・削除ができる（主将・副将）。副務は見るだけ、主務は入れるだけ */
  canReview: boolean;
  /** 連絡とコマを入れられる（主将・副将・主務） */
  canEnter: boolean;
  /** 過ぎた日にも入れられる（主将・副将） */
  canEnterPast: boolean;
}) {
  const load = useCallback(async () => {
    const since = addDays(today, -HISTORY_DAYS);
    const [directory, roster, notices, joins, rules] = await Promise.all([
      loadDirectory(),
      // 役職の名前は、名簿を読める人にだけ出る（読めない人には空）
      loadRoster().catch(() => []),
      loadNotices(since),
      loadJoins(today),
      loadRules(),
    ]);
    return { directory, roster, notices, joins, rules };
  }, [today]);
  const { data, error, reload } = useRemote(load);
  const action = useAction();
  const [enteredMessage, setEnteredMessage] = useState('');

  const run = (name: string, params: object) =>
    action.run<{ home?: Home }>(name, params, async ({ home }) => {
      if (home) onHome(home);
      await reload();
    });
  const runEntered = (name: string, params: object) => {
    setEnteredMessage('');
    return action.run<{ entered?: number; skipped?: number }>(name, params, async (reply) => {
      const { entered = 0, skipped = 0 } = reply;
      setEnteredMessage(
        skipped > 0
          ? `${entered}日分を入れました（${skipped}日分は、本人が連絡を出しているため入れていません）`
          : `${entered}日分を入れました`,
      );
      await reload();
    });
  };

  const nameOf = (memberId: string | null) =>
    data?.directory.find((member) => member.id === memberId)?.name ?? '不明';
  const enteredBy = (id: string | null) => {
    if (id === null) return '管理者が入力';
    const role = data?.roster.find((member) => member.id === id)?.role;
    return `${role && role !== 'member' ? ROLE_LABELS[role] : '役職'}が入力`;
  };

  const notices = data?.notices ?? [];
  const pending = notices.filter((notice) => notice.approval === 'pending');
  const items: Item[] = [
    ...notices
      .filter((notice) => notice.approval !== 'pending' && !isEntered(notice))
      .map((notice) => ({ from: notice.date, to: notice.date, notice })),
    ...groupEntered(
      notices.filter(isEntered).map((notice): EnteredEntry => ({
        id: notice.id,
        date: notice.date,
        memberId: notice.memberId!,
        kind: notice.kind,
        memo: notice.memo,
        enteredBy: notice.enteredBy,
      })),
    ).map((range) => ({ from: range.from, to: range.to, range })),
  ].sort((a, b) => a.from.localeCompare(b.from));

  const row = (item: Item) =>
    'notice' in item ? (
      <NoticeRow
        key={item.notice.id}
        notice={item.notice}
        rules={data?.rules ?? []}
        name={nameOf(item.notice.memberId)}
        sending={action.sending}
        run={run}
        readOnly={!canReview}
      />
    ) : (
      <EnteredRow
        key={item.range.ids[0]}
        range={item.range}
        name={nameOf(item.range.memberId)}
        enteredBy={enteredBy(item.range.enteredBy)}
        sending={action.sending}
        run={run}
        readOnly={!canReview}
      />
    );
  const list = (shown: Item[], empty: string) => (
    <ul className="list">
      {!data && !error && <Skeleton shape="rows" as="li" />}
      {data && shown.length === 0 && <li className="empty">{empty}</li>}
      {shown.map(row)}
    </ul>
  );
  const past = items.filter((item) => item.to < today);

  return (
    <>
      <div className="toolbar">
        <button type="button" className="small secondary" onClick={() => void reload()}>
          読み直す
        </button>
      </div>
      <p className="form-error" role="alert">
        {action.error || error}
      </p>
      <h3 className="notice-heading">
        承認待ち{data && `（${pending.length}件）`}
        <small>部員がアプリで出したもの</small>
      </h3>
      <p className="hint">
        {canReview
          ? '承認か却下をするまで、その人の罰は保留します。却下は、連絡や申請がないのと同じ扱いです。'
          : '承認と却下は、主将・副将が行います。承認か却下をするまで、その人の罰は保留します。'}
      </p>
      {list(
        pending.map((notice) => ({ from: notice.date, to: notice.date, notice })),
        '承認待ちはありません',
      )}
      {canEnter && data && (
        <EnteredNoticeForm
          members={data.directory.filter(
            (member) => member.status === 'active' || member.status === 'retired',
          )}
          today={today}
          earliest={canEnterPast ? undefined : today}
          sending={action.sending}
          message={enteredMessage}
          run={runEntered}
        />
      )}
      <h3>今日以降の連絡</h3>
      {list(
        items.filter((item) => item.to >= today),
        'ありません',
      )}
      {past.length > 0 && (
        <details className="past">
          <summary>
            過ぎた連絡（{HISTORY_DAYS}日前から・{past.length}件）
          </summary>
          <p className="hint">
            過ぎた日の連絡を変えたときは、「出欠の判定」でその日の出欠を計算し直してください。
          </p>
          {list(past, 'ありません')}
        </details>
      )}
      <SquadAttendanceSection today={today} />
      {data && (
        <JoinSection
          joins={data.joins}
          members={data.directory}
          today={today}
          sending={action.sending}
          readOnly={!canReview}
          run={run}
        />
      )}
    </>
  );
}
