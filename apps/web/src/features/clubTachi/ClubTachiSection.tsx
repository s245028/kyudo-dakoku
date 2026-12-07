import {
  addDays,
  archersFromLineup,
  copySources,
  hasShots,
  replaceArcher,
  isSquadPart,
  PART_LABELS,
  selectionResults,
  SQUAD_PARTS,
  SQUAD_SCOPE_LABELS,
  squadLabel,
  squadPartOf,
  squadScopeOfPart,
  SUPPLEMENT_TACHI_BASE,
  withPositions,
  type ClubArcher,
  type ClubRound,
  type Part,
  type SquadDay,
  type SquadPart,
} from '@kyudo/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { callAction, messageOf } from '../../lib/api.ts';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { loadSquadDays } from '../../lib/calendarQueries.ts';
import {
  loadClubRounds,
  loadPublishedClubLineups,
  loadSelections,
  type PublishedClubLineup,
  type StoredClubRound,
} from '../../lib/clubTachiQueries.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadDirectory, loadExceptionsOn, type DirectoryEntry } from '../../lib/queries.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { EmptyTachiPanel, type CopyTarget } from './EmptyTachiPanel.tsx';
import { PickScreen } from './PickScreen.tsx';
import { RoundEditor } from './RoundEditor.tsx';
import { SquadRecorder } from './SquadRecorder.tsx';
import { SwapBoard } from './SwapBoard.tsx';
import {
  blankArcherLike,
  draftKey,
  recordingState,
  roundProgress,
  type SaveState,
} from './roundSupport.ts';
import type { SelectionMark } from './RoundTable.tsx';

type DayData = {
  /** どの日の記録か。日付を切り替えている間、前の日のものを出さないために使う */
  date: string;
  rounds: StoredClubRound[];
  directory: DirectoryEntry[];
  /** 公開された立ち順。区分ごと */
  lineups: PublishedClubLineup[];
  /** その日の強練（団体メンバーだけ。対象ごと） */
  squadDays: SquadDay[];
  selectionNames: string[];
  /** その日、欠席の連絡（承認待ちを含む）がある人 */
  absent: ReadonlySet<string>;
  /** 写す元にする、前の日々の記録 */
  recent: StoredClubRound[];
  /** 名前の下に出す、選考での状態 */
  marks: ReadonlyMap<string, SelectionMark>;
};
/** 区分を選べるようにしておく順 */
const PART_CHOICES: readonly Part[] = ['whole', 'first', 'second'];
/** 前の記録を写す元を探す日数 */
const COPY_LOOKBACK_DAYS = 60;
const SAVE_BAR_LABELS: Record<SaveState, string> = {
  saved: '✓ 入力はすべて保存されています',
  saving: '保存しています…',
  unsaved: '保存待ちの入力があります。まもなく自動で保存します',
  error: '保存できていない回があります。通信を確かめて、その回の「いま保存する」を押してください',
};
/** 区分が複数ある日は、前半・後半を並べる順 */
const PART_ORDER: readonly Part[] = ['first', 'second', 'whole'];

export function ClubTachiSection({ today }: { today: string }) {
  const [date, setDate] = useState(today);
  /** 記録する練習。ふだんの練習か、その日の強練（団体メンバーだけ）の1つ */
  const [view, setView] = useState<'regular' | SquadPart>('regular');
  const [chosen, setChosen] = useState<{ part: Part | null; tachi: number }>({
    part: null,
    tachi: 1,
  });
  /** 公開された立ち順も記録もない日に、記録する区分 */
  const [pickedPart, setPickedPart] = useState<Part>('whole');
  /** 今日の回数。全部の立ちに出す表の数 */
  const [roundCount, setRoundCount] = useState(1);
  /** 立ちごとに足した回数（「今日の回数」は変えない）。キーは日付・区分・立ち */
  const [ownRounds, setOwnRounds] = useState<Readonly<Record<string, number>>>({});
  /** 消した回の表を、空の状態から作り直すための印（回ごと） */
  const [resets, setResets] = useState<Readonly<Record<string, number>>>({});
  /** 画面に出ている回ごとの保存の状態（空の回は含めない） */
  const [saveStates, setSaveStates] = useState<Readonly<Record<string, SaveState>>>({});
  /** 「人を入れる」の全面の画面を開いているか */
  const [picking, setPicking] = useState(false);
  /** 開くたびに、その時点の記録から並べ直すための番号 */
  const [pickSerial, setPickSerial] = useState(0);
  /** 空の表から始める立ち（キーは日付・区分・立ち）。人を入れる欄を出さない */
  const [blanks, setBlanks] = useState<Readonly<Record<string, true>>>({});
  /** 写したあとの知らせと、元に戻すための保存した回 */
  const [copied, setCopied] = useState<{
    label: string;
    saved: { tachi: number; round: number; revision: number | null }[];
    error: string;
  } | null>(null);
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
    const [rounds, directory, lineups, selections, squadDays, exceptions, recent] =
      await Promise.all([
        loadClubRounds(date),
        loadDirectory(),
        loadPublishedClubLineups(date),
        loadSelections(),
        loadSquadDays(date, date),
        loadExceptionsOn(date).catch(() => []),
        loadClubRounds(addDays(date, -COPY_LOOKBACK_DAYS), addDays(date, -1)),
      ]);
    // 選考の期間中の人の進み具合を調べる
    const relevant = selections.filter(
      (selection) => selection.from <= date && date <= selection.to,
    );
    const selectionRounds = relevant.length
      ? await loadClubRounds(relevant.map((selection) => selection.from).sort()[0]!, date)
      : rounds;
    const marks = new Map<string, SelectionMark>();
    for (const selection of relevant) {
      for (const result of selectionResults(selection, selectionRounds, date)) {
        const id = result.member.memberId;
        if (!marks.has(id))
          marks.set(
            id,
            result.remainingShots === 0
              ? { label: '終了', finished: true }
              : { label: `選考中 あと${result.remainingShots}射`, finished: false },
          );
      }
    }
    return {
      date,
      rounds,
      recent,
      absent: new Set(
        exceptions
          .filter(
            (entry) =>
              entry.kind === 'absent_notice' && entry.memberId && entry.approval !== 'rejected',
          )
          .map((entry) => entry.memberId!),
      ),
      directory,
      lineups,
      squadDays,
      selectionNames: selections
        .filter((selection) => selection.from <= date && date <= selection.to)
        .map((selection) => selection.name),
      marks,
    };
  }, [date]);
  const { data: loaded, error, reload } = useRemote(load);
  // 日付を切り替えた直後は、前の日の記録が残っている。別の日の記録を表に入れないよう、読み直すまで出さない
  const data = loaded?.date === date ? loaded : null;
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);

  const regularRounds = useMemo(
    () =>
      data?.rounds.filter(
        (round) => round.tachi < SUPPLEMENT_TACHI_BASE && !isSquadPart(round.part),
      ) ?? [],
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
  const hasDayParts =
    !!data &&
    (data.lineups.some((lineup) => !isSquadPart(lineup.part)) || regularRounds.length > 0);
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
  // 立ちごとの、保存済みのいちばん後ろの回
  const savedLast = (target: Part, number: number) =>
    Math.max(
      0,
      ...roundsOf(target)
        .filter((round) => round.tachi === number)
        .map((round) => round.round),
    );
  // 今日の回数は、どの立ちにも保存してある回数より少なくしない（一部の立ちだけ足した回は含めない）
  const commonSaved = Math.min(
    ...dayParts.flatMap((target) =>
      Array.from({ length: tachiCount(target) }, (_, index) => savedLast(target, index + 1)),
    ),
  );
  const dayRoundCount = Math.max(roundCount, commonSaved);
  const ownKey = `${date}:${part}:${tachi}`;
  // この立ちの表の数。この立ちだけに足した回と、保存してある回も出す
  const visibleCount = Math.max(dayRoundCount, savedLast(part, tachi), ownRounds[ownKey] ?? 0);
  const names = new Map(data?.directory.map((person) => [person.id, person.name]) ?? []);
  const tachiLabel = (target: Part, number: number) =>
    dayParts.length > 1 ? `${PART_LABELS[target]} ${number}立ち目` : `${number}立ち目`;
  // 立ち順がない日は、保存してある1回目の人と並びを、2回目以降の表の初めにする（○×は空）
  const carriedArchers = (round: number): ClubArcher[] => {
    if (round <= 1) return [];
    const first = roundsOf(part)
      .filter((entry) => entry.tachi === tachi && entry.round < round && entry.archers.length > 0)
      .sort((a, b) => a.round - b.round)[0];
    return first ? withPositions(first.archers.map((archer) => blankArcherLike(archer))) : [];
  };
  const template = (round: number): ClubRound => {
    const lineup = groupsOf(part)[tachi - 1] ?? [];
    return {
      date,
      part,
      tachi,
      round,
      supplemental: false,
      archers: lineup.length ? archersFromLineup(lineup, names) : carriedArchers(round),
    };
  };
  // 強練の並べ方で作った立ち順（部員全員の日）には、スタメンと控えの入れ替えを出す
  const swapLineup = data?.lineups.find((lineup) => lineup.part === part);
  const swapState = recordingState(roundsOf(part), swapLineup?.groups.length ?? 0);
  /** その日の強練（団体メンバーだけ）の区分。立ち順・記録・予定のどれかがあるもの */
  const squadParts: SquadPart[] = data
    ? SQUAD_PARTS.filter(
        (candidate) =>
          data.lineups.some((lineup) => lineup.part === candidate) ||
          data.rounds.some((round) => round.part === candidate) ||
          data.squadDays.some((day) => squadPartOf(day.event.squad) === candidate),
      )
    : [];
  const squadLabelOf = (target: SquadPart) => {
    const day = data?.squadDays.find((entry) => squadPartOf(entry.event.squad) === target);
    return day ? squadLabel(day.event) : `${SQUAD_SCOPE_LABELS[squadScopeOfPart(target)]}強練`;
  };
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
  /** 保存した立ちの記録に、人と並びだけを入れる（○×は空）。すでに人がいる立ち・回は、そのまま */
  const writePeople = async (targets: CopyTarget[], label: string) => {
    const saved: { tachi: number; round: number; revision: number | null }[] = [];
    const slots: string[] = [];
    try {
      for (const target of targets) {
        if (roundsOf(part).some((entry) => entry.tachi === target.tachi && entry.archers.length)) {
          continue;
        }
        const archers: ClubArcher[] = withPositions(
          target.memberIds.flatMap((id) => {
            const name = names.get(id);
            return name
              ? [
                  {
                    memberId: id,
                    name,
                    position: '',
                    shots: [null, null, null, null] as ClubArcher['shots'],
                  },
                ]
              : [];
          }),
        );
        if (archers.length === 0) continue;
        for (let round = 1; round <= Math.max(1, dayRoundCount); round += 1) {
          if (
            roundsOf(part).some((entry) => entry.tachi === target.tachi && entry.round === round)
          ) {
            continue;
          }
          const record: ClubRound = {
            date,
            part,
            tachi: target.tachi,
            round,
            supplemental: false,
            archers,
          };
          const reply = await callAction<{ conflict: boolean; revision?: number }>(
            'club-tachi-save',
            { record, baseRevision: null },
          );
          if (reply.conflict) throw new Error('ほかの人が先に保存しました。開き直してください。');
          const key = draftKey(date, part, target.tachi, round);
          localStorage.removeItem(key);
          localStorage.removeItem(`${key}:pending`);
          slots.push(key);
          saved.push({ tachi: target.tachi, round, revision: reply.revision ?? null });
        }
      }
      setResets((before) => {
        const next = { ...before };
        for (const slot of slots) next[slot] = (next[slot] ?? 0) + 1;
        return next;
      });
      setCopied({ label, saved, error: '' });
    } catch (cause) {
      setCopied({ label: '', saved: [], error: messageOf(cause) });
    }
    await reload();
  };
  const undoCopy = async () => {
    if (!copied) return;
    try {
      for (const entry of copied.saved) {
        const reply = await callAction<{ conflict: boolean }>('club-tachi-delete', {
          date,
          part,
          tachi: entry.tachi,
          round: entry.round,
          baseRevision: entry.revision,
        });
        if (reply.conflict) throw new Error('そのあと直されているので、元には戻せません。');
        const key = draftKey(date, part, entry.tachi, entry.round);
        localStorage.removeItem(key);
        setResets((before) => ({ ...before, [key]: (before[key] ?? 0) + 1 }));
      }
      setCopied(null);
    } catch (cause) {
      setCopied({ ...copied, error: messageOf(cause) });
    }
    await reload();
  };
  /** ほかの立ちの同じ回の表で、その人を `giveBackId` に替える（人の入れ替えの、相手側） */
  const takeFrom = (round: number) => async (memberId: string, giveBackId: string) => {
    const source = regularRounds.find(
      (entry) =>
        entry.part === part &&
        entry.tachi !== tachi &&
        entry.round === round &&
        entry.archers.some((archer) => archer.memberId === memberId),
    );
    if (!source) return 'その人は、この回のほかの立ちの表にいません。';
    const at = source.archers.findIndex((archer) => archer.memberId === memberId);
    if (hasShots(source.archers[at]!)) return 'その人の○×が入っています。先に外してください。';
    const giveName = names.get(giveBackId);
    if (!giveName) return '部員が見つかりません。';
    try {
      const reply = await callAction<{ conflict: boolean }>('club-tachi-save', {
        record: {
          date: source.date,
          part: source.part,
          tachi: source.tachi,
          round: source.round,
          supplemental: source.supplemental,
          archers: replaceArcher(
            source.archers,
            at,
            { memberId: giveBackId, name: giveName },
            false,
          ),
        },
        baseRevision: source.revision,
      });
      if (reply.conflict) return 'ほかの人が先に保存しました。開き直してください。';
      await reload();
      return null;
    } catch (cause) {
      return messageOf(cause);
    }
  };
  /** この区分の、その日に保存した立ちの記録を全部消して、空に戻す（○×も消える） */
  const resetDay = async () => {
    try {
      for (const entry of roundsOf(part)) {
        const reply = await callAction<{ conflict: boolean }>('club-tachi-delete', {
          date,
          part,
          tachi: entry.tachi,
          round: entry.round,
          baseRevision: entry.revision,
        });
        if (reply.conflict) throw new Error('ほかの人が先に直しました。開き直してください。');
        const key = draftKey(date, part, entry.tachi, entry.round);
        localStorage.removeItem(key);
        localStorage.removeItem(`${key}:pending`);
        setResets((before) => ({ ...before, [key]: (before[key] ?? 0) + 1 }));
      }
      setCopied(null);
      setBlanks({});
      setChosen({ part, tachi: 1 });
    } catch (cause) {
      setCopied({ label: '', saved: [], error: messageOf(cause) });
    }
    await reload();
  };
  /** いちばん後ろの立ちを消す（保存した回があれば、それも消す）。立ち順で決まっている立ちは消せない */
  const removeTachi = async () => {
    try {
      for (const entry of roundsOf(part).filter((round) => round.tachi === tachi)) {
        const reply = await callAction<{ conflict: boolean }>('club-tachi-delete', {
          date,
          part,
          tachi,
          round: entry.round,
          baseRevision: entry.revision,
        });
        if (reply.conflict) throw new Error('ほかの人が先に直しました。開き直してください。');
        const key = draftKey(date, part, tachi, entry.round);
        localStorage.removeItem(key);
        localStorage.removeItem(`${key}:pending`);
        setResets((before) => ({ ...before, [key]: (before[key] ?? 0) + 1 }));
      }
      setOwnRounds((before) => {
        const next = { ...before };
        delete next[ownKey];
        return next;
      });
      setChosen({ part, tachi: tachi - 1 });
    } catch (cause) {
      setCopied({ label: '', saved: [], error: messageOf(cause) });
    }
    await reload();
  };
  const canRemoveTachi = tachi > 1 && tachi === tachiCount(part) && tachi > groupsOf(part).length;
  const elsewhere = new Map<string, string>();
  for (const entry of roundsOf(part)) {
    if (entry.tachi === tachi) continue;
    for (const archer of entry.archers) {
      if (archer.memberId && !elsewhere.has(archer.memberId)) {
        elsewhere.set(archer.memberId, `${entry.tachi}立ち目`);
      }
    }
  }
  const emptyHere =
    !roundsOf(part).some((entry) => entry.tachi === tachi && entry.archers.length > 0) &&
    template(1).archers.length === 0 &&
    !blanks[ownKey];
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
            // 今日より先の日は、サーバーが受け取らない
            onChange={(event) => {
              if (event.target.value && event.target.value <= today) setDate(event.target.value);
            }}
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
        <p className={`club-save-bar club-save-text-${overall}`} role="status">
          {SAVE_BAR_LABELS[overall]}
        </p>
      </div>
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <Skeleton shape="blocks" />}
      {data && squadParts.length > 0 && (
        <div className="seg club-squad-switch" role="group" aria-label="記録する練習">
          <button
            type="button"
            className={view === 'regular' ? 'seg-current' : undefined}
            aria-pressed={view === 'regular'}
            onClick={() => setView('regular')}
          >
            団練
          </button>
          {squadParts.map((squadPart) => (
            <button
              key={squadPart}
              type="button"
              className={view === squadPart ? 'seg-current' : undefined}
              aria-pressed={view === squadPart}
              onClick={() => setView(squadPart)}
            >
              {squadLabelOf(squadPart)}
            </button>
          ))}
        </div>
      )}
      {data && view !== 'regular' && squadParts.includes(view) && (
        <SquadRecorder
          date={date}
          part={view}
          label={squadLabelOf(view)}
          lineup={data.lineups.find((lineup) => lineup.part === view)}
          rounds={data.rounds.filter((round) => round.part === view)}
          allRounds={data.rounds}
          directory={data.directory}
          marks={data.marks}
          reload={reload}
          onStatus={onStatus}
        />
      )}
      {data && (view === 'regular' || !squadParts.includes(view)) && (
        <PickScreen
          key={`${date}:${part}:${pickSerial}`}
          open={picking}
          date={date}
          part={part}
          directory={data.directory}
          marks={data.marks}
          absent={data.absent}
          existing={roundsOf(part)}
          roundCount={dayRoundCount}
          selectionNames={data.selectionNames}
          onClose={() => setPicking(false)}
          onSaved={async (count, slots) => {
            setRoundCount(count);
            setResets((before) => {
              const next = { ...before };
              for (const slot of slots) next[slot] = (next[slot] ?? 0) + 1;
              return next;
            });
            await reload();
          }}
        />
      )}
      {data && (view === 'regular' || !squadParts.includes(view)) && (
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
                  disabled={dayRoundCount <= Math.max(1, commonSaved)}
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
            {roundsOf(part).length > 0 && (
              <div className="club-day-reset">
                <ConfirmButton
                  label="この日を空に戻す"
                  className="small secondary"
                  onConfirm={() => void resetDay()}
                />
                <small>
                  {dayParts.length > 1 ? PART_LABELS[part] : 'この日'}の全部の立ちと回を消します
                  {roundsOf(part).some((entry) =>
                    entry.archers.some((archer) => hasShots(archer)),
                  ) && '（入力した○×も消えます）'}
                </small>
              </div>
            )}
          </nav>
          <div className="club-recorder-main">
            <div className="club-recorder-titlebar">
              <h3 className="club-recorder-title">{tachiLabel(part, tachi)}</h3>
              {canRemoveTachi && (
                <ConfirmButton
                  label="この立ちを消す"
                  className="small secondary"
                  onConfirm={() => void removeTachi()}
                />
              )}
              <button
                type="button"
                className="small"
                onClick={() => {
                  setPickSerial((serial) => serial + 1);
                  setPicking(true);
                }}
              >
                人を入れる
              </button>
            </div>
            {copied && (copied.label || copied.error) && (
              <p className="club-copied" role="status">
                {copied.error ? (
                  <span className="form-error">{copied.error}</span>
                ) : (
                  <span>{copied.label}を写しました</span>
                )}
                {copied.label && (
                  <button type="button" className="small secondary" onClick={() => void undoCopy()}>
                    元に戻す
                  </button>
                )}
              </p>
            )}
            {emptyHere && (
              <EmptyTachiPanel
                tachi={tachi}
                tachiTotal={tachiCount(part)}
                sources={copySources(data.recent, date, part, isSquadPart)}
                lineupGroups={groupsOf(part)}
                nameOf={(id) => names.get(id) ?? '不明'}
                onCopy={writePeople}
                onPick={() => {
                  setPickSerial((serial) => serial + 1);
                  setPicking(true);
                }}
                onBlank={() => setBlanks((before) => ({ ...before, [ownKey]: true }))}
              />
            )}
            <div className="club-round-grid" hidden={emptyHere}>
              {Array.from({ length: visibleCount }, (_, index) => index + 1).map((number) => {
                const saved = regularRounds.find(
                  (entry) => entry.part === part && entry.tachi === tachi && entry.round === number,
                );
                const slot = draftKey(date, part, tachi, number);
                const seeded = !saved && template(number).archers.length > 0;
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
                    key={`${slot}:${resets[slot] ?? 0}:${seeded ? 's' : 'e'}`}
                    record={saved ?? template(number)}
                    directory={data.directory}
                    marks={data.marks}
                    context={{
                      absent: data.absent,
                      elsewhere,
                      onTakeFrom: takeFrom(number),
                    }}
                    onStatus={onStatus}
                    reload={reload}
                    removable={last}
                    onRemoved={() => {
                      // 消した回は空の表に戻す。いちばん後ろの回なら、回数も減らす（番号は隠さない）
                      setResets((before) => ({ ...before, [slot]: (before[slot] ?? 0) + 1 }));
                      if (!last) return;
                      // この立ちだけに足した回なら、その立ちの数だけ減らす
                      if (number > dayRoundCount) {
                        setOwnRounds((before) => ({ ...before, [ownKey]: number - 1 }));
                      } else setRoundCount(Math.max(1, keptElsewhere, number - 1));
                    }}
                  />
                );
              })}
              <button
                type="button"
                className="club-round-add"
                onClick={() =>
                  setOwnRounds((before) => ({ ...before, [ownKey]: visibleCount + 1 }))
                }
              >
                ＋ {visibleCount + 1}回目を足す
                <small>この立ちだけに足します</small>
              </button>
            </div>
            {swapLineup?.training &&
              swapLineup.roster &&
              swapState.startedRound > 0 &&
              !swapState.midRound && (
                <SwapBoard
                  date={date}
                  part={part}
                  kind={swapLineup.training}
                  groups={swapLineup.groups}
                  roster={swapLineup.roster}
                  allRounds={data.rounds}
                  partRounds={roundsOf(part)}
                  lastRound={swapState.startedRound}
                  nameOf={(id) => names.get(id) ?? ''}
                  reload={reload}
                />
              )}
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
    </div>
  );
}
