/**
 * 非同期の読み込みを何度か始めたとき、最後に始めたものの結果だけを使うための番号札。
 * 先に始めた読み込みが後から終わっても、新しい表示を古い結果で上書きしないようにする。
 */
export function createLatestOnly() {
  let latest = 0;
  return {
    /** 読み込みを始めるときに呼ぶ。返す関数は、終わったときに「まだ最新か」を答える */
    begin(): () => boolean {
      latest += 1;
      const mine = latest;
      return () => mine === latest;
    },
    /** 画面を離れたときなど、いま走っているものをすべて古い扱いにする */
    cancel(): void {
      latest += 1;
    },
  };
}
