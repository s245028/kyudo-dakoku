/** この日の部活：あり／なし。行事を足す・直すときに必ず選ぶ（はじめは、どちらも選ばれていない） */
export type ClubPracticeValue = 'on' | 'off';

const OPTIONS: {
  value: ClubPracticeValue;
  title: string;
  hint: string;
  example: string;
}[] = [
  {
    value: 'on',
    title: '部活あり',
    hint: '行事の集合時刻で、参加する人の出席・遅刻・欠席を判定',
    example: '例：部内戦・月例会',
  },
  {
    value: 'off',
    title: '部活なし',
    hint: 'この日の練習はなし。判定・罰・通知もなし。行事の名前だけカレンダーに出す',
    example: '例：OB会・食事会',
  },
];

/** 選んだあと、この日がどうなるか（部活なしでは取り消し線・灰色） */
const EFFECTS = ['出欠の判定', '自動の罰', '欠席・遅刻の連絡', '遅刻前の通知', '立ち順'] as const;

/**
 * 「この日の部活」の選択（ラジオのカード2つ）。フォームには、`name` の隠し入力で `on` / `off`（未選択は空）を渡す。
 * 選ぶとすぐ下に「この日は、こうなります」の札を出す
 */
export function ClubPracticeChoice({
  value,
  onChange,
  name = 'clubPractice',
}: {
  value: ClubPracticeValue | null;
  onChange: (value: ClubPracticeValue) => void;
  name?: string;
}) {
  return (
    <div className="field-group club-practice">
      <span className="club-practice-label">
        この日の部活 <em>必ず選ぶ</em>
      </span>
      <input type="hidden" name={name} value={value ?? ''} />
      <div className="club-practice-choices" role="radiogroup" aria-label="この日の部活">
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            className={
              value === option.value ? 'club-practice-card is-picked' : 'club-practice-card'
            }
            onClick={() => onChange(option.value)}
          >
            <span className="club-practice-head">
              <strong>{option.title}</strong>
              <small>{option.example}</small>
            </span>
            <span className="club-practice-hint">{option.hint}</span>
          </button>
        ))}
      </div>
      {value !== null && (
        <div className="club-practice-effects" role="note">
          <strong>この日は、こうなります</strong>
          <ul>
            {EFFECTS.map((effect) => (
              <li key={effect} className={value === 'off' ? 'is-off' : undefined}>
                {effect}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
