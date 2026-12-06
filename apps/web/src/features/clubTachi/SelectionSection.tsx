import {
  COMPETITION_SCOPE_LABELS,
  competitionAnnounced,
  groupCompetitions,
  type Competition,
  type CompetitionScope,
  DEFAULT_SELECTION_PLACES,
  type HitCategory,
  DEFAULT_SELECTION_SHOTS,
  highRoundRate,
  selectionRate,
  selectionResults,
  supplementTargets,
  type Selection,
  type SelectionResult,
  type Tournament,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { tournamentChoice } from '../../lib/tournamentChoice.ts';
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
import { Collapse } from '../../components/Collapse.tsx';
import { IntegerInput } from '../../components/IntegerInput.tsx';
import { AnnouncementBox } from './AnnouncementBox.tsx';
import { SupplementBox } from './SupplementBox.tsx';
import { SupplementEntry } from './SupplementEntry.tsx';
import { TrainingFields } from './TrainingFields.tsx';

type Data = { selections: StoredSelection[]; directory: DirectoryEntry[] };
const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);
const statusLabel = (result: SelectionResult) =>
  result.status === 'remaining'
    ? `選考中 あと${result.remainingShots}射`
    : { finished: '終了', qualified: '下限OK', insufficient: '不足', supplementing: '補充中' }[
        result.status
      ];

const genderLabel = (gender: Selection['gender']) =>
  gender === 'male' ? '男子' : gender === 'female' ? '女子' : '男女とも';

function SelectionForm({
  current,
  competition,
  addGender,
  directory,
  others,
  today,
  onDone,
  onCancel,
}: {
  /** 変更する選考。新しく作るときは null */
  current: StoredSelection | null;
  /** 選考を足す大会。新しい大会を作るときは null（変更のときは、その選考の大会） */
  competition: Competition | null;
  /** 大会に足す選考の対象（男子・女子）。足さないときは null */
  addGender: 'male' | 'female' | null;
  directory: DirectoryEntry[];
  /** ほかの選考の大会（同じ大会を選べるように） */
  others: Tournament[];
  today: string;
  onDone: () => Promise<unknown>;
  onCancel: () => void;
}) {
  /** 男子・女子の選考で、大会に共通の項目を写す元（大会の中の、ほかの選考） */
  const template = competition?.selections.find((entry) => entry.id !== current?.id) ?? null;
  const membersOf = (gender: Selection['gender']): Selection['members'] =>
    directory
      .filter(
        (person) => person.status === 'active' && (gender === 'both' || person.gender === gender),
      )
      .map((person) => ({
        memberId: person.id,
        name: person.name,
        gender: person.gender,
        reason: null,
        hasReason: false,
        selected: false,
      }));
  const makeInitial = (): Selection => {
    if (current) return current;
    const gender = addGender ?? 'male';
    return {
      id: '',
      groupId: competition?.id ?? crypto.randomUUID(),
      groupName: competition?.name ?? '',
      name: '',
      gender,
      from: template?.from ?? today,
      to: template?.to ?? today,
      countShots: template?.countShots ?? DEFAULT_SELECTION_SHOTS,
      requiredShots: template?.requiredShots ?? DEFAULT_SELECTION_SHOTS,
      places: template?.places ?? DEFAULT_SELECTION_PLACES,
      includeCompleted: template?.includeCompleted ?? false,
      supplementUntil: template?.supplementUntil ?? today,
      memo: '',
      tournaments: template?.tournaments ?? [],
      trainingFrom: template?.trainingFrom ?? null,
      starters: null,
      announceOn: template?.announceOn ?? null,
      members: membersOf(gender),
    };
  };
  const [value, setValue] = useState<Selection>(makeInitial);
  /** 新しい大会を作るときの対象。男女なら、男子と女子の選考を一度に作る */
  const [scope, setScope] = useState<CompetitionScope>('both');
  const creatingCompetition = current === null && competition === null;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  /** 今までの設定（期間・規定本数・下限本数・補充の期限など）。作るときは開いておく */
  const [basicOpen, setBasicOpen] = useState(current === null);
  const set = (next: Partial<Selection>) => setValue((previous) => ({ ...previous, ...next }));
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
  /** 男子・女子の選考が2つある大会では、選考の名前に対象をつける */
  const paired = (creatingCompetition && scope === 'both') || template !== null;
  const nameFor = (gender: Selection['gender']) =>
    paired && gender !== 'both'
      ? `${value.groupName.trim()}（${genderLabel(gender)}）`
      : value.groupName.trim();
  const saveOne = async (selection: Selection, baseRevision: number | null) => {
    const reply = await callAction<{ conflict: boolean }>('selection-save', {
      selection,
      baseRevision,
    });
    return !reply.conflict;
  };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const first: Selection = { ...value, name: nameFor(value.gender) };
      const saved = await saveOne(first, current?.revision ?? null);
      if (!saved) {
        setError('ほかの人が先に保存しました。読み直してください。');
        return;
      }
      if (creatingCompetition && scope === 'both') {
        // 女子の選考にも、大会と期間・本数の設定を写す。人数・スタメンは、あとで別々に決める
        await saveOne(
          {
            ...first,
            id: '',
            gender: 'female',
            name: nameFor('female'),
            members: membersOf('female'),
          },
          null,
        );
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
      <h3>
        {current
          ? `${genderLabel(current.gender)}の選考を変更`
          : addGender
            ? `${genderLabel(addGender)}の選考を足す`
            : '大会を作る'}
      </h3>
      <label>
        大会の名前
        <input
          value={value.groupName}
          maxLength={30}
          onChange={(event) => set({ groupName: event.target.value })}
        />
      </label>
      {creatingCompetition ? (
        <div className="club-selection-field">
          <span>対象</span>
          <ChoiceRow
            label="大会の対象"
            options={COMPETITION_SCOPE_LABELS}
            value={scope}
            onChange={(next) => {
              setScope(next);
              const gender = next === 'female' ? 'female' : 'male';
              setValue((previous) => ({ ...previous, gender, members: membersOf(gender) }));
            }}
          />
          {scope === 'both' && (
            <small>
              男子と女子の選考を一度に作ります。日程と期間は共通で、順位・メンバーの人数・スタメンは、男子と女子で別々に決めます。
            </small>
          )}
        </div>
      ) : (
        <p className="selection-hint">対象：{genderLabel(value.gender)}</p>
      )}
      <TrainingFields
        value={value}
        set={set}
        others={others}
        today={today}
        savedAnnounceOn={current?.announceOn ?? null}
      />
      <button
        type="button"
        className="secondary selection-basic-toggle"
        aria-expanded={basicOpen}
        onClick={() => setBasicOpen(!basicOpen)}
      >
        <span>期間・規定本数・下限本数・補充の期限</span>
        <span>{basicOpen ? '閉じる ‹' : '今までの設定 ›'}</span>
      </button>
      <Collapse open={basicOpen}>
        <div className="selection-basic">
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
            規定本数
            <IntegerInput value={value.countShots} onChange={(countShots) => set({ countShots })} />
          </label>
          <label>
            下限本数
            <IntegerInput
              value={value.requiredShots}
              onChange={(requiredShots) => set({ requiredShots })}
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
            <span>規定本数に届いた人の立ち</span>
            <ChoiceRow
              label="規定本数に届いた人の立ち"
              options={{ no: '立ちに入れない', yes: '入れる' }}
              value={value.includeCompleted ? 'yes' : 'no'}
              onChange={(next) => set({ includeCompleted: next === 'yes' })}
            />
          </div>
          <label>
            メモ
            <textarea value={value.memo} onChange={(event) => set({ memo: event.target.value })} />
          </label>
        </div>
      </Collapse>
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
function SelectionDetail({ chosen, today }: { chosen: StoredSelection; today: string }) {
  const announced = chosen.announceOn !== null && chosen.announceOn <= today;
  return (
    <dl className="club-selection-settings">
      <div>
        <dt>対象</dt>
        <dd>{genderLabel(chosen.gender)}</dd>
      </div>
      <div>
        <dt>期間</dt>
        <dd>
          {dateWithWeekday(chosen.from)}〜{dateWithWeekday(chosen.to)}
        </dd>
      </div>
      <div>
        <dt>規定本数</dt>
        <dd>最初の{chosen.countShots}射</dd>
      </div>
      <div>
        <dt>下限本数</dt>
        <dd>{chosen.requiredShots}射</dd>
      </div>
      <div>
        <dt>メンバーに入れる人数</dt>
        <dd>
          {chosen.places}人
          {chosen.starters !== null && (
            <small>
              （スタメン{chosen.starters}人立ち＋控え{chosen.places - chosen.starters}人）
            </small>
          )}
        </dd>
      </div>
      <div>
        <dt>メンバーの公開</dt>
        <dd>
          {chosen.announceOn === null
            ? '未定'
            : announced
              ? '✓ 公開済み'
              : `${dateWithWeekday(chosen.announceOn)}に公開`}
          <small>
            {announced
              ? '（強練の参加・期間中の後半への変更・強練の立ち順が、部員に見えています）'
              : '（公開の日まで、登録メンバーは部員に見えません）'}
          </small>
        </dd>
      </div>
      {chosen.tournaments.length > 0 && (
        <div>
          <dt>大会・強練</dt>
          <dd>
            {chosen.tournaments.map((tournament) => (
              <span key={`${tournament.name}${tournament.from}`} className="block">
                {tournament.name}（{dateWithWeekday(tournament.from)}
                {tournament.to !== tournament.from && `〜${dateWithWeekday(tournament.to)}`}）
              </span>
            ))}
            {chosen.trainingFrom && <small>強練は{dateWithWeekday(chosen.trainingFrom)}から</small>}
          </dd>
        </div>
      )}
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
  const [groupId, setGroupId] = useState<string | null>(() => tournamentChoice.get());
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** 開いているフォーム。`change` は今の選考の変更、`add` は大会に男子・女子の選考を足す、`new` は大会を作る */
  const [form, setForm] = useState<
    { mode: 'new' } | { mode: 'change' } | { mode: 'add'; gender: 'male' | 'female' } | null
  >(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const competitions = groupCompetitions(data?.selections ?? []);
  const creating = form?.mode === 'new';
  const competition =
    (creating ? null : (competitions.find((entry) => entry.id === groupId) ?? competitions[0])) ??
    null;
  const chosen =
    competition?.selections.find((selection) => selection.id === chosenId) ??
    competition?.selections[0];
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
  const missingGenders = (['male', 'female'] as const).filter(
    (gender) =>
      competition !== null &&
      !competition.selections.some(
        (selection) => selection.gender === gender || selection.gender === 'both',
      ),
  );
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
          <div className="club-selection-list" role="group" aria-label="大会">
            {competitions.map((entry) => {
              const announced = competitionAnnounced(entry, today);
              const announceOn = entry.selections[0]?.announceOn ?? null;
              return (
                <button
                  type="button"
                  key={entry.id}
                  className={
                    competition?.id === entry.id ? 'club-competition' : 'club-competition secondary'
                  }
                  aria-pressed={competition?.id === entry.id}
                  onClick={() => {
                    setGroupId(entry.id);
                    setChosenId(null);
                    setForm(null);
                    setDetailOpen(false);
                  }}
                >
                  <span>{entry.name}</span>
                  {announced ? (
                    <small className="club-competition-status">✓ 公開済み</small>
                  ) : (
                    announceOn !== null && (
                      <small className="club-competition-status">
                        {dateWithWeekday(announceOn)}に公開
                      </small>
                    )
                  )}
                </button>
              );
            })}
            {manageable && (
              <button
                type="button"
                className={creating ? 'small' : 'small secondary'}
                aria-pressed={creating}
                onClick={() => {
                  setForm({ mode: 'new' });
                }}
              >
                ＋大会を作る
              </button>
            )}
          </div>
          {competition && competition.selections.length + missingGenders.length > 1 && (
            <div className="seg club-gender-tabs" role="group" aria-label="男子・女子">
              {competition.selections.map((selection) => (
                <button
                  type="button"
                  key={selection.id}
                  className={chosen?.id === selection.id ? 'seg-current' : undefined}
                  aria-pressed={chosen?.id === selection.id}
                  onClick={() => {
                    setChosenId(selection.id);
                    setForm(null);
                  }}
                >
                  {genderLabel(selection.gender)}
                </button>
              ))}
              {manageable &&
                missingGenders.map((gender) => (
                  <button
                    type="button"
                    key={gender}
                    onClick={() => setForm({ mode: 'add', gender })}
                  >
                    ＋{genderLabel(gender)}
                  </button>
                ))}
            </div>
          )}
          {form && manageable ? (
            <SelectionForm
              key={`${form.mode}${competition?.id ?? ''}${chosen?.id ?? ''}${form.mode === 'add' ? form.gender : ''}`}
              current={form.mode === 'change' ? (chosen ?? null) : null}
              competition={form.mode === 'new' ? null : competition}
              addGender={form.mode === 'add' ? form.gender : null}
              directory={data.directory}
              others={competitions
                .filter((entry) => entry.id !== competition?.id || form.mode === 'new')
                .flatMap((entry) => entry.selections.flatMap((selection) => selection.tournaments))}
              today={today}
              onDone={async () => {
                setForm(null);
                await reload();
              }}
              onCancel={() => setForm(null)}
            />
          ) : chosen ? (
            <>
              <div className="club-selection-intro">
                <h3>{chosen.name}</h3>
                <button
                  type="button"
                  className="secondary selection-basic-toggle"
                  aria-expanded={detailOpen}
                  onClick={() => setDetailOpen(!detailOpen)}
                >
                  <span>大会の詳細</span>
                  <span>{detailOpen ? '閉じる ‹' : '開く ›'}</span>
                </button>
                <Collapse open={detailOpen}>
                  <SelectionDetail chosen={chosen} today={today} />
                  {manageable && (
                    <div className="club-round-actions">
                      <button
                        type="button"
                        className="small secondary"
                        onClick={() => setForm({ mode: 'change' })}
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
                </Collapse>
              </div>
              {manageable && (
                <AnnouncementBox
                  chosen={chosen}
                  selections={data.selections}
                  directory={data.directory}
                />
              )}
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
