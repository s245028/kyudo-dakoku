import {
  formatHitRate,
  HIT_CATEGORY_LABELS,
  sumTallies,
  type HitCategory,
  type HitRecord,
  type HitTally,
} from '@kyudo/core';
import { useCallback } from 'react';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { dateWithWeekday } from '../../../lib/format.ts';
import { loadHitRecords } from '../../../lib/hitQueries.ts';
import { usePrefetched } from '../../../lib/prefetch.ts';
import { CARD_ORDER } from './hitOrder.ts';

const talliesOf = (records: readonly HitRecord[]) =>
  Object.fromEntries(
    CARD_ORDER.map((category): [HitCategory, HitTally] => {
      const record = records.find((entry) => entry.category === category);
      return [category, record ?? { shots: 0, hits: 0 }];
    }),
  ) as Record<HitCategory, HitTally>;

const figures = (tally: HitTally) =>
  tally.shots ? `${tally.hits}/${tally.shots}（${formatHitRate(tally)}）` : '―';

/**
 * スワイプで隣に見える日の、記録の見るだけの版。入力欄は描かない（保存や自動保存が二重に動かないように）。
 * 記録は、隣の日を見る前から裏で読んでおく
 */
export function DayPreview({ memberId, date }: { memberId: string; date: string }) {
  const { data } = usePrefetched<HitRecord[]>(
    `hits|${memberId}|${date}`,
    useCallback(() => loadHitRecords(memberId, date), [memberId, date]),
  );
  return (
    <div className="day-preview" aria-hidden="true">
      <h3 className="cal-face-title">{dateWithWeekday(date)}</h3>
      {data ? (
        <dl className="day-preview-list">
          <div>
            <dt>合計</dt>
            <dd>{figures(sumTallies(Object.values(talliesOf(data))))}</dd>
          </div>
          {CARD_ORDER.map((category) => (
            <div key={category}>
              <dt>{HIT_CATEGORY_LABELS[category]}</dt>
              <dd>{figures(talliesOf(data)[category])}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Skeleton shape="blocks" />
      )}
    </div>
  );
}
