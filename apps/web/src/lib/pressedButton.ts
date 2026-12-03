// 最後に押したボタンに印をつける。送信中のくるくる（`motion.css`）を、押したボタンだけに出すために使う。
// 画面全体で1回だけ設定する
export function installPressedMark(): void {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!(event.target instanceof Element)) return;
      document.querySelectorAll('[data-pressed]').forEach((element) => {
        element.removeAttribute('data-pressed');
      });
      event.target.closest('button')?.setAttribute('data-pressed', '');
    },
    { passive: true },
  );
}
