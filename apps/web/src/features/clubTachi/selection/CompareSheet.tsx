import { type HitCategory, highRoundRate, selectionRate, type SelectionResult } from '@kyudo/core';
import { useCallback } from 'react';
import { Sheet } from '../../../components/Sheet.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { callAction } from '../../../lib/api.ts';
import { type StoredSelection } from '../../../lib/clubTachiQueries.ts';
import { dateWithWeekday } from '../../../lib/format.ts';
import { useRemote } from '../../../lib/useRemote.ts';
import { percent } from './labels.ts';

export const COMPARE_MAX = 8;

type CompareReply = {
  members: {
    memberId: string;
    hits: { category: HitCategory; shots: number; hits: number }[];
    penalties: { date: string; reason: string; baseCount: number; completed: boolean }[];
  }[];
};

/** 選んだ人を並べて、選考のほかに、普段の練習の的中と罰を見比べる */
export function CompareSheet({
  selection,
  results,
  memberIds,
  onClose,
}: {
  selection: StoredSelection;
  results: SelectionResult[];
  memberIds: string[] | null;
  onClose: () => void;
}) {
  const key = memberIds?.join(',') ?? '';
  const load = useCallback(
    async (): Promise<CompareReply | null> =>
      key
        ? callAction<CompareReply>('selection-compare', {
            selectionId: selection.id,
            memberIds: key.split(','),
          })
        : null,
    [key, selection.id],
  );
  const { data: reply, error } = useRemote(load);
  const people = (memberIds ?? []).map((id) => ({
    result: results.find((result) => result.member.memberId === id),
    extra: reply?.members.find((member) => member.memberId === id),
  }));
  return (
    <Sheet open={memberIds !== null} label="選んだ人の比較" onClose={onClose}>
      <h3>選んだ人の比較</h3>
      <p className="hint">
        期間は{dateWithWeekday(selection.from)}
        から補充の期限まで。「普段の練習」は、立ち・射込み・自練を合わせたものです（部の立ちの記録は選考に入っているので、含めていません）。
      </p>
      {error && <p className="form-error">{error}</p>}
      {!reply && !error && <Skeleton shape="blocks" />}
      {reply && (
        <div className="club-summary-scroll">
          <table className="data-table club-compare-table">
            <thead>
              <tr>
                <th />
                {people.map(({ result }) => (
                  <th key={result?.member.memberId}>{result?.member.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">選考の順位</th>
                {people.map(({ result }) => (
                  <td key={result?.member.memberId}>{result?.rank ?? '－'}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">選考の的中率</th>
                {people.map(({ result }) => (
                  <td key={result?.member.memberId}>
                    {result ? percent(selectionRate(result)) : '—'}
                    <small>{result && `（${result.hits}/${result.shots}射）`}</small>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">0中・1中の割合</th>
                {people.map(({ result }) => (
                  <td key={result?.member.memberId}>
                    {result
                      ? percent(
                          result.completeRounds
                            ? (result.breakdown[0] + result.breakdown[1]) / result.completeRounds
                            : null,
                        )
                      : '—'}
                    <small>
                      {result &&
                        `（${result.breakdown[0] + result.breakdown[1]}/${result.completeRounds}立）`}
                    </small>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">3中・4中の割合</th>
                {people.map(({ result }) => (
                  <td key={result?.member.memberId}>
                    {result ? percent(highRoundRate(result)) : '—'}
                    <small>{result && `（${result.highRounds}/${result.completeRounds}立）`}</small>
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">普段の練習の的中率</th>
                {people.map(({ result, extra }) => {
                  const shots = extra?.hits.reduce((sum, row) => sum + row.shots, 0) ?? 0;
                  const hits = extra?.hits.reduce((sum, row) => sum + row.hits, 0) ?? 0;
                  return (
                    <td key={result?.member.memberId}>
                      {shots ? percent(hits / shots) : '—'}
                      <small>{shots > 0 && `（${hits}/${shots}射）`}</small>
                    </td>
                  );
                })}
              </tr>
              <tr>
                <th scope="row">罰の数</th>
                {people.map(({ result, extra }) => (
                  <td key={result?.member.memberId}>{extra?.penalties.length ?? 0}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">罰の中身</th>
                {people.map(({ result, extra }) => (
                  <td key={result?.member.memberId} className="club-compare-penalties">
                    {extra?.penalties.length
                      ? extra.penalties.map((penalty, index) => (
                          <span key={index}>
                            {penalty.date.slice(5).replace('-', '/')} {penalty.reason}
                            {penalty.completed && '（済）'}
                          </span>
                        ))
                      : 'なし'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Sheet>
  );
}

/** 理由ありの付け外し。人を切り替えたら、入力欄は空に戻る（key で作り直す） */
