import type { ReactNode } from 'react';

/** 一覧や表を絞り込む枠。ほかの画面の同じ役目の枠と、同じ面・同じ欄の形にそろえる */
export function FilterPanel({ children }: { children: ReactNode }) {
  return <div className="filter-panel">{children}</div>;
}

/** 面の中で、短い選択を横に並べる行 */
export function FilterRow({ children }: { children: ReactNode }) {
  return <div className="filter-row">{children}</div>;
}
