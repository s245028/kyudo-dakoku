import { describe, expect, it } from 'vitest';
import {
  bandDragTransform,
  bandSettleTransform,
  bandStartTransform,
  canScrollFurther,
  decideAxis,
  dragOffset,
  releaseDecision,
  startsAtEdge,
} from './swipe.ts';

describe('縦か横か', () => {
  it('少ししか動いていないうちは決めない', () => {
    expect(decideAxis(5, 3)).toBe('none');
  });
  it('横が縦の1.5倍を超えたら横', () => {
    expect(decideAxis(31, 20)).toBe('horizontal');
    expect(decideAxis(-60, 10)).toBe('horizontal');
  });
  it('ちょうど1.5倍や、斜めは縦（縦スクロールを優先）', () => {
    expect(decideAxis(30, 20)).toBe('vertical');
    expect(decideAxis(20, 20)).toBe('vertical');
    expect(decideAxis(2, -40)).toBe('vertical');
  });
});

describe('左右の端', () => {
  it('20px 以内で始まった指は譲る', () => {
    expect(startsAtEdge(20, 390)).toBe(true);
    expect(startsAtEdge(21, 390)).toBe(false);
    expect(startsAtEdge(370, 390)).toBe(true);
    expect(startsAtEdge(369, 390)).toBe(false);
  });
});

describe('離したときの判定（幅 400）', () => {
  const base = { width: 400, canPrev: true, canNext: true };
  it('幅の25%以上動かしたら切り替える。右へ＝前、左へ＝次', () => {
    expect(releaseDecision({ ...base, dx: 100, elapsedMs: 900 })).toBe('prev');
    expect(releaseDecision({ ...base, dx: -100, elapsedMs: 900 })).toBe('next');
  });
  it('25%に足りず、遅ければ元に戻る', () => {
    expect(releaseDecision({ ...base, dx: -99, elapsedMs: 900 })).toBe('stay');
  });
  it('速い払い（0.3px/ms 以上・40px 以上）は短くても切り替える', () => {
    expect(releaseDecision({ ...base, dx: -60, elapsedMs: 150 })).toBe('next');
    expect(releaseDecision({ ...base, dx: -39, elapsedMs: 50 })).toBe('stay');
    expect(releaseDecision({ ...base, dx: -60, elapsedMs: 300 })).toBe('stay');
  });
  it('進める面がない向きは、戻る', () => {
    expect(releaseDecision({ ...base, canNext: false, dx: -200, elapsedMs: 200 })).toBe('stay');
    expect(releaseDecision({ ...base, canPrev: false, dx: 200, elapsedMs: 200 })).toBe('stay');
  });
});

describe('端の弾み', () => {
  it('進める面がない向きは、指の動きの1/3だけ動く', () => {
    expect(dragOffset(90, false, true)).toBe(30);
    expect(dragOffset(-90, true, false)).toBe(-30);
  });
  it('進める向きは、そのまま', () => {
    expect(dragOffset(90, true, false)).toBe(90);
  });
});

describe('横にスクロールできる部品', () => {
  const box = { scrollLeft: 0, scrollWidth: 800, clientWidth: 400 };
  it('はみ出していなければ、スクロールできない', () => {
    expect(canScrollFurther({ scrollLeft: 0, scrollWidth: 400, clientWidth: 400 }, -10)).toBe(
      false,
    );
  });
  it('左端：右へ動かす向きにはもう動けず、左へ動かす向きには動ける', () => {
    expect(canScrollFurther(box, 10)).toBe(false);
    expect(canScrollFurther(box, -10)).toBe(true);
  });
  it('右端：左へ動かす向きにはもう動けず、右へ動かす向きには動ける', () => {
    expect(canScrollFurther({ ...box, scrollLeft: 400 }, -10)).toBe(false);
    expect(canScrollFurther({ ...box, scrollLeft: 400 }, 10)).toBe(true);
  });
});

describe('3枚の帯の位置', () => {
  it('指に合わせて、基準（-100%）に px を足す', () => {
    expect(bandDragTransform(0)).toBe('translateX(calc(-100% + 0px))');
    expect(bandDragTransform(-42)).toBe('translateX(calc(-100% + -42px))');
  });

  it('離したあとは、次の面なら左へ、前の面なら右へ動かし切る', () => {
    expect(bandSettleTransform(1)).toBe('translateX(-200%)');
    expect(bandSettleTransform(-1)).toBe('translateX(0%)');
  });

  it('押して切り替えたときは、これまでの面がいる側から基準へ動かす', () => {
    expect(bandStartTransform(1)).toBe('translateX(0%)');
    expect(bandStartTransform(-1)).toBe('translateX(-200%)');
  });
});
