import {
  competitionFacts,
  groupCompetitions,
  upcomingCompetitions,
  type Competition,
} from '@kyudo/core';
import { useCallback } from 'react';
import { loadSelections } from '../../lib/clubTachiQueries.ts';
import { tournamentChoice, useTournamentChoice } from '../../lib/tournamentChoice.ts';
import { useRemote } from '../../lib/useRemote.ts';

/** 役職の項目の「大会」の段で、今の大会と強練の期間を読む */
export function useTournament(today: string, enabled: boolean) {
  const { data } = useRemote(
    useCallback(() => (enabled ? loadSelections() : Promise.resolve([])), [enabled]),
  );
  const chosenId = useTournamentChoice();
  const list = upcomingCompetitions(groupCompetitions(data ?? []), today);
  const current: Competition | undefined = list.find((entry) => entry.id === chosenId) ?? list[0];
  const facts = current ? competitionFacts(current, today) : null;
  return { list, current, facts, choose: tournamentChoice.set };
}
