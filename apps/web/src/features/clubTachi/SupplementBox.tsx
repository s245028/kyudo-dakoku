import {
  daysBetween,
  isSupplementRound,
  type ClubRound,
  type Selection,
  type SelectionResult,
} from '@kyudo/core';
import { dateWithWeekday } from '../../lib/format.ts';

/** 名前の姓だけ。空白がなければそのまま */
const familyName = (name: string) => name.split(/\s+/)[0] ?? name;

/** 補充の記録を、日付ごとに1行にまとめる */
function recordedSupplements(selection: Selection, rounds: readonly ClubRound[]) {
  const memberIds = new Set(selection.members.map((member) => member.memberId));
  const byDate = new Map<string, { count: number; names: Map<string, string> }>();
  for (const round of rounds) {
    if (!isSupplementRound(round) || round.date <= selection.to) continue;
    const people = round.archers.filter(
      (archer) => archer.memberId && memberIds.has(archer.memberId),
    );
    if (people.length === 0) continue;
    const day = byDate.get(round.date) ?? { count: 0, names: new Map() };
    day.count += 1;
    for (const archer of people) day.names.set(archer.memberId!, familyName(archer.name));
    byDate.set(round.date, day);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, day]) => ({ date, count: day.count, names: [...day.names.values()] }));
}

/**
 * 選考の画面の「補充」の箱。補充の期間中で、理由があって規定本数まで引いていない人がいるときだけ出す。
 * 入れるボタンは、立ちの記録係にだけ出す
 */
export function SupplementBox({
  selection,
  rounds,
  targets,
  today,
  canRecord,
  onEnter,
}: {
  selection: Selection;
  rounds: readonly ClubRound[];
  targets: readonly SelectionResult[];
  today: string;
  canRecord: boolean;
  onEnter: (date: string, memberId: string | null) => void;
}) {
  const recorded = recordedSupplements(selection, rounds);
  const left = daysBetween(today, selection.supplementUntil);
  const requiredAt = (selection.requiredShots / selection.countShots) * 100;
  return (
    <section className="supplement-box" aria-label="補充">
      <header className="supplement-head">
        <h3>補充</h3>
        <span>
          期限 {dateWithWeekday(selection.supplementUntil)}・
          {left > 0 ? `あと${left}日` : '今日まで'}
        </span>
      </header>
      <ul className="supplement-list">
        {targets.map((result) => {
          const reached = result.shots >= selection.requiredShots;
          return (
            <li key={result.member.memberId}>
              <div className="supplement-person">
                <div className="supplement-person-info">
                  <strong>{result.member.name}</strong>
                  <small className="club-reason-tag">理由あり</small>
                  <p>
                    {result.shots}/{selection.countShots}射・
                    {reached ? (
                      <>
                        <b className="supplement-ok">✓ 下限OK</b>・{selection.countShots}射まで あと
                        {selection.countShots - result.shots}射
                      </>
                    ) : (
                      <b>下限まであと{selection.requiredShots - result.shots}射</b>
                    )}
                  </p>
                </div>
                {canRecord && (
                  <button
                    type="button"
                    className="supplement-enter"
                    onClick={() => onEnter(today, result.member.memberId)}
                  >
                    補充を入れる ›
                  </button>
                )}
              </div>
              <div className="supplement-bar" aria-hidden="true">
                <span
                  className="supplement-bar-done"
                  style={{
                    width: `${Math.min(100, (result.shots / selection.countShots) * 100)}%`,
                  }}
                />
                <span className="supplement-bar-required" style={{ left: `${requiredAt}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      {recorded.length > 0 && (
        <div className="supplement-recorded">
          <h4>記録した補充</h4>
          <ul>
            {recorded.map((day) => (
              <li key={day.date}>
                <span>
                  {dateWithWeekday(day.date)}
                  {day.count}回&emsp;{day.names.join('・')}
                </span>
                {canRecord && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onEnter(day.date, null)}
                  >
                    直す ›
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="supplement-note">
        理由がある人だけ、規定本数（{selection.countShots}
        射）まで補充できます。下限本数に届いたあとも入口は残ります。補充を入れられるのは、立ちの記録係（副務・4役）です。
      </p>
    </section>
  );
}
