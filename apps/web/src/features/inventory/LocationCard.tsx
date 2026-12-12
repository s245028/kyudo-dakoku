import {
  LEVEL_LABELS,
  type InventoryItem,
  type InventoryPlace,
  type InventoryShelf,
} from '@kyudo/core';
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
  const inBox =
    location.boxes.length > 0 ? `。${location.boxes.map((box) => box.name).join('、')}の中` : '';
  if (!shelf || !grid) return `${place.name}${inBox}`;
  return `${place.name}、${shelf.name}、${location.no}番。${positionText(grid.row, grid.col, shelf.rows, shelf.cols)}${inBox}`;
}

/** 番地ラベル（場所・棚・番号）。箱に入っていれば、その横に箱の名前の札を足す */
export function AddressLabel({
  place,
  shelf,
  no,
  boxName = null,
  boxCount = 1,
}: {
  place: Pick<InventoryPlace, 'name'>;
  shelf: Pick<InventoryShelf, 'name'> | null;
  no: number;
  boxName?: string | null;
  /** 区画の中で、この備品が入っている箱の数（2つ以上なら「ほか」を付ける） */
  boxCount?: number;
}) {
  return (
    <div className="address-line">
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
            <b>{no}</b>
            <small>番</small>
          </span>
        ) : (
          <span className="address-none">棚なし</span>
        )}
      </div>
      {boxName && (
        <span className="address-box">
          ▤ {boxName}
          {boxCount > 1 && ` ほか${boxCount - 1}`}
        </span>
      )}
    </div>
  );
}

/**
 * 備品がある区画を、番地ラベル・言葉の位置・小さな棚の表で見せる白い面。
 * 倉庫の番地札のように、番地（棚と番号）を大きく文字で出すのが主役で、表は脇役
 */
export function LocationCard({
  item,
  location,
  onOpenBox,
}: {
  item: Pick<InventoryItem, 'unit'>;
  location: ItemLocation;
  /** 箱の中身の画面を開く（出さなければ、名前だけ） */
  onOpenBox?: ((boxId: string) => void) | undefined;
}) {
  const { place, shelf, grid } = location;
  return (
    <div className="location-card" role="group" aria-label={spoken(location)}>
      <AddressLabel
        place={place}
        shelf={shelf}
        no={location.no}
        boxName={location.boxes[0]?.name ?? null}
        boxCount={location.boxes.length}
      />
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
      {location.boxes.length > 0 && (
        <p className="location-in-box">
          {location.boxes.map((box, index) => (
            <span key={box.id}>
              {index > 0 && '・'}
              {onOpenBox ? (
                <button type="button" className="inventory-link" onClick={() => onOpenBox(box.id)}>
                  ▤ {box.name}
                </button>
              ) : (
                `▤ ${box.name}`
              )}
            </span>
          ))}
          の中
        </p>
      )}
    </div>
  );
}
