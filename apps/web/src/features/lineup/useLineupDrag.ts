import { MouseSensor, TouchSensor, useSensor, useSensors, type DragMoveEvent } from '@dnd-kit/core';
import {
  canInsertBeside,
  dropInLineup,
  groupSizeOf,
  lineupColumnName,
  MAX_GROUP_SIZE,
  moveBetweenLineups,
  moveGroup,
  type GroupSize,
  type Lineup,
  type LineupFormat,
  type LineupPart,
  type LineupTarget,
  type Participant,
} from '@kyudo/core';
import { useState } from 'react';
import type { DropHint } from './DragTags.tsx';
import { parseDrop, parseGroup, type DropRef } from './dropIds.ts';
import { dropMessage } from './dropMessage.ts';

/** 指で触れてからこの時間（ミリ秒）押し続けるとドラッグになる。すぐ動かすと画面が送られる */
const TOUCH_HOLD_MS = 100;
/** この距離（px）までのぶれは、押しただけとして扱う */
const MOVE_TOLERANCE_PX = 8;

type Params = {
  parts: LineupPart[];
  draftOf: (part: LineupPart) => Lineup | null;
  /** その人の参加の状況（どの区分の参加者か） */
  entryOf: (id: string) => Participant | undefined;
  /** 札に出す名前 */
  nameOf: (id: string) => string;
  /** 並べ方の設定のうち、札を動かすときに使うもの */
  settings: { groupSize: GroupSize; format: LineupFormat };
  /** 区分ごとの新しい内容を反映する（戻せるように履歴も残る） */
  apply: (changes: Partial<Record<LineupPart, Lineup>>) => void;
};

/**
 * 札の入れ替え・移動と、立ちの並べ替えの操作（選ぶ・メニュー・ドラッグ・落とす）。
 * 見た目は持たず、いま何を選んでいるか・どこに落とすかの状態と、落としたときの反映だけを扱う。
 */
export function useLineupDrag({ parts, draftOf, entryOf, nameOf, settings, apply }: Params) {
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
      nameOf,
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

  return {
    selected,
    setSelected,
    dragging,
    setDragging,
    menu,
    setMenu,
    hint,
    sensors,
    placedPart,
    sizeOf,
    formatOfMember,
    drop,
    showHint,
    finish,
    pick,
    onDragEnd,
    movingGroup,
    draggingGroup,
    removing,
    active,
    bubbleText,
  };
}
