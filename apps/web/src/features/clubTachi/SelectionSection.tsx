import {
  DEFAULT_SELECTION_PLACES,
  DEFAULT_SELECTION_SHOTS,
  highRoundRate,
  selectionRate,
  selectionResults,
  type Selection,
  type SelectionResult,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { CountUp } from '../../components/CountUp.tsx';
import { RateCount } from '../../components/RateCount.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { callAction, messageOf } from '../../lib/api.ts';
import {
  loadClubRounds,
  loadSelections,
  type StoredSelection,
} from '../../lib/clubTachiQueries.ts';
import { loadDirectory, type DirectoryEntry } from '../../lib/queries.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';

type Data = { selections: StoredSelection[]; directory: DirectoryEntry[] };
type Panel = 'rate' | 'breakdown';
const RATE = { rate: '的中率', breakdown: '中りの内訳' };
const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);
const statusLabel = (result: SelectionResult) =>
  result.status === 'remaining'
    ? `あと${result.remainingShots}射`
    : { finished: '終了', qualified: '規定OK', insufficient: '不足', supplementing: '補充中' }[
        result.status
      ];

function SelectionForm({
  current,
  directory,
  today,
  onDone,
  onCancel,
}: {
  current: StoredSelection | null;
  directory: DirectoryEntry[];
  today: string;
  onDone: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const makeInitial = (): Selection =>
    current ?? {
      id: '',
      name: '',
      gender: 'male',
      from: today,
      to: today,
      countShots: DEFAULT_SELECTION_SHOTS,
      requiredShots: DEFAULT_SELECTION_SHOTS,
      places: DEFAULT_SELECTION_PLACES,
      includeCompleted: false,
      supplementUntil: today,
      memo: '',
      members: directory
        .filter((person) => person.status === 'active' && person.gender === 'male')
        .map((person) => ({
          memberId: person.id,
          name: person.name,
          gender: person.gender,
          reason: null,
          hasReason: false,
          selected: false,
        })),
    };
  const [value, setValue] = useState<Selection>(makeInitial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (next: Partial<Selection>) => setValue((previous) => ({ ...previous, ...next }));
  const changeGender = (gender: Selection['gender']) => {
    setValue((previous) => ({
      ...previous,
      gender,
      members: directory
        .filter(
          (person) => person.status === 'active' && (gender === 'both' || person.gender === gender),
        )
        .map(
          (person) =>
            previous.members.find((member) => member.memberId === person.id) ?? {
              memberId: person.id,
              name: person.name,
              gender: person.gender,
              reason: null,
              hasReason: false,
              selected: false,
            },
        ),
    }));
  };
  const toggleMember = (person: DirectoryEntry) => {
    setValue((previous) => ({
      ...previous,
      members: previous.members.some((member) => member.memberId === person.id)
        ? previous.members.filter((member) => member.memberId !== person.id)
        : [
            ...previous.members,
            {
              memberId: person.id,
              name: person.name,
              gender: person.gender,
              reason: null,
              hasReason: false,
              selected: false,
            },
          ],
    }));
  };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const reply = await callAction<{ conflict: boolean }>('selection-save', {
        selection: value,
        baseRevision: current?.revision ?? null,
      });
      if (reply.conflict) {
        setError('ほかの人が先に保存しました。読み直してください。');
        return;
      }
      await onDone();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="club-selection-form">
      <h3>{current ? '選考を変更' : '選考を作る'}</h3>
      <label>
        名前
        <input value={value.name} onChange={(event) => set({ name: event.target.value })} />
      </label>
      <div className="club-selection-field">
        <span>対象</span>
        <ChoiceRow
          label="選考の対象"
          options={{ male: '男子', female: '女子', both: '男女とも' }}
          value={value.gender}
          onChange={changeGender}
        />
      </div>
      <div className="club-form-grid club-date-range">
        <label>
          開始日
          <input
            type="date"
            value={value.from}
            onChange={(event) => set({ from: event.target.value })}
          />
        </label>
        <label>
          終了日
          <input
            type="date"
            value={value.to}
            onChange={(event) =>
              set({
                to: event.target.value,
                supplementUntil:
                  value.supplementUntil < event.target.value
                    ? event.target.value
                    : value.supplementUntil,
              })
            }
          />
        </label>
      </div>
      <label>
        数える射数
        <input
          type="number"
          min="1"
          value={value.countShots}
          onChange={(event) => set({ countShots: Number(event.target.value) })}
        />
      </label>
      <label>
        規定本数
        <input
          type="number"
          min="1"
          value={value.requiredShots}
          onChange={(event) => set({ requiredShots: Number(event.target.value) })}
        />
      </label>
      <label>
        メンバーに入れる人数
        <input
          type="number"
          min="1"
          value={value.places}
          onChange={(event) => set({ places: Number(event.target.value) })}
        />
      </label>
      <label>
        補充の期限
        <input
          type="date"
          value={value.supplementUntil}
          onChange={(event) => set({ supplementUntil: event.target.value })}
        />
      </label>
      <div className="club-selection-field">
        <span>数える射に届いた人の立ち</span>
        <ChoiceRow
          label="数える射に届いた人の立ち"
          options={{ no: '立ちに入れない', yes: '入れる' }}
          value={value.includeCompleted ? 'yes' : 'no'}
          onChange={(next) => set({ includeCompleted: next === 'yes' })}
        />
      </div>
      <label>
        メモ
        <textarea value={value.memo} onChange={(event) => set({ memo: event.target.value })} />
      </label>
      <fieldset>
        <legend>対象者</legend>
        <div className="club-member-checks">
          {directory
            .filter((person) => value.gender === 'both' || person.gender === value.gender)
            .map((person) => (
              <label key={person.id}>
                <input
                  type="checkbox"
                  checked={value.members.some((member) => member.memberId === person.id)}
                  onChange={() => toggleMember(person)}
                />
                {person.name}
                {person.status === 'retired' && <small>引退</small>}
              </label>
            ))}
        </div>
      </fieldset>
      <p className="form-error" role="alert">
        {error}
      </p>
      <div className="club-form-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onCancel}>
          戻る
        </button>
        <button type="button" disabled={saving} onClick={() => void save()}>
          保存する
        </button>
      </div>
    </section>
  );
}

const PROGRESS_WIDTH = 100;

/** 0中〜4中の回数を、左から順に1本の帯にする */
function BreakdownBand({ breakdown }: { breakdown: SelectionResult['breakdown'] }) {
  const total = breakdown.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const starts = breakdown.map((_, index) =>
    breakdown.slice(0, index).reduce((sum, count) => sum + count, 0),
  );
  return (
    <svg
      className="club-breakdown-band grow-right"
      viewBox={`0 0 ${total} 1`}
      preserveAspectRatio="none"
      role="img"
      aria-label={breakdown.map((count, index) => `${index}中 ${count}回`).join('、')}
    >
      {breakdown.map((count, index) =>
        count ? (
          <rect
            key={index}
            className={`club-band-${index}`}
            x={starts[index]}
            width={count}
            height="1"
          />
        ) : null,
      )}
    </svg>
  );
}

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

function SelectionResults({
  selection,
  today,
  manageable,
  reload,
}: {
  selection: StoredSelection;
  today: string;
  manageable: boolean;
  reload: () => Promise<unknown>;
}) {
  const [panel, setPanel] = useState<Panel>('rate');
  const [ratio, setRatio] = useState(false);
  const [personId, setPersonId] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reasonText, setReasonText] = useState('');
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
      if (reply.conflict) {
        setError('ほかの人が先に保存しました。読み直してください。');
        return;
      }
      await reload();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };
  const chosen = results.find((result) => result.member.memberId === personId);
  return (
    <>
      <ChoiceRow label="選考の集計" options={RATE} value={panel} onChange={setPanel} />
      {/* メンバーの印を付けるのは、選考を扱う人だけ。部員には、選ぶよう促さない */}
      {tie && manageable && (
        <p className="notice">⚠ 同率の人が選考線をまたいでいます。メンバーを選んでください。</p>
      )}
      {loadError && <p className="form-error">{loadError}</p>}
      {!rounds && !loadError && <Skeleton shape="blocks" />}
      {rounds && panel === 'rate' && (
        <div className="club-summary-scroll">
          <table className="data-table club-selection-table">
            <thead>
              <tr>
                <th>順位</th>
                <th>氏名</th>
                <th>射数</th>
                <th>的中</th>
                <th>率</th>
                <th>状態</th>
                {manageable && <th>メンバー</th>}
              </tr>
            </thead>
            <tbody>
              {results.map((result, index) => (
                <tr
                  key={result.member.memberId}
                  className={
                    index === selection.places - 1
                      ? tie
                        ? 'club-cutoff club-cutoff-pending'
                        : 'club-cutoff'
                      : ''
                  }
                >
                  <td>{result.rank ?? '－'}</td>
                  <th scope="row">{result.member.name}</th>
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
                    <span className={`club-status club-status-${result.status}`}>
                      {statusLabel(result)}
                    </span>
                    {result.cutoffTie && <span className="club-status club-status-tie">⚠同率</span>}
                  </td>
                  {manageable && (
                    <td>
                      {result.rank !== null && (
                        <input
                          type="checkbox"
                          aria-label={`${result.member.name}をメンバーに入れる`}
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
      {rounds && panel === 'breakdown' && (
        <>
          <ChoiceRow
            label="内訳の出し方"
            options={{ count: '回数', ratio: '割合' }}
            value={ratio ? 'ratio' : 'count'}
            onChange={(next) => setRatio(next === 'ratio')}
          />
          <div className="club-summary-scroll">
            <table className="data-table club-breakdown-table">
              <thead>
                <tr>
                  <th>氏名</th>
                  <th>立数</th>
                  {[0, 1, 2, 3].map((count) => (
                    <th key={count}>{count}中</th>
                  ))}
                  <th>
                    4中
                    <small>皆中</small>
                  </th>
                </tr>
              </thead>
              <tbody>
                {results.map((result) => (
                  <tr
                    key={result.member.memberId}
                    className={result.member.memberId === personId ? 'club-chosen' : ''}
                  >
                    <th scope="row">
                      <button
                        type="button"
                        className="text-button"
                        aria-expanded={result.member.memberId === personId}
                        onClick={() =>
                          setPersonId(
                            result.member.memberId === personId ? null : result.member.memberId,
                          )
                        }
                      >
                        {result.member.name}
                      </button>
                    </th>
                    <td>{result.completeRounds}</td>
                    {result.breakdown.map((count, index) => (
                      <td key={index}>
                        {ratio
                          ? percent(result.completeRounds ? count / result.completeRounds : null)
                          : count}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {chosen && (
            <div className="club-breakdown-detail pop-in">
              <h3>{chosen.member.name}</h3>
              <BreakdownBand breakdown={chosen.breakdown} />
              <p className="club-band-legend">
                {[0, 1, 2, 3, 4].map((index) => (
                  <span key={index}>
                    <i className={`club-band-${index}`} />
                    {index}中
                  </span>
                ))}
              </p>
              <dl className="club-breakdown-rates">
                <div className="club-rate-low">
                  <dt>0中・1中をした率</dt>
                  <dd>
                    {percent(
                      chosen.completeRounds
                        ? (chosen.breakdown[0] + chosen.breakdown[1]) / chosen.completeRounds
                        : null,
                    )}
                    <small>
                      （{chosen.breakdown[0] + chosen.breakdown[1]}/{chosen.completeRounds}立）
                    </small>
                  </dd>
                </div>
                <div className="club-rate-high">
                  <dt>3中・4中をした率</dt>
                  <dd>
                    {percent(highRoundRate(chosen))}
                    <small>
                      （{chosen.highRounds}/{chosen.completeRounds}立）
                    </small>
                  </dd>
                </div>
                <div>
                  <dt>皆中率</dt>
                  <dd>
                    {percent(
                      chosen.completeRounds ? chosen.breakdown[4] / chosen.completeRounds : null,
                    )}
                    <small>
                      （{chosen.breakdown[4]}/{chosen.completeRounds}立）
                    </small>
                  </dd>
                </div>
                <div>
                  <dt>的中率</dt>
                  <dd>
                    {percent(selectionRate(chosen))}
                    <small>
                      （{chosen.hits}/{chosen.shots}射）
                    </small>
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </>
      )}
      {manageable && (
        <div className="club-reasons">
          <h3>不足の人の補充</h3>
          {results
            .filter(
              (result) => result.status === 'insufficient' || result.status === 'supplementing',
            )
            .map((result) => (
              <div key={result.member.memberId}>
                <span>
                  {result.member.name} {result.status === 'supplementing' ? '補充中' : '不足'}
                </span>
                {result.member.reason ? (
                  <ConfirmButton
                    label="理由ありを外す"
                    className="small secondary"
                    onConfirm={() => void changeMember(result.member.memberId, { reason: null })}
                  />
                ) : reasonFor === result.member.memberId ? (
                  <span className="club-reason-input">
                    <input
                      aria-label={`${result.member.name}の理由`}
                      value={reasonText}
                      onChange={(event) => setReasonText(event.target.value)}
                    />
                    <ConfirmButton
                      label="理由ありにする"
                      className="small secondary"
                      disabled={!reasonText.trim()}
                      onConfirm={() => {
                        void changeMember(result.member.memberId, { reason: reasonText.trim() });
                        setReasonFor(null);
                        setReasonText('');
                      }}
                    />
                  </span>
                ) : (
                  <button
                    type="button"
                    className="small secondary"
                    onClick={() => {
                      setReasonFor(result.member.memberId);
                      setReasonText('');
                    }}
                  >
                    理由を入力
                  </button>
                )}
              </div>
            ))}
        </div>
      )}
      <p className="form-error" role="alert">
        {error}
      </p>
    </>
  );
}

export function SelectionSection({ today, manageable }: { today: string; manageable: boolean }) {
  const load = useCallback(async (): Promise<Data> => {
    const [selections, directory] = await Promise.all([loadSelections(), loadDirectory()]);
    return { selections, directory };
  }, []);
  const { data, error, reload } = useRemote(load);
  const changes = useChanges('club-tachi');
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState('');
  const chosen =
    data?.selections.find((selection) => selection.id === chosenId) ?? data?.selections[0];
  const remove = async () => {
    if (!chosen) return;
    setActionError('');
    try {
      const reply = await callAction<{ conflict: boolean }>('selection-delete', {
        id: chosen.id,
        baseRevision: chosen.revision,
      });
      if (reply.conflict) {
        setActionError('ほかの人が先に保存しました。読み直してください。');
        await reload();
        return;
      }
      setChosenId(null);
      await reload();
    } catch (cause) {
      setActionError(messageOf(cause));
    }
  };
  return (
    <div className="club-selection-section">
      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <Skeleton shape="blocks" />}
      {data && (
        <>
          <div className="club-selection-list">
            {data.selections.map((selection) => (
              <button
                type="button"
                key={selection.id}
                className={chosen?.id === selection.id ? 'small' : 'small secondary'}
                onClick={() => {
                  setChosenId(selection.id);
                  setEditing(false);
                }}
              >
                {selection.name}
              </button>
            ))}
            {manageable && (
              <button
                type="button"
                className="small secondary"
                onClick={() => {
                  setChosenId(null);
                  setEditing(true);
                }}
              >
                ＋選考を作る
              </button>
            )}
          </div>
          {editing && manageable ? (
            <SelectionForm
              key={chosenId ?? 'new'}
              current={chosenId ? (chosen ?? null) : null}
              directory={data.directory}
              today={today}
              onDone={async () => {
                setEditing(false);
                await reload();
              }}
              onCancel={() => setEditing(false)}
            />
          ) : chosen ? (
            <>
              <div className="club-selection-intro">
                <h3>{chosen.name}</h3>
                <dl className="club-selection-settings">
                  <div>
                    <dt>対象</dt>
                    <dd>
                      {chosen.gender === 'male'
                        ? '男子'
                        : chosen.gender === 'female'
                          ? '女子'
                          : '男女とも'}
                    </dd>
                  </div>
                  <div>
                    <dt>期間</dt>
                    <dd>
                      {dateWithWeekday(chosen.from)}〜{dateWithWeekday(chosen.to)}
                    </dd>
                  </div>
                  <div>
                    <dt>数える射</dt>
                    <dd>最初の{chosen.countShots}射</dd>
                  </div>
                  <div>
                    <dt>規定本数</dt>
                    <dd>{chosen.requiredShots}射</dd>
                  </div>
                  <div>
                    <dt>メンバーに入れる人数</dt>
                    <dd>{chosen.places}人</dd>
                  </div>
                  <div>
                    <dt>届いた人の立ち</dt>
                    <dd>{chosen.includeCompleted ? '入れる' : '立ちに入れない'}</dd>
                  </div>
                  <div>
                    <dt>補充の期限</dt>
                    <dd>{dateWithWeekday(chosen.supplementUntil)}まで</dd>
                  </div>
                  {chosen.memo && (
                    <div>
                      <dt>メモ</dt>
                      <dd>{chosen.memo}</dd>
                    </div>
                  )}
                </dl>
                {manageable && (
                  <div className="club-round-actions">
                    <button
                      type="button"
                      className="small secondary"
                      onClick={() => {
                        setChosenId(chosen.id);
                        setEditing(true);
                      }}
                    >
                      設定を変更
                    </button>
                    <ConfirmButton
                      label="選考を削除"
                      className="small secondary"
                      onConfirm={() => void remove()}
                    />
                  </div>
                )}
              </div>
              <SelectionResults
                selection={chosen}
                today={today}
                manageable={manageable}
                reload={reload}
              />
            </>
          ) : (
            <p className="empty">選考はまだありません</p>
          )}
        </>
      )}
    </div>
  );
}
