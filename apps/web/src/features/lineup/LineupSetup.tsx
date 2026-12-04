import {
  GROUP_SIZES,
  LINEUP_FORMAT_LABELS,
  type GroupSize,
  type LineupFormat,
  type Participant,
} from '@kyudo/core';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { CANDIDATE_LABELS, CANDIDATE_MODES, type CandidateMode } from './candidates.ts';

const SIZE_LABELS = Object.fromEntries(GROUP_SIZES.map((size) => [String(size), `${size}人まで`]));

/** 並べる前の手順。だれを並べるか、どう並べるかを決めて、自動で並べる */
export function LineupSetup({
  participants,
  mode,
  onMode,
  counts,
  selectionActive,
  manualIds,
  onManual,
  format,
  onFormat,
  groupSize,
  onGroupSize,
  showSize,
  total,
  groupCount,
  rearrange,
  onArrange,
}: {
  /** 今日の参加者（手で選ぶ一覧に使う） */
  participants: readonly Participant[];
  mode: CandidateMode;
  onMode: (mode: CandidateMode) => void;
  /** 選び方ごとの、並べる人数 */
  counts: Record<CandidateMode, number>;
  selectionActive: boolean;
  manualIds: ReadonlySet<string>;
  onManual: (ids: ReadonlySet<string>) => void;
  format: LineupFormat;
  onFormat: (format: LineupFormat) => void;
  groupSize: GroupSize;
  onGroupSize: (size: GroupSize) => void;
  /** 1立ちの人数を選べるか（立ちのとき） */
  showSize: boolean;
  /** いま選んでいる人数 */
  total: number;
  /** 自動で並べたときの立ちの数（立ちのときだけ出す） */
  groupCount: number;
  /** すでに板がある。並べ直すときは確認する */
  rearrange: boolean;
  onArrange: () => void;
}) {
  const needsSelection = (candidate: CandidateMode) =>
    (candidate === 'pending' || candidate === 'selection') && !selectionActive;

  return (
    <div className="lineup-setup">
      <section className="lineup-card" aria-label="だれを並べる？">
        <h3>
          <span className="lineup-step-mark">1</span>だれを並べる？
        </h3>
        <div className="lineup-choices" role="radiogroup" aria-label="並べる人">
          {CANDIDATE_MODES.map((candidate) => (
            <button
              key={candidate}
              type="button"
              role="radio"
              aria-checked={mode === candidate}
              disabled={needsSelection(candidate)}
              onClick={() => onMode(candidate)}
            >
              <span>{CANDIDATE_LABELS[candidate]}</span>
              <small>
                {candidate === 'manual' ? `${counts[candidate]}人 ›` : `${counts[candidate]}人`}
              </small>
            </button>
          ))}
        </div>
        {!selectionActive && (
          <p className="lineup-note">選考の期間外なので、選考の2つは選べません</p>
        )}
        {mode === 'manual' && (
          <div className="lineup-manual">
            {participants
              .filter((entry) => entry.status !== 'absent')
              .map((entry) => (
                <label key={entry.person.id}>
                  <input
                    type="checkbox"
                    checked={manualIds.has(entry.person.id)}
                    onChange={(event) => {
                      const next = new Set(manualIds);
                      if (event.target.checked) next.add(entry.person.id);
                      else next.delete(entry.person.id);
                      onManual(next);
                    }}
                  />
                  {entry.person.name}
                </label>
              ))}
          </div>
        )}
      </section>
      <section className="lineup-card" aria-label="どう並べる？">
        <h3>
          <span className="lineup-step-mark">2</span>どう並べる？
        </h3>
        <ChoiceRow
          label="並べ方"
          options={LINEUP_FORMAT_LABELS}
          value={format}
          onChange={onFormat}
        />
        {showSize && (
          <>
            <p className="lineup-label">1立ちの人数</p>
            <ChoiceRow
              label="1立ちの人数"
              options={SIZE_LABELS}
              value={String(groupSize)}
              onChange={(value) => onGroupSize(Number(value) as GroupSize)}
            />
          </>
        )}
        {format === 'groups' && (
          <p className="lineup-result">
            → {total}人で <strong>{groupCount}立ち</strong> になります
          </p>
        )}
      </section>
      {rearrange ? (
        <ConfirmButton label="自動で並べ直す" className="lineup-arrange" onConfirm={onArrange} />
      ) : (
        <button type="button" className="lineup-arrange" onClick={onArrange}>
          {total}人を自動で並べる
        </button>
      )}
    </div>
  );
}
