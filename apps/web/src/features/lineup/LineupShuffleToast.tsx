type Props = {
  note: string;
  onUndo: () => void;
  onShuffleAgain: () => void;
};

/** シャッフルのあとに出す知らせ。戻す・もう一度混ぜる */
export function LineupShuffleToast({ note, onUndo, onShuffleAgain }: Props) {
  return (
    <div className="lineup-toast" role="status">
      <span>
        <span aria-hidden="true">🔀 </span>
        {note}
      </span>
      <button type="button" className="small secondary" onClick={onUndo}>
        ↶ 戻す
      </button>
      <button type="button" className="small secondary" onClick={onShuffleAgain}>
        もう一度
      </button>
    </div>
  );
}
