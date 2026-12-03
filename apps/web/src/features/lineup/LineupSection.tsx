import {
  listParticipants,
  PART_LABELS,
  PARTS,
  practiceParts,
  eventOn,
  weekdayOf,
  selectionResults,
  type Part,
} from '@kyudo/core';
import { useCallback, useEffect, useState } from 'react';
import { dateWithWeekday } from '../../lib/format.ts';
import { loadLineupDay } from '../../lib/lineupQueries.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { LineupEditor } from './LineupEditor.tsx';
import { ParticipantSummary } from './ParticipantSummary.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { loadClubRounds, loadSelections } from '../../lib/clubTachiQueries.ts';

const SATURDAY = 6;

/** 今日の参加者の確認と、立ち順づくり */
export function LineupSection() {
  const load = useCallback(async () => {
    const day = await loadLineupDay();
    const selections = (await loadSelections()).filter(
      (selection) => selection.from <= day.date && day.date <= selection.to,
    );
    const rounds = selections.length
      ? await loadClubRounds(selections.map((selection) => selection.from).sort()[0]!, day.date)
      : [];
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
    };
  }, []);
  const { data, error, reload } = useRemote(load);
  const [chosen, setChosen] = useState<Part | null>(null);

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
  const joiningIn = (part: Part) =>
    participants.filter((entry) => entry.part === part && entry.status !== 'absent').length;
  const current = chosen && parts.includes(chosen) ? chosen : parts[0];

  return (
    <>
      <div className="toolbar">
        <button type="button" className="small secondary" onClick={() => void reload()}>
          読み直す
        </button>
      </div>
      <p className="form-error" role="alert">
        {error}
      </p>
      <h3>{data ? dateWithWeekday(data.date) : '今日'}の参加者</h3>
      {!data && !error && <Skeleton shape="blocks" />}
      {data && parts.length === 0 && <p className="empty">今日は練習日ではありません</p>}
      {parts.length > 1 && (
        <div className="part-menu">
          {parts.map((part) => (
            <button
              key={part}
              type="button"
              className={part === current ? 'small' : 'small secondary'}
              aria-pressed={part === current}
              onClick={() => setChosen(part)}
            >
              {PART_LABELS[part]}（{joiningIn(part)}人）
            </button>
          ))}
        </div>
      )}
      {/* 区分を切り替えても、編集中の内容が残るように隠すだけにする */}
      {data &&
        parts.map((part) => {
          const inPart = participants.filter((entry) => entry.part === part);
          return (
            <div key={part} hidden={part !== current}>
              <ParticipantSummary participants={inPart} />
              <LineupEditor
                date={data.date}
                part={part}
                participants={inPart}
                members={data.members}
                selectionAll={data.selectionAll}
                selectionPending={data.selectionPending}
                selectionCompleted={data.selectionCompleted}
                selectionProgress={data.selectionProgress}
                selectionActive={data.selectionActive}
                saved={data.lineups.find((lineup) => lineup.part === part) ?? null}
                // 土曜と行事の日は立ち、ほかは的割りから始める
                defaultFormat={
                  weekdayOf(data.date) === SATURDAY || eventOn(data.date, data.exceptions)
                    ? 'groups'
                    : 'targets'
                }
                onSaved={reload}
              />
            </div>
          );
        })}
    </>
  );
}
