import { describe, expect, it } from 'vitest';
import {
  announcementText,
  announcementTitle,
  compareForAnnouncement,
  type AnnouncedPerson,
} from './announcement.ts';
import { normalizeNameKana } from './registration.ts';

const person = (
  name: string,
  nameKana: string | null,
  grade: AnnouncedPerson['grade'],
  gender: AnnouncedPerson['gender'] = 'male',
): AnnouncedPerson => ({ name, nameKana, grade, gender });

describe('メンバー発表のお知らせ文', () => {
  it('男女別に、学年の上から、五十音順で書く', () => {
    const text = announcementText('選手権', [
      person('山田 太郎', 'やまだ たろう', 'B2'),
      person('佐藤 大輝', 'さとう だいき', 'B4'),
      person('伊藤 拓海', 'いとう たくみ', 'B2'),
      person('鈴木 翔太', 'すずき しょうた', 'B4'),
      person('田中 美咲', 'たなか みさき', 'B3', 'female'),
      person('渡辺 結衣', 'わたなべ ゆい', 'M1', 'female'),
    ]);
    expect(text).toBe(
      [
        '【選手権 メンバー発表】',
        '■男子（4人）\n佐藤 大輝、鈴木 翔太、伊藤 拓海、山田 太郎',
        '■女子（2人）\n渡辺 結衣、田中 美咲',
      ].join('\n\n'),
    );
  });

  it('スタメン・控えは書かない。いない性別の欄は出さない', () => {
    const text = announcementText('大会', [person('加藤 陽斗', 'かとう はると', 'B1')]);
    expect(text).not.toMatch(/スタメン|控え|女子/);
    expect(text).toContain('■男子（1人）');
  });

  it('ふりがながない人は、同じ学年の後ろに並べる', () => {
    const list = [
      person('森 隼人', null, 'B3'),
      person('阿部 ひなた', 'あべ ひなた', 'B3'),
      person('池田 駿', 'いけだ しゅん', 'B3'),
    ].sort(compareForAnnouncement);
    expect(list.map((entry) => entry.name)).toEqual(['阿部 ひなた', '池田 駿', '森 隼人']);
  });

  it('見出しは大会の名前。大会がなければ選考の名前', () => {
    expect(
      announcementTitle([
        {
          name: '男子選考',
          tournaments: [{ name: '選手権', from: '2027-01-24', to: '2027-01-25' }],
        },
        {
          name: '女子選考',
          tournaments: [{ name: '選手権', from: '2027-01-24', to: '2027-01-25' }],
        },
      ]),
    ).toBe('選手権');
    expect(announcementTitle([{ name: '男子選考', tournaments: [] }])).toBe('男子選考');
  });
});

describe('ふりがな', () => {
  it('カタカナはひらがなにそろえ、空白を整える', () => {
    expect(normalizeNameKana('  サトウ　ダイキ ')).toBe('さとう だいき');
    expect(normalizeNameKana('すずき しょうた')).toBe('すずき しょうた');
    expect(normalizeNameKana('')).toBeNull();
  });

  it('ひらがな・カタカナ以外が混ざる、長すぎるものは断る', () => {
    expect(normalizeNameKana('佐藤')).toBeUndefined();
    expect(normalizeNameKana('abc')).toBeUndefined();
    expect(normalizeNameKana('あ'.repeat(41))).toBeUndefined();
  });
});
