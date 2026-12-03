import { useState } from 'react';

type HeaderProps = {
  title: string;
  subtitle: string;
  role?: string | undefined;
  state?: { label: string; active: boolean } | undefined;
  /** 役職のある人の、項目の一覧を開くボタン。`waiting` は対応を待っている数 */
  menu?: { waiting: number; open: boolean; onOpen: () => void } | undefined;
  /** いちばん右の歯車。設定の画面を開く */
  settings?: { open: boolean; onOpen: () => void } | undefined;
};

export function Header({ title, subtitle, role, state, menu, settings }: HeaderProps) {
  return (
    <header className="app-header">
      {menu && (
        <button
          type="button"
          className="header-menu"
          aria-label={`役職の項目を開く${menu.waiting ? `（対応待ち${menu.waiting}）` : ''}`}
          aria-expanded={menu.open}
          onClick={menu.onOpen}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          {menu.waiting > 0 && <HeaderBadge count={menu.waiting} />}
        </button>
      )}
      <div className="app-heading">
        <h1 className="app-title">{title}</h1>
        <p className="app-subtitle">{subtitle}</p>
      </div>
      <div className="pills">
        {role && <span className="pill pill-role">{role}</span>}
        {state && <span className={state.active ? 'pill pill-active' : 'pill'}>{state.label}</span>}
      </div>
      {settings && (
        <button
          type="button"
          className="header-settings"
          aria-label="設定を開く"
          aria-expanded={settings.open}
          onClick={settings.onOpen}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M10.38 4.47L10.64 1.89L13.36 1.89L13.62 4.47L16.18 5.53L18.19 3.89L20.11 5.81L18.47 7.82L19.53 10.38L22.11 10.64L22.11 13.36L19.53 13.62L18.47 16.18L20.11 18.19L18.19 20.11L16.18 18.47L13.62 19.53L13.36 22.11L10.64 22.11L10.38 19.53L7.82 18.47L5.81 20.11L3.89 18.19L5.53 16.18L4.47 13.62L1.89 13.36L1.89 10.64L4.47 10.38L5.53 7.82L3.89 5.81L5.81 3.89L7.82 5.53ZM15.10 12a3.1 3.1 0 1 0 -6.20 0a3.1 3.1 0 1 0 6.20 0Z"
            />
          </svg>
        </button>
      )}
    </header>
  );
}

/** 対応待ちの赤い数字。増えたときだけ、一度揺れる */
function HeaderBadge({ count }: { count: number }) {
  const [previous, setPrevious] = useState(count);
  const [increases, setIncreases] = useState(0);
  if (count !== previous) {
    setPrevious(count);
    if (count > previous) setIncreases(increases + 1);
  }
  return (
    <span key={increases} className={increases > 0 ? 'header-badge shake' : 'header-badge'}>
      {count}
    </span>
  );
}
