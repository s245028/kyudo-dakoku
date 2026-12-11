import {
  PERIOD_NAMES,
  periodsOf,
  shortDate,
  trainingDayOf,
  type ClubDay,
  type Selection,
  type StoredClubEvent,
} from '@kyudo/core';
import type { TournamentStanding } from '@kyudo/core';
import { TournamentDayLinks } from '../schedule/TournamentDaySheet.tsx';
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
  allSelections,
  onTournamentSaved,
  standing,
  practiceDeadline,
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
  /** 大会の日の出欠を決められる人だけに渡す：全部の選考（性別で絞らない） */
  allSelections?: readonly Selection[] | undefined;
  /** 大会の日の出欠を決めたあと、読み直す */
  onTournamentSaved?: (() => Promise<unknown> | void) | undefined;
  /** 大会の日の、自分の扱い。大会の日でなければ null */
  standing?: TournamentStanding | null | undefined;
  /** その日の自分の集合時刻（出ない人で部活ありのとき、いつもの練習で判定されると伝える） */
  practiceDeadline?: string | null | undefined;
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
  // 強練期間の何日目か（カードから消した「何日目 / 全何日」を、ここに出す）
  const trainingDay =
    selections.map((selection) => trainingDayOf(selection, date)).find((entry) => entry !== null) ??
    null;
  const training = periodsOf(selections).filter(
    (period) => period.kind === 'training' && period.from <= date && date <= period.to,
  );

  const tournamentLinks = allSelections && onTournamentSaved && (
    <TournamentDayLinks
      date={date}
      selections={allSelections}
      today={today}
      onSaved={onTournamentSaved}
    />
  );
  const standingLine = standing && (
    <p className={`day-standing day-standing-${standing.kind}`}>
      {standing.kind === 'attending' &&
        'あなた：大会に出る — この日の出欠は「対象外」。連絡はいりません'}
      {standing.kind === 'leave' && 'あなた：公欠'}
      {standing.kind === 'practice' &&
        `あなた：いつもの練習${practiceDeadline ? ` — ${practiceDeadline}集合・判定あり（大会に出ないため）` : ''}`}
      {standing.kind === 'no_practice' && 'この日は部活なし（大会のため）'}
    </p>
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
        {standingLine}
        {tournamentLinks}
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
              {trainingDay && `・${trainingDay.day}日目 / 全${trainingDay.total}日`}
            </span>
          </li>
        ))}
      </ul>
      {standingLine}
      {tournamentLinks}
      {editLink}
    </>
  );
}
