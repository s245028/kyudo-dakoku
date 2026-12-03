import type { ReactNode } from 'react';
import { Sheet } from '../../components/Sheet.tsx';

/** 日付のシート。見出しに日付と、その日の集合の時刻などを出す */
export function DaySheet({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} label={title} onClose={onClose}>
      <h2 className="sheet-title">
        {title}
        {subtitle && <span className="sheet-subtitle">{subtitle}</span>}
      </h2>
      {children}
    </Sheet>
  );
}
