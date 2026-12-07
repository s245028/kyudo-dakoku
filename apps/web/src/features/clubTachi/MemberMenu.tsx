import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import type { DirectoryEntry } from '../../lib/queries.ts';
import { PersonSearch } from './PersonSearch.tsx';
import type { CandidateNote } from './pickSupport.ts';

/** 「まだ入っていない人」に、先に並べる名札の数 */
const QUICK_TAGS = 6;

type Mode = 'menu' | 'unplaced' | 'other';

/**
 * 表の名前を押したときのシート。この立ちの人と入れ替える・この日まだ入っていない人と替える・
 * ほかの立ちの人と替える・外す（休み）
 */
export function MemberMenu({
  open,
  position,
  name,
  unplaced,
  others,
  noteOf,
  onSwapStart,
  onReplace,
  onTakeFrom,
  onRemove,
  onClose,
}: {
  open: boolean;
  position: string;
  name: string;
  /** この日、まだどの立ちにも入っていない人 */
  unplaced: readonly DirectoryEntry[];
  /** ほかの立ちに入っている人（同じ回の表にいる人） */
  others: readonly DirectoryEntry[];
  noteOf: (memberId: string) => CandidateNote;
  onSwapStart: () => void;
  onReplace: (memberId: string) => void;
  /** ほかの立ちの人と替える。失敗したら、その文 */
  onTakeFrom?: ((memberId: string) => Promise<string | null>) | undefined;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('menu');
  const [error, setError] = useState('');
  const close = () => {
    setMode('menu');
    setError('');
    onClose();
  };
  const quick = unplaced.slice(0, QUICK_TAGS);
  return (
    <Sheet open={open} label={`${position} ${name}`} onClose={close}>
      <div className="member-menu">
        <h2>
          {position} {name} を…
        </h2>
        {mode === 'menu' && (
          <div className="member-menu-list">
            <button
              type="button"
              onClick={() => {
                onSwapStart();
                close();
              }}
            >
              この立ちの人と入れ替える
              <small>表の名前をもう1人押します</small>
            </button>
            <button type="button" onClick={() => setMode('unplaced')}>
              この日まだ入っていない人と替える
            </button>
            {onTakeFrom && others.length > 0 && (
              <button type="button" onClick={() => setMode('other')}>
                ほかの立ちの人と替える
              </button>
            )}
            <button
              type="button"
              className="member-menu-remove"
              onClick={() => {
                onRemove();
                close();
              }}
            >
              外す（休み）
            </button>
          </div>
        )}
        {mode === 'unplaced' && (
          <>
            {quick.length > 0 && (
              <div className="member-menu-tags">
                {quick.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => {
                      onReplace(person.id);
                      close();
                    }}
                  >
                    {person.name}
                  </button>
                ))}
              </div>
            )}
            <PersonSearch
              autoFocus
              people={unplaced}
              noteOf={noteOf}
              placeholder="🔍 ほかの人（打って探す）"
              onChoose={(person) => {
                onReplace(person.id);
                close();
              }}
            />
          </>
        )}
        {mode === 'other' && onTakeFrom && (
          <>
            <PersonSearch
              people={others}
              noteOf={noteOf}
              onChoose={(person) => {
                void onTakeFrom(person.id).then((problem) => {
                  if (problem) setError(problem);
                  else close();
                });
              }}
            />
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
        {mode !== 'menu' && (
          <button type="button" className="small secondary" onClick={() => setMode('menu')}>
            ‹ 戻る
          </button>
        )}
      </div>
    </Sheet>
  );
}
