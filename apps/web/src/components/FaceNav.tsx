import type { ReactNode } from 'react';

/**
 * スワイプで切り替える面の、見出しの行（月・日付）。
 * 文字は面の中に入れて、指と一緒に動かす。矢印（`FaceArrows`）は動かさず、面の手前に固定する
 */
export function FaceTitle({ children }: { children: ReactNode }) {
  return <div className="face-title">{children}</div>;
}

/**
 * 「‹」「›」。帯の外に固定して動かさない（`SwipePager` の `overlay` に渡す）。
 * 面の見出し（`FaceTitle`）と同じ高さの行に重ねる。前後に行けないときは押せない
 */
export function FaceArrows({
  prevLabel,
  nextLabel,
  canPrev,
  canNext,
  onPrev,
  onNext,
  boxed = false,
}: {
  prevLabel: string;
  nextLabel: string;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  /** 角丸の箱つきの矢印（日付の行）。ないときは文字だけ（月の行） */
  boxed?: boolean;
}) {
  return (
    <div className={boxed ? 'face-arrows is-boxed' : 'face-arrows'}>
      <button type="button" aria-label={prevLabel} disabled={!canPrev} onClick={onPrev}>
        ‹
      </button>
      <button type="button" aria-label={nextLabel} disabled={!canNext} onClick={onNext}>
        ›
      </button>
    </div>
  );
}
