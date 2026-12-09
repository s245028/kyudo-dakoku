import { selectionDayRecord, type Selection } from '@kyudo/core';
import { useCallback } from 'react';
import { loadClubRounds } from '../../lib/clubTachiQueries.ts';
import { useRemote } from '../../lib/useRemote.ts';

const PERCENT = 100;

/**
 * 選考期間中の終わった日の、自分の記録。
 * 「この日」と「その日までの累計」だけを出す。引いた本数や自練・射込みの内訳は、的中タブで見る
 */
export function SelectionRecord({
  selection,
  memberId,
  date,
  today,
}: {
  selection: Selection;
  memberId: string;
  date: string;
  today: string;
}) {
  const load = useCallback(() => loadClubRounds(selection.from, date), [selection.from, date]);
  const { data } = useRemote(load);
  const record = data ? selectionDayRecord(selection, memberId, data, date, today) : null;
  if (!record) return null;
  const rate = record.totalShots
    ? `${((record.totalHits / record.totalShots) * PERCENT).toFixed(1)}%`
    : '—';
  return (
    <dl className="day-record">
      <dt>この日</dt>
      <dd>
        <b>{record.dayShots}</b>射 <b>{record.dayHits}</b>中
      </dd>
      <dt>累計</dt>
      <dd>
        <b>{record.totalShots}</b>射 <b>{record.totalHits}</b>中
        <span className="day-record-rate">{rate}</span>
        {record.remainingShots > 0 && (
          <span className="day-record-rest">あと{record.remainingShots}射</span>
        )}
      </dd>
      <dd className="day-record-bar">
        <progress
          max={record.countShots}
          value={Math.min(record.totalShots, record.countShots)}
          aria-label={`選考に数える${record.countShots}射のうち${record.totalShots}射`}
        />
      </dd>
    </dl>
  );
}
