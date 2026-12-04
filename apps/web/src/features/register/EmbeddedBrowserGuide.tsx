import { useState } from 'react';
import { externalBrowserUrl } from '../../lib/browser.ts';

/** LINE などの中のブラウザでは登録させず、いつものブラウザへ案内する */
export function EmbeddedBrowserGuide({ line }: { line: boolean }) {
  const [message, setMessage] = useState('');
  const appName = line ? 'LINE' : 'アプリ';

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${location.origin}/`);
      setMessage('URLをコピーしました。いつものブラウザに貼り付けて開いてください。');
    } catch {
      setMessage(`コピーできませんでした。開くURL：${location.origin}/`);
    }
  }

  return (
    <>
      <h2>{appName}の中では登録できません</h2>
      <p className="notice">ここで登録すると、いつものブラウザでは未登録になります。</p>
      {line && (
        <a className="button-link" href={externalBrowserUrl(location.href)}>
          いつものブラウザで開く
        </a>
      )}
      <p className="hint">
        {line && '開かないときは、'}
        右上か右下のメニューから「ブラウザで開く」を選んでください。
      </p>
      <button type="button" className="secondary" onClick={() => void copy()}>
        URLをコピーする
      </button>
      <p className="form-message" role="status">
        {message}
      </p>
    </>
  );
}
