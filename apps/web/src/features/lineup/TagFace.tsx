export type Tag = {
  id: string;
  name: string;
  /** 札の下に出す印（遅・欠など） */
  mark?: string;
  /** 札の役割を示す印（強練の「控え」） */
  badge?: string;
  /** 札に小さく出す数字。[今日の合計, 直前の回]（記録の画面の入れ替え） */
  stats?: [string, string];
};

/** 木札に書く内容 */
export function TagFace({ tag }: { tag: Tag }) {
  return (
    <>
      <span className="tag-name">{tag.name}</span>
      {tag.badge && <span className="tag-badge">{tag.badge}</span>}
      {tag.stats && (
        <span className="tag-stats">
          <b>{tag.stats[0]}</b>
          <i>{tag.stats[1]}</i>
        </span>
      )}
      {tag.mark && <span className="tag-mark">{tag.mark}</span>}
    </>
  );
}
