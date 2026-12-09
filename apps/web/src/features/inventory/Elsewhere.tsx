import {
  LEVEL_LABELS,
  stocksElsewhere,
  type InventoryItem,
  type InventoryStock,
} from '@kyudo/core';

/** 在庫のある別の区画の言い方。「倉庫 > スチールラック > 2番 に 3個」「…（少ない）」 */
function stockText(item: InventoryItem, stock: InventoryStock, label: string): string {
  if (item.tracking === 'count') return `${label} に ${stock.qty ?? 0}${item.unit || '個'}`;
  return `${label}（${stock.level ? LEVEL_LABELS[stock.level] : ''}）`;
}

/**
 * 前の場所がゼロのとき、別の場所に置くと決めたときの一言（確かめは出さない）。
 * ゼロの区画の行は残るが、表示は隠れる
 */
export function ZeroPlaceNote({
  item,
  stocks,
  sectionId,
  labels,
}: {
  item: InventoryItem;
  stocks: readonly InventoryStock[];
  sectionId: string | null;
  labels: ReadonlyMap<string, string>;
}) {
  const { stocked, empty } = stocksElsewhere(stocks, item.id, sectionId);
  if (sectionId === null || stocked.length > 0 || empty.length === 0) return null;
  const names = empty.map((stock) => labels.get(stock.sectionId) ?? '').join('、');
  return (
    <p className="inventory-hint" role="status">
      前の場所（{names}）は0なので、ここだけに表示します。
    </p>
  );
}

/**
 * ゼロでない在庫が別の区画にあるのに、別の区画を選んだときの確かめ（シートの中。alert や confirm は使わない）。
 * 個数の物は「ここにも置きますか」、残量の物は「前の場所の分は？」
 */
export function ElsewhereConfirm({
  item,
  stocks,
  sectionId,
  labels,
  disabled,
  onChoose,
  onBack,
}: {
  item: InventoryItem;
  stocks: readonly InventoryStock[];
  sectionId: string;
  labels: ReadonlyMap<string, string>;
  disabled: boolean;
  onChoose: (others: 'keep' | 'clear') => void;
  onBack: () => void;
}) {
  const { stocked } = stocksElsewhere(stocks, item.id, sectionId);
  const where = stocked
    .map((stock) => stockText(item, stock, labels.get(stock.sectionId) ?? ''))
    .join('、');
  return (
    <div className="inventory-confirm" role="alertdialog" aria-label="別の場所にも在庫があります">
      <p>
        別の場所にも在庫があります：{where}。
        {item.tracking === 'level' ? '前の場所の分は？' : 'ここにも置きますか？'}
      </p>
      <div className="elsewhere-actions">
        {item.tracking === 'level' ? (
          <>
            <button type="button" disabled={disabled} onClick={() => onChoose('keep')}>
              まだ残っている（両方に出す）
            </button>
            <button
              type="button"
              className="secondary"
              disabled={disabled}
              onClick={() => onChoose('clear')}
            >
              使い切った（前の場所は「ない」にして隠す）
            </button>
          </>
        ) : (
          <button type="button" disabled={disabled} onClick={() => onChoose('keep')}>
            ここにも置く
          </button>
        )}
        <button type="button" className="inventory-link" onClick={onBack}>
          場所を選び直す
        </button>
      </div>
    </div>
  );
}
