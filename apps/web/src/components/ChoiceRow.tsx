import { useRef } from 'react';
import { useRevealSelected } from '../lib/useRevealSelected.ts';

/** 横に並んだ選択肢から1つ選ぶ。横にはみ出す並びのときは、選択中の札が見える位置までスクロールする */
export function ChoiceRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** 読み上げ用の、選ぶものの名前 */
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  useRevealSelected(row, value);
  return (
    <div ref={row} className="choice-row" role="group" aria-label={label}>
      {(Object.keys(options) as T[]).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
        >
          {options[option]}
        </button>
      ))}
    </div>
  );
}
