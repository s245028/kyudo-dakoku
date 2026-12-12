// 備品の CSV：書き出し4種類（備品と在庫・置き場所・貸出中・買い足した記録）と、取り込み2種類（備品と在庫・置き場所）
import { toCsv } from './csv.ts';
import { toPracticeDate } from './date.ts';
import {
  BOX_NAME_MAX,
  isOverdue,
  ITEM_CATEGORY_MAX,
  ITEM_NAME_MAX,
  ITEM_UNIT_MAX,
  LEVEL_LABELS,
  normalizeItemName,
  SHELF_MAX_COLS,
  SHELF_MAX_ROWS,
  visibleStocks,
  sectionLabels,
  STOCK_LEVELS,
  TRACKING_LABELS,
  UNIT_STATUS_LABELS,
  INVENTORY_TRACKINGS,
  type InventoryItem,
  type InventorySnapshot,
  type InventoryTracking,
  type StockLevel,
  type UnitStatus,
} from './inventory.ts';

export const INVENTORY_CSV_KINDS = ['items', 'places', 'loans', 'purchases'] as const;
export type InventoryCsvKind = (typeof INVENTORY_CSV_KINDS)[number];
export const INVENTORY_CSV_LABELS: Record<InventoryCsvKind, string> = {
  items: '備品と在庫',
  places: '置き場所',
  loans: '貸出中',
  purchases: '買い足した記録',
};
/** 取り込めるのは、備品と在庫・置き場所の2種類 */
export const INVENTORY_IMPORT_KINDS = ['items', 'places'] as const;
export type InventoryImportKind = (typeof INVENTORY_IMPORT_KINDS)[number];

export const ITEMS_HEADER = [
  '名前',
  '分類',
  '管理のしかた',
  '単位',
  '目安',
  '区画',
  '数',
  '残量',
  '番号',
  '状態',
] as const;
/** 備品と在庫の CSV の、いちばん右の列。入っていなければ空。この列がない古い CSV も取り込める */
export const ITEMS_BOX_COLUMN = 'カゴ・箱';
export const PLACES_HEADER = ['置き場所', '棚', '段', '列'] as const;
const LOANS_HEADER = ['備品', '番号', '借りた人', '借りた日', '返す日', '返す日をすぎた'] as const;
const PURCHASES_HEADER = [
  '備品',
  '買った日',
  'どれくらい',
  '置いた区画',
  'メモ',
  '押した人',
] as const;

const dateOf = (iso: string) => toPracticeDate(new Date(iso));

function itemsRows(snapshot: InventorySnapshot) {
  const labels = sectionLabels(snapshot);
  const boxNames = new Map((snapshot.boxes ?? []).map((box) => [box.id, box.name]));
  const boxOf = (boxId: string | null | undefined) => (boxId ? (boxNames.get(boxId) ?? '') : '');
  const rows: (string | number | null)[][] = [];
  for (const item of snapshot.items) {
    const head = [
      item.name,
      item.category,
      TRACKING_LABELS[item.tracking],
      item.unit,
      item.threshold,
    ];
    if (item.tracking === 'single') {
      const units = snapshot.units.filter((unit) => unit.itemId === item.id);
      if (units.length === 0) rows.push([...head, '', null, '', null, '', '']);
      for (const unit of units) {
        rows.push([
          ...head,
          unit.sectionId ? (labels.get(unit.sectionId) ?? '') : '',
          null,
          '',
          unit.no,
          UNIT_STATUS_LABELS[unit.status],
          boxOf(unit.boxId),
        ]);
      }
      continue;
    }
    const stocks = visibleStocks(snapshot.stocks).filter((stock) => stock.itemId === item.id);
    if (stocks.length === 0) rows.push([...head, '', null, '', null, '', '']);
    for (const stock of stocks) {
      rows.push([
        ...head,
        labels.get(stock.sectionId) ?? '',
        stock.qty,
        stock.level ? LEVEL_LABELS[stock.level] : '',
        null,
        '',
        boxOf(stock.boxId),
      ]);
    }
  }
  return rows;
}

/** CSV の中身を作る。種類ごとに、画面に出ているデータから書き出す */
export function inventoryCsv(kind: InventoryCsvKind, snapshot: InventorySnapshot): string {
  const labels = sectionLabels(snapshot);
  const itemOf = new Map(snapshot.items.map((item) => [item.id, item]));
  switch (kind) {
    case 'items':
      return toCsv([...ITEMS_HEADER, ITEMS_BOX_COLUMN], itemsRows(snapshot));
    case 'places': {
      const rows: (string | number)[][] = [];
      for (const place of snapshot.places) {
        const shelves = snapshot.shelves.filter((shelf) => shelf.placeId === place.id);
        if (shelves.length === 0) rows.push([place.name, '', '', '']);
        for (const shelf of shelves) rows.push([place.name, shelf.name, shelf.rows, shelf.cols]);
      }
      return toCsv(PLACES_HEADER, rows);
    }
    case 'loans': {
      const rows: (string | number)[][] = [];
      for (const unit of snapshot.units) {
        if (!unit.loan) continue;
        rows.push([
          itemOf.get(unit.itemId)?.name ?? '',
          unit.no,
          unit.loan.memberName,
          dateOf(unit.loan.loanedAt),
          unit.loan.dueOn ?? '期限なし',
          isOverdue(unit.loan.dueOn, snapshot.today) ? 'はい' : '',
        ]);
      }
      return toCsv(LOANS_HEADER, rows);
    }
    case 'purchases': {
      const rows = snapshot.shopping
        .filter((entry) => entry.boughtAt !== null)
        .map((entry) => [
          entry.name,
          dateOf(entry.boughtAt as string),
          entry.boughtAmount,
          entry.boughtSectionId ? (labels.get(entry.boughtSectionId) ?? '') : '',
          entry.boughtMemo,
          entry.boughtBy ?? '',
        ]);
      return toCsv(PURCHASES_HEADER, rows);
    }
  }
}

/** CSV の文字列を、行と欄に分ける。引用符・改行・先頭の目印（BOM）に対応する。toCsv が付けた先頭の ' は外す */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] as string;
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else field += char;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows
    .filter((cells) => cells.some((cell) => cell.trim() !== ''))
    .map((cells) => cells.map((cell) => cell.replace(/^'(?=[=+\-@\t\r])/, '').trim()));
}

export type ImportError = { line: number; message: string };

function columnIndexes(header: readonly string[] | undefined, expected: readonly string[]) {
  if (!header) return null;
  const indexes = expected.map((name) => header.indexOf(name));
  return indexes.every((index) => index >= 0) ? indexes : null;
}

const HEADER_MESSAGE = (expected: readonly string[]) =>
  `1行目に見出し（${expected.join('、')}）が必要です。`;

// ---- 備品と在庫 ----

export type ItemImportRow = {
  line: number;
  name: string;
  category: string;
  tracking: InventoryTracking;
  unit: string;
  threshold: number | null;
  sectionId: string | null;
  qty: number | null;
  level: StockLevel | null;
  unitNo: number | null;
  unitStatus: UnitStatus;
  /** 入れるカゴ・箱の名前（その区画になければ作る）。なければ null */
  boxName: string | null;
};

export type ItemImportContext = {
  items: readonly Pick<
    InventoryItem,
    'id' | 'name' | 'tracking' | 'category' | 'unit' | 'threshold'
  >[];
  /** 区画の名前（「男子部室・棚A・7」）から区画 id */
  sectionsByLabel: ReadonlyMap<string, string>;
};

export type ItemImportPlan = {
  rows: ItemImportRow[];
  errors: ImportError[];
  /** 備品ごとの結果。add は足す、update は設定が変わる、same は設定は同じ（在庫の行だけ） */
  items: { name: string; action: 'add' | 'update' | 'same'; lines: number }[];
};

const TRACKING_BY_LABEL = new Map(
  INVENTORY_TRACKINGS.map((tracking) => [TRACKING_LABELS[tracking], tracking]),
);
const LEVEL_BY_LABEL = new Map(STOCK_LEVELS.map((level) => [LEVEL_LABELS[level], level]));
const UNIT_STATUS_BY_LABEL = new Map<string, UnitStatus>(
  (Object.keys(UNIT_STATUS_LABELS) as UnitStatus[]).map((status) => [
    UNIT_STATUS_LABELS[status],
    status,
  ]),
);

const wholeNumber = (text: string): number | null =>
  /^\d{1,6}$/.test(text) ? Number.parseInt(text, 10) : null;

/** 備品と在庫の CSV を読んで検証する。エラーは行番号つき（見出しが1行目）。同じ名前の備品は重ねず更新する */
export function planItemImport(
  rows: readonly string[][],
  context: ItemImportContext,
): ItemImportPlan {
  const plan: ItemImportPlan = { rows: [], errors: [], items: [] };
  const indexes = columnIndexes(rows[0], ITEMS_HEADER);
  if (!indexes) {
    plan.errors.push({ line: 1, message: HEADER_MESSAGE(ITEMS_HEADER) });
    return plan;
  }
  // 「カゴ・箱」の列は、なくてもよい（古い CSV）
  const boxIndex = rows[0]?.indexOf(ITEMS_BOX_COLUMN) ?? -1;
  const known = new Map(context.items.map((item) => [normalizeItemName(item.name), item]));
  const seen = new Map<
    string,
    {
      name: string;
      tracking: InventoryTracking;
      category: string;
      unit: string;
      threshold: number | null;
      lines: number;
    }
  >();
  rows.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const at = (column: number) => cells[indexes[column] as number] ?? '';
    const fail = (message: string): void => {
      plan.errors.push({ line, message });
    };
    const name = at(0);
    if (name === '' || name.length > ITEM_NAME_MAX)
      return fail('名前は1〜60文字で入れてください。');
    const tracking = TRACKING_BY_LABEL.get(at(2));
    if (!tracking) return fail('管理のしかたは「1点ずつ」「残量で」「個数で」のどれかです。');
    const category = at(1);
    const unit = at(3);
    if (category.length > ITEM_CATEGORY_MAX) return fail('分類は20文字までです。');
    if (unit.length > ITEM_UNIT_MAX) return fail('単位は10文字までです。');
    let threshold: number | null = null;
    if (at(4) !== '') {
      threshold = wholeNumber(at(4));
      if (threshold === null) return fail('目安は0以上の整数で入れてください。');
      if (tracking !== 'count') return fail('目安は、個数で管理する備品にだけ入れられます。');
    }
    const key = normalizeItemName(name);
    const existing = known.get(key);
    if (existing && existing.tracking !== tracking) {
      return fail(`「${existing.name}」の管理のしかたは変えられません。`);
    }
    const earlier = seen.get(key);
    if (earlier && earlier.tracking !== tracking) {
      return fail('同じ名前の備品で、管理のしかたが違います。');
    }

    let sectionId: string | null = null;
    if (at(5) !== '') {
      sectionId = context.sectionsByLabel.get(at(5)) ?? null;
      if (!sectionId)
        return fail(`区画「${at(5)}」がありません。置き場所を先に取り込んでください。`);
    }
    let qty: number | null = null;
    let level: StockLevel | null = null;
    let unitNo: number | null = null;
    let unitStatus: UnitStatus = 'present';
    if (tracking === 'count' && sectionId) {
      qty = wholeNumber(at(6));
      if (qty === null) return fail('数は0以上の整数で入れてください。');
    }
    if (tracking === 'level' && sectionId) {
      level = LEVEL_BY_LABEL.get(at(7)) ?? null;
      if (!level) return fail('残量は「ある」「少ない」「ない」のどれかです。');
    }
    if (tracking === 'single') {
      if (at(8) !== '') {
        unitNo = wholeNumber(at(8));
        if (unitNo === null || unitNo < 1) return fail('番号は1以上の整数で入れてください。');
      }
      if (at(9) !== '') {
        const status = UNIT_STATUS_BY_LABEL.get(at(9));
        if (!status) return fail('状態は「ある」「見つからない」「廃棄」のどれかです。');
        unitStatus = status;
      }
    }
    const boxText = boxIndex >= 0 ? (cells[boxIndex] ?? '') : '';
    if (boxText.length > BOX_NAME_MAX) return fail('カゴ・箱の名前は40文字までです。');
    // 箱は区画の中の入れ物。区画に置かれる行（廃棄・見つからないは置かれない）にだけ入れられる
    const placed = sectionId !== null && (tracking !== 'single' || unitStatus === 'present');
    if (boxText !== '' && sectionId === null) {
      return fail('カゴ・箱に入れるには、区画も入れてください。');
    }
    plan.rows.push({
      line,
      name,
      category,
      tracking,
      unit,
      threshold,
      sectionId,
      qty,
      level,
      unitNo,
      unitStatus,
      boxName: placed && boxText !== '' ? boxText : null,
    });
    seen.set(key, {
      name: earlier?.name ?? name,
      tracking,
      category: earlier?.category || category,
      unit: earlier?.unit || unit,
      threshold: earlier?.threshold ?? threshold,
      lines: (earlier?.lines ?? 0) + (sectionId || unitNo !== null ? 1 : 0),
    });
  });
  for (const [key, entry] of seen) {
    const existing = known.get(key);
    const changed =
      existing !== undefined &&
      ((entry.category !== '' && entry.category !== existing.category) ||
        (entry.unit !== '' && entry.unit !== existing.unit) ||
        (entry.threshold !== null && entry.threshold !== existing.threshold));
    plan.items.push({
      name: existing?.name ?? entry.name,
      action: existing ? (changed ? 'update' : 'same') : 'add',
      lines: entry.lines,
    });
  }
  return plan;
}

// ---- 置き場所 ----

export type PlaceImportRow = {
  line: number;
  place: string;
  shelf: string | null;
  rows: number;
  cols: number;
};
export type PlaceImportPlan = {
  rows: PlaceImportRow[];
  errors: ImportError[];
  /** 足す場所と棚 */
  addPlaces: string[];
  addShelves: string[];
};

/** 置き場所の CSV を読んで検証する。すでにある棚の段・列は変えられない（区画の番号が変わるため） */
export function planPlaceImport(
  rows: readonly string[][],
  existing: Pick<InventorySnapshot, 'places' | 'shelves'>,
): PlaceImportPlan {
  const plan: PlaceImportPlan = { rows: [], errors: [], addPlaces: [], addShelves: [] };
  const indexes = columnIndexes(rows[0], PLACES_HEADER);
  if (!indexes) {
    plan.errors.push({ line: 1, message: HEADER_MESSAGE(PLACES_HEADER) });
    return plan;
  }
  const placeNames = new Map(existing.places.map((place) => [place.name, place]));
  const shelfOf = (placeName: string, shelfName: string) => {
    const place = placeNames.get(placeName);
    return place
      ? existing.shelves.find((shelf) => shelf.placeId === place.id && shelf.name === shelfName)
      : undefined;
  };
  const addedPlaces = new Set<string>();
  const addedShelves = new Set<string>();
  rows.slice(1).forEach((cells, offset) => {
    const line = offset + 2;
    const at = (column: number) => cells[indexes[column] as number] ?? '';
    const fail = (message: string): void => {
      plan.errors.push({ line, message });
    };
    const place = at(0);
    if (place === '' || place.length > 40) return fail('置き場所は1〜40文字で入れてください。');
    const shelf = at(1);
    let rowCount = 0;
    let colCount = 0;
    if (shelf !== '') {
      if (shelf.length > 40) return fail('棚の名前は40文字までです。');
      rowCount = wholeNumber(at(2)) ?? 0;
      colCount = wholeNumber(at(3)) ?? 0;
      if (rowCount < 1 || rowCount > SHELF_MAX_ROWS || colCount < 1 || colCount > SHELF_MAX_COLS) {
        return fail(`段と列は、1〜${SHELF_MAX_ROWS}の整数で入れてください。`);
      }
      const current = shelfOf(place, shelf);
      if (current && (current.rows !== rowCount || current.cols !== colCount)) {
        return fail(`棚「${shelf}」の段・列は、あとから変えられません。`);
      }
      if (!current && !addedShelves.has(`${place}\n${shelf}`)) {
        addedShelves.add(`${place}\n${shelf}`);
        plan.addShelves.push(`${place}・${shelf}`);
      }
    }
    if (!placeNames.has(place) && !addedPlaces.has(place)) {
      addedPlaces.add(place);
      plan.addPlaces.push(place);
    }
    plan.rows.push({
      line,
      place,
      shelf: shelf === '' ? null : shelf,
      rows: rowCount,
      cols: colCount,
    });
  });
  return plan;
}
