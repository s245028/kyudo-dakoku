/** 一覧の1つを、別の位置へ動かした新しい並びを返す。範囲の外は端に寄せ、動かないときは同じ並びのまま */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list];
  const target = Math.min(Math.max(to, 0), list.length - 1);
  if (target === from) return [...list];
  const next = [...list];
  const [picked] = next.splice(from, 1);
  next.splice(target, 0, picked as T);
  return next;
}
