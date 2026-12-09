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
  flip,
  problem = '',
  sending,
  act,
  onShelved,
}: {
  kind: 'place' | 'shelf';
  id: string;
  name: string;
  detail: string;
  /** 置き場所だけ。「棚なしにする」「棚ありにする」を出すか（出せる側だけ true） */
  flip?: { canMakeFlat: boolean; canMakeShelved: boolean };
  /** 直前の操作のエラー。断られた理由を、確かめのそばに出す */
  problem?: string;
  sending: boolean;
  act: Act;
  /** 棚なし → 棚ありにしたあと（すぐ棚を作れるよう、その場所を選ぶ） */
  onShelved?: (placeId: string) => void;
}) {
  const [mode, setMode] = useState<'idle' | 'rename' | 'remove' | 'flat' | 'shelved'>('idle');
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
          {mode === 'flat' || mode === 'shelved' ? (
            <span className="section-tools">
              <span className="inv-sub">
                {mode === 'flat'
                  ? `「${name}」を棚なしにしますか？ 場所まるごとが1つの区画になります。`
                  : `「${name}」を棚ありにしますか？ そのあと下の「棚を作る」で棚を作ってください。`}
              </span>
              <button
                type="button"
                className="inventory-link"
                disabled={sending}
                onClick={() =>
                  void act(
                    'inventory-place-shelves',
                    { placeId: id, hasShelves: mode === 'shelved' },
                    () => {
                      setMode('idle');
                      if (mode === 'shelved') onShelved?.(id);
                    },
                  )
                }
              >
                {mode === 'flat' ? '棚なしにする' : '棚ありにする'}
              </button>
              <button type="button" className="inventory-link" onClick={() => setMode('idle')}>
                やめる
              </button>
              {problem !== '' && (
                <span className="form-error" role="alert">
                  {problem}
                </span>
              )}
            </span>
          ) : mode === 'remove' ? (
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
              {flip?.canMakeFlat && (
                <button type="button" className="inventory-link" onClick={() => setMode('flat')}>
                  棚なしにする
                </button>
              )}
              {flip?.canMakeShelved && (
                <button type="button" className="inventory-link" onClick={() => setMode('shelved')}>
                  棚ありにする
                </button>
              )}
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
