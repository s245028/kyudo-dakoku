import {
  listParticipants,
  PART_LABELS,
  PARTS,
  type Part,
  type Participant,
  squadPartOf,
  toInstant,
  practiceParts,
  eventOn,
  weekdayOf,
  selectionResults,
  inTrainingPeriod,
  isAnnounced,
  mergeRosters,
  trainingRoster,
  SQUAD_SCOPE_LABELS,
  toPracticeDate,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadLineupDay } from '../../lib/lineupQueries.ts';
import { loadEvents } from '../../lib/queries.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { LineupDay, type SquadPlan } from './LineupDay.tsx';
import { LineupHelp } from './LineupHelp.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { loadClubRounds, loadSelections } from '../../lib/clubTachiQueries.ts';

const SATURDAY = 6;
/** 使い方を見たことを、端末に残す名前 */
const HELP_SEEN_KEY = 'kyudo:lineup-help-seen';

function helpSeen(): boolean {
  try {
    return localStorage.getItem(HELP_SEEN_KEY) !== null;
  } catch {
    return true;
  }
}

/** 今日の参加者の確認と、立ち順づくり */
export function LineupSection({ startOnSquad = false }: { startOnSquad?: boolean }) {
  const load = useCallback(async () => {
    const day = await loadLineupDay();
    const stored = await loadSelections();
    const selections = stored.filter(
      (selection) => selection.from <= day.date && day.date <= selection.to,
    );
    // 強練の期間中の選考。登録メンバー（スタメンと控え）を、選考の結果から決める
    const trainings = stored.filter((selection) => inTrainingPeriod(selection, day.date));
    const firstDate = [...selections, ...trainings].map((selection) => selection.from).sort()[0];
    const rounds = firstDate ? await loadClubRounds(firstDate, day.date) : [];
    const rosters = mergeRosters(
      trainings.map((selection) =>
        trainingRoster(selection, selectionResults(selection, rounds, day.date)),
      ),
    );
    const all = new Set(
      selections.flatMap((selection) => selection.members.map((member) => member.memberId)),
    );
    // その人の選考の設定で判断する。数え終わった人は、「数え終わった人を立ちに入れる」選考の人だけ残す
    const pending = new Set(
      selections.flatMap((selection) =>
        selectionResults(selection, rounds, day.date)
          .filter((result) => result.remainingShots > 0 || selection.includeCompleted)
          .map((result) => result.member.memberId),
      ),
    );
    const progress = new Map(
      selections.flatMap((selection) =>
        selectionResults(selection, rounds, day.date).map(
          (result) =>
            [result.member.memberId, `選考 ${result.shots}/${selection.countShots}`] as const,
        ),
      ),
    );
    return {
      ...day,
      selectionAll: all,
      selectionPending: pending,
      selectionActive: selections.length > 0,
      selectionCompleted: new Set([...all].filter((id) => !pending.has(id))),
      selectionProgress: progress,
      trainingActive: trainings.length > 0,
      // メンバーを発表した日になったか。それまで、強練の立ち順は公開できない
      trainingAnnounced: trainings.some((selection) => isAnnounced(selection, day.date)),
      rosters,
    };
  }, []);
  const { data, error, reload } = useRemote(load);
  // 「強練の立ち順」から開いたとき、今日に強練がなければ、次の強練の日を知らせる
  const nextSquad = useRemote(
    useCallback(async () => {
      if (!startOnSquad) return null;
      const today = toPracticeDate(new Date());
      const events = await loadEvents(today);
      return events.find((stored) => stored.event.squad && stored.date > today) ?? null;
    }, [startOnSquad]),
  ).data;
  // 初めて開いたときだけ、使い方を自動で出す（端末ごと）
  const [helpOpen, setHelpOpen] = useState(() => !helpSeen());
  useEffect(() => {
    try {
      localStorage.setItem(HELP_SEEN_KEY, '1');
    } catch {
      // 端末に残せなくても、使い方は使える
    }
  }, []);

  // 打刻があったときと、アプリに戻ったときに読み直す（ほかの人の保存にも気づける）
  const changes = useChanges('presence');
  const selectionChanges = useChanges('club-tachi');
  useEffect(() => {
    if (changes > 0) void reload();
  }, [changes, reload]);
  useEffect(() => {
    if (selectionChanges > 0) void reload();
  }, [selectionChanges, reload]);

  const participants = data ? listParticipants(data) : [];
  const scheduled = data ? practiceParts(data.date, data.rules, data.exceptions) : [];
  const parts = PARTS.filter(
    (part) =>
      scheduled.includes(part) ||
      participants.some((entry) => entry.part === part) ||
      data?.lineups.some((lineup) => lineup.part === part),
  );
  /** 今日の強練（団体メンバーだけ）。団体メンバーを、立ち順に並べる人として扱う */
  const squads: SquadPlan[] = (data?.squads ?? []).flatMap((squadToday): SquadPlan[] => {
    if (!data) return [];
    return [
      {
        part: squadPartOf(squadToday.event.squad),
        event: squadToday.event,
        pool: squadToday.members.flatMap((id): Participant[] => {
          const person = data.members.find((member) => member.id === id);
          if (!person) return [];
          return [
            {
              person,
              part: 'whole',
              status: squadToday.absent.includes(id) ? 'absent' : 'expected',
              pending: false,
              inRoom: false,
              // 強練は出欠の判定がないので、集合時間を過ぎても「道場にいない」にはしない
              startsAt: toInstant(data.date, squadToday.event.startTime ?? '00:00'),
              gatherAt: toInstant(data.date, '23:59'),
            },
          ];
        }),
      },
    ];
  });
  const joiningIn = (part: Part) =>
    participants.filter((entry) => entry.part === part && entry.status !== 'absent').length;
  const twoParts = parts.length === 2 && parts[0] === 'first' && parts[1] === 'second';
  return (
    <div className="lineup-page" data-wide={twoParts}>
      <div className="lineup-head">
        <h2>
          立ち順
          <small>
            {data ? dateWithWeekday(data.date) : '今日'}
            {parts.length > 0 &&
              `（${parts.map((part) => `${PART_LABELS[part]}${joiningIn(part)}人`).join('・')}）`}
          </small>
        </h2>
        <button
          type="button"
          className="lineup-icon-button"
          aria-label="読み直す"
          onClick={() => void reload()}
        >
          <span aria-hidden="true">↻</span>
        </button>
        <button
          type="button"
          className="lineup-icon-button"
          aria-label="使い方"
          onClick={() => setHelpOpen(true)}
        >
          <span aria-hidden="true">？</span>
        </button>
      </div>
      <p className="form-error" role="alert">
        {error}
      </p>
      {!data && !error && <Skeleton shape="blocks" />}
      {data && startOnSquad && squads.length === 0 && (
        <p className="empty" role="status">
          今日は強練がありません。
          {nextSquad
            ? `次の強練：${dateWithWeekday(nextSquad.date)} ${SQUAD_SCOPE_LABELS[nextSquad.event.squad!]}強練（その日に、立ち順を作れます）`
            : '足した強練は、「強練の予定」から見られます。'}
        </p>
      )}
      {data && parts.length === 0 && <p className="empty">今日は練習日ではありません</p>}
      {data && parts.length > 0 && (
        <LineupDay
          date={data.date}
          parts={[...parts, ...squads.map((entry) => entry.part)]}
          startOnSquad={startOnSquad}
          squads={squads}
          participants={participants}
          members={data.members}
          selectionAll={data.selectionAll}
          selectionPending={data.selectionPending}
          selectionCompleted={data.selectionCompleted}
          selectionProgress={data.selectionProgress}
          selectionActive={data.selectionActive}
          trainingActive={data.trainingActive}
          trainingAnnounced={data.trainingAnnounced}
          rosters={data.rosters}
          lineups={data.lineups}
          // 土曜と行事の日は立ち、ほかは的割りから始める
          defaultFormat={
            weekdayOf(data.date) === SATURDAY || eventOn(data.date, data.exceptions)
              ? 'groups'
              : 'targets'
          }
          onSaved={reload}
        />
      )}
      <LineupHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
