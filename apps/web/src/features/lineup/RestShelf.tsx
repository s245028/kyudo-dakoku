import { DraggableTag } from './DragTags.tsx';
import type { Tag } from './TagFace.tsx';

/**
 * いちばん下の「休み・不参加」の棚。欠席の連絡をした人など、自動では並べない人。
 * 当日急に参加できる人のために、札は手で板に動かせる（押して入れ先を選ぶ、またはドラッグ）
 */
export function RestShelf({
  off,
  highlighted,
  onTag,
}: {
  off: Tag[];
  highlighted: string | null;
  onTag: (id: string, element: HTMLElement) => void;
}) {
  if (off.length === 0) return null;
  return (
    <section className="rest-shelf" aria-label="休み・不参加">
      <h3>
        休み・不参加
        <small>自動では並べません。急に参加できる人は、板へ動かせます（{off.length}人）</small>
      </h3>
      <div className="bench">
        {off.map((tag) => (
          <DraggableTag
            key={tag.id}
            tag={tag}
            selected={tag.id === highlighted}
            onClick={(element) => onTag(tag.id, element)}
          />
        ))}
      </div>
    </section>
  );
}
