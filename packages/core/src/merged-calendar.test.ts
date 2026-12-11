import { describe, expect, it } from 'vitest';
import type { ClubDay, ClubItem } from './club-calendar.ts';
import {
  clubMarksOf,
  eventTagOf,
  MAX_CLUB_DOTS,
  monthWeeks,
  nextTournament,
  periodBands,
  periodsOf,
  selectionDayRecord,
  selectionsForGender,
  spanRun,
  trainingProgress,
} from './merged-calendar.ts';
import type { ClubRound, Selection } from './selection.ts';

const item = (kind: ClubItem['kind'], label: string): ClubItem => ({
  kind,
  label,
  span: 'single',
  ids: [],
  readOnly: false,
});
const day = (...items: ClubItem[]): ClubDay => ({ date: '2026-12-05', items });

const selection = (change: Partial<Selection> = {}): Selection => ({
  id: 's1',
  groupId: 'g1',
  groupName: '県大会',
  name: '男子選考',
  gender: 'male',
  from: '2026-12-01',
  to: '2026-12-12',
  countShots: 8,
  requiredShots: 4,
  places: 5,
  includeCompleted: false,
  supplementUntil: '2026-12-13',
  memo: '',
  tournaments: [{ name: '県大会', from: '2026-12-20', to: '2026-12-20' }],
  trainingFrom: '2026-12-14',
  starters: 5,
  announceOn: null,
  members: [
    { memberId: 'me', name: '私', gender: 'male', reason: null, hasReason: false, selected: false },
  ],
  ...change,
});

const round = (date: string, round: number, shots: (0 | 1)[]): ClubRound => ({
  date,
  part: 'whole',
  tachi: 1,
  round,
  supplemental: false,
  archers: [
    {
      memberId: 'me',
      name: '私',
      position: '大前',
      shots: shots as unknown as ClubRound['archers'][number]['shots'],
    },
  ],
});

describe('spanRun', () => {
  it('1日だけの札は、そのまま1つ', () => {
    expect(spanRun(2, 'single', () => null)).toEqual({
      head: true,
      length: 1,
      openLeft: false,
      openRight: false,
    });
  });

  it('始まりの日から、同じ週の終わりの日までを1本につなぐ', () => {
    const later = (k: number) => (k === 1 ? 'middle' : k === 2 ? 'end' : null);
    expect(spanRun(3, 'start', later)).toEqual({
      head: true,
      length: 3,
      openLeft: false,
      openRight: false,
    });
  });

  it('週をまたぐときは、週の最後の日で切れ、右が開く。次の週の最初の日が先頭になる', () => {
    expect(spanRun(5, 'start', () => 'middle')).toEqual({
      head: true,
      length: 2,
      openLeft: false,
      openRight: true,
    });
    expect(spanRun(0, 'middle', (k) => (k === 1 ? 'end' : null))).toEqual({
      head: true,
      length: 2,
      openLeft: true,
      openRight: false,
    });
  });

  it('週の途中の続きの日は、先頭ではない（札を出さない）', () => {
    expect(spanRun(2, 'middle', () => 'end').head).toBe(false);
  });
});

describe('clubMarksOf', () => {
  it('行事・自分の強練・休みを点に、大会は札にする。休講・補講と期間は出さない', () => {
    const marks = clubMarksOf(
      day(
        item('koma', '休講'),
        item('training', '強練期間'),
        item('tournament', '県大会'),
        item('rest', '休み'),
        item('event', '例会'),
        item('squad', '男子強練'),
      ),
      new Set(['男子強練']),
    );
    expect(marks.tournament).toBe('県大会');
    expect(marks.tournamentSpan).toBe('single');
    expect(marks.dots.map((dot) => dot.kind)).toEqual(['event', 'squad', 'rest']);
  });

  it('部活なしの行事・大会の日は、休みと同じ点も出す（名前の札はそのまま）', () => {
    const marks = clubMarksOf(
      day(
        { ...item('tournament', '県大会'), clubOff: true },
        { ...item('event', '食事会'), clubOff: true },
      ),
      new Set(),
    );
    expect(marks.tournament).toBe('県大会');
    expect(marks.dots.map((dot) => dot.kind)).toEqual(['event', 'rest', 'rest']);
  });

  it('行事の名前を、日の中の並びで持つ（マスの札に使う）', () => {
    const marks = clubMarksOf(
      day(item('event', '大掃除'), item('rest', '休み'), item('event', '例会')),
      new Set(),
    );
    expect(marks.eventNames).toEqual(['大掃除', '例会']);
    expect(clubMarksOf(day(item('rest', '休み')), new Set()).eventNames).toEqual([]);
  });

  it('自分の入らない強練は出さない', () => {
    const marks = clubMarksOf(day(item('squad', '女子強練')), new Set(['男子強練']));
    expect(marks.dots).toEqual([]);
  });

  it('点は最大3つ', () => {
    const marks = clubMarksOf(
      day(item('event', 'a'), item('event', 'b'), item('event', 'c'), item('rest', 'd')),
      new Set(),
    );
    expect(marks.dots).toHaveLength(MAX_CLUB_DOTS);
  });
});

describe('selectionsForGender', () => {
  it('本人の性別か、男女どちらも対象の選考だけ', () => {
    const list = [
      selection(),
      selection({ id: 'f', gender: 'female' }),
      selection({ id: 'b', gender: 'both' }),
    ];
    expect(selectionsForGender(list, 'male').map((value) => value.id)).toEqual(['s1', 'b']);
  });
});

describe('monthWeeks', () => {
  it('月曜はじまりで、月の前後は null', () => {
    const weeks = monthWeeks('2026-12', 'monday');
    expect(weeks[0]).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks.at(-1)?.slice(0, 4)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ]);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });
});

describe('periodBands', () => {
  it('選考期間は始まりの週に名前と日付、続く週は名前だけ。週をまたぐ端は開ける', () => {
    const weeks = periodBands('2026-12', 'monday', [selection()]);
    const first = weeks[0]!.bands[0]!;
    expect(first).toMatchObject({
      kind: 'selection',
      startCol: 1,
      endCol: 6,
      openLeft: false,
      openRight: true,
      startsHere: true,
    });
    const last = weeks[1]!.bands.find((band) => band.kind === 'selection')!;
    expect(last).toMatchObject({
      startCol: 0,
      endCol: 5,
      openLeft: true,
      openRight: false,
      startsHere: false,
    });
  });

  it('強練期間の帯は、期間の週に出る', () => {
    const weeks = periodBands('2026-12', 'monday', [selection()]);
    const training = weeks[2]!.bands.find((band) => band.kind === 'training')!;
    expect(training).toMatchObject({ name: '強練期間', startCol: 0, endCol: 5, startsHere: true });
  });

  it('同じ期間の選考（男子と両方）は1本にまとめる', () => {
    expect(periodsOf([selection(), selection({ id: 'b', gender: 'both' })])).toHaveLength(2);
  });

  it('重なる帯は最大2本、超えた分は more に数える', () => {
    const many = [
      selection({ id: 'a', from: '2026-12-01', to: '2026-12-05' }),
      selection({ id: 'b', from: '2026-12-02', to: '2026-12-05' }),
      selection({ id: 'c', from: '2026-12-03', to: '2026-12-05' }),
    ];
    const week = periodBands('2026-12', 'monday', many)[0]!;
    expect(week.bands).toHaveLength(2);
    expect(week.more).toBeGreaterThan(0);
  });

  it('期間のない週は空', () => {
    expect(periodBands('2026-12', 'monday', [selection()])[4]).toEqual({ bands: [], more: 0 });
  });
});

describe('trainingProgress', () => {
  const period = { from: '2026-12-14', to: '2026-12-20' };
  it('期間の前は、始まるまでの日数', () => {
    expect(trainingProgress(period, '2026-12-09')).toMatchObject({ phase: 'before', daysUntil: 5 });
  });
  it('期間中は、何日目か', () => {
    expect(trainingProgress(period, '2026-12-16')).toMatchObject({
      phase: 'during',
      day: 3,
      total: 7,
    });
  });
  it('期間のあとは done', () => {
    expect(trainingProgress(period, '2026-12-21').phase).toBe('done');
  });
});

describe('nextTournament', () => {
  it('今日以降でいちばん近い大会を、あと何日かと一緒に返す', () => {
    const result = nextTournament(
      [
        selection({
          tournaments: [
            { name: '前の大会', from: '2026-11-01', to: '2026-11-01' },
            { name: '県大会', from: '2026-12-20', to: '2026-12-21' },
          ],
        }),
      ],
      '2026-12-09',
    );
    expect(result).toMatchObject({ name: '県大会', daysLeft: 11, state: 'before' });
    expect(result?.training).toMatchObject({ phase: 'before', daysUntil: 5 });
  });

  it('大会の期間中は「当日」で、強練期間は満タン側（終わり）', () => {
    const result = nextTournament([selection()], '2026-12-20');
    expect(result).toMatchObject({ daysLeft: 0, state: 'today' });
  });

  it('大会がなければ null。強練期間が決まっていなければ線なし', () => {
    expect(nextTournament([selection({ tournaments: [] })], '2026-12-09')).toBeNull();
    expect(nextTournament([selection({ trainingFrom: null })], '2026-12-09')?.training).toBeNull();
  });
});

describe('selectionDayRecord', () => {
  const rounds = [
    round('2026-12-02', 1, [1, 1, 0, 1]),
    round('2026-12-03', 1, [1, 0, 0, 0]),
    round('2026-12-03', 2, [1, 1, 1, 1]),
  ];
  it('その日の分と、その日までの累計を返す（数える射数まで）', () => {
    const record = selectionDayRecord(selection(), 'me', rounds, '2026-12-03', '2026-12-09');
    // 12/2: 4射3中、12/3 の1回目: 4射1中 → ここで数える8射に届く
    expect(record).toMatchObject({
      dayShots: 4,
      dayHits: 1,
      totalShots: 8,
      totalHits: 4,
      countShots: 8,
      remainingShots: 0,
    });
  });

  it('前の日までは、その日の分が 0', () => {
    const record = selectionDayRecord(selection(), 'me', rounds, '2026-12-02', '2026-12-09');
    expect(record).toMatchObject({ dayShots: 4, dayHits: 3, totalShots: 4, remainingShots: 4 });
  });

  it('期間の外・まだ終わっていない日・選考に入っていない人は null', () => {
    expect(selectionDayRecord(selection(), 'me', rounds, '2026-12-13', '2026-12-20')).toBeNull();
    expect(selectionDayRecord(selection(), 'me', rounds, '2026-12-10', '2026-12-09')).toBeNull();
    expect(selectionDayRecord(selection(), 'other', rounds, '2026-12-03', '2026-12-09')).toBeNull();
  });
});

describe('eventTagOf（マスの行事の札）', () => {
  it('予定がなければ null', () => {
    expect(eventTagOf([])).toBeNull();
  });

  it('1つ目の名前の頭3文字を出す。ほかの予定があれば、件数を付けて名前は2文字にする', () => {
    expect(eventTagOf(['大掃除'])).toEqual({ text: '大掃除', more: 0 });
    expect(eventTagOf(['新入生歓迎会'])).toEqual({ text: '新入生', more: 0 });
    expect(eventTagOf(['新入生歓迎会', '例会'])).toEqual({ text: '新入', more: 1 });
  });

  it('名前が空なら「予定」と出す', () => {
    expect(eventTagOf([' '])).toEqual({ text: '予定', more: 0 });
  });
});
