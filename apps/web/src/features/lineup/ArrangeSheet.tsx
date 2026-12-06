import {
  GROUP_SIZES,
  LINEUP_FORMAT_LABELS,
  TRAINING_KIND_LABELS,
  type GroupSize,
  type Participant,
} from '@kyudo/core';
import { ChoiceRow } from '../../components/ChoiceRow.tsx';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { CANDIDATE_LABELS, CANDIDATE_MODES, type CandidateMode } from './candidates.ts';
import {
  ARRANGE_TARGET_LABELS,
  ORDER_KINDS,
  ORDER_LABELS,
  REST_ORDER_LABELS,
  TRAINING_SCOPE_LABELS,
  type ArrangeSettings,
} from './lineupSettings.ts';

const TRAINING_MEMBER_KINDS = {
  male: TRAINING_KIND_LABELS.male,
  female: TRAINING_KIND_LABELS.female,
  both: TRAINING_KIND_LABELS.both,
};

const SIZE_LABELS = Object.fromEntries(GROUP_SIZES.map((size) => [String(size), `${size}人まで`]));
const GENDER_SPLIT_LABELS = { mix: '男女まぜる', split: '男女で分ける' } as const;

/** ⚙ 自動で並べる。下から出るシートで、並べ方を決めて並べる */
export function ArrangeSheet({
  open,
  onClose,
  settings,
  onChange,
  twoParts,
  counts,
  selectionActive,
  trainingAvailable,
  manualCandidates,
  manualIds,
  onManual,
  result,
  rearrange,
  sending,
  error,
  onArrange,
}: {
  open: boolean;
  onClose: () => void;
  settings: ArrangeSettings;
  onChange: (patch: Partial<ArrangeSettings>) => void;
  /** 前半・後半の2区分がある日 */
  twoParts: boolean;
  /** 選び方ごとの、並べる人数 */
  counts: Record<CandidateMode, number>;
  selectionActive: boolean;
  /** 強練の期間で、登録メンバーが読める（並べる順に「強練」を出す） */
  trainingAvailable: boolean;
  /** 手で選ぶときの一覧 */
  manualCandidates: readonly Participant[];
  manualIds: ReadonlySet<string>;
  onManual: (ids: ReadonlySet<string>) => void;
  /** 並べた結果の予告（例「前半 26人で4立ち、後半 28人で4立ち」） */
  result: string;
  /** すでに板がある。並べ直すときは確認する */
  rearrange: boolean;
  sending: boolean;
  error: string;
  onArrange: () => void;
}) {
  const groups = settings.format === 'groups';
  const label = twoParts && settings.target === 'both' ? '前半と後半を' : '';
  const needsSelection = (candidate: CandidateMode) =>
    (candidate === 'pending' || candidate === 'selection') && !selectionActive;

  return (
    <Sheet open={open} label="自動で並べる" onClose={onClose}>
      <div className="arrange-sheet">
        <div className="arrange-head">
          <h3 className="sheet-title">自動で並べる</h3>
          <button type="button" className="small secondary" onClick={onClose}>
            閉じる
          </button>
        </div>
        {twoParts && (
          <section>
            <p className="lineup-label">どちらを並べる？</p>
            <ChoiceRow
              label="どちらを並べる"
              options={ARRANGE_TARGET_LABELS}
              value={settings.target}
              onChange={(target) => onChange({ target })}
            />
          </section>
        )}
        <section>
          <p className="lineup-label">並べ方</p>
          <ChoiceRow
            label="並べ方"
            options={LINEUP_FORMAT_LABELS}
            value={settings.format}
            onChange={(format) => onChange({ format })}
          />
        </section>
        <section>
          <p className="lineup-label">だれを並べる？</p>
          <div className="lineup-choices" role="radiogroup" aria-label="並べる人">
            {CANDIDATE_MODES.map((candidate) => (
              <button
                key={candidate}
                type="button"
                role="radio"
                aria-checked={settings.mode === candidate}
                disabled={needsSelection(candidate)}
                onClick={() => onChange({ mode: candidate })}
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
          {settings.mode === 'manual' && (
            <div className="lineup-manual">
              {manualCandidates.map((entry) => (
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
        {groups && (
          <>
            <section>
              <p className="lineup-label">並べる順</p>
              <div className="lineup-choices lineup-orders" role="radiogroup" aria-label="並べる順">
                {ORDER_KINDS.filter((kind) => kind !== 'training' || trainingAvailable).map(
                  (kind) => (
                    <button
                      key={kind}
                      type="button"
                      role="radio"
                      aria-checked={settings.order === kind}
                      onClick={() => onChange({ order: kind })}
                    >
                      <span>{ORDER_LABELS[kind].title}</span>
                      <small>{ORDER_LABELS[kind].note}</small>
                    </button>
                  ),
                )}
              </div>
              {(settings.order === 'recent3' || settings.order === 'last') && (
                <p className="lineup-note">
                  1立ち目＝上位の人たち、2立ち目＝次の人たち…の順に作ります。立ちの中の大前〜落は、いつもどおり学年の順です。記録のない人は、最後の立ちになります。
                </p>
              )}
            </section>
            {settings.order === 'training' && (
              <>
                <section>
                  <p className="lineup-label">並べる人</p>
                  <ChoiceRow
                    label="強練で並べる人"
                    options={TRAINING_SCOPE_LABELS}
                    value={settings.trainingScope}
                    onChange={(trainingScope) => onChange({ trainingScope })}
                  />
                </section>
                {settings.trainingScope === 'members' ? (
                  <section>
                    <p className="lineup-label">団体メンバー</p>
                    <ChoiceRow
                      label="団体メンバー"
                      options={TRAINING_MEMBER_KINDS}
                      value={settings.trainingMembers}
                      onChange={(trainingMembers) => onChange({ trainingMembers })}
                    />
                  </section>
                ) : (
                  <section>
                    <p className="lineup-label">その他の部員の並べ方</p>
                    <ChoiceRow
                      label="その他の部員の並べ方"
                      options={REST_ORDER_LABELS}
                      value={settings.restOrder}
                      onChange={(restOrder) => onChange({ restOrder })}
                    />
                  </section>
                )}
              </>
            )}
            {settings.order !== 'training' && (
              <section>
                <p className="lineup-label">男女</p>
                <ChoiceRow
                  label="男女"
                  options={GENDER_SPLIT_LABELS}
                  value={settings.genderSplit ? 'split' : 'mix'}
                  onChange={(value) => onChange({ genderSplit: value === 'split' })}
                />
              </section>
            )}
            <section>
              <p className="lineup-label">1立ちの人数</p>
              <ChoiceRow
                label="1立ちの人数"
                options={SIZE_LABELS}
                value={String(settings.groupSize)}
                onChange={(value) => onChange({ groupSize: Number(value) as GroupSize })}
              />
            </section>
            <p className="lineup-result">→ {result}</p>
          </>
        )}
        <p className="form-error" role="alert">
          {error}
        </p>
        {rearrange ? (
          <ConfirmButton
            label={`${label}並べ直す`}
            className="lineup-arrange"
            disabled={sending}
            onConfirm={onArrange}
          />
        ) : (
          <button type="button" className="lineup-arrange" disabled={sending} onClick={onArrange}>
            {label}自動で並べる
          </button>
        )}
      </div>
    </Sheet>
  );
}
