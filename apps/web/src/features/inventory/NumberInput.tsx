/** 数のステッパー（− 3 ＋）。押した行だけ緑の枠になるよう、枠は1つにまとめる */
export function NumberInput({
  label,
  value,
  disabled = false,
  min = 0,
  onChange,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  min?: number;
  onChange: (value: number) => void;
}) {
  return (
    <span className="number-input">
      <button
        type="button"
        aria-label={`${label}をへらす`}
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Math.max(min, Math.floor(Number(event.target.value) || min)))}
      />
      <button
        type="button"
        aria-label={`${label}をふやす`}
        disabled={disabled}
        onClick={() => onChange(value + 1)}
      >
        ＋
      </button>
    </span>
  );
}
