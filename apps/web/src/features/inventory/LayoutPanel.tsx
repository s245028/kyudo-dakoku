import {
  sectionNumbers,
  SHELF_MAX_COLS,
  SHELF_MAX_ROWS,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { LayoutRow } from './LayoutRow.tsx';
import { NumberInput } from './NumberInput.tsx';
import { placeShelvesView } from './placeShelves.ts';
import { SegSwitch } from './SegSwitch.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** 置き場所・棚・区画を作る（段×列）。番号札の印刷へ */
export function LayoutPanel({
  snapshot,
  sending,
  act,
  problem = '',
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
  /** 直前の操作のエラー（棚あり／棚なしを断られた理由を、確かめのそばに出す） */
  problem?: string;
}) {
  const [placeName, setPlaceName] = useState('');
  const [hasShelves, setHasShelves] = useState(true);
  const [placeId, setPlaceId] = useState('');
  const [shelfName, setShelfName] = useState('');
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(4);
  const [printing, setPrinting] = useState(false);
  const shelfPlaces = snapshot.places.filter((place) => place.hasShelves);
  const chosen = placeId || shelfPlaces[0]?.id || '';

  return (
    <section className="inventory-block">
      <h3>置き場所・棚・区画</h3>
      {snapshot.places.length === 0 && (
        <p className="inventory-empty">まだ置き場所がありません。</p>
      )}
      {snapshot.places.map((place) => {
        const view = placeShelvesView(place, snapshot);
        return (
          <div key={place.id} className="inventory-place">
            <LayoutRow
              kind="place"
              id={place.id}
              name={place.name}
              detail={view.detail}
              flip={view}
              problem={problem}
              sending={sending}
              act={act}
              onShelved={setPlaceId}
            />
            <ul className="inventory-units">
              {snapshot.shelves
                .filter((shelf) => shelf.placeId === place.id)
                .map((shelf) => (
                  <li key={shelf.id}>
                    <LayoutRow
                      kind="shelf"
                      id={shelf.id}
                      name={shelf.name}
                      detail={`${shelf.rows}段×${shelf.cols}列＝${sectionNumbers(shelf.rows, shelf.cols).length}区画`}
                      sending={sending}
                      act={act}
                    />
                  </li>
                ))}
            </ul>
          </div>
        );
      })}
      <form
        className="inventory-form"
        onSubmit={(event) => {
          event.preventDefault();
          void act('inventory-place-add', { name: placeName, hasShelves }, () => setPlaceName(''));
        }}
      >
        <h4>置き場所を作る</h4>
        <input
          type="text"
          maxLength={40}
          placeholder="例：男子部室"
          aria-label="置き場所の名前"
          value={placeName}
          onChange={(event) => setPlaceName(event.target.value)}
        />
        <SegSwitch
          label="棚の有無"
          value={hasShelves ? 'yes' : 'no'}
          onChange={(value) => setHasShelves(value === 'yes')}
          options={[
            { id: 'yes', label: '棚がある' },
            { id: 'no', label: '棚なし' },
          ]}
        />
        <p className="inventory-hint">
          棚がなければ「棚なし」。そのときは、場所まるごとが1つの区画になります。あとから変えるときは、中が空のときだけ変えられます。
        </p>
        <button type="submit" disabled={sending || placeName.trim() === ''}>
          置き場所を作る
        </button>
      </form>
      {shelfPlaces.length > 0 && (
        <form
          className="inventory-form"
          onSubmit={(event) => {
            event.preventDefault();
            void act('inventory-shelf-add', { placeId: chosen, name: shelfName, rows, cols }, () =>
              setShelfName(''),
            );
          }}
        >
          <h4>棚を作る（番号は上段の左から 1, 2, 3…）</h4>
          <div className="inventory-chips" role="group" aria-label="置き場所">
            {shelfPlaces.map((place) => (
              <button
                key={place.id}
                type="button"
                className={place.id === chosen ? 'chip is-picked' : 'chip'}
                onClick={() => setPlaceId(place.id)}
              >
                {place.name}
              </button>
            ))}
          </div>
          <input
            type="text"
            maxLength={40}
            placeholder="例：棚A"
            aria-label="棚の名前"
            value={shelfName}
            onChange={(event) => setShelfName(event.target.value)}
          />
          <div className="inventory-pair">
            <div className="inventory-field">
              段
              <NumberInput
                label="段"
                value={rows}
                min={1}
                onChange={(v) => setRows(Math.min(v, SHELF_MAX_ROWS))}
              />
            </div>
            <div className="inventory-field">
              列
              <NumberInput
                label="列"
                value={cols}
                min={1}
                onChange={(v) => setCols(Math.min(v, SHELF_MAX_COLS))}
              />
            </div>
            <p className="inventory-note">＝ {rows * cols}区画</p>
          </div>
          <button type="submit" disabled={sending || shelfName.trim() === ''}>
            棚を作る
          </button>
        </form>
      )}
      <button
        type="button"
        className="secondary"
        disabled={snapshot.sections.length === 0}
        onClick={() => setPrinting(true)}
      >
        番号札を印刷する
      </button>
      {printing &&
        createPortal(
          <div className="label-layer">
            <div className="label-toolbar">
              <button type="button" className="small secondary" onClick={() => setPrinting(false)}>
                ‹ 戻る
              </button>
              <button type="button" className="small" onClick={() => window.print()}>
                印刷する（A4）
              </button>
            </div>
            <LabelSheet snapshot={snapshot} />
          </div>,
          document.body,
        )}
    </section>
  );
}

/** 番号札：区画の番号を大きく並べた印刷用の画面（画面には出さず、印刷のときだけ見える） */
function LabelSheet({ snapshot }: { snapshot: InventorySnapshot }) {
  return (
    <div className="label-sheet">
      {snapshot.places.map((place) => (
        <section key={place.id} className="label-place">
          <h2>{place.name}</h2>
          {place.hasShelves ? (
            snapshot.shelves
              .filter((shelf) => shelf.placeId === place.id)
              .map((shelf) => (
                <div key={shelf.id} className="label-shelf">
                  <h3>{shelf.name}</h3>
                  <div className="label-grid" data-cols={shelf.cols}>
                    {sectionNumbers(shelf.rows, shelf.cols).map(({ no }) => (
                      <div key={no} className="label-cell">
                        <span className="label-no">{no}</span>
                        <span className="label-name">
                          {place.name}・{shelf.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
          ) : (
            <div className="label-cell label-whole">
              <span className="label-no">{place.name}</span>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
