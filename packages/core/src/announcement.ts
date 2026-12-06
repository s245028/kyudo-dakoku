// メンバー発表のお知らせ文。部活ないかラインに貼る文を作る（アプリからは送らない）
import { GRADES, type Gender, type Grade } from './member.ts';
import type { Selection } from './selection.ts';

/** お知らせに載せる部員 */
export type AnnouncedPerson = {
  name: string;
  /** ふりがな（ひらがな）。なければ名前で並べる */
  nameKana: string | null;
  grade: Grade;
  gender: Gender;
};

const collator = new Intl.Collator('ja');

/** 学年の上（M2 → M1 → B4 …）から、同じ学年の中は五十音順（ふりがなの早い順。ふりがながない人は後ろ） */
export function compareForAnnouncement(a: AnnouncedPerson, b: AnnouncedPerson): number {
  return (
    GRADES.indexOf(b.grade) - GRADES.indexOf(a.grade) ||
    Number(a.nameKana === null) - Number(b.nameKana === null) ||
    collator.compare(a.nameKana ?? a.name, b.nameKana ?? b.name) ||
    collator.compare(a.name, b.name)
  );
}

const SECTION_LABELS: Record<Gender, string> = { male: '男子', female: '女子' };

/**
 * メンバー発表の文。登録メンバー全員を、男女別に、学年の上から五十音順で書く。スタメン・控えは書かない。
 * `title` は見出し（大会の名前など）
 */
export function announcementText(title: string, people: readonly AnnouncedPerson[]): string {
  const sections = (['male', 'female'] as const).flatMap((gender) => {
    const list = people.filter((person) => person.gender === gender).sort(compareForAnnouncement);
    return list.length === 0
      ? []
      : [`■${SECTION_LABELS[gender]}（${list.length}人）\n${list.map((p) => p.name).join('、')}`];
  });
  return [`【${title} メンバー発表】`, ...sections].join('\n\n');
}

/** 見出しに使う名前。選考にある大会の名前をつなぐ。大会がなければ選考の名前 */
export function announcementTitle(selections: readonly Pick<Selection, 'name' | 'tournaments'>[]) {
  const tournaments = [
    ...new Set(selections.flatMap((selection) => selection.tournaments.map((t) => t.name))),
  ];
  return tournaments.length > 0
    ? tournaments.join('・')
    : [...new Set(selections.map((selection) => selection.name))].join('・');
}
