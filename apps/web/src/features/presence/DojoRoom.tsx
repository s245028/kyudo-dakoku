import type { DojoPerson } from '@kyudo/core';

/** 部室。見出しと、丸い名前だけ。名前を押すと、その人を動かす相手に選ぶ。見出しを押すと、選んだ人を部室に戻す */
export function DojoRoom({
  title,
  people,
  selfId,
  movingId,
  onPerson,
  onReturn,
}: {
  title: string;
  people: readonly DojoPerson[];
  selfId: string | null;
  movingId: string | null;
  onPerson: (person: DojoPerson) => void;
  onReturn: () => void;
}) {
  return (
    <section className="dojo-room" aria-label={title}>
      <h3>
        <button type="button" disabled={movingId === null} onClick={onReturn}>
          {title}
        </button>
      </h3>
      <ul>
        {people.map((person) => (
          <li key={person.memberId}>
            <button
              type="button"
              className="dojo-chip"
              data-self={person.memberId === selfId || undefined}
              data-moving={person.memberId === movingId || undefined}
              onClick={() => onPerson(person)}
            >
              {person.name}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
