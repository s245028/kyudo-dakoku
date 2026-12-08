# 開発のセットアップと運用手順

アプリの概要と設計の考え方は、リポジトリ直下の [README](../README.md) にあります。このファイルは、動かすための手順書です。

- **現在動いている版**：Google スプレッドシート + Apps Script + GitHub Pages（このリポジトリ直下の `index.html`）。仕組みと運用は `legacy/README.md`。
- **これからの版**：Supabase + Vercel に移行中。計画は `docs/supabase-migration.md`、開発ルールは `AGENTS.md`。

| 場所 | 中身 |
|---|---|
| `index.html` | 現在 GitHub Pages で公開中のアプリ（切り替えが終わるまで残す） |
| `legacy/` | 現行の Apps Script（`Code.gs`）、アプリ、手順書。参照専用 |
| `docs/` | 改修計画、実機での確認手順（`manual-checks.md`） |
| `apps/web/` | 新しいアプリ（Vite + React + TypeScript） |
| `packages/core/` | 業務ロジック（純粋な TypeScript）とテスト |
| `supabase/` | データベースの定義、テスト、Supabase CLI の設定 |

入口QRの中身と印刷用の画像は、このリポジトリに置きません。公開リポジトリなので、値が分かると道場の外から打刻できるおそれがあるためです。現行の値はスプレッドシートの設定シートにあります。

## 開発のセットアップ

必要なもの：Node.js 24、Docker（ローカルの Supabase を動かすとき）。pnpm は Node.js 同梱の Corepack で入ります。

```sh
corepack enable          # 初回だけ。package.json に書いた版の pnpm が使えるようになる
pnpm install
pnpm exec supabase start # ローカルの Supabase（データベースと Edge Function）
pnpm --filter web dev    # http://localhost:5173
```

アプリの接続先は `apps/web/.env.local` に書きます。`apps/web/.env.example` をコピーし、キーには `pnpm exec supabase status` に出る Publishable key を入れます。ローカルの入口QRの中身は `LOCAL-TEST-QR` です。

Edge Function のファイルを作り直したり、ブランチを切り替えたあとに「Worker failed to boot」が出る場合は、`supabase stop` のあと `supabase start` し直します。

| コマンド | 内容 |
|---|---|
| `pnpm test` | 業務ロジックと画面のテスト |
| `pnpm test:db` | データベースのテスト（先に `pnpm exec supabase start`。ローカルのデータは消える） |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | 型チェック |
| `pnpm format` | Prettier で整形 |
| `pnpm check` | CI と同じ確認（整形・lint・型・テスト・ビルド） |

Supabase CLI はリポジトリに含まれるので、別のインストールは不要です。

```sh
pnpm exec supabase start      # ローカルの Supabase を起動
pnpm exec supabase db reset   # マイグレーションと seed を適用し直す
pnpm exec supabase stop
```

設定ファイルは `supabase/config.jsonc` です。

接続済みの開発用プロジェクトには、次のコマンドでマイグレーションを反映します。

```sh
pnpm exec supabase db push --remote              # マイグレーション
pnpm exec supabase functions deploy --use-api --remote       # Edge Functions
```

Vercel の環境変数（Production と Preview）には `VITE_SUPABASE_URL` と `VITE_SUPABASE_PUBLISHABLE_KEY` を設定します。今の `kyudo-dakoku` は、どちらも開発用プロジェクトにつなぎます。本番は2つ目の Vercel プロジェクトでつなぎ、本番の Supabase へは `scripts/deploy-prod.sh` で流します（`docs/production-cutover.md`）。

`supabase start` が PostgREST のイメージを取得できないときは、`supabase/.temp/rest-version`（接続時に作られるキャッシュ）を削除してから実行します。

## 新しいアプリの初期設定（環境ごとに1回）

Supabase の管理画面の **SQL Editor** で実行します。`'…'` の中を書き換えます。値はリポジトリやチャットに残さないでください。

```sql
-- 入口QRの中身（現行の値は、スプレッドシートの設定シートの「入口QR」）
update public.settings set value = to_jsonb('ここに入口QRの中身'::text) where key = 'entranceQr';

-- 最初の主将（先にアプリから部員登録しておく）
update public.members set approved = true, role = 'captain' where student_no = '学生番号';

-- 夜の自動処理の呼び出し先
select vault.create_secret('https://<プロジェクトID>.supabase.co/functions/v1/nightly', 'nightly_url');
```

2人目以降の承認や役職の変更は、主将がアプリの名前の左の3本線 →「名簿」で行います。管理者は役職と別の指定で、管理者の人が名簿で付けます。罰の統計は、主将・副務・男女の副将が3本線 →「集計」で見られます。

### 的中の記録を始める

1. 主将か管理者が3本線 →「アプリの設定」の「的中の記録を始める日」を入れて保存します。空の間は記録できません。
2. 部員は下の「的中」タブで記録します。一射ずつ○×を入れるか、「採点簿などの記録を入力」でその日の射数と的中数を入れます。同じ日の同じ区分は1件で、足し算にはなりません。
3. 順位は同じタブの「記録・順位」、部全体の数は3本線 →「集計」の「的中」で見ます。張り出す紙は3本線 →「書き出し」で、印刷用の画面か Excel を出します。

記録を間違えたときは、本人か副務・管理者が、順位の名前 → 日付 の順に押して直します。詳しい決まりは `docs/supabase-migration.md` の 2.9 にあります。

部員にアプリのリンクを LINE で送るときは、末尾に `?openExternalBrowser=1` をつけます（例：`https://kyudo-dakoku.vercel.app/?openExternalBrowser=1`）。LINE の中のブラウザは保存場所が別なので、そこでは登録できないようにしています。

### 開発用の管理者（本番では作らない）

部員ではないログインで、管理画面・在室・罰を使えます。

1. Supabase の **Authentication → Users → Add user → Create new user** で、メールアドレスと推測されにくい長いパスワードを入れ、**Auto Confirm User** をオンにして作ります。
2. SQL Editor で、そのアカウントを管理者にします。

```sql
insert into public.admins (auth_user_id)
select id from auth.users where email = 'メールアドレス';
```

3. アプリの部員登録画面か、右上の歯車（設定）の下にある **管理者ログイン** から入ります。戻るときは **ログアウト** を押します。

権限を外すときは `delete from public.admins;` を実行します。
夜の自動処理が動いたかは、3本線 →「出欠の判定」の下に表示されます。

一時停止対策は、GitHub の **Settings → Secrets and variables → Actions → Variables** に `SUPABASE_URL` と `SUPABASE_PUBLISHABLE_KEY` を追加すると動きます。**Actions** の「Keep Supabase awake」を **Run workflow** で実行して確認できます。

出欠の判定と自動の罰は、アプリの設定の「出欠の判定と自動の罰を始める日」（`judgeStartDate`）になるまで動かない。新しい環境では空のままにして、運用を始める日に主将が入れる（打刻は、空の間もできる）。

## CI と公開

- GitHub Actions（`.github/workflows/ci.yml`）が、プルリクエストと main への反映で `pnpm check` と同じ確認をします。
- Vercel は初回だけ、管理画面の **Add New → Project** でこのリポジトリを取り込みます。**Root Directory はリポジトリ直下のまま**にします（ビルドの設定は `vercel.json` にあります）。以後はプルリクエストごとに確認用URLが出て、main への反映で本番が更新されます。
