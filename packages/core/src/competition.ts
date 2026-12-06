// 大会：男子の選考と女子の選考を、1つにまとめる。DB や画面には触れない
import type { PracticeDate } from './date.ts';
import type { Gender } from './member.ts';
import type { Selection } from './selection.ts';
import { isAnnounced } from './training.ts';

/** 大会。同じ `groupId` を持つ選考の組（男子だけ・女子だけの大会は、選考が1つ） */
export type Competition<T extends Selection = Selection> = {
  id: string;
  name: string;
  /** 男子の選考が先 */
  selections: T[];
};

/** 大会の対象。男女の選考が両方あれば `both` */
export type CompetitionScope = 'both' | Gender;

export const COMPETITION_SCOPE_LABELS: Record<CompetitionScope, string> = {
  both: '男女',
  male: '男子だけ',
  female: '女子だけ',
};

const GENDER_ORDER: readonly string[] = ['male', 'female', 'both'];

/** 選考を大会ごとにまとめる。新しい大会（大会の最終日・選考の開始日が後）を先にする */
export function groupCompetitions<T extends Selection>(selections: readonly T[]): Competition<T>[] {
  const byGroup = new Map<string, T[]>();
  for (const selection of selections) {
    byGroup.set(selection.groupId, [...(byGroup.get(selection.groupId) ?? []), selection]);
  }
  const latest = (list: readonly T[]) =>
    list
      .flatMap((selection) => [selection.from, ...selection.tournaments.map((t) => t.to)])
      .sort()
      .at(-1) ?? '';
  return [...byGroup.entries()]
    .map(([id, list]) => ({
      id,
      name: list[0]!.groupName,
      selections: [...list].sort(
        (a, b) => GENDER_ORDER.indexOf(a.gender) - GENDER_ORDER.indexOf(b.gender),
      ),
    }))
    .sort((a, b) => latest(b.selections).localeCompare(latest(a.selections)));
}

export function competitionScope(competition: Pick<Competition, 'selections'>): CompetitionScope {
  const genders = new Set(competition.selections.map((selection) => selection.gender));
  return genders.has('female') && (genders.has('male') || genders.has('both'))
    ? 'both'
    : genders.has('female')
      ? 'female'
      : genders.has('male') && !genders.has('both')
        ? 'male'
        : 'both';
}

/** メンバーを公開した（部員に登録メンバーが見える）大会か。大会の中の選考で、公開する日は共通 */
export const competitionAnnounced = (
  competition: Pick<Competition, 'selections'>,
  today: PracticeDate,
): boolean =>
  competition.selections.length > 0 &&
  competition.selections.every((selection) => isAnnounced(selection, today));
