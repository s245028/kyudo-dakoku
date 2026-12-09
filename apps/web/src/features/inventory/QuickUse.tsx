import { itemLevel, type InventoryItem, type InventorySnapshot } from '@kyudo/core';
import { useEffect } from 'react';
import { unitOf, type UseNotice } from './inventoryView.ts';

const NOTICE_MS = 9000;

/** 画面の上に貼りつく知らせ。しばらくすると消える */
export function UseNoticeBar({
  notice,
  sending,
  onUndo,
  onClose,
}: {
  notice: UseNotice | null;
  sending: boolean;
  onUndo: (usageId: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(onClose, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, onClose]);
  if (!notice) return null;
  return (
    <div className="inventory-notice" role="status">
      <span>{notice.text}</span>
      {notice.usageId && (
        <button
          type="button"
          className="push-pill is-quiet"
          disabled={sending}
          onClick={() => onUndo(notice.usageId as string)}
        >
          取り消す
        </button>
      )}
    </div>
  );
}

/** 行の右端の小さな札。個数の物は「1個使った」、残量の物は「残り少ない」（押したあとは「少ないと報告済み」） */
export function QuickButton({
  item,
  snapshot,
  sending,
  onPress,
}: {
  item: InventoryItem;
  snapshot: InventorySnapshot;
  sending: boolean;
  onPress: (item: InventoryItem) => void;
}) {
  if (item.tracking === 'count') {
    return (
      <button type="button" className="push-pill" disabled={sending} onClick={() => onPress(item)}>
        1{unitOf(item)}使った
      </button>
    );
  }
  const level = itemLevel(item, snapshot);
  if (level === 'low' || level === 'out') {
    return (
      <button type="button" className="push-pill is-done" disabled>
        {level === 'low' ? '少ないと報告済み' : 'なくなったと報告済み'}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="push-pill is-level-low"
      disabled={sending}
      onClick={() => onPress(item)}
    >
      残り少ない
    </button>
  );
}

/** 残量の札の意味を、1行で */
export function QuickHint() {
  return (
    <p className="inventory-hint">
      「残り少ない」は、残りが少なくなったら押します。副務の買い出しリストに入ります。
    </p>
  );
}
