import type { ReactNode } from 'react';

/** 白い面の中で、選んだ物を緑で塗る切り替え */
export function SegSwitch<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="inventory-pages" role="tablist" aria-label={label}>
      {options.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="tab"
          aria-selected={value === entry.id}
          className={value === entry.id ? 'inventory-page is-current' : 'inventory-page'}
          onClick={() => onChange(entry.id)}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}
