import { useState } from 'react';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

const NAME_MAX = 40;

/** 置き場所・棚の1行。名前を変える／消す（中が空のときだけ消せる。消す前にその場で確かめる） */
export function LayoutRow({
  kind,
  id,
  name,
  detail,
  sending,
  act,
}: {
  kind: 'place' | 'shelf';
  id: string;
  name: string;
  detail: string;
  sending: boolean;
  act: Act;
}) {
  const [mode, setMode] = useState<'idle' | 'rename' | 'remove'>('idle');
  const [draft, setDraft] = useState(name);
  const noun = kind === 'place' ? '置き場所' : '棚';
  return (
    <div className="layout-row">
      {mode === 'rename' ? (
        <form
          className="layout-edit"
          onSubmit={(event) => {
            event.preventDefault();
            void act('inventory-rename', { kind, id, name: draft }, () => setMode('idle'));
          }}
        >
          <input
            type="text"
            maxLength={NAME_MAX}
            aria-label={`${noun}の新しい名前`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="small" disabled={sending || draft.trim() === ''}>
            保存
          </button>
          <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
            やめる
          </button>
        </form>
      ) : (
        <>
          <span className="layout-name">
            <strong>{name}</strong>
            <span className="inv-sub">{detail}</span>
          </span>
          {mode === 'remove' ? (
            <span className="section-tools">
              <span className="inv-sub">「{name}」を消しますか？（中の区画もなくなります）</span>
              <button
                type="button"
                className="inventory-link is-danger"
                disabled={sending}
                onClick={() =>
                  void act('inventory-layout-remove', { kind, id }, () => setMode('idle'))
                }
              >
                消す
              </button>
              <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
                やめる
              </button>
            </span>
          ) : (
            <span className="section-tools">
              <button
                type="button"
                className="inventory-link"
                onClick={() => {
                  setDraft(name);
                  setMode('rename');
                }}
              >
                名前を変える
              </button>
              <button type="button" className="inventory-link" onClick={() => setMode('remove')}>
                消す
              </button>
            </span>
          )}
        </>
      )}
    </div>
  );
}
