import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragMoveEvent,
} from '@dnd-kit/core';
import {
  arrangeLineupWith,
  arrangeTraining,
  canInsertBeside,
  dropInLineup,
  moveBetweenLineups,
  groupGenderLabels,
  groupRateRange,
  groupSizeOf,
  isAway,
  isLineupStale,
  lineupColumnCount,
  lineupColumnName,
  lineupColumnWarnings,
  LINEUP_FORMAT_LABELS,
  MAX_GROUP_SIZE,
  MAX_GROUPS,
  moveGroup,
  PART_LABELS,
  TRAINING_KIND_LABELS,
  isMarkedReserve,
  registeredIds,
  shuffleTrainingOthers,
  trainingGroupZones,
  trainingZoneLabel,
  type TrainingKind,
  type TrainingRosters,
  type TrainingZone,
  shuffleAcrossGroups,
  shuffleWithinGroups,
  toClockTime,
  type GroupSize,
  type Lineup,
  type LineupFormat,
  type LineupTarget,
  type LineupPart,
  squadLabel,
  isSquadPart,
  type SquadPart,
  type PracticeEvent,
  type SquadScope,
  type Participant,
  type Person,
} from '@kyudo/core';
import { useEffect, useState } from 'react';
import { Switch } from '../../components/Switch.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import {
  readLineupDraft,
  readLineupHistory,
  writeLineupDraft,
  writeLineupHistory,
  type LineupDraft,
  type LineupHistoryEntry,
} from '../../lib/lineupDraft.ts';
import { loadRates } from '../../lib/lineupRates.ts';
import type { SavedLineup } from '../../lib/lineupQueries.ts';
import { messageOf } from '../../lib/api.ts';
import { useAction } from '../../lib/useAction.ts';
import { useNow } from '../../lib/useNow.ts';
import { ArrangeSheet } from './ArrangeSheet.tsx';
import {
  CANDIDATE_LABELS,
  CANDIDATE_MODES,
  lineupCandidates,
  type CandidateMode,
} from './candidates.ts';
import { detectDrop } from './collision.ts';
import type { DropHint } from './DragTags.tsx';
import { parseDrop, parseGroup, type DropRef } from './dropIds.ts';
import { dropMessage } from './dropMessage.ts';
import { LineupBoard } from './LineupBoard.tsx';
import { LineupMenu } from './LineupMenu.tsx';
import { ORDER_LABELS, type ArrangeSettings } from './lineupSettings.ts';
import { MiddleBox } from './MiddleBox.tsx';
import { ParticipantSummary } from './ParticipantSummary.tsx';
import { RestShelf } from './RestShelf.tsx';
import { TagFace, type Tag } from './TagFace.tsx';

/** 戻せる操作の数 */
const HISTORY_LIMIT = 30;
/** 指で触れてからこの時間（ミリ秒）押し続けるとドラッグになる。すぐ動かすと画面が送られる */
const TOUCH_HOLD_MS = 100;
/** この距離（px）までのぶれは、押しただけとして扱う */
const MOVE_TOLERANCE_PX = 8;
/** 画面の上下の端からこの割合まで札を運ぶと、画面を送る */
const AUTO_SCROLL = { threshold: { x: 0, y: 0.12 } };
/** シャッフルのあとの知らせを出しておく時間（ミリ秒） */
const SHUFFLE_NOTE_MS = 8000;

/** 今日の強練1つぶん。`part` は立ち順の区分（対象ごと） */
export type SquadPlan = {
  part: SquadPart;
  event: PracticeEvent & { squad: SquadScope };
  pool: Participant[];
};

type LineupDayProps = {
  date: string;
  /** 練習のある区分（前半・後半・全体の順） */
  parts: LineupPart[];
  /** 今日の全参加者 */
  participants: Participant[];
  /** 名簿。参加者でなくなった人の名前を出すのに使う */
  members: readonly Person[];
  selectionAll: ReadonlySet<string>;
  selectionPending: ReadonlySet<string>;
  selectionCompleted: ReadonlySet<string>;
  selectionProgress: ReadonlyMap<string, string>;
  selectionActive: boolean;
  /** 今日が、強練の期間にあたる選考がある */
  trainingActive: boolean;
  /** メンバーを発表した日になった（それまで、強練の立ち順は公開できない） */
  trainingAnnounced: boolean;
  /** 強練の登録メンバー（スタメン・控え）。選考を扱う人にだけ読める */
  rosters: TrainingRosters;
  /** 今日の強練（団体メンバーだけ。対象ごとに最大3つ）。`pool` は団体メンバー（欠席を連絡した人は `absent`） */
  squads: SquadPlan[];
  /** 「強練の立ち順」から開いたとき、はじめから強練の区分を出す */
  startOnSquad?: boolean;
  lineups: SavedLineup[];
  defaultFormat: LineupFormat;
  /** 保存した内容を読み直す */
  onSaved: () => unknown;
};

/** 左右が広がる板の組。前半・後半があるときは1ページに上下で並べる */
export function LineupDay(props: LineupDayProps) {
  const { date, parts, participants, members, lineups, defaultFormat, onSaved } = props;
  const { squads } = props;
  const squadOf = (part: LineupPart) => squads.find((entry) => entry.part === part);
  const now = useNow();
  const action = useAction();
  /** ふだんの練習の区分と、その日の強練。見ているほうだけを画面に出す（編集の内容は両方残る） */
  const regularParts = parts.filter((part) => !isSquadPart(part));
  /** 見ている画面。ふだんの練習か、強練の1つ */
  const [view, setView] = useState<'regular' | SquadPart>(
    squads.length > 0 && (props.startOnSquad || regularParts.length === 0)
      ? squads[0]!.part
      : 'regular',
  );
  const visibleParts = parts.filter((part) =>
    view === 'regular' ? !isSquadPart(part) : part === view,
  );
  const twoParts =
    visibleParts.length === 2 && visibleParts[0] === 'first' && visibleParts[1] === 'second';
  const partLabel = (part: LineupPart) =>
    isSquadPart(part) ? (squadLabelOf(part) ?? '強練') : PART_LABELS[part];
  const squadLabelOf = (part: LineupPart) => {
    const found = squadOf(part);
    return found ? squadLabel(found.event) : null;
  };

  const savedOf = (part: LineupPart) => lineups.find((lineup) => lineup.part === part) ?? null;
  /** 保存していない編集。端末に残すので、ほかの画面を見ても消えない */
  const [edited, setEdited] = useState<Partial<Record<LineupPart, LineupDraft | null>>>(() =>
    Object.fromEntries(parts.map((part) => [part, readLineupDraft(date, part)])),
  );
  const [history, setHistory] = useState<LineupHistoryEntry[]>(() => readLineupHistory(date));
  const draftOf = (part: LineupPart): Lineup | null => edited[part]?.lineup ?? savedOf(part);
  const isDirty = (part: LineupPart) => Boolean(edited[part]);
  const dirtyParts = parts.filter(isDirty);
  const draftParts = parts.filter((part) => draftOf(part));
  const staleOf = (part: LineupPart) => {
    const draft = edited[part];
    return Boolean(draft) && isLineupStale(draft!.base, savedOf(part)?.updatedAt ?? null);
  };

  /** 強練の登録メンバーが読めて、強練の期間中のとき、強練の並べ方を選べる */
  const canTrain = props.trainingActive && registeredIds(props.rosters).size > 0;
  /** 強練の画面にするときの設定。最初から「強練・団体メンバーだけ」にして、⚙ を押さずに並べられるようにする */
  const squadSettings = (before: ArrangeSettings, part: SquadPart): ArrangeSettings => ({
    ...before,
    target: 'both',
    format: 'groups',
    mode: 'all',
    order: canTrain ? 'training' : 'usual',
    trainingScope: 'members',
    trainingMembers: squadOf(part)?.event.squad ?? before.trainingMembers,
  });
  const [settings, setSettings] = useState<ArrangeSettings>(() => {
    const first = parts.map((part) => draftOf(part)).find(Boolean);
    const base: ArrangeSettings = {
      target: 'both',
      format: first?.format ?? defaultFormat,
      mode: props.selectionActive ? 'pending' : 'all',
      order: 'usual',
      genderSplit: false,
      trainingScope: 'all',
      trainingMembers: 'both',
      restOrder: 'usual',
      groupSize: Math.max(
        ...parts.map((part) => groupSizeOf(draftOf(part)?.groups ?? [])),
      ) as GroupSize,
    };
    return view !== 'regular' ? squadSettings(base, view) : base;
  });
  const [manualIds, setManualIds] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        participants.filter((entry) => entry.status !== 'absent').map((entry) => entry.person.id),
      ),
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [arranged, setArranged] = useState(false);
  const [arrangeError, setArrangeError] = useState('');
  const [arranging, setArranging] = useState(false);
  /** 的中率の順に並べたときの、部員ごとの的中率（立ちごとの幅を出す） */
  const [rates, setRates] = useState<ReadonlyMap<string, number | null> | null>(null);
  const [shuffleNote, setShuffleNote] = useState<string | null>(null);

  useEffect(() => {
    if (!shuffleNote) return;
    const timer = setTimeout(() => setShuffleNote(null), SHUFFLE_NOTE_MS);
    return () => clearTimeout(timer);
  }, [shuffleNote]);

  // ── 編集 ──────────────────────────────────────────
  const keep = (part: LineupPart, next: LineupDraft | null) => {
    setEdited((before) => ({ ...before, [part]: next }));
    writeLineupDraft(date, part, next);
  };
  const keepHistory = (next: LineupHistoryEntry[]) => {
    setHistory(next);
    writeLineupHistory(date, next);
  };
  /** 区分ごとの新しい内容をまとめて反映し、戻せるように直前の内容を残す */
  function apply(changes: Partial<Record<LineupPart, Lineup>>) {
    const entry: LineupHistoryEntry = {};
    for (const part of Object.keys(changes) as LineupPart[]) {
      entry[part] = edited[part]?.lineup ?? null;
      keep(part, {
        lineup: changes[part]!,
        base: edited[part] ? edited[part].base : (savedOf(part)?.updatedAt ?? null),
        groupSize: settings.groupSize,
      });
    }
    keepHistory([...history, entry].slice(-HISTORY_LIMIT));
  }
  /** 直前の操作の前に戻す。最初の操作より前は、保存した内容になる */
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    for (const part of Object.keys(previous) as LineupPart[]) {
      const lineup = previous[part];
      const current = edited[part];
      keep(part, lineup && current ? { ...current, lineup } : null);
    }
    keepHistory(history.slice(0, -1));
    setShuffleNote(null);
  }
  const discardAll = () => {
    for (const part of dirtyParts) keep(part, null);
    keepHistory([]);
  };

  // ── 参加者と札 ─────────────────────────────────────
  const poolOf = (part: LineupPart) =>
    isSquadPart(part)
      ? (squadOf(part)?.pool ?? [])
      : participants.filter((entry) => entry.part === part);
  const joining = (part: LineupPart) => poolOf(part).filter((entry) => entry.status !== 'absent');
  const memberOf = (id: string) => members.find((member) => member.id === id);
  // 強練を見ているときは、団体メンバーの状態（欠席の連絡）を先に見る。ふだんの練習の欠席とは別
  const entryOf = (id: string) => {
    const regular = participants.find((candidate) => candidate.person.id === id);
    const squadEntry =
      view === 'regular'
        ? undefined
        : squadOf(view)?.pool.find((candidate) => candidate.person.id === id);
    return view === 'regular' ? regular : (squadEntry ?? regular);
  };
  const tagOf = (id: string): Tag => {
    const entry = entryOf(id);
    const person = memberOf(id);
    const name = entry?.person.name ?? person?.name ?? '不明';
    const mark =
      !entry || entry.status === 'absent'
        ? '欠'
        : isAway(entry, now)
          ? '未入室'
          : entry.status === 'late'
            ? '遅'
            : undefined;
    const reason = props.selectionCompleted.has(id)
      ? props.selectionProgress.get(id)
      : person?.status === 'retired'
        ? '引退'
        : props.selectionActive && !props.selectionAll.has(id)
          ? '選考の対象外'
          : undefined;
    const text = mark ?? reason;
    return text ? { id, name, mark: text } : { id, name };
  };
  /** その区分の参加者のうち、どの板にも入っていない人（別の板に動かした人は含めない） */
  const unplacedOf = (part: LineupPart) => {
    const placed = new Set(parts.flatMap((candidate) => draftOf(candidate)?.groups.flat() ?? []));
    return joining(part).filter((entry) => !placed.has(entry.person.id));
  };
  const gatherOf = (part: LineupPart) => {
    // 強練は、出欠の判定がないので、集合時間を過ぎても「道場にいない」に分けない
    if (isSquadPart(part)) return null;
    const times = poolOf(part).map((entry) => entry.gatherAt.getTime());
    return times.length > 0 ? new Date(Math.min(...times)) : null;
  };
  const startOf = (part: LineupPart) => {
    const times = poolOf(part).map((entry) => entry.startsAt.getTime());
    return times.length > 0 ? new Date(Math.min(...times)) : null;
  };

  // ── 自動で並べる・シャッフル ───────────────────────
  const sources = {
    pending: props.selectionPending,
    selection: props.selectionAll,
    manual: manualIds,
  };
  const targetParts = twoParts
    ? visibleParts.filter((part) => (settings.target === 'both' ? true : part === settings.target))
    : visibleParts;
  /** 強練の登録メンバー。期間中で、メンバーの印が読めるときだけ「強練」で並べられる */
  const registered = registeredIds(props.rosters);
  const trainingAvailable = canTrain;
  const hasRoster = (part: LineupPart) =>
    poolOf(part).some((entry) => registered.has(entry.person.id));
  const trainingKind: TrainingKind =
    settings.trainingScope === 'all' ? 'all' : settings.trainingMembers;
  const candidatesFor = (part: LineupPart, mode: CandidateMode, at: Date) =>
    lineupCandidates(poolOf(part), mode, sources, at);
  const counts = Object.fromEntries(
    CANDIDATE_MODES.map((mode) => [
      mode,
      targetParts.reduce((sum, part) => sum + candidatesFor(part, mode, now).length, 0),
    ]),
  ) as Record<CandidateMode, number>;
  const resultText = targetParts
    .map((part) => {
      const people = candidatesFor(part, settings.mode, now);
      if (settings.order === 'training') {
        const count = hasRoster(part)
          ? arrangeTraining(people, trainingKind, props.rosters, { groupSize: settings.groupSize })
              .length
          : settings.trainingScope === 'all'
            ? lineupColumnCount('groups', people, settings.groupSize)
            : 0;
        return `${twoParts ? `${partLabel(part)} ` : ''}${people.length}人で${count}立ち`;
      }
      const columns = settings.genderSplit
        ? (['male', 'female'] as const).reduce(
            (sum, gender) =>
              sum +
              (people.some((entry) => entry.person.gender === gender)
                ? lineupColumnCount(
                    'groups',
                    people.filter((entry) => entry.person.gender === gender),
                    settings.groupSize,
                  )
                : 0),
            0,
          )
        : lineupColumnCount('groups', people, settings.groupSize);
      return `${twoParts ? `${partLabel(part)} ` : ''}${people.length}人で${columns}立ち`;
    })
    .join('、');

  async function arrange() {
    setArranging(true);
    setArrangeError('');
    try {
      const training = settings.order === 'training' && trainingAvailable;
      // 的中率で並べるとき（強練では、その他の部員を的中率の順にするとき）だけ、的中率を読む
      const rateOrder: 'recent3' | 'last' | null = training
        ? settings.trainingScope === 'all' && settings.restOrder === 'recent3'
          ? 'recent3'
          : null
        : settings.format === 'groups' &&
            (settings.order === 'recent3' || settings.order === 'last')
          ? settings.order
          : null;
      const loaded = rateOrder ? await loadRates(rateOrder, date) : null;
      const at = new Date();
      const changes: Partial<Record<LineupPart, Lineup>> = {};
      for (const part of targetParts) {
        if (training) {
          const pool = candidatesFor(part, settings.mode, at);
          const order = loaded
            ? ({ kind: 'rate', rates: loaded } as const)
            : ({ kind: 'usual' } as const);
          if (hasRoster(part)) {
            changes[part] = {
              format: 'groups',
              groups: arrangeTraining(pool, trainingKind, props.rosters, {
                groupSize: settings.groupSize,
                order,
              }),
              published: draftOf(part)?.published ?? false,
              training: trainingKind,
              trainingRoster: props.rosters,
            };
          } else if (settings.trainingScope === 'all') {
            // 登録メンバーのいない区分は、その他の部員だけを、いつもの順（または的中率）で並べる
            changes[part] = {
              format: 'groups',
              groups: arrangeLineupWith('groups', pool, { groupSize: settings.groupSize, order }),
              published: draftOf(part)?.published ?? false,
              training: null,
              trainingRoster: null,
            };
          }
          continue;
        }
        changes[part] = {
          format: settings.format,
          groups: arrangeLineupWith(settings.format, candidatesFor(part, settings.mode, at), {
            groupSize: settings.groupSize,
            order: loaded ? { kind: 'rate', rates: loaded } : { kind: 'usual' },
            genderSplit: settings.genderSplit,
          }),
          published: draftOf(part)?.published ?? false,
          training: null,
          trainingRoster: null,
        };
      }
      if (Object.keys(changes).length === 0) {
        setArrangeError('強練の登録メンバーがいる区分がありません。');
        return;
      }
      apply(changes);
      setRates(loaded);
      setArranged(true);
      setShuffleNote(null);
      setSheetOpen(false);
    } catch (cause) {
      setArrangeError(messageOf(cause));
    } finally {
      setArranging(false);
    }
  }

  const infoOf = (id: string) => ({
    role: memberOf(id)?.role ?? 'member',
    late: entryOf(id)?.status === 'late',
    gender: memberOf(id)?.gender ?? 'male',
  });
  function shuffle() {
    const withinGroups =
      settings.format === 'groups' && settings.order !== 'usual' && settings.order !== 'training';
    const changes: Partial<Record<LineupPart, Lineup>> = {};
    let note = withinGroups ? '立ちの中だけ混ぜました' : '立ちをまたいで混ぜました';
    for (const part of targetParts) {
      const draft = draftOf(part);
      if (!draft) continue;
      if (draft.training) {
        // 強練：スタメンと控えは動かさず、その他の部員だけを混ぜる
        const zones = trainingGroupZones(draft.training, props.rosters, draft.groups);
        changes[part] = {
          ...draft,
          groups: shuffleTrainingOthers(
            draft.groups,
            zones,
            registered,
            (id) => entryOf(id)?.status === 'late',
            Math.random,
          ),
        };
        note = 'その他の部員だけ混ぜました（スタメン・控えはそのまま）';
        continue;
      }
      changes[part] = {
        ...draft,
        groups: withinGroups
          ? shuffleWithinGroups(draft.groups, Math.random)
          : shuffleAcrossGroups(draft.groups, infoOf, Math.random),
      };
    }
    if (Object.keys(changes).length === 0) return;
    apply(changes);
    setShuffleNote(note);
  }

  /** 前半の並びを後半に写す。後半の参加者でない人は、後半の板に入れない */
  function copyFirst() {
    const first = draftOf('first');
    if (!first) return;
    const ids = new Set(joining('second').map((entry) => entry.person.id));
    apply({
      second: {
        format: first.format,
        groups: first.groups
          .map((group) => group.filter((id) => ids.has(id)))
          .filter((group) => group.length > 0 || first.format === 'targets'),
        published: draftOf('second')?.published ?? false,
      },
    });
  }

  // ── 札を動かす ─────────────────────────────────────
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [menu, setMenu] = useState<{
    id: string;
    anchor: { left: number; bottom: number; width: number };
  } | null>(null);
  const [hint, setHint] = useState<{ id: string; place: DropHint } | null>(null);
  const [over, setOver] = useState<{ part: LineupPart; target: LineupTarget } | null>(null);
  const [overGap, setOverGap] = useState<{ part: LineupPart; index: number } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: MOVE_TOLERANCE_PX } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: TOUCH_HOLD_MS, tolerance: MOVE_TOLERANCE_PX },
    }),
  );

  /** その札がいま入っている板。どこにも入っていなければ null */
  const placedPart = (id: string): LineupPart | null =>
    parts.find((part) => draftOf(part)?.groups.some((group) => group.includes(id))) ?? null;
  const memberPart = (id: string): LineupPart | null => placedPart(id) ?? entryOf(id)?.part ?? null;
  const sizeOf = (part: LineupPart): GroupSize => {
    const draft = draftOf(part);
    return draft && groupSizeOf(draft.groups) === MAX_GROUP_SIZE
      ? MAX_GROUP_SIZE
      : settings.groupSize;
  };
  const formatOfMember = (id: string): LineupFormat => {
    const part = memberPart(id);
    return (part && draftOf(part)?.format) ?? settings.format;
  };
  /** 落とし先の板。入れていない札・休みの札の上に落とすときは、動かす札がいる板（入れ替え） */
  const partOfRef = (ref: DropRef, activeId: string): LineupPart | null =>
    ref.kind === 'tag' ? (placedPart(ref.memberId) ?? placedPart(activeId)) : ref.part;

  /** 札を落とす。同じ板の中なら入れ替え・間に入れる、別の板（前半と後半）からなら、動かして入れる */
  function drop(memberId: string, target: LineupTarget, part: LineupPart) {
    setSelected(null);
    const draft = draftOf(part);
    const source = placedPart(memberId);
    if (target.type === 'bench') {
      // 置き場に落とすと、いまの板から外す
      const from = source && draftOf(source);
      if (source && from) {
        apply({
          [source]: { ...from, groups: dropInLineup(from.format, from.groups, memberId, target) },
        });
      }
      return;
    }
    if (!draft) return;
    if (source === null || source === part) {
      const groups = dropInLineup(draft.format, draft.groups, memberId, target, sizeOf(part));
      if (groups !== draft.groups) apply({ [part]: { ...draft, groups } });
      return;
    }
    const from = draftOf(source);
    if (!from) return;
    const moved = moveBetweenLineups({
      from: from.groups,
      to: draft.groups,
      toFormat: draft.format,
      memberId,
      target,
      groupSize: sizeOf(part),
    });
    if (moved) {
      apply({
        [source]: { ...from, groups: moved.from },
        [part]: { ...draft, groups: moved.to },
      });
    }
  }

  /** いまの指の位置が指す、落とし先 */
  function targetOf(event: DragMoveEvent): { part: LineupPart; target: LineupTarget } | null {
    const hit = event.collisions?.[0];
    const ref = hit && parseDrop(String(hit.id));
    if (!ref || ref.kind === 'gap') return null;
    const part = partOfRef(ref, String(event.active.id));
    if (!part) return null;
    if (ref.kind === 'bench') {
      return placedPart(String(event.active.id)) ? { part, target: { type: 'bench' } } : null;
    }
    if (ref.kind === 'column') return { part, target: { type: 'column', index: ref.index } };
    const place = (hit.data as { place?: DropHint } | undefined)?.place;
    const draft = draftOf(part);
    const beside =
      place !== undefined &&
      place !== 'on' &&
      draft !== null &&
      canInsertBeside(
        draft.format,
        draft.groups,
        String(event.active.id),
        ref.memberId,
        sizeOf(part),
      );
    return {
      part,
      target: { type: 'tag', memberId: ref.memberId, side: beside ? place : undefined },
    };
  }

  function showHint(event: DragMoveEvent) {
    const moving = parseGroup(String(event.active.id));
    if (moving) {
      const ref = event.collisions?.[0] && parseDrop(String(event.collisions[0].id));
      const next = ref && ref.kind === 'gap' ? { part: ref.part, index: ref.index } : null;
      setOverGap((current) =>
        current?.part === next?.part && current?.index === next?.index ? current : next,
      );
      return;
    }
    const found = targetOf(event);
    const target = found?.target;
    const next: { id: string; place: DropHint } | null =
      target?.type === 'tag' ? { id: target.memberId, place: target.side ?? 'on' } : null;
    setHint((current) =>
      current?.id === next?.id && current?.place === next?.place ? current : next,
    );
    setOver((current) => (JSON.stringify(current) === JSON.stringify(found) ? current : found));
  }

  const finish = () => {
    setDragging(null);
    setHint(null);
    setOver(null);
    setOverGap(null);
  };

  function pick(memberId: string, element: HTMLElement) {
    if (selected === null) {
      // 短く押したら、まずメニューを出す。同じ札をもう一度押すと閉じる
      if (menu?.id === memberId) return setMenu(null);
      const rect = element.getBoundingClientRect();
      return setMenu({
        id: memberId,
        anchor: { left: rect.left, bottom: rect.bottom, width: rect.width },
      });
    }
    if (selected === memberId) return setSelected(null);
    const part = placedPart(memberId) ?? placedPart(selected);
    // どちらも板にない場合は、選び直すだけ
    if (!part) return setSelected(memberId);
    drop(selected, { type: 'tag', memberId }, part);
  }

  const movingGroup = dragging !== null && parseGroup(dragging) !== null;
  const draggingGroup = dragging ? parseGroup(dragging) : null;
  const draggingTag = dragging && !draggingGroup ? dragging : null;
  /** 板の札を持ち上げている間は、入れていない人の欄を、赤い「置くと外す」にする */
  const removing = draggingTag !== null && placedPart(draggingTag) !== null;
  const active = draggingTag ?? selected;

  /** 持ち上げた札・立ちの置き先を、先に言う吹き出し */
  function bubbleText(): string | null {
    if (draggingGroup) {
      if (!overGap || overGap.part !== draggingGroup.part) return null;
      const draft = draftOf(draggingGroup.part);
      if (!draft) return null;
      const moved = moveGroup(draft.groups, draggingGroup.index, overGap.index);
      if (moved === draft.groups) return '今のままです';
      const to = moved.findIndex((group) => group === draft.groups[draggingGroup.index]);
      return `${lineupColumnName('groups', draggingGroup.index)}を${to + 1}立ち目にする`;
    }
    if (!draggingTag || !over) return null;
    const draft = draftOf(over.part);
    if (!draft) return null;
    return dropMessage({
      format: draft.format,
      groups: draft.groups,
      target: over.target,
      nameOf: (id) => tagOf(id).name,
    });
  }

  function onDragEnd(event: DragMoveEvent) {
    const moving = parseGroup(String(event.active.id));
    if (moving) {
      const ref = event.collisions?.[0] && parseDrop(String(event.collisions[0].id));
      finish();
      const draft = draftOf(moving.part);
      if (ref && ref.kind === 'gap' && ref.part === moving.part && draft) {
        const groups = moveGroup(draft.groups, moving.index, ref.index);
        if (groups !== draft.groups) apply({ [moving.part]: { ...draft, groups } });
      }
      return;
    }
    const found = targetOf(event);
    finish();
    if (found) drop(String(event.active.id), found.target, found.part);
  }

  // ── 保存 ──────────────────────────────────────────
  async function save() {
    for (const part of dirtyParts) {
      const draft = edited[part]!;
      const { format, groups, published } = draft.lineup;
      const ok = await action.run(
        'admin-save-lineup',
        {
          date,
          part,
          format,
          groups: format === 'groups' ? groups.filter((group) => group.length > 0) : groups,
          published,
          training: draft.lineup.training ?? null,
          trainingRoster: draft.lineup.trainingRoster ?? null,
          baseUpdatedAt: draft.base,
        },
        async () => {
          await onSaved();
          keep(part, null);
        },
      );
      if (!ok) {
        // ほかの人が先に保存した場合に、その内容を出せるように読み直す
        await onSaved();
        return;
      }
    }
    keepHistory([]);
  }
  async function remove(part: LineupPart) {
    const ok = await action.run(
      'admin-delete-lineup',
      { date, part, baseUpdatedAt: savedOf(part)?.updatedAt ?? null },
      async () => {
        await onSaved();
        keep(part, null);
      },
    );
    if (!ok) await onSaved();
  }
  // メンバーを発表する前は、強練の立ち順（登録メンバーが分かる並び）は公開できない
  const lockedBeforeAnnounce = (part: LineupPart) =>
    !props.trainingAnnounced && (isSquadPart(part) || Boolean(draftOf(part)?.training));
  // 公開は、いま開いているタブ（団練・男子強練・女子強練）だけを切り替える
  const viewDraftParts = visibleParts.filter((part) => draftOf(part));
  const publishable = viewDraftParts.filter((part) => !lockedBeforeAnnounce(part));
  const hasLocked = viewDraftParts.some(lockedBeforeAnnounce);
  const published = publishable.length > 0 && publishable.every((part) => draftOf(part)!.published);
  const setPublished = (value: boolean) =>
    apply(
      Object.fromEntries(
        publishable.map((part) => [part, { ...draftOf(part)!, published: value }]),
      ),
    );
  const stale = parts.filter(staleOf);
  /** 保存した立ち順が、部員に公開されている画面か（団練・男子強練・女子強練を別々に公開する） */
  const isViewPublished = (choice: 'regular' | LineupPart) => {
    const saved = (choice === 'regular' ? regularParts : [choice])
      .map((part) => savedOf(part))
      .filter((lineup) => lineup !== null);
    return saved.length > 0 && saved.every((lineup) => lineup.published);
  };

  // ── 画面 ──────────────────────────────────────────
  const boardOf = (part: LineupPart) => {
    const draft = draftOf(part);
    if (!draft) {
      return <p className="lineup-none">まだ並べていません。⚙ から自動で並べると、ここに出ます</p>;
    }
    // 強練の立ち：立ちの役割（スタメン・控え・その他）。スタメンの立ちには副務・四役の注意を出さない
    const zones: TrainingZone[] | null = draft.training
      ? trainingGroupZones(draft.training, props.rosters, draft.groups)
      : null;
    const warnings = lineupColumnWarnings(
      draft.format,
      draft.groups,
      (id) => memberOf(id)?.role,
      (id) => memberOf(id)?.name,
    ).filter((warning) => zones?.[warning.column]?.zone !== 'starter');
    const genders = groupGenderLabels(draft.groups, (id) => memberOf(id)?.gender);
    const notes = zones
      ? zones.map((zone) =>
          draft.training
            ? `${zone.zone === 'starter' ? '🔒' : ''}${trainingZoneLabel(zone, draft.training)}`
            : null,
        )
      : rates
        ? draft.groups.map((group) => {
            const range = groupRateRange(group, rates);
            return range ? `${range.high}〜${range.low}%` : null;
          })
        : undefined;
    return (
      <>
        <div className="rack">
          <LineupBoard
            format={draft.format}
            columns={draft.groups.map((group, column) =>
              group.map((id) =>
                isMarkedReserve(id, zones?.[column], registered)
                  ? { ...tagOf(id), badge: '控え' }
                  : tagOf(id),
              ),
            )}
            columnZones={zones?.map((zone) => zone.zone)}
            groupSize={sizeOf(part)}
            highlighted={selected ?? menu?.id ?? null}
            warnings={warnings}
            columnPrefixes={draft.format === 'groups' && !zones ? genders : undefined}
            columnNotes={notes}
            editing={{
              part,
              onTag: pick,
              onSlot: (target) => selected && drop(selected, target, part),
              slots: active !== null,
              hint,
              movingGroup: movingGroup && draggingGroup?.part === part,
            }}
          />
        </div>
        {warnings.map((warning) => (
          <p
            key={`${warning.column}:${warning.strength}`}
            className={warning.strength === 'hard' ? 'form-error' : 'lineup-soft-note'}
            role={warning.strength === 'hard' ? 'alert' : 'status'}
          >
            {lineupColumnName(draft.format, warning.column)}：{warning.message}
          </p>
        ))}
        {draft.format === 'groups' && draft.groups.length < MAX_GROUPS && (
          <button
            type="button"
            className="small secondary lineup-add"
            onClick={() => apply({ [part]: { ...draft, groups: [...draft.groups, []] } })}
          >
            立ちを増やす
          </button>
        )}
        {savedOf(part) && !isDirty(part) && (
          <ConfirmButton
            label={`${partLabel(part)}の立ち順を削除する`}
            className="small secondary lineup-discard"
            disabled={action.sending}
            onConfirm={() => void remove(part)}
          />
        )}
      </>
    );
  };

  const middleOf = (part: LineupPart, arrow: '↑' | '↓' | null) => {
    const gather = gatherOf(part);
    const passed = gather !== null && now >= gather;
    const open = unplacedOf(part);
    const away = passed ? open.filter((entry) => isAway(entry, now)) : [];
    const rest = open.filter((entry) => !away.includes(entry));
    return (
      <MiddleBox
        part={part}
        name={partLabel(part)}
        arrow={arrow}
        tags={rest.map((entry) => tagOf(entry.person.id))}
        away={away.map((entry) => tagOf(entry.person.id))}
        gather={gather ? { time: toClockTime(gather), passed } : null}
        absent={
          isSquadPart(part)
            ? poolOf(part)
                .filter((entry) => entry.status === 'absent')
                .map((entry) => tagOf(entry.person.id))
            : undefined
        }
        removing={removing}
        highlighted={selected ?? menu?.id ?? null}
        onTag={pick}
      />
    );
  };

  const headingOf = (part: LineupPart) => {
    const start = startOf(part);
    const gather = gatherOf(part);
    const draft = draftOf(part);
    return (
      <header className="lineup-part-head">
        <h3>
          <span className="lineup-part-dot" aria-hidden="true" />
          {partLabel(part)}
        </h3>
        <span className="sub">
          {start && `${toClockTime(start)}〜`}
          {gather && `（集合 ${toClockTime(gather)}）`}
          {isSquadPart(part) && `（集合 ${squadOf(part)?.event.deadline ?? ''}）`} /{' '}
          {joining(part).length}人
          {draft && draft.format === 'groups' ? `・${draft.groups.length}立ち` : ''}
        </span>
        {part === 'second' && twoParts && (
          <button
            type="button"
            className="small secondary"
            disabled={!draftOf('first')}
            onClick={copyFirst}
          >
            前半を写す
          </button>
        )}
      </header>
    );
  };

  const placedAnywhere = new Set(parts.flatMap((part) => draftOf(part)?.groups.flat() ?? []));
  const offTags =
    view !== 'regular'
      ? []
      : participants
          .filter((entry) => entry.status === 'absent' && !placedAnywhere.has(entry.person.id))
          .map((entry) => tagOf(entry.person.id));

  const viewChoices: ('regular' | SquadPart)[] = [
    ...(regularParts.length > 0 ? (['regular'] as const) : []),
    ...squads.map((entry) => entry.part),
  ];

  /** ふだんの練習と強練を切り替える。強練の日は、⚙ が最初から「強練・団体メンバーだけ」 */
  function chooseView(next: 'regular' | SquadPart) {
    if (next === view) return;
    setView(next);
    setShuffleNote(null);
    setSelected(null);
    setMenu(null);
    setSettings((before) =>
      next !== 'regular' && squadOf(next)
        ? squadSettings(before, next)
        : {
            ...before,
            mode: props.selectionActive ? 'pending' : 'all',
            order: before.order === 'training' ? 'usual' : before.order,
            trainingScope: 'all',
          },
    );
  }

  const settingsLine = [
    CANDIDATE_LABELS[settings.mode],
    LINEUP_FORMAT_LABELS[settings.format],
    settings.format === 'groups' ? `${settings.groupSize}人まで` : null,
    settings.format === 'groups' ? ORDER_LABELS[settings.order].short : null,
    settings.format === 'groups' && settings.order === 'training'
      ? TRAINING_KIND_LABELS[trainingKind]
      : null,
    settings.format === 'groups' && settings.order !== 'training'
      ? settings.genderSplit
        ? '男女で分ける'
        : '男女まぜる'
      : null,
  ]
    .filter(Boolean)
    .join('・');

  const dirty = dirtyParts.length > 0;
  const barVisible = draftParts.length > 0 || stale.length > 0 || Boolean(action.error);
  const bubble = bubbleText();

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={detectDrop(formatOfMember)}
      autoScroll={AUTO_SCROLL}
      onDragStart={(event) => {
        setSelected(null);
        setMenu(null);
        setDragging(String(event.active.id));
      }}
      onDragMove={showHint}
      onDragOver={showHint}
      onDragCancel={finish}
      onDragEnd={onDragEnd}
    >
      {viewChoices.length > 1 && (
        <div className="seg lineup-view" role="group" aria-label="団練と強練">
          {viewChoices.map((choice) => (
            <button
              key={choice}
              type="button"
              className={view === choice ? 'seg-current' : undefined}
              aria-pressed={view === choice}
              onClick={() => chooseView(choice)}
            >
              {choice === 'regular'
                ? `団練 ${participants.filter((entry) => entry.status !== 'absent').length}人`
                : `${squadLabelOf(choice) ?? '強練'} ${joining(choice).length}人`}
              {isViewPublished(choice) && <small className="lineup-view-published">✓ 公開中</small>}
            </button>
          ))}
        </div>
      )}
      {twoParts && (
        <nav className="lineup-jump" aria-label="前半・後半へ移る">
          {visibleParts.map((part) => (
            <a key={part} href={`#lineup-${part}`}>
              {partLabel(part)}へ ↓
            </a>
          ))}
        </nav>
      )}
      <div className="lineup-settings">
        <p>
          <span aria-hidden="true">{arranged ? '✓ ' : ''}</span>
          {settingsLine}
        </p>
        {view !== 'regular' &&
          (draftOf(view) ? (
            <ConfirmButton
              label="強練メンバーで並べ直す"
              className="lineup-one-tap"
              disabled={arranging}
              onConfirm={() => void arrange()}
            />
          ) : (
            <button
              type="button"
              className="lineup-one-tap"
              disabled={arranging}
              onClick={() => void arrange()}
            >
              強練メンバーで並べる
            </button>
          ))}
        <button
          type="button"
          className="lineup-icon-button"
          aria-label="自動で並べる"
          onClick={() => setSheetOpen(true)}
        >
          <span aria-hidden="true">⚙</span>
        </button>
        <button
          type="button"
          className="lineup-shuffle"
          disabled={draftParts.length === 0}
          onClick={shuffle}
        >
          <span aria-hidden="true">🔀 </span>シャッフル
        </button>
      </div>
      <p className="lineup-legend">
        <span className="legend-hard">赤＝副務が重なったとき</span>
        <span className="legend-soft">黄色の枠＝四役が重なったとき（控えめ）</span>
      </p>
      <details className="lineup-people">
        <summary>参加者のようす</summary>
        <ParticipantSummary
          participants={view === 'regular' ? participants : (squadOf(view)?.pool ?? [])}
        />
      </details>

      <div className={twoParts ? 'lineup-day lineup-day-two' : 'lineup-day'}>
        {visibleParts.map((part) => (
          <section
            key={part}
            id={`lineup-${part}`}
            className={`lineup-part lineup-part-${part}`}
            aria-label={partLabel(part)}
          >
            {headingOf(part)}
            {boardOf(part)}
            {middleOf(part, null)}
          </section>
        ))}
      </div>

      <RestShelf off={offTags} highlighted={selected ?? menu?.id ?? null} onTag={pick} />

      {shuffleNote && (
        <div className="lineup-toast" role="status">
          <span>
            <span aria-hidden="true">🔀 </span>
            {shuffleNote}
          </span>
          <button type="button" className="small secondary" onClick={undo}>
            ↶ 戻す
          </button>
          <button type="button" className="small secondary" onClick={shuffle}>
            もう一度
          </button>
        </div>
      )}

      {dirty && (
        <ConfirmButton
          label="保存していない変更を捨てる"
          className="small secondary lineup-discard"
          onConfirm={discardAll}
        />
      )}

      <div className="lineup-bar" hidden={!barVisible}>
        {stale.map((part) => (
          <div key={part} className="notice lineup-conflict" role="alert">
            <p>
              ほかの人が{partLabel(part)}を{savedOf(part) ? '保存' : '削除'}
              しました。このまま保存すると上書きになります。
            </p>
            <div className="notice-actions">
              <button type="button" className="small" onClick={() => keep(part, null)}>
                相手の内容を表示する
              </button>
              <button
                type="button"
                className="small secondary"
                onClick={() =>
                  keep(part, { ...edited[part]!, base: savedOf(part)?.updatedAt ?? null })
                }
              >
                自分の内容を残す
              </button>
            </div>
          </div>
        ))}
        <p className="form-error" role="alert">
          {stale.length === 0 && action.error}
        </p>
        {draftParts.length > 0 && (
          <div className="lineup-bar-row">
            <span className={dirty ? 'lineup-status lineup-status-dirty' : 'lineup-status'}>
              {dirty ? '未保存' : '保存済み'}
            </span>
            <Switch
              className="lineup-publish"
              checked={published}
              disabled={publishable.length === 0}
              onChange={setPublished}
            >
              {view === 'regular' ? '団練を公開' : `${squadLabelOf(view) ?? '強練'}を公開`}
            </Switch>
            {hasLocked && (
              <span className="lineup-bar-note lineup-bar-lock">
                メンバー発表の前は、強練の立ち順は公開できません
              </span>
            )}
            {twoParts && <span className="lineup-bar-note">前半・後半をまとめて保存</span>}
            <button
              type="button"
              className="small secondary"
              disabled={action.sending || history.length === 0}
              onClick={undo}
            >
              ↶ 戻す
            </button>
            <button
              type="button"
              className="small"
              disabled={action.sending || !dirty || stale.length > 0}
              onClick={() => void save()}
            >
              保存する
            </button>
          </div>
        )}
      </div>

      <ArrangeSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        settings={settings}
        onChange={(patch) => setSettings((before) => ({ ...before, ...patch }))}
        twoParts={twoParts}
        counts={counts}
        selectionActive={props.selectionActive}
        trainingAvailable={trainingAvailable}
        manualCandidates={participants.filter((entry) => entry.status !== 'absent')}
        manualIds={manualIds}
        onManual={setManualIds}
        result={resultText}
        rearrange={targetParts.some((part) => draftOf(part))}
        sending={arranging}
        error={arrangeError}
        onArrange={() => void arrange()}
      />
      {menu && (
        <LineupMenu
          anchor={menu.anchor}
          placed={parts.some((part) => draftOf(part)?.groups.flat().includes(menu.id))}
          onSwap={() => {
            setSelected(menu.id);
            setMenu(null);
          }}
          onBench={() => {
            const part = placedPart(menu.id);
            if (part) drop(menu.id, { type: 'bench' }, part);
            setMenu(null);
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {selected !== null && (
        <p className="lineup-selecting" role="status">
          入れ替える札か「＋」を押してください
        </p>
      )}
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <span className="drag-ghost">
            {bubble && (
              <span className="drop-bubble" role="status">
                {bubble}
              </span>
            )}
            {draggingGroup ? (
              <span className="group-ghost">{lineupColumnName('groups', draggingGroup.index)}</span>
            ) : (
              <span className="tag tag-ghost">
                <TagFace tag={tagOf(dragging)} />
              </span>
            )}
          </span>
        )}
      </DragOverlay>
    </DndContext>
  );
}
