// 保存していない立ち順を端末に残し、ほかの画面を見たりアプリを閉じたりしても消えないようにする
import type { GroupSize, Lineup, LineupPart } from '@kyudo/core';

export type LineupDraft = {
  lineup: Lineup;
  /** 編集のもとにした保存の日時。保存がなかったら null */
  base: string | null;
  /** 選んでいる1立ちの人数 */
  groupSize?: GroupSize;
  /** 戻せるように残す、前の内容。null は編集を始める前 */
  history?: (Lineup | null)[];
};

const PREFIX = 'kyudo.lineup.';
const keyOf = (date: string, part: LineupPart) => `${PREFIX}${date}.${part}`;

export function readLineupDraft(date: string, part: LineupPart): LineupDraft | null {
  try {
    const stored = localStorage.getItem(keyOf(date, part));
    const draft = stored ? (JSON.parse(stored) as LineupDraft) : null;
    return draft && Array.isArray(draft.lineup?.groups) ? draft : null;
  } catch {
    // 保存できない環境や、壊れた内容は無視する
    return null;
  }
}

/** `draft` が null なら消す。前の日の下書きは、書くときに片づける。 */
export function writeLineupDraft(date: string, part: LineupPart, draft: LineupDraft | null): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(PREFIX) && !key.startsWith(`${PREFIX}${date}.`)) {
        localStorage.removeItem(key);
      }
    }
    if (draft) localStorage.setItem(keyOf(date, part), JSON.stringify(draft));
    else localStorage.removeItem(keyOf(date, part));
  } catch {
    // 残せなくても、画面の上では編集できる
  }
}

/** 前半・後半をまとめた「戻す」の履歴。区分ごとの直前の内容（null は編集を始める前） */
export type LineupHistoryEntry = Partial<Record<LineupPart, Lineup | null>>;

const historyKey = (date: string) => `${PREFIX}${date}.history`;

export function readLineupHistory(date: string): LineupHistoryEntry[] {
  try {
    const stored = localStorage.getItem(historyKey(date));
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? (parsed as LineupHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function writeLineupHistory(date: string, history: LineupHistoryEntry[]): void {
  try {
    if (history.length > 0) localStorage.setItem(historyKey(date), JSON.stringify(history));
    else localStorage.removeItem(historyKey(date));
  } catch {
    // 残せなくても、画面の上では戻せる
  }
}
