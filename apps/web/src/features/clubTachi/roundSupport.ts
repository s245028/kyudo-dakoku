import type { ClubArcher, ClubRound } from '@kyudo/core';
import type { DirectoryEntry } from '../../lib/queries.ts';

/** 保存の状態。画面の上にまとめて出す */
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';
export const draftKey = (date: string, part: ClubRound['part'], tachi: number, round: number) =>
  `club-tachi:${date}:${part}:${tachi}:${round}`;
export const ROUND_PROGRESS_LABELS = {
  done: '記録済み',
  recording: '記録中',
  empty: 'まだ',
} as const;
export type RoundProgress = keyof typeof ROUND_PROGRESS_LABELS;
export function roundProgress(round: ClubRound): RoundProgress {
  const shots = round.archers.flatMap((archer) => archer.shots);
  if (shots.length > 0 && shots.every((shot) => shot !== null)) return 'done';
  return shots.some((shot) => shot !== null) ? 'recording' : 'empty';
}
export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
export const blankArcher = (person: DirectoryEntry, position: string): ClubArcher => ({
  memberId: person.id,
  name: person.name,
  position,
  shots: [null, null, null, null],
});
export const sameRound = (a: ClubRound, b: ClubRound) =>
  JSON.stringify([
    a.date,
    a.part,
    a.tachi,
    a.round,
    a.supplemental,
    a.archers.map((person) => [person.memberId, person.name, person.position, ...person.shots]),
  ]) ===
  JSON.stringify([
    b.date,
    b.part,
    b.tachi,
    b.round,
    b.supplemental,
    b.archers.map((person) => [person.memberId, person.name, person.position, ...person.shots]),
  ]);
