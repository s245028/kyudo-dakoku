import { useMemo } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { buildHistoryEntries } from '../../lib/penaltyHistory.ts';
import { loadPenaltyRows, loadTaskRows } from '../../lib/penaltyQueries.ts';
import { loadDirectory } from '../../lib/queries.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { HistoryList } from './HistoryList.tsx';
import { PersonHistory } from './PersonHistory.tsx';

/** 画面の外の履歴を開く先。`focusId` はその人の画面で開いておく罰 */
export type HistoryTarget = { memberId: string; focusId: string | null };

async function loadRows() {
  const [penalties, tasks, people] = await Promise.all([
    loadPenaltyRows(),
    loadTaskRows(),
    loadDirectory(),
  ]);
  return { penalties, tasks, people };
}

/**
 * 罰の履歴（終わった罰も含む）。初めて開いたときに1回だけ読み、しぼり込みは手元で行う。
 * 見るだけで、操作は「いま残っている」側で行う
 */
export function PenaltyHistory({
  today,
  doublingDays,
  person,
  onOpenPerson,
  onBack,
}: {
  today: string;
  doublingDays: number;
  /** 1人の画面を開いているとき */
  person: HistoryTarget | null;
  onOpenPerson: (target: HistoryTarget) => void;
  onBack: () => void;
}) {
  const { data, error } = useRemote(loadRows);
  const entries = useMemo(
    () => data && buildHistoryEntries({ ...data, today, doublingDays }),
    [data, today, doublingDays],
  );

  return (
    <>
      <p className="form-error" role="alert">
        {error}
      </p>
      {!entries && !error && <Skeleton shape="rows" />}
      {entries && person && (
        <PersonHistory
          // 別の人・別の罰に切り替えたら、開閉の状態を作り直す
          key={`${person.memberId}:${person.focusId ?? ''}`}
          entries={entries}
          memberId={person.memberId}
          focusId={person.focusId}
          today={today}
          onBack={onBack}
        />
      )}
      {entries && (
        // 1人の画面を開いている間も、一覧のしぼり込みは残す
        <div hidden={person !== null}>
          <HistoryList
            entries={entries}
            today={today}
            onOpen={(entry) => onOpenPerson({ memberId: entry.memberId, focusId: entry.id })}
          />
        </div>
      )}
    </>
  );
}
