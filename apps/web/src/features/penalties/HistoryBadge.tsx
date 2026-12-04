import { shortDate } from '@kyudo/core';
import type { HistoryEntry } from '../../lib/penaltyHistory.ts';

/** 罰の状態の札：残りN／消化 M/D／取り消し */
export function HistoryBadge({ entry }: { entry: HistoryEntry }) {
  const { status, remaining, endedOn } = entry.history;
  if (status === 'open') return <span className="history-badge history-open">残り{remaining}</span>;
  if (status === 'done') {
    return (
      <span className="history-badge history-done">消化 {endedOn ? shortDate(endedOn) : ''}</span>
    );
  }
  return <span className="history-badge history-canceled">取り消し</span>;
}
