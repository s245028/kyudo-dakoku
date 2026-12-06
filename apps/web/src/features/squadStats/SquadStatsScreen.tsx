import {
  dateWithWeekday,
  isAnnounced,
  isSquadPart,
  SQUAD_SCOPE_LABELS,
  squadScopeOfPart,
  summarizeSquad,
  trainingPeriod,
  type ClubRound,
  type SquadPart,
} from '@kyudo/core';
import { useCallback, useState } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { loadClubRounds, loadSelections } from '../../lib/clubTachiQueries.ts';
import { useTournamentChoice } from '../../lib/tournamentChoice.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { RoundList } from './RoundList.tsx';
import { SummaryView } from './SummaryView.tsx';

type Tab = 'summary' | 'list';
const ALL_DAYS = 'all';

/** 強練のまとめの、強練の期間の最初の日から今日まで。期間が決まっていなければ空 */
async function loadSquadRounds(
  today: string,
  groupId: string | null,
): Promise<{ rounds: ClubRound[]; from: string }> {
  const all = await loadSelections();
  // 「大会」の段で選んだ大会があれば、その大会だけ
  const ofGroup = all.filter((selection) => selection.groupId === groupId);
  const selections = (ofGroup.length > 0 ? ofGroup : all).filter((selection) =>
    isAnnounced(selection, today),
  );
  const periods = selections.flatMap((selection) => {
    const period = trainingPeriod(selection);
    return period ? [period] : [];
  });
  if (periods.length === 0) return { rounds: [], from: today };
  const from = periods.map((period) => period.from).sort()[0]!;
  const rounds = await loadClubRounds(from, today);
  return { rounds: rounds.filter((round) => isSquadPart(round.part)), from };
}

/** 強練のまとめ。強練の記録だけを使う（選考の集計には入れない）。部員全員が見られる */
export function SquadStatsScreen({ today, onClose }: { today: string; onClose?: () => void }) {
  const groupId = useTournamentChoice();
  const load = useCallback(() => loadSquadRounds(today, groupId), [today, groupId]);
  const { data, error } = useRemote(load);
  const [tab, setTab] = useState<Tab>('summary');
  const [part, setPart] = useState<SquadPart | null>(null);
  const [day, setDay] = useState(ALL_DAYS);

  const parts = [
    ...new Set(
      (data?.rounds ?? []).flatMap((round) => (isSquadPart(round.part) ? [round.part] : [])),
    ),
  ];
  const chosenPart = part && parts.includes(part) ? part : (parts[0] ?? null);
  const ofPart = (data?.rounds ?? []).filter((round) => round.part === chosenPart);
  const days = [...new Set(ofPart.map((round) => round.date))].sort();
  const chosenDay = days.includes(day) ? day : ALL_DAYS;
  const rounds = ofPart.filter((round) => chosenDay === ALL_DAYS || round.date === chosenDay);
  const summary = summarizeSquad(rounds);

  const content = (
    <>
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <Skeleton shape="blocks" />}
      {data && parts.length === 0 && <p className="empty">強練の記録はまだありません</p>}
      {data && chosenPart && (
        <>
          <div className="squad-stats-filters">
            {parts.length > 1 && (
              <div className="seg" role="group" aria-label="対象">
                {parts.map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    className={entry === chosenPart ? 'seg-current' : undefined}
                    aria-pressed={entry === chosenPart}
                    onClick={() => setPart(entry)}
                  >
                    {SQUAD_SCOPE_LABELS[squadScopeOfPart(entry)]}
                  </button>
                ))}
              </div>
            )}
            <label className="squad-stats-period">
              期間
              <select value={chosenDay} onChange={(event) => setDay(event.target.value)}>
                <option value={ALL_DAYS}>強練の期間すべて</option>
                {days.map((entry) => (
                  <option key={entry} value={entry}>
                    {dateWithWeekday(entry)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="seg" role="group" aria-label="表示">
            <button
              type="button"
              className={tab === 'summary' ? 'seg-current' : undefined}
              aria-pressed={tab === 'summary'}
              onClick={() => setTab('summary')}
            >
              まとめ
            </button>
            <button
              type="button"
              className={tab === 'list' ? 'seg-current' : undefined}
              aria-pressed={tab === 'list'}
              onClick={() => setTab('list')}
            >
              記録の一覧
            </button>
          </div>
          {tab === 'summary' ? <SummaryView summary={summary} /> : <RoundList rounds={rounds} />}
        </>
      )}
    </>
  );
  if (!onClose) return <div className="squad-stats">{content}</div>;
  return (
    <>
      <div className="slide-bar">
        <button type="button" className="slide-back" onClick={onClose}>
          ‹ 戻る
        </button>
        <h1>強練のまとめ</h1>
      </div>
      <div className="slide-body">
        <div className="slide-inner squad-stats">{content}</div>
      </div>
    </>
  );
}
