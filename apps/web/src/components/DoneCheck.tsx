/** 大きなチェックが線で描かれる演出。画面の上に出して、操作のじゃまをしない */
export function DoneCheck({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="done-check" role="status" aria-label="罰をすべて終えました">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <path pathLength="1" d="M14 34L27 47L50 18" />
      </svg>
    </div>
  );
}
