import { describe, expect, it } from 'vitest';
import { moveRecordCell } from './record-cursor.ts';

const COLUMNS = 5;

describe('立ちの記録の矢印キー', () => {
  it('← は左へ、→ は右へ（右端が大前）', () => {
    expect(moveRecordCell({ column: 1, shot: 2 }, 'ArrowLeft', COLUMNS)).toEqual({
      column: 2,
      shot: 2,
    });
    expect(moveRecordCell({ column: 3, shot: 2 }, 'ArrowRight', COLUMNS)).toEqual({
      column: 2,
      shot: 2,
    });
  });

  it('左端の ← は、ひとつ上の行の右端へ', () => {
    expect(moveRecordCell({ column: 4, shot: 1 }, 'ArrowLeft', COLUMNS)).toEqual({
      column: 0,
      shot: 2,
    });
  });

  it('右端の → は、ひとつ下の行の左端へ', () => {
    expect(moveRecordCell({ column: 0, shot: 2 }, 'ArrowRight', COLUMNS)).toEqual({
      column: 4,
      shot: 1,
    });
  });

  it('いちばん上の行の左端の ←、いちばん下の行の右端の → は動かない', () => {
    const topLeft = { column: 4, shot: 3 };
    const bottomRight = { column: 0, shot: 0 };
    expect(moveRecordCell(topLeft, 'ArrowLeft', COLUMNS)).toEqual(topLeft);
    expect(moveRecordCell(bottomRight, 'ArrowRight', COLUMNS)).toEqual(bottomRight);
  });

  it('↑ は4本目の方へ、↓ は1本目の方へ。端で止まる', () => {
    expect(moveRecordCell({ column: 1, shot: 3 }, 'ArrowUp', COLUMNS)).toEqual({
      column: 1,
      shot: 3,
    });
    expect(moveRecordCell({ column: 1, shot: 0 }, 'ArrowDown', COLUMNS)).toEqual({
      column: 1,
      shot: 0,
    });
    expect(moveRecordCell({ column: 1, shot: 1 }, 'ArrowUp', COLUMNS)).toEqual({
      column: 1,
      shot: 2,
    });
  });

  it('1列だけの表でも、行をまたいで動く', () => {
    expect(moveRecordCell({ column: 0, shot: 1 }, 'ArrowLeft', 1)).toEqual({ column: 0, shot: 2 });
    expect(moveRecordCell({ column: 0, shot: 1 }, 'ArrowRight', 1)).toEqual({ column: 0, shot: 0 });
  });
});
