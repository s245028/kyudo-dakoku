import type { Insight, PairStats, SquadSummary } from '@kyudo/core';
import { MIN_PAIR_ROUNDS, MIN_PATTERN_ROUNDS, rateOf } from '@kyudo/core';
import { PersonLine } from './PersonLine.tsx';
import { isThin, percentText, tallyText } from './format.ts';

const insightText = (insight: Insight): string => {
  if (insight.kind === 'position-gap') {
    return `${insight.name}さんは、${insight.bestPosition}が高く（差 ${Math.round(insight.gap * 100)}ポイント）、${insight.worstPosition}が低めです`;
  }
  if (insight.kind === 'best-pattern') {
    return `いちばん当たった並びは ${insight.names.join('→')}（${percentText(insight.rate)}・${insight.rounds}回）`;
  }
  return `いちばん低いのは${insight.shotIndex + 1}本目（${percentText(insight.rate)}）`;
};

const BarRow = ({ label, tally }: { label: string; tally: SquadSummary['team'] }) => (
  <li className={isThin(tally) ? 'squad-bar squad-thin' : 'squad-bar'}>
    <span>{label}</span>
    <progress max={100} value={Math.round((rateOf(tally) ?? 0) * 100)} aria-label={label} />
    <b>{tallyText(tally)}</b>
  </li>
);

const PairList = ({ title, pairs }: { title: string; pairs: PairStats[] }) =>
  pairs.length === 0 ? null : (
    <div>
      <h4>{title}</h4>
      <ul className="squad-pairs">
        {pairs.map((pair) => (
          <li key={`${pair.first.memberId}${pair.second.memberId}`}>
            <span>
              {pair.first.name}→{pair.second.name}
            </span>
            <b>{percentText(rateOf(pair.tally))}</b>
            <small>{pair.rounds}回</small>
          </li>
        ))}
      </ul>
    </div>
  );

export function SummaryView({ summary }: { summary: SquadSummary }) {
  if (summary.rounds === 0) return <p className="empty">記録はまだありません</p>;
  return (
    <div className="squad-summary">
      <section className="squad-numbers" aria-label="全体">
        <div>
          <small>団体の的中率</small>
          <b>{percentText(rateOf(summary.team))}</b>
          <small>
            {summary.team.hits}/{summary.team.shots}・1回あたり{' '}
            {summary.hitsPerRound?.toFixed(1) ?? '—'}中
          </small>
        </div>
        <div>
          <small>いちばん当たる位置</small>
          <b>{summary.bestPosition?.position ?? '—'}</b>
          <small>{summary.bestPosition ? percentText(summary.bestPosition.rate) : ''}</small>
        </div>
        <div>
          <small>いちばん高い人</small>
          <b>{summary.topPerson?.name ?? '—'}</b>
          <small>{summary.topPerson ? percentText(summary.topPerson.rate) : ''}</small>
        </div>
        <div>
          <small>記録した回</small>
          <b>{summary.rounds}回</b>
        </div>
      </section>

      {summary.insights.length > 0 && (
        <section className="squad-card">
          <h3>気づき</h3>
          <ul className="squad-insights">
            {summary.insights.map((insight) => (
              <li key={insightText(insight)}>{insightText(insight)}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="squad-card">
        <h3>何本目の的中率</h3>
        <ul className="squad-bars">
          {summary.byShotIndex.map((tally, index) => (
            <BarRow key={index} label={`${index + 1}本目`} tally={tally} />
          ))}
        </ul>
      </section>

      <section className="squad-card">
        <h3>立ち順の位置ごとの的中率</h3>
        <ul className="squad-bars">
          {summary.byPosition.map((entry) => (
            <BarRow key={entry.position} label={entry.position} tally={entry.tally} />
          ))}
        </ul>
      </section>

      <section className="squad-card squad-wide">
        <h3>人×立ち順の位置</h3>
        <div className="squad-scroll">
          <table className="squad-matrix">
            <thead>
              <tr>
                <th scope="col">
                  <span className="visually-hidden">名前</span>
                </th>
                {summary.byPosition.map((entry) => (
                  <th key={entry.position} scope="col">
                    {entry.position}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.matrix.map((row) => (
                <tr key={row.memberId}>
                  <th scope="row">{row.name}</th>
                  {row.cells.map((cell) => (
                    <td
                      key={cell.position}
                      className={isThin(cell.tally) ? 'squad-thin' : undefined}
                    >
                      {cell.tally.shots === 0 ? (
                        '—'
                      ) : (
                        <>
                          {percentText(rateOf(cell.tally))}
                          <small>{cell.tally.shots}射</small>
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="squad-note">{`8射に届かない所は薄く出しています`}</p>
      </section>

      <section className="squad-card squad-wide">
        <h3>一人ずつ</h3>
        <ul className="squad-people">
          {summary.people.map((person) => (
            <li key={person.memberId} className={isThin(person.tally) ? 'squad-thin' : undefined}>
              <span className="squad-person-name">{person.name}</span>
              <b>{percentText(rateOf(person.tally))}</b>
              <small>{person.tally.shots}射</small>
              <PersonLine person={person} />
              <small>
                {person.bestPosition ? `得意：${person.bestPosition.position}` : '得意：—'}
              </small>
            </li>
          ))}
        </ul>
      </section>

      <section className="squad-card">
        <h3>当たった並び</h3>
        {summary.patterns.length === 0 ? (
          <p className="squad-note">
            {MIN_PATTERN_ROUNDS}回以上同じ並びで引いた回が出ると、ここに出ます
          </p>
        ) : (
          <ul className="squad-pairs">
            {summary.patterns.slice(0, 5).map((pattern) => (
              <li key={pattern.people.map((person) => person.memberId).join('>')}>
                <span>{pattern.people.map((person) => person.name).join('→')}</span>
                <b>{percentText(rateOf(pattern.tally))}</b>
                <small>{pattern.rounds}回</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="squad-card">
        <h3>隣どうしで引いた2人</h3>
        {summary.pairs.high.length === 0 ? (
          <p className="squad-note">{MIN_PAIR_ROUNDS}回以上並んだ2人が出ると、ここに出ます</p>
        ) : (
          <>
            <PairList title="高い組" pairs={summary.pairs.high} />
            <PairList title="低い組" pairs={summary.pairs.low} />
          </>
        )}
      </section>
    </div>
  );
}
