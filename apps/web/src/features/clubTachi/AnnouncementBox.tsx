import {
  announcementText,
  announcementTitle,
  type AnnouncedPerson,
  type Selection,
} from '@kyudo/core';
import { useState } from 'react';
import type { DirectoryEntry } from '../../lib/queries.ts';

/** クリップボードに写す。使えない環境では、選択して写す */
async function copyText(text: string, field: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!field) return false;
    field.select();
    return document.execCommand('copy');
  }
}

/**
 * メンバー発表のお知らせ文。部活ないかラインに貼る文を作る（アプリから送ることはしない）。
 * 登録メンバー全員を、男女別に、学年の上から五十音順で書く。同じ大会の選考（男子・女子）はまとめる
 */
export function AnnouncementBox({
  chosen,
  selections,
  directory,
}: {
  chosen: Selection;
  selections: readonly Selection[];
  directory: readonly DirectoryEntry[];
}) {
  const tournamentNames = new Set(chosen.tournaments.map((tournament) => tournament.name));
  const related = selections.filter(
    (selection) =>
      selection.id === chosen.id ||
      selection.tournaments.some((tournament) => tournamentNames.has(tournament.name)),
  );
  const byId = new Map(directory.map((person) => [person.id, person]));
  const registered = new Set(
    related.flatMap((selection) =>
      selection.members.filter((member) => member.selected).map((member) => member.memberId),
    ),
  );
  const people: AnnouncedPerson[] = [...registered].flatMap((id) => {
    const person = byId.get(id);
    return person
      ? [
          {
            name: person.name,
            nameKana: person.nameKana,
            grade: person.grade,
            gender: person.gender,
          },
        ]
      : [];
  });
  const withoutKana = people.filter((person) => person.nameKana === null).length;
  const made = announcementText(announcementTitle(related), people);
  const [edited, setEdited] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const text = edited ?? made;
  const [field, setField] = useState<HTMLTextAreaElement | null>(null);

  return (
    <details className="announcement-box">
      <summary>メンバー発表のお知らせ文をコピー</summary>
      {registered.size === 0 ? (
        <p className="sub">
          登録メンバーがいません。順位の表で「メンバーに決定」にチェックを入れてください。
        </p>
      ) : (
        <>
          <p className="sub">
            登録メンバー全員を、男女別に、学年の上から五十音順で書きます。部活ないかラインに貼って発表してください（アプリから送ることはしません）。貼る前に、ここで直せます。
          </p>
          {withoutKana > 0 && (
            <p className="lineup-soft-note" role="status">
              ふりがなが未入力の人が{withoutKana}
              人います。名簿の「ふりがな」を入れると、五十音順に並びます（今は、同じ学年の後ろに並べています）。
            </p>
          )}
          <textarea
            ref={setField}
            className="announcement-text"
            value={text}
            rows={Math.min(14, text.split('\n').length + 1)}
            onChange={(event) => {
              setEdited(event.target.value);
              setMessage('');
            }}
          />
          <div className="announcement-actions">
            <button
              type="button"
              className="small"
              onClick={() =>
                void copyText(text, field).then((ok) =>
                  setMessage(
                    ok ? 'コピーしました' : 'コピーできませんでした。文を選んでコピーしてください',
                  ),
                )
              }
            >
              コピーする
            </button>
            {edited !== null && (
              <button
                type="button"
                className="small secondary"
                onClick={() => {
                  setEdited(null);
                  setMessage('');
                }}
              >
                直した内容を戻す
              </button>
            )}
            <span role="status">{message}</span>
          </div>
        </>
      )}
    </details>
  );
}
