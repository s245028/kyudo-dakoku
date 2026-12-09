import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyLiteLevel,
  liteClasses,
  parseLiteLevel,
  readLiteLevel,
  saveLiteLevel,
} from './liteMode.ts';

// テストは DOM のない環境で動くので、localStorage と <html> のクラスは入れ物で代える
function stubBrowser() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  const classes = new Set<string>();
  const classList = {
    toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
    contains: (name: string) => classes.has(name),
  };
  vi.stubGlobal('document', { documentElement: { classList } });
  return classList;
}

function stubSystemReduced(reduced: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener: () => undefined }));
}

describe('liteMode', () => {
  beforeEach(() => {
    stubBrowser();
    stubSystemReduced(false);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('初めはオフ（0）', () => {
    expect(readLiteLevel()).toBe(0);
  });

  it('保存して読める', () => {
    saveLiteLevel(2);
    expect(readLiteLevel()).toBe(2);
  });

  it('変な値は 0', () => {
    for (const raw of [null, '', 'abc', '4', '-1', '1.5']) expect(parseLiteLevel(raw)).toBe(0);
  });

  it('度合いごとに付くクラス', () => {
    expect(liteClasses(0, false)).toEqual([]);
    expect(liteClasses(1, false)).toEqual(['lite-calm']);
    expect(liteClasses(2, false)).toEqual(['lite-calm', 'lite-reduce']);
    expect(liteClasses(3, false)).toEqual([
      'lite-calm',
      'lite-reduce',
      'lite-instant',
      'lite-flat',
    ]);
  });

  it('端末の「視差効果を減らす」がオンなら、オフでも「軽く」相当が付く', () => {
    expect(liteClasses(0, true)).toEqual(['lite-calm', 'lite-reduce']);
    expect(liteClasses(3, true)).toContain('lite-instant');
  });

  it('<html> にクラスを付け外しする', () => {
    saveLiteLevel(3);
    const root = document.documentElement.classList;
    expect(root.contains('lite-flat')).toBe(true);
    saveLiteLevel(0);
    expect(root.contains('lite-flat')).toBe(false);
    stubSystemReduced(true);
    applyLiteLevel();
    expect(root.contains('lite-reduce')).toBe(true);
    expect(root.contains('lite-instant')).toBe(false);
  });
});
