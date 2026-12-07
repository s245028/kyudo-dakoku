import {
  ATTENDANCE_GROUP_LABELS,
  ATTENDANCE_GROUPS,
  groupAttendance,
  isJudgedDate,
  type AttendanceGroup,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { FilterPanel } from '../../components/FilterPanel.tsx';
import { callAction } from '../../lib/api.ts';
import { loadAttendance, loadExceptionsOn, loadRoster } from '../../lib/queries.ts';
import { useAction } from '../../lib/useAction.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { AttendanceRow } from './AttendanceRow.tsx';
import { JudgeStartNotice } from './JudgeStartNotice.tsx';
import { NightlyStatus } from './NightlyStatus.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';

export function AttendanceSection({
  today,
  judgeStartDate,
  onOpenNotices,
}: {
  today: string;
  /** 出欠の判定を始める日。空か先なら、画面の上に知らせる */
  judgeStartDate: string | null;
  /** 連絡の承認を開く */
  onOpenNotices?: () => void;
}) {
  const [date, setDate] = useState(today);
  /** 選んでいる日の、承認待ちの連絡の数 */
  const [pendingNotices, setPendingNotices] = useState(0);

  return (
    <>
      <p className="attendance-intro">
        <strong>練習の当日</strong>に、打刻からだれが出席・遅刻・欠席かを見て、
        <strong>違っていれば直します</strong>。
      </p>
      {!isJudgedDate(today, judgeStartDate) && <JudgeStartNotice judgeStartDate={judgeStartDate} />}
      {pendingNotices > 0 &&
        (onOpenNotices ? (
          <button type="button" className="pending-notice-band" onClick={onOpenNotices}>
            <span>この日に承認待ちの連絡が{pendingNotices}件あります</span>
            <span aria-hidden="true">›</span>
          </button>
        ) : (
          <p className="pending-notice-band">この日に承認待ちの連絡が{pendingNotices}件あります</p>
        ))}
      <FilterPanel>
        <label>
          日付
          <input
            type="date"
            value={date}
            max={today}
            onChange={(event) => {
              if (!event.target.value) return;
              setPendingNotices(0);
              setDate(event.target.value);
            }}
          />
        </label>
      </FilterPanel>
      {/* 日付を変えたら読み込み直す */}
      <AttendanceList
        key={date}
        date={date}
        isToday={date === today}
        onPendingNotices={setPendingNotices}
      />
      <NightlyStatus />
    </>
  );
}

function AttendanceList({
  date,
  isToday,
  onPendingNotices,
}: {
  date: string;
  isToday: boolean;
  onPendingNotices: (count: number) => void;
}) {
  const load = useCallback(async () => {
    // 今日の分は、読む前に今の状態にする。できなくても、前に判定した内容は見せる
    const current =
      !isToday ||
      (await callAction('admin-refresh-attendance').then(
        () => true,
        () => false,
      ));
    const [members, entries, exceptions] = await Promise.all([
      loadRoster(),
      loadAttendance(date),
      loadExceptionsOn(date),
    ]);
    return {
      current,
      exceptions,
      entries: entries.map((entry) => ({
        ...entry,
        name: members.find((member) => member.id === entry.memberId)?.name ?? '不明',
      })),
    };
  }, [date, isToday]);
  const { data, error, reload } = useRemote(load);
  const action = useAction();
  const [message, setMessage] = useState('');
  const [group, setGroup] = useState<AttendanceGroup>('check');
  const exceptions = data?.exceptions;
  useEffect(() => {
    if (exceptions) {
      onPendingNotices(exceptions.filter((exception) => exception.approval === 'pending').length);
    }
  }, [exceptions, onPendingNotices]);
  const run = (name: string, params: object) => action.run(name, { date, ...params }, reload);
  const groups = data && groupAttendance(data.entries, data.exceptions);
  /** 人数を添えた、分け方の名前 */
  const labels = Object.fromEntries(
    ATTENDANCE_GROUPS.map((key) => {
      const count = groups?.[key].reduce((total, section) => total + section.entries.length, 0);
      return [key, `${ATTENDANCE_GROUP_LABELS[key]} ${count ?? 0}`];
    }),
  ) as Record<AttendanceGroup, string>;

  return (
    <>
      <p className="form-error" role="alert">
        {action.error || error}
      </p>
      {data && !data.current && (
        <p className="form-error">今の状態にできませんでした。前に判定した内容を表示しています。</p>
      )}
      {!data && !error && <Skeleton shape="rows" />}
      {data?.entries.length === 0 && <p className="empty">この日の出欠はありません</p>}
      {groups && data.entries.length > 0 && (
        <>
          <ChoiceRow label="表示する人" options={labels} value={group} onChange={setGroup} />
          {groups[group].length === 0 && <p className="empty">該当する人はいません</p>}
          {groups[group].map((section) => (
            <section key={section.label}>
              <h4 className="group-heading">
                {section.label}（{section.entries.length}人）
              </h4>
              <ul className="list">
                {section.entries.map((entry) => (
                  <AttendanceRow
                    key={entry.memberId}
                    entry={entry}
                    sending={action.sending}
                    run={run}
                    showJudgement={group === 'check'}
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      <div className="recalculate">
        <p className="hint">打刻・コマ表・予定をあとから直したときは、出欠を計算し直します。</p>
        <button
          type="button"
          className="secondary"
          disabled={action.sending}
          onClick={() => {
            setMessage('');
            void action.run<{ count: number }>('admin-rejudge', { date }, async ({ count }) => {
              await reload();
              setMessage(`${count}人分を計算し直しました`);
            });
          }}
        >
          出欠を計算し直す
        </button>
        <p className="form-message" role="status">
          {message}
        </p>
      </div>
    </>
  );
}
