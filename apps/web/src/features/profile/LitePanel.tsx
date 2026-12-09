import {
  LITE_LABELS,
  LITE_LEVELS,
  saveLiteLevel,
  useLiteLevel,
  type LiteLevel,
} from '../../lib/liteMode.ts';

const LITE_NOTES: Record<LiteLevel, string> = {
  0: '今のまま。初めはこれです。',
  1: '数字の数え上げ・グラフが伸びる・跳ねる・揺れる・読み込み中の点滅をやめる。画面のすべる動きは残す。',
  2: '上に加えて、画面が横にすべる・下から出る・開閉で伸びる動きをやめ、うすく出すだけにする。',
  3: '上に加えて、うすく出す動きもやめてすぐ出す。カードの影をやめて線に。カメラの読み取りを間引く。',
};

/** 歯車の設定「アプリの軽量化」。古いスマホで動きが重いときに、本人が度合いを選ぶ */
export function LitePanel() {
  const level = useLiteLevel();

  return (
    <>
      <h2>アプリの軽量化</h2>
      <div className="lite-options" role="radiogroup" aria-label="アプリの軽量化">
        {LITE_LEVELS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === level}
            className="lite-option"
            onClick={() => saveLiteLevel(id)}
          >
            <span className="lite-radio" aria-hidden="true" />
            <span className="lite-text">
              <span className="lite-name">
                {LITE_LABELS[id]}
                {id === 0 && <span className="lite-first">初め</span>}
              </span>
              <span className="lite-note">{LITE_NOTES[id]}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="hint">
        古いスマホで動きが重いときに選びます。この端末だけの設定で、記録の中身・色の意味・送信中のくるくるは変わりません。
      </p>
    </>
  );
}
