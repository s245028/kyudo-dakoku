import type { InventoryPlace, InventorySnapshot } from '@kyudo/core';

type Layout = Pick<InventorySnapshot, 'shelves' | 'sections' | 'stocks' | 'units'>;

/** 置き場所の行の見え方。説明の文と、「棚なしにする」「棚ありにする」を出すか */
export type PlaceShelvesView = {
  detail: string;
  /** 「棚なしにする」を出す（棚あり・棚が0のとき） */
  canMakeFlat: boolean;
  /** 「棚ありにする」を出す（棚なしで、区画に在庫の行（0の行も）も1点物もないとき） */
  canMakeShelved: boolean;
};

/**
 * 画面で先にわかる範囲の判定（過去の記録などはサーバーが断る）。
 * 棚があれば「棚なし」にできず、中に在庫（0の行も含む）や1点物があれば「棚あり」にできない
 */
export function placeShelvesView(place: InventoryPlace, layout: Layout): PlaceShelvesView {
  if (place.hasShelves) {
    const shelves = layout.shelves.filter((shelf) => shelf.placeId === place.id).length;
    return {
      detail: shelves === 0 ? '棚がまだありません' : `棚 ${shelves}つ`,
      canMakeFlat: shelves === 0,
      canMakeShelved: false,
    };
  }
  const sectionIds = new Set(
    layout.sections.filter((section) => section.placeId === place.id).map((section) => section.id),
  );
  const items = new Set([
    ...layout.stocks.filter((stock) => sectionIds.has(stock.sectionId)).map((s) => s.itemId),
    ...layout.units
      .filter((unit) => unit.sectionId !== null && sectionIds.has(unit.sectionId))
      .map((unit) => unit.itemId),
  ]);
  return {
    detail: items.size === 0 ? 'まるごと1区画' : `まるごと1区画・中に${items.size}品`,
    canMakeFlat: false,
    canMakeShelved: items.size === 0,
  };
}
