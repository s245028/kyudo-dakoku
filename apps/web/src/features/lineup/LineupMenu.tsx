import { useEffect } from 'react';

/** 札を短く押したときに出る、小さなメニュー。札の下に出す（画面の位置で） */
export function LineupMenu({
  anchor,
  placed,
  onSwap,
  onBench,
  onClose,
}: {
  /** 押した札の、画面の上の位置 */
  anchor: { left: number; bottom: number; width: number };
  /** 板の上の札か（入れていない札なら、入れる場所を押す） */
  placed: boolean;
  /** 入れ替え先（移す先）を押す選び方にする */
  onSwap: () => void;
  onBench: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    const onPointer = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.lineup-menu, .tag-draggable')) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('scroll', onClose, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  /** 画面の端で切れないよう、メニューの半分の幅だけ内側に寄せる */
  const half = 90;
  const x = Math.min(
    Math.max(anchor.left + anchor.width / 2, half + 8),
    window.innerWidth - half - 8,
  );

  return (
    <div className="lineup-menu" role="menu" style={{ left: x, top: anchor.bottom + 6 }}>
      <button type="button" role="menuitem" onClick={onSwap}>
        {placed ? '⇄ 入れ替え先を押す' : '入れる場所を押す'}
      </button>
      {placed && (
        <button type="button" role="menuitem" onClick={onBench}>
          ✕ 外す
        </button>
      )}
    </div>
  );
}
