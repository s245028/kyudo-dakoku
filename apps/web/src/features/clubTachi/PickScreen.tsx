import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core';
import {
  cutPick,
  DEFAULT_CLUB_GROUP_SIZE,
  GRADE_LABELS,
  GROUP_SIZES,
  groupPositionName,
  hasShots,
  movePick,
  nextPickSlot,
  pickPlace,
  pushPick,
  undoPick,
  withPositions,
  type ClubArcher,
  type ClubRound,
  type Part,
  type PickGroups,
} from '@kyudo/core';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { SlideScreen } from '../../components/SlideScreen.tsx';
import { callAction, messageOf } from '../../lib/api.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import type { DirectoryEntry } from '../../lib/queries.ts';
import { detectPick, pickDrop, targetOf } from './pickCollision.ts';
import {
  ABSENT_LABEL,
  byGradeGroups,
  candidateNote,
  isPickable,
  matchesPerson,
  type CandidateNote,
} from './pickSupport.ts';
import { blankArcherLike, draftKey, sameRound } from './roundSupport.ts';
import type { SelectionMark } from './RoundTable.tsx';

/** 札を持ち上げる長押しの長さ（ms）と、指が動いてよい幅（px） */
const TOUCH_HOLD_MS = 250;
const MOVE_TOLERANCE_PX = 8;
/** 「戻す」を出しておく長さ（ms） */
const UNDO_VISIBLE_MS = 6000;
const NO_MARKS: ReadonlyMap<string, string> = new Map();
const FILTERS = [
  ['all', '全員'],
  ['male', '男子'],
  ['female', '女子'],
  ['selection', '選考の人'],
] as const;
type Filter = (typeof FILTERS)[number][0];

/** 札の名前。苗字と名前を1行に */
const oneLine = (name: string) => name.replace(/\s+/g, ' ');

function PlacedTag({ id, name, note }: { id: string; name: string; note: CandidateNote }) {
  const { setNodeRef: setDragRef, listeners, attributes, isDragging } = useDraggable({ id });
  const { setNodeRef: setDropRef } = useDroppable({ id: pickDrop.tag(id) });
  return (
    <button
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      type="button"
      className={isDragging ? 'pick-tag pick-tag-dragging' : 'pick-tag'}
      data-absent={note.absent || undefined}
      onContextMenu={(event) => event.preventDefault()}
      {...listeners}
      {...attributes}
    >
      <span className="pick-tag-name">{oneLine(name)}</span>
      {note.absent && <span className="pick-tag-flag">{ABSENT_LABEL}</span>}
    </button>
  );
}

function EmptySlot({ next, label }: { next: boolean; label: string }) {
  return (
    <span className="pick-slot" data-next={next || undefined}>
      <small>{next ? '次はここ' : ''}</small>
      <i>{label}</i>
    </span>
  );
}

/** 立ちの札を並べる所。札のない所に離すと、この立ちの最後に入る */
function RowSlots({ group, children }: { group: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: pickDrop.end(group) });
  return (
    <span ref={setNodeRef} className="pick-row-slots" data-over={isOver || undefined}>
      {children}
    </span>
  );
}

function BenchTag({
  person,
  placed,
  note,
  onPick,
}: {
  person: DirectoryEntry;
  placed: string | null;
  note: CandidateNote;
  onPick: () => void;
}) {
  const { setNodeRef, listeners } = useDraggable({ id: `bench:${person.id}` });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="pick-name"
      data-dim={placed !== null || note.dim || undefined}
      data-picked={placed !== null || undefined}
      data-absent={note.absent || undefined}
      onClick={onPick}
      onContextMenu={(event) => event.preventDefault()}
      {...listeners}
    >
      <span>{oneLine(person.name)}</span>
      {(placed ?? note.label) && <b className="pick-name-mark">{placed ?? note.label}</b>}
      {note.absent && <b className="pick-name-flag">{ABSENT_LABEL}</b>}
    </button>
  );
}

function BenchZone({ children }: { children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: pickDrop.bench });
  return (
    <div ref={setNodeRef} className="pick-bench" data-over={isOver || undefined}>
      {children}
    </div>
  );
}

/** 人を入れる画面（全面）。名札を押して、1日分の立ちを入れ、○×の表に写す */
export function PickScreen({
  open,
  date,
  part,
  directory,
  marks,
  absent,
  existing,
  roundCount,
  selectionNames,
  onClose,
  onSaved,
}: {
  open: boolean;
  date: string;
  part: Part;
  directory: readonly DirectoryEntry[];
  marks: ReadonlyMap<string, SelectionMark>;
  absent: ReadonlySet<string>;
  /** この区分の、保存してある回（ふだんの練習） */
  existing: readonly (ClubRound & { revision?: number })[];
  roundCount: number;
  selectionNames: readonly string[];
  onClose: () => void;
  /** 入れ終わった。回数と、保存した枠の印を渡す */
  onSaved: (roundCount: number, slots: string[]) => Promise<void>;
}) {
  const initial = useMemo((): PickGroups => {
    const tachis = [...new Set(existing.map((round) => round.tachi))].sort((a, b) => a - b);
    return tachis.map((tachi) => {
      const first = existing
        .filter((round) => round.tachi === tachi && round.archers.length > 0)
        .sort((a, b) => a.round - b.round)[0];
      return first?.archers.flatMap((archer) => (archer.memberId ? [archer.memberId] : [])) ?? [];
    });
  }, [existing]);
  const [groups, setGroups] = useState<PickGroups>(initial);
  const [size, setSize] = useState<number>(DEFAULT_CLUB_GROUP_SIZE);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(Math.max(1, roundCount));
  const [dragging, setDragging] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [undo, setUndo] = useState<PickGroups | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const undoTimer = useRef<number | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: MOVE_TOLERANCE_PX } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: TOUCH_HOLD_MS, tolerance: MOVE_TOLERANCE_PX },
    }),
  );
  const byId = useMemo(() => new Map(directory.map((person) => [person.id, person])), [directory]);
  const nameOf = (id: string) => byId.get(id)?.name ?? '不明';
  const pickable = useMemo(
    () =>
      directory.filter(
        (person) => isPickable(person) || groups.some((ids) => ids.includes(person.id)),
      ),
    [directory, groups],
  );
  const next = nextPickSlot(groups, size);
  const current = next.group;
  const noteOf = (id: string): CandidateNote =>
    candidateNote(id, { marks, elsewhere: NO_MARKS, absent });
  const placedLabel = (id: string) => {
    const at = pickPlace(groups, id);
    return at ? `${at.group + 1}-${at.index === 0 ? '大前' : at.index + 1}` : null;
  };

  const change = (nextGroups: PickGroups, keepUndo = true) => {
    if (keepUndo) {
      setUndo(groups);
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_VISIBLE_MS);
    }
    setGroups(nextGroups);
  };
  const press = (id: string) => {
    if (pickPlace(groups, id)) return;
    setGroups(pushPick(groups, size, id));
    setUndo(null);
  };
  const back = () => setGroups(undoPick(groups).groups);
  const cut = () => setGroups(cutPick(groups));

  const describe = (event: DragOverEvent | DragEndEvent): string | null => {
    const hit = event.collisions?.[0];
    const target = hit ? targetOf(String(hit.id), String(hit.data?.['place'] ?? '')) : null;
    const id = String(event.active.id).replace(/^bench:/, '');
    if (!target) return null;
    if (target.kind === 'remove') return '離すと外します';
    if (target.kind === 'end') return `${target.group + 1}立ち目の最後に入れる`;
    const to = pickPlace(groups, target.memberId);
    if (!to) return null;
    if (target.place === 'on') return `${nameOf(target.memberId)}と入れ替える`;
    const after = movePick(groups, id, target);
    const place = pickPlace(after, id);
    if (!place) return null;
    const column = after[place.group] ?? [];
    const pushed = column.slice(place.index + 1).map((who) => nameOf(who).split(/\s/)[0]);
    return `${place.group + 1}立ち目 ${groupPositionName(place.index, column.length)}へ${
      pushed.length ? `（${pushed.join('・')}が1つずつ落の方へ）` : ''
    }`;
  };
  const finish = (event: DragEndEvent) => {
    setDragging(null);
    setMessage(null);
    const hit = event.collisions?.[0];
    const target = hit ? targetOf(String(hit.id), String(hit.data?.['place'] ?? '')) : null;
    if (!target) return;
    const id = String(event.active.id).replace(/^bench:/, '');
    // 入っていない人を「外す」へ運んでも、何も起きない
    if (target.kind === 'remove' && !pickPlace(groups, id)) return;
    const moved = movePick(groups, id, target);
    if (moved !== groups) change(moved);
  };

  // 保存。すでに○×が入っている回が変わるときは、先に確かめる
  const planned = (round: number, tachi: number, ids: string[]) => {
    const old = existing.find((entry) => entry.tachi === tachi && entry.round === round);
    const archers: ClubArcher[] = withPositions(
      ids.map((id) => {
        const kept = old?.archers.find((archer) => archer.memberId === id);
        return (
          kept ??
          blankArcherLike({
            memberId: id,
            name: nameOf(id),
            position: '',
            shots: [null, null, null, null],
          })
        );
      }),
    );
    return { old, archers };
  };
  const warnings = () => {
    const lines: string[] = [];
    for (const old of existing) {
      if (!old.archers.some((archer) => hasShots(archer))) continue;
      const ids = groups[old.tachi - 1];
      if (!ids) continue;
      const lost = old.archers.filter(
        (archer) => hasShots(archer) && !(archer.memberId && ids.includes(archer.memberId)),
      );
      const moved = old.archers.some(
        (archer, index) => hasShots(archer) && archer.memberId !== ids[index],
      );
      if (lost.length) {
        lines.push(
          `${old.tachi}立ち目 ${old.round}回目：${lost.map((archer) => archer.name).join('・')}の○×が消えます`,
        );
      } else if (moved) lines.push(`${old.tachi}立ち目 ${old.round}回目：○×は人について動きます`);
    }
    return lines;
  };
  const commit = async () => {
    setSending(true);
    setError('');
    const slots: string[] = [];
    try {
      for (const [index, ids] of groups.entries()) {
        const tachi = index + 1;
        for (let round = 1; round <= count; round += 1) {
          const { old, archers } = planned(round, tachi, ids);
          const record: ClubRound = { date, part, tachi, round, supplemental: false, archers };
          if (old && sameRound(record, old)) continue;
          const reply = await callAction<{ conflict: boolean }>('club-tachi-save', {
            record,
            baseRevision: old?.revision ?? null,
          });
          if (reply.conflict) {
            setError('ほかの人が先に保存した回があります。いったん閉じて、開き直してください。');
            return;
          }
          const key = draftKey(date, part, tachi, round);
          localStorage.removeItem(key);
          localStorage.removeItem(`${key}:pending`);
          slots.push(key);
        }
      }
      await onSaved(count, slots);
      onClose();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSending(false);
    }
  };
  const finishPicking = () => {
    const lines = warnings();
    if (lines.length) setConfirm(lines);
    else void commit();
  };

  const people = pickable.filter((person) => {
    if (!matchesPerson(person, query)) return false;
    if (filter === 'male') return person.gender !== 'female';
    if (filter === 'female') return person.gender === 'female';
    if (filter === 'selection') return marks.has(person.id);
    return true;
  });
  const rows = Math.max(groups.length, next.group + 1);
  const total = groups.reduce((sum, ids) => sum + ids.length, 0);
  const missing = pickable.filter(
    (person) => marks.get(person.id)?.finished === false && !pickPlace(groups, person.id),
  );

  return (
    <SlideScreen open={open}>
      <div className="slide-bar">
        <button type="button" className="slide-back" onClick={onClose}>
          ‹ 立ちの記録
        </button>
        <h1>人を入れる {dateWithWeekday(date)}</h1>
      </div>
      <div className="slide-body">
        <div className="slide-inner pick-screen">
          <DndContext
            sensors={sensors}
            collisionDetection={detectPick}
            onDragStart={(event) => {
              setDragging(String(event.active.id).replace(/^bench:/, ''));
            }}
            onDragOver={(event) => setMessage(describe(event))}
            onDragCancel={() => {
              setDragging(null);
              setMessage(null);
            }}
            onDragEnd={finish}
          >
            <section className="pick-frame" aria-label="この日の立ち（右が大前）">
              <header className="pick-frame-head">
                <h2>
                  この日の立ち <small>右が大前</small>
                  {selectionNames.length > 0 && (
                    <span className="club-selection-badge">選考：{selectionNames.join('・')}</span>
                  )}
                </h2>
                <div className="pick-tools">
                  <label>
                    1立ち
                    <select
                      value={size}
                      onChange={(event) => setSize(Number(event.target.value))}
                      aria-label="1立ちの人数"
                    >
                      {GROUP_SIZES.map((choice) => (
                        <option key={choice} value={choice}>
                          {choice}人
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="small secondary"
                    disabled={total === 0}
                    onClick={back}
                  >
                    ↶ 1人戻す
                  </button>
                  <button
                    type="button"
                    className="small secondary"
                    disabled={total === 0}
                    onClick={cut}
                  >
                    ここで立ちを区切る
                  </button>
                </div>
              </header>
              <ol className="pick-rows">
                {Array.from({ length: rows }, (_, group) => {
                  const ids = groups[group] ?? [];
                  const slots = Math.max(size, ids.length);
                  const isCurrent = group === current;
                  return (
                    <li key={group} className="pick-row" data-current={isCurrent || undefined}>
                      <span className="pick-row-title">
                        {group + 1}立ち目
                        <small>
                          {ids.length}/{size}人
                        </small>
                      </span>
                      <RowSlots group={group}>
                        {Array.from({ length: slots }, (_, index) => {
                          const id = ids[index];
                          const label =
                            index === 0 ? '大前' : groupPositionName(index, Math.max(slots, 2));
                          return id ? (
                            <PlacedTag key={id} id={id} name={nameOf(id)} note={noteOf(id)} />
                          ) : (
                            <EmptySlot
                              key={`empty-${index}`}
                              next={next.group === group && next.index === index}
                              label={label}
                            />
                          );
                        })}
                      </RowSlots>
                    </li>
                  );
                })}
              </ol>
              <p className="pick-hint" role="status" data-idle={message === null || undefined}>
                {message ??
                  '名札を押した順に、大前から入ります。札をつかんで運ぶと、入れ替え・割り込み・外すができます。'}
              </p>
              {undo && (
                <p className="pick-undo">
                  <button
                    type="button"
                    className="small secondary"
                    onClick={() => {
                      setGroups(undo);
                      setUndo(null);
                    }}
                  >
                    ↶ 戻す
                  </button>
                </p>
              )}
            </section>

            <section className="pick-names" aria-label="部員の名札">
              <div className="pick-names-bar">
                <div className="seg" role="group" aria-label="絞り込み">
                  {FILTERS.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={filter === value ? 'seg-current' : undefined}
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  className="pick-search"
                  value={query}
                  placeholder="打っても探せる（やま／やまだ）"
                  aria-label="名前で探す"
                  autoComplete="off"
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === 'Backspace' && query === '') {
                      event.preventDefault();
                      back();
                    } else if (event.key === 'Enter') {
                      event.preventDefault();
                      if (query === '') cut();
                      else {
                        const first = people.find((person) => !pickPlace(groups, person.id));
                        if (first) {
                          press(first.id);
                          setQuery('');
                        }
                      }
                    }
                  }}
                />
              </div>
              <BenchZone>
                {(['male', 'female'] as const).map((gender) => (
                  <div key={gender} className="pick-gender" data-gender={gender}>
                    {byGradeGroups(people, gender).map((entry) => (
                      <div key={entry.grade} className="pick-grade">
                        <h3>
                          {gender === 'male' ? '男子' : '女子'} {GRADE_LABELS[entry.grade]}
                        </h3>
                        <div className="pick-grid">
                          {entry.people.map((person) => (
                            <BenchTag
                              key={person.id}
                              person={person}
                              placed={placedLabel(person.id)}
                              note={noteOf(person.id)}
                              onPick={() => press(person.id)}
                            />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
                {people.length === 0 && <p className="sub">当てはまる部員はいません</p>}
              </BenchZone>
            </section>
            <DragOverlay dropAnimation={null}>
              {dragging && <span className="pick-ghost">{oneLine(nameOf(dragging))}</span>}
            </DragOverlay>
          </DndContext>

          {missing.length > 0 && (
            <p className="pick-missing">
              入っていない人：{missing.map((person) => person.name).join('・')}（選考の人）
            </p>
          )}
          {confirm && (
            <div className="club-replace-confirm" role="alert">
              <p>すでに○×が入った回を変えます。</p>
              <ul>
                {confirm.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <div className="club-conflict-actions">
                <button type="button" className="small" onClick={() => void commit()}>
                  このまま変える
                </button>
                <button type="button" className="small secondary" onClick={() => setConfirm(null)}>
                  やめる
                </button>
              </div>
            </div>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="pick-foot">
            <label className="pick-count">
              回数
              <span>全部の立ちに同じ人で表を作る</span>
              <span className="club-stepper">
                <button
                  type="button"
                  aria-label="回数を減らす"
                  disabled={count <= Math.max(1, ...existing.map((round) => round.round))}
                  onClick={() => setCount(count - 1)}
                >
                  −
                </button>
                <b>{count}回</b>
                <button type="button" aria-label="回数を増やす" onClick={() => setCount(count + 1)}>
                  ＋
                </button>
              </span>
            </label>
            <button type="button" disabled={sending || total === 0} onClick={finishPicking}>
              ○×の入力へ（1立ち目 1回目から）
            </button>
          </div>
        </div>
      </div>
    </SlideScreen>
  );
}
