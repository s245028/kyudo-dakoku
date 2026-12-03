// 送信中の印。画面全体に付けて、押したボタンのくるくるを CSS で出す
let sending = 0;

/** 送信の始まりと終わりで呼ぶ。複数が重なっても、全部終わるまで印を残す */
export function markSending(on: boolean): void {
  sending = Math.max(0, sending + (on ? 1 : -1));
  document.body.toggleAttribute('data-sending', sending > 0);
}
