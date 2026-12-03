// カレンダーの週の始まり。端末ごとの好みなので、この端末のブラウザにだけ保存する
import type { WeekStart } from '@kyudo/core';
import { useSyncExternalStore } from 'react';

const WEEK_START_KEY = 'kyudo.calendar.weekStart';
const DEFAULT_WEEK_START: WeekStart = 'monday';

export function readWeekStart(): WeekStart {
  try {
    return localStorage.getItem(WEEK_START_KEY) === 'sunday' ? 'sunday' : DEFAULT_WEEK_START;
  } catch {
    return DEFAULT_WEEK_START;
  }
}

const listeners = new Set<() => void>();

export function saveWeekStart(start: WeekStart): void {
  try {
    localStorage.setItem(WEEK_START_KEY, start);
  } catch {
    // 保存できなくても、開いている間は切り替わる
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 今の週の始まり。設定で変えると、出欠タブにもすぐ反映される */
export const useWeekStart = (): WeekStart => useSyncExternalStore(subscribe, readWeekStart);
