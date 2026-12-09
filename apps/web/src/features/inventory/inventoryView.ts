import {
  itemLevel,
  itemTotal,
  LEVEL_LABELS,
  normalizeItemName,
  sectionPathLabels,
  visibleStocks,
  type InventoryItem,
  type InventorySnapshot,
} from '@kyudo/core';

/** 検索の文字に合う備品（名前のゆれをそろえて比べる） */
export function searchItems(items: readonly InventoryItem[], query: string): InventoryItem[] {
  const key = normalizeItemName(query);
  if (key === '') return [...items];
  return items.filter(
    (item) =>
      normalizeItemName(item.name).includes(key) || normalizeItemName(item.category).includes(key),
  );
}

/** 備品の在庫を1行で言う。1点物は「3点」、個数は「12本」、残量は「ある」 */
export function stockSummary(item: InventoryItem, snapshot: InventorySnapshot): string {
  if (item.tracking === 'single') return `${itemTotal(item, snapshot)}点`;
  if (item.tracking === 'count') return `${itemTotal(item, snapshot)}${item.unit}`;
  const level = itemLevel(item, snapshot);
  return level ? LEVEL_LABELS[level] : '未入力';
}

/** 区画ごとの在庫の内訳。「男子部室 > 棚A > 1番：6本」 */
export function stockBreakdown(item: InventoryItem, snapshot: InventorySnapshot): string[] {
  const labels = sectionPathLabels(snapshot);
  return visibleStocks(snapshot.stocks)
    .filter((stock) => stock.itemId === item.id)
    .map((stock) => {
      const where = labels.get(stock.sectionId) ?? '';
      const amount =
        stock.qty !== null
          ? `${stock.qty}${item.unit}`
          : stock.level
            ? LEVEL_LABELS[stock.level]
            : '';
      return `${where}：${amount}`;
    });
}

/** 返す日の表示。「12/16」 */
export function dueText(dueOn: string | null): string {
  if (dueOn === null) return '期限なし';
  const [, month, day] = dueOn.split('-');
  return `${Number(month)}/${Number(day)}`;
}

/** 1点物の「空き 2 / 3」。貸出中でない「ある」1点が空き、「ある」1点すべてが全部 */
export function unitStats(
  item: Pick<InventoryItem, 'id'>,
  snapshot: Pick<InventorySnapshot, 'units'>,
): { free: number; total: number } {
  const present = snapshot.units.filter(
    (unit) => unit.itemId === item.id && unit.status === 'present',
  );
  return { free: present.filter((unit) => !unit.loan).length, total: present.length };
}

/** 備品がある区画の名前（場所 > 棚 > 番号）。重ならない */
export function itemPlaces(
  item: Pick<InventoryItem, 'id' | 'tracking'>,
  snapshot: Pick<InventorySnapshot, 'places' | 'shelves' | 'sections' | 'stocks' | 'units'>,
): string[] {
  const labels = sectionPathLabels(snapshot);
  const ids =
    item.tracking === 'single'
      ? snapshot.units
          .filter((unit) => unit.itemId === item.id && unit.status === 'present' && unit.sectionId)
          .map((unit) => unit.sectionId as string)
      : visibleStocks(snapshot.stocks)
          .filter((stock) => stock.itemId === item.id)
          .map((stock) => stock.sectionId);
  return [...new Set(ids.map((id) => labels.get(id) ?? ''))].filter((label) => label !== '');
}

/** 「12/15」 */
export function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** 日ごとの見出し。きょうは「今日 12/15」 */
export function dayHeading(iso: string, today: string): string {
  const day = new Date(iso);
  const text = `${day.getMonth() + 1}/${day.getDate()}`;
  const [, month, date] = today.split('-');
  return Number(month) === day.getMonth() + 1 && Number(date) === day.getDate()
    ? `今日 ${text}`
    : text;
}

/** 「12/9(水)」 */
export function dateWithWeekday(iso: string): string {
  const date = new Date(iso);
  const weekday = ['日', '月', '火', '水', '木', '金', '土'][date.getDay()];
  return `${date.getMonth() + 1}/${date.getDate()}(${weekday})`;
}

/** 数のない単位（空）は「個」と読む */
export function unitOf(item: Pick<InventoryItem, 'unit'>): string {
  return item.unit === '' ? '個' : item.unit;
}

/** 使った報告のあとに出す短い知らせ。報告の id があれば、その場で取り消せる */
export type UseNotice = { text: string; usageId: string | null };

/** 押した直後の知らせの文。個数の物は「1個使った と記録しました」、残量の物は買い出しリストの案内 */
export function noticeOf(
  item: Pick<InventoryItem, 'name' | 'tracking' | 'unit'>,
  report: { qty: number } | { level: 'low' | 'out' },
  usageId: string | null | undefined,
): UseNotice {
  const unit = unitOf(item);
  const text =
    'qty' in report
      ? `${item.name} ${report.qty}${unit}使った と記録しました`
      : report.level === 'low'
        ? `${item.name}が少ないと報告しました。副務の買い出しリストに入りました`
        : `${item.name}がなくなったと報告しました。副務の買い出しリストに入りました`;
  return { text, usageId: usageId ?? null };
}
