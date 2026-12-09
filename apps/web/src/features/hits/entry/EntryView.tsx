import { addDays } from '@kyudo/core';
import { useState } from 'react';
import { FaceArrows, FaceTitle } from '../../../components/FaceNav.tsx';
import { SwipePager } from '../../../components/SwipePager.tsx';
import { dayNumber } from '../../../lib/faceOrder.ts';
import { dateWithWeekday } from '../../../lib/format.ts';
import { DayEditor } from './DayEditor.tsx';

/** 自分の記録を、日を選んで入れる。日付の文字は面と一緒に動き、矢印は動かさない。隣の日は、見るだけの同じ形で見える */
export function EntryView({
  memberId,
  startDate,
  today,
  changes,
}: {
  memberId: string;
  startDate: string;
  today: string;
  changes: number;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  // 日付を選んでいなければ、日が変わると今日になる
  const date = chosen ?? today;
  const move = (days: number) => {
    const next = addDays(date, days);
    setChosen(next === today ? null : next);
  };

  return (
    <SwipePager
      className="face-top"
      index={dayNumber(date)}
      canPrev={date > startDate}
      canNext={date < today}
      onStep={(step) => move(step)}
      overlay={
        <FaceArrows
          boxed
          prevLabel="前の日"
          nextLabel="次の日"
          canPrev={date > startDate}
          canNext={date < today}
          onPrev={() => move(-1)}
          onNext={() => move(1)}
        />
      }
      renderFace={(offset) => {
        const shown = addDays(date, offset);
        return (
          <>
            <FaceTitle>
              {dateWithWeekday(shown)}
              {shown === today && ' 今日'}
            </FaceTitle>
            <DayEditor
              key={shown}
              memberId={memberId}
              date={shown}
              own
              changes={changes}
              preview={offset !== 0}
            />
          </>
        );
      }}
    />
  );
}
