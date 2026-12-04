/** iPhone のブラウザでは、先にホーム画面に追加してもらう */
export function InstallGuide({ onContinue }: { onContinue: () => void }) {
  return (
    <>
      <h2>先にホーム画面に追加します</h2>
      <p className="notice">このまま登録すると、ホーム画面のアプリでは未登録になります。</p>
      <ol className="card steps">
        <li>共有ボタン（□に↑の形）を押す</li>
        <li>「ホーム画面に追加」を押す</li>
        <li>できた「道場打刻」のアイコンを開いて登録する</li>
      </ol>
      <button type="button" className="secondary" onClick={onContinue}>
        追加せずに使う（通知は届きません）
      </button>
    </>
  );
}
