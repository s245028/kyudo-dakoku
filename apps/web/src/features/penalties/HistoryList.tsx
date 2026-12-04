import { shortDate } from '@kyudo/core';
import { useState } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { FilterPanel } from '../../components/FilterPanel.tsx';
import {
  countText,
  filterHistory,
  groupByMonth,
  HISTORY_PERIODS,
  HISTORY_STATUSES,
  type HistoryEntry,
  type HistoryPeriod,
  type HistoryStatus,
} from '../../lib/penaltyHistory.ts';
import { HistoryBadge } from './HistoryBadge.tsx';

/** 履歴の一覧。期間・状態・名前でしぼり、月ごとに新しい順に並べる。行を押すと、その人の画面へ */
export function HistoryList({
  entries,
  today,
  onOpen,
}: {
  entries: readonly HistoryEntry[];
  today: string;
  onOpen: (entry: HistoryEntry) => void;
}) {
  const [period, setPeriod] = useState<HistoryPeriod>('fiscal');
  const [status, setStatus] = useState<HistoryStatus>('all');
  const [query, setQuery] = useState('');
  const groups = groupByMonth(filterHistory(entries, { period, status, query }, today));

  return (
    <>
      <FilterPanel>
        <ChoiceRow label="期間" options={HISTORY_PERIODS} value={period} onChange={setPeriod} />
        <ChoiceRow label="状態" options={HISTORY_STATUSES} value={status} onChange={setStatus} />
        <input
          type="search"
          className="history-search"
          aria-label="名前で探す"
          placeholder="名前で探す"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </FilterPanel>
      {groups.length === 0 && <p className="list empty">当てはまる罰はありません</p>}
      {groups.map((group) => (
        <section key={group.month} className="history-month">
          <h3>{group.label}</h3>
          <ul className="history-rows">
            {group.entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="history-row"
                  data-canceled={entry.history.status === 'canceled'}
                  onClick={() => onOpen(entry)}
                >
                  <span className="penalty-date">{shortDate(entry.date)}</span>
                  <span className="history-row-main">
                    <b>{entry.name}</b>
                    <small>
                      {entry.reason}・{countText(entry)}
                    </small>
                  </span>
                  <HistoryBadge entry={entry} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
