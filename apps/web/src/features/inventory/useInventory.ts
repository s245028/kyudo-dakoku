import type { InventorySnapshot } from '@kyudo/core';
import { useCallback, useEffect } from 'react';
import { callFunction } from '../../lib/api.ts';
import { useAction } from '../../lib/useAction.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { usePrefetched } from '../../lib/prefetch.ts';

/** 書き込みの返事。使った報告のときは、取り消しに使う報告の id が入る */
export type ActionReply = { usageId?: string | null };

/** 道場タブが先に読んでおく（隣の面に見せるため）ときの、キャッシュのキー */
export const INVENTORY_KEY = 'inventory';

export const loadSnapshot = () => callFunction<InventorySnapshot | null>('inventory_snapshot');

/**
 * 備品の全体を読む。先に読んでおいた値があれば、すぐ使い、裏で読み直す。
 * ほかの人が変えたときは、通知で読み直す。`preview`（スワイプで隣に見えるだけの面）は、読み直しも通知も持たない
 */
export function useInventory(preview = false) {
  const { data, error, reload } = usePrefetched(INVENTORY_KEY, loadSnapshot);
  const changes = useChanges('inventory');
  useEffect(() => {
    if (!preview) void reload();
  }, [preview, reload]);
  useEffect(() => {
    if (!preview && changes > 0) void reload();
  }, [changes, reload, preview]);
  return { snapshot: data, error, reload };
}

/** 備品の書き込みを実行して、読み直す。成功したら true */
export function useInventoryAction(reload: () => Promise<void>) {
  const { sending, error, run } = useAction();
  const act = useCallback(
    (action: string, params: object = {}, done?: (reply: ActionReply) => void) =>
      run<ActionReply>(action, params, async (reply) => {
        await reload();
        done?.(reply);
      }),
    [run, reload],
  );
  return { sending, error, act };
}
