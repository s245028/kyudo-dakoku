#!/bin/bash
# 使い方: scripts/deploy-dev.sh
# 開発用の Supabase（kyudo-dakoku-dev）に、マイグレーションと Edge Functions を反映する。
# 本番には流さない。つないでいるプロジェクトの名前が違えば止まる
set -euo pipefail
cd "$(dirname "$0")/.."

linked=supabase/.temp/linked-project.json
if ! grep -q '"name":"kyudo-dakoku-dev"' "$linked" 2>/dev/null; then
  echo "つないでいるプロジェクトが kyudo-dakoku-dev ではありません。反映しません" >&2
  exit 1
fi
pnpm exec supabase db push --remote --yes
pnpm exec supabase functions deploy --use-api --remote --yes
