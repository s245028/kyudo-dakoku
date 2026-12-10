import {
  addDays,
  isSupplementRound,
  supplementPeople,
  SUPPLEMENT_TACHI_BASE,
  withPositions,
  type ClubRound,
  type SupplementPerson,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import type { StoredClubRound, StoredSelection } from '../../lib/clubTachiQueries.ts';
import { dateWithWeekday } from '../../lib/format.ts';
import type { DirectoryEntry } from '../../lib/queries.ts';
import { RoundEditor } from './RoundEditor.tsx';
import { blankArcher, draftKey } from './roundSupport.ts';
import type { SelectionMark } from './RoundTable.tsx';

const genderLabel = (gender: StoredSelection['gender']) =>
  gender === 'male' ? '男子' : gender === 'female' ? '女子' : '男女とも';

/** 補充の立ちの番号。保存した立ちと、これから入れる立ち */
type Card = { tachi: number; saved: StoredClubRound | null };

/**
 * 補充を入れる画面。日付を選び、補充する人にチェックを付けて、立ちの記録と同じ表に入れる。
 * 1回ずつ自動で保存し、選考の順位にはすぐ入る
 */
export function SupplementEntry({
  selection,
  today,
  rounds,
  directory,
  reload,
  initialDate,
  initialMemberId,
  onClose,
}: {
  selection: StoredSelection;
  today: string;
  /** 選考の期間から補充の期限までの、部の立ちの記録 */
  rounds: StoredClubRound[];
  directory: DirectoryEntry[];
  reload: () => Promise<unknown>;
  initialDate: string;
  initialMemberId: string | null;
  /** 戻るとき。補充の射が増えた人の id を渡す（順位表で光らせる） */
  onClose: (savedIds: string[]) => void;
}) {
  const firstDate = addDays(selection.to, 1);
  const lastDate = today < selection.supplementUntil ? today : selection.supplementUntil;
  const memberIds = useMemo(
    () => new Set(selection.members.map((member) => member.memberId)),
    [selection.members],
  );
  /** その日に保存した、この選考の人が入っている補充の立ち */
  const savedOn = (day: string) =>
    rounds.filter(
      (round) =>
        round.date === day &&
        isSupplementRound(round) &&
        round.archers.some((archer) => archer.memberId && memberIds.has(archer.memberId)),
    );
  const savedIdsOn = (day: string) => [
    ...new Set(
      savedOn(day).flatMap((round) =>
        round.archers.flatMap((archer) => (archer.memberId ? [archer.memberId] : [])),
      ),
    ),
  ];
  const [date, setDate] = useState(initialDate);
  const [checked, setChecked] = useState<string[]>(() => [
    ...new Set([...savedIdsOn(initialDate), ...(initialMemberId ? [initialMemberId] : [])]),
  ]);
  /** 表を何回ぶん出すか。保存した回より少なくしない */
  const [wanted, setWanted] = useState(1);

  const people = useMemo(
    () => supplementPeople(selection, rounds, date),
    [selection, rounds, date],
  );
  const eligibleIds = new Set(people.map((person) => person.member.memberId));
  const present = checked.filter((id) => eligibleIds.has(id));

  const saved = savedOn(date);
  const usedTachis = new Set(
    rounds.filter((round) => round.date === date && isSupplementRound(round)).map((r) => r.tachi),
  );
  const savedTachis = [...new Set(saved.map((round) => round.tachi))].sort((a, b) => a - b);
  const cardCount = Math.max(wanted, savedTachis.length);
  const cards: Card[] = savedTachis.map((tachi) => ({
    tachi,
    saved: saved.find((round) => round.tachi === tachi && round.round === 1) ?? null,
  }));
  for (let next = SUPPLEMENT_TACHI_BASE; cards.length < cardCount; next += 1) {
    if (!usedTachis.has(next) && !cards.some((card) => card.tachi === next)) {
      cards.push({ tachi: next, saved: null });
    }
  }

  const clearDrafts = () => {
    for (const card of cards) {
      if (card.saved) continue;
      try {
        const key = draftKey(date, 'whole', card.tachi, 1);
        localStorage.removeItem(key);
        localStorage.removeItem(`${key}:pending`);
      } catch {
        // 端末に保存できなくても、画面は動かす
      }
    }
  };
  const changeDate = (next: string) => {
    clearDrafts();
    setDate(next);
    setWanted(1);
    setChecked(savedIdsOn(next));
  };
  const toggle = (id: string) => {
    clearDrafts();
    setChecked((before) =>
      before.includes(id) ? before.filter((entry) => entry !== id) : [...before, id],
    );
  };

  const remainingLabel = (person: SupplementPerson) =>
    person.before < selection.requiredShots
      ? `あと${selection.requiredShots - person.before}射`
      : `あと${selection.countShots - person.before}射`;
  const marks = new Map<string, SelectionMark>(
    people.map((person) => [
      person.member.memberId,
      { label: remainingLabel(person), finished: false },
    ]),
  );
  const changes = people.filter(
    (person) => present.includes(person.member.memberId) || person.after > person.before,
  );
  const close = () =>
    onClose(
      people
        .filter((person) => person.after > person.before)
        .map((person) => person.member.memberId),
    );

  return (
    <>
      <div className="slide-bar">
        <button type="button" className="slide-back" onClick={close}>
          ‹ 選考
        </button>
        <h1>補充を入れる</h1>
      </div>
      <div className="slide-body">
        <div className="slide-inner supplement-entry">
          <p className="supplement-entry-head">
            <strong>{selection.name}</strong>（{genderLabel(selection.gender)}）・補充の期限{' '}
            {dateWithWeekday(selection.supplementUntil)}
          </p>
          <div className="date-pager">
            <button
              type="button"
              aria-label="前の日"
              disabled={date <= firstDate}
              onClick={() => changeDate(addDays(date, -1))}
            >
              ‹
            </button>
            <strong>{dateWithWeekday(date)}</strong>
            <button
              type="button"
              aria-label="次の日"
              disabled={date >= lastDate}
              onClick={() => changeDate(addDays(date, 1))}
            >
              ›
            </button>
          </div>
          <h2 className="supplement-entry-label">補充する人</h2>
          {people.length > 0 ? (
            <div className="supplement-chips">
              {people.map((person) => {
                const id = person.member.memberId;
                return (
                  <label
                    key={id}
                    className="supplement-chip"
                    data-checked={present.includes(id) ? 'true' : 'false'}
                  >
                    <input
                      type="checkbox"
                      checked={present.includes(id)}
                      onChange={() => toggle(id)}
                    />
                    {person.member.name}
                    <small>{remainingLabel(person)}</small>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="empty">この日に補充できる人はいません</p>
          )}
          {cards.map((card, index) => {
            const slot = draftKey(date, 'whole', card.tachi, 1);
            if (!card.saved && present.length === 0) {
              return (
                <p key={slot} className="empty">
                  補充する人を選ぶと、表が出ます
                </p>
              );
            }
            const record: ClubRound = card.saved ?? {
              date,
              part: 'whole',
              tachi: card.tachi,
              round: 1,
              supplemental: true,
              archers: withPositions(
                present.flatMap((id) => {
                  const person = directory.find((entry) => entry.id === id);
                  return person ? [blankArcher(person, '')] : [];
                }),
              ),
            };
            const pickable = directory.filter(
              (person) =>
                eligibleIds.has(person.id) ||
                record.archers.some((archer) => archer.memberId === person.id),
            );
            return (
              <RoundEditor
                // 保存していない表は、チェックした人が変わったら作り直す
                key={card.saved ? slot : `${slot}:${present.join(',')}`}
                record={record}
                directory={directory}
                pickable={pickable}
                marks={marks}
                reload={reload}
                title={`${index + 1}回目`}
                removable={index === cards.length - 1}
                onRemoved={() => setWanted(Math.max(1, cards.length - 1))}
              />
            );
          })}
          {people.length > 0 && (
            <button
              type="button"
              className="add-button supplement-add"
              onClick={() => setWanted(cards.length + 1)}
            >
              {cards.length + 1}回目を足す
            </button>
          )}
          {changes.length > 0 && (
            <section className="supplement-result" aria-label="この補充で">
              <h3>この補充で</h3>
              <ul>
                {changes.map((person) => {
                  const reaches = person.after >= selection.requiredShots;
                  return (
                    <li key={person.member.memberId}>
                      <span>{person.member.name}</span>
                      <span>
                        {person.before} → <b>{person.after}射</b>
                        {reaches ? (
                          <strong className="supplement-ok">✓ 下限本数に届きます</strong>
                        ) : (
                          `（下限まであと${selection.requiredShots - person.after}射）`
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <p className="hint">
            記録は1回ずつ自動で保存され、選考の順位にすぐ入ります。キーボードの○×（F・D
            など）も普段の立ちと同じです。
          </p>
        </div>
      </div>
    </>
  );
}
