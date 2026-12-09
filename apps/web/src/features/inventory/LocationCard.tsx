import { LEVEL_LABELS, type InventoryItem } from '@kyudo/core';
import { colText, positionText, rowText, canShowMini, type ItemLocation } from './locate.ts';
import { ShelfMiniGrid } from './ShelfMiniGrid.tsx';
import { UnitNo } from './UnitNo.tsx';

/** 「ここにある」の中身。1点物は「① 1点」「①② 2点」、貸出中は「① 貸出中（田中）」、個数は「3袋」、残量は「ある／少ない」 */
function Contents({
  item,
  location,
}: {
  item: Pick<InventoryItem, 'unit'>;
  location: ItemLocation;
}) {
  const { contents } = location;
  if (contents.kind === 'single') {
    const loaned = new Map(contents.loans.map((loan) => [loan.no, loan.who]));
    return (
      <>
        {contents.nos.map((no) => (
          <span key={no} className="loc-no">
            <UnitNo no={no} />
          </span>
        ))}{' '}
        {contents.nos.length}点
        {contents.nos
          .filter((no) => loaned.has(no))
          .map((no) => (
            <span key={no} className="loc-loaned">
              {' '}
              <UnitNo no={no} /> 貸出中（{loaned.get(no)}）
            </span>
          ))}
      </>
    );
  }
  if (contents.kind === 'count') {
    return (
      <>
        {contents.qty}
        {item.unit === '' ? '個' : item.unit}
        {contents.zero && '（前はあった）'}
      </>
    );
  }
  return (
    <>
      {LEVEL_LABELS[contents.level]}
      {contents.zero && '（前はあった）'}
    </>
  );
}

/** 読み上げ用。「倉庫、スチールラックA、7番。中段の左から2つ目」 */
function spoken(location: ItemLocation): string {
  const { place, shelf, grid } = location;
  if (!shelf || !grid) return place.name;
  return `${place.name}、${shelf.name}、${location.no}番。${positionText(grid.row, grid.col, shelf.rows, shelf.cols)}`;
}

/**
 * 備品がある区画を、番地ラベル・言葉の位置・小さな棚の表で見せる白い面。
 * 倉庫の番地札のように、番地（棚と番号）を大きく文字で出すのが主役で、表は脇役
 */
export function LocationCard({
  item,
  location,
}: {
  item: Pick<InventoryItem, 'unit'>;
  location: ItemLocation;
}) {
  const { place, shelf, grid } = location;
  return (
    <div className="location-card" role="group" aria-label={spoken(location)}>
      <div className="address-label">
        <span className="address-where">
          {shelf ? (
            <>
              <small>{place.name}</small>
              <strong>{shelf.name}</strong>
            </>
          ) : (
            <strong>{place.name}</strong>
          )}
        </span>
        {shelf ? (
          <span className="address-no">
            <b>{location.no}</b>
            <small>番</small>
          </span>
        ) : (
          <span className="address-none">棚なし</span>
        )}
      </div>
      <dl className="location-words">
        {shelf && grid && (
          <>
            <dt>位置</dt>
            <dd>
              {[rowText(grid.row, shelf.rows), colText(grid.col, shelf.cols)]
                .filter((part) => part !== '')
                .join('・') || `${location.no}番`}
            </dd>
            <dt>棚</dt>
            <dd>
              {shelf.name}（{shelf.rows}段×{shelf.cols}列）
            </dd>
          </>
        )}
        <dt>ここにある</dt>
        <dd>
          <Contents item={item} location={location} />
        </dd>
      </dl>
      {canShowMini(shelf) && <ShelfMiniGrid location={location} />}
    </div>
  );
}
