import { Skeleton } from './Skeleton.tsx';

/**
 * スワイプで隣に見える面の、簡易版（見出しと読み込み中の枠だけ）。
 * 中身が重い面は、本物を隣に描かず、これで見せる
 */
export function SwipeSide({ title }: { title: string }) {
  return (
    <div aria-hidden="true">
      <h3 className="cal-face-title">{title}</h3>
      <Skeleton shape="rows" count={4} />
    </div>
  );
}
