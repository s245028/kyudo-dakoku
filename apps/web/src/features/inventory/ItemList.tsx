import {
  itemLevel,
  itemTotal,
  LEVEL_LABELS,
  TRACKING_LABELS,
  type InventoryItem,
  type InventorySnapshot,
  visibleStocks,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import { QuickButton, QuickHint } from './QuickUse.tsx';
import { itemPlaces, searchItems, unitStats } from './inventoryView.ts';

/** 在庫一覧：貸せる物（1点ずつ）と消耗品に分け、1つの備品を1行にする。押すと「備品のくわしいこと」 */
export function ItemList({
  snapshot,
  sending,
  onQuick,
  onOpen,
  onLoan,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  onQuick: (item: InventoryItem) => void;
  onOpen: (itemId: string) => void;
  /** PC の表の「借りる」。空いている1点の貸出へ */
  onLoan: (item: InventoryItem) => void;
}) {
  const [query, setQuery] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [shelfId, setShelfId] = useState('');
  const shelves = snapshot.shelves.filter((shelf) => shelf.placeId === placeId);
  const onList = useMemo(
    () =>
      new Set(
        snapshot.shopping.flatMap((entry) =>
          entry.boughtAt === null && entry.itemId ? [entry.itemId] : [],
        ),
      ),
    [snapshot.shopping],
  );

  const sectionIds = (item: InventoryItem): string[] =>
    item.tracking === 'single'
      ? snapshot.units.flatMap((unit) =>
          unit.itemId === item.id && unit.status === 'present' && unit.sectionId
            ? [unit.sectionId]
            : [],
        )
      : visibleStocks(snapshot.stocks)
          .filter((stock) => stock.itemId === item.id)
          .map((stock) => stock.sectionId);
  const inPlace = (item: InventoryItem) => {
    if (placeId === '') return true;
    return sectionIds(item).some((id) => {
      const section = snapshot.sections.find((entry) => entry.id === id);
      return section?.placeId === placeId && (shelfId === '' || section.shelfId === shelfId);
    });
  };
  const items = searchItems(snapshot.items, query).filter(inPlace);
  const lendable = items.filter((item) => item.tracking === 'single');
  const consumables = items.filter((item) => item.tracking !== 'single');

  return (
    <div className="inventory-items">
      <input
        type="search"
        className="inventory-search"
        placeholder="備品の名前で探す（なべ／鍋）"
        aria-label="備品を名前で探す"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="inventory-filter">
        <div className="inventory-chips" role="group" aria-label="場所で絞る">
          <button
            type="button"
            className={placeId === '' ? 'chip chip-small is-picked' : 'chip chip-small'}
            onClick={() => {
              setPlaceId('');
              setShelfId('');
            }}
          >
            全部の場所
          </button>
          {snapshot.places.map((place) => (
            <button
              key={place.id}
              type="button"
              className={placeId === place.id ? 'chip chip-small is-picked' : 'chip chip-small'}
              onClick={() => {
                setPlaceId(place.id);
                setShelfId('');
              }}
            >
              {place.name}
            </button>
          ))}
        </div>
        {shelves.length > 0 && (
          <label className="inventory-shelf-filter">
            棚：
            <select value={shelfId} onChange={(event) => setShelfId(event.target.value)}>
              <option value="">全部の棚</option>
              {shelves.map((shelf) => (
                <option key={shelf.id} value={shelf.id}>
                  {shelf.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {items.length === 0 && (
        <p className="inventory-empty">
          {snapshot.items.length === 0 ? '備品はまだ登録されていません。' : '見つかりません。'}
        </p>
      )}
      <div className="inv-table-head" aria-hidden="true">
        <span>備品</span>
        <span>場所 &gt; 棚</span>
        <span>空き／のこり</span>
        <span>貸出・買い出し</span>
        <span />
      </div>
      {lendable.length > 0 && (
        <>
          <h3 className="inventory-group-title">貸せる物（1点ずつ）</h3>
          <ul className="inv-list">
            {lendable.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                snapshot={snapshot}
                onList={onList}
                onOpen={onOpen}
                onLoan={onLoan}
                sending={sending}
                onQuick={onQuick}
              />
            ))}
          </ul>
        </>
      )}
      {consumables.length > 0 && (
        <>
          <h3 className="inventory-group-title">消耗品</h3>
          <ul className="inv-list">
            {consumables.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                snapshot={snapshot}
                onList={onList}
                onOpen={onOpen}
                onLoan={onLoan}
                sending={sending}
                onQuick={onQuick}
              />
            ))}
          </ul>
          {consumables.some((item) => item.tracking === 'level') && <QuickHint />}
        </>
      )}
    </div>
  );
}

function ItemRow({
  item,
  snapshot,
  onList,
  onOpen,
  onLoan,
  sending,
  onQuick,
}: {
  item: InventoryItem;
  snapshot: InventorySnapshot;
  onList: ReadonlySet<string>;
  onOpen: (itemId: string) => void;
  onLoan: (item: InventoryItem) => void;
  sending: boolean;
  onQuick: (item: InventoryItem) => void;
}) {
  const places = itemPlaces(item, snapshot);
  const stats = unitStats(item, snapshot);
  const total = itemTotal(item, snapshot);
  const level = itemLevel(item, snapshot);
  const lowCount = item.tracking === 'count' && item.threshold !== null && total < item.threshold;
  return (
    <li className="inv-row">
      <button type="button" className="inv-row-main" onClick={() => onOpen(item.id)}>
        <span className="inv-name">
          <strong>{item.name}</strong>
          <span className="inventory-tag">{TRACKING_LABELS[item.tracking]}</span>
          {item.status === 'provisional' && (
            <span className="inventory-tag is-provisional">確定前</span>
          )}
        </span>
        <span className="inv-where">
          {places.slice(0, 2).join(' · ')}
          {places.length > 2 ? ' ほか' : ''}
        </span>
        <span className="inv-remain">
          {item.tracking === 'single' && (
            <span className={stats.free === 0 && stats.total > 0 ? 'is-out' : undefined}>
              空き {stats.free} / {stats.total}
            </span>
          )}
          {item.tracking === 'count' && (
            <>
              <span className={lowCount ? 'is-out' : undefined}>
                {total} {item.unit}
              </span>
              {item.threshold !== null && <span className="inv-sub">目安 {item.threshold}</span>}
            </>
          )}
          {item.tracking === 'level' && level && (
            <span className={`inventory-level is-level-${level}`}>{LEVEL_LABELS[level]}</span>
          )}
        </span>
        <span className="inv-state">
          {item.tracking === 'single'
            ? snapshot.units
                .filter((unit) => unit.itemId === item.id && unit.loan)
                .map((unit) => (
                  <span key={unit.id} className="inv-loaned">
                    <span className="inventory-badge">貸出中</span>
                    {unit.loan?.memberName}
                  </span>
                ))
            : onList.has(item.id) && <span className="inv-listed">買い出しリストに入っている</span>}
        </span>
        <span className="inv-chev" aria-hidden="true">
          ›
        </span>
      </button>
      <span className="inv-act">
        {item.tracking === 'single' ? (
          stats.free > 0 ? (
            <button type="button" className="small" onClick={() => onLoan(item)}>
              借りる
            </button>
          ) : (
            <button type="button" className="small secondary" disabled>
              空きなし
            </button>
          )
        ) : (
          <QuickButton item={item} snapshot={snapshot} sending={sending} onPress={onQuick} />
        )}
      </span>
    </li>
  );
}
