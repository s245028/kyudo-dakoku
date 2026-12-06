import { useState } from 'react';

/**
 * 整数の入力欄。打っている間は、入れた文字のまま持つので、消して打ち直せる（キーボードで入れられる）。
 * 正しい整数になるたびに `onChange` を呼び、欄から離れたときに、正しくなければ元の数に戻す
 */
export function IntegerInput({
  value,
  onChange,
  min = 1,
  max,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** 読み上げ用の名前（見出しの label で足りるときは省く） */
  label?: string;
}) {
  /** 打っている途中の文字。欄を離れると null に戻り、数の表示になる */
  const [typing, setTyping] = useState<string | null>(null);
  const valid = (text: string) => {
    if (!/^\d+$/.test(text)) return null;
    const number = Number(text);
    return number >= min && (max === undefined || number <= max) ? number : null;
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      aria-label={label}
      value={typing ?? String(value)}
      aria-invalid={typing !== null && valid(typing) === null}
      onFocus={(event) => {
        setTyping(String(value));
        event.currentTarget.select();
      }}
      onChange={(event) => {
        // 全角の数字で打っても、半角にそろえる
        const text = event.target.value.replace(/[０-９]/g, (digit) =>
          String.fromCharCode(digit.charCodeAt(0) - 0xfee0),
        );
        setTyping(text);
        const number = valid(text);
        if (number !== null) onChange(number);
      }}
      onBlur={() => setTyping(null)}
    />
  );
}
