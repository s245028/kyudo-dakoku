import {
  PERIOD_NAMES,
  periodsOf,
  shortDate,
  type ClubDay,
  type Selection,
  type StoredClubEvent,
} from '@kyudo/core';
import { SelectionRecord } from './SelectionRecord.tsx';

type Row = { key: string; kind: string; name: string; tag: string; detail?: string | undefined };

const TAG_LABELS: Record<string, string> = {
  event: '行事',
  tournament: '大会',
  squad: '強練',
  rest: '休み',
};

const clock = (event: StoredClubEvent['event']) =>
  event.endTime ? `${event.startTime}〜${event.endTime}` : `${event.startTime}〜`;

/** 押した日の「部の予定」。その日の予定を1行ずつ。期間中なら期間の行も出す */
export function ClubDayPart({
  date,
  today,
  memberId,
  clubDay,
  events,
  mySquadLabels,
  selections,
  onEdit,
}: {
  date: string;
  today: string;
  memberId: string;
  clubDay: ClubDay | undefined;
  events: readonly StoredClubEvent[];
  mySquadLabels: ReadonlySet<string>;
  /** 本人の性別に合う選考 */
  selections: readonly Selection[];
  /** 予定を足す・直せる人だけに渡す。「部全体の予定」を開く */
  onEdit?: (() => void) | undefined;
}) {
  const rows: Row[] = [];
  for (const item of clubDay?.items ?? []) {
    if (item.kind === 'koma' || item.kind === 'training') continue;
    if (item.kind === 'squad' && !mySquadLabels.has(item.label)) continue;
    const stored = events.find((entry) => item.ids.includes(entry.id));
    rows.push({
      key: `${item.kind}|${item.label}`,
      kind: item.kind,
      name: item.label,
      tag: TAG_LABELS[item.kind] ?? '',
      detail: stored ? clock(stored.event) : undefined,
    });
  }
  const selecting = selections.filter(
    (selection) => selection.from <= date && date <= selection.to,
  );
  const training = periodsOf(selections).filter(
    (period) => period.kind === 'training' && period.from <= date && date <= period.to,
  );

  const editLink = onEdit && (
    <button type="button" className="day-edit-link" onClick={onEdit}>
      部全体の予定で直す ›
    </button>
  );

  if (rows.length === 0 && selecting.length === 0 && training.length === 0) {
    return (
      <>
        <p className="day-none">部の予定はありません</p>
        {editLink}
      </>
    );
  }
  return (
    <>
      <ul className="day-rows">
        {rows.map((row) => (
          <li key={row.key} className={`day-row day-row-${row.kind}`}>
            <span className="day-row-name">{row.name}</span>
            <span className="day-row-tag">{row.tag}</span>
            {row.detail && <span className="day-row-detail">{row.detail}</span>}
          </li>
        ))}
        {selecting.map((selection) => (
          <li key={`s-${selection.id}`} className="day-row day-row-selection">
            <span className="day-row-name">{PERIOD_NAMES.selection}</span>
            <span className="day-row-detail">
              {shortDate(selection.from)}〜{shortDate(selection.to)}・{selection.countShots}射
            </span>
            {date <= today && (
              <SelectionRecord
                key={`${selection.id}|${date}`}
                selection={selection}
                memberId={memberId}
                date={date}
                today={today}
              />
            )}
          </li>
        ))}
        {training.map((period) => (
          <li key={`t-${period.from}`} className="day-row day-row-training">
            <span className="day-row-name">{PERIOD_NAMES.training}</span>
            <span className="day-row-detail">
              {shortDate(period.from)}〜{shortDate(period.to)}
            </span>
          </li>
        ))}
      </ul>
      {editLink}
    </>
  );
}
