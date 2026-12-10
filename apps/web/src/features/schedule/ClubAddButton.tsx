import type { ScheduleEntry, StoredClubEvent } from '@kyudo/core';
import { useState } from 'react';
import { useAction } from '../../lib/useAction.ts';
import { ClubAddSheet } from './ClubAddSheet.tsx';
import type { AddKind } from './addKinds.ts';

/**
 * 「自分の出欠」と「部の予定」を重ねたカレンダーで、部の予定を足す入口。
 * 押した日（なければ今日）に、1日だけ足す。複数の日をまとめて足すときは、役職メニューの「部全体の予定」を開く
 */
export function ClubAddButton({
  today,
  date,
  earliest,
  events,
  entries,
  onChanged,
  onPickDays,
}: {
  today: string;
  /** カレンダーで押している日 */
  date: string | null;
  /** 足せる最も早い日。過去を直せない役職は今日 */
  earliest: string | undefined;
  events: readonly StoredClubEvent[];
  entries: readonly ScheduleEntry[];
  /** 足したあと、カレンダーを読み直す */
  onChanged: () => Promise<unknown> | void;
  /** 「毎週○曜」「複数の日」を選ぶとき。「部全体の予定」を開く */
  onPickDays: () => void;
}) {
  const action = useAction();
  const [kind, setKind] = useState<AddKind>('rest');
  const [open, setOpen] = useState(false);
  const start = date ?? today;

  return (
    <>
      <button type="button" className="small layer-add" onClick={() => setOpen(true)}>
        ＋予定
      </button>
      {open && (
        <ClubAddSheet
          open
          initialKind={kind}
          dates={[start]}
          multi={false}
          initialScope="male"
          onPickDays={() => {
            setOpen(false);
            onPickDays();
          }}
          earliest={earliest}
          events={events}
          entries={entries}
          sending={action.sending}
          error={action.error}
          run={(name, params) => action.run(name, params, onChanged)}
          onClose={() => setOpen(false)}
          onKind={setKind}
          onAdded={() => setOpen(false)}
        />
      )}
    </>
  );
}
