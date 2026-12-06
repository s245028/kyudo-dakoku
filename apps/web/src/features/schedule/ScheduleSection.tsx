import { addDays, groupSchedule, scheduleLabel, type ScheduleRange } from '@kyudo/core';
import { useCallback, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadEvents, loadSchedule, type StoredEvent } from '../../lib/queries.ts';
import { useAction } from '../../lib/useAction.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { EventRow } from './EventRow.tsx';
import { ScheduleForm } from './ScheduleForm.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ClubSchedulePanel } from './ClubSchedulePanel.tsx';

/** 過ぎた予定をさかのぼって出す日数 */
const HISTORY_DAYS = 30;

const period = ({ from, to }: ScheduleRange) =>
  from === to ? dateWithWeekday(from) : `${dateWithWeekday(from)}〜${dateWithWeekday(to)}`;

/** 一覧の1件。期間の予定か、行事 */
type Item = { from: string; to: string } & ({ range: ScheduleRange } | { event: StoredEvent });

/** 部全体の予定の一覧と、足すフォーム（一覧の表示） */
function ScheduleList({
  today,
  canEditPast,
}: {
  today: string;
  /** 過ぎた日の予定も変えられる人（主将と管理者）か */
  canEditPast: boolean;
}) {
  const since = canEditPast ? addDays(today, -HISTORY_DAYS) : today;
  const load = useCallback(async () => {
    const [entries, events] = await Promise.all([loadSchedule(since), loadEvents(since)]);
    const items: Item[] = [
      ...groupSchedule(entries).map((range) => ({ from: range.from, to: range.to, range })),
      ...events.map((event) => ({ from: event.date, to: event.date, event })),
    ].sort((a, b) => a.from.localeCompare(b.from));
    return { items };
  }, [since]);
  const { data, error, reload } = useRemote(load);
  const action = useAction();
  const run = (name: string, params: object) => action.run(name, params, reload);
  const rangeRow = (range: ScheduleRange) => (
    <li className="list-row" key={range.ids[0]}>
      <span>
        <strong>
          {period(range)} {scheduleLabel(range.kind, null)}
        </strong>
        <small className="sub">
          全員
          {range.memo && `・${range.memo}`}
        </small>
      </span>
      <ConfirmButton
        label="削除"
        className="small secondary"
        disabled={action.sending}
        onConfirm={() => void run('schedule-delete', { ids: range.ids })}
      />
    </li>
  );
  const list = (items: Item[], empty: string) => (
    <ul className="list">
      {!data && !error && <Skeleton shape="rows" as="li" />}
      {data && items.length === 0 && <li className="empty">{empty}</li>}
      {items.map((item) =>
        'range' in item ? (
          rangeRow(item.range)
        ) : (
          <EventRow
            key={item.event.id}
            stored={item.event}
            today={today}
            sending={action.sending}
            run={run}
          />
        ),
      )}
    </ul>
  );
  const items = data?.items ?? [];
  const past = items.filter((item) => item.to < today);

  return (
    <>
      <p className="form-error" role="alert">
        {action.error || error}
      </p>
      <ScheduleForm
        today={today}
        earliest={canEditPast ? undefined : today}
        sending={action.sending}
        run={run}
      />
      <h3>これからの予定</h3>
      {list(
        items.filter((item) => item.to >= today),
        'ありません',
      )}
      {past.length > 0 && (
        <details className="past">
          <summary>
            過ぎた予定（{HISTORY_DAYS}日前から・{past.length}件）
          </summary>
          <p className="hint">
            過ぎた日の予定を変えたときは、「出欠の判定」でその日の出欠を計算し直してください。
          </p>
          {list(past, 'ありません')}
        </details>
      )}
    </>
  );
}

/**
 * 部全体の予定（全員の休み・休講・補講・行事）。部員ごとの休みやコマは、連絡の承認から入れる。
 * 月のカレンダーと一覧を切り替える。`squadOnly` は、大会の「強練の予定」（強練だけのカレンダー）
 */
export function ScheduleSection({
  today,
  canEditPast,
  squadOnly = false,
}: {
  today: string;
  /** 過ぎた日の予定も変えられる人（主将と管理者）か */
  canEditPast: boolean;
  squadOnly?: boolean;
}) {
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  if (squadOnly) {
    return <ClubSchedulePanel today={today} canEdit canEditPast={canEditPast} squadOnly />;
  }
  return (
    <>
      <div className="seg" role="group" aria-label="表示の切り替え">
        {(['calendar', 'list'] as const).map((id) => (
          <button
            key={id}
            type="button"
            className={id === view ? 'seg-current' : undefined}
            aria-pressed={id === view}
            onClick={() => setView(id)}
          >
            {id === 'calendar' ? 'カレンダー' : '一覧'}
          </button>
        ))}
      </div>
      {view === 'calendar' ? (
        <ClubSchedulePanel today={today} canEdit canEditPast={canEditPast} />
      ) : (
        <ScheduleList today={today} canEditPast={canEditPast} />
      )}
    </>
  );
}
