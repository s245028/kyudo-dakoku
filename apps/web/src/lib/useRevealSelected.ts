import { useEffect, type RefObject } from 'react';
import { revealedScroll } from './revealPosition.ts';

/**
 * 切り替えの札が横にはみ出してスクロールする並びのとき、選択中の札が見える位置までスクロールする。
 * はみ出さない並び（ほとんど）では、何もしない。スワイプで面を変えたときに、札の選択中も追いかけるため
 */
export function useRevealSelected(row: RefObject<HTMLElement | null>, selected: unknown) {
  useEffect(() => {
    const el = row.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    const current = el.querySelector<HTMLElement>(
      '[aria-pressed="true"], [aria-selected="true"], .seg-current',
    );
    if (!current) return;
    const view = el.getBoundingClientRect();
    const box = current.getBoundingClientRect();
    const next = revealedScroll({
      itemTop: box.left,
      itemBottom: box.right,
      viewTop: view.left,
      viewBottom: view.right,
      scroll: el.scrollLeft,
    });
    if (next !== el.scrollLeft) el.scrollTo({ left: next });
  }, [row, selected]);
}
