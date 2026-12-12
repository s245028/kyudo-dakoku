import {
  BOX_KIND_LABELS,
  BOX_KINDS,
  BOX_NAME_MAX,
  type BoxKind,
  type InventorySnapshot,
} from '@kyudo/core';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import type { useInventoryAction } from './useInventory.ts';

type Act = ReturnType<typeof useInventoryAction>['act'];

const NEW_BOX = 'new';

/** 選んだ物を、この区画のカゴ・箱に入れる。既にある箱を選ぶか、新しく作る。入れても置き場所は区画のまま */
export function BoxSheet({
  open,
  createOnly = false,
  snapshot,
  sectionId,
  sectionTitle,
  unitIds,
  stockItemIds,
  sending,
  problem,
  act,
  onDone,
  onClose,
}: {
  open: boolean;
  /** 物を選ばずに、空の箱だけ作る */
  createOnly?: boolean;
  snapshot: InventorySnapshot;
  sectionId: string;
  /** 区画の名前（場所 > 棚 > 番号）。説明に使う */
  sectionTitle: string;
  unitIds: readonly string[];
  stockItemIds: readonly string[];
  sending: boolean;
  problem: string;
  act: Act;
  onDone: () => void;
  onClose: () => void;
}) {
  const boxes = (snapshot.boxes ?? []).filter((box) => box.sectionId === sectionId);
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<BoxKind>('box');
  // はじめは先頭の箱。箱がなければ「新しく作る」
  const current = createOnly ? NEW_BOX : (picked ?? boxes[0]?.id ?? NEW_BOX);
  const choosing = boxes.some((box) => box.id === current) ? current : NEW_BOX;
  const count = unitIds.length + stockItemIds.length;
  const typed = name.trim();
  const ready = createOnly ? typed !== '' : count > 0 && (choosing !== NEW_BOX || typed !== '');

  async function submit() {
    const target = choosing === NEW_BOX ? { sectionId, name: typed, kind } : { boxId: choosing };
    if (createOnly) {
      const made = await act('inventory-box-add', { sectionId, name: typed, kind });
      if (!made) return;
      setName('');
      setKind('box');
      onDone();
      return;
    }
    const done = await act('inventory-box-put', {
      ...target,
      unitIds: [...unitIds],
      stockItemIds: [...stockItemIds],
    });
    if (!done) return;
    setPicked(null);
    setName('');
    setKind('box');
    onDone();
  }

  return (
    <Sheet open={open} label="カゴ・箱に入れる" onClose={onClose}>
      <div className="inventory-sheet">
        <div className="inventory-sheet-head">
          <h3>{createOnly ? 'カゴ・箱を作る' : 'カゴ・箱に入れる'}</h3>
          <span className="inventory-note">{createOnly ? sectionTitle : `${count}品`}</span>
        </div>
        {!createOnly && <p className="inventory-label">入れる先（この区画の箱）</p>}
        <div
          className="inventory-chips box-picker"
          role="group"
          aria-label="入れる先"
          hidden={createOnly}
        >
          {boxes.map((box) => (
            <button
              key={box.id}
              type="button"
              className={choosing === box.id ? 'chip is-picked' : 'chip'}
              aria-pressed={choosing === box.id}
              onClick={() => setPicked(box.id)}
            >
              ▤ {box.name}
            </button>
          ))}
          <button
            type="button"
            className={choosing === NEW_BOX ? 'chip is-picked' : 'chip'}
            aria-pressed={choosing === NEW_BOX}
            onClick={() => setPicked(NEW_BOX)}
          >
            新しく作る
          </button>
        </div>
        {choosing === NEW_BOX && (
          <>
            <label className="inventory-field">
              名前
              <input
                type="text"
                maxLength={BOX_NAME_MAX}
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <p className="inventory-label">種類</p>
            <div className="inventory-chips" role="group" aria-label="種類">
              {BOX_KINDS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={kind === value ? 'chip chip-small is-picked' : 'chip chip-small'}
                  aria-pressed={kind === value}
                  onClick={() => setKind(value)}
                >
                  {BOX_KIND_LABELS[value]}
                </button>
              ))}
            </div>
          </>
        )}
        {!createOnly && (
          <p className="inventory-note">
            入れても置き場所は{sectionTitle}のまま。カゴ・箱を消すと中身は{sectionTitle}に戻る。
          </p>
        )}
        <p className="form-error" role="alert">
          {problem}
        </p>
        <button type="button" disabled={sending || !ready} onClick={() => void submit()}>
          {createOnly ? '作る' : `${count}品を入れる`}
        </button>
      </div>
    </Sheet>
  );
}
