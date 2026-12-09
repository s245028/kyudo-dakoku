// 全画面を幅ごとに開いて、横のはみ出し・文字の縦折れを調べる（見た目の崩れの確認）。
// 前提：ローカルの Supabase と、見本のデータ、ビルドしたアプリが動いていること（docs/handoff.md の「お試し環境」）。
// 使い方：pnpm audit:layout            （幅 360・390・768・1280）
//         WIDTHS=390 SHOTS=1 pnpm audit:layout    （幅を絞る・スクリーンショットも残す）
// 環境変数：BASE_URL（既定 http://localhost:4190）、OUT（既定 output/layout-audit）、
//           REISSUE（引き継ぎ番号を出し直すコマンド。既定は何もしない）、
//           PEOPLE は「名前=学籍番号:番号,…」（既定は主将・主務・副務・部員の4人。見本データの S001・S004・S005・S006）
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4190';
const WIDTHS = (process.env.WIDTHS ?? '360,390,768,1280').split(',').map(Number);
const SHOTS = process.env.SHOTS === '1';
const OUT = process.env.OUT ?? 'output/layout-audit';
/** 画面の高さ。縦の長さは調べないので、固定でよい */
const HEIGHT = 900;
/** これ以上の幅は、PC として開く（タッチなし） */
const PC_MIN_WIDTH = 900;
const SETTLE_MS = 1500;

/** 見る人。役職のある人は、役職の項目も全部開く */
const PEOPLE = (
  process.env.PEOPLE ?? 'captain=S001:111111,chief=S004:444444,vice=S005:555555,member=S006:666666'
)
  .split(',')
  .map((entry) => {
    const [who, login] = entry.split('=');
    const [studentNo, code] = login.split(':');
    return { who, studentNo, code, officer: who !== 'member' };
  });
const reissue = process.env.REISSUE ?? '';

if (SHOTS) fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' });
const problems = [];

async function login(page, studentNo, code) {
  await page.addInitScript(() => {
    try {
      localStorage.clear();
      localStorage.setItem('kyudo:lineup-help-seen', '1');
    } catch {
      // 端末に残せなくても調べられる
    }
  });
  await page.goto(BASE_URL);
  await page.getByRole('button', { name: /登録済みの人/ }).click();
  await page.locator('.transfer-claim input[name=studentNo]').fill(studentNo);
  await page.locator('.transfer-claim input[name=code]').fill(code);
  await page.getByRole('button', { name: '引き継ぐ' }).click();
  await page.locator('.tabbar .tab').first().waitFor();
  await page.waitForTimeout(SETTLE_MS);
}

/** いまの画面を調べる。横スクロールの枠の中は、はみ出しに数えない */
async function check(page, label, width) {
  const result = await page.evaluate(() => {
    // 入力の案内など、エラーではない知らせは数えない
    const element_hidden_text = (text) => text.length === 0;
    const viewport = document.documentElement.clientWidth;
    const insideScroller = (element) => {
      for (let node = element.parentElement; node; node = node.parentElement) {
        const overflow = getComputedStyle(node).overflowX;
        if (node !== document.body && ['auto', 'scroll', 'hidden'].includes(overflow)) return true;
      }
      return false;
    };
    const wide = [];
    for (const element of document.querySelectorAll('body *')) {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      if (style.display === 'none' || box.width === 0 || box.height === 0) continue;
      if (element.closest('[hidden], .scanner, video, svg, [aria-hidden="true"]')) continue;
      if (box.right > viewport + 1 && !insideScroller(element)) {
        wide.push(`${element.tagName.toLowerCase()}.${String(element.className).slice(0, 40)}`);
      }
    }
    // 文字が、ほぼ1文字ずつ改行されていないか（立ち順の札は縦書きなので除く）
    const vertical = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.trim();
      const parent = node.parentElement;
      const skip = '.tag, [hidden], .scanner, script, style, [aria-hidden="true"]';
      if (text.length < 4 || !parent || parent.closest(skip)) continue;
      if (getComputedStyle(parent).display === 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      if (lines >= Math.min(text.length, 6) && lines >= text.length * 0.7) {
        vertical.push(text.slice(0, 14));
      }
    }
    // 画面に出ているエラー（読み込みに失敗した画面）
    const errors = [...document.querySelectorAll('.form-error, [role="alert"]:not(.club-warn)')]
      .map((element) => element.textContent.trim())
      .filter((text) => text.length > 0 && !element_hidden_text(text));
    return {
      errors: [...new Set(errors)].slice(0, 3),
      document: document.documentElement.scrollWidth - viewport,
      wide: [...new Set(wide)].slice(0, 5),
      vertical: [...new Set(vertical)].slice(0, 5),
    };
  });
  if (
    result.document > 0 ||
    result.wide.length > 0 ||
    result.vertical.length > 0 ||
    result.errors.length > 0
  ) {
    problems.push({ width, label, ...result });
  }
  if (SHOTS) {
    await page.screenshot({ path: path.join(OUT, `${width}_${label.replace(/[ /]/g, '_')}.png`) });
  }
}

/** 役職の項目の一覧から、項目を開く。`second` は「大会」の2段目の項目 */
async function openSection(page, name, second) {
  await page.getByRole('button', { name: /役職の項目を開く/ }).click();
  await page.waitForTimeout(500);
  const level = () => page.locator('.drawer').getAttribute('data-level');
  let item;
  if (second) {
    if ((await level()) !== 'tournament') {
      await page.locator('.drawer button.drawer-item', { hasText: '大会' }).first().click();
      await page.waitForTimeout(500);
    }
    item = page.locator('.drawer-second button.drawer-item:not([disabled])', { hasText: name });
  } else {
    if ((await level()) === 'tournament') {
      await page.locator('.drawer-back').click();
      await page.waitForTimeout(500);
    }
    item = page.locator('.drawer-page:not(.drawer-second) button.drawer-item', { hasText: name });
  }
  // その役職に出ない項目・押せない項目は、調べない
  if ((await item.count()) === 0) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    return false;
  }
  await item.first().click();
  await page.waitForTimeout(SETTLE_MS);
  return true;
}

/** 強練の予定：日付のシートと、足すシート */
async function checkSquadSheets(page, who, width) {
  const cell = page.locator('button.club-cell', { hasText: '強練' }).first();
  if ((await cell.count()) > 0) {
    await cell.click();
    await page.waitForTimeout(800);
    await check(page, `${who} 強練の予定 日のシート`, width);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  const add = page.getByRole('button', { name: /強練を足す/ }).first();
  if ((await add.count()) > 0) {
    await add.click();
    await page.waitForTimeout(800);
    await check(page, `${who} 強練の予定 足すシート`, width);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
}

const OFFICER_SECTIONS = [
  '連絡の承認',
  '出欠の判定',
  '立ち順',
  '立ちの記録',
  '部全体の予定',
  '名簿',
  '集計',
  '書き出し',
  '備品の管理',
  '棚卸',
  '練習の時間',
  'アプリの設定',
  '代替わり',
  '罰の管理',
];
const TOURNAMENT_SECTIONS = ['選考', '強練のまとめ', '強練の立ち順', '強練の出欠', '強練の予定'];

for (const width of WIDTHS) {
  for (const { who, studentNo, code, officer } of PEOPLE) {
    if (reissue) execSync(reissue, { stdio: 'ignore' });
    const touch = width < PC_MIN_WIDTH;
    const context = await browser.newContext({
      viewport: { width, height: HEIGHT },
      hasTouch: touch,
      isMobile: touch,
    });
    const page = await context.newPage();
    try {
      await login(page, studentNo, code);
      await check(page, `${who} 打刻`, width);
      for (const tab of ['道場', '的中', '罰', '出欠']) {
        await page.locator('.tabbar .tab', { hasText: tab }).click();
        await page.waitForTimeout(SETTLE_MS);
        await check(page, `${who} ${tab}`, width);
        if (tab === '道場') {
          // 備品：道場の中の入口、探す（在庫・借りている物・自分の記録）、備品のくわしいこと、買い出しリスト
          const inventory = page.getByRole('tab', { name: '備品', exact: true });
          if ((await inventory.count()) > 0) {
            await inventory.click();
            await page.waitForTimeout(SETTLE_MS);
            await check(page, `${who} 道場 備品`, width);
            const browse = page.getByRole('button', { name: /備品を探す/ });
            if ((await browse.count()) > 0) {
              await browse.click();
              await page.waitForTimeout(SETTLE_MS);
              await check(page, `${who} 備品 在庫`, width);
              const row = page.locator('button.inv-row-main').first();
              if ((await row.count()) > 0) {
                await row.click();
                await page.waitForTimeout(SETTLE_MS);
                await check(page, `${who} 備品のくわしいこと`, width);
                await page.getByRole('button', { name: /‹ 備品/ }).click();
              }
              for (const view of [/借りている物/, '自分の記録']) {
                await page.getByRole('tab', { name: view }).click();
                await page.waitForTimeout(SETTLE_MS);
                await check(page, `${who} 備品 ${view}`, width);
              }
              await page.getByRole('button', { name: /‹ 道場/ }).click();
              await page.waitForTimeout(SETTLE_MS);
            }
            const shopping = page.getByRole('button', { name: /買い出しリスト/ });
            if ((await shopping.count()) > 0) {
              await shopping.click();
              await page.waitForTimeout(SETTLE_MS);
              await check(page, `${who} 買い出しリスト`, width);
              await page.getByRole('button', { name: /‹ 備品/ }).click();
            }
          }
          await page.getByRole('tab', { name: '在室', exact: true }).click();
        }
      }
      for (const mode of ['一覧', 'カレンダー']) {
        const button = page.getByRole('button', { name: mode, exact: true });
        if ((await button.count()) === 0) continue;
        await button.click();
        await page.waitForTimeout(SETTLE_MS);
        await check(page, `${who} 出欠 ${mode}`, width);
      }
      // 部の予定だけ（チップ「自分の出欠」を消す）。見たあと、元に戻す
      const selfChip = page.getByRole('button', { name: /自分の出欠/ }).first();
      if ((await selfChip.count()) > 0) {
        await selfChip.click();
        await page.waitForTimeout(SETTLE_MS);
        await check(page, `${who} 出欠 部の予定だけ`, width);
        await selfChip.click();
        await page.waitForTimeout(800);
      }
      // 出欠の押した日の欄（カレンダーの下）
      const day = page.locator('button.cal-cell').first();
      if ((await day.count()) > 0) {
        await day.click();
        await page.waitForTimeout(800);
        await check(page, `${who} 出欠 押した日の欄`, width);
      }
      // 設定（右上の歯車）
      await page.getByRole('button', { name: /設定/ }).first().click();
      await page.waitForTimeout(SETTLE_MS);
      await check(page, `${who} 設定`, width);
      await page
        .locator('.slide-back, button:has-text("戻る"), button:has-text("閉じる")')
        .first()
        .click();
      await page.waitForTimeout(800);
      if (officer) {
        for (const name of OFFICER_SECTIONS) {
          if (!(await openSection(page, name, false))) continue;
          await check(page, `${who} 役職 ${name}`, width);
          if (name === '立ち順') {
            const gear = page.getByRole('button', { name: '自動で並べる' });
            if ((await gear.count()) > 0) {
              await gear.click();
              await page.waitForTimeout(800);
              await check(page, `${who} 立ち順 自動で並べるシート`, width);
              await page.keyboard.press('Escape');
              await page.waitForTimeout(500);
            }
          }
        }
        for (const name of TOURNAMENT_SECTIONS) {
          if (!(await openSection(page, name, true))) continue;
          await check(page, `${who} 大会 ${name}`, width);
          if (name === '強練の予定') {
            await checkSquadSheets(page, who, width);
          }
        }
        await page.getByRole('button', { name: /役職の項目を開く/ }).click();
        await page.waitForTimeout(500);
        await check(page, `${who} 役職の引き出し`, width);
      }
    } catch (error) {
      problems.push({
        width,
        label: `${who} 開けませんでした`,
        error: String(error).slice(0, 200),
      });
    }
    await context.close();
  }
}
await browser.close();

if (problems.length === 0) {
  console.log('はみ出し・文字の縦折れ・開けない画面は、ありませんでした。');
} else {
  for (const problem of problems) {
    const detail = [
      problem.document > 0 ? `ページが横に ${problem.document}px はみ出す` : '',
      problem.wide?.length ? `はみ出す要素：${problem.wide.join('、')}` : '',
      problem.vertical?.length ? `縦に折れた文字：${problem.vertical.join('、')}` : '',
      problem.errors?.length ? `画面に出ているエラー：${problem.errors.join('、')}` : '',
      problem.error ?? '',
    ].filter(Boolean);
    console.log(`幅${problem.width}px ${problem.label}\n  ${detail.join('\n  ')}`);
  }
  console.log(`\n${problems.length} 件の画面に問題があります。`);
  process.exitCode = 1;
}
