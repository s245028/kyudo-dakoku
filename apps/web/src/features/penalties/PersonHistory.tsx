import { GRADE_LABELS, penaltyElapsedDays, shortDate } from '@kyudo/core';
import { useEffect, useRef, useState } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { Collapse } from '../../components/Collapse.tsx';
import {
  countText,
  HISTORY_PERIODS,
  inHistoryPeriod,
  personTotals,
  type HistoryEntry,
  type HistoryPeriod,
} from '../../lib/penaltyHistory.ts';
import { HistoryBadge } from './HistoryBadge.tsx';
import { HistoryFlow } from './HistoryFlow.tsx';

/** 箱の2行目。「1個→2個・11日で終わり」「1個・6日経過」 */
function summaryLine(entry: HistoryEntry, today: string): string {
  const { status, daysToEnd } = entry.history;
  if (status === 'done' && daysToEnd !== null) return `${countText(entry)}・${daysToEnd}日で終わり`;
  if (status === 'open') {
    const elapsed = penaltyElapsedDays({ date: entry.date, today });
    return `${countText(entry)}・${elapsed === 0 ? '当日' : `${elapsed}日経過`}`;
  }
  return countText(entry);
}

function PenaltyBox({
  entry,
  today,
  open,
  onToggle,
  focused,
}: {
  entry: HistoryEntry;
  today: string;
  open: boolean;
  onToggle: () => void;
  focused: boolean;
}) {
  const box = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focused) box.current?.scrollIntoView({ block: 'start' });
  }, [focused]);
  const { status } = entry.history;
  return (
    <li ref={box} className="history-box" data-status={status} data-open={open}>
      <button type="button" className="history-box-head" aria-expanded={open} onClick={onToggle}>
        <span className="penalty-date">{shortDate(entry.date)}</span>
        <span className="history-row-main">
          <b>
            {entry.reason}
            {entry.memo && <small>（{entry.memo}）</small>}
          </b>
          <small>{summaryLine(entry, today)}</small>
        </span>
        <HistoryBadge entry={entry} />
        <span className="penalty-card-chevron" aria-hidden="true" data-open={open} />
      </button>
      <Collapse open={open}>
        <HistoryFlow events={entry.history.events} />
      </Collapse>
    </li>
  );
}

/** 1人の罰の画面。上にまとめ、下に罰ごとの流れ（新しい順）。見るだけ */
export function PersonHistory({
  entries,
  memberId,
  focusId,
  today,
  onBack,
}: {
  /** 全員の履歴 */
  entries: readonly HistoryEntry[];
  memberId: string;
  /** 一覧から来たとき、開いておく罰 */
  focusId: string | null;
  today: string;
  onBack: () => void;
}) {
  const [period, setPeriod] = useState<HistoryPeriod>('all');
  const mine = entries.filter((entry) => entry.memberId === memberId);
  const shown = mine.filter((entry) => inHistoryPeriod(entry.date, period, today));
  const totals = personTotals(shown);
  const owner = mine[0];
  /** はじめに開く箱。一覧から来たらその罰だけ、そうでなければ残っている罰 */
  const [openIds, setOpenIds] = useState<Set<string>>(
    () =>
      new Set(
        focusId
          ? [focusId]
          : mine.filter((entry) => entry.history.status === 'open').map((entry) => entry.id),
      ),
  );
  const toggle = (id: string) =>
    setOpenIds((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <button type="button" className="history-back" onClick={onBack}>
        ‹ もどる
      </button>
      <section className="history-summary" aria-label="まとめ">
        <h2>
          {owner?.name ?? '（名簿にない人）'}
          {owner?.grade && <small>{GRADE_LABELS[owner.grade]}</small>}
        </h2>
        <ChoiceRow label="期間" options={HISTORY_PERIODS} value={period} onChange={setPeriod} />
        <dl className="history-figures">
          <div>
            <dd>{totals.count}件</dd>
            <dt>つけた</dt>
          </div>
          <div>
            <dd>{totals.maxTotal}個</dd>
            <dt>最大の合計</dt>
          </div>
          <div>
            <dd>{totals.paid}個</dd>
            <dt>消化</dt>
          </div>
          <div className={totals.remaining > 0 ? 'figure-open' : undefined}>
            <dd>{totals.remaining}個</dd>
            <dt>いま残り</dt>
          </div>
        </dl>
        {totals.canceled > 0 && (
          <p className="history-canceled-note">取り消し {totals.canceled}件</p>
        )}
      </section>
      <p className="history-order">新しい順（押すと流れを開く）</p>
      {shown.length === 0 && <p className="list empty">当てはまる罰はありません</p>}
      <ul className="history-boxes">
        {shown.map((entry) => (
          <PenaltyBox
            key={entry.id}
            entry={entry}
            today={today}
            open={openIds.has(entry.id)}
            focused={entry.id === focusId}
            onToggle={() => toggle(entry.id)}
          />
        ))}
      </ul>
    </>
  );
}
