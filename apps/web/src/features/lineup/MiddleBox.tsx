import { useDroppable } from '@dnd-kit/core';
import type { LineupPart } from '@kyudo/core';
import { DraggableTag } from './DragTags.tsx';
import { dropIds } from './dropIds.ts';
import type { Tag } from './TagFace.tsx';

/**
 * 区分ごとの「入れていない人」の木の欄。板の札をここに落とすと外れる。
 * 集合時間を過ぎたときだけ、道場にいない人を別の札にして分ける
 */
export function MiddleBox({
  part,
  name,
  arrow,
  tags,
  away,
  gather,
  absent,
  removing,
  highlighted,
  onTag,
}: {
  part: LineupPart;
  /** 区分の名前（前半・後半・男子強練 など） */
  name: string;
  /** 板との位置の矢印（前半の板の下なら ↑）。なければ付けない */
  arrow: '↑' | '↓' | null;
  /** 入れていない人（集合時間の前は、道場にいない人もここ） */
  tags: Tag[];
  /** 集合時間を過ぎて、道場にいない人 */
  away: Tag[];
  /** 集合時間（HH:MM）と、過ぎたか */
  gather: { time: string; passed: boolean } | null;
  /** 欠席を連絡した人（強練だけ） */
  absent?: Tag[] | undefined;
  /** 板の札を持ち上げている間 */
  removing: boolean;
  highlighted: string | null;
  onTag: (id: string, element: HTMLElement) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dropIds.bench(part) });
  const className = ['middle-box', isOver && 'middle-over', removing && 'middle-removing']
    .filter(Boolean)
    .join(' ');
  const tagButton = (tag: Tag) => (
    <DraggableTag
      key={tag.id}
      tag={tag}
      selected={tag.id === highlighted}
      onClick={(element) => onTag(tag.id, element)}
    />
  );

  return (
    <div ref={setNodeRef} className={className} data-part={part}>
      <div className="middle-block">
        <h3>
          {arrow && <span aria-hidden="true">{arrow} </span>}
          {name}に入れていない<small>{tags.length}人</small>
        </h3>
        <div className="bench">{tags.map(tagButton)}</div>
      </div>
      {gather && (
        <div className="middle-block middle-away">
          <h3>
            道場にいない
            <small>
              {name}・{gather.time}
            </small>
          </h3>
          {gather.passed ? (
            away.length > 0 ? (
              <div className="bench">{away.map(tagButton)}</div>
            ) : (
              <p className="middle-hint">集合時間を過ぎて、道場にいない人はいません</p>
            )
          ) : (
            <p className="middle-hint">{gather.time}（集合）を過ぎたらここに出ます</p>
          )}
        </div>
      )}
      {absent && absent.length > 0 && (
        <div className="middle-block middle-away">
          <h3>
            欠席の連絡<small>{absent.length}人</small>
          </h3>
          <div className="bench">{absent.map(tagButton)}</div>
        </div>
      )}
      {removing && <p className="middle-remove-note">置くと外す</p>}
    </div>
  );
}
