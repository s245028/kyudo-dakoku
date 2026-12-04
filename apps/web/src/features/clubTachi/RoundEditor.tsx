import {
  groupPositionName,
  MAX_GROUP_SIZE as MAX_CLUB_GROUP_SIZE,
  type ClubArcher,
  type ClubRound,
  type Shot,
} from '@kyudo/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { callAction, messageOf } from '../../lib/api.ts';
import { loadClubRounds } from '../../lib/clubTachiQueries.ts';
import type { DirectoryEntry } from '../../lib/queries.ts';
import { useSavedFlash } from '../../lib/useSavedFlash.ts';
import {
  blankArcher,
  draftKey,
  ROUND_PROGRESS_LABELS,
  roundProgress,
  sameRound,
  timeOf,
  type SaveState,
} from './roundSupport.ts';
import { RoundTable, type SelectionMark } from './RoundTable.tsx';

const CLUB_SAVE_DELAY_MS = 1500;

export function RoundEditor({
  record,
  directory,
  marks,
  reload,
  onRemoved,
  removable,
  pickable,
  onStatus,
  title,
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
  /** 見出し。なければ「N回目」 */
  title?: string;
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
        <h3>{title ?? `${draft.round}回目`}</h3>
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
