/** 読み込み中の、灰色の仮の形。画面の形に近いものを選ぶ */
type SkeletonProps = {
  /** `lines` は文章の行、`rows` は一覧の行、`blocks` はカードや図 */
  shape?: 'lines' | 'rows' | 'blocks';
  count?: number;
  /** 一覧（`ul`）の中に置くときは `li` にする */
  as?: 'div' | 'li';
};

const DEFAULT_COUNT = { lines: 3, rows: 4, blocks: 2 } as const;

export function Skeleton({ shape = 'lines', count, as: Tag = 'div' }: SkeletonProps) {
  const items = count ?? DEFAULT_COUNT[shape];
  return (
    <Tag className={`skeleton skeleton-${shape}`} role="status" aria-label="読み込み中">
      {Array.from({ length: items }, (_, index) => (
        <span key={index} className="skeleton-item" />
      ))}
    </Tag>
  );
}
