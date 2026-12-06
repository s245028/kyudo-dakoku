import { describe, expect, it } from 'vitest';
import { dropMessage } from './dropMessage.ts';

const nameOf = (id: string) => ({ a: '山田', b: '吉田', c: '加藤', d: '田中' })[id] ?? id;
const groups = [['a', 'b', 'c'], ['d']];
const base = { format: 'groups', groups, nameOf } as const;

describe('dropMessage', () => {
  it('置き先がなければ null', () => {
    expect(dropMessage({ ...base, target: null })).toBeNull();
  });

  it('札の中央は入れ替え', () => {
    expect(dropMessage({ ...base, target: { type: 'tag', memberId: 'd' } })).toBe(
      '田中と入れ替える',
    );
  });

  it('札の境目は、前後の札との間に入れる', () => {
    expect(dropMessage({ ...base, target: { type: 'tag', memberId: 'c', side: 'before' } })).toBe(
      '吉田と加藤の間に入れる',
    );
    expect(dropMessage({ ...base, target: { type: 'tag', memberId: 'b', side: 'after' } })).toBe(
      '吉田と加藤の間に入れる',
    );
  });

  it('列の端では、前か後ろに入れる', () => {
    expect(dropMessage({ ...base, target: { type: 'tag', memberId: 'a', side: 'before' } })).toBe(
      '山田の前に入れる',
    );
    expect(dropMessage({ ...base, target: { type: 'tag', memberId: 'c', side: 'after' } })).toBe(
      '加藤の後ろに入れる',
    );
  });

  it('列の「＋」は、列の最後に入れる', () => {
    expect(dropMessage({ ...base, target: { type: 'column', index: 2 } })).toBe(
      '3立ち目の最後に入れる',
    );
    expect(dropMessage({ ...base, format: 'targets', target: { type: 'column', index: 1 } })).toBe(
      '2的の最後に入れる',
    );
    expect(dropMessage({ ...base, format: 'targets', target: { type: 'column', index: 0 } })).toBe(
      '大前の的の最後に入れる',
    );
  });

  it('置き場に落とすと、外すと言う', () => {
    expect(dropMessage({ ...base, target: { type: 'bench' } })).toBe(
      '離すと外します（入れていない人へ）',
    );
  });
});
