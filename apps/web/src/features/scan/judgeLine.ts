import { judgeStartLabel, type PracticeDate } from '@kyudo/core';
import type { ScanResponse } from './scanResult.ts';

type Recorded = Extract<ScanResponse, { duplicate: false }>;

/** サーバーが返す、引退後の入室の文言の頭。もともと判定しないので、そのまま出す */
const RETIRED_MESSAGE_PREFIX = '引退後';

/** 打刻の結果カードの判定の行。判定が始まる前の日は、判定のような文言を出さない */
export function judgeLine(
  scan: Recorded,
  judged: boolean,
  judgeStartDate: PracticeDate | null,
): { text: string; tone: 'ok' | 'late' | 'off' } {
  const late = scan.lateMinutes > 0 || scan.missed;
  const off =
    !judged &&
    scan.message !== '' &&
    !scan.penaltyAdded &&
    !scan.penaltyPending &&
    !scan.message.startsWith(RETIRED_MESSAGE_PREFIX);
  if (off) {
    return { text: `判定なし（出欠の判定は${judgeStartLabel(judgeStartDate)}）`, tone: 'off' };
  }
  const text =
    scan.message +
    (scan.penaltyAdded ? '　罰がつきました' : '') +
    (scan.penaltyPending ? '　連絡か申請が承認待ちのため、罰は保留しています' : '');
  return { text, tone: late ? 'late' : 'ok' };
}
