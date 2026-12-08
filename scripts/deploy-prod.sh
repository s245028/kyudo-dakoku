#!/bin/bash
# 使い方: scripts/deploy-prod.sh
# 本番の Supabase（kyudo-dakoku-prod）に、開発用で確認済みのマイグレーションと Edge Functions を反映する。
# 先に scripts/deploy-dev.sh で開発用に流して確かめてから使う。終わったら開発用につなぎ直す。
#   pnpm exec supabase link --project-ref <本番のプロジェクトID>   # 実行の前
#   pnpm exec supabase link --project-ref <開発用のプロジェクトID> # 実行のあと
# つないでいるプロジェクトの名前が kyudo-dakoku-prod でなければ止まる。流す前に一覧を見せ、「本番」と打つまで流さない
set -euo pipefail
cd "$(dirname "$0")/.."

linked=supabase/.temp/linked-project.json
if ! grep -q '"name":"kyudo-dakoku-prod"' "$linked" 2>/dev/null; then
  echo "つないでいるプロジェクトが kyudo-dakoku-prod ではありません。反映しません" >&2
  exit 1
fi

echo "本番に流れるマイグレーション："
pnpm exec supabase db push --remote --dry-run
read -r -p "本番に反映するなら「本番」と入力してください: " answer
if [[ $answer != 本番 ]]; then
  echo "反映しませんでした" >&2
  exit 1
fi
pnpm exec supabase db push --remote --yes
pnpm exec supabase functions deploy --use-api --remote --yes
echo "反映しました。開発用につなぎ直してください（pnpm exec supabase link --project-ref <開発用のプロジェクトID>）"
