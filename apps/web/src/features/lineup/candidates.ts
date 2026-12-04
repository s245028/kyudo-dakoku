import { isAway, type Participant } from '@kyudo/core';

/** 並べる人の選び方 */
export const CANDIDATE_MODES = ['pending', 'selection', 'all', 'manual'] as const;
export type CandidateMode = (typeof CANDIDATE_MODES)[number];

export const CANDIDATE_LABELS: Record<CandidateMode, string> = {
  pending: '選考に参加する人だけ',
  selection: '選考の対象の人全員',
  all: '今日の参加者全員',
  manual: '手で選ぶ',
};

export type CandidateSources = {
  /** 選考に参加する人（数え終わっていない人） */
  pending: ReadonlySet<string>;
  /** 選考の対象の人全員 */
  selection: ReadonlySet<string>;
  /** 手で選んだ人 */
  manual: ReadonlySet<string>;
};

/**
 * 自動で並べるときの対象。練習が始まったあとは、道場にいる人だけにする。
 * 画面の人数の表示と、実際に並べる人は、必ずこの関数で同じに決める
 */
export function lineupCandidates(
  participants: readonly Participant[],
  mode: CandidateMode,
  sources: CandidateSources,
  at: Date,
): Participant[] {
  return participants.filter(
    (entry) =>
      !isAway(entry, at) &&
      (mode === 'all' ||
        (mode === 'pending' && sources.pending.has(entry.person.id)) ||
        (mode === 'selection' && sources.selection.has(entry.person.id)) ||
        (mode === 'manual' && sources.manual.has(entry.person.id))),
  );
}
