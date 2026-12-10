import { selectionResults, supplementTargets, type SelectionResult } from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CountUp } from '../../../components/CountUp.tsx';
import { RateCount } from '../../../components/RateCount.tsx';
import { SlideScreen } from '../../../components/SlideScreen.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { callAction, messageOf } from '../../../lib/api.ts';
import {
  forgetSelections,
  loadClubRounds,
  type StoredSelection,
} from '../../../lib/clubTachiQueries.ts';
import { type DirectoryEntry } from '../../../lib/queries.ts';
import { useChanges } from '../../../lib/useChanges.ts';
import { MOTION_MS } from '../../../lib/motion.ts';
import { useRemote } from '../../../lib/useRemote.ts';
import { SupplementBox } from '../SupplementBox.tsx';
import { SupplementEntry } from '../SupplementEntry.tsx';
import { statusLabel } from './labels.ts';
import { COMPARE_MAX, CompareSheet } from './CompareSheet.tsx';
import { PersonSheet } from './PersonSheet.tsx';

const PROGRESS_WIDTH = 100;

/**
 * 同率が選考線をまたぐ組では、メンバーに入れた人を先に並べる（順位は変えない）。
 * 印を付けた人の下に、選考線が引けるようにするため
 */
function selectedFirst(results: SelectionResult[]): SelectionResult[] {
  const first = results.findIndex((result) => result.cutoffTie);
  if (first < 0) return results;
  const group = results.filter((result) => result.cutoffTie);
  const ordered = [...group].sort((a, b) => Number(b.member.selected) - Number(a.member.selected));
  return [...results.slice(0, first), ...ordered, ...results.slice(first + group.length)];
}

/** 比べられる人数の上限（サーバーと同じ） */
export function SelectionResults({
  selection,
  today,
  manageable,
  canRecord,
  directory,
  reload,
}: {
  selection: StoredSelection;
  today: string;
  manageable: boolean;
  /** 補充を入れられるか（立ちの記録係） */
  canRecord: boolean;
  directory: DirectoryEntry[];
  reload: () => Promise<unknown>;
}) {
  /** 補充を入れる画面。閉じるときの動きのため、開いたあとも中身は残す */
  const [entry, setEntry] = useState<{ date: string; memberId: string | null } | null>(null);
  const [entryOpen, setEntryOpen] = useState(false);
  /** 補充を入れて戻ったとき、順位表で光らせる人 */
  const [flashIds, setFlashIds] = useState<string[]>([]);
  const [personId, setPersonId] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [compareIds, setCompareIds] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(
    () => loadClubRounds(selection.from, selection.supplementUntil),
    [selection.from, selection.supplementUntil],
  );
  const { data: rounds, error: loadError, reload: reloadRounds } = useRemote(load);
  const changes = useChanges('club-tachi');
  useEffect(() => {
    if (changes > 0) void reloadRounds();
  }, [changes, reloadRounds]);
  const results = rounds ? selectedFirst(selectionResults(selection, rounds, today)) : [];
  const tieGroup = results.filter((result) => result.cutoffTie);
  const tie =
    tieGroup.length > 0 &&
    tieGroup.filter((result) => result.member.selected).length !==
      selection.places - results.findIndex((result) => result.cutoffTie);
  const changeMember = async (
    memberId: string,
    next: { reason?: string | null; selected?: boolean },
  ) => {
    setError('');
    const members = selection.members.map((member) =>
      member.memberId === memberId
        ? {
            ...member,
            ...next,
            // 理由の有無は、理由を入れる・消すに合わせて変える
            hasReason: next.reason === undefined ? member.hasReason : next.reason !== null,
          }
        : member,
    );
    try {
      const reply = await callAction<{ conflict: boolean }>('selection-save', {
        selection: { ...selection, members },
        baseRevision: selection.revision,
      });
      forgetSelections();
      if (reply.conflict) {
        setError('ほかの人が先に保存しました。読み直してください。');
        return;
      }
      await reload();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };
  const togglePicked = (memberId: string) =>
    setPicked((before) =>
      before.includes(memberId)
        ? before.filter((id) => id !== memberId)
        : before.length < COMPARE_MAX
          ? [...before, memberId]
          : before,
    );
  const chosen = results.find((result) => result.member.memberId === personId);
  const targets = rounds ? supplementTargets(selection, results, today) : [];
  const closeEntry = (savedIds: string[]) => {
    setEntryOpen(false);
    if (savedIds.length === 0) return;
    setFlashIds(savedIds);
    window.setTimeout(() => setFlashIds([]), MOTION_MS.flash);
  };
  return (
    <>
      {rounds && targets.length > 0 && (
        <SupplementBox
          selection={selection}
          rounds={rounds}
          targets={targets}
          today={today}
          canRecord={canRecord}
          onEnter={(date, memberId) => {
            setEntry({ date, memberId });
            setEntryOpen(true);
          }}
        />
      )}
      {/* メンバーの印を付けるのは、選考を扱う人だけ。部員には、選ぶよう促さない */}
      {tie && manageable && (
        <p className="notice">⚠ 同率の人が選考線をまたいでいます。メンバーを選んでください。</p>
      )}
      {manageable && (
        <div className="club-compare-bar">
          {comparing ? (
            <>
              <button
                type="button"
                className="small"
                disabled={picked.length < 2}
                onClick={() => setCompareIds(picked)}
              >
                {picked.length}人を比べる
              </button>
              <button
                type="button"
                className="small secondary"
                onClick={() => {
                  setComparing(false);
                  setPicked([]);
                }}
              >
                やめる
              </button>
              <small>2〜{COMPARE_MAX}人を選んでください（同率や選考線の近くの人など）</small>
            </>
          ) : (
            <button type="button" className="small secondary" onClick={() => setComparing(true)}>
              人を選んで比べる
            </button>
          )}
        </div>
      )}
      {loadError && <p className="form-error">{loadError}</p>}
      {!rounds && !loadError && <Skeleton shape="blocks" />}
      {rounds && (
        <div className="club-summary-scroll">
          <table className="data-table club-selection-table">
            <thead>
              <tr>
                {comparing && <th>比較</th>}
                <th>順位</th>
                <th>氏名</th>
                <th>射数</th>
                <th>的中</th>
                <th>率</th>
                <th>状態</th>
                {manageable && (
                  <th>
                    メンバーに
                    <br />
                    決定
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {results.map((result, index) => (
                <tr
                  key={result.member.memberId}
                  className={[
                    index === selection.places - 1
                      ? tie
                        ? 'club-cutoff club-cutoff-pending'
                        : 'club-cutoff'
                      : '',
                    flashIds.includes(result.member.memberId) ? 'flash' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {comparing && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${result.member.name}を比べる`}
                        checked={picked.includes(result.member.memberId)}
                        disabled={
                          !picked.includes(result.member.memberId) && picked.length >= COMPARE_MAX
                        }
                        onChange={() => togglePicked(result.member.memberId)}
                      />
                    </td>
                  )}
                  <td>{result.rank ?? '－'}</td>
                  <th scope="row">
                    <button
                      type="button"
                      className="text-button"
                      aria-haspopup="dialog"
                      onClick={() => setPersonId(result.member.memberId)}
                    >
                      {result.member.name}
                    </button>
                    {result.member.hasReason && <small className="club-reason-tag">理由あり</small>}
                  </th>
                  <td className="club-shots-cell">
                    <CountUp value={result.shots} />/{selection.countShots}
                    <svg
                      className="club-progress"
                      viewBox={`0 0 ${PROGRESS_WIDTH} 1`}
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <rect className="club-progress-rest" width={PROGRESS_WIDTH} height="1" />
                      <rect
                        className="club-progress-done grow-right"
                        width={Math.min(
                          PROGRESS_WIDTH,
                          (result.shots / selection.countShots) * PROGRESS_WIDTH,
                        )}
                        height="1"
                      />
                    </svg>
                  </td>
                  <td>
                    <CountUp value={result.hits} />
                  </td>
                  <td>
                    <RateCount tally={result} />
                  </td>
                  <td>
                    <div className="club-status-cell">
                      <span className={`club-status club-status-${result.status}`}>
                        {result.status === 'remaining' ? (
                          <>
                            選考中
                            <br />
                            あと{result.remainingShots}射
                          </>
                        ) : (
                          statusLabel(result)
                        )}
                      </span>
                      {result.cutoffTie && (
                        <span className="club-status club-status-tie">⚠同率</span>
                      )}
                    </div>
                  </td>
                  {manageable && (
                    <td>
                      {result.rank !== null && (
                        <input
                          type="checkbox"
                          aria-label={`${result.member.name}をメンバーに決定する`}
                          checked={result.member.selected}
                          onChange={(event) =>
                            void changeMember(result.member.memberId, {
                              selected: event.target.checked,
                            })
                          }
                        />
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        名前を押すと、0〜4中の内訳{manageable && '、理由の付け外し'}が見られます。
      </p>
      {manageable && (
        <p className="hint">
          「メンバーに決定」にチェックすると、その人を選考の結果としてメンバーに入れます。選考線は、メンバーの人数の下に引かれ、同率の人が選考線をまたぐあいだは点線です。順位が付くのは、下限本数を引いた人だけです。
        </p>
      )}
      <dl className="club-status-legend">
        <div>
          <dt>選考中</dt>
          <dd>期間中。規定本数まで、あと何射か</dd>
        </div>
        <div>
          <dt>終了</dt>
          <dd>規定本数をすべて引いた</dd>
        </div>
        <div>
          <dt>下限OK</dt>
          <dd>期間が終わり、下限本数は引いた</dd>
        </div>
        <div>
          <dt>不足</dt>
          <dd>期間が終わり、下限本数に届かなかった</dd>
        </div>
        <div>
          <dt>補充中</dt>
          <dd>理由があり、補充の期限まで足りない射を補充できる</dd>
        </div>
      </dl>
      <PersonSheet
        selection={selection}
        result={chosen}
        manageable={manageable}
        onClose={() => setPersonId(null)}
        onChange={changeMember}
      />
      <CompareSheet
        selection={selection}
        results={results}
        memberIds={compareIds}
        onClose={() => setCompareIds(null)}
      />
      <p className="form-error" role="alert">
        {error}
      </p>
      {rounds &&
        entry &&
        createPortal(
          <SlideScreen open={entryOpen}>
            <SupplementEntry
              key={`${entry.date}:${entry.memberId ?? ''}`}
              selection={selection}
              today={today}
              rounds={rounds}
              directory={directory}
              reload={reloadRounds}
              initialDate={entry.date}
              initialMemberId={entry.memberId}
              onClose={closeEntry}
            />
          </SlideScreen>,
          document.body,
        )}
    </>
  );
}

/** 大会の詳細（開閉する）。選考の設定の読み取り */
