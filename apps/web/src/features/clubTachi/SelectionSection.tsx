import {
  DEFAULT_SELECTION_PLACES,
  type HitCategory,
  DEFAULT_SELECTION_SHOTS,
  highRoundRate,
  selectionRate,
  selectionResults,
  supplementTargets,
  type Selection,
  type SelectionResult,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { CountUp } from '../../components/CountUp.tsx';
import { RateCount } from '../../components/RateCount.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { SlideScreen } from '../../components/SlideScreen.tsx';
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
import { MOTION_MS } from '../../lib/motion.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { SupplementBox } from './SupplementBox.tsx';
import { SupplementEntry } from './SupplementEntry.tsx';

type Data = { selections: StoredSelection[]; directory: DirectoryEntry[] };
const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);
const statusLabel = (result: SelectionResult) =>
  result.status === 'remaining'
    ? `選考中 あと${result.remainingShots}射`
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

/** 比べられる人数の上限（サーバーと同じ） */
const COMPARE_MAX = 8;

type CompareReply = {
  members: {
    memberId: string;
    hits: { category: HitCategory; shots: number; hits: number }[];
    penalties: { date: string; reason: string; baseCount: number; completed: boolean }[];
  }[];
};

/** 選んだ人を並べて、選考のほかに、普段の練習の的中と罰を見比べる */
function CompareSheet({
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
function ReasonEditor({
  reason,
  onChange,
}: {
  reason: string | null;
  onChange: (reason: string | null) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const change = async (next: string | null) => {
    setBusy(true);
    try {
      await onChange(next);
      setText('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="club-reason-edit">
      <h4>理由</h4>
      {reason ? (
        <>
          <p className="club-reason-text">{reason}</p>
          <ConfirmButton
            label="理由ありを外す"
            className="small secondary"
            disabled={busy}
            onConfirm={() => void change(null)}
          />
        </>
      ) : (
        <>
          <p className="hint">
            理由がある人は、選考の終了日のあと、補充の期限まで足りない射を補充できます。
          </p>
          <label>
            理由
            <input
              value={text}
              placeholder="例：けがで練習を休んだ"
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="small"
            disabled={busy || !text.trim()}
            onClick={() => void change(text.trim())}
          >
            理由ありにする
          </button>
        </>
      )}
    </div>
  );
}

/** 名前を押したときに開く、その人の詳細。内訳と、（選考を扱う人は）理由の付け外し */
function PersonSheet({
  selection,
  result,
  manageable,
  onClose,
  onChange,
}: {
  selection: StoredSelection;
  result: SelectionResult | undefined;
  manageable: boolean;
  onClose: () => void;
  onChange: (memberId: string, next: { reason: string | null }) => Promise<void>;
}) {
  const member = result?.member;
  return (
    <Sheet open={!!result} label={`${member?.name ?? ''}の詳細`} onClose={onClose}>
      {result && member && (
        <div className="club-person-sheet">
          <h3>
            {member.name}
            {member.hasReason && <small className="club-reason-tag">理由あり</small>}
          </h3>
          <p className="club-person-status">
            <span className={`club-status club-status-${result.status}`}>
              {statusLabel(result)}
            </span>
            <span>
              {result.shots}/{selection.countShots}射・的中 {result.hits}・
              {percent(selectionRate(result))}
            </span>
          </p>
          <BreakdownBand breakdown={result.breakdown} />
          <p className="club-band-legend">
            {[0, 1, 2, 3, 4].map((index) => (
              <span key={index}>
                <i className={`club-band-${index}`} />
                {index}中 {result.breakdown[index]}回
              </span>
            ))}
          </p>
          <dl className="club-breakdown-rates">
            <div className="club-rate-low">
              <dt>0中・1中をした率</dt>
              <dd>
                {percent(
                  result.completeRounds
                    ? (result.breakdown[0] + result.breakdown[1]) / result.completeRounds
                    : null,
                )}
                <small>
                  （{result.breakdown[0] + result.breakdown[1]}/{result.completeRounds}立）
                </small>
              </dd>
            </div>
            <div className="club-rate-high">
              <dt>3中・4中をした率</dt>
              <dd>
                {percent(highRoundRate(result))}
                <small>
                  （{result.highRounds}/{result.completeRounds}立）
                </small>
              </dd>
            </div>
            <div>
              <dt>皆中率</dt>
              <dd>
                {percent(
                  result.completeRounds ? result.breakdown[4] / result.completeRounds : null,
                )}
                <small>
                  （{result.breakdown[4]}/{result.completeRounds}立）
                </small>
              </dd>
            </div>
          </dl>
          {manageable && (
            <ReasonEditor
              key={member.memberId}
              reason={member.reason}
              onChange={(reason) => onChange(member.memberId, { reason })}
            />
          )}
        </div>
      )}
    </Sheet>
  );
}

function SelectionResults({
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
          「メンバーに決定」にチェックすると、その人を選考の結果としてメンバーに入れます。選考線は、メンバーの人数の下に引かれ、同率の人が選考線をまたぐあいだは点線です。順位が付くのは、規定本数を引いた人だけです。
        </p>
      )}
      <dl className="club-status-legend">
        <div>
          <dt>選考中</dt>
          <dd>期間中。数える射まで、あと何射か</dd>
        </div>
        <div>
          <dt>終了</dt>
          <dd>数える射をすべて引いた</dd>
        </div>
        <div>
          <dt>規定OK</dt>
          <dd>期間が終わり、規定本数は引いた</dd>
        </div>
        <div>
          <dt>不足</dt>
          <dd>期間が終わり、規定本数に届かなかった</dd>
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

export function SelectionSection({
  today,
  manageable,
  canRecord,
}: {
  today: string;
  manageable: boolean;
  /** 補充を入れられるか（立ちの記録係） */
  canRecord: boolean;
}) {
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
                    <dd>
                      {dateWithWeekday(chosen.supplementUntil)}まで
                      <small>（理由がある人だけ、終了日のあとに足りない射を補充できます）</small>
                    </dd>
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
                canRecord={canRecord}
                directory={data.directory}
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
