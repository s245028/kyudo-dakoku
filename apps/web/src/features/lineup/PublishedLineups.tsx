import {
  describePosition,
  isSquadPart,
  PART_LABELS,
  SQUAD_SCOPE_LABELS,
  squadScopeOfPart,
  type LineupFormat,
  type LineupPart,
} from '@kyudo/core';
import { useEffect, useState } from 'react';
import { callFunction } from '../../lib/api.ts';
import { useRemote } from '../../lib/useRemote.ts';
import { LineupBoard } from './LineupBoard.tsx';
import { Sheet } from '../../components/Sheet.tsx';

type PublishedLineup = {
  part: LineupPart;
  format: LineupFormat;
  groups: { id: string; name: string }[][];
  /** 強練の登録メンバー。記録をする人にだけ入っている */
  roster?: unknown;
};

const loadPublished = () => callFunction<PublishedLineup[]>('published_lineups');

const lineupName = (part: LineupPart) =>
  isSquadPart(part) ? `${SQUAD_SCOPE_LABELS[squadScopeOfPart(part)]}強練` : PART_LABELS[part];

/**
 * 公開された今日の立ち順。公開していなければ何も出さない。
 * `band`：自分の立ちの帯（入室の前）。押すと、全体が下から出る。
 * `board`：立ち順の板をそのまま出す（入室のあと）。
 * どちらも、自分の札は金色の枠。強練は、自分が入っているものだけ出す（記録をする人は全部）
 */
export function PublishedLineups({
  memberId,
  active,
  mode,
}: {
  memberId: string;
  active: boolean;
  mode: 'band' | 'board';
}) {
  const { data, reload } = useRemote(loadPublished);
  const [sheetOpen, setSheetOpen] = useState(false);

  // 打刻タブに戻ったときと、アプリに戻ったときに読み直す
  useEffect(() => {
    if (!active) return;
    const refresh = () => {
      if (!document.hidden) void reload();
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [active, reload]);

  if (!data?.length) return null;
  const lineups = data
    .map((lineup) => ({
      ...lineup,
      position: describePosition(
        lineup.format,
        lineup.groups.map((group) => group.map(({ id }) => id)),
        memberId,
      ),
    }))
    .filter(
      (lineup) => !isSquadPart(lineup.part) || lineup.position !== null || Boolean(lineup.roster),
    );
  // 自分が入っている区分を先に出す
  lineups.sort((a, b) => Number(a.position === null) - Number(b.position === null));
  if (lineups.length === 0) return null;
  const mine = lineups.filter((lineup) => lineup.position !== null);

  const boards = (
    <ul className="lineup-boards">
      {lineups.map(({ part, format, groups, position }) => (
        <li key={part}>
          <p className={position ? 'lineup-mine' : 'lineup-mine lineup-mine-none'}>
            <span>{lineupName(part)}</span>
            {position ? `あなたは ${position}` : 'あなたは入っていません'}
          </p>
          <LineupBoard format={format} columns={groups} highlighted={memberId} />
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {mode === 'band' ? (
        mine.length > 0 && (
          <div className="lineup-bands">
            {mine.map(({ part, position }) => (
              <button
                type="button"
                key={part}
                className="lineup-band"
                onClick={() => setSheetOpen(true)}
              >
                <span>
                  今日のあなたの立ち（{lineupName(part)}）<b>{position}</b>
                </span>
                <span>全体 ›</span>
              </button>
            ))}
          </div>
        )
      ) : (
        <section className="section lineup-today">
          <div className="lineup-today-head">
            <h3>今日の立ち順</h3>
            <button type="button" className="small secondary" onClick={() => setSheetOpen(true)}>
              全体 ›
            </button>
          </div>
          {boards}
        </section>
      )}
      <Sheet open={sheetOpen} label="今日の立ち順" onClose={() => setSheetOpen(false)}>
        <div className="lineup-sheet">
          <h3>今日の立ち順</h3>
          {boards}
        </div>
      </Sheet>
    </>
  );
}
