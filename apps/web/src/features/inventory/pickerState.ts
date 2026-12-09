import {
  sectionPathLabels,
  type InventoryPlace,
  type InventoryShelf,
  type InventorySnapshot,
} from '@kyudo/core';

type Layout = Pick<InventorySnapshot, 'places' | 'shelves' | 'sections'>;

/** 置く場所の選び方の、いまの見え方。どの段を出し、何を選んだことにするか */
export type PickerView = {
  place: InventoryPlace | null;
  /** 選んだ棚。棚が1つだけの場所は、その棚を選んだことにする */
  shelf: InventoryShelf | null;
  shelves: InventoryShelf[];
  /** 棚の段を出す（棚のある場所を選んだあと） */
  showShelves: boolean;
  /** 番号の段を出す（棚を選んだあと） */
  showNumbers: boolean;
  /** 「棚あり」なのに、棚がまだ1つもない場所を選んだ */
  noShelves: boolean;
  /** 決まった場所の名前。まだなら null */
  path: string | null;
};

/**
 * placeId・shelfId は、押して選んだ札（まだ選んでいなければ空）。value は決まった区画。
 * 緑の札は、実際に選んだ物だけにする。選ぶ前の場所・棚は普通の札
 */
export function pickerView(
  layout: Layout,
  value: string | null,
  placeId: string,
  shelfId: string,
): PickerView {
  const place = layout.places.find((entry) => entry.id === placeId) ?? null;
  const shelves = place?.hasShelves ? layout.shelves.filter((s) => s.placeId === place.id) : [];
  const shelf =
    shelves.find((entry) => entry.id === shelfId) ??
    (shelves.length === 1 ? shelves[0] : undefined);
  return {
    place,
    shelf: shelf ?? null,
    shelves,
    showShelves: shelves.length > 0,
    showNumbers: shelf !== undefined,
    noShelves: place !== null && place.hasShelves && shelves.length === 0,
    path: value === null ? null : (sectionPathLabels(layout).get(value) ?? null),
  };
}
