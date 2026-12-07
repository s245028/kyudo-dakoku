import { GRADE_LABELS } from '@kyudo/core';
import { useState } from 'react';
import type { DirectoryEntry } from '../../lib/queries.ts';
import { ABSENT_LABEL, matchesPerson, type CandidateNote } from './pickSupport.ts';

/** 表示する人数の上限（打って絞るので、これで足りる） */
const SHOWN_LIMIT = 40;

/** 名前・ふりがな・学生番号の一部で絞る欄と、その候補。選考で終了した人・ほかの立ちの人は薄く出す */
export function PersonSearch({
  people,
  noteOf,
  onChoose,
  placeholder = '打って探す（やま／やまだ）',
  autoFocus = false,
}: {
  people: readonly DirectoryEntry[];
  noteOf: (memberId: string) => CandidateNote;
  onChoose: (person: DirectoryEntry) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const matches = people.filter((person) => matchesPerson(person, query)).slice(0, SHOWN_LIMIT);
  return (
    <div className="person-search">
      <input
        type="search"
        value={query}
        placeholder={placeholder}
        aria-label="名前で探す"
        autoComplete="off"
        autoFocus={autoFocus}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (matches[0]) onChoose(matches[0]);
        }}
      />
      <ul className="person-options" aria-label="部員の候補">
        {matches.length === 0 && <li className="empty">当てはまる部員はいません</li>}
        {matches.map((person) => {
          const note = noteOf(person.id);
          return (
            <li key={person.id}>
              <button
                type="button"
                data-dim={note.dim || undefined}
                onClick={() => onChoose(person)}
              >
                <span>{person.name}</span>
                <small>
                  {GRADE_LABELS[person.grade]}
                  {note.label && `・${note.label}`}
                  {note.absent && `・${ABSENT_LABEL}`}
                </small>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
