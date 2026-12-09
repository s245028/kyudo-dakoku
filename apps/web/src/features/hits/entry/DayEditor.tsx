import { countRows, HIT_CATEGORIES, type HitCategory, type HitTally } from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { loadHitRecords, type StoredHitRecord } from '../../../lib/hitQueries.ts';
import { draftKey, subscribeSaved, type SaveReply } from '../../../lib/hitSync.ts';
import { store, usePrefetched } from '../../../lib/prefetch.ts';
import { useAction } from '../../../lib/useAction.ts';
import { useHitDrafts } from '../../../lib/useHitDrafts.ts';
import { BulkForm } from './BulkForm.tsx';
import { CategoryCards } from './CategoryCards.tsx';
import { CARD_ORDER } from './hitOrder.ts';
import { DaySummary, StandingCard } from './DaySummary.tsx';
import { ShotRecord } from './ShotRecord.tsx';
import { TotalRecord } from './TotalRecord.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';

/** 個人で入力できる区分。立ちは部の立ちの記録から入る */
const EDITABLE = CARD_ORDER.filter((category) => category !== 'standing');

/** 1人の1日分の記録を見て直す。人か日を変えるときは、`key` で作り直すこと */
export function DayEditor({
  memberId,
  date,
  own,
  changes,
  preview = false,
}: {
  memberId: string;
  date: string;
  /** 本人の記録か。ほかの人の分は、訂正と削除だけができる */
  own: boolean;
  /** ほかで記録が変わるたびに増える数 */
  changes: number;
  /** スワイプで隣に見える日の、見るだけの版。読み直し・購読は、真ん中の面だけが持つ */
  preview?: boolean;
}) {
  const load = useCallback(() => loadHitRecords(memberId, date), [memberId, date]);
  // 先に読んでおいた記録があれば、スケルトンなしですぐ描き、裏で読み直す
  const key = `hits|${memberId}|${date}`;
  const { data: records, error, reload } = usePrefetched<StoredHitRecord[]>(key, load);
  const setData = useCallback((next: StoredHitRecord[]) => store(key, next), [key]);
  const drafts = useHitDrafts();
  const action = useAction();
  const [selected, setSelected] = useState<HitCategory | null>(null);
  /** 「合計」を押して、その日のまとめを見ているか */
  const [summary, setSummary] = useState(false);
  const [bulk, setBulk] = useState(false);
  /** 合計の記録を、一射ずつに置き換えている区分 */
  const [replacing, setReplacing] = useState<HitCategory | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!preview && changes > 0) void reload();
  }, [changes, reload, preview]);

  useEffect(
    () =>
      preview
        ? undefined
        : subscribeSaved((target, saved) => {
            if (target.memberId === memberId && target.date === date) setData(saved);
          }),
    [memberId, date, setData, preview],
  );

  if (!records) {
    return error ? <p className="form-error">{error}</p> : <Skeleton shape="blocks" />;
  }

  const recordOf = (category: HitCategory) =>
    records.find((record) => record.category === category);
  const draftOf = (category: HitCategory) => drafts[draftKey({ memberId, date, category })];
  const tallies = Object.fromEntries(
    HIT_CATEGORIES.map((category): [HitCategory, HitTally] => {
      const draft = draftOf(category);
      return [category, draft ? countRows(draft.rows) : (recordOf(category) ?? countRows([]))];
    }),
  ) as Record<HitCategory, HitTally>;
  // はじめは、記録のある区分を開く。立ちは部の記録を見るだけなので、入力できる区分から選ぶ
  const category =
    selected ?? EDITABLE.find((candidate) => recordOf(candidate)) ?? EDITABLE[0] ?? CARD_ORDER[0]!;
  const record = recordOf(category);
  const draft = draftOf(category);

  if (bulk) {
    return (
      <BulkForm
        memberId={memberId}
        date={date}
        own={own}
        records={records}
        onSaved={setData}
        onClose={() => setBulk(false)}
      />
    );
  }

  function remove(revision: number) {
    setMessage('');
    void action.run<SaveReply>(
      'save-hits',
      { memberId, date, entries: [{ category, delete: true, baseRevision: revision }] },
      (reply) => {
        setData(reply.records);
        if (reply.conflict) setMessage('ほかで記録が変わりました。今の内容を確かめてください。');
      },
    );
  }

  const showTotal = record?.mode === 'total' && !draft && replacing !== category;
  const nothing = !own && !record && !draft;
  const standing = category === 'standing';

  return (
    <>
      <CategoryCards
        tallies={tallies}
        selected={category}
        summary={summary}
        onSelect={(next) => {
          setSummary(false);
          setSelected(next);
        }}
        onSummary={() => setSummary(true)}
      />
      {!summary && (
        <button type="button" className="import-button" onClick={() => setBulk(true)}>
          採点簿などの記録を入力
        </button>
      )}
      <p className="form-error" role="alert">
        {action.error || message || error}
      </p>
      {summary && (
        <DaySummary
          memberId={memberId}
          date={date}
          records={records}
          draftOf={draftOf}
          tallies={tallies}
        />
      )}
      {!summary && standing && (
        <StandingCard memberId={memberId} date={date} record={record} tally={tallies.standing} />
      )}
      {!summary && !standing && nothing && <p className="empty">この区分の記録はありません</p>}
      {!summary && !standing && showTotal && (
        <TotalRecord
          record={record}
          sending={action.sending}
          onEdit={() => setBulk(true)}
          onShots={() => setReplacing(category)}
          onDelete={() => remove(record.revision)}
        />
      )}
      {!summary && !standing && !nothing && !showTotal && (
        <ShotRecord
          key={category}
          target={{ memberId, date, category }}
          record={record}
          draft={draft}
        />
      )}
    </>
  );
}
