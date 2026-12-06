// 立ちの記録の表で、矢印キーでマスを動かす（右端が大前、上が4本目）

/** マスの場所。`column` は右端（大前）が 0、`shot` は 1本目が 0（表では下） */
export type RecordCell = { column: number; shot: number };

export type RecordArrow = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/** 1人が1回に引く本数（表の行の数） */
export const RECORD_SHOTS_PER_ROUND = 4;

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/**
 * 矢印キーで動いたあとのマス。
 * ← は左へ、左端ならひとつ上の行の右端へ。→ は右へ、右端ならひとつ下の行の左端へ。
 * いちばん上の行の左端の ←、いちばん下の行の右端の → は、動かない
 */
export function moveRecordCell(
  cell: RecordCell,
  arrow: RecordArrow,
  columns: number,
  shots = RECORD_SHOTS_PER_ROUND,
): RecordCell {
  const lastColumn = columns - 1;
  const lastShot = shots - 1;
  switch (arrow) {
    case 'ArrowLeft':
      if (cell.column < lastColumn) return { ...cell, column: cell.column + 1 };
      return cell.shot < lastShot ? { column: 0, shot: cell.shot + 1 } : cell;
    case 'ArrowRight':
      if (cell.column > 0) return { ...cell, column: cell.column - 1 };
      return cell.shot > 0 ? { column: lastColumn, shot: cell.shot - 1 } : cell;
    case 'ArrowUp':
      return { ...cell, shot: clamp(cell.shot + 1, lastShot) };
    case 'ArrowDown':
      return { ...cell, shot: clamp(cell.shot - 1, lastShot) };
  }
}
