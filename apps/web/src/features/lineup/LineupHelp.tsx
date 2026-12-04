import { Sheet } from '../../components/Sheet.tsx';

/** 立ち順の使い方。下から出るシートで、3つの手順を出す */
export function LineupHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} label="立ち順の使い方" onClose={onClose}>
      <h3 className="sheet-title">立ち順の使い方</h3>
      <ol className="lineup-help">
        <li>
          <b>1</b>
          <span>⚙ で並べる人と並べ方を選ぶ</span>
        </li>
        <li>
          <b>2</b>
          <span>
            札を長押しして動かす
            <small>札の上＝入れ替え／札の間＝間に入る／札箱に置く＝外す</small>
          </span>
        </li>
        <li>
          <b>3</b>
          <span>
            公開をオンにして保存する
            <small>打刻画面の「今日の立ち順」に出ます</small>
          </span>
        </li>
      </ol>
      <button type="button" onClick={onClose}>
        わかった
      </button>
    </Sheet>
  );
}
