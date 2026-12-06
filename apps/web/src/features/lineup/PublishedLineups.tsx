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
import { Collapse } from '../../components/Collapse.tsx';

type PublishedLineup = {
  part: LineupPart;
  format: LineupFormat;
  groups: { id: string; name: string }[][];
  /** 強練の登録メンバー。記録をする人にだけ入っている */
  roster?: unknown;
};

const loadPublished = () => callFunction<PublishedLineup[]>('published_lineups');

/** 公開された今日の立ち順。自分の場所を先に出し、板は開いて見る。公開していなければ何も出さない。 */
export function PublishedLineups({ memberId, active }: { memberId: string; active: boolean }) {
  const { data, reload } = useRemote(loadPublished);
  const [opened, setOpened] = useState<LineupPart | null>(null);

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
  const lineups = data.map((lineup) => ({
    ...lineup,
    position: describePosition(
      lineup.format,
      lineup.groups.map((group) => group.map(({ id }) => id)),
      memberId,
    ),
  }));
  // 強練の立ち順は、自分が入っているものだけ出す（記録をする人は、全部見える）
  const shown = lineups.filter(
    (lineup) => !isSquadPart(lineup.part) || lineup.position !== null || Boolean(lineup.roster),
  );
  // 自分が入っている区分を先に出す
  shown.sort((a, b) => Number(a.position === null) - Number(b.position === null));
  if (shown.length === 0) return null;

  return (
    <section className="section lineup-today">
      <h3>今日の立ち順</h3>
      <ul>
        {shown.map(({ part, format, groups, position }) => (
          <li key={part}>
            <div className="lineup-summary">
              <p className={position ? 'lineup-mine' : 'lineup-mine lineup-mine-none'}>
                <span>
                  {isSquadPart(part)
                    ? `${SQUAD_SCOPE_LABELS[squadScopeOfPart(part)]}強練`
                    : PART_LABELS[part]}
                </span>
                {position ? `あなたは ${position}` : 'あなたは入っていません'}
              </p>
              <button
                type="button"
                className="small secondary"
                aria-expanded={opened === part}
                onClick={() => setOpened(opened === part ? null : part)}
              >
                {opened === part ? '閉じる' : '板を見る'}
              </button>
            </div>
            <Collapse open={opened === part}>
              <LineupBoard format={format} columns={groups} highlighted={memberId} />
            </Collapse>
          </li>
        ))}
      </ul>
    </section>
  );
}
