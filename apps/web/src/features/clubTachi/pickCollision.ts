// 指やマウスの位置から、札を落とす先（札の上・札の間・枠の空き・名札の置き場）を決める
import type { CollisionDetection } from '@dnd-kit/core';
import type { PickTarget } from '@kyudo/core';

/** 札の両端から、この割合の幅は「間に入れる」。中央は入れ替え */
const EDGE_RATIO = 0.3;

export const pickDrop = {
  tag: (memberId: string) => `ptag:${memberId}`,
  end: (group: number) => `pend:${group}`,
  bench: 'pbench',
} as const;

/** 落とし先の識別子を、動かし方に直す。札は、右が大前なので、右端が「前」 */
export function targetOf(id: string, place: string | undefined): PickTarget | null {
  if (id === pickDrop.bench) return { kind: 'remove' };
  if (id.startsWith('pend:')) return { kind: 'end', group: Number(id.slice(5)) };
  if (id.startsWith('ptag:')) {
    return {
      kind: 'tag',
      memberId: id.slice(5),
      place: place === 'before' || place === 'after' ? place : 'on',
    };
  }
  return null;
}

export const detectPick: CollisionDetection = ({
  droppableContainers,
  droppableRects,
  pointerCoordinates: point,
}) => {
  if (!point) return [];
  const rank = (id: string | number) =>
    String(id).startsWith('ptag:') ? 0 : String(id).startsWith('pend:') ? 1 : 2;
  return droppableContainers
    .flatMap((container) => {
      const rect = droppableRects.get(container.id);
      if (
        !rect ||
        point.x < rect.left ||
        point.x > rect.left + rect.width ||
        point.y < rect.top ||
        point.y > rect.top + rect.height
      )
        return [];
      let place = 'on';
      if (String(container.id).startsWith('ptag:')) {
        const ratio = 1 - (point.x - rect.left) / rect.width;
        place = ratio < EDGE_RATIO ? 'before' : ratio > 1 - EDGE_RATIO ? 'after' : 'on';
      }
      return [{ id: container.id, data: { place } }];
    })
    .sort((a, b) => rank(a.id) - rank(b.id));
};
