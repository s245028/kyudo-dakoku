import {
  GROUP_SIZE,
  groupPositionName,
  lineupColumnName,
  type GroupSize,
  type LineupFormat,
  type LineupTarget,
} from '@kyudo/core';
import { DraggableTag, DropSlot, type DropHint } from './DragTags.tsx';
import { TagFace, type Tag } from './TagFace.tsx';

type LineupBoardProps = {
  format: LineupFormat;
  columns: Tag[][];
  /** 立ちで空けておく人数。指定しなければ、並んでいる人数に合わせる */
  groupSize?: GroupSize;
  /** 強調する札（選んでいる札、自分の札） */
  highlighted?: string | null;
  /** 指定すると、札を押したりドラッグしたりして直せる（`DndContext` の中で使う） */
  editing?: {
    onTag: (id: string, element: HTMLElement) => void;
    onSlot: (target: LineupTarget) => void;
    /** 札を移す先の「＋」を出す（札を選んでいる間と、ドラッグの間） */
    slots: boolean;
    /** ドラッグ中の札を、どの札のどこに落とすか */
    hint: { id: string; place: DropHint } | null;
  };
  /** 注意のある列（列の番号と、その注意の文）。指定すると、列の名前を押して文を見られる */
  warnings?: { column: number; message: string }[];
  onWarning?: (column: number) => void;
};

/** 木札を並べた板。右端が大前（先頭）で、的割りの列の中は上から引く順 */
export function LineupBoard(props: LineupBoardProps) {
  const { format, columns, highlighted, editing, warnings = [], onWarning } = props;
  const warned = (index: number) => warnings.some((warning) => warning.column === index);
  /** 立ちの横の位置の数。8か9 */
  const positions = Math.max(
    props.groupSize ?? GROUP_SIZE,
    ...columns.map((column) => column.length),
  );
  const tag = (face: Tag) =>
    editing ? (
      <DraggableTag
        key={face.id}
        tag={face}
        selected={face.id === highlighted}
        hint={editing.hint?.id === face.id ? editing.hint.place : null}
        onClick={(element) => editing.onTag(face.id, element)}
      />
    ) : (
      <span key={face.id} className={face.id === highlighted ? 'tag tag-highlighted' : 'tag'}>
        <TagFace tag={face} />
      </span>
    );

  /** 列の最後に足す場所 */
  const slot = (index: number) =>
    editing?.slots && (
      <DropSlot
        column={index}
        label={`${lineupColumnName(format, index)}に移す`}
        onClick={() => editing.onSlot({ type: 'column', index })}
      />
    );

  /** 列の名前。注意のある列は、赤にして ⚠ を付け、押すと注意の文を見られる */
  const columnName = (index: number, className: string) => {
    const name = lineupColumnName(format, index);
    if (!warned(index)) return <span className={className}>{name}</span>;
    return (
      <button
        type="button"
        className={`${className} board-warned`}
        aria-label={`${name}に注意があります`}
        onClick={() => onWarning?.(index)}
      >
        <span aria-hidden="true">⚠</span>
        {name}
      </button>
    );
  };

  if (format === 'targets') {
    return (
      <ol className="board board-targets">
        {columns.map((column, index) => (
          <li key={index} className="board-column">
            {columnName(index, 'board-label')}
            {column.map(tag)}
            {slot(index)}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol className="board board-groups">
      {columns.map((column, index) => (
        <li key={index}>
          {columnName(index, 'board-group-name')}
          <div className={positions > GROUP_SIZE ? 'board-row board-row-wide' : 'board-row'}>
            {Array.from({ length: positions }, (_, at) => {
              const face = column[at];
              return (
                <div key={at} className="board-position">
                  <span className="board-label">
                    {face ? groupPositionName(at, column.length) : '\u00a0'}
                  </span>
                  {face ? tag(face) : at === column.length && slot(index)}
                </div>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}
