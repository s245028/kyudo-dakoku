import { describe, expect, it } from 'vitest';
import {
  enteredLabel,
  groupEntered,
  validateEntered,
  type EnteredEntry,
} from './entered-notice.ts';

const TODAY = '2026-12-04';
const base = { memberId: 'm1', kind: 'absent_notice', from: '2026-12-14', to: '2026-12-18' };

describe('役職が入れる連絡とコマ', () => {
  it('期間の日数ぶん、日を並べる。おわりの日が空なら1日だけ', () => {
    const five = validateEntered(base, { today: TODAY, allowPast: false });
    const one = validateEntered({ ...base, to: '' }, { today: TODAY, allowPast: false });

    expect(five).toMatchObject({
      ok: true,
      value: {
        dates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'],
      },
    });
    expect(one).toMatchObject({ ok: true, value: { dates: ['2026-12-14'] } });
  });

  it('連絡を受けた日時は、欠席・遅刻のときだけ受け取る', () => {
    const contactedAt = '2026-12-04T10:00:00+09:00';
    const notice = validateEntered({ ...base, contactedAt }, { today: TODAY, allowPast: false });
    const koma = validateEntered(
      { ...base, kind: 'koma4', contactedAt },
      { today: TODAY, allowPast: false },
    );

    expect(notice).toMatchObject({ ok: true, value: { contactedAt: new Date(contactedAt) } });
    expect(koma).toMatchObject({ ok: true, value: { contactedAt: null } });
  });

  it('部員・日付・期間・内容・過ぎた日を確かめる', () => {
    const check = (input: object, allowPast = false) =>
      validateEntered({ ...base, ...input }, { today: TODAY, allowPast });

    expect(check({ memberId: '' }).ok).toBe(false);
    expect(check({ from: '' }).ok).toBe(false);
    expect(check({ from: '2026-12-18', to: '2026-12-14' }).ok).toBe(false);
    expect(check({ to: '2027-06-01' }).ok).toBe(false);
    expect(check({ kind: 'day_off' }).ok).toBe(false);
    expect(check({ from: '2026-12-01', to: '2026-12-02' }).ok).toBe(false);
    expect(check({ from: '2026-12-01', to: '2026-12-02' }, true).ok).toBe(true);
  });

  it('同じ人・内容・理由・入れた人で日が続くものだけ、1つの期間にまとめる', () => {
    const entry = (id: string, date: string, over: Partial<EnteredEntry> = {}): EnteredEntry => ({
      id,
      date,
      memberId: 'm1',
      kind: 'absent_notice',
      memo: '教育実習',
      enteredBy: 'captain',
      ...over,
    });
    const ranges = groupEntered([
      entry('a', '2026-12-15'),
      entry('b', '2026-12-14'),
      entry('c', '2026-12-16'),
      entry('d', '2026-12-18'),
      entry('e', '2026-12-15', { enteredBy: 'vice' }),
    ]);

    expect(
      ranges.map((range) => [range.from, range.to, range.ids.length, range.enteredBy]),
    ).toEqual([
      ['2026-12-14', '2026-12-16', 3, 'captain'],
      ['2026-12-15', '2026-12-15', 1, 'vice'],
      ['2026-12-18', '2026-12-18', 1, 'captain'],
    ]);
  });

  it('前に入れた部員ごとの休みは「公欠」と出す', () => {
    expect(enteredLabel('day_off')).toBe('公欠');
    expect(enteredLabel('absent_notice')).toBe('欠席');
    expect(enteredLabel('koma4')).toBe('4コマあり');
  });
});
