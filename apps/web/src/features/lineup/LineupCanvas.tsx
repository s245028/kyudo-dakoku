import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragMoveEvent,
} from '@dnd-kit/core';
import {
  canInsertBeside,
  dropInLineup,
  type GroupSize,
  type Lineup,
  type LineupTarget,
} from '@kyudo/core';
import { useState, type ReactNode } from 'react';
import { detectDrop } from './collision.ts';
import { DraggableTag, type DropHint } from './DragTags.tsx';
import { dropIds, targetOfDrop } from './dropIds.ts';
import { dropMessage } from './dropMessage.ts';
import { LineupBoard } from './LineupBoard.tsx';
import { LineupMenu } from './LineupMenu.tsx';
import { TagFace, type Tag } from './TagFace.tsx';

/** 指で触れてからこの時間（ミリ秒）押し続けるとドラッグになる。すぐ動かすと画面が送られる */
const TOUCH_HOLD_MS = 200;
/** この距離（px）までのぶれは、押しただけとして扱う */
const MOVE_TOLERANCE_PX = 8;
/** 画面の上下の端からこの割合まで札を運ぶと、画面を送る。下の保存の欄に重ねると送れる幅 */
const AUTO_SCROLL = { threshold: { x: 0, y: 0.12 } };

type LineupCanvasProps = {
  draft: Lineup;
  /** 手で直すときの、1立ちの人数 */
  groupSize: GroupSize;
  /** 板にいない参加者 */
  bench: Tag[];
  /** 板にいない参加者のうち、練習が始まっても道場にいない人 */
  away: Tag[];
  tagOf: (memberId: string) => Tag;
  /** 注意のある列と、その文 */
  warnings: { column: number; message: string }[];
  onChange: (groups: Lineup['groups']) => void;
  /** 札掛けの下に出すもの（立ちを増やす、注意、捨てる・削除） */
  children?: ReactNode;
  /** 札箱のすぐ下に、いっしょに固定するもの（保存の欄） */
  footer?: ReactNode;
};

/**
 * 札掛け（板）と、札箱（入れていない人）。札はドラッグして直す。
 * 札を短く押すとメニューが出て、入れ替え先（移す先）を押しても直せる。
 */
export function LineupCanvas(props: LineupCanvasProps) {
  const { draft, groupSize, bench, away, tagOf, warnings, onChange, children, footer } = props;
  /** 入れ替え先（移す先）を押す選び方にしている札 */
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  /** 短く押した札のメニュー */
  const [menu, setMenu] = useState<{
    id: string;
    anchor: { left: number; bottom: number; width: number };
  } | null>(null);
  /** ドラッグ中の札を、どの札のどこに落とすか */
  const [hint, setHint] = useState<{ id: string; place: DropHint } | null>(null);
  /** ドラッグ中の札の、いまの置き先 */
  const [over, setOver] = useState<LineupTarget | null>(null);
  /** 押した注意の列 */
  const [warnedColumn, setWarnedColumn] = useState<number | null>(null);
  const [awayOpen, setAwayOpen] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: MOVE_TOLERANCE_PX } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: TOUCH_HOLD_MS, tolerance: MOVE_TOLERANCE_PX },
    }),
  );
  const placed = new Set(draft.groups.flat());
  const active = dragging ?? selected;

  function drop(memberId: string, target: LineupTarget) {
    setSelected(null);
    const groups = dropInLineup(draft.format, draft.groups, memberId, target, groupSize);
    if (groups !== draft.groups) onChange(groups);
  }

  /** いまの指の位置が指す、落とし先 */
  function targetOf(event: DragMoveEvent): LineupTarget | null {
    const hit = event.collisions?.[0];
    const target = hit && targetOfDrop(String(hit.id));
    if (!target || target.type !== 'tag') return target ?? null;
    const place = (hit.data as { place?: DropHint } | undefined)?.place;
    const beside =
      place !== 'on' &&
      canInsertBeside(
        draft.format,
        draft.groups,
        String(event.active.id),
        target.memberId,
        groupSize,
      );
    return { ...target, side: beside ? place : undefined };
  }

  function showHint(event: DragMoveEvent) {
    const target = targetOf(event);
    const next: { id: string; place: DropHint } | null =
      target?.type === 'tag' ? { id: target.memberId, place: target.side ?? 'on' } : null;
    setHint((current) =>
      current?.id === next?.id && current?.place === next?.place ? current : next,
    );
    setOver((current) => (JSON.stringify(current) === JSON.stringify(target) ? current : target));
  }

  const finish = () => {
    setDragging(null);
    setHint(null);
    setOver(null);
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
    // どちらも板にない場合は、選び直すだけ
    if (!placed.has(selected) && !placed.has(memberId)) return setSelected(memberId);
    drop(selected, { type: 'tag', memberId });
  }

  const unplacedTag = (tag: Tag) => (
    <DraggableTag
      key={tag.id}
      tag={tag}
      selected={tag.id === selected || tag.id === menu?.id}
      onClick={(element) => pick(tag.id, element)}
    />
  );
  const removing = dragging !== null && placed.has(dragging);
  const bubble = dragging
    ? dropMessage({
        format: draft.format,
        groups: draft.groups,
        target: over,
        nameOf: (id) => tagOf(id).name,
      })
    : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={detectDrop(draft.format)}
      autoScroll={AUTO_SCROLL}
      onDragStart={(event) => {
        setSelected(null);
        setMenu(null);
        setDragging(String(event.active.id));
      }}
      onDragMove={showHint}
      onDragOver={showHint}
      onDragCancel={finish}
      onDragEnd={(event) => {
        finish();
        const target = targetOf(event);
        if (target) drop(String(event.active.id), target);
      }}
    >
      <div className="rack">
        <LineupBoard
          format={draft.format}
          columns={draft.groups.map((group) => group.map(tagOf))}
          groupSize={groupSize}
          highlighted={selected ?? menu?.id ?? null}
          warnings={warnings}
          onWarning={(column) => setWarnedColumn(warnedColumn === column ? null : column)}
          editing={{
            onTag: pick,
            onSlot: (target) => selected && drop(selected, target),
            slots: active !== null,
            hint,
          }}
        />
      </div>
      {warnedColumn !== null && (
        <p className="form-error" role="status">
          {warnings.find((warning) => warning.column === warnedColumn)?.message}
        </p>
      )}
      {selected !== null && (
        <p className="lineup-selecting" role="status">
          入れ替える札か「＋」を押してください
        </p>
      )}
      {children}
      <div className="lineup-dock">
        <Bench
          count={bench.length}
          awayCount={away.length}
          awayOpen={awayOpen}
          onAway={() => setAwayOpen(!awayOpen)}
          removing={removing}
        >
          {bench.map(unplacedTag)}
        </Bench>
        {awayOpen && away.length > 0 && (
          <div className="dock-away">
            <p>道場にいない人（入室すると札箱に移ります）</p>
            <div className="bench">{away.map(unplacedTag)}</div>
          </div>
        )}
        {footer}
      </div>
      {menu && (
        <LineupMenu
          anchor={menu.anchor}
          placed={placed.has(menu.id)}
          onSwap={() => {
            setSelected(menu.id);
            setMenu(null);
          }}
          onBench={() => {
            drop(menu.id, { type: 'bench' });
            setMenu(null);
          }}
          onClose={() => setMenu(null)}
        />
      )}
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <span className="drag-ghost">
            {bubble && (
              <span className="drop-bubble" role="status">
                {bubble}
              </span>
            )}
            <span className="tag tag-ghost">
              <TagFace tag={tagOf(dragging)} />
            </span>
          </span>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/** 札箱（入れていない人の置き場）。板の札をここに落とすと外れる */
function Bench({
  count,
  awayCount,
  awayOpen,
  onAway,
  removing,
  children,
}: {
  count: number;
  awayCount: number;
  awayOpen: boolean;
  onAway: () => void;
  /** 板の札を持ち上げている間 */
  removing: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropIds.bench });
  const className = ['lineup-bench', isOver && 'bench-over', removing && 'bench-removing']
    .filter(Boolean)
    .join(' ');

  return (
    <div ref={setNodeRef} className={className}>
      <div className="bench-head">
        <h3>札箱（入れていない人 {count}人）</h3>
        {awayCount > 0 && (
          <button type="button" className="bench-away" aria-expanded={awayOpen} onClick={onAway}>
            道場にいない {awayCount}人 ›
          </button>
        )}
      </div>
      <div className="bench">{children}</div>
      {removing && <p className="bench-remove-note">札箱に置くと外す（入れていない人へ）</p>}
    </div>
  );
}
