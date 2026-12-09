import { TRACKING_LABELS, type InventoryTracking } from '@kyudo/core';
import { useState } from 'react';

const TRACKINGS = ['single', 'count', 'level'] as const satisfies readonly InventoryTracking[];

/** 区画の中の1行の「消す」と「数え方を変える」。押してすぐ消さず、その場で確かめる */
export function SectionRowTools({
  tracking,
  canRetrack,
  removeLabel,
  disabled,
  onRemove,
  onRetrack,
}: {
  tracking: InventoryTracking;
  /** 数え方を変えられるのは、作ったばかり（仮）の備品だけ */
  canRetrack: boolean;
  removeLabel: string;
  disabled: boolean;
  onRemove: () => void;
  onRetrack: (tracking: InventoryTracking) => void;
}) {
  const [mode, setMode] = useState<'idle' | 'remove' | 'retrack'>('idle');
  if (mode === 'remove') {
    return (
      <span className="section-tools">
        <span className="inv-sub">{removeLabel}を、この区画から消しますか？</span>
        <button
          type="button"
          className="inventory-link is-danger"
          disabled={disabled}
          onClick={() => {
            setMode('idle');
            onRemove();
          }}
        >
          消す
        </button>
        <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
          やめる
        </button>
      </span>
    );
  }
  if (mode === 'retrack') {
    return (
      <span className="section-tools">
        <span className="inv-sub">数え方：</span>
        {TRACKINGS.map((kind) => (
          <button
            key={kind}
            type="button"
            className={kind === tracking ? 'chip chip-small is-picked' : 'chip chip-small'}
            disabled={disabled}
            onClick={() => {
              setMode('idle');
              if (kind !== tracking) onRetrack(kind);
            }}
          >
            {TRACKING_LABELS[kind]}
          </button>
        ))}
        <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
          やめる
        </button>
      </span>
    );
  }
  return (
    <span className="section-tools">
      <button
        type="button"
        className="inventory-link"
        disabled={disabled}
        onClick={() => setMode('remove')}
      >
        消す
      </button>
      {canRetrack && (
        <button
          type="button"
          className="inventory-link"
          disabled={disabled}
          onClick={() => setMode('retrack')}
        >
          数え方を変える
        </button>
      )}
    </span>
  );
}
