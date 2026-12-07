import type { LineupPart } from '@kyudo/core';
import { useAction } from '../../lib/useAction.ts';
import type { useLineupDrafts } from './useLineupDrafts.ts';

type Params = {
  date: string;
  drafts: ReturnType<typeof useLineupDrafts>;
  /** 保存・削除のあとに、サーバーの内容を読み直す */
  onSaved: () => unknown;
};

/** 立ち順の保存と削除。送信中とエラーも持つ */
export function useLineupSave({ date, drafts, onSaved }: Params) {
  const { edited, dirtyParts, savedOf, keep, keepHistory } = drafts;
  const action = useAction();

  async function save() {
    for (const part of dirtyParts) {
      const draft = edited[part]!;
      const { format, groups, published } = draft.lineup;
      const ok = await action.run(
        'admin-save-lineup',
        {
          date,
          part,
          format,
          groups: format === 'groups' ? groups.filter((group) => group.length > 0) : groups,
          published,
          training: draft.lineup.training ?? null,
          trainingRoster: draft.lineup.trainingRoster ?? null,
          baseUpdatedAt: draft.base,
        },
        async () => {
          await onSaved();
          keep(part, null);
        },
      );
      if (!ok) {
        // ほかの人が先に保存した場合に、その内容を出せるように読み直す
        await onSaved();
        return;
      }
    }
    keepHistory([]);
  }
  async function remove(part: LineupPart) {
    const ok = await action.run(
      'admin-delete-lineup',
      { date, part, baseUpdatedAt: savedOf(part)?.updatedAt ?? null },
      async () => {
        await onSaved();
        keep(part, null);
      },
    );
    if (!ok) await onSaved();
  }

  return { sending: action.sending, error: action.error, save, remove };
}
