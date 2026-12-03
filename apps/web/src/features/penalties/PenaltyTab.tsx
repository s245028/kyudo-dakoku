import { callFunction } from '../../lib/api.ts';
import { countPenalties, oldestFirst, type CountedPenalty, type Penalty } from '../../lib/home.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { MyPenalties } from './MyPenalties.tsx';
import { PenaltyDateList } from './PenaltyDateList.tsx';
import type { PenaltyViewer } from './PenaltyList.tsx';

const loadBoard = () => callFunction<Penalty[]>('penalty_board');

type PenaltyTabProps = {
  viewer: PenaltyViewer;
  /** 自分の罰。部員でなければ null */
  mine: CountedPenalty[] | null;
  today: string;
  doublingDays: number;
  /** 罰を扱える人（副務と管理者）が、操作の画面を開く */
  onManage?: (() => void) | undefined;
};

/** 自分の罰の中身と、全員の残っている罰（日付・名前・理由・数だけ。古い順）を見る */
export function PenaltyTab({ viewer, mine, today, doublingDays, onManage }: PenaltyTabProps) {
  const board = useRemote(loadBoard);
  const penalties = board.data && oldestFirst(countPenalties(board.data, today, doublingDays));

  return (
    <>
      {mine && <MyPenalties penalties={mine} />}
      {onManage && (
        <button type="button" className="secondary" onClick={onManage}>
          罰の管理を開く（つける・割り当てる・消化する）
        </button>
      )}
      <p className="form-error" role="alert">
        {board.error}
      </p>
      <PenaltyDateList penalties={penalties} viewerId={viewer.memberId} />
    </>
  );
}
