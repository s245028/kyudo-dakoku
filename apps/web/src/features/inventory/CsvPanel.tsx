import {
  INVENTORY_CSV_KINDS,
  INVENTORY_CSV_LABELS,
  inventoryCsv,
  parseCsv,
  planItemImport,
  planPlaceImport,
  sectionLabels,
  type InventoryCsvKind,
  type InventoryImportKind,
  type InventorySnapshot,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import { saveFile } from '../../lib/saveFile.ts';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

/** CSV の書き出し（4種類）と取り込み（備品と在庫・置き場所）。取り込みはプレビューを見せてから確定する */
export function CsvPanel({
  snapshot,
  sending,
  act,
}: {
  snapshot: InventorySnapshot;
  sending: boolean;
  act: Act;
}) {
  const [kind, setKind] = useState<InventoryImportKind>('items');
  const [text, setText] = useState('');
  const [done, setDone] = useState('');

  const preview = useMemo(() => {
    if (text.trim() === '') return null;
    const rows = parseCsv(text);
    if (kind === 'places') return { places: planPlaceImport(rows, snapshot), items: null };
    const labels = sectionLabels(snapshot);
    const sectionsByLabel = new Map([...labels.entries()].map(([id, label]) => [label, id]));
    return {
      places: null,
      items: planItemImport(rows, { items: snapshot.items, sectionsByLabel }),
    };
  }, [text, kind, snapshot]);
  const errors = preview?.items?.errors ?? preview?.places?.errors ?? [];

  async function readFile(file: File) {
    setText(await file.text());
    setDone('');
  }

  return (
    <section className="inventory-block">
      <h3>CSV</h3>
      <h4>書き出し</h4>
      <div className="inventory-chips">
        {INVENTORY_CSV_KINDS.map((value: InventoryCsvKind) => (
          <button
            key={value}
            type="button"
            className="chip"
            onClick={() =>
              void saveFile(
                new File(
                  [inventoryCsv(value, snapshot)],
                  `備品_${INVENTORY_CSV_LABELS[value]}.csv`,
                  {
                    type: 'text/csv',
                  },
                ),
              )
            }
          >
            {INVENTORY_CSV_LABELS[value]}
          </button>
        ))}
      </div>
      <h4>取り込み</h4>
      <div className="inventory-chips" role="group" aria-label="取り込む種類">
        {(['items', 'places'] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={kind === value ? 'chip is-picked' : 'chip'}
            onClick={() => {
              setKind(value);
              setDone('');
            }}
          >
            {INVENTORY_CSV_LABELS[value]}
          </button>
        ))}
      </div>
      <p className="inventory-note">
        書き出した CSV
        と同じ形です。同じ名前の備品は重ねず、更新します。置き場所を先に取り込んでから、備品と在庫を取り込みます。
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label="CSV ファイル"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void readFile(file);
        }}
      />
      {preview?.items && (
        <div className="csv-preview">
          <p>
            足す {preview.items.items.filter((entry) => entry.action === 'add').length}・変わる{' '}
            {preview.items.items.filter((entry) => entry.action === 'update').length}・そのまま{' '}
            {preview.items.items.filter((entry) => entry.action === 'same').length}
          </p>
          <ul className="inventory-list">
            {preview.items.items.map((entry) => (
              <li key={entry.name}>
                {entry.action === 'add'
                  ? '足す'
                  : entry.action === 'update'
                    ? '変わる'
                    : 'そのまま'}
                ：{entry.name}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview?.places && (
        <div className="csv-preview">
          <p>
            足す場所 {preview.places.addPlaces.length}・足す棚 {preview.places.addShelves.length}
          </p>
          <ul className="inventory-list">
            {[...preview.places.addPlaces, ...preview.places.addShelves].map((entry) => (
              <li key={entry}>足す：{entry}</li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <ul className="csv-errors" role="alert">
          {errors.slice(0, 10).map((error) => (
            <li key={`${error.line}${error.message}`}>
              {error.line}行目：{error.message}
            </li>
          ))}
          {errors.length > 10 && <li>ほか{errors.length - 10}件</li>}
        </ul>
      )}
      {done && <p role="status">{done}</p>}
      <button
        type="button"
        disabled={sending || !preview || errors.length > 0}
        onClick={() =>
          void act('inventory-import', { kind, text }, () => {
            setText('');
            setDone('取り込みました。');
          })
        }
      >
        この内容で取り込む
      </button>
    </section>
  );
}
