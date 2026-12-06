import {
  describeTally,
  formatHitRate,
  HIT_CATEGORY_LABELS,
  toClockTime,
  isSquadPart,
  LINEUP_PARTS,
  PART_LABELS,
  SUPPLEMENT_TACHI_BASE,
  type ClubRound,
  type HitCategory,
  type HitTally,
  type ShotRow,
} from '@kyudo/core';
import { useCallback, type ReactNode } from 'react';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { loadClubRounds } from '../../../lib/clubTachiQueries.ts';
import type { StoredHitRecord } from '../../../lib/hitQueries.ts';
import type { HitDraft } from '../../../lib/hitSync.ts';
import { useRemote } from '../../../lib/useRemote.ts';
import { ShotLine } from './ShotMarks.tsx';

/** 立ちのカードに出す、その人の1回ぶん */
type OwnRound = { key: string; label: string; lead: ReactNode; shots: ShotRow };

function ownRounds(rounds: readonly ClubRound[], memberId: string): OwnRound[] {
  const mine = rounds
    .filter((round) => round.archers.some((archer) => archer.memberId === memberId))
    .sort(
      (a, b) =>
        LINEUP_PARTS.indexOf(a.part) - LINEUP_PARTS.indexOf(b.part) ||
        a.tachi - b.tachi ||
        a.round - b.round,
    );
  const manyParts =
    new Set(mine.filter((round) => !isSquadPart(round.part)).map((round) => round.part)).size > 1;
  return mine.map((round) => {
    const archer = round.archers.find((candidate) => candidate.memberId === memberId)!;
    if (isSquadPart(round.part)) {
      // 強練（団体メンバーだけ）の記録は、「強練の記録」と分けて出す
      return {
        key: `${round.part}:${round.tachi}:${round.round}`,
        label: `強練の記録 ${round.round}回目`,
        lead: (
          <>
            強練の記録
            <br />
            {round.round}回目
          </>
        ),
        shots: round.archers.find((candidate) => candidate.memberId === memberId)!.shots,
      };
    }
    const number =
      round.tachi >= SUPPLEMENT_TACHI_BASE
        ? `補充の立ち ${round.tachi - SUPPLEMENT_TACHI_BASE + 1}`
        : `${round.tachi}立ち目`;
    const part = manyParts ? `${PART_LABELS[round.part]} ` : '';
    return {
      key: `${round.part}:${round.tachi}:${round.round}`,
      label: `${part}${number} ${round.round}回目`,
      lead: (
        <>
          {part}
          {number}
          <br />
          {round.round}回目
        </>
      ),
      shots: archer.shots,
    };
  });
}

function Figures({ tally }: { tally: HitTally }) {
  return tally.shots ? (
    <>
      <b className="summary-figures">
        {tally.hits}/{tally.shots}
      </b>
      <small>{formatHitRate(tally)}</small>
    </>
  ) : null;
}

const savedText = (record: StoredHitRecord | undefined, draft?: HitDraft) =>
  draft ? '未保存' : record ? `保存済み ${toClockTime(new Date(record.updatedAt))}` : '';

/** 立ち。部の記録を、見るだけで表示する。個人で入れた過去の記録があれば、そのまま残して見せる */
export function StandingCard({
  memberId,
  date,
  record,
  tally,
}: {
  memberId: string;
  date: string;
  record: StoredHitRecord | undefined;
  tally: HitTally;
}) {
  const load = useCallback(() => loadClubRounds(date), [date]);
  const { data, error } = useRemote(load);
  const rounds = data ? ownRounds(data, memberId) : [];
  const legacy = record !== undefined && record.source !== 'club';
  return (
    <section className="summary-card" aria-label={HIT_CATEGORY_LABELS.standing}>
      <header className="summary-card-head">
        <h3>{HIT_CATEGORY_LABELS.standing}</h3>
        {!legacy && <span className="summary-badge">部の記録</span>}
        <Figures tally={tally} />
        <span className="summary-card-slot" />
      </header>
      {!data && !error && <Skeleton shape="rows" count={1} />}
      {error && <p className="form-error">{error}</p>}
      {rounds.length > 0 && (
        <ol className="summary-shot-list">
          {rounds.map((round) => (
            <ShotLine key={round.key} shots={round.shots} label={round.label} lead={round.lead} />
          ))}
        </ol>
      )}
      {legacy && (
        <p className="summary-figure">
          {describeTally(record)}
          <small>個人で入れた記録</small>
        </p>
      )}
      {data && rounds.length === 0 && !legacy && (
        <p className="summary-empty">{record ? describeTally(record) : '記録はありません'}</p>
      )}
    </section>
  );
}

/** 自練・射込みの1区分。○×か合計を、見るだけで表示する */
function PracticeCard({
  category,
  record,
  draft,
  tally,
}: {
  category: HitCategory;
  record: StoredHitRecord | undefined;
  draft: HitDraft | undefined;
  tally: HitTally;
}) {
  const rows: ShotRow[] | null = draft?.rows ?? (record?.mode === 'shots' ? record.rows : null);
  const label = HIT_CATEGORY_LABELS[category];
  return (
    <section className="summary-card" aria-label={label}>
      <header className="summary-card-head">
        <h3>{label}</h3>
        <Figures tally={tally} />
        <span className="summary-card-slot">{savedText(record, draft)}</span>
      </header>
      {rows && rows.length > 0 ? (
        <ol className="summary-shot-list">
          {rows.map((shots, row) => (
            <ShotLine key={row} shots={shots} label={`${label} ${row + 1}段目`} lead={row + 1} />
          ))}
        </ol>
      ) : record ? (
        <p className="summary-figure">
          {describeTally(record)}
          <small>合計で入力</small>
        </p>
      ) : (
        <p className="summary-empty">記録はありません</p>
      )}
    </section>
  );
}

/** この日のまとめ。自練、射込み、立ちの順に、見るだけで並べる */
export function DaySummary({
  memberId,
  date,
  records,
  draftOf,
  tallies,
}: {
  memberId: string;
  date: string;
  records: readonly StoredHitRecord[];
  draftOf: (category: HitCategory) => HitDraft | undefined;
  tallies: Record<HitCategory, HitTally>;
}) {
  const recordOf = (category: HitCategory) =>
    records.find((record) => record.category === category);
  const filled = Object.values(tallies).filter((tally) => tally.shots > 0);
  const shots = filled.reduce((sum, tally) => sum + tally.shots, 0);
  return (
    <div className="day-summary">
      <div className="summary-title">
        <h3>この日のまとめ</h3>
        {filled.length > 0 && (
          <span>
            {filled.length}区分・{shots}射
          </span>
        )}
      </div>
      <PracticeCard
        category="self"
        record={recordOf('self')}
        draft={draftOf('self')}
        tally={tallies.self}
      />
      <PracticeCard
        category="drill"
        record={recordOf('drill')}
        draft={draftOf('drill')}
        tally={tallies.drill}
      />
      <StandingCard
        memberId={memberId}
        date={date}
        record={recordOf('standing')}
        tally={tallies.standing}
      />
      <p className="hint">
        直すときは上の自練・射込みを押してください。立ちは部の記録から入ります。
      </p>
    </div>
  );
}
