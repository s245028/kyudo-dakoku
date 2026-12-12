// 備品の置き場所を、棚の図で見せるための計算。画面には触れない
import {
  isEmptyStock,
  sectionNumbers,
  visibleStocks,
  type InventoryBox,
  type InventoryItem,
  type InventoryPlace,
  type InventorySection,
  type InventoryShelf,
  type InventorySnapshot,
  type StockLevel,
} from '@kyudo/core';

/** 区画の番号（上段の左から 1, 2, 3…）から、段と列（どちらも 1 から）。`sectionNumbers` と同じ並び */
export function sectionGrid(no: number, cols: number): { row: number; col: number } {
  return { row: Math.ceil(no / cols), col: ((no - 1) % cols) + 1 };
}

/** 段の言い方。1段なら言わない。2段は上段・下段、3段は上段・中段・下段、4段以上は上から数える */
export function rowText(row: number, rows: number): string {
  if (rows <= 1) return '';
  if (row === 1) return '上段';
  if (row === rows) return '下段';
  return rows === 3 ? '中段' : `上から${row}段目`;
}

/** 列の言い方。1列なら言わない。左はし・右はし、それ以外は左から数える */
export function colText(col: number, cols: number): string {
  if (cols <= 1) return '';
  if (col === 1) return '左はし';
  if (col === cols) return '右はし';
  return `左から${col}つ目`;
}

/** 言葉の位置。「中段の左から2つ目」「上段の右はし」「下段」（1列の棚） */
export function positionText(row: number, col: number, rows: number, cols: number): string {
  return [rowText(row, rows), colText(col, cols)].filter((part) => part !== '').join('の');
}

export type LocationContents =
  | { kind: 'single'; nos: number[]; loans: { no: number; who: string }[] }
  | { kind: 'count'; qty: number; zero: boolean }
  | { kind: 'level'; level: StockLevel; zero: boolean };

/** 図に出す1つの区画（札1つ＝番地1つ） */
export type ItemLocation = {
  sectionId: string;
  place: InventoryPlace;
  /** 棚のない場所は null（場所まるごとが1区画） */
  shelf: InventoryShelf | null;
  /** 区画の番号。棚のない場所は 0 */
  no: number;
  /** 棚があるときの、段と列 */
  grid: { row: number; col: number } | null;
  /** 棚の中に、実際にある区画の番号。区画を消したあとの欠番は入らない */
  existing: ReadonlySet<number>;
  contents: LocationContents;
  /** この区画で、この備品が入っているカゴ・箱（なければ空） */
  boxes: InventoryBox[];
};

const LEVEL_RANK: Record<StockLevel, number> = { ok: 2, low: 1, out: 0 };

function sectionsByShelf(sections: readonly InventorySection[]): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const section of sections) {
    if (section.shelfId === null) continue;
    const numbers = map.get(section.shelfId) ?? new Set<number>();
    numbers.add(section.no);
    map.set(section.shelfId, numbers);
  }
  return map;
}

/**
 * 備品がある区画ごとの、図の材料。区画ごとに1つ（同じ棚の別の区画も別々。棚のない場所は場所で1つ）。
 * 1点物は、貸出中のものも今の置き場所として出す。個数・残量は、表示する在庫（`visibleStocks`）だけ。
 * 並びは、1点物は空きのある区画が先、消耗品は数の多い区画が先。同じなら置き場所・棚・番号の順
 */
export function itemLocations(
  item: Pick<InventoryItem, 'id' | 'tracking'>,
  snapshot: Pick<
    InventorySnapshot,
    'places' | 'shelves' | 'sections' | 'stocks' | 'units' | 'boxes'
  >,
): ItemLocation[] {
  const places = new Map(snapshot.places.map((place) => [place.id, place]));
  const shelves = new Map(snapshot.shelves.map((shelf) => [shelf.id, shelf]));
  const sections = new Map(snapshot.sections.map((section) => [section.id, section]));
  const existing = sectionsByShelf(snapshot.sections);
  const boxById = new Map((snapshot.boxes ?? []).map((box) => [box.id, box]));

  const make = (
    sectionId: string,
    contents: LocationContents,
    boxIds: readonly (string | null | undefined)[],
  ): ItemLocation | null => {
    const section = sections.get(sectionId);
    const place = section && places.get(section.placeId);
    if (!section || !place) return null;
    const shelf = section.shelfId === null ? null : (shelves.get(section.shelfId) ?? null);
    return {
      sectionId,
      place,
      shelf,
      no: shelf ? section.no : 0,
      grid: shelf ? sectionGrid(section.no, shelf.cols) : null,
      existing: shelf ? (existing.get(shelf.id) ?? new Set<number>()) : new Set<number>(),
      contents,
      boxes: [...new Set(boxIds)].flatMap((id) => {
        const box = id ? boxById.get(id) : undefined;
        return box ? [box] : [];
      }),
    };
  };

  const result: ItemLocation[] = [];
  if (item.tracking === 'single') {
    const bySection = new Map<string, InventorySnapshot['units']>();
    for (const unit of snapshot.units) {
      if (unit.itemId !== item.id || unit.status !== 'present' || !unit.sectionId) continue;
      bySection.set(unit.sectionId, [...(bySection.get(unit.sectionId) ?? []), unit]);
    }
    for (const [sectionId, units] of bySection) {
      const sorted = [...units].sort((a, b) => a.no - b.no);
      const location = make(
        sectionId,
        {
          kind: 'single',
          nos: sorted.map((unit) => unit.no),
          loans: sorted.flatMap((unit) =>
            unit.loan ? [{ no: unit.no, who: unit.loan.memberName }] : [],
          ),
        },
        sorted.map((unit) => unit.boxId),
      );
      if (location) result.push(location);
    }
  } else {
    for (const stock of visibleStocks(snapshot.stocks)) {
      if (stock.itemId !== item.id) continue;
      const zero = isEmptyStock(stock);
      const location =
        stock.qty !== null
          ? make(stock.sectionId, { kind: 'count', qty: stock.qty, zero }, [stock.boxId])
          : stock.level
            ? make(stock.sectionId, { kind: 'level', level: stock.level, zero }, [stock.boxId])
            : null;
      if (location) result.push(location);
    }
  }
  return result.sort(compareLocations);
}

/** 区画に残っている量（並べ替え用）。1点物は空き、個数は数、残量は ある > 少ない > ない */
function amountOf(location: ItemLocation): number {
  const { contents } = location;
  if (contents.kind === 'single') return contents.nos.length - contents.loans.length;
  if (contents.kind === 'count') return contents.qty;
  return LEVEL_RANK[contents.level];
}

function compareLocations(a: ItemLocation, b: ItemLocation): number {
  if (a.contents.kind === 'single' && b.contents.kind === 'single') {
    const freeA = amountOf(a) > 0 ? 0 : 1;
    const freeB = amountOf(b) > 0 ? 0 : 1;
    if (freeA !== freeB) return freeA - freeB;
    const firstA = a.contents.nos[0] ?? 0;
    const firstB = b.contents.nos[0] ?? 0;
    if (firstA !== firstB) return firstA - firstB;
  } else if (amountOf(a) !== amountOf(b)) {
    return amountOf(b) - amountOf(a);
  }
  return a.place.sort - b.place.sort || (a.shelf?.sort ?? 0) - (b.shelf?.sort ?? 0) || a.no - b.no;
}

/** 札に出す名前。「ラックA-7」、棚のない場所は場所の名前 */
export const locationChip = (location: ItemLocation): string =>
  location.shelf ? `${location.shelf.name}-${location.no}` : location.place.name;

/** 札の並び。別の置き場所にまたがるときは、札の頭に場所名を付ける（「別倉庫 ラック1-2」） */
export function locationChips(locations: readonly ItemLocation[]): string[] {
  const spread = new Set(locations.map((location) => location.place.id)).size > 1;
  return locations.map((location) =>
    spread && location.shelf
      ? `${location.place.name} ${locationChip(location)}`
      : locationChip(location),
  );
}

/** 小さな表を出せる列の数の上限。1マス 12px 程度まで小さくしても入る数。これより多い棚は、表を出さない */
export const MINI_MAX_COLS = 20;

export const canShowMini = (shelf: InventoryShelf | null): shelf is InventoryShelf =>
  shelf !== null && shelf.cols <= MINI_MAX_COLS;

/** 棚の `rows × cols` のマスを、上段の左から順に */
export const gridCells = (shelf: Pick<InventoryShelf, 'rows' | 'cols'>) =>
  sectionNumbers(shelf.rows, shelf.cols);

/** 探す一覧に出す置き場所の行の、何か所まで出すか（それより後は「ほか」） */
export const PLACES_SHOWN = 2;

/**
 * 探す一覧の場所の行。番号まで出す。「倉庫 ラックA-7 ・ ラックB-3」。
 * 同じ棚の区画は、棚名を1回にして番号だけ続ける（「ラックA-2・3」）。棚のない場所は場所の名前だけ
 */
export function placesLine(locations: readonly ItemLocation[]): string {
  const groups: { key: string; place: string; text: string; nos: number[]; boxes: string[] }[] = [];
  for (const location of locations) {
    const key = `${location.place.id}|${location.shelf?.id ?? ''}`;
    const group = groups.find((entry) => entry.key === key);
    const boxNames = location.boxes.map((box) => box.name);
    if (group) {
      if (location.shelf) group.nos.push(location.no);
      group.boxes.push(...boxNames);
    } else {
      groups.push({
        key,
        place: location.place.name,
        text: location.shelf?.name ?? '',
        nos: location.shelf ? [location.no] : [],
        boxes: boxNames,
      });
    }
  }
  const named = new Set<string>();
  const parts = groups.slice(0, PLACES_SHOWN).map((group) => {
    const body = group.nos.length > 0 ? `${group.text}-${group.nos.join('・')}` : '';
    // 場所の名前は、その場所の最初の1つにだけ付ける。棚のない場所は、場所の名前だけ
    const head = named.has(group.place) ? '' : group.place;
    named.add(group.place);
    const where = [head, body].filter((part) => part !== '').join(' ');
    const inBox = [...new Set(group.boxes)];
    return inBox.length > 0 ? `${where} > ▤ ${inBox.join('・')}` : where;
  });
  return parts.join(' ・ ') + (groups.length > PLACES_SHOWN ? ' ほか' : '');
}
