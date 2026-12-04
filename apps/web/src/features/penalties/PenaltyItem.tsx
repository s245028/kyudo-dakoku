import { ownPenaltyRefusal } from '@kyudo/core';
import { shortDate } from '../../lib/format.ts';
import { doublesTomorrow, type CountedPenalty } from '../../lib/home.ts';
import type { PenaltyOperations, PenaltyViewer } from './operations.ts';
import { PenaltyMenu } from './PenaltyMenu.tsx';
import { TaskItem } from './TaskItem.tsx';

/** 人のカードの中の、罰1件 */
export function PenaltyItem({
  penalty,
  viewer,
  operations,
  onAssign,
}: {
  penalty: CountedPenalty;
  viewer: PenaltyViewer;
  operations: PenaltyOperations;
  /** まだ決まっていないやることを、まとめて決める画面を開く */
  onAssign: () => void;
}) {
  const refusal = ownPenaltyRefusal({
    actorId: viewer.memberId,
    actorIsAdmin: viewer.admin,
    ownerId: penalty.memberId,
  });
  /** つけ間違いの取り消し。自分の罰や、1個でも消化した罰はできない */
  const cancellable = !refusal && penalty.paid === 0;
  return (
    <li className="penalty-item">
      <div className="penalty-item-head">
        <span className="penalty-date">{shortDate(penalty.date)}</span>
        <p className="penalty-item-reason">
          <strong>{penalty.reason}</strong>
          {penalty.memo && <small>（{penalty.memo}）</small>}
        </p>
        <b className="penalty-item-count">{penalty.remaining}個</b>
        {cancellable ? (
          <PenaltyMenu penaltyId={penalty.id} operations={operations} />
        ) : (
          <span className="penalty-menu" />
        )}
      </div>
      <div className="penalty-item-body">
        <p className="penalty-item-days" data-urgent={doublesTomorrow(penalty)}>
          {doublesTomorrow(penalty)
            ? '⚠ 明日、残りが2倍'
            : `あと${penalty.daysToDouble}日で、残りが2倍`}
          {penalty.countedFrom && (
            <span className="penalty-counted">（{shortDate(penalty.countedFrom)}から数える）</span>
          )}
        </p>
        {penalty.openTasks.map((task) => (
          <TaskItem key={task.id} task={task} operations={operations} completable={!refusal} />
        ))}
        {penalty.unassigned > 0 && (
          <button type="button" className="task-assign" onClick={onAssign}>
            ＋ やることを決める（あと{penalty.unassigned}個）
          </button>
        )}
        {penalty.paid > 0 && <p className="penalty-paid">{penalty.paid}個 消化済み</p>}
      </div>
    </li>
  );
}
