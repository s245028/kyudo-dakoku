import type { ReactNode } from 'react';
import { countRows, type Shot, type ShotRow } from '@kyudo/core';
import { nameOf } from './hitOrder.ts';

/** ○か×。未入力は何も描かない */
export function Mark({ shot, bounce }: { shot: Shot; bounce: boolean }) {
  if (shot === null) return null;
  const tone = shot ? 'shot-hit' : 'shot-miss';
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={bounce ? `${tone} jump` : tone}>
      {shot ? <circle cx="16" cy="16" r="12" /> : <path d="M6 6l20 20M26 6L6 26" />}
    </svg>
  );
}

/** 4射ぶんの○×と、的中数。見るだけで、押しても変わらない。`lead` は行の左に出す番号や名前 */
export function ShotLine({
  shots,
  label,
  lead,
}: {
  shots: ShotRow;
  label: string;
  lead: ReactNode;
}) {
  const { shots: entered, hits } = countRows([shots]);
  return (
    <li className="summary-shots" aria-label={label}>
      <span className="summary-lead">{lead}</span>
      <span className="summary-marks">
        {shots.map((shot, column) => (
          <span
            key={column}
            className="summary-mark"
            role="img"
            aria-label={`${column + 1}射目：${nameOf(shot)}`}
          >
            <Mark shot={shot} bounce={false} />
          </span>
        ))}
      </span>
      <b>{entered ? `${hits}中` : ''}</b>
    </li>
  );
}
