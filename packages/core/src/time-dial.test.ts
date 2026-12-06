import { describe, expect, it } from 'vitest';
import { toInstant } from './date.ts';
import {
  clampTime,
  fromMinutes,
  hourOptions,
  initialDialTime,
  isTimeSelectable,
  minuteOptions,
  roundUpToStep,
  shiftTime,
  toMinutes,
  withHour,
  withMinute,
} from './time-dial.ts';

const AT_10_03 = toInstant('2026-12-07', '10:03');

describe('時刻と分の変換', () => {
  it('HH:MM と 0時からの分を行き来する。形が違えば null', () => {
    expect(toMinutes('17:15')).toBe(1035);
    expect(fromMinutes(1035)).toBe('17:15');
    expect(toMinutes('25:00')).toBeNull();
    expect(toMinutes('')).toBeNull();
  });

  it('1日の外は 00:00〜23:59 に収める', () => {
    expect(fromMinutes(-5)).toBe('00:00');
    expect(fromMinutes(99999)).toBe('23:59');
  });
});

describe('動かす', () => {
  it('時を変えても分は残る。範囲の外は端に寄せる', () => {
    expect(withHour('17:15', 9)).toBe('09:15');
    expect(withHour('17:15', 23, { max: '23:30' })).toBe('23:15');
    expect(withHour('17:45', 23, { max: '23:30' })).toBe('23:30');
  });

  it('分を変えても時は残る', () => {
    expect(withMinute('17:15', 40)).toBe('17:40');
    expect(withMinute('23:00', 45, { max: '23:30' })).toBe('23:30');
  });

  it('矢印キーは1分ずつ、端で止まる', () => {
    expect(shiftTime('17:59', 1)).toBe('18:00');
    expect(shiftTime('00:00', -1)).toBe('00:00');
    expect(shiftTime('23:59', 1)).toBe('23:59');
  });
});

describe('範囲', () => {
  const range = { max: '23:30' };

  it('自動退室の時刻は 23:30 まで。23:45 は選べない', () => {
    expect(isTimeSelectable('23:30', range)).toBe(true);
    expect(isTimeSelectable('23:45', range)).toBe(false);
    expect(clampTime('23:45', range)).toBe('23:30');
  });

  it('時のホイールは、範囲の外が選べない', () => {
    const hours = hourOptions({ min: '09:00', max: '17:00' });
    expect(hours.find((hour) => hour.value === 8)?.selectable).toBe(false);
    expect(hours.find((hour) => hour.value === 17)?.selectable).toBe(true);
    expect(hours.find((hour) => hour.value === 18)?.selectable).toBe(false);
  });
});

describe('分のホイール', () => {
  it('ふだんは5分きざみ', () => {
    const minutes = minuteOptions('17:15').map((minute) => minute.value);
    expect(minutes).toHaveLength(12);
    expect(minutes.slice(0, 3)).toEqual([0, 5, 10]);
  });

  it('5分きざみでない保存済みの値は、そのまま並べる（開いただけでは丸めない）', () => {
    const minutes = minuteOptions('19:07').map((minute) => minute.value);
    expect(minutes).toContain(7);
    expect(minutes).toHaveLength(13);
  });

  it('細かいきざみは60個。範囲の外は選べない', () => {
    const minutes = minuteOptions('23:10', { fine: true, range: { max: '23:30' } });
    expect(minutes).toHaveLength(60);
    expect(minutes.find((minute) => minute.value === 31)?.selectable).toBe(false);
    expect(minutes.find((minute) => minute.value === 30)?.selectable).toBe(true);
  });
});

describe('空欄を開いたときの初期位置', () => {
  it('今の時刻の5分切り上げ。23:56 は 23:55 に収める', () => {
    expect(roundUpToStep('10:03')).toBe('10:05');
    expect(roundUpToStep('10:05')).toBe('10:05');
    expect(roundUpToStep('23:56')).toBe('23:55');
    expect(initialDialTime({ now: AT_10_03 })).toBe('10:05');
  });

  it('直前の欄の値があればそこから。終わりの欄は、開始の1時間後', () => {
    expect(initialDialTime({ previous: '17:15', now: AT_10_03 })).toBe('17:15');
    expect(initialDialTime({ endAfter: '17:30', now: AT_10_03 })).toBe('18:30');
    expect(initialDialTime({ endAfter: '23:30', now: AT_10_03 })).toBe('23:59');
  });

  it('範囲に収める', () => {
    expect(initialDialTime({ now: AT_10_03, range: { min: '12:00' } })).toBe('12:00');
  });
});

describe('時刻の形式', () => {
  it('どの HH:MM も、分に直して戻すと同じ形になる（ダイヤルでも直接入力でも、送る形は同じ）', () => {
    for (let minutes = 0; minutes < 24 * 60; minutes += 1) {
      const text = fromMinutes(minutes);
      expect(text).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      expect(toMinutes(text)).toBe(minutes);
    }
  });
});
