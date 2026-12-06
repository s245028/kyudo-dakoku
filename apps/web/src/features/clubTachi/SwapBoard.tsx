import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  countRows,
  memberClubRows,
  registeredIds,
  trainingZoneLabel,
  trainingZonesByPosition,
  type ClubRound,
  type LineupPart,
  type LineupRoster,
  type TrainingKind,
} from '@kyudo/core';
import { useState } from 'react';
import { callAction, messageOf } from '../../lib/api.ts';
import { detectDrop } from '../lineup/collision.ts';
import type { DropHint } from '../lineup/DragTags.tsx';
import { parseDrop } from '../lineup/dropIds.ts';
import { LineupBoard } from '../lineup/LineupBoard.tsx';
import { TagFace, type Tag } from '../lineup/TagFace.tsx';

/** 指で触れてからこの時間（ミリ秒）で、札を動かせる */
const TOUCH_HOLD_MS = 100;
const MOVE_TOLERANCE_PX = 8;

const tally = (rounds: readonly ClubRound[], memberId: string) => {
  const { shots, hits } = countRows(memberClubRows(rounds, memberId));
  return shots === 0 ? '—' : `${hits}/${shots}`;
};

/**
 * 登録メンバーの入れ替え。立ち順の画面と同じ札掛けの形に、スタメンと控えを横に並べる。
 * 札を押して2枚選ぶか、ドラッグして重ねると入れ替わる（スタメンの中・控えの中・間のどれでも）。
 * 札には、今日のここまでの合計（団練の記録も含む）と、直前の回の4射の的中を出す。
 * 入れ替えは次の回から。前の回の記録は、その時の人のまま。今の並びだけを出し、履歴は残さない
 */
export function SwapBoard({
  date,
  part,
  kind,
  groups,
  roster,
  allRounds,
  partRounds,
  lastRound,
  nameOf,
  reload,
}: {
  date: string;
  part: LineupPart;
  kind: TrainingKind;
  groups: string[][];
  roster: LineupRoster;
  /** 今日の部の立ちの記録すべて（今日の合計に使う） */
  allRounds: readonly ClubRound[];
  /** この区分の記録（直前の回の的中と、前の回からの位置の変わり方に使う） */
  partRounds: readonly ClubRound[];
  /** 記録が終わっている、いちばん後ろの回 */
  lastRound: number;
  nameOf: (memberId: string) => string;
  reload: () => Promise<unknown>;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [hint, setHint] = useState<{ id: string; place: DropHint } | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: MOVE_TOLERANCE_PX } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: TOUCH_HOLD_MS, tolerance: MOVE_TOLERANCE_PX },
    }),
  );
  const registered = registeredIds(roster);
  const zones = trainingZonesByPosition(kind, groups.length);
  const single = kind === 'male' || kind === 'female';

  /** 直前の回での、その人の立ちと位置 */
  const before = new Map<string, string>();
  for (const round of partRounds.filter((entry) => entry.round === lastRound)) {
    round.archers.forEach((archer, index) => {
      if (archer.memberId) before.set(archer.memberId, `${round.tachi}:${index}`);
    });
  }
  const tagOf = (memberId: string, group: number, index: number): Tag => {
    const last = partRounds
      .filter((round) => round.round === lastRound)
      .flatMap((round) => round.archers.filter((archer) => archer.memberId === memberId))
      .map((archer) => archer.shots);
    const lastTally = countRows(last);
    const moved = before.has(memberId) && before.get(memberId) !== `${group + 1}:${index}`;
    return {
      id: memberId,
      name: nameOf(memberId),
      stats: [
        tally(allRounds, memberId),
        lastTally.shots === 0 ? '—' : `${lastTally.hits}/${lastTally.shots}`,
      ],
      ...(moved ? { badge: '変更' } : {}),
    };
  };
  // スタメンの立ち・控えの立ちの、登録メンバーだけを並べる
  const shown = zones.flatMap((zone, group) =>
    zone.zone === 'other'
      ? []
      : [
          {
            group,
            title: single
              ? zone.zone === 'starter'
                ? 'スタメン'
                : '控え'
              : trainingZoneLabel(zone, 'both'),
            tags: (groups[group] ?? [])
              .filter((id) => registered.has(id))
              .map((id, index) => tagOf(id, group, index)),
          },
        ],
  );

  async function swap(a: string, b: string) {
    if (a === b || sending) return;
    setSending(true);
    setError('');
    try {
      await callAction('club-swap', { date, part, a, b });
      setPicked(null);
      await reload();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSending(false);
    }
  }
  function choose(memberId: string) {
    if (picked === null) return setPicked(memberId);
    if (picked === memberId) return setPicked(null);
    void swap(picked, memberId);
  }
  function finish(event: DragEndEvent) {
    setDragging(null);
    setHint(null);
    const hit = event.collisions?.[0];
    const ref = hit && parseDrop(String(hit.id));
    if (ref && ref.kind === 'tag') void swap(String(event.active.id), ref.memberId);
  }

  return (
    <section className="swap-board" aria-label="スタメンと控えの入れ替え">
      <h3>
        <span aria-hidden="true">⇄ </span>次の回の立ち順を決める
      </h3>
      <p className="sub">
        札を2枚押すか、重ねるように動かすと、入れ替わります（スタメンの中・控えの中・間のどれでも）。
        札の数字は、上が今日の合計（団練も含む）、下が直前の回の的中です。
      </p>
      <DndContext
        sensors={sensors}
        collisionDetection={detectDrop(() => 'groups')}
        onDragStart={(event) => {
          setPicked(null);
          setDragging(String(event.active.id));
        }}
        onDragOver={(event) => {
          const hit = event.collisions?.[0];
          const ref = hit && parseDrop(String(hit.id));
          setHint(ref && ref.kind === 'tag' ? { id: ref.memberId, place: 'on' } : null);
        }}
        onDragCancel={() => {
          setDragging(null);
          setHint(null);
        }}
        onDragEnd={finish}
      >
        <div className="rack">
          <LineupBoard
            format="groups"
            columns={shown.map((entry) => entry.tags)}
            columnTitles={shown.map((entry) => entry.title)}
            highlighted={picked}
            compact
            editing={{
              part,
              onTag: (id) => choose(id),
              onSlot: () => undefined,
              slots: false,
              hint,
              movingGroup: false,
              fixedGroups: true,
            }}
          />
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <span className="drag-ghost">
              <span className="tag tag-ghost">
                <TagFace tag={{ id: dragging, name: nameOf(dragging) }} />
              </span>
            </span>
          )}
        </DragOverlay>
      </DndContext>
      <p className="form-error" role="alert">
        {error}
      </p>
    </section>
  );
}
