import {
  isAnnounced,
  MAX_EXTRA_MEMBERS,
  shortDate,
  tournamentsOn,
  WEEKDAY_LABELS,
  weekdayOf,
  type Selection,
  type Tournament,
} from '@kyudo/core';
import { useCallback, useState } from 'react';
import { MemberPicker, type PickerMember } from '../../components/MemberPicker.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { loadDirectory, loadRules } from '../../lib/queries.ts';
import { useAction } from '../../lib/useAction.ts';
import { useRemote } from '../../lib/useRemote.ts';
import type { ClubPracticeValue } from './ClubPracticeChoice.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  groupId: string;
  tournament: Tournament;
  /** 見られる選考（登録メンバーの名前は、選考を扱う人にだけ届く） */
  selections: readonly Selection[];
  today: string;
  /** 決めたあと、予定を読み直す */
  onSaved: () => Promise<unknown> | void;
};

const GENDER_NAMES = { male: '男子', female: '女子' } as const;

/**
 * 大会の日の出欠を決める画面。大会に出る人（登録メンバーと、手で足した付き添い・応援）は、その日の出欠が「対象外」
 * （公欠と同じ。罰・通知なし）。大会に出ない人は、大会ごとに「部活あり（いつもの曜日の時間で判定）／部活なし」を決める。
 * 何日もある大会は、全部の日に同じ扱い
 */
export function TournamentDaySheet(props: Props) {
  const { open, onClose, groupId, tournament, selections, today, onSaved } = props;
  const action = useAction();
  const group = selections.filter((selection) => selection.groupId === groupId);
  const announced = group.some((selection) => isAnnounced(selection, today));
  const directory = useRemote(useCallback(() => loadDirectory(), []));
  const rules = useRemote(useCallback(() => loadRules(), []));
  const nameOf = (id: string) => directory.data?.find((entry) => entry.id === id)?.name ?? '部員';

  const [club, setClub] = useState<ClubPracticeValue | null>(
    tournament.clubPractice === true ? 'on' : tournament.clubPractice === false ? 'off' : null,
  );
  const [extras, setExtras] = useState<string[]>([...(tournament.extraMemberIds ?? [])]);
  const [adding, setAdding] = useState(false);
  const [candidate, setCandidate] = useState<PickerMember | null>(null);

  const registered = (['male', 'female'] as const).map((gender) => ({
    gender,
    names: group
      .filter((selection) => selection.gender === gender || selection.gender === 'both')
      .flatMap((selection) => selection.members)
      .filter((member) => member.selected && member.gender === gender)
      .map((member) => member.name),
  }));
  const hasRegistered = registered.some((entry) => entry.names.length > 0);

  // いつもの曜日の時間（その曜日の、いちばん早い集合）
  const weekday = weekdayOf(tournament.from);
  const usual = (rules.data ?? [])
    .filter((rule) => rule.weekday === weekday && rule.condition === 'all')
    .map((rule) => rule.deadline)
    .sort()[0];
  const period =
    tournament.from === tournament.to
      ? shortDate(tournament.from)
      : `${shortDate(tournament.from)}〜${shortDate(tournament.to)}`;

  const pickable: PickerMember[] = (directory.data ?? [])
    .filter((entry) => !extras.includes(entry.id) && entry.status !== 'graduated')
    .map((entry) => ({ id: entry.id, name: entry.name, grade: entry.grade }));

  async function save() {
    if (!club) return;
    const ok = await action.run(
      'tournament-day-save',
      { groupId, from: tournament.from, clubPractice: club, extraMemberIds: extras },
      onSaved,
    );
    if (ok) onClose();
  }

  return (
    <Sheet open={open} label="大会の日の出欠" onClose={onClose}>
      <div className="tournament-day">
        <h2 className="sheet-title">{tournament.name}</h2>
        <p className="sub">
          {period}・選考で入れた大会
          {tournament.from !== tournament.to && '（全部の日に同じ扱い）'}
        </p>

        <section className="tournament-day-block">
          <h3>大会に出る人</h3>
          {announced ? (
            hasRegistered ? (
              registered
                .filter((entry) => entry.names.length > 0)
                .map((entry) => (
                  <p key={entry.gender} className="tournament-day-names">
                    <small>{GENDER_NAMES[entry.gender]}の登録メンバー</small>
                    {entry.names.map((name) => (
                      <span key={name} className="tournament-day-chip">
                        {name}
                      </span>
                    ))}
                  </p>
                ))
            ) : (
              <p className="sub">登録メンバーは、選考を扱う人の画面で見られます。</p>
            )
          ) : (
            <p className="sub">メンバー発表のあとで、出る人が対象外になります。</p>
          )}
          <p className="tournament-day-names">
            <small>付き添い・応援（手で足した人）</small>
            {extras.length === 0 && <span className="sub">いません</span>}
            {extras.map((id) => (
              <span key={id} className="tournament-day-chip">
                {nameOf(id)}
                <button
                  type="button"
                  aria-label={`${nameOf(id)}を外す`}
                  onClick={() => setExtras(extras.filter((entry) => entry !== id))}
                >
                  ✕
                </button>
              </span>
            ))}
          </p>
          {extras.length < MAX_EXTRA_MEMBERS && (
            <button type="button" className="add-button small" onClick={() => setAdding(true)}>
              付き添い・応援
            </button>
          )}
          <p className="sub">出欠は「対象外」（公欠と同じ。罰・通知なし）</p>
        </section>

        <section className="tournament-day-block">
          <h3>出ない人（ほかの部員）</h3>
          <div className="club-practice-choices" role="radiogroup" aria-label="出ない人の部活">
            <button
              type="button"
              role="radio"
              aria-checked={club === 'on'}
              className={club === 'on' ? 'club-practice-card is-picked' : 'club-practice-card'}
              onClick={() => setClub('on')}
            >
              <span className="club-practice-head">
                <strong>部活あり</strong>
              </span>
              <span className="club-practice-hint">
                {usual
                  ? `いつもの${WEEKDAY_LABELS[weekday]}曜の時間（集合 ${usual}）で判定`
                  : `${WEEKDAY_LABELS[weekday]}曜は練習の時間がありません（部活ありを選んでも、練習なしになります）`}
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={club === 'off'}
              className={club === 'off' ? 'club-practice-card is-picked' : 'club-practice-card'}
              onClick={() => setClub('off')}
            >
              <span className="club-practice-head">
                <strong>部活なし</strong>
              </span>
              <span className="club-practice-hint">この日は練習なし（判定・罰・通知なし）</span>
            </button>
          </div>
          {club !== null && (
            <div className="club-practice-effects" role="note">
              <strong>出ない人は、こうなります</strong>
              <ul>
                {(
                  ['出欠の判定', '自動の罰', '欠席・遅刻の連絡', '遅刻前の通知', '立ち順'] as const
                ).map((effect) => (
                  <li key={effect} className={club === 'off' ? 'is-off' : undefined}>
                    {effect}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <p className="form-error" role="alert">
          {action.error}
        </p>
        <button
          type="button"
          disabled={action.sending || club === null}
          onClick={() => void save()}
        >
          決める
        </button>
      </div>

      <Sheet open={adding} label="付き添い・応援を足す" onClose={() => setAdding(false)}>
        <div className="tournament-day">
          <h2 className="sheet-title">付き添い・応援を足す</h2>
          <MemberPicker label="部員" members={pickable} onChoose={setCandidate} />
          <button
            type="button"
            disabled={candidate === null}
            onClick={() => {
              if (candidate) setExtras([...extras, candidate.id]);
              setCandidate(null);
              setAdding(false);
            }}
          >
            足す
          </button>
        </div>
      </Sheet>
    </Sheet>
  );
}

/** その日の大会ごとの、「大会の日の出欠を決める ›」。未決の大会には「未決」の札を付ける。予定を直せる人だけに出す */
export function TournamentDayLinks({
  date,
  selections,
  today,
  onSaved,
}: {
  date: string;
  selections: readonly Selection[];
  today: string;
  onSaved: () => Promise<unknown> | void;
}) {
  const found = tournamentsOn(selections, date);
  const [opened, setOpened] = useState<string | null>(null);
  if (found.length === 0) return null;
  return (
    <>
      {found.map(({ groupId, tournament }) => {
        const key = `${groupId}|${tournament.from}`;
        return (
          <div key={key} className="tournament-day-link">
            <button type="button" className="day-edit-link" onClick={() => setOpened(key)}>
              「{tournament.name}」の出欠を決める ›
            </button>
            {(tournament.clubPractice ?? null) === null && (
              <span className="tournament-day-undecided">未決</span>
            )}
            {opened === key && (
              <TournamentDaySheet
                open
                onClose={() => setOpened(null)}
                groupId={groupId}
                tournament={tournament}
                selections={selections}
                today={today}
                onSaved={onSaved}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
