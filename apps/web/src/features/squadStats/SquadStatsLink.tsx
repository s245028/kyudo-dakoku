import { isAnnounced, trainingPeriod } from '@kyudo/core';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { SlideScreen } from '../../components/SlideScreen.tsx';
import { loadSelections } from '../../lib/clubTachiQueries.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { SquadStatsScreen } from './SquadStatsScreen.tsx';

/** 打刻画面の「強練のまとめ ›」。強練の期間（メンバーを公開したあと）だけ出す。部員全員が見られる */
export function SquadStatsLink({ today }: { today: string }) {
  const { data } = useRemote(useCallback(() => loadSelections(), []));
  const [open, setOpen] = useState(false);
  const inPeriod = (data ?? []).some((selection) => {
    const period = trainingPeriod(selection);
    return (
      period !== null && isAnnounced(selection, today) && period.from <= today && today <= period.to
    );
  });
  if (!inPeriod && !open) return null;
  return (
    <>
      <button type="button" className="squad-stats-link" onClick={() => setOpen(true)}>
        <span>強練のまとめ</span>
        <span>›</span>
      </button>
      {createPortal(
        <SlideScreen open={open}>
          <SquadStatsScreen today={today} onClose={() => setOpen(false)} />
        </SlideScreen>,
        document.body,
      )}
    </>
  );
}
