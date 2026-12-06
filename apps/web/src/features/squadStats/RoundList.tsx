import { cellKey, consecutiveMissCells, dateWithWeekday, type ClubRound } from '@kyudo/core';

const MARK = { 1: '○', 0: '×' } as const;

/** 記録の一覧。新しい回から。団体の射の順で2本続けて×の所だけ、赤い枠で囲む */
export function RoundList({ rounds }: { rounds: ClubRound[] }) {
  const ordered = [...rounds].sort(
    (a, b) => b.date.localeCompare(a.date) || b.round - a.round || a.tachi - b.tachi,
  );
  if (ordered.length === 0) return <p className="empty">記録はまだありません</p>;
  return (
    <ul className="squad-rounds">
      {ordered.map((round) => {
        const misses = consecutiveMissCells(round.archers);
        return (
          <li
            key={`${round.date}${round.part}${round.tachi}${round.round}`}
            className="squad-round"
          >
            <h3>
              {dateWithWeekday(round.date)}
              <small>
                {round.round}回目・{round.tachi}立ち目
              </small>
            </h3>
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">本目</span>
                  </th>
                  {round.archers.map((archer, index) => (
                    <th key={index} scope="col">
                      <span className="squad-round-name">{archer.name}</span>
                      <small>{archer.position}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[0, 1, 2, 3].map((shotIndex) => (
                  <tr key={shotIndex}>
                    <th scope="row">{shotIndex + 1}本目</th>
                    {round.archers.map((archer, index) => {
                      const shot = archer.shots[shotIndex];
                      const missed = misses.has(cellKey(index, shotIndex));
                      return (
                        <td
                          key={index}
                          className={missed ? 'squad-miss-run' : undefined}
                          aria-label={missed ? '2本続けて外れ' : undefined}
                        >
                          {shot === null || shot === undefined ? '' : MARK[shot]}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </li>
        );
      })}
    </ul>
  );
}
