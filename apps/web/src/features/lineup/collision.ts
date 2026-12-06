// 指やマウスの位置から、札を落とす先と、札のどこに落とすかを決める
import type { CollisionDetection } from '@dnd-kit/core';
import type { LineupFormat } from '@kyudo/core';
import type { DropHint } from './DragTags.tsx';
import { parseDrop, parseGroup } from './dropIds.ts';

/** 札の両端から、この割合の幅は「間に入れる」。中央は入れ替え */
const EDGE_RATIO = 0.3;
/** 札と札のすき間も、近い札として扱う幅（px） */
const GAP_PX = 3;
/** 立ちを動かすとき、立ちと立ちの間の線から、この距離（px）までなら、その間に置く */
const GROUP_GAP_REACH_PX = 36;

/**
 * 的割りは列を上から下へ、立ちは行を右から左へ引く順に並ぶ。
 * 順が早い側の端なら前、遅い側の端なら後ろに入れる。
 */
function placeOnTag(
  format: LineupFormat,
  rect: { left: number; top: number; width: number; height: number },
  point: { x: number; y: number },
): DropHint {
  const ratio =
    format === 'targets'
      ? (point.y - rect.top) / rect.height
      : 1 - (point.x - rect.left) / rect.width;
  if (ratio < EDGE_RATIO) return 'before';
  return ratio > 1 - EDGE_RATIO ? 'after' : 'on';
}

/**
 * 指のある場所の札か「＋」。どちらもなければ、置き場の上かを調べる。
 * 立ちを持ち上げているときは、立ちと立ちの間だけを選ぶ。
 */
export function detectDrop(formatOfTag: (memberId: string) => LineupFormat): CollisionDetection {
  return ({ active, droppableContainers, droppableRects, pointerCoordinates: point }) => {
    if (!point) return [];
    const movingGroup = parseGroup(String(active.id)) !== null;
    // 下に固定した保存の欄の上では、その下に隠れた札を選ばない
    const bar = document.querySelector('.lineup-bar')?.getBoundingClientRect();
    if (bar && point.y >= bar.top && point.y <= bar.bottom) return [];
    if (movingGroup) {
      // 立ちと立ちの間の線は細いので、いちばん近い線を選ぶ
      return droppableContainers
        .flatMap((container) => {
          const rect = droppableRects.get(container.id);
          if (!rect || parseDrop(String(container.id))?.kind !== 'gap') return [];
          const distance = Math.abs(point.y - (rect.top + rect.height / 2));
          const within = point.x >= rect.left && point.x <= rect.left + rect.width;
          return within && distance <= GROUP_GAP_REACH_PX
            ? [{ id: container.id, data: { place: 'on', distance } }]
            : [];
        })
        .sort((a, b) => a.data.distance - b.data.distance);
    }
    const hits = droppableContainers.flatMap((container) => {
      const ref = parseDrop(String(container.id));
      if (!ref || ref.kind === 'gap') return [];
      const rect = droppableRects.get(container.id);
      if (!rect) return [];
      const margin = ref.kind === 'bench' ? 0 : GAP_PX / 2;
      const inside =
        point.x >= rect.left - margin &&
        point.x <= rect.left + rect.width + margin &&
        point.y >= rect.top - margin &&
        point.y <= rect.top + rect.height + margin;
      if (!inside) return [];
      const place = ref.kind === 'tag' ? placeOnTag(formatOfTag(ref.memberId), rect, point) : 'on';
      return [{ id: container.id, data: { place } }];
    });
    // 置き場の中の札は、置き場より先に選ぶ
    const isBench = (id: string | number) => parseDrop(String(id))?.kind === 'bench';
    return hits.sort((a, b) => Number(isBench(a.id)) - Number(isBench(b.id)));
  };
}
