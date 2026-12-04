import { useState } from 'react';
import { Collapse } from '../../components/Collapse.tsx';
import type { CountedPenalty, PenaltyCard } from '../../lib/home.ts';
import type { PenaltyOperations, PenaltyViewer } from './operations.ts';
import { PenaltyItem } from './PenaltyItem.tsx';

/** 人ごとの1枚のカード。名前の行を押すと開閉する。やることが未定か、明日2倍の人は、はじめから開く */
export function PenaltyCardView({
  card,
  viewer,
  operations,
  today,
  doublingDays,
  onAssign,
  onHistory,
}: {
  card: PenaltyCard;
  viewer: PenaltyViewer;
  operations: PenaltyOperations;
  today: string;
  doublingDays: number;
  onAssign: (penalty: CountedPenalty) => void;
  /** この人の履歴を開く */
  onHistory: () => void;
}) {
  const [open, setOpen] = useState(card.unassigned > 0 || card.doublesTomorrow);
  const waiting = card.unassigned === 0 && card.openTasks > 0;
  return (
    <li className={card.mine ? 'penalty-card penalty-card-mine' : 'penalty-card'}>
      <button
        type="button"
        className="penalty-card-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="penalty-card-name">
          <b>{card.name}</b>
          {card.mine && <small>あなた</small>}
        </span>
        <strong className="penalty-card-count" aria-label={`罰${card.remaining}個`}>
          {card.remaining}
        </strong>
        <span className="penalty-card-chevron" aria-hidden="true" data-open={open} />
        <span className="penalty-tags">
          {card.doublesTomorrow && <span className="tag tag-urgent">明日2倍</span>}
          {card.unassigned > 0 && (
            <span className="tag tag-gold">やること未定 {card.unassigned}</span>
          )}
          {waiting && <span className="tag tag-green">消化待ち {card.openTasks}</span>}
          {card.mine && <span className="tag tag-plain">自分の罰</span>}
        </span>
      </button>
      <Collapse open={open}>
        <ul className="penalty-items">
          {card.penalties.map((penalty) => (
            <PenaltyItem
              key={penalty.id}
              penalty={penalty}
              viewer={viewer}
              operations={operations}
              today={today}
              doublingDays={doublingDays}
              onAssign={() => onAssign(penalty)}
            />
          ))}
        </ul>
        <button type="button" className="history-link" onClick={onHistory}>
          この人の履歴 ›
        </button>
      </Collapse>
    </li>
  );
}
