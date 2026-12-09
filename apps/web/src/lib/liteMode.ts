// アプリの軽量化。古いスマホ向けに、動きと見た目を本人が選んで軽くする。
// 端末ごとの好みなので、この端末のブラウザにだけ保存する（週の始まりと同じしくみ）
import { useSyncExternalStore } from 'react';

/** 0=オフ（初め）・1=少し軽く・2=軽く・3=いちばん軽く */
export type LiteLevel = 0 | 1 | 2 | 3;

export const LITE_LEVELS: readonly LiteLevel[] = [0, 1, 2, 3];

/** 度合いの名前（設定の画面と一覧に出す） */
export const LITE_LABELS: Record<LiteLevel, string> = {
  0: 'オフ',
  1: '少し軽く',
  2: '軽く',
  3: 'いちばん軽く',
};

const LITE_LEVEL_KEY = 'kyudo.liteLevel';
const DEFAULT_LITE_LEVEL: LiteLevel = 0;

/** 「軽く」相当（端末の「視差効果を減らす」がオンのときも同じ） */
const LEVEL_REDUCE: LiteLevel = 2;
const LEVEL_CALM: LiteLevel = 1;
const LEVEL_INSTANT: LiteLevel = 3;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export const LITE_CLASSES = ['lite-calm', 'lite-reduce', 'lite-instant', 'lite-flat'] as const;

export function parseLiteLevel(raw: string | null): LiteLevel {
  const level = Number(raw);
  return raw !== null && (LITE_LEVELS as readonly number[]).includes(level)
    ? (level as LiteLevel)
    : DEFAULT_LITE_LEVEL;
}

export function readLiteLevel(): LiteLevel {
  try {
    return parseLiteLevel(localStorage.getItem(LITE_LEVEL_KEY));
  } catch {
    return DEFAULT_LITE_LEVEL;
  }
}

/** 度合いと端末の「視差効果を減らす」から、`<html>` に付けるクラスを決める */
export function liteClasses(level: LiteLevel, systemReduced: boolean): string[] {
  const classes: string[] = [];
  if (level >= LEVEL_CALM || systemReduced) classes.push('lite-calm');
  if (level >= LEVEL_REDUCE || systemReduced) classes.push('lite-reduce');
  if (level >= LEVEL_INSTANT) classes.push('lite-instant', 'lite-flat');
  return classes;
}

function systemReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** 今の度合いを `<html>` のクラスに反映する */
export function applyLiteLevel(): void {
  const root = document.documentElement;
  const wanted = liteClasses(readLiteLevel(), systemReducedMotion());
  for (const name of LITE_CLASSES) root.classList.toggle(name, wanted.includes(name));
}

const listeners = new Set<() => void>();

export function saveLiteLevel(level: LiteLevel): void {
  try {
    localStorage.setItem(LITE_LEVEL_KEY, String(level));
  } catch {
    // 保存できなくても、開いている間は切り替わる
  }
  applyLiteLevel();
  listeners.forEach((listener) => listener());
}

/** 描画の前に1回呼ぶ。端末の「視差効果を減らす」を切り替えたときも付け直す */
export function installLiteMode(): void {
  applyLiteLevel();
  if (typeof matchMedia === 'function') {
    matchMedia(REDUCED_MOTION_QUERY).addEventListener('change', applyLiteLevel);
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 今の度合い。設定で変えると、すぐ画面に反映される */
export const useLiteLevel = (): LiteLevel => useSyncExternalStore(subscribe, readLiteLevel);
