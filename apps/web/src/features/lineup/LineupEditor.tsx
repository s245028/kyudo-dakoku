import {
  arrangeLineup,
  groupSizeOf,
  isAway,
  isLineupStale,
  lineupColumnCount,
  lineupColumnWarnings,
  LINEUP_FORMAT_LABELS,
  MAX_GROUP_SIZE,
  MAX_GROUPS,
  toClockTime,
  type GroupSize,
  type Lineup,
  type LineupFormat,
  type Part,
  type Participant,
  type Person,
} from '@kyudo/core';
import { useState } from 'react';
import { ConfirmButton } from '../../components/ConfirmButton.tsx';
import { readLineupDraft, writeLineupDraft, type LineupDraft } from '../../lib/lineupDraft.ts';
import type { SavedLineup } from '../../lib/lineupQueries.ts';
import { useAction } from '../../lib/useAction.ts';
import { useNow } from '../../lib/useNow.ts';
import {
  CANDIDATE_LABELS,
  CANDIDATE_MODES,
  lineupCandidates,
  type CandidateMode,
} from './candidates.ts';
import { LineupCanvas } from './LineupCanvas.tsx';
import { LineupSetup } from './LineupSetup.tsx';
import { LineupSteps } from './LineupSteps.tsx';
import { ParticipantSummary } from './ParticipantSummary.tsx';
import type { Tag } from './TagFace.tsx';

/** 戻せる操作の数 */
const HISTORY_LIMIT = 30;

type LineupEditorProps = {
  date: string;
  part: Part;
  /** この区分の参加者 */
  participants: Participant[];
  /** 名簿。参加者でなくなった人の名前を出すのに使う */
  members: readonly Person[];
  selectionAll: ReadonlySet<string>;
  selectionPending: ReadonlySet<string>;
  selectionCompleted: ReadonlySet<string>;
  selectionProgress: ReadonlyMap<string, string>;
  selectionActive: boolean;
  saved: SavedLineup | null;
  defaultFormat: LineupFormat;
  /** 保存した内容を読み直す */
  onSaved: () => unknown;
};

/** 区分1つぶんの立ち順を作る。 */
export function LineupEditor(props: LineupEditorProps) {
  const { date, part, participants, members, saved, defaultFormat, onSaved } = props;
  const [chosenMode, setChosenMode] = useState<CandidateMode | null>(null);
  const candidateMode = chosenMode ?? (props.selectionActive ? 'pending' : 'all');
  const [manualIds, setManualIds] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        participants.filter((entry) => entry.status !== 'absent').map((entry) => entry.person.id),
      ),
  );
  /** 保存していない編集。端末に残すので、ほかの画面を見ても消えない */
  const [edited, setEdited] = useState<LineupDraft | null>(() => readLineupDraft(date, part));
  const draft: Lineup | null = edited?.lineup ?? saved;
  const dirty = edited !== null;
  const savedAt = saved?.updatedAt ?? null;
  /** 編集を始めたあとに、ほかの人が保存か削除をした */
  const stale = edited !== null && isLineupStale(edited.base, savedAt);
  const [format, setFormat] = useState<LineupFormat>(draft?.format ?? defaultFormat);
  const [groupSize, setGroupSize] = useState<GroupSize>(
    () => edited?.groupSize ?? groupSizeOf(draft?.groups ?? []),
  );
  /** 9人の立ちがある板は、選んでいる人数にかかわらず9人まで直せる */
  const editingSize =
    draft && groupSizeOf(draft.groups) === MAX_GROUP_SIZE ? MAX_GROUP_SIZE : groupSize;

  function chooseGroupSize(size: GroupSize) {
    setGroupSize(size);
    if (edited) keep({ ...edited, groupSize: size });
  }
  const action = useAction();
  const now = useNow();

  const keep = (next: LineupDraft | null) => {
    setEdited(next);
    writeLineupDraft(date, part, next);
  };
  const edit = (next: Lineup) =>
    keep({
      lineup: next,
      base: edited ? edited.base : savedAt,
      groupSize,
      history: [...(edited?.history ?? []), edited?.lineup ?? null].slice(-HISTORY_LIMIT),
    });
  /** 直前の操作の前に戻す。最初の操作より前は、保存した内容になる */
  function undo() {
    if (!edited) return;
    const history = edited.history ?? [];
    const previous = history.at(-1);
    keep(previous ? { ...edited, lineup: previous, history: history.slice(0, -1) } : null);
  }
  /** 並べる人の候補。画面の人数と、実際に並べる人を、同じ関数で決める */
  const sources = {
    pending: props.selectionPending,
    selection: props.selectionAll,
    manual: manualIds,
  };
  const candidatesFor = (mode: CandidateMode) => lineupCandidates(participants, mode, sources, now);
  const counts = Object.fromEntries(
    CANDIDATE_MODES.map((mode) => [mode, candidatesFor(mode).length]),
  ) as Record<CandidateMode, number>;
  const chosenPeople = candidatesFor(candidateMode);
  /** 並べ終えたあと、設定を畳んだ行に出す内容 */
  const [arrangedMode, setArrangedMode] = useState<CandidateMode | null>(null);
  /** 並べたあとに、設定を開き直している */
  const [setupOpen, setSetupOpen] = useState(false);

  /** 練習が始まったあとは、道場にいる人だけで並べる */
  function arrange() {
    edit({
      format,
      groups: arrangeLineup(
        format,
        lineupCandidates(participants, candidateMode, sources, new Date()),
        groupSize,
      ),
      published: draft?.published ?? false,
    });
    setArrangedMode(candidateMode);
    setSetupOpen(false);
  }

  const tagOf = (id: string): Tag => {
    const entry = participants.find((candidate) => candidate.person.id === id);
    const name = entry?.person.name ?? members.find((member) => member.id === id)?.name ?? '不明';
    const mark =
      !entry || entry.status === 'absent' ? '欠' : entry.status === 'late' ? '遅' : undefined;
    const person = members.find((member) => member.id === id);
    const reason = props.selectionCompleted.has(id)
      ? props.selectionProgress.get(id)
      : person?.status === 'retired'
        ? '引退'
        : props.selectionActive && !props.selectionAll.has(id)
          ? '選考の対象外'
          : undefined;
    const markText = mark ?? reason;
    return markText ? { id, name, mark: markText } : { id, name };
  };

  const placed = new Set(draft?.groups.flat());
  const unplaced = participants.filter(
    (entry) => entry.status !== 'absent' && !placed.has(entry.person.id),
  );
  const tagsWhere = (away: boolean) =>
    unplaced.filter((entry) => isAway(entry, now) === away).map((entry) => tagOf(entry.person.id));
  const warnings = draft
    ? lineupColumnWarnings(
        draft.format,
        draft.groups,
        (id) => members.find((member) => member.id === id)?.role,
      )
    : [];

  async function save() {
    if (!edited) return;
    const { format: kind, groups, published } = edited.lineup;
    const ok = await action.run(
      'admin-save-lineup',
      {
        date,
        part,
        format: kind,
        groups: kind === 'groups' ? groups.filter((group) => group.length > 0) : groups,
        published,
        baseUpdatedAt: edited.base,
      },
      async () => {
        await onSaved();
        keep(null);
      },
    );
    // ほかの人が先に保存した場合に、その内容を出せるように読み直す
    if (!ok) await onSaved();
  }

  async function remove() {
    const ok = await action.run(
      'admin-delete-lineup',
      { date, part, baseUpdatedAt: savedAt },
      async () => {
        await onSaved();
        keep(null);
      },
    );
    if (!ok) await onSaved();
  }

  const showSize = format === 'groups' || draft?.format === 'groups';
  const setup = (
    <>
      <ParticipantSummary participants={participants} />
      <LineupSetup
        participants={participants}
        mode={candidateMode}
        onMode={setChosenMode}
        counts={counts}
        selectionActive={props.selectionActive}
        manualIds={manualIds}
        onManual={setManualIds}
        format={format}
        onFormat={setFormat}
        groupSize={groupSize}
        onGroupSize={chooseGroupSize}
        showSize={showSize}
        total={chosenPeople.length}
        groupCount={lineupColumnCount(format, chosenPeople, groupSize)}
        rearrange={draft !== null}
        onArrange={arrange}
      />
    </>
  );
  const bar = (
    <div className="lineup-bar" hidden={!draft && !stale && !action.error}>
      {stale && edited && (
        <div className="notice lineup-conflict" role="alert">
          <p>ほかの人が{saved ? '保存' : '削除'}しました。このまま保存すると上書きになります。</p>
          <div className="notice-actions">
            <button type="button" className="small" onClick={() => keep(null)}>
              相手の内容を表示する
            </button>
            <button
              type="button"
              className="small secondary"
              onClick={() => keep({ ...edited, base: savedAt })}
            >
              自分の内容を残す
            </button>
          </div>
        </div>
      )}
      <p className="form-error" role="alert">
        {!stale && action.error}
      </p>
      {draft && (
        <div className="lineup-bar-row">
          <span className={dirty ? 'lineup-status lineup-status-dirty' : 'lineup-status'}>
            {dirty ? '未保存' : '保存済み'}
          </span>
          <label className="lineup-publish">
            公開
            <input
              type="checkbox"
              role="switch"
              aria-checked={draft.published}
              checked={draft.published}
              onChange={(event) => edit({ ...draft, published: event.target.checked })}
            />
          </label>
          <button
            type="button"
            className="small secondary"
            disabled={action.sending || !dirty}
            onClick={undo}
          >
            ↶ 戻す
          </button>
          <button
            type="button"
            className="small"
            disabled={action.sending || !dirty || stale}
            onClick={() => void save()}
          >
            保存する
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <LineupSteps current={draft ? 3 : 1} />
      {draft ? (
        <div className="lineup-folded">
          <p>
            <span aria-hidden="true">✓ </span>
            {[
              arrangedMode ? CANDIDATE_LABELS[arrangedMode] : null,
              LINEUP_FORMAT_LABELS[draft.format],
              draft.format === 'groups' ? `${editingSize}人まで` : null,
            ]
              .filter(Boolean)
              .join('・')}
          </p>
          <button
            type="button"
            className="small secondary"
            aria-expanded={setupOpen}
            onClick={() => setSetupOpen(!setupOpen)}
          >
            ⚙ 変える
          </button>
        </div>
      ) : null}
      {(!draft || setupOpen) && setup}

      {saved && (
        <p className="sub lineup-saved">
          最後の保存：{saved.updatedBy ?? '管理者'} {toClockTime(new Date(saved.updatedAt))}（
          {saved.published ? '公開中' : '非公開'}）
        </p>
      )}

      {draft && (
        <>
          <p className="lineup-howto">
            <span className="lineup-howto-pics" aria-hidden="true">
              <i className="howto-swap" />
              <i className="howto-between" />
            </span>
            <span>
              札の上＝入れ替え&emsp;札の間＝間に入る
              <small>長押しで持ち上げて動かす。短く押すとメニュー</small>
            </span>
          </p>
          <LineupCanvas
            draft={draft}
            groupSize={editingSize}
            bench={tagsWhere(false)}
            away={tagsWhere(true)}
            tagOf={tagOf}
            warnings={warnings}
            onChange={(groups) => edit({ ...draft, groups })}
            footer={bar}
          >
            {draft.format === 'groups' && draft.groups.length < MAX_GROUPS && (
              <button
                type="button"
                className="small secondary lineup-add"
                onClick={() => edit({ ...draft, groups: [...draft.groups, []] })}
              >
                立ちを増やす
              </button>
            )}
            {warnings.map((warning) => (
              <p className="form-error" key={warning.message}>
                {warning.message}
              </p>
            ))}
            {dirty && (
              <ConfirmButton
                label="保存していない変更を捨てる"
                className="small secondary lineup-discard"
                onConfirm={() => keep(null)}
              />
            )}
            {saved && !dirty && (
              <ConfirmButton
                label="この立ち順を削除する"
                className="small secondary lineup-discard"
                disabled={action.sending}
                onConfirm={() => void remove()}
              />
            )}
          </LineupCanvas>
        </>
      )}
      {!draft && bar}
    </>
  );
}
