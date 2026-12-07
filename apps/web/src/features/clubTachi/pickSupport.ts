import { GRADE_LABELS, matchesMember, type Grade } from '@kyudo/core';
import type { DirectoryEntry } from '../../lib/queries.ts';
import type { SelectionMark } from './RoundTable.tsx';

/** 名札や候補の、人ごとの印。選考で終了した人・ほかの立ちに入れた人は薄く出す（入れることはできる） */
export type CandidateNote = {
  /** 「終了」「2立ち目」など */
  label: string | null;
  dim: boolean;
  /** その日、欠席の連絡（承認待ちを含む）がある */
  absent: boolean;
};

/** 欠席の連絡の印。名札と名前に「休?」と出す */
export const ABSENT_LABEL = '休?';

export function candidateNote(
  memberId: string,
  context: {
    marks: ReadonlyMap<string, SelectionMark>;
    /** ほかの立ちに入れた人 → 「2立ち目」 */
    elsewhere: ReadonlyMap<string, string>;
    absent: ReadonlySet<string>;
  },
): CandidateNote {
  const finished = context.marks.get(memberId)?.finished === true;
  const other = context.elsewhere.get(memberId) ?? null;
  return {
    label: finished ? '終了' : other,
    dim: finished || other !== null,
    absent: context.absent.has(memberId),
  };
}

/** 入れられる人。現役と引退（ほかに、いまの表にすでにいる人は呼び出し側で足す） */
export const isPickable = (person: Pick<DirectoryEntry, 'status'>) =>
  person.status === 'active' || person.status === 'retired';

/** かなは、ひらがな・カタカナどちらで打っても探せる */
const toHiragana = (text: string) =>
  text.replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));

/** 漢字の名前・学生番号・ふりがなの一部で絞る */
export function matchesPerson(person: DirectoryEntry, query: string): boolean {
  if (matchesMember(person, query)) return true;
  const needle = toHiragana(query.normalize('NFKC').replace(/\s+/g, ''));
  if (!needle || !person.nameKana) return false;
  return toHiragana(person.nameKana.replace(/\s+/g, '')).includes(needle);
}

/** 学年の高い方から */
const GRADE_ORDER = (Object.keys(GRADE_LABELS) as Grade[]).reverse();

/** 名札の並べ方：男子・女子ごとに、学年の高い方から */
export function byGradeGroups<T extends DirectoryEntry>(
  people: readonly T[],
  gender: 'male' | 'female',
): { grade: Grade; label: string; people: T[] }[] {
  return GRADE_ORDER.flatMap((grade) => {
    const inGrade = people.filter(
      (person) =>
        (person.gender === 'female' ? 'female' : 'male') === gender && person.grade === grade,
    );
    return inGrade.length ? [{ grade, label: GRADE_LABELS[grade], people: inGrade }] : [];
  });
}

/** 表を直す人の候補に付ける、その日の様子 */
export type PickContext = {
  /** その日、欠席の連絡（承認待ちを含む）がある人 */
  absent: ReadonlySet<string>;
  /** 同じ区分で、ほかの立ちに入っている人 → 「2立ち目」 */
  elsewhere: ReadonlyMap<string, string>;
  /** ほかの立ちの人と替える。ほかの立ちの同じ回の表で、その人を `giveBackId` に替える。失敗したら、その文 */
  onTakeFrom?: ((memberId: string, giveBackId: string) => Promise<string | null>) | undefined;
};
