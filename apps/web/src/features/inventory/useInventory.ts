import type { InventorySnapshot } from '@kyudo/core';
import { useCallback, useEffect } from 'react';
import { callFunction } from '../../lib/api.ts';
import { useAction } from '../../lib/useAction.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';

/** 書き込みの返事。使った報告のときは、取り消しに使う報告の id が入る */
export type ActionReply = { usageId?: string | null };

const loadSnapshot = () => callFunction<InventorySnapshot | null>('inventory_snapshot');

/** 備品の全体を読む。ほかの人が変えたときは、通知で読み直す */
export function useInventory() {
  const { data, error, reload } = useRemote(loadSnapshot);
  const changes = useChanges('inventory');
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);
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
