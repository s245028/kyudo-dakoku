import type { ReactNode } from 'react';

/** 画面の見出し。左上に「‹ 戻る先」、まん中にページ名、右に操作 */
export function PageHead({
  back,
  onBack,
  title,
  aside,
}: {
  back?: string;
  onBack?: () => void;
  title: string;
  aside?: ReactNode;
}) {
  return (
    <header className="inventory-head">
      {back && onBack ? (
        <button type="button" className="inventory-back" onClick={onBack}>
          ‹ {back}
        </button>
      ) : null}
      <div className="inventory-head-row">
        <h2 className="inventory-title">{title}</h2>
        {aside ? <div className="inventory-head-aside">{aside}</div> : null}
      </div>
    </header>
  );
}
