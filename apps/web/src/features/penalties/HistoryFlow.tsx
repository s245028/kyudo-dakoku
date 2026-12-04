import { dateWithWeekday, type HistoryEvent } from '@kyudo/core';

/** 罰1件の流れ。縦の線と丸で、できごとを日付の順に並べる */
export function HistoryFlow({ events }: { events: readonly HistoryEvent[] }) {
  return (
    <ol className="history-flow">
      {events.map((event, index) => (
        <li key={`${event.kind}-${index}`} className={`flow-${event.kind}`}>
          <small>
            {event.kind === 'now' ? 'いま ' : ''}
            {dateWithWeekday(event.date)}
          </small>
          <b>{event.title}</b>
          {event.detail && <small>{event.detail}</small>}
        </li>
      ))}
    </ol>
  );
}
