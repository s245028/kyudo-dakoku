import {
  COMPETITION_SCOPE_LABELS,
  type Competition,
  type CompetitionScope,
  DEFAULT_SELECTION_PLACES,
  DEFAULT_SELECTION_SHOTS,
  type Selection,
  type Tournament,
} from '@kyudo/core';
import { useState } from 'react';
import { ChoiceRow } from '../../../components/ChoiceRow.tsx';
import { callAction, messageOf } from '../../../lib/api.ts';
import { forgetSelections, type StoredSelection } from '../../../lib/clubTachiQueries.ts';
import { type DirectoryEntry } from '../../../lib/queries.ts';
import { Collapse } from '../../../components/Collapse.tsx';
import { IntegerInput } from '../../../components/IntegerInput.tsx';
import { TrainingFields } from '../TrainingFields.tsx';
import { genderLabel } from './labels.ts';

export function SelectionForm({
  current,
  competition,
  addGender,
  directory,
  others,
  today,
  onDone,
  onCancel,
}: {
  /** 変更する選考。新しく作るときは null */
  current: StoredSelection | null;
  /** 選考を足す大会。新しい大会を作るときは null（変更のときは、その選考の大会） */
  competition: Competition | null;
  /** 大会に足す選考の対象（男子・女子）。足さないときは null */
  addGender: 'male' | 'female' | null;
  directory: DirectoryEntry[];
  /** ほかの選考の大会（同じ大会を選べるように） */
  others: Tournament[];
  today: string;
  onDone: () => Promise<unknown>;
  onCancel: () => void;
}) {
  /** 男子・女子の選考で、大会に共通の項目を写す元（大会の中の、ほかの選考） */
  const template = competition?.selections.find((entry) => entry.id !== current?.id) ?? null;
  const membersOf = (gender: Selection['gender']): Selection['members'] =>
    directory
      .filter(
        (person) => person.status === 'active' && (gender === 'both' || person.gender === gender),
      )
      .map((person) => ({
        memberId: person.id,
        name: person.name,
        gender: person.gender,
        reason: null,
        hasReason: false,
        selected: false,
      }));
  const makeInitial = (): Selection => {
    if (current) return current;
    const gender = addGender ?? 'male';
    return {
      id: '',
      groupId: competition?.id ?? crypto.randomUUID(),
      groupName: competition?.name ?? '',
      name: '',
      gender,
      from: template?.from ?? today,
      to: template?.to ?? today,
      countShots: template?.countShots ?? DEFAULT_SELECTION_SHOTS,
      requiredShots: template?.requiredShots ?? DEFAULT_SELECTION_SHOTS,
      places: template?.places ?? DEFAULT_SELECTION_PLACES,
      includeCompleted: template?.includeCompleted ?? false,
      supplementUntil: template?.supplementUntil ?? today,
      memo: '',
      tournaments: template?.tournaments ?? [],
      trainingFrom: template?.trainingFrom ?? null,
      starters: null,
      announceOn: template?.announceOn ?? null,
      members: membersOf(gender),
    };
  };
  const [value, setValue] = useState<Selection>(makeInitial);
  /** 新しい大会を作るときの対象。男女なら、男子と女子の選考を一度に作る */
  const [scope, setScope] = useState<CompetitionScope>('both');
  const creatingCompetition = current === null && competition === null;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  /** 今までの設定（期間・規定本数・下限本数・補充の期限など）。作るときは開いておく */
  const [basicOpen, setBasicOpen] = useState(current === null);
  const set = (next: Partial<Selection>) => setValue((previous) => ({ ...previous, ...next }));
  const toggleMember = (person: DirectoryEntry) => {
    setValue((previous) => ({
      ...previous,
      members: previous.members.some((member) => member.memberId === person.id)
        ? previous.members.filter((member) => member.memberId !== person.id)
        : [
            ...previous.members,
            {
              memberId: person.id,
              name: person.name,
              gender: person.gender,
              reason: null,
              hasReason: false,
              selected: false,
            },
          ],
    }));
  };
  /** 男子・女子の選考が2つある大会では、選考の名前に対象をつける */
  const paired = (creatingCompetition && scope === 'both') || template !== null;
  const nameFor = (gender: Selection['gender']) =>
    paired && gender !== 'both'
      ? `${value.groupName.trim()}（${genderLabel(gender)}）`
      : value.groupName.trim();
  const saveOne = async (selection: Selection, baseRevision: number | null) => {
    const reply = await callAction<{ conflict: boolean }>('selection-save', {
      selection,
      baseRevision,
    });
    forgetSelections();
    return !reply.conflict;
  };
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const first: Selection = { ...value, name: nameFor(value.gender) };
      const saved = await saveOne(first, current?.revision ?? null);
      if (!saved) {
        setError('ほかの人が先に保存しました。読み直してください。');
        return;
      }
      if (creatingCompetition && scope === 'both') {
        // 女子の選考にも、大会と期間・本数の設定を写す。人数・スタメンは、あとで別々に決める
        await saveOne(
          {
            ...first,
            id: '',
            gender: 'female',
            name: nameFor('female'),
            members: membersOf('female'),
          },
          null,
        );
      }
      await onDone();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="club-selection-form">
      <h3>
        {current
          ? `${genderLabel(current.gender)}の選考を変更`
          : addGender
            ? `${genderLabel(addGender)}の選考を足す`
            : '大会を作る'}
      </h3>
      <label>
        大会の名前
        <input
          value={value.groupName}
          maxLength={30}
          onChange={(event) => set({ groupName: event.target.value })}
        />
      </label>
      {creatingCompetition ? (
        <div className="club-selection-field">
          <span>対象</span>
          <ChoiceRow
            label="大会の対象"
            options={COMPETITION_SCOPE_LABELS}
            value={scope}
            onChange={(next) => {
              setScope(next);
              const gender = next === 'female' ? 'female' : 'male';
              setValue((previous) => ({ ...previous, gender, members: membersOf(gender) }));
            }}
          />
          {scope === 'both' && (
            <small>
              男子と女子の選考を一度に作ります。日程と期間は共通で、順位・メンバーの人数・スタメンは、男子と女子で別々に決めます。
            </small>
          )}
        </div>
      ) : (
        <p className="selection-hint">対象：{genderLabel(value.gender)}</p>
      )}
      <TrainingFields
        value={value}
        set={set}
        others={others}
        today={today}
        savedAnnounceOn={current?.announceOn ?? null}
      />
      <button
        type="button"
        className="secondary selection-basic-toggle"
        aria-expanded={basicOpen}
        onClick={() => setBasicOpen(!basicOpen)}
      >
        <span>期間・規定本数・下限本数・補充の期限</span>
        <span>{basicOpen ? '閉じる ‹' : '今までの設定 ›'}</span>
      </button>
      <Collapse open={basicOpen}>
        <div className="selection-basic">
          <div className="club-form-grid club-date-range">
            <label>
              開始日
              <input
                type="date"
                value={value.from}
                onChange={(event) => set({ from: event.target.value })}
              />
            </label>
            <label>
              終了日
              <input
                type="date"
                value={value.to}
                onChange={(event) =>
                  set({
                    to: event.target.value,
                    supplementUntil:
                      value.supplementUntil < event.target.value
                        ? event.target.value
                        : value.supplementUntil,
                  })
                }
              />
            </label>
          </div>
          <label>
            規定本数
            <IntegerInput value={value.countShots} onChange={(countShots) => set({ countShots })} />
          </label>
          <label>
            下限本数
            <IntegerInput
              value={value.requiredShots}
              onChange={(requiredShots) => set({ requiredShots })}
            />
          </label>
          <label>
            補充の期限
            <input
              type="date"
              value={value.supplementUntil}
              onChange={(event) => set({ supplementUntil: event.target.value })}
            />
          </label>
          <div className="club-selection-field">
            <span>規定本数に届いた人の立ち</span>
            <ChoiceRow
              label="規定本数に届いた人の立ち"
              options={{ no: '立ちに入れない', yes: '入れる' }}
              value={value.includeCompleted ? 'yes' : 'no'}
              onChange={(next) => set({ includeCompleted: next === 'yes' })}
            />
          </div>
          <label>
            メモ
            <textarea value={value.memo} onChange={(event) => set({ memo: event.target.value })} />
          </label>
        </div>
      </Collapse>
      <fieldset>
        <legend>対象者</legend>
        <div className="club-member-checks">
          {directory
            .filter((person) => value.gender === 'both' || person.gender === value.gender)
            .map((person) => (
              <label key={person.id}>
                <input
                  type="checkbox"
                  checked={value.members.some((member) => member.memberId === person.id)}
                  onChange={() => toggleMember(person)}
                />
                {person.name}
                {person.status === 'retired' && <small>引退</small>}
              </label>
            ))}
        </div>
      </fieldset>
      <p className="form-error" role="alert">
        {error}
      </p>
      <div className="club-form-actions">
        <button type="button" className="secondary" disabled={saving} onClick={onCancel}>
          戻る
        </button>
        <button type="button" disabled={saving} onClick={() => void save()}>
          保存する
        </button>
      </div>
    </section>
  );
}
