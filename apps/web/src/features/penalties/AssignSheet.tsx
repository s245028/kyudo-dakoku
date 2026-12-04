import { cleanTaskContent, TASK_CONTENT_MAX_LENGTH } from '@kyudo/core';
import { useState, type FormEvent } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { shortDate } from '../../lib/format.ts';
import type { CountedPenalty } from '../../lib/home.ts';
import type { PenaltyOperations } from './operations.ts';

/** 決まっていないやることを、まとめて決める（下から出る画面）。`assign-task` を個数ぶん順に呼ぶ */
export function AssignSheet({
  penalty,
  suggestions,
  operations,
  onClose,
}: {
  /** 開いているとき、決める罰。閉じているときは null */
  penalty: CountedPenalty | null;
  suggestions: string[];
  operations: PenaltyOperations;
  onClose: () => void;
}) {
  return (
    <Sheet open={penalty !== null} label="やることを決める" onClose={onClose}>
      {penalty && (
        <AssignForm
          // 罰が変わったら、入力を作り直す
          key={penalty.id}
          penalty={penalty}
          suggestions={suggestions}
          operations={operations}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function AssignForm({
  penalty,
  suggestions,
  operations,
  onClose,
}: {
  penalty: CountedPenalty;
  suggestions: string[];
  operations: PenaltyOperations;
  onClose: () => void;
}) {
  const count = penalty.unassigned;
  const [values, setValues] = useState<string[]>([]);
  const [same, setSame] = useState(false);
  const [error, setError] = useState('');
  const fields = same ? 1 : count;
  const valueAt = (index: number) => (same ? (values[0] ?? '') : (values[index] ?? ''));

  const setAt = (index: number, text: string) =>
    setValues(Array.from({ length: count }, (_, i) => (i === index ? text : (values[i] ?? ''))));

  /** よく使うやることを、空いているいちばん上の欄に入れる。全部埋まっていれば、最後の欄を置き換える */
  const pick = (content: string) => {
    const empty = Array.from({ length: fields }, (_, i) => i).find((i) => !valueAt(i));
    setAt(empty ?? fields - 1, content);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const contents = Array.from({ length: count }, (_, i) =>
      cleanTaskContent(same ? (values[0] ?? '') : (values[i] ?? '')),
    );
    if (contents.some((content) => !content)) {
      setError('やることをすべて入力してください。');
      return;
    }
    setError('');
    let done = 0;
    for (const content of contents) {
      const ok = await operations.run('assign-task', { penaltyId: penalty.id, content });
      if (!ok) break;
      done += 1;
    }
    if (done === count) onClose();
    else {
      // 決まった分は一覧に反映済み。残りの欄だけ、入力を残す
      setValues(contents.slice(done));
      setError('途中で止まりました。決まった分は反映されています。');
    }
  }

  return (
    <form className="assign" onSubmit={(event) => void submit(event)}>
      <h3 className="sheet-title">
        {penalty.name}・{shortDate(penalty.date)} {penalty.reason}
      </h3>
      <p className="sheet-subtitle">決まっていない罰 {count}個のやることを決めます</p>
      {suggestions.length > 0 && (
        <>
          <h4 className="assign-label">よく使うやること</h4>
          <div className="assign-chips">
            {suggestions.map((content) => (
              <button
                key={content}
                type="button"
                className="assign-chip"
                onClick={() => pick(content)}
              >
                {content}
              </button>
            ))}
          </div>
        </>
      )}
      {count > 1 && (
        <label className="check assign-same">
          <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
          {count}個とも同じにする
        </label>
      )}
      {Array.from({ length: fields }, (_, index) => (
        <label key={index} className="assign-field">
          <span>{same ? 'やること' : `${index + 1}個目`}</span>
          <input
            value={valueAt(index)}
            maxLength={TASK_CONTENT_MAX_LENGTH}
            placeholder="例：道場の掃除"
            onChange={(event) => setAt(index, event.target.value)}
          />
        </label>
      ))}
      <p className="form-error" role="alert">
        {error}
      </p>
      <button type="submit" disabled={operations.sending}>
        {count === 1 ? '決める' : `${count}個まとめて決める`}
      </button>
    </form>
  );
}
