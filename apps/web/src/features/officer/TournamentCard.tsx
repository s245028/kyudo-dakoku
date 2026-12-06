import { competitionScope, COMPETITION_SCOPE_LABELS } from '@kyudo/core';
import { dateWithWeekday } from '../../lib/format.ts';
import type { useTournament } from './useTournament.ts';

const dayText = (date: string | null) => (date ? dateWithWeekday(date) : '未定');

/** 「大会」の段の上に出る、今の大会のカード。大会がなければ灰色の面で案内する */
export function TournamentCard({ tournament }: { tournament: ReturnType<typeof useTournament> }) {
  const { list, current, facts, choose } = tournament;
  if (!current || !facts) {
    return (
      <div className="tournament-card is-empty">
        <strong>次の大会：未定</strong>
        <small>強練の期間ではありません。選考で大会を作ると、ここに出ます</small>
      </div>
    );
  }
  return (
    <div className="tournament-card">
      <div className="tournament-card-head">
        <strong>{current.name}</strong>
        <span>{COMPETITION_SCOPE_LABELS[competitionScope(current)]}</span>
        {list.length > 1 && (
          <select
            aria-label="大会を切り替える"
            value={current.id}
            onChange={(event) => choose(event.target.value)}
          >
            {list.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <small>
        強練 {dayText(facts.trainingFrom)}〜・大会 {dayText(facts.firstDay)}・
        {facts.announced ? 'メンバー発表済み' : 'メンバー未発表'}
      </small>
    </div>
  );
}
