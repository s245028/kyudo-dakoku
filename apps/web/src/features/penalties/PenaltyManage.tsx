import { taskSuggestions } from '@kyudo/core';
import { useState } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import { callFunction } from '../../lib/api.ts';
import {
  countPenalties,
  penaltyCards,
  penaltyTotals,
  type Home,
  type Penalty,
} from '../../lib/home.ts';
import { loadPenaltyTypes, loadRecentTaskContents, loadRoster } from '../../lib/queries.ts';
import { useAction } from '../../lib/useAction.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { SwipePager } from '../../components/SwipePager.tsx';
import { SwipeSide } from '../../components/SwipeSide.tsx';
import { AddPenaltyForm } from './AddPenaltyForm.tsx';
import { AssignSheet } from './AssignSheet.tsx';
import type { PenaltyOperations, PenaltyViewer } from './operations.ts';
import { PenaltyCardView } from './PenaltyCardView.tsx';
import { PenaltyHistory, type HistoryTarget } from './PenaltyHistory.tsx';

/** 罰をつける・割り当てるときに使う内容 */
const loadData = async () => {
  const [board, members, types, contents] = await Promise.all([
    callFunction<Penalty[]>('penalty_board'),
    loadRoster(),
    loadPenaltyTypes(),
    loadRecentTaskContents(),
  ]);
  return {
    board,
    members: members.filter(
      (member) => member.approved && ['active', 'retired'].includes(member.status),
    ),
    types: types.filter((type) => type.assignedBy === 'officer'),
    suggestions: taskSuggestions(contents),
  };
};

/** 副務と管理者の、罰の操作。罰を人ごとのカードにまとめて見せる */
export function PenaltyManage({
  viewer,
  today,
  doublingDays,
  leaderMultiplier,
  onHome,
}: {
  viewer: PenaltyViewer;
  today: string;
  doublingDays: number;
  /** 上4役の罰の倍率 */
  leaderMultiplier: number;
  onHome: (home: Home) => void;
}) {
  const { data, error, reload } = useRemote(loadData);
  const action = useAction();
  const [adding, setAdding] = useState(false);
  /** 「いま残っている」か「履歴」か */
  const [view, setView] = useState<'now' | 'history'>('now');
  /** 1人の履歴を開いているとき */
  const [person, setPerson] = useState<HistoryTarget | null>(null);
  /** 履歴は、初めて開くまで読まない */
  const [historyOpened, setHistoryOpened] = useState(false);
  const openPerson = (target: HistoryTarget) => {
    setHistoryOpened(true);
    setPerson(target);
  };
  /** やることをまとめて決めている罰 */
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const operations: PenaltyOperations = {
    sending: action.sending,
    run: (name, params) =>
      action.run<{ home: Home }>(name, params, async (reply) => {
        onHome(reply.home);
        await reload();
      }),
  };
  const penalties = data && countPenalties(data.board, today, doublingDays);
  const cards = penalties && penaltyCards(penalties, viewer.memberId);
  const totals = cards && penaltyTotals(cards);
  const assigning = penalties?.find((penalty) => penalty.id === assigningId) ?? null;

  return (
    <>
      <div hidden={person !== null}>
        <div className="penalty-manage-head">
          <h2>罰の管理</h2>
          <button
            type="button"
            className="small secondary"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            {adding ? '閉じる' : '＋ 罰をつける'}
          </button>
        </div>
        <p className="form-error" role="alert">
          {action.error || error}
        </p>
        {data && (
          <>
            <AddPenaltyForm
              members={data.members}
              types={data.types}
              today={today}
              leaderMultiplier={leaderMultiplier}
              operations={operations}
              open={adding}
            />
            <datalist id="task-suggestions">
              {data.suggestions.map((content) => (
                <option key={content} value={content} />
              ))}
            </datalist>
          </>
        )}
        <ChoiceRow
          label="見る内容"
          options={{
            now: `いま残っている${cards ? `（${cards.length}人）` : ''}`,
            history: '履歴',
          }}
          value={view}
          onChange={(next) => {
            setView(next);
            if (next === 'history') setHistoryOpened(true);
          }}
        />
      </div>
      <SwipePager
        index={view === 'now' ? 0 : 1}
        canPrev={view === 'history'}
        canNext={view === 'now'}
        enabled={person === null}
        onStep={(step) => {
          setView(step === 1 ? 'history' : 'now');
          if (step === 1) setHistoryOpened(true);
        }}
        neighbors="onDrag"
        renderFace={(offset) =>
          offset !== 0 ? (
            <SwipeSide title={view === 'now' ? '履歴' : 'いま残っている'} />
          ) : (
            <>
              <div hidden={person !== null}>
                {view === 'now' && (
                  <>
                    {totals ? (
                      <dl className="penalty-totals">
                        <div className="penalty-total">
                          <dd>{totals.unassigned}</dd>
                          <dt>やること未定</dt>
                        </div>
                        <div className="penalty-total">
                          <dd>{totals.openTasks}</dd>
                          <dt>消化待ち</dt>
                        </div>
                        <div
                          className={
                            totals.doublingPeople > 0
                              ? 'penalty-total penalty-total-red'
                              : 'penalty-total'
                          }
                        >
                          <dd>{totals.doublingPeople}人</dd>
                          <dt>明日2倍</dt>
                        </div>
                      </dl>
                    ) : (
                      !error && <Skeleton shape="rows" />
                    )}
                    {cards?.length === 0 && <p className="list empty">いま罰がある人はいません</p>}
                    {cards && cards.length > 0 && (
                      <ul className="penalty-cards">
                        {cards.map((card) => (
                          <PenaltyCardView
                            key={card.memberId}
                            card={card}
                            viewer={viewer}
                            operations={operations}
                            today={today}
                            doublingDays={doublingDays}
                            onAssign={(penalty) => setAssigningId(penalty.id)}
                            onHistory={() => openPerson({ memberId: card.memberId, focusId: null })}
                          />
                        ))}
                      </ul>
                    )}
                    <p className="hint">
                      人ごとに古い順。名前を押すと開きます。証拠の画像を確認したら「✓
                      消化」を2回押します。残っている罰は{doublingDays}日ごとに2倍。
                    </p>
                  </>
                )}
              </div>
              {historyOpened && (
                <div hidden={view !== 'history' && person === null}>
                  <PenaltyHistory
                    today={today}
                    doublingDays={doublingDays}
                    person={person}
                    onOpenPerson={openPerson}
                    onBack={() => setPerson(null)}
                  />
                </div>
              )}
            </>
          )
        }
      />
      <AssignSheet
        penalty={assigning}
        suggestions={data?.suggestions ?? []}
        operations={operations}
        onClose={() => setAssigningId(null)}
      />
    </>
  );
}
