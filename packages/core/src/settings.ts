import type { ClockTime, PracticeDate } from './date.ts';

export type Settings = {
  /** 入口に貼った QR の中身。値はリポジトリに書かない */
  entranceQr: string;
  /** 緯度・経度のどちらかが null なら位置チェックをしない */
  dojoLatitude: number | null;
  dojoLongitude: number | null;
  allowedDistanceMeters: number;
  duplicateScanSeconds: number;
  undoSeconds: number;
  autoCheckoutTime: ClockTime;
  komaLocked: boolean;
  /** 集合時刻の何分前までの連絡を締め切り内とするか */
  noticeLeadMinutes: number;
  penaltyDoublingDays: number;
  /** 上4役の罰1回あたりの数の倍率 */
  leaderPenaltyMultiplier: number;
  /** 的中の記録を始める日。決まるまでは記録できない */
  hitStartDate: PracticeDate | null;
  /** 出欠の判定と自動の罰を始める日（運用開始日）。決まるまで（空の間）は判定しない */
  judgeStartDate: PracticeDate | null;
};

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  entranceQr: '',
  dojoLatitude: null,
  dojoLongitude: null,
  allowedDistanceMeters: 150,
  duplicateScanSeconds: 120,
  undoSeconds: 60,
  autoCheckoutTime: '22:00',
  komaLocked: false,
  noticeLeadMinutes: 60,
  penaltyDoublingDays: 7,
  leaderPenaltyMultiplier: 2,
  hitStartDate: null,
  judgeStartDate: null,
};

/** その日が、出欠の判定と自動の罰の対象か。始める日が空の間は、どの日も対象にしない */
export const isJudgedDate = (date: PracticeDate, judgeStartDate: PracticeDate | null): boolean =>
  judgeStartDate !== null && date >= judgeStartDate;

/** 判定を始める日の、画面に出す言い方。空なら「まだ始まっていません」 */
export function judgeStartLabel(judgeStartDate: PracticeDate | null): string {
  if (judgeStartDate === null) return 'まだ始まっていません';
  const [, month, day] = judgeStartDate.split('-');
  return `${Number(month)}月${Number(day)}日から`;
}

/** 判定を始める日より前の日を判定しようとしたときの案内 */
export const judgeNotStartedMessage = (judgeStartDate: PracticeDate | null): string =>
  judgeStartDate === null
    ? '出欠の判定は、まだ始まっていません。'
    : `出欠の判定は${judgeStartLabel(judgeStartDate).replace('から', 'から始まります')}。`;
