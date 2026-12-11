import { describe, expect, it } from 'vitest';
import {
  buildClubMonth,
  checkSquadAdditions,
  datesOnWeekday,
  groupConsecutive,
  squadSeries,
  type StoredClubEvent,
} from './club-calendar.ts';
import type { ScheduleEntry } from './schedule.ts';

const rest = (id: string, date: string): ScheduleEntry => ({
  id,
  date,
  memberId: null,
  kind: 'day_off',
  memo: '',
});
const event = (
  id: string,
  date: string,
  squad: 'male' | 'female' | 'both' | null,
  title = '例会',
) =>
  ({
    id,
    date,
    event: {
      title,
      deadline: '13:00',
      startTime: '13:30',
      endTime: null,
      shots: null,
      memo: '',
      squad,
    },
  }) satisfies StoredClubEvent;

describe('部の予定の月', () => {
  const entries = [rest('a', '2026-12-28'), rest('b', '2026-12-29'), rest('c', '2026-12-30')];

  it('続く休みは1本の帯になり、始まり・途中・終わりが分かる', () => {
    const month = buildClubMonth({ month: '2026-12', entries, events: [], selections: [] });
    const spans = ['28', '29', '30'].map(
      (day) => month.find((d) => d.date === `2026-12-${day}`)!.items[0]!.span,
    );
    expect(spans).toEqual(['start', 'middle', 'end']);
    expect(month.find((d) => d.date === '2026-12-28')!.items[0]!.ids).toEqual(['a', 'b', 'c']);
  });

  it('行事と強練は別の種類で出る。強練は対象の名前', () => {
    const month = buildClubMonth({
      month: '2026-12',
      entries: [],
      events: [event('e1', '2026-12-19', null, '年末大射会'), event('e2', '2026-12-19', 'male')],
      selections: [],
    });
    expect(month.find((d) => d.date === '2026-12-19')!.items.map((i) => [i.kind, i.label])).toEqual(
      [
        ['event', '年末大射会'],
        ['squad', '男子強練'],
      ],
    );
  });

  it('選考の大会の日と強練の期間は、見るだけの帯で出る。同じ大会は二重に出さない', () => {
    const selection = {
      tournaments: [{ name: '選手権', from: '2026-12-12', to: '2026-12-13' }],
      trainingFrom: '2026-12-08',
      starters: 6,
    };
    const month = buildClubMonth({
      month: '2026-12',
      entries: [],
      events: [],
      selections: [selection, selection],
    });
    const day = month.find((d) => d.date === '2026-12-12')!;
    // 強練の期間は、大会の初日の前日（12/11）まで。大会の日は大会だけ
    expect(day.items.map((i) => [i.kind, i.readOnly])).toEqual([['tournament', true]]);
    expect(
      month.find((d) => d.date === '2026-12-11')!.items.map((i) => [i.kind, i.readOnly]),
    ).toEqual([['training', true]]);
    expect(month.find((d) => d.date === '2026-12-07')!.items).toEqual([]);
  });
});

describe('日の選び方', () => {
  it('続く日を1つの期間にまとめる', () => {
    expect(groupConsecutive(['2026-12-10', '2026-12-08', '2026-12-09', '2026-12-20'])).toEqual([
      { from: '2026-12-08', to: '2026-12-10' },
      { from: '2026-12-20', to: '2026-12-20' },
    ]);
  });

  it('毎週日曜を集める', () => {
    expect(datesOnWeekday('2026-12-01', '2026-12-31', 0)).toEqual([
      '2026-12-06',
      '2026-12-13',
      '2026-12-20',
      '2026-12-27',
    ]);
  });
});

describe('強練を足す前の確認', () => {
  const events = [event('e1', '2026-12-19', null, '月例会'), event('e2', '2026-12-20', 'male')];
  const entries = [rest('r1', '2026-12-28')];

  it('同じ対象の強練がある日は足せない。別の対象は足せる', () => {
    const dates = ['2026-12-20'];
    expect(checkSquadAdditions({ dates, scope: 'male', events, entries }).blocked).toEqual(dates);
    expect(checkSquadAdditions({ dates, scope: 'female', events, entries }).blocked).toEqual([]);
  });

  it('全員の行事がある日と、全員が休みの日は、足せるが知らせる', () => {
    const result = checkSquadAdditions({
      dates: ['2026-12-19', '2026-12-28', '2026-12-29'],
      scope: 'male',
      events,
      entries,
    });
    expect(result).toEqual({
      blocked: [],
      withEvent: [{ date: '2026-12-19', title: '月例会' }],
      onRest: ['2026-12-28'],
    });
  });
});

describe('これ以降すべて', () => {
  const at = (id: string, date: string, startTime = '13:30') => {
    const stored = event(id, date, 'male');
    return { ...stored, event: { ...stored.event, startTime } };
  };
  const list = [
    at('a', '2026-12-06'),
    at('b', '2026-12-13'),
    at('c', '2026-12-20', '14:00'),
    at('d', '2026-12-27'),
    at('e', '2026-12-14'),
    { ...event('f', '2026-12-20', 'female') },
  ];

  it('同じ対象・同じ曜日・同じ時間の、その日以降だけ集める（時間を変えた日と別の対象は含めない）', () => {
    expect(squadSeries(list, list[1]!).map((entry) => entry.id)).toEqual(['b', 'd']);
    expect(squadSeries(list, list[0]!).map((entry) => entry.id)).toEqual(['a', 'b', 'd']);
  });

  it('全員の行事は、その1件だけ', () => {
    const plain = event('x', '2026-12-19', null);
    expect(squadSeries([plain], plain)).toEqual([plain]);
  });
});
