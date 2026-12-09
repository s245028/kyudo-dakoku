/**
 * 一覧の中で、項目が見える位置になるスクロール量を返す。すでに全部見えていれば、いまの量のまま。
 * 見えていなければ、項目が真ん中あたりに来る量（0 未満・下の限りは、呼ぶ側で収める）
 */
export function revealedScroll(input: {
  itemTop: number;
  itemBottom: number;
  viewTop: number;
  viewBottom: number;
  scroll: number;
}): number {
  const { itemTop, itemBottom, viewTop, viewBottom, scroll } = input;
  if (itemTop >= viewTop && itemBottom <= viewBottom) return scroll;
  const itemMiddle = (itemTop + itemBottom) / 2;
  const viewMiddle = (viewTop + viewBottom) / 2;
  return Math.max(0, scroll + itemMiddle - viewMiddle);
}
