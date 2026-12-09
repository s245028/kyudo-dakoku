import {
  addDays,
  hitRate,
  PART_LABELS,
  PARTS,
  rankDescending,
  roundTally,
  SUPPLEMENT_TACHI_BASE,
  type ClubRound,
  type Part,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { FilterPanel } from '../../components/FilterPanel.tsx';
import { Collapse } from '../../components/Collapse.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { FaceArrows, FaceTitle } from '../../components/FaceNav.tsx';
import { SwipePager } from '../../components/SwipePager.tsx';
import { loadClubRounds, loadSelections } from '../../lib/clubTachiQueries.ts';
import { dayNumber } from '../../lib/faceOrder.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { forget, usePrefetched } from '../../lib/prefetch.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { RoundTable } from './RoundTable.tsx';

type Period = 'day' | 'selection' | 'month';
type View = 'tachi' | 'member';
const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
const monthEnd = (date: string) => {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, month ?? 0, 0)).toISOString().slice(0, 10);
};

function TachiGroup({
  number,
  part,
  rounds,
  selfId,
  supplemental = false,
}: {
  number: number;
  /** 区分を表示するときだけ渡す（前半・後半を両方記録した日） */
  part?: Part;
  rounds: ClubRound[];
  selfId: string | null;
  supplemental?: boolean;
}) {
  const mine =
    selfId !== null &&
    rounds.some((round) => round.archers.some((archer) => archer.memberId === selfId));
  const [open, setOpen] = useState(mine);
  const people = Math.max(0, ...rounds.map((round) => round.archers.length));
  const kaichu = rounds
    .flatMap((round) => round.archers)
    .filter((archer) => archer.shots.every((shot) => shot === 1)).length;
  return (
    <section className="club-view-group">
      <button
        type="button"
        className="club-view-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <strong>
          {supplemental && number >= SUPPLEMENT_TACHI_BASE ? (
            `補充の立ち ${number - SUPPLEMENT_TACHI_BASE + 1}`
          ) : (
            <>
              {supplemental && '補充・'}
              {part && `${PART_LABELS[part]} `}
              {number}立ち目
            </>
          )}
        </strong>
        <span className="club-view-meta">
          {people}人・{rounds.length}回{kaichu > 0 && `・皆中 ${kaichu}`}
        </span>
        <span className="club-view-arrow" aria-hidden="true">
          {open ? '閉じる ▲' : '開く ▼'}
        </span>
      </button>
      <Collapse open={open}>
        <div className="club-view-rounds">
          {rounds.map((round) => (
            <div key={round.round} className="club-view-round">
              <h3>
                {round.round}回目 {round.supplemental && <small>補充</small>}
              </h3>
              <RoundTable record={round} selfId={selfId} />
            </div>
          ))}
        </div>
      </Collapse>
    </section>
  );
}

type Summary = {
  id: string;
  name: string;
  rounds: number;
  shots: number;
  hits: number;
  kaichu: number;
};
function summaries(rounds: readonly ClubRound[]): (Summary & { rank: number })[] {
  const map = new Map<string, Summary>();
  for (const round of rounds)
    for (const archer of round.archers) {
      // 部員を削除した人の欄は、合計に入れない
      if (archer.memberId === null) continue;
      const tally = roundTally({ ...round, archers: [archer] });
      const previous = map.get(archer.memberId) ?? {
        id: archer.memberId,
        name: archer.name,
        rounds: 0,
        shots: 0,
        hits: 0,
        kaichu: 0,
      };
      previous.rounds += 1;
      previous.shots += tally.shots;
      previous.hits += tally.hits;
      if (archer.shots.every((shot) => shot === 1)) previous.kaichu += 1;
      map.set(archer.memberId, previous);
    }
  // 的中率の同率は同じ順位（1, 2, 2, 4）。同率の中は射数の多い順（的中タブの順位と同じ）
  const byShots = [...map.values()].sort((a, b) => b.shots - a.shots);
  return rankDescending(byShots, (row) => hitRate(row) ?? -1);
}

/** 1日ぶんの立ちごとの記録。立ちを押すと、1回目・2回目が開く */
function TachiList({
  date,
  rounds: dayRounds,
  selfId,
}: {
  date: string;
  rounds: ClubRound[];
  selfId: string | null;
}) {
  const partsOfDay = PARTS.filter((part) => dayRounds.some((round) => round.part === part));
  if (partsOfDay.length === 0) return <p className="empty">この日の立ちの記録はありません</p>;
  return partsOfDay.flatMap((part) =>
    [...new Set(dayRounds.filter((round) => round.part === part).map((round) => round.tachi))]
      .sort((a, b) => a - b)
      .flatMap((number) =>
        [false, true].flatMap((supplemental) => {
          const rounds = dayRounds.filter(
            (round) =>
              round.part === part && round.tachi === number && round.supplemental === supplemental,
          );
          return rounds.length
            ? [
                <TachiGroup
                  key={`${date}:${part}:${number}:${supplemental}`}
                  number={number}
                  {...(partsOfDay.length > 1 && { part })}
                  rounds={rounds}
                  selfId={selfId}
                  supplemental={supplemental}
                />,
              ]
            : [];
        }),
      ),
  );
}

/** スワイプで隣に見える日の、立ちごとの記録（見るだけ）。隣を見る前から、裏で読んでおく */
function NeighborDay({ date, selfId }: { date: string; selfId: string | null }) {
  const { data } = usePrefetched<ClubRound[]>(
    `club-rounds|${date}`,
    useCallback(() => loadClubRounds(date), [date]),
  );
  return (
    <>
      {data ? <TachiList date={date} rounds={data} selfId={selfId} /> : <Skeleton shape="blocks" />}
    </>
  );
}

export function ClubTachiView({ today, selfId }: { today: string; selfId: string | null }) {
  const [date, setDate] = useState(today);
  const [view, setView] = useState<View>('tachi');
  const [period, setPeriod] = useState<Period>('day');
  const [selectionId, setSelectionId] = useState('');
  const changes = useChanges('club-tachi');
  const load = useCallback(async () => {
    const selections = await loadSelections();
    const selection =
      selections.find((item) => item.id === selectionId) ??
      selections.find((item) => item.from <= date && date <= item.to);
    const from =
      period === 'day' && view === 'member'
        ? date
        : period === 'month' && view === 'member'
          ? monthStart(date)
          : period === 'selection' && view === 'member' && selection
            ? selection.from
            : date;
    const to =
      period === 'selection' && view === 'member' && selection
        ? selection.to
        : period === 'month' && view === 'member'
          ? monthEnd(date)
          : date;
    return { rounds: await loadClubRounds(from, to), selections, selection };
  }, [date, view, period, selectionId]);
  const { data, error, reload } = useRemote(load);
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);
  // 記録が変わったとき・画面を閉じるときは、隣に見える日のために覚えたものを捨てる
  useEffect(() => () => forget('club-rounds|'), [changes]);
  const dayRounds = data?.rounds.filter((round) => round.date === date) ?? [];
  const memberRows = data?.rounds ?? [];
  const activeSelections =
    data?.selections.filter((selection) => selection.from <= date && date <= selection.to) ?? [];
  return (
    <div className="club-view">
      <ChoiceRow
        label="立ちの記録の見方"
        options={{ tachi: '立ちごと', member: '人ごとの合計' }}
        value={view}
        onChange={setView}
      />
      {view === 'member' && (
        <FilterPanel>
          <ChoiceRow
            label="合計の期間"
            options={{ day: 'この日', selection: '選考期間', month: '月' }}
            value={period}
            onChange={setPeriod}
          />
          {period === 'selection' && (
            <select
              aria-label="選考"
              value={selectionId || data?.selection?.id || ''}
              onChange={(event) => setSelectionId(event.target.value)}
            >
              {data?.selections.map((selection) => (
                <option key={selection.id} value={selection.id}>
                  {selection.name}
                </option>
              ))}
            </select>
          )}
        </FilterPanel>
      )}
      <SwipePager
        className="face-top"
        index={dayNumber(date)}
        canPrev
        canNext={date < today}
        enabled={view === 'tachi'}
        onStep={(step) => setDate(addDays(date, step))}
        overlay={
          <FaceArrows
            boxed
            prevLabel="前の日"
            nextLabel="次の日"
            canPrev
            canNext={date < today}
            onPrev={() => setDate(addDays(date, -1))}
            onNext={() => setDate(addDays(date, 1))}
          />
        }
        renderFace={(offset) => (
          <>
            <FaceTitle>
              <span className="club-date-choice">
                <strong>{dateWithWeekday(addDays(date, offset))}</strong>
                {offset === 0 && (
                  <input
                    type="date"
                    value={date}
                    max={today}
                    data-no-swipe
                    onChange={(event) => setDate(event.target.value)}
                    aria-label="記録の日付"
                  />
                )}
              </span>
              {offset === 0 && activeSelections.length > 0 && (
                <span
                  className="club-selection-badge"
                  title={activeSelections.map((selection) => selection.name).join('・')}
                >
                  選考
                </span>
              )}
            </FaceTitle>
            {offset === 0 ? (
              <>
                {error && <p className="form-error">{error}</p>}
                {!data && !error && <Skeleton shape="blocks" />}
                {data && view === 'tachi' && (
                  <TachiList date={date} rounds={dayRounds} selfId={selfId} />
                )}
                {data && view === 'member' && (
                  <div className="club-summary-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>順位</th>
                          <th>氏名</th>
                          <th>立数</th>
                          <th>射数</th>
                          <th>的中</th>
                          <th>率</th>
                          <th>
                            皆中
                            <br />
                            （回）
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {summaries(memberRows).map((row) => (
                          <tr key={row.id} className={row.id === selfId ? 'club-self' : ''}>
                            <td>{row.rank}</td>
                            <th scope="row">{row.name}</th>
                            <td>{row.rounds}</td>
                            <td>{row.shots}</td>
                            <td>{row.hits}</td>
                            <td>
                              {row.shots ? `${((row.hits / row.shots) * 100).toFixed(1)}%` : '—'}
                            </td>
                            <td>{row.kaichu}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {memberRows.length === 0 && <p className="empty">この期間の記録はありません</p>}
                  </div>
                )}
              </>
            ) : view === 'tachi' ? (
              <NeighborDay date={addDays(date, offset)} selfId={selfId} />
            ) : null}
          </>
        )}
      />
    </div>
  );
}
