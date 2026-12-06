import {
  GROUP_SIZE,
  groupPositionName,
  lineupColumnName,
  type GroupSize,
  type LineupFormat,
  type LineupTarget,
  type LineupWarning,
  type LineupPart,
} from '@kyudo/core';
import { Fragment } from 'react';
import { DraggableTag, DropGap, DropSlot, GroupHandle, type DropHint } from './DragTags.tsx';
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
    /** 区分。落とし先の識別子に使う */
    part: LineupPart;
    onTag: (id: string, element: HTMLElement) => void;
    onSlot: (target: LineupTarget) => void;
    /** 札を移す先の「＋」を出す（札を選んでいる間と、ドラッグの間） */
    slots: boolean;
    /** ドラッグ中の札を、どの札のどこに落とすか */
    hint: { id: string; place: DropHint } | null;
    /** 立ちを持ち上げている間（立ちと立ちの間の落とし先を出す） */
    movingGroup: boolean;
    /** 立ちの名前を持ち上げて動かせないようにする（記録の画面） */
    fixedGroups?: boolean;
  };
  /** 注意のある列と強さ。指定すると、列の名前を押して文を見られる */
  warnings?: LineupWarning[];
  onWarning?: (column: number) => void;
  /** 列の名前の前に付ける言葉（男子・女子）。列ごと */
  columnPrefixes?: (string | null)[] | undefined;
  /** 立ちの右（板の左）に出す、的中率の幅。列ごと */
  columnNotes?: (string | null)[] | undefined;
  /** 強練の立ちの役割（スタメンの立ちは緑の札にする）。列ごと */
  columnZones?: string[] | undefined;
  /** 列の名前を、「◯立ち目」の代わりに出す言葉。列ごと（記録の画面の「スタメン」「控え」） */
  columnTitles?: string[] | undefined;
  /** 並んでいる人数ぶんだけ位置を出す（8つの位置を空けない） */
  compact?: boolean;
};

/** 木札を並べた板。右端が大前（先頭）で、的割りの列の中は上から引く順 */
export function LineupBoard(props: LineupBoardProps) {
  const {
    format,
    columns,
    highlighted,
    editing,
    warnings = [],
    onWarning,
    columnPrefixes,
    columnNotes,
    columnZones,
    columnTitles,
    compact,
  } = props;
  const strengthOf = (index: number) =>
    warnings.some((warning) => warning.column === index && warning.strength === 'hard')
      ? 'hard'
      : warnings.some((warning) => warning.column === index)
        ? 'soft'
        : null;
  /** 立ちの横の位置の数。8か9 */
  const positions = compact
    ? Math.max(1, ...columns.map((column) => column.length))
    : Math.max(props.groupSize ?? GROUP_SIZE, ...columns.map((column) => column.length));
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
        part={editing.part}
        column={index}
        label={`${lineupColumnName(format, index)}に移す`}
        onClick={() => editing.onSlot({ type: 'column', index })}
      />
    );

  /** 列の名前。強い注意は赤にして ⚠、弱い注意は黄色の枠。押すと注意の文を見られる */
  const columnName = (index: number, className: string) => {
    const name =
      columnTitles?.[index] ?? `${columnPrefixes?.[index] ?? ''}${lineupColumnName(format, index)}`;
    const strength = strengthOf(index);
    const classes = [
      className,
      strength === 'hard' && 'board-warned',
      strength === 'soft' && 'board-soft',
      columnZones?.[index] === 'starter' && 'board-starter',
    ]
      .filter(Boolean)
      .join(' ');
    const content = (
      <>
        {strength === 'hard' && <span aria-hidden="true">⚠</span>}
        {name}
      </>
    );
    if (format === 'groups' && editing && !editing.fixedGroups) {
      return (
        <GroupHandle
          part={editing.part}
          index={index}
          className={classes}
          label={`${name}。長押しで動かす${strength ? '。注意があります' : ''}`}
          onClick={() => onWarning?.(index)}
        >
          {content}
        </GroupHandle>
      );
    }
    if (!strength) return <span className={classes}>{name}</span>;
    return (
      <button
        type="button"
        className={classes}
        aria-label={`${name}に注意があります`}
        onClick={() => onWarning?.(index)}
      >
        {content}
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
      {editing?.movingGroup && <DropGap part={editing.part} index={0} active />}
      {columns.map((column, index) => (
        <Fragment key={index}>
          <li data-warn={strengthOf(index) ?? undefined}>
            {columnName(index, 'board-group-name')}
            <div className={positions > GROUP_SIZE ? 'board-row board-row-wide' : 'board-row'}>
              {Array.from({ length: positions }, (_, at) => {
                const face = column[at];
                return (
                  <div key={at} className="board-position">
                    <span className="board-label">
                      {face ? groupPositionName(at, column.length) : ' '}
                    </span>
                    {face ? tag(face) : at === column.length && slot(index)}
                  </div>
                );
              })}
            </div>
            {columnNotes?.[index] && <span className="board-note">{columnNotes[index]}</span>}
          </li>
          {editing?.movingGroup && <DropGap part={editing.part} index={index + 1} active />}
        </Fragment>
      ))}
    </ol>
  );
}
