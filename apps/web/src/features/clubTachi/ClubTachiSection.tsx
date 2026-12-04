import {
  addDays,
  archersFromLineup,
  groupPositionName,
  MAX_GROUP_SIZE as MAX_CLUB_GROUP_SIZE,
  PART_LABELS,
  selectionResults,
  SUPPLEMENT_TACHI_BASE,
  type ClubArcher,
  type ClubRound,
  type Part,
  type Shot,
} from '@kyudo/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { callAction, messageOf } from '../../lib/api.ts';
import {
  loadClubRounds,
  loadPublishedClubLineups,
  loadSelections,
  type StoredClubRound,
} from '../../lib/clubTachiQueries.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadDirectory, type DirectoryEntry } from '../../lib/queries.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { useSavedFlash } from '../../lib/useSavedFlash.ts';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { RoundTable, type SelectionMark } from './RoundTable.tsx';

type DayData = {
  rounds: StoredClubRound[];
  directory: DirectoryEntry[];
  /** 公開された立ち順。区分ごと */
  lineups: { part: Part; groups: string[][] }[];
  selectionNames: string[];
  /** 名前の下に出す、選考での状態 */
  marks: ReadonlyMap<string, SelectionMark>;
  /** 補充の立ちで記録できる人（理由があり、補充の期間中で、まだ射が足りない人） */
  supplementCandidates: SupplementCandidate[];
};
type SupplementCandidate = {
  id: string;
  name: string;
  remainingShots: number;
  selectionName: string;
};
/** 保存の状態。画面の上にまとめて出す */
type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';
type Mode = 'regular' | 'supplement';
const draftKey = (date: string, part: Part, tachi: number, round: number) =>
  `club-tachi:${date}:${part}:${tachi}:${round}`;
/** 区分を選べるようにしておく順 */
const PART_CHOICES: readonly Part[] = ['whole', 'first', 'second'];
const SAVE_BAR_LABELS: Record<SaveState, string> = {
  saved: '✓ 入力はすべて保存されています',
  saving: '保存しています…',
  unsaved: '保存待ちの入力があります。まもなく自動で保存します',
  error: '保存できていない回があります。通信を確かめて、その回の「いま保存する」を押してください',
};
const CLUB_SAVE_DELAY_MS = 1500;
const ROUND_PROGRESS_LABELS = { done: '記録済み', recording: '記録中', empty: 'まだ' } as const;
type RoundProgress = keyof typeof ROUND_PROGRESS_LABELS;
function roundProgress(round: ClubRound): RoundProgress {
  const shots = round.archers.flatMap((archer) => archer.shots);
  if (shots.length > 0 && shots.every((shot) => shot !== null)) return 'done';
  return shots.some((shot) => shot !== null) ? 'recording' : 'empty';
}
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
const blankArcher = (person: DirectoryEntry, position: string): ClubArcher => ({
  memberId: person.id,
  name: person.name,
  position,
  shots: [null, null, null, null],
});
const sameRound = (a: ClubRound, b: ClubRound) =>
  JSON.stringify([
    a.date,
    a.part,
    a.tachi,
    a.round,
    a.supplemental,
    a.archers.map((person) => [person.memberId, person.name, person.position, ...person.shots]),
  ]) ===
  JSON.stringify([
    b.date,
    b.part,
    b.tachi,
    b.round,
    b.supplemental,
    b.archers.map((person) => [person.memberId, person.name, person.position, ...person.shots]),
  ]);

function RoundEditor({
  record,
  directory,
  marks,
  reload,
  onRemoved,
  removable,
  pickable,
  onStatus,
}: {
  record: ClubRound & { revision?: number; updatedAt?: string; updatedBy?: string | null };
  directory: DirectoryEntry[];
  marks: ReadonlyMap<string, SelectionMark>;
  reload: () => Promise<unknown>;
  /** 表で選べる人・足せる人。なければ名簿の全員 */
  pickable?: DirectoryEntry[];
  /** 保存の状態が変わったとき（画面の上の表示に使う） */
  onStatus?: (key: string, state: SaveState | null) => void;
  /** 消したあと。その回の表を空に戻し、いちばん後ろの回なら回数を減らす */
  onRemoved: () => void;
  /** 保存していない空の回を消せるか（いちばん後ろの回だけ。ほかは場所を空けておく） */
  removable: boolean;
}) {
  const key = draftKey(record.date, record.part, record.tachi, record.round);
  const clean: ClubRound = useMemo(
    () => ({
      date: record.date,
      part: record.part,
      tachi: record.tachi,
      round: record.round,
      supplemental: record.supplemental,
      archers: record.archers,
    }),
    [record],
  );
  const cached = useMemo((): { record: ClubRound; base: number | null } | null => {
    try {
      const saved = localStorage.getItem(key);
      return saved ? (JSON.parse(saved) as { record: ClubRound; base: number | null }) : null;
    } catch {
      return null;
    }
  }, [key]);
  const [draft, setDraft] = useState<ClubRound>(cached?.record ?? clean);
  const [base, setBase] = useState<number | null>(cached ? cached.base : (record.revision ?? null));
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [sending, setSending] = useState(false);
  const [focused, setFocused] = useState<[number, number] | null>(null);
  const saveRef = useRef<(() => Promise<void>) | null>(null);
  const savingRef = useRef(false);
  const root = useRef<HTMLElement>(null);
  const previousClean = useRef(clean);
  const { flashing, mark } = useSavedFlash();
  const dirty = !sameRound(draft, clean);
  useEffect(() => {
    const remoteChanged =
      record.revision === undefined ? base !== null : record.revision > (base ?? 0);
    if (!savingRef.current && remoteChanged) {
      if (sameRound(draft, previousClean.current)) {
        setDraft(clean);
        setBase(record.revision ?? null);
      } else setConflict(true);
    }
    previousClean.current = clean;
  }, [record.revision, base, draft, clean]);
  const update = (next: ClubRound) => {
    setDraft(next);
    localStorage.setItem(key, JSON.stringify({ record: next, base }));
  };
  const updateArchers = (archers: ClubArcher[]) =>
    update({
      ...draft,
      archers: archers.map((archer, index) => ({
        ...archer,
        position: groupPositionName(index, archers.length),
      })),
    });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const element = event.target as HTMLElement;
      if (
        !focused ||
        !root.current?.contains(element) ||
        element.matches('input, select, textarea, [contenteditable=true]')
      )
        return;
      const key = event.key.toLowerCase();
      const value: Shot | undefined =
        key === 'f' || key === 'z'
          ? 1
          : key === 'd' || key === 'x'
            ? 0
            : key === 's' || key === 'c'
              ? null
              : undefined;
      if (value !== undefined) {
        event.preventDefault();
        const [column, shot] = focused;
        const archers = draft.archers.map((archer, index) => {
          if (index !== column) return archer;
          const shots = [...archer.shots] as ClubArcher['shots'];
          shots[shot] = value;
          return { ...archer, shots };
        });
        const next = { ...draft, archers };
        setDraft(next);
        localStorage.setItem(key, JSON.stringify({ record: next, base }));
        return;
      }
      const steps: Record<string, [number, number]> = {
        ArrowLeft: [1, 0],
        ArrowRight: [-1, 0],
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
      };
      const step = steps[event.key];
      if (!step) return;
      event.preventDefault();
      const next: [number, number] = [
        Math.min(draft.archers.length - 1, Math.max(0, focused[0] + step[0])),
        Math.min(3, Math.max(0, focused[1] + step[1])),
      ];
      root.current
        .querySelector<HTMLButtonElement>(`[data-club-cell="${next[0]}:${next[1]}"]`)
        ?.focus();
      setFocused(next);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [draft, focused, key, base]);
  const save = useCallback(
    async (baseRevision: number | null = base) => {
      if (savingRef.current) return;
      savingRef.current = true;
      setSending(true);
      setError('');
      localStorage.setItem(`${key}:pending`, '1');
      try {
        const reply = await callAction<{ conflict: boolean; revision?: number }>(
          'club-tachi-save',
          {
            record: draft,
            baseRevision,
          },
        );
        if (reply.conflict) {
          localStorage.removeItem(`${key}:pending`);
          setConflict(true);
          return;
        }
        localStorage.removeItem(key);
        localStorage.removeItem(`${key}:pending`);
        setBase(reply.revision ?? null);
        setConflict(false);
        mark();
        await reload();
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        savingRef.current = false;
        setSending(false);
      }
    },
    [draft, base, key, reload, mark],
  );
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    if (!dirty || conflict) return;
    const timer = window.setTimeout(() => {
      void saveRef.current?.();
    }, CLUB_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft, dirty, conflict]);
  useEffect(() => {
    const retry = async () => {
      if (!localStorage.getItem(`${key}:pending`)) return;
      try {
        const reply = await callAction<{ conflict: boolean; revision?: number }>(
          'club-tachi-save',
          { record: draft, baseRevision: base },
        );
        if (reply.conflict) {
          localStorage.removeItem(`${key}:pending`);
          setConflict(true);
          return;
        }
        localStorage.removeItem(key);
        localStorage.removeItem(`${key}:pending`);
        setBase(reply.revision ?? null);
        await reload();
      } catch (cause) {
        setError(messageOf(cause));
      }
    };
    const onOnline = () => {
      void retry();
    };
    window.addEventListener('online', onOnline);
    if (navigator.onLine && localStorage.getItem(`${key}:pending`)) void retry();
    return () => window.removeEventListener('online', onOnline);
  }, [draft, base, key, reload]);
  const remove = async () => {
    if (base === null) {
      localStorage.removeItem(key);
      localStorage.removeItem(`${key}:pending`);
      onRemoved();
      return;
    }
    setSending(true);
    setError('');
    try {
      const reply = await callAction<{ conflict: boolean }>('club-tachi-delete', {
        date: record.date,
        part: record.part,
        tachi: record.tachi,
        round: record.round,
        baseRevision: base,
      });
      if (reply.conflict) {
        setConflict(true);
        return;
      }
      localStorage.removeItem(key);
      await reload();
      onRemoved();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSending(false);
    }
  };
  // 競合の2択。いま保存されている内容を読み直してから、戻すか上書きするかを決める
  const resolve = async (choice: 'restore' | 'overwrite') => {
    try {
      const latest = (await loadClubRounds(record.date)).find(
        (entry) =>
          entry.part === record.part &&
          entry.tachi === record.tachi &&
          entry.round === record.round,
      );
      const revision = latest?.revision ?? null;
      if (choice === 'restore') {
        localStorage.removeItem(key);
        localStorage.removeItem(`${key}:pending`);
        if (latest) setDraft(latest);
        setBase(revision);
        setConflict(false);
        setError('');
      } else {
        setBase(revision);
        await save(revision);
      }
      await reload();
    } catch (cause) {
      setError(messageOf(cause));
    }
  };
  const people = pickable ?? directory;
  const failed = error !== '' && !conflict;
  const state: SaveState = failed ? 'error' : sending ? 'saving' : dirty ? 'unsaved' : 'saved';
  useEffect(() => {
    onStatus?.(key, state);
    return () => onStatus?.(key, null);
  }, [key, state, onStatus]);
  const savedBy = directory.find((person) => person.id === record.updatedBy)?.name ?? '管理者';
  const savedAt = record.updatedAt && timeOf(record.updatedAt);
  const progress = roundProgress(draft);
  const saveState = sending
    ? '保存中…'
    : failed
      ? '保存できていません'
      : dirty
        ? '入力あり（まもなく自動で保存します）'
        : savedAt
          ? `保存済み ${savedAt}（${savedBy}）`
          : '保存するものはありません';
  const canRemove =
    base !== null ||
    (removable && draft.archers.every((archer) => archer.shots.every((shot) => shot === null)));
  return (
    <section ref={root} className={flashing ? 'club-round-card flash' : 'club-round-card'}>
      <header className="club-round-head">
        <h3>{draft.round}回目</h3>
        <span className="club-round-state">
          <span>{ROUND_PROGRESS_LABELS[progress]}</span>
          <span className={`club-save-badge club-save-${state}`}>
            {state === 'saved'
              ? '保存済み'
              : state === 'saving'
                ? '保存中…'
                : state === 'error'
                  ? '未保存'
                  : '保存待ち'}
          </span>
        </span>
      </header>
      <RoundTable
        record={draft}
        directory={people}
        marks={marks}
        editable
        onChange={updateArchers}
        onFocus={(archer, shot) => setFocused([archer, shot])}
      />
      {conflict && (
        <div className="club-conflict" role="alert">
          <p>
            {savedBy}さんが先に保存しました{savedAt && `（${savedAt}）`}。どちらを残しますか。
          </p>
          <div className="club-conflict-actions">
            <button
              type="button"
              className="small secondary"
              onClick={() => void resolve('restore')}
            >
              保存されている内容に戻す
            </button>
            <button type="button" className="small" onClick={() => void resolve('overwrite')}>
              この端末の入力で上書き
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <footer className="club-round-foot">
        <span className={`save-state club-save-text-${state}`} role="status">
          {saveState}
        </span>
        <div className="club-round-actions">
          {(state === 'unsaved' || state === 'error') && (
            <button
              type="button"
              className="small"
              disabled={sending || conflict}
              onClick={() => void save()}
            >
              いま保存する
            </button>
          )}
          <select
            aria-label="部員を足す"
            value=""
            disabled={draft.archers.length >= MAX_CLUB_GROUP_SIZE}
            onChange={(event) => {
              const person = directory.find((candidate) => candidate.id === event.target.value);
              if (person) updateArchers([...draft.archers, blankArcher(person, '')]);
            }}
          >
            <option value="">＋人を足す</option>
            {people
              .filter(
                (person) =>
                  (person.status === 'active' || person.status === 'retired') &&
                  !draft.archers.some((archer) => archer.memberId === person.id),
              )
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
          </select>
          {canRemove && (
            <ConfirmButton
              label={base === null ? '空の回を消す' : 'この回を消す'}
              className="small secondary"
              disabled={sending}
              onConfirm={() => void remove()}
            />
          )}
        </div>
      </footer>
    </section>
  );
}

/** 区分が複数ある日は、前半・後半を並べる順 */
const PART_ORDER: readonly Part[] = ['first', 'second', 'whole'];

export function ClubTachiSection({ today }: { today: string }) {
  const [date, setDate] = useState(today);
  const [chosen, setChosen] = useState<{ part: Part | null; tachi: number }>({
    part: null,
    tachi: 1,
  });
  /** 公開された立ち順も記録もない日に、記録する区分 */
  const [pickedPart, setPickedPart] = useState<Part>('whole');
  const [roundCount, setRoundCount] = useState(1);
  /** 消した回の表を、空の状態から作り直すための印（回ごと） */
  const [resets, setResets] = useState<Readonly<Record<string, number>>>({});
  const [mode, setMode] = useState<Mode>('regular');
  /** 補充の立ちを、保存したものに足して出す数 */
  const [supplementExtra, setSupplementExtra] = useState(0);
  /** 画面に出ている回ごとの保存の状態（空の回は含めない） */
  const [saveStates, setSaveStates] = useState<Readonly<Record<string, SaveState>>>({});
  const changes = useChanges('club-tachi');
  const onStatus = useCallback((key: string, state: SaveState | null) => {
    setSaveStates((before) => {
      if ((before[key] ?? null) === state) return before;
      const next = { ...before };
      if (state) next[key] = state;
      else delete next[key];
      return next;
    });
  }, []);
  const load = useCallback(async (): Promise<DayData> => {
    const [rounds, directory, lineups, selections] = await Promise.all([
      loadClubRounds(date),
      loadDirectory(),
      loadPublishedClubLineups(date),
      loadSelections(),
    ]);
    // 選考の期間中の人は進み具合を、期間が終わった日は補充できる人を調べる
    const relevant = selections.filter(
      (selection) => selection.from <= date && date <= selection.supplementUntil,
    );
    const selectionRounds = relevant.length
      ? await loadClubRounds(relevant.map((selection) => selection.from).sort()[0]!, date)
      : rounds;
    const marks = new Map<string, SelectionMark>();
    const supplementCandidates: SupplementCandidate[] = [];
    for (const selection of relevant) {
      for (const result of selectionResults(selection, selectionRounds, date)) {
        const id = result.member.memberId;
        if (date <= selection.to) {
          if (!marks.has(id))
            marks.set(
              id,
              result.remainingShots === 0
                ? { label: '引き終え', finished: true }
                : { label: `選考中 あと${result.remainingShots}射`, finished: false },
            );
        } else if (result.member.hasReason && result.remainingShots > 0) {
          supplementCandidates.push({
            id,
            name: result.member.name,
            remainingShots: result.remainingShots,
            selectionName: selection.name,
          });
        }
      }
    }
    return {
      rounds,
      directory,
      lineups,
      selectionNames: selections
        .filter((selection) => selection.from <= date && date <= selection.to)
        .map((selection) => selection.name),
      marks,
      supplementCandidates,
    };
  }, [date]);
  const { data, error, reload } = useRemote(load);
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);

  const regularRounds = useMemo(
    () => data?.rounds.filter((round) => round.tachi < SUPPLEMENT_TACHI_BASE) ?? [],
    [data],
  );
  const supplementRounds = useMemo(
    () => data?.rounds.filter((round) => round.tachi >= SUPPLEMENT_TACHI_BASE) ?? [],
    [data],
  );
  const supplementCount = Math.max(
    supplementExtra,
    ...supplementRounds.map((round) => round.tachi - SUPPLEMENT_TACHI_BASE + 1),
    data?.supplementCandidates.length ? 1 : 0,
  );
  const supplementMarks = useMemo(
    () =>
      new Map<string, SelectionMark>(
        (data?.supplementCandidates ?? []).map((person) => [
          person.id,
          { label: `補充 あと${person.remainingShots}射`, finished: false },
        ]),
      ),
    [data],
  );
  const states = Object.values(saveStates);
  const overall: SaveState = states.includes('error')
    ? 'error'
    : states.includes('saving')
      ? 'saving'
      : states.includes('unsaved')
        ? 'unsaved'
        : 'saved';
  useEffect(() => {
    if (overall === 'saved') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [overall]);
  const hasDayParts = !!data && (data.lineups.length > 0 || regularRounds.length > 0);
  // その日の区分。立ち順か記録がある区分を、前半 → 後半 → 全体の順に出す。何もない日は、選んだ区分
  const dayParts: Part[] = hasDayParts
    ? PART_ORDER.filter(
        (candidate) =>
          data.lineups.some((lineup) => lineup.part === candidate) ||
          regularRounds.some((round) => round.part === candidate),
      )
    : [pickedPart];
  const part =
    chosen.part && dayParts.includes(chosen.part) ? chosen.part : (dayParts[0] ?? 'whole');
  const tachi = chosen.part === part ? chosen.tachi : 1;
  const groupsOf = (target: Part) =>
    data?.lineups.find((lineup) => lineup.part === target)?.groups ?? [];
  const roundsOf = (target: Part) => regularRounds.filter((round) => round.part === target);
  // 立ちの数は、区分ごとに数える
  const tachiCount = (target: Part) =>
    Math.max(
      1,
      target === part ? tachi : 1,
      groupsOf(target).length,
      ...roundsOf(target).map((round) => round.tachi),
    );
  // 今日の回数は、保存済みのいちばん多い回数より少なくしない
  const dayRoundCount = Math.max(roundCount, ...regularRounds.map((round) => round.round));
  const visibleCount = Math.max(
    dayRoundCount,
    ...roundsOf(part)
      .filter((round) => round.tachi === tachi)
      .map((round) => round.round),
  );
  const names = new Map(data?.directory.map((person) => [person.id, person.name]) ?? []);
  const tachiLabel = (target: Part, number: number) =>
    dayParts.length > 1 ? `${PART_LABELS[target]} ${number}立ち目` : `${number}立ち目`;
  const template = (round: number): ClubRound => ({
    date,
    part,
    tachi,
    round,
    supplemental: false,
    archers: archersFromLineup(groupsOf(part)[tachi - 1] ?? [], names),
  });
  const tachiSummary = (target: Part, number: number) => {
    const saved = roundsOf(target).filter((round) => round.tachi === number);
    const people = Math.max(
      groupsOf(target)[number - 1]?.length ?? 0,
      ...saved.map((round) => round.archers.length),
    );
    const progress = saved.map(roundProgress);
    const state =
      progress.length === 0
        ? 'まだ'
        : progress.every((entry) => entry === 'done')
          ? `${saved.length}回 記録済み`
          : `${progress.findIndex((entry) => entry !== 'done') + 1}回目を記録中`;
    return people ? `${people}人・${state}` : state;
  };
  return (
    <div className="club-recorder">
      <div className="date-pager club-recorder-pager">
        <button type="button" aria-label="前の日" onClick={() => setDate(addDays(date, -1))}>
          ‹
        </button>
        <span className="club-date-choice">
          <span className="club-date-line">
            <strong>{dateWithWeekday(date)}</strong>
            {!!data?.selectionNames.length && (
              <span className="club-selection-badge">選考：{data.selectionNames.join('・')}</span>
            )}
          </span>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value)}
            aria-label="記録の日付"
          />
        </span>
        <button
          type="button"
          aria-label="次の日"
          disabled={date >= today}
          onClick={() => setDate(addDays(date, 1))}
        >
          ›
        </button>
      </div>
      <div className="club-save-bar-wrap">
        <ChoiceRow
          label="記録の種類"
          options={{ regular: '普段の立ち', supplement: '補充' }}
          value={mode}
          onChange={setMode}
        />
        <p className={`club-save-bar club-save-text-${overall}`} role="status">
          {SAVE_BAR_LABELS[overall]}
        </p>
      </div>
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <Skeleton shape="blocks" />}
      {data && mode === 'regular' && (
        <div className="club-recorder-work">
          <nav className="club-tachi-list" aria-label="立ち">
            {!hasDayParts && (
              <label className="club-part-pick">
                区分
                <select
                  value={pickedPart}
                  onChange={(event) => {
                    setPickedPart(event.target.value as Part);
                    setChosen({ part: null, tachi: 1 });
                  }}
                >
                  {PART_CHOICES.map((choice) => (
                    <option key={choice} value={choice}>
                      {PART_LABELS[choice]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {dayParts.flatMap((target) =>
              Array.from({ length: tachiCount(target) }, (_, index) => index + 1).map((number) => (
                <button
                  type="button"
                  key={`${target}:${number}`}
                  className="club-tachi-item"
                  aria-pressed={target === part && number === tachi}
                  onClick={() => setChosen({ part: target, tachi: number })}
                >
                  {tachiLabel(target, number)}
                  <small>{tachiSummary(target, number)}</small>
                </button>
              )),
            )}
            <button
              type="button"
              className="club-tachi-item club-tachi-add"
              onClick={() => setChosen({ part, tachi: tachiCount(part) + 1 })}
            >
              ＋立ちを足す
            </button>
            <div className="club-round-count">
              <span>今日の回数</span>
              <div className="club-stepper">
                <button
                  type="button"
                  aria-label="回数を減らす"
                  disabled={
                    dayRoundCount <= Math.max(1, ...regularRounds.map((round) => round.round))
                  }
                  onClick={() => setRoundCount(dayRoundCount - 1)}
                >
                  −
                </button>
                <b>{dayRoundCount}回</b>
                <button
                  type="button"
                  aria-label="回数を増やす"
                  onClick={() => setRoundCount(dayRoundCount + 1)}
                >
                  ＋
                </button>
              </div>
              <small>全部の立ちに、この回数の表を出します</small>
            </div>
          </nav>
          <div className="club-recorder-main">
            <h3 className="club-recorder-title">{tachiLabel(part, tachi)}</h3>
            <div className="club-round-grid">
              {Array.from({ length: visibleCount }, (_, index) => index + 1).map((number) => {
                const saved = regularRounds.find(
                  (entry) => entry.part === part && entry.tachi === tachi && entry.round === number,
                );
                const slot = draftKey(date, part, tachi, number);
                // ほかの立ちに保存した回が残っている番号までは、回数を減らせない
                const keptElsewhere = Math.max(
                  1,
                  ...regularRounds
                    .filter(
                      (entry) =>
                        !(entry.part === part && entry.tachi === tachi && entry.round === number),
                    )
                    .map((entry) => entry.round),
                );
                const last = number === visibleCount && number > keptElsewhere;
                return (
                  <RoundEditor
                    key={`${slot}:${resets[slot] ?? 0}`}
                    record={saved ?? template(number)}
                    directory={data.directory}
                    marks={data.marks}
                    onStatus={onStatus}
                    reload={reload}
                    removable={last}
                    onRemoved={() => {
                      // 消した回は空の表に戻す。いちばん後ろの回なら、回数も減らす（番号は隠さない）
                      setResets((before) => ({ ...before, [slot]: (before[slot] ?? 0) + 1 }));
                      if (last) setRoundCount(Math.max(1, keptElsewhere, number - 1));
                    }}
                  />
                );
              })}
              <button
                type="button"
                className="club-round-add"
                onClick={() => setRoundCount(visibleCount + 1)}
              >
                ＋ {visibleCount + 1}回目を足す
              </button>
            </div>
            <p className="club-key-help">
              キーボード：<kbd>←</kbd>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              <kbd>→</kbd> で移動、<kbd>F</kbd>・<kbd>Z</kbd> ＝○、<kbd>D</kbd>・<kbd>X</kbd> ＝×、
              <kbd>S</kbd>・<kbd>C</kbd> ＝消す
            </p>
          </div>
        </div>
      )}
      {data && mode === 'supplement' && (
        <div className="club-supplement">
          <p className="club-supplement-help">
            補充は、理由がある人が選考の終了日のあとに、足りない射を引く記録です。普段の立ちとは別に、ここで記録します。
          </p>
          {data.supplementCandidates.length > 0 ? (
            <ul className="club-supplement-people">
              {data.supplementCandidates.map((person) => (
                <li key={`${person.selectionName}:${person.id}`}>
                  <strong>{person.name}</strong>
                  <span>
                    あと{person.remainingShots}射（{person.selectionName}）
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">
              この日に補充できる人はいません。理由がある人が、選考の終了日の翌日から補充の期限までの間に出ます。
            </p>
          )}
          <div className="club-round-grid">
            {Array.from({ length: supplementCount }, (_, index) => index).map((index) => {
              const tachiNumber = SUPPLEMENT_TACHI_BASE + index;
              const saved = supplementRounds.find(
                (entry) => entry.tachi === tachiNumber && entry.round === 1,
              );
              const slot = draftKey(date, 'whole', tachiNumber, 1);
              const record: ClubRound = saved ?? {
                date,
                part: 'whole',
                tachi: tachiNumber,
                round: 1,
                supplemental: true,
                archers: [],
              };
              const candidateIds = new Set(data.supplementCandidates.map((person) => person.id));
              const pickable = data.directory.filter(
                (person) =>
                  candidateIds.has(person.id) ||
                  record.archers.some((archer) => archer.memberId === person.id),
              );
              return (
                <div key={slot} className="club-supplement-group">
                  <h3>補充の立ち {index + 1}</h3>
                  <RoundEditor
                    key={`${slot}:${resets[slot] ?? 0}`}
                    record={record}
                    directory={data.directory}
                    pickable={pickable}
                    marks={supplementMarks}
                    reload={reload}
                    removable={index === supplementCount - 1}
                    onStatus={onStatus}
                    onRemoved={() => {
                      setResets((before) => ({ ...before, [slot]: (before[slot] ?? 0) + 1 }));
                      if (index === supplementCount - 1) setSupplementExtra(Math.max(0, index));
                    }}
                  />
                </div>
              );
            })}
            <button
              type="button"
              className="club-round-add"
              onClick={() => setSupplementExtra(supplementCount + 1)}
            >
              ＋ 補充の立ちを足す
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
