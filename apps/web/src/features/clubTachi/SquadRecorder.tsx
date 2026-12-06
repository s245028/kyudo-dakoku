import {
  archersFromLineup,
  recordSteps,
  SQUAD_SCOPE_LABELS,
  squadScopeOfPart,
  type ClubRound,
  type SquadPart,
  type TrainingKind,
} from '@kyudo/core';
import { useMemo, useState } from 'react';
import type { PublishedClubLineup, StoredClubRound } from '../../lib/clubTachiQueries.ts';
import type { DirectoryEntry } from '../../lib/queries.ts';
import { RoundEditor } from './RoundEditor.tsx';
import { draftKey, recordingState, roundProgress, type SaveState } from './roundSupport.ts';
import type { SelectionMark } from './RoundTable.tsx';
import { SwapBoard } from './SwapBoard.tsx';

/**
 * 強練（団体メンバーだけ）の記録。今の立ちの記録と同じ表で、記録の順番（スタメン1回目 → 控え1回目 →
 * スタメン2回目 …）に「次へ」で進む。回は何回でも足せる。スタメンと控えの入れ替えは、表の右（スマホは下）
 */
export function SquadRecorder({
  date,
  part,
  label,
  lineup,
  rounds,
  allRounds,
  directory,
  marks,
  reload,
  onStatus,
}: {
  date: string;
  part: SquadPart;
  label: string;
  lineup: PublishedClubLineup | undefined;
  /** この強練の記録 */
  rounds: StoredClubRound[];
  /** 今日の部の立ちの記録すべて（的中の合計に使う） */
  allRounds: StoredClubRound[];
  directory: DirectoryEntry[];
  marks: ReadonlyMap<string, SelectionMark>;
  reload: () => Promise<unknown>;
  onStatus: (key: string, state: SaveState | null) => void;
}) {
  const scope = squadScopeOfPart(part);
  const kind: TrainingKind = lineup?.training ?? scope;
  const groups = lineup?.groups ?? [];
  const names = new Map(directory.map((person) => [person.id, person.name]));
  const savedLast = Math.max(0, ...rounds.map((round) => round.round));
  const [wanted, setWanted] = useState(1);
  const groupCount = Math.max(1, groups.length, ...rounds.map((round) => round.tachi));
  const { startedRound, midRound } = recordingState(rounds, groupCount);
  // 1巡が全部終わったら、次の巡の表を出す（その立ち順を決められるように）
  const nextRound = startedRound > 0 && !midRound ? startedRound + 1 : 1;
  const roundCount = Math.max(wanted, savedLast, nextRound, 1);
  const steps = useMemo(
    () => recordSteps(kind, groupCount, roundCount),
    [kind, groupCount, roundCount],
  );
  const savedOf = (tachi: number, round: number) =>
    rounds.find((entry) => entry.tachi === tachi && entry.round === round);
  const done = (tachi: number, round: number) => {
    const saved = savedOf(tachi, round);
    return saved !== undefined && roundProgress(saved) === 'done';
  };
  // 見ている手順。はじめは、まだ終わっていない最初の手順
  const firstOpen = steps.findIndex((step) => !done(step.tachi, step.round));
  const [chosen, setChosen] = useState<number | null>(null);
  const index = Math.min(
    chosen ?? (firstOpen === -1 ? steps.length - 1 : firstOpen),
    steps.length - 1,
  );
  const step = steps[index]!;
  const [resets, setResets] = useState<Readonly<Record<string, number>>>({});

  const slot = draftKey(date, part, step.tachi, step.round);
  const saved = savedOf(step.tachi, step.round);
  // 保存していない回は、いまの立ち順（入れ替えたあとの並び）から表を作る。並びが変わったら作り直す
  const template: ClubRound = {
    date,
    part,
    tachi: step.tachi,
    round: step.round,
    supplemental: false,
    archers: archersFromLineup(groups[step.tachi - 1] ?? [], names),
  };
  const signature =
    (saved ? 'saved' : template.archers.map((archer) => archer.memberId).join('-')) +
    `:${resets[slot] ?? 0}`;

  if (!lineup) {
    return (
      <p className="empty">{label}の立ち順が公開されていません。立ち順を作って、公開してください</p>
    );
  }
  return (
    <div className="club-squad">
      <div className="club-squad-main">
        <h3 className="club-recorder-title">
          {label}
          <small>{SQUAD_SCOPE_LABELS[scope]}</small>
        </h3>
        <ol className="record-steps" aria-label="記録の順番">
          {steps.map((entry, at) => (
            <li key={`${entry.tachi}:${entry.round}`}>
              <button
                type="button"
                aria-current={at === index ? 'step' : undefined}
                data-done={done(entry.tachi, entry.round)}
                onClick={() => setChosen(at)}
              >
                {entry.label}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="record-step-add"
              onClick={() => setWanted(roundCount + 1)}
            >
              ＋ {roundCount + 1}回目を足す
            </button>
          </li>
        </ol>
        <RoundEditor
          key={`${slot}:${signature}`}
          record={saved ?? template}
          directory={directory}
          marks={marks}
          onStatus={onStatus}
          reload={reload}
          title={step.label}
          removable={step.round === roundCount}
          onRemoved={() => setResets((before) => ({ ...before, [slot]: (before[slot] ?? 0) + 1 }))}
        />
        <div className="record-next">
          <button
            type="button"
            className="secondary"
            disabled={index === 0}
            onClick={() => setChosen(index - 1)}
          >
            ‹ 前へ
          </button>
          <button
            type="button"
            disabled={index >= steps.length - 1}
            onClick={() => setChosen(index + 1)}
          >
            次へ ›
          </button>
        </div>
        {lineup.roster && startedRound > 0 && !midRound && (
          <SwapBoard
            date={date}
            part={part}
            kind={kind}
            groups={groups}
            roster={lineup.roster}
            allRounds={allRounds}
            partRounds={rounds}
            lastRound={startedRound}
            nameOf={(id) => names.get(id) ?? ''}
            reload={reload}
          />
        )}
      </div>
    </div>
  );
}
