import { GENDERS, GRADES, type Gender, type Grade } from './member.ts';
import { invalid, type Validated } from './validation.ts';

export const NAME_MAX_LENGTH = 30;
/** 苗字と名前は、それぞれこの長さまで（「苗字 名前」を合わせて NAME_MAX_LENGTH に収める） */
export const NAME_PART_MAX_LENGTH = 14;
export const NAME_KANA_MAX_LENGTH = 40;
export const NAME_KANA_PART_MAX_LENGTH = 20;

/** 苗字・名前の1つ。半角・全角の空白を、すべて取り除く */
export const cleanNamePart = (value: string): string => value.replace(/[\s\u3000]+/g, '');

/** 苗字と名前から、名簿に出す名前を作る。半角の空白1つで区切る */
export const joinName = (familyName: string, givenName: string): string =>
  `${familyName} ${givenName}`;

/**
 * ふりがなをそろえる。カタカナはひらがなにし、空白は1つにする。
 * ひらがな・長音・空白だけが入っていれば、そのひらがなを返す。空なら null。書けない文字があれば undefined
 */
export function normalizeNameKana(value: string): string | null | undefined {
  const kana = value
    .trim()
    .replace(/[\u30a1-\u30f6]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/[\s\u3000]+/g, ' ');
  if (kana === '') return null;
  if (kana.length > NAME_KANA_MAX_LENGTH || !/^[\u3041-\u3096\u30fc ]+$/.test(kana)) {
    return undefined;
  }
  return kana;
}

/** 苗字・名前のふりがな（空白なし）。空なら null。書けない文字や長すぎるときは undefined */
export function normalizeKanaPart(value: string): string | null | undefined {
  const kana = normalizeNameKana(cleanNamePart(value));
  return kana !== null && kana !== undefined && kana.length > NAME_KANA_PART_MAX_LENGTH
    ? undefined
    : kana;
}

export type Registration = {
  studentNo: string;
  familyName: string;
  givenName: string;
  familyKana: string;
  givenKana: string;
  /** 「苗字 名前」（半角の空白1つ） */
  name: string;
  gender: Gender;
  grade: Grade;
};

export function normalizeStudentNo(value: string): string {
  return value.replace(/\s/g, '').toUpperCase();
}

export function validateRegistration(input: {
  studentNo: string;
  familyName: string;
  givenName: string;
  familyKana: string;
  givenKana: string;
  gender: string;
  grade: string;
}): Validated<Registration> {
  const studentNo = normalizeStudentNo(input.studentNo);
  const familyName = cleanNamePart(input.familyName);
  const givenName = cleanNamePart(input.givenName);
  const familyKana = normalizeKanaPart(input.familyKana);
  const givenKana = normalizeKanaPart(input.givenKana);
  const gender = GENDERS.find((candidate) => candidate === input.gender);
  const grade = GRADES.find((candidate) => candidate === input.grade);

  if (!/^[A-Z0-9]{4,12}$/.test(studentNo)) {
    return invalid('学生番号を英数字で正しく入力してください。');
  }
  if (!familyName || familyName.length > NAME_PART_MAX_LENGTH) {
    return invalid(`苗字を${NAME_PART_MAX_LENGTH}文字までで入力してください。`);
  }
  if (!givenName || givenName.length > NAME_PART_MAX_LENGTH) {
    return invalid(`名前を${NAME_PART_MAX_LENGTH}文字までで入力してください。`);
  }
  if (!familyKana) return invalid('苗字のふりがなを、ひらがなで入力してください。');
  if (!givenKana) return invalid('名前のふりがなを、ひらがなで入力してください。');
  if (!gender) return invalid('性別を選んでください。');
  if (!grade) return invalid('学年を選んでください。');
  return {
    ok: true,
    value: {
      studentNo,
      familyName,
      givenName,
      familyKana,
      givenKana,
      name: joinName(familyName, givenName),
      gender,
      grade,
    },
  };
}
