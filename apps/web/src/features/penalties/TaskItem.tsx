import { cleanTaskContent, TASK_CONTENT_MAX_LENGTH, type PenaltyTask } from '@kyudo/core';
import { useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import type { PenaltyOperations } from './operations.ts';

/**
 * 決まったやること。文字を押すとその場で書き換えられる（`edit-task`）。
 * 消化は2回押しで確定する。自分の罰は、管理者でなければ消化できない
 */
export function TaskItem({
  task,
  operations,
  completable,
}: {
  task: PenaltyTask;
  operations: PenaltyOperations;
  completable: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  /** 消化を送った。一覧から消えるまでの間、チェックを出す */
  const [done, setDone] = useState(false);
  const { sending, run } = operations;

  if (draft !== null) {
    return (
      <form
        className="task task-editing"
        onSubmit={(event) => {
          event.preventDefault();
          const content = cleanTaskContent(draft);
          if (!content) return;
          void run('edit-task', { taskId: task.id, content }).then((ok) => ok && setDraft(null));
        }}
      >
        <input
          aria-label="やることの内容"
          value={draft}
          maxLength={TASK_CONTENT_MAX_LENGTH}
          list="task-suggestions"
          required
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
        />
        <span className="task-edit-actions">
          <button type="button" className="small secondary" onClick={() => setDraft(null)}>
            やめる
          </button>
          <button type="submit" className="small" disabled={sending}>
            保存
          </button>
        </span>
      </form>
    );
  }
  return (
    <div className="task">
      {done && (
        <span className="task-check jump" aria-hidden="true">
          ✓
        </span>
      )}
      <button
        type="button"
        className="task-content task-edit"
        aria-label={`${task.content}を変える`}
        onClick={() => setDraft(task.content)}
      >
        {task.content}
        <span aria-hidden="true"> ✎</span>
      </button>
      {completable ? (
        <ConfirmButton
          label="✓ 消化"
          className="small task-done"
          disabled={sending}
          onConfirm={() => {
            setDone(true);
            void run('complete-task', { taskId: task.id }).then((ok) => !ok && setDone(false));
          }}
        />
      ) : (
        <small className="task-other">ほかの副務が消化</small>
      )}
    </div>
  );
}
