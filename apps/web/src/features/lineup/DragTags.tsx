import { useDraggable, useDroppable } from '@dnd-kit/core';
import type { LineupPart } from '@kyudo/core';
import type { ReactNode } from 'react';
import { TagFace, type Tag } from './TagFace.tsx';
import { dropIds } from './dropIds.ts';

/** `on` は入れ替え、`before` と `after` はその札の前後に入れる */
export type DropHint = 'on' | 'before' | 'after';

/** 押して選ぶことも、ドラッグすることも、上に別の札を落とすこともできる札 */
export function DraggableTag({
  tag,
  selected,
  hint,
  onClick,
}: {
  tag: Tag;
  selected: boolean;
  /** この札の上にドラッグしている */
  hint?: DropHint | null;
  /** 押したとき。メニューを出す位置のために、札の要素を渡す */
  onClick: (element: HTMLElement) => void;
}) {
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({ id: tag.id });
  const { setNodeRef: setDropRef } = useDroppable({ id: dropIds.tag(tag.id) });
  const className = [
    'tag tag-draggable',
    selected && 'tag-highlighted',
    isDragging && 'tag-dragging',
    hint && !isDragging && `tag-drop-${hint}`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      type="button"
      className={className}
      aria-pressed={selected}
      onClick={(event) => onClick(event.currentTarget)}
      // 長押しで出るメニューは、ドラッグの邪魔になる
      onContextMenu={(event) => event.preventDefault()}
      {...listeners}
    >
      <TagFace tag={tag} />
    </button>
  );
}

/** 列の最後の「＋」。押すか、札を落とすと移る */
export function DropSlot({
  part,
  column,
  label,
  onClick,
}: {
  part: LineupPart;
  column: number;
  label: string;
  onClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropIds.column(part, column) });

  return (
    <button
      ref={setNodeRef}
      type="button"
      className={isOver ? 'tag tag-empty tag-over' : 'tag tag-empty'}
      aria-label={label}
      onClick={onClick}
    >
      ＋
    </button>
  );
}

/** 立ちの名前の札。長押しで持ち上げると、立ちごと動かせる（立ちと立ちの間に置く） */
export function GroupHandle({
  part,
  index,
  className,
  label,
  onClick,
  children,
}: {
  part: LineupPart;
  index: number;
  className: string;
  label: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: dropIds.group(part, index) });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={isDragging ? `${className} board-group-dragging` : className}
      aria-label={label}
      onClick={onClick}
      onContextMenu={(event) => event.preventDefault()}
      {...listeners}
    >
      {children}
    </button>
  );
}

/** 立ちと立ちの間。立ちを持ち上げている間だけ広がり、緑の線で置き場所を示す */
export function DropGap({
  part,
  index,
  active,
}: {
  part: LineupPart;
  index: number;
  active: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropIds.gap(part, index) });
  return (
    <li
      ref={setNodeRef}
      className="board-gap"
      data-active={active}
      data-over={isOver}
      aria-hidden="true"
    />
  );
}
