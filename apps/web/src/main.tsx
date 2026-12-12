import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App.tsx';
import { installLiteMode } from './lib/liteMode.ts';
import { installPressedMark } from './lib/pressedButton.ts';
import { isConfigured } from './lib/supabase.ts';
import './styles/base.css';
import './styles/motion.css';
import './styles/forms.css';
import './styles/layout.css';
import './styles/scan.css';
import './styles/notice.css';
import './styles/profile.css';
import './styles/calendar.css';
import './styles/overlay.css';
import './styles/lineup.css';
import './styles/register.css';
import './styles/penalties.css';
import './styles/admin.css';
import './styles/officer.css';
import './styles/stats.css';
import './styles/hits.css';
import './styles/club-tachi.css';
import './styles/club-pick.css';
import './styles/presence.css';
import './styles/inventory.css';
import './styles/inventory-boxes.css';
import './styles/squad-stats.css';
import './styles/switch.css';
import './styles/time-field.css';
import './styles/club-schedule.css';
import './styles/poster.css';
import './styles/swipe.css';

// アプリ本体を端末に保存して、2回目から速く開く
registerSW({ immediate: true });
installPressedMark();
// 描画の前に、軽量化のクラスを付ける（最初の一瞬だけ動きが出ないように）
installLiteMode();

const container = document.getElementById('root');
if (!container) {
  throw new Error('#root がありません');
}

createRoot(container).render(
  <StrictMode>
    {isConfigured ? <App /> : <p className="notice">管理者の方へ：接続先が設定されていません。</p>}
  </StrictMode>,
);
