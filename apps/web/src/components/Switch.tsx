import type { ReactNode } from 'react';

/**
 * オンとオフを切り替えるスライドのスイッチ（オンは緑、オフはグレー）。
 * ラベルを押しても切り替わる。Space キーでも切り替えられる
 */
export function Switch({
  checked,
  onChange,
  children,
  disabled = false,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** スイッチの名前（読み上げにも使う） */
  children: ReactNode;
  disabled?: boolean;
  className?: string | undefined;
}) {
  return (
    <label className={className ? `switch ${className}` : 'switch'}>
      <span className="switch-label">{children}</span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}
