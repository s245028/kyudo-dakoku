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

/**
 * 記録の進み具合。`startedRound` は、記録が始まっている回のうちいちばん後ろの回（なければ 0）、
 * `midRound` は、その回がまだ全部の立ちで終わっていない（回の途中）か。入れ替えは、回の途中ではできない
 */
export function recordingState(
  rounds: readonly ClubRound[],
  groupCount: number,
): { startedRound: number; midRound: boolean } {
  const started = (round: ClubRound) =>
    round.archers.some((archer) => archer.shots.some((shot) => shot !== null));
  const startedRound = Math.max(0, ...rounds.filter(started).map((round) => round.round));
  const midRound =
    startedRound > 0 &&
    Array.from({ length: groupCount }, (_, at) =>
      rounds.some(
        (round) =>
          round.round === startedRound && round.tachi === at + 1 && roundProgress(round) === 'done',
      ),
    ).some((finished) => !finished);
  return { startedRound, midRound };
}

/** 同じ人・同じ立ち順で、射だけ空にした欄（2回目以降の表の初め） */
export const blankArcherLike = (archer: ClubArcher): ClubArcher => ({
  ...archer,
  shots: [null, null, null, null],
});
