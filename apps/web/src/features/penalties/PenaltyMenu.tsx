import { useEffect, useRef, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import type { PenaltyOperations } from './operations.ts';

/** 罰1件の「⋯」。いまできるのは、取り消し（つけ間違い。2回押しで確定）だけ */
export function PenaltyMenu({
  penaltyId,
  operations,
}: {
  penaltyId: string;
  operations: PenaltyOperations;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div className="penalty-menu" ref={root}>
      <button
        type="button"
        className="penalty-menu-button"
        aria-label="この罰でできること"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open && (
        <div className="penalty-menu-list fade-in" role="menu">
          <ConfirmButton
            label="取り消す"
            ariaLabel="この罰を取り消す"
            className="small penalty-cancel"
            disabled={operations.sending}
            onConfirm={() => void operations.run('cancel-penalty', { penaltyId })}
          />
        </div>
      )}
    </div>
  );
}
