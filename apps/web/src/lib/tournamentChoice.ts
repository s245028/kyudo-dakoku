// 役職の項目の「大会」の段で選んだ大会。強練のまとめと選考が、同じ大会で開くように覚えておく
import { useSyncExternalStore } from 'react';

let chosen: string | null = null;
const listeners = new Set<() => void>();

export const tournamentChoice = {
  get: (): string | null => chosen,
  set: (id: string | null): void => {
    chosen = id;
    listeners.forEach((listener) => listener());
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** 選んだ大会の id。選んでいなければ null（先頭の大会を使う） */
export const useTournamentChoice = (): string | null =>
  useSyncExternalStore(subscribe, tournamentChoice.get);
