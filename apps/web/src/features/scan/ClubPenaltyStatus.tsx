import { isJudgedDate, penaltyFreeStreak, type PenaltyFreeDay } from '@kyudo/core';
import { useEffect } from 'react';
import { callFunction } from '../../lib/api.ts';
import { countPenalties, penaltyHolders, type Penalty } from '../../lib/home.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { JudgeStartNotice } from '../admin/JudgeStartNotice.tsx';
import { CountUp } from '../../components/CountUp.tsx';

const loadClubPenalties = async () => {
  const [board, freeDays] = await Promise.all([
    callFunction<Penalty[]>('penalty_board'),
    callFunction<PenaltyFreeDay[]>('penalty_free_days'),
  ]);
  return { board, freeDays };
};

/**
 * 部全体の罰の様子。罰がある人がいれば名前と数を、いなければ罰ゼロが何日続いているかを出す。
 * 読み込めないときは何も出さない（打刻の邪魔をしない）
 */
export function ClubPenaltyStatus({
  viewerId,
  today,
  doublingDays,
  judgeStartDate,
  onShowPenalties,
}: {
  viewerId: string;
  today: string;
  doublingDays: number;
  /** 出欠の判定を始める日。空か先なら、罰ゼロの日数の代わりに知らせる */
  judgeStartDate: string | null;
  onShowPenalties: () => void;
}) {
  const { data, reload } = useRemote(loadClubPenalties);

  // 打刻があったときと、画面に戻ってきたときに読み直す
  const changes = useChanges('presence');
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);

  if (!data) return null;
  const holders = penaltyHolders(countPenalties(data.board, today, doublingDays));

  if (holders.length === 0 && !isJudgedDate(today, judgeStartDate)) {
    return <JudgeStartNotice judgeStartDate={judgeStartDate} />;
  }

  if (holders.length === 0) {
    const streak = penaltyFreeStreak({ days: data.freeDays, today, freeNow: true });
    return (
      <div className="club-penalty-free">
        <p>
          <small>部全体で</small>
          <strong>
            罰ゼロ <CountUp value={streak.current} />
            日目
          </strong>
        </p>
        <p className="club-penalty-best">
          これまでの最長
          <br />
          <CountUp value={streak.best} />日
        </p>
      </div>
    );
  }

  return (
    <div className="club-penalty-holders">
      <button type="button" className="club-penalty-link" onClick={onShowPenalties}>
        <span>いま罰がある人</span>
        <span>罰タブ ›</span>
      </button>
      <ul>
        {holders.map((holder) => (
          <li
            key={holder.memberId}
            className={holder.memberId === viewerId ? 'club-penalty-mine' : undefined}
          >
            {holder.name}
            <strong aria-label={`罰${holder.remaining}個`}>{holder.remaining}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
