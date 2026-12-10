import { describe, expect, it, vi } from 'vitest';
import { createTapPress, TAP_CLICK_WINDOW_MS, TAP_MOVE_MAX_PX } from './useTapPress.ts';

const touch = (pointerId = 1) => ({ pointerId, pointerType: 'touch' });

describe('createTapPress', () => {
  it('指で押して同じボタンで離すと、1回だけ押す。そのあとの click では押さない', () => {
    const press = vi.fn();
    const button = createTapPress(press)('0:0');
    button.onPointerDown(touch());
    button.onPointerUp(touch());
    expect(press).toHaveBeenCalledTimes(1);
    button.onClick();
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('続けて隣を押すと、押した順に1回ずつ（前のボタンへ click が出し直されても押さない）', () => {
    const press = vi.fn();
    const handlers = createTapPress(press);
    const first = handlers('0:0');
    const second = handlers('0:1');
    first.onPointerDown(touch(1));
    first.onPointerUp(touch(1));
    second.onPointerDown(touch(2));
    second.onPointerUp(touch(2));
    // iOS が、2回目の click を1つ目のボタンへ出し直す
    first.onClick();
    second.onClick();
    expect(press.mock.calls).toEqual([['0:0'], ['0:1']]);
  });

  it('1つ目の click が先に来て、2つ目を押したあとで1つ目へ click が出し直されても押さない', () => {
    const press = vi.fn();
    const handlers = createTapPress(press);
    const first = handlers('0:0');
    const second = handlers('0:1');
    first.onPointerDown(touch(1));
    first.onPointerUp(touch(1));
    first.onClick();
    second.onPointerDown(touch(2));
    second.onPointerUp(touch(2));
    first.onClick();
    second.onClick();
    expect(press.mock.calls).toEqual([['0:0'], ['0:1']]);
  });

  it('キーボードの click（pointer なし）は押す', () => {
    const press = vi.fn();
    createTapPress(press)('0:0').onClick();
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('マウスは click で押す（pointerup では押さない）', () => {
    const press = vi.fn();
    const button = createTapPress(press)('0:0');
    const mouse = { pointerId: 1, pointerType: 'mouse' };
    button.onPointerDown(mouse);
    button.onPointerUp(mouse);
    expect(press).not.toHaveBeenCalled();
    button.onClick();
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('pointercancel（スクロールになった）のときは押さない', () => {
    const press = vi.fn();
    const button = createTapPress(press)('0:0');
    button.onPointerDown(touch());
    button.onPointerCancel(touch());
    button.onPointerUp(touch());
    expect(press).not.toHaveBeenCalled();
  });

  it('別のボタンの上で離したときは押さない', () => {
    const press = vi.fn();
    const handlers = createTapPress(press);
    handlers('0:0').onPointerDown(touch());
    handlers('0:1').onPointerUp(touch());
    expect(press).not.toHaveBeenCalled();
  });

  it('click が来なかったときは、しばらくあとのキー操作を捨てない', () => {
    let time = 0;
    const press = vi.fn();
    const button = createTapPress(press, () => time)('0:0');
    button.onPointerDown(touch());
    button.onPointerUp(touch());
    time += TAP_CLICK_WINDOW_MS + 1;
    button.onClick();
    expect(press).toHaveBeenCalledTimes(2);
  });

  it('押したまま指が動いて（スクロール）離したときは、押さない', () => {
    const press = vi.fn();
    const button = createTapPress(press)('0:0');
    button.onPointerDown({ ...touch(), clientX: 100, clientY: 300 });
    button.onPointerUp({ ...touch(), clientX: 100, clientY: 300 - TAP_MOVE_MAX_PX - 1 });
    expect(press).not.toHaveBeenCalled();
  });

  it('少しの動き（指のぶれ）は、押したことにする', () => {
    const press = vi.fn();
    const button = createTapPress(press)('0:0');
    button.onPointerDown({ ...touch(), clientX: 100, clientY: 300 });
    button.onPointerUp({ ...touch(), clientX: 103, clientY: 298 });
    expect(press).toHaveBeenCalledTimes(1);
  });
});
