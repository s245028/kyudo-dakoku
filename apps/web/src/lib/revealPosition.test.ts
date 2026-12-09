import { describe, expect, it } from 'vitest';
import { revealedScroll } from './revealPosition.ts';

const view = { viewTop: 100, viewBottom: 600 };

describe('revealedScroll', () => {
  it('すでに見えていれば動かさない', () => {
    expect(revealedScroll({ ...view, itemTop: 200, itemBottom: 250, scroll: 40 })).toBe(40);
  });
  it('下に隠れていれば、真ん中あたりに来る量にする', () => {
    expect(revealedScroll({ ...view, itemTop: 900, itemBottom: 950, scroll: 0 })).toBe(575);
  });
  it('上に隠れていても、0 より小さくならない', () => {
    expect(revealedScroll({ ...view, itemTop: 20, itemBottom: 70, scroll: 10 })).toBe(0);
  });
});
