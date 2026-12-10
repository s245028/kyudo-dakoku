import { competitionAnnounced, groupCompetitions } from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { tournamentChoice } from '../../lib/tournamentChoice.ts';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { callAction, messageOf } from '../../lib/api.ts';
import {
  forgetSelections,
  loadSelections,
  type StoredSelection,
} from '../../lib/clubTachiQueries.ts';
import { loadDirectory, type DirectoryEntry } from '../../lib/queries.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { Collapse } from '../../components/Collapse.tsx';
import { AnnouncementBox } from './AnnouncementBox.tsx';
import { genderLabel } from './selection/labels.ts';
import { SelectionDetail } from './selection/SelectionDetail.tsx';
import { SelectionForm } from './selection/SelectionForm.tsx';
import { SelectionResults } from './selection/SelectionResults.tsx';

type Data = { selections: StoredSelection[]; directory: DirectoryEntry[] };
export function SelectionSection({
  today,
  manageable,
  canRecord,
}: {
  today: string;
  manageable: boolean;
  /** 補充を入れられるか（立ちの記録係） */
  canRecord: boolean;
}) {
  const load = useCallback(async (): Promise<Data> => {
    const [selections, directory] = await Promise.all([loadSelections(), loadDirectory()]);
    return { selections, directory };
  }, []);
  const { data, error, reload } = useRemote(load);
  const changes = useChanges('club-tachi');
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);
  const [groupId, setGroupId] = useState<string | null>(() => tournamentChoice.get());
  const [chosenId, setChosenId] = useState<string | null>(null);
  /** 開いているフォーム。`change` は今の選考の変更、`add` は大会に男子・女子の選考を足す、`new` は大会を作る */
  const [form, setForm] = useState<
    { mode: 'new' } | { mode: 'change' } | { mode: 'add'; gender: 'male' | 'female' } | null
  >(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const competitions = groupCompetitions(data?.selections ?? []);
  const creating = form?.mode === 'new';
  const competition =
    (creating ? null : (competitions.find((entry) => entry.id === groupId) ?? competitions[0])) ??
    null;
  const chosen =
    competition?.selections.find((selection) => selection.id === chosenId) ??
    competition?.selections[0];
  const remove = async () => {
    if (!chosen) return;
    setActionError('');
    try {
      const reply = await callAction<{ conflict: boolean }>('selection-delete', {
        id: chosen.id,
        baseRevision: chosen.revision,
      });
      forgetSelections();
      if (reply.conflict) {
        setActionError('ほかの人が先に保存しました。読み直してください。');
        await reload();
        return;
      }
      setChosenId(null);
      await reload();
    } catch (cause) {
      setActionError(messageOf(cause));
    }
  };
  const missingGenders = (['male', 'female'] as const).filter(
    (gender) =>
      competition !== null &&
      !competition.selections.some(
        (selection) => selection.gender === gender || selection.gender === 'both',
      ),
  );
  return (
    <div className="club-selection-section">
      {actionError && (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      )}
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <Skeleton shape="blocks" />}
      {data && (
        <>
          <div className="club-selection-list" role="group" aria-label="大会">
            {competitions.map((entry) => {
              const announced = competitionAnnounced(entry, today);
              const announceOn = entry.selections[0]?.announceOn ?? null;
              return (
                <button
                  type="button"
                  key={entry.id}
                  className={
                    competition?.id === entry.id ? 'club-competition' : 'club-competition secondary'
                  }
                  aria-pressed={competition?.id === entry.id}
                  onClick={() => {
                    setGroupId(entry.id);
                    setChosenId(null);
                    setForm(null);
                    setDetailOpen(false);
                  }}
                >
                  <span>{entry.name}</span>
                  {announced ? (
                    <small className="club-competition-status">✓ 公開済み</small>
                  ) : (
                    announceOn !== null && (
                      <small className="club-competition-status">
                        {dateWithWeekday(announceOn)}に公開
                      </small>
                    )
                  )}
                </button>
              );
            })}
            {manageable && (
              <button
                type="button"
                className={creating ? 'small' : 'small secondary'}
                aria-pressed={creating}
                onClick={() => {
                  setForm({ mode: 'new' });
                }}
              >
                ＋大会を作る
              </button>
            )}
          </div>
          {competition && competition.selections.length + missingGenders.length > 1 && (
            <div className="seg club-gender-tabs" role="group" aria-label="男子・女子">
              {competition.selections.map((selection) => (
                <button
                  type="button"
                  key={selection.id}
                  className={chosen?.id === selection.id ? 'seg-current' : undefined}
                  aria-pressed={chosen?.id === selection.id}
                  onClick={() => {
                    setChosenId(selection.id);
                    setForm(null);
                  }}
                >
                  {genderLabel(selection.gender)}
                </button>
              ))}
              {manageable &&
                missingGenders.map((gender) => (
                  <button
                    type="button"
                    key={gender}
                    onClick={() => setForm({ mode: 'add', gender })}
                  >
                    ＋{genderLabel(gender)}
                  </button>
                ))}
            </div>
          )}
          {form && manageable ? (
            <SelectionForm
              key={`${form.mode}${competition?.id ?? ''}${chosen?.id ?? ''}${form.mode === 'add' ? form.gender : ''}`}
              current={form.mode === 'change' ? (chosen ?? null) : null}
              competition={form.mode === 'new' ? null : competition}
              addGender={form.mode === 'add' ? form.gender : null}
              directory={data.directory}
              others={competitions
                .filter((entry) => entry.id !== competition?.id || form.mode === 'new')
                .flatMap((entry) => entry.selections.flatMap((selection) => selection.tournaments))}
              today={today}
              onDone={async () => {
                setForm(null);
                await reload();
              }}
              onCancel={() => setForm(null)}
            />
          ) : chosen ? (
            <>
              <div className="club-selection-intro">
                <h3>{chosen.name}</h3>
                <button
                  type="button"
                  className="secondary selection-basic-toggle"
                  aria-expanded={detailOpen}
                  onClick={() => setDetailOpen(!detailOpen)}
                >
                  <span>大会の詳細</span>
                  <span>{detailOpen ? '閉じる ‹' : '開く ›'}</span>
                </button>
                <Collapse open={detailOpen}>
                  <SelectionDetail chosen={chosen} today={today} />
                  {manageable && (
                    <div className="club-round-actions">
                      <button
                        type="button"
                        className="small secondary"
                        onClick={() => setForm({ mode: 'change' })}
                      >
                        設定を変更
                      </button>
                      <ConfirmButton
                        label="選考を削除"
                        className="small secondary"
                        onConfirm={() => void remove()}
                      />
                    </div>
                  )}
                </Collapse>
              </div>
              {manageable && (
                <AnnouncementBox
                  chosen={chosen}
                  selections={data.selections}
                  directory={data.directory}
                />
              )}
              <SelectionResults
                selection={chosen}
                today={today}
                manageable={manageable}
                canRecord={canRecord}
                directory={data.directory}
                reload={reload}
              />
            </>
          ) : (
            <p className="empty">選考はまだありません</p>
          )}
        </>
      )}
    </div>
  );
}
