// 備品の在庫管理の業務ロジック。画面にも DB にも触れない純粋な関数だけを置く
import { addDays } from './date.ts';

export const INVENTORY_TRACKINGS = ['single', 'level', 'count'] as const;
export type InventoryTracking = (typeof INVENTORY_TRACKINGS)[number];
export const TRACKING_LABELS: Record<InventoryTracking, string> = {
  single: '1点ずつ',
  level: '残量で',
  count: '個数で',
};

export const STOCK_LEVELS = ['ok', 'low', 'out'] as const;
export type StockLevel = (typeof STOCK_LEVELS)[number];
export const LEVEL_LABELS: Record<StockLevel, string> = { ok: 'ある', low: '少ない', out: 'ない' };

/** 使った報告で選べる残量の段階 */
export const USAGE_LEVELS = ['low', 'out'] as const;
export type UsageLevel = (typeof USAGE_LEVELS)[number];
export const USAGE_LEVEL_LABELS: Record<UsageLevel, string> = {
  low: '残り少ない',
  out: 'なくなった',
};

/** 使った報告で選べる数 */
export const USAGE_QUANTITIES = [1, 2, 5, 10] as const;

/** 確定後に備品を足すときの理由 */
export const ADD_REASONS = ['bought', 'found', 'received'] as const;
export type AddReason = 'stocktake' | (typeof ADD_REASONS)[number];
export const ADD_REASON_LABELS: Record<AddReason, string> = {
  stocktake: '棚卸',
  bought: '買った',
  found: '見つかった',
  received: 'もらった',
};

export const DISCARD_REASONS = ['broken', 'worn', 'lost', 'other'] as const;
export type DiscardReason = (typeof DISCARD_REASONS)[number];
export const DISCARD_REASON_LABELS: Record<DiscardReason, string> = {
  broken: '壊れた',
  worn: '古い・使えない',
  lost: 'なくした',
  other: 'その他',
};

export const UNIT_STATUS_LABELS = {
  present: 'ある',
  missing: '見つからない',
  discarded: '廃棄',
} as const;
export type UnitStatus = keyof typeof UNIT_STATUS_LABELS;

/** 区画の鍵は、最後に動いてからこの分数がすぎたら、ほかの人が引き継げる */
export const STOCKTAKE_LOCK_IDLE_MINUTES = 15;
/** 借りるときの返す日の初期値（借りた日から何日後か） */
export const LOAN_DEFAULT_DAYS = 7;
/** 棚の段・列の上限 */
export const SHELF_MAX_ROWS = 20;
export const SHELF_MAX_COLS = 20;
export const ITEM_NAME_MAX = 60;
export const ITEM_CATEGORY_MAX = 20;
export const ITEM_UNIT_MAX = 10;
export const NOTE_MAX = 200;
/** 「よく使う消耗品」に並べる数 */
export const FREQUENT_ITEM_COUNT = 6;
/** 使った報告がこの件数たまったら、副務に「報告の多い順にしますか」と知らせる */
export const FREQUENT_SWITCH_REPORTS = 10;
/** 並び方：副務が選んだ順（manual）／報告の多い順（auto） */
export const FREQUENT_MODES = ['manual', 'auto'] as const;
export type FrequentMode = (typeof FREQUENT_MODES)[number];
export const FREQUENT_MODE_LABELS: Record<FrequentMode, string> = {
  manual: '副務が選んだ順',
  auto: '報告の多い順',
};

const MINUTE_MS = 60 * 1000;

// ---- 区画 ----

/** 段×列から区画の番号を作る。上段の左から 1, 2, 3…（段の数は自由） */
export function sectionNumbers(
  rows: number,
  cols: number,
): { no: number; row: number; col: number }[] {
  const result: { no: number; row: number; col: number }[] = [];
  for (let row = 1; row <= rows; row += 1) {
    for (let col = 1; col <= cols; col += 1) result.push({ no: result.length + 1, row, col });
  }
  return result;
}

/** 区画の名前。「男子部室・棚A・7」。棚のない場所は、場所の名前だけ */
export function sectionLabel(place: string, shelf: string | null, no: number): string {
  return shelf === null ? place : `${place}・${shelf}・${no}`;
}

/** 画面に出す区画の名前。「男子部室 > 棚A > 1番」。棚のない場所は、場所の名前だけ */
export function sectionPath(place: string, shelf: string | null, no: number): string {
  return shelf === null ? place : `${place} > ${shelf} > ${no}番`;
}

// ---- 1点物の番号 ----

const CIRCLED_1_20 = 0x2460;
const CIRCLED_21_35 = 0x3251;
const CIRCLED_36_50 = 0x32b1;

/** ①②③…。50 をこえたら (51) の形 */
export function circledNumber(no: number): string {
  if (!Number.isInteger(no) || no < 1) return String(no);
  if (no <= 20) return String.fromCodePoint(CIRCLED_1_20 + no - 1);
  if (no <= 35) return String.fromCodePoint(CIRCLED_21_35 + no - 21);
  if (no <= 50) return String.fromCodePoint(CIRCLED_36_50 + no - 36);
  return `(${no})`;
}

/** 1点物の次の番号。同じ名前の中で振り、欠番は詰めない */
export function nextUnitNo(existing: readonly number[]): number {
  return existing.reduce((max, no) => Math.max(max, no), 0) + 1;
}

// ---- 在庫の数え方 ----

const LEVEL_RANK: Record<StockLevel, number> = { out: 0, low: 1, ok: 2 };

/** 残量の物は、どこかの区画にまだあれば「ある」。区画をまたぐときは、いちばんよい段階 */
export function bestLevel(levels: readonly StockLevel[]): StockLevel {
  return levels.reduce<StockLevel>(
    (best, level) => (LEVEL_RANK[level] > LEVEL_RANK[best] ? level : best),
    'out',
  );
}

export function lowerLevel(current: StockLevel, reported: StockLevel): StockLevel {
  return LEVEL_RANK[reported] < LEVEL_RANK[current] ? reported : current;
}

/** 買い出しリストに自動で入れるか。count は合計が目安を下回ったとき、level は少ないかないとき */
export function needsShopping(input: {
  tracking: InventoryTracking;
  threshold: number | null;
  total: number;
  level: StockLevel | null;
  onList: boolean;
}): boolean {
  if (input.onList) return false;
  if (input.tracking === 'count') {
    return input.threshold !== null && input.total < input.threshold;
  }
  if (input.tracking === 'level') return input.level === 'low' || input.level === 'out';
  return false;
}

// ---- 使った報告 ----

export type CountEffect = { sectionId: string; qty: number };

/**
 * 使った数を、在庫の数の多い区画からへらす。0 未満にはしない。
 * 戻り値の `effect` は実際にへらした分（取り消すときに戻す）、`shortfall` は足りなかった数
 */
export function planCountUsage(
  stocks: readonly { sectionId: string; qty: number }[],
  qty: number,
): { effect: CountEffect[]; shortfall: number } {
  const ordered = [...stocks].sort(
    (a, b) => b.qty - a.qty || a.sectionId.localeCompare(b.sectionId),
  );
  let rest = qty;
  const effect: CountEffect[] = [];
  for (const stock of ordered) {
    if (rest <= 0) break;
    const take = Math.min(stock.qty, rest);
    if (take > 0) {
      effect.push({ sectionId: stock.sectionId, qty: take });
      rest -= take;
    }
  }
  return { effect, shortfall: rest };
}

export type LevelEffect = { sectionId: string; from: StockLevel };

/**
 * 残量の物の「少ない」「ない」。備品全体の報告なので、報告より上の段階の区画をすべて、その段階まで下げる
 * （どこかの区画に「ある」が残ると、一覧が「ある」のままになるため）。すでに同じかそれ以下なら何もしない
 */
export function planLevelUsage(
  stocks: readonly { sectionId: string; level: StockLevel }[],
  reported: UsageLevel,
): { effect: LevelEffect[]; next: StockLevel | null } {
  const effect = [...stocks]
    .filter((stock) => LEVEL_RANK[stock.level] > LEVEL_RANK[reported])
    .sort((a, b) => a.sectionId.localeCompare(b.sectionId))
    .map((stock) => ({ sectionId: stock.sectionId, from: stock.level }));
  return { effect, next: effect.length === 0 ? null : reported };
}

/** 使った報告を取り消せるのは、その日（日本時間の練習日）のうちの、本人だけ */
export function canCancelUsage(input: {
  usageMemberId: string;
  viewerId: string | null;
  usedOn: string;
  today: string;
  canceled: boolean;
}): boolean {
  return (
    !input.canceled &&
    input.viewerId !== null &&
    input.usageMemberId === input.viewerId &&
    input.usedOn === input.today
  );
}

// ---- 棚卸の鍵 ----

export type SectionLock = { lockedBy: string | null; activeAt: Date | null };

export function isLockStale(activeAt: Date | null, now: Date): boolean {
  return (
    activeAt === null ||
    now.getTime() - activeAt.getTime() >= STOCKTAKE_LOCK_IDLE_MINUTES * MINUTE_MS
  );
}

/** 区画の鍵の状態。mine は自分が作業中、busy はほかの人が作業中、stale は動きがなく引き継げる */
export function lockState(
  lock: SectionLock,
  viewerId: string,
  now: Date,
): 'free' | 'mine' | 'busy' | 'stale' {
  if (lock.lockedBy === null) return 'free';
  if (lock.lockedBy === viewerId) return 'mine';
  return isLockStale(lock.activeAt, now) ? 'stale' : 'busy';
}

// ---- 貸出 ----

/** 返す日の初期値。借りた日の1週間後 */
export function defaultDueDate(today: string): string {
  return addDays(today, LOAN_DEFAULT_DAYS);
}

/** 返す日をすぎたか（日本時間の日付で比べる）。期限なしはすぎない */
export function isOverdue(dueOn: string | null, today: string): boolean {
  return dueOn !== null && dueOn < today;
}

// ---- 名前のゆれ ----

const KATAKANA_FIRST = 0x30a1;
const KATAKANA_LAST = 0x30f6;
const KATAKANA_TO_HIRAGANA = 0x60;

/** 全角半角・ひらがなカタカナ・大文字小文字・空白の違いをそろえる */
export function normalizeItemName(name: string): string {
  return [...name.normalize('NFKC').toLowerCase()]
    .filter((char) => !/\s/.test(char))
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= KATAKANA_FIRST && code <= KATAKANA_LAST
        ? String.fromCodePoint(code - KATAKANA_TO_HIRAGANA)
        : char;
    })
    .join('');
}

const CANDIDATE_MIN_LENGTH = 2;

/** 入力に近い名前の候補。そろえた名前が同じものを先に、次に一方がもう一方を含むもの */
export function nameCandidates(input: string, names: readonly string[], limit = 8): string[] {
  const key = normalizeItemName(input);
  if (key === '') return [];
  const same: string[] = [];
  const near: string[] = [];
  for (const name of names) {
    const other = normalizeItemName(name);
    if (other === key) same.push(name);
    else if (
      key.length >= CANDIDATE_MIN_LENGTH &&
      (other.includes(key) || (other.length >= CANDIDATE_MIN_LENGTH && key.includes(other)))
    ) {
      near.push(name);
    }
  }
  return [...same, ...near].slice(0, limit);
}

/** そろえた名前が同じ備品のグループ（2つ以上あるものだけ）。名前のゆれをまとめる候補 */
export function duplicateNameGroups<T extends { id: string; name: string }>(
  items: readonly T[],
): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = normalizeItemName(item.name);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

// ---- 画面に渡す形（inventory_snapshot の中身） ----

export type InventoryPlace = { id: string; name: string; hasShelves: boolean; sort: number };
export type InventoryShelf = {
  id: string;
  placeId: string;
  name: string;
  rows: number;
  cols: number;
  sort: number;
};
export type InventorySection = {
  id: string;
  placeId: string;
  shelfId: string | null;
  no: number;
};
/** 区画の中の入れ物（カゴ・箱）。置き場所は区画のまま */
export const BOX_KINDS = ['box', 'basket', 'bag', 'other'] as const;
export type BoxKind = (typeof BOX_KINDS)[number];
export const BOX_KIND_LABELS: Record<BoxKind, string> = {
  box: '箱',
  basket: 'カゴ',
  bag: '袋',
  other: 'その他',
};
export const BOX_NAME_MAX = 40;
export type InventoryBox = {
  id: string;
  sectionId: string;
  name: string;
  kind: BoxKind;
  sort: number;
};
export type InventoryItem = {
  id: string;
  name: string;
  category: string;
  tracking: InventoryTracking;
  threshold: number | null;
  unit: string;
  status: 'provisional' | 'confirmed';
  addReason: AddReason;
  addedBy: string | null;
  addedAt: string;
  sort: number;
  /** 「よく使う消耗品」の手動の順位（1〜）。選ばれていなければ null */
  frequentRank: number | null;
};
export type InventoryLoan = {
  id: string;
  memberId: string;
  memberName: string;
  loanedAt: string;
  dueOn: string | null;
  purpose: string;
};
export type InventoryUnit = {
  id: string;
  itemId: string;
  no: number;
  sectionId: string | null;
  status: UnitStatus;
  /** 入っているカゴ・箱。どこにも入っていなければ null（古いデータは省かれる） */
  boxId?: string | null;
  loan: InventoryLoan | null;
};
export type InventoryStock = {
  itemId: string;
  sectionId: string;
  qty: number | null;
  level: StockLevel | null;
  /** 入っているカゴ・箱。どこにも入っていなければ null（古いデータは省かれる） */
  boxId?: string | null;
};
export type InventoryWork = {
  sectionId: string;
  lockedBy: string | null;
  lockedByName: string | null;
  activeAt: string | null;
  doneBy: string | null;
  doneAt: string | null;
};
export type InventoryShopping = {
  id: string;
  itemId: string | null;
  name: string;
  addedBy: string | null;
  addedAt: string;
  auto: boolean;
  boughtAt: string | null;
  boughtBy: string | null;
  boughtAmount: string;
  boughtSectionId: string | null;
  boughtMemo: string;
  /** 「使い切った」として「ない」にした前の区画の id（残量の物） */
  boughtCleared: string[];
};
export type InventoryDiscard = {
  id: string;
  itemId: string;
  itemName: string;
  unitId: string | null;
  unitNo: number | null;
  sectionId: string | null;
  qty: number | null;
  reason: DiscardReason;
  note: string;
  /** 残量の物を廃棄したときの残量（戻すときに同じ残量で戻す）。ほかは null */
  level: StockLevel | null;
  by: string | null;
  at: string;
  restoredAt: string | null;
};
export type InventoryReport = {
  id: string;
  itemId: string;
  itemName: string;
  unitId: string | null;
  unitNo: number | null;
  note: string;
  by: string | null;
  at: string;
  seenAt: string | null;
};
export type InventoryUsage = {
  id: string;
  itemId: string;
  itemName: string;
  at: string;
  practiceDate: string;
  qty: number | null;
  level: UsageLevel | null;
  canceledAt: string | null;
};
export type InventoryMyLoan = {
  id: string;
  unitId: string;
  itemId: string;
  itemName: string;
  unitNo: number;
  loanedAt: string;
  dueOn: string | null;
  purpose: string;
  returnedAt: string | null;
};
export type InventorySnapshot = {
  memberId: string | null;
  places: InventoryPlace[];
  shelves: InventoryShelf[];
  sections: InventorySection[];
  /** カゴ・箱。古いデータでは省かれる（読むときは `?? []`） */
  boxes?: InventoryBox[];
  items: InventoryItem[];
  units: InventoryUnit[];
  stocks: InventoryStock[];
  stocktake: { id: string; startedAt: string; confirmedAt: string | null } | null;
  hasConfirmed: boolean;
  work: InventoryWork[];
  shopping: InventoryShopping[];
  discards: InventoryDiscard[];
  reports: InventoryReport[];
  myUsage: InventoryUsage[];
  myLoans: InventoryMyLoan[];
  usageCounts: { itemId: string; count: number }[];
  /** 過去90日の使った報告の合計（取り消しを除く。全品） */
  usageTotal: number;
  frequent: { mode: FrequentMode; snoozeCount: number };
  /** 使った報告・貸出・廃棄・買い出し・壊れた知らせのどれかがある備品の id */
  recordedItemIds: string[];
  today: string;
};

/** 区画 id から名前（場所・棚・番号）を引く */
export function sectionLabels(
  snapshot: Pick<InventorySnapshot, 'places' | 'shelves' | 'sections'>,
): Map<string, string> {
  const places = new Map(snapshot.places.map((place) => [place.id, place.name]));
  const shelves = new Map(snapshot.shelves.map((shelf) => [shelf.id, shelf.name]));
  return new Map(
    snapshot.sections.map((section) => [
      section.id,
      sectionLabel(
        places.get(section.placeId) ?? '',
        section.shelfId === null ? null : (shelves.get(section.shelfId) ?? ''),
        section.no,
      ),
    ]),
  );
}

/** 備品1つの在庫の合計。count は区画の数の合計、single はいま「ある」1点の数 */
export function itemTotal(
  item: Pick<InventoryItem, 'id' | 'tracking'>,
  snapshot: Pick<InventorySnapshot, 'stocks' | 'units'>,
): number {
  if (item.tracking === 'single') {
    return snapshot.units.filter((unit) => unit.itemId === item.id && unit.status === 'present')
      .length;
  }
  return snapshot.stocks
    .filter((stock) => stock.itemId === item.id)
    .reduce((sum, stock) => sum + (stock.qty ?? 0), 0);
}

/** 在庫がゼロの区画（個数0・残量「ない」）。行は消さずに残す（次に買うときの「なくなった場所に戻す」初期値に使う） */
export function isEmptyStock(stock: Pick<InventoryStock, 'qty' | 'level'>): boolean {
  return stock.qty === 0 || stock.level === 'out';
}

/**
 * 表示する在庫の行。同じ備品で、ほかに在庫がある区画（個数1以上・残量「ある／少ない」）があるときは、
 * ゼロの区画を隠す。全部ゼロのときは、どこでなくなったかがわかるよう、そのまま出す。
 * 棚卸の画面（区画の中の一覧）では使わない（数え直しに要るため）
 */
export function visibleStocks<T extends Pick<InventoryStock, 'itemId' | 'qty' | 'level'>>(
  stocks: readonly T[],
): T[] {
  const stocked = new Set(
    stocks.filter((stock) => !isEmptyStock(stock)).map((stock) => stock.itemId),
  );
  return stocks.filter((stock) => !isEmptyStock(stock) || !stocked.has(stock.itemId));
}

/** ある区画に置くときの、ほかの区画の在庫。在庫があるもの（stocked）と、ゼロのもの（empty） */
export function stocksElsewhere<
  T extends Pick<InventoryStock, 'itemId' | 'sectionId' | 'qty' | 'level'>,
>(stocks: readonly T[], itemId: string, sectionId: string | null): { stocked: T[]; empty: T[] } {
  const others = stocks.filter((stock) => stock.itemId === itemId && stock.sectionId !== sectionId);
  return {
    stocked: others.filter((stock) => !isEmptyStock(stock)),
    empty: others.filter((stock) => isEmptyStock(stock)),
  };
}

/**
 * 置き場所の初期値。いまある区画が1つならそこ。いくつもあるなら、在庫がゼロの区画を先に
 * （なくなった物は、なくなった場所に戻すのが基本）。決められなければ null
 */
export function defaultSectionFor(
  stocks: readonly Pick<InventoryStock, 'itemId' | 'sectionId' | 'qty' | 'level'>[],
  itemId: string,
): string | null {
  const mine = stocks.filter((stock) => stock.itemId === itemId);
  if (mine.length === 1) return mine[0]?.sectionId ?? null;
  return mine.find((stock) => isEmptyStock(stock))?.sectionId ?? null;
}

/** 残量の物のいまの段階（区画をまたぐときはいちばんよいもの）。在庫の記録がなければ null */
export function itemLevel(
  item: Pick<InventoryItem, 'id'>,
  snapshot: Pick<InventorySnapshot, 'stocks'>,
): StockLevel | null {
  const levels = snapshot.stocks
    .filter((stock) => stock.itemId === item.id && stock.level !== null)
    .map((stock) => stock.level as StockLevel);
  return levels.length === 0 ? null : bestLevel(levels);
}

/** 並びの候補：1点物は選べない。並び順の数、同じなら元の順 */
function bySort(items: readonly InventoryItem[]): InventoryItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .filter((entry) => entry.item.tracking !== 'single')
    .sort((a, b) => a.item.sort - b.item.sort || a.index - b.index)
    .map((entry) => entry.item);
}

/**
 * 「よく使う消耗品」。手動は副務が選んだ順（報告の数では動かさない。消えた物・1点物になった物は詰める。
 * 1つも選ばれていなければ並び順の数の順）。自動は過去90日の使った報告の多い順（同数なら並び順）
 */
export function frequentItems(
  items: readonly InventoryItem[],
  counts: readonly { itemId: string; count: number }[],
  mode: FrequentMode = 'auto',
  limit = FREQUENT_ITEM_COUNT,
): InventoryItem[] {
  if (mode === 'manual') {
    const chosen = items
      .filter((item) => item.tracking !== 'single' && item.frequentRank !== null)
      .sort((a, b) => (a.frequentRank ?? 0) - (b.frequentRank ?? 0));
    if (chosen.length > 0) return chosen.slice(0, limit);
    return bySort(items).slice(0, limit);
  }
  const countOf = new Map(counts.map((entry) => [entry.itemId, entry.count]));
  return bySort(items)
    .map((item, index) => ({ item, index, count: countOf.get(item.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** 報告の多い順にしたときの上位の見せ方（知らせのカード用） */
export type FrequentSwitchNotice = {
  total: number;
  top: { item: InventoryItem; count: number; nowRank: number | null }[];
  /** 上位に出さなかった分の数（「あと n つ」） */
  more: number;
};

/**
 * 手動のとき、使った報告が（「まだ手動で」を押した件数から）10件たまったら出す知らせ。出さないときは null。
 * 勝手には切り替えない（切り替えは副務が押したときだけ）
 */
export function frequentSwitchNotice(
  snapshot: Pick<InventorySnapshot, 'items' | 'usageCounts' | 'usageTotal' | 'frequent'>,
  topCount = 3,
): FrequentSwitchNotice | null {
  const { mode, snoozeCount } = snapshot.frequent;
  if (mode !== 'manual') return null;
  if (snapshot.usageTotal < snoozeCount + FREQUENT_SWITCH_REPORTS) return null;
  const countOf = new Map(snapshot.usageCounts.map((entry) => [entry.itemId, entry.count]));
  const nowOrder = frequentItems(snapshot.items, snapshot.usageCounts, 'manual');
  const autoOrder = frequentItems(snapshot.items, snapshot.usageCounts, 'auto');
  const rankOf = (id: string) => {
    const at = nowOrder.findIndex((item) => item.id === id);
    return at < 0 ? null : at + 1;
  };
  return {
    total: snapshot.usageTotal,
    top: autoOrder.slice(0, topCount).map((item) => ({
      item,
      count: countOf.get(item.id) ?? 0,
      nowRank: rankOf(item.id),
    })),
    more: Math.max(0, autoOrder.length - topCount),
  };
}

/** 備品の登録を消せない理由。消せるなら null（記録が何もない物だけ。最後の確認はサーバーがする） */
export function itemDeleteBlock(
  item: Pick<InventoryItem, 'id' | 'tracking'>,
  snapshot: Pick<InventorySnapshot, 'stocks' | 'units' | 'recordedItemIds'>,
): string | null {
  const stocked = snapshot.stocks.some(
    (stock) =>
      stock.itemId === item.id &&
      ((stock.qty ?? 0) > 0 || stock.level === 'ok' || stock.level === 'low'),
  );
  const hasUnits = snapshot.units.some((unit) => unit.itemId === item.id);
  if (stocked || hasUnits || snapshot.recordedItemIds.includes(item.id)) {
    return '在庫や記録がある物は消せません。廃棄を使ってください。';
  }
  return null;
}

/** 区画 id から、画面に出す名前（場所 > 棚 > 番号）を引く */
export function sectionPathLabels(
  snapshot: Pick<InventorySnapshot, 'places' | 'shelves' | 'sections'>,
): Map<string, string> {
  const places = new Map(snapshot.places.map((place) => [place.id, place.name]));
  const shelves = new Map(snapshot.shelves.map((shelf) => [shelf.id, shelf.name]));
  return new Map(
    snapshot.sections.map((section) => [
      section.id,
      sectionPath(
        places.get(section.placeId) ?? '',
        section.shelfId === null ? null : (shelves.get(section.shelfId) ?? ''),
        section.no,
      ),
    ]),
  );
}

/** 画面に出す場所の文字に、箱の名前を足す。「倉庫 > ラックA > 7番 > ▤ カードゲームの箱」。箱がなければそのまま */
export function boxLabel(path: string, box: Pick<InventoryBox, 'name'> | null | undefined): string {
  return box ? `${path} > ▤ ${box.name}` : path;
}

/** 箱の id から箱を引く */
export function boxesById(snapshot: Pick<InventorySnapshot, 'boxes'>): Map<string, InventoryBox> {
  return new Map((snapshot.boxes ?? []).map((box) => [box.id, box]));
}

// ---- 棚卸：前回と違う物 ----

/** 棚卸を始めた時点の在庫（前回の数）。始めるときに保存し、確定の前の「前回と違う物」に使う */
export type InventoryBaseline = {
  stocks: { itemId: string; sectionId: string; qty: number | null; level: StockLevel | null }[];
  units: { itemId: string; no: number; sectionId: string | null }[];
};

export type StocktakeDiffKind = 'added' | 'changed' | 'missing';
export type StocktakeDiffRow = {
  key: string;
  itemId: string;
  name: string;
  tracking: InventoryTracking;
  kind: StocktakeDiffKind;
  /** 前回の数・残量・番号。新しく足した物は空 */
  before: string;
  /** 今回の数・残量。見つからない1点物は空 */
  after: string;
  /** 確定すると買い出しリストへ入る */
  toShopping: boolean;
  sectionId: string | null;
  unitNo: number | null;
};

/** 前回（棚卸を始めた時点）と今回の入力で違う物。1回目は、登録した物がすべて並ぶ */
export function stocktakeDiff(
  baseline: InventoryBaseline | null,
  snapshot: Pick<InventorySnapshot, 'items' | 'stocks' | 'units'>,
): StocktakeDiffRow[] {
  const base = baseline ?? { stocks: [], units: [] };
  const rows: StocktakeDiffRow[] = [];
  for (const item of snapshot.items) {
    const where =
      snapshot.stocks.find((stock) => stock.itemId === item.id)?.sectionId ??
      snapshot.units.find((unit) => unit.itemId === item.id && unit.sectionId)?.sectionId ??
      null;
    if (item.tracking === 'single') {
      const before = base.units.filter((unit) => unit.itemId === item.id);
      const now = snapshot.units.filter((unit) => unit.itemId === item.id);
      for (const unit of now) {
        const had = before.some((entry) => entry.no === unit.no);
        if (unit.status === 'present' && !had) {
          rows.push({
            key: `${item.id}:${unit.no}`,
            itemId: item.id,
            name: item.name,
            tracking: item.tracking,
            kind: 'added',
            before: '',
            after: 'あり',
            toShopping: false,
            sectionId: unit.sectionId,
            unitNo: unit.no,
          });
        } else if (unit.status === 'missing' && had) {
          rows.push({
            key: `${item.id}:${unit.no}`,
            itemId: item.id,
            name: item.name,
            tracking: item.tracking,
            kind: 'missing',
            before: 'あり',
            after: '',
            toShopping: false,
            sectionId: before.find((entry) => entry.no === unit.no)?.sectionId ?? null,
            unitNo: unit.no,
          });
        }
      }
      continue;
    }
    const had = base.stocks.filter((stock) => stock.itemId === item.id);
    if (item.tracking === 'count') {
      const total = itemTotal(item, snapshot);
      const was = had.reduce((sum, stock) => sum + (stock.qty ?? 0), 0);
      if (had.length === 0 && snapshot.stocks.some((stock) => stock.itemId === item.id)) {
        rows.push(diffRow(item, 'added', '', `${total}${item.unit}`, where, false));
      } else if (had.length > 0 && was !== total) {
        const low = item.threshold !== null && total < item.threshold;
        rows.push(
          diffRow(item, 'changed', `${was}${item.unit}`, `${total}${item.unit}`, where, low),
        );
      }
    } else {
      const now = itemLevel(item, snapshot);
      const was = had.flatMap((stock) => (stock.level ? [stock.level] : []));
      const wasLevel = was.length === 0 ? null : bestLevel(was);
      const low = now === 'low' || now === 'out';
      if (now !== null && wasLevel === null && had.length === 0) {
        rows.push(diffRow(item, 'added', '', LEVEL_LABELS[now], where, low));
      } else if (now !== null && wasLevel !== null && now !== wasLevel) {
        rows.push(diffRow(item, 'changed', LEVEL_LABELS[wasLevel], LEVEL_LABELS[now], where, low));
      }
    }
  }
  return rows;
}

function diffRow(
  item: InventoryItem,
  kind: StocktakeDiffKind,
  before: string,
  after: string,
  sectionId: string | null,
  toShopping: boolean,
): StocktakeDiffRow {
  return {
    key: item.id,
    itemId: item.id,
    name: item.name,
    tracking: item.tracking,
    kind,
    before,
    after,
    toShopping,
    sectionId,
    unitNo: null,
  };
}
