import {
  arrangeDojo,
  latestStartBefore,
  toPracticeDate,
  type DojoPerson,
  type PracticeRule,
} from '@kyudo/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { callAction, messageOf } from '../../lib/api.ts';
import { useChanges } from '../../lib/useChanges.ts';
import { usePrefetched } from '../../lib/prefetch.ts';
import { Skeleton } from '../../components/Skeleton.tsx';
import { DojoMap } from './DojoMap.tsx';
import { DojoRoom } from './DojoRoom.tsx';
import { loadPresence, PRESENCE_KEY, type Present } from './presenceQueries.ts';

/** 「元に戻す」を出しておく長さ（ms） */
const UNDO_VISIBLE_MS = 6000;
/** 団練の開始で札が外れるのを、画面に反映する間隔（ms） */
const CLOCK_TICK_MS = 30_000;

const toPerson = (row: Present): DojoPerson => ({
  memberId: row.member_id,
  name: row.name,
  since: row.since,
  gender: row.gender,
  spot: row.spot,
  spotPlacedAt: row.spot_placed_at,
});

/**
 * 在室の配置図。的に名前を置く。自分は、的を1回押すだけで置ける（もう一度押すと部室に戻る）。
 * ほかの人は、名前を押してから、的（または部室）を押す。名前はだれでも動かせる
 */
export function PresenceTab({
  selfId,
  rules,
  preview = false,
}: {
  /** スワイプで隣に見えるだけの面。読み直しも、時計の更新も、持たない */
  preview?: boolean;
  /** 見ている人。管理者ログインは null */
  selfId: string | null;
  rules: readonly PracticeRule[];
}) {
  const { data, error, reload } = usePrefetched(PRESENCE_KEY, loadPresence);
  const [now, setNow] = useState(() => new Date());
  const [movingId, setMovingId] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [undo, setUndo] = useState<{
    memberId: string;
    spot: number;
    before: number | null;
  } | null>(null);
  const undoTimer = useRef<number | null>(null);

  // 誰かが置いたら読み直す。画面に戻ってきたときも読み直す
  const changes = useChanges('presence');
  useEffect(() => {
    if (!preview) void reload();
  }, [preview, reload]);
  useEffect(() => {
    if (!preview && changes > 0) void reload();
  }, [changes, reload, preview]);
  // 団練の開始の時刻を過ぎたら、外れた札を部室に戻して見せる
  useEffect(() => {
    if (preview) return;
    const timer = window.setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => window.clearInterval(timer);
  }, [preview]);

  const boundary = useMemo(() => latestStartBefore(toPracticeDate(now), rules, now), [now, rules]);
  const layout = useMemo(
    () => arrangeDojo((data?.present ?? []).map(toPerson), boundary),
    [data, boundary],
  );
  const present = data?.present.length ?? 0;
  const selfHere = selfId !== null && data?.present.some((row) => row.member_id === selfId);

  async function move(memberId: string, spot: number | null, before: number | null) {
    setProblem('');
    try {
      await callAction('dojo-spot', { memberId, spot });
      setMovingId(null);
      await reload();
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      if (spot !== null) {
        setUndo({ memberId, spot, before });
        undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_VISIBLE_MS);
      } else setUndo(null);
    } catch (cause) {
      setProblem(messageOf(cause));
    }
  }
  const spotOf = (memberId: string) =>
    [...layout.spots.entries()].find(([, people]) =>
      people.some((person) => person.memberId === memberId),
    )?.[0] ?? null;

  const onSpot = (spot: number) => {
    const target = movingId ?? (selfHere ? selfId : null);
    if (!target) return;
    const before = spotOf(target);
    // 自分の的をもう一度押すと、部室に戻る（動かす人を選んでいるときは、その人をその的へ）
    void move(target, before === spot ? null : spot, before);
  };
  const onPerson = (person: DojoPerson) =>
    setMovingId((current) => (current === person.memberId ? null : person.memberId));
  const onReturn = () => {
    if (movingId) void move(movingId, null, spotOf(movingId));
  };
  const undoNow = () => {
    if (!undo) return;
    void move(undo.memberId, undo.before, undo.spot).then(() => setUndo(null));
  };

  const room = { selfId, movingId, onPerson, onReturn };
  return (
    <div className="presence-layout">
      <div className="presence-summary">
        <p>
          いま道場に <strong>{data ? present : '—'}</strong>人
        </p>
        <p>
          空き的 <strong>{data ? layout.freeSpots.length : '—'}</strong>
        </p>
      </div>
      <p className="form-error" role="alert">
        {error || problem}
      </p>
      {!data && !error && <Skeleton shape="blocks" count={2} />}
      {data && (
        <>
          <div className="presence-main">
            <DojoMap
              layout={layout}
              selfId={selfId}
              movingId={movingId}
              onSpot={onSpot}
              onPerson={onPerson}
            />
            <div className="dojo-rooms">
              <DojoRoom title="女子部室" people={layout.femaleRoom} {...room} />
              <DojoRoom title="男子部室" people={layout.maleRoom} {...room} />
            </div>
            {undo && (
              <p className="dojo-undo" role="status">
                {undo.spot}番に置きました
                <button type="button" className="small secondary" onClick={undoNow}>
                  元に戻す
                </button>
              </p>
            )}
          </div>
          <aside className="presence-side">
            <section>
              <h3>空き的</h3>
              <p>{layout.freeSpots.length ? layout.freeSpots.join('・') : 'なし'}</p>
            </section>
          </aside>
        </>
      )}
    </div>
  );
}
