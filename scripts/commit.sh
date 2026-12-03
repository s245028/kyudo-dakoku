#!/bin/bash
# 使い方: scripts/commit.sh <メッセージのファイル> <コミットするファイル>...
# 書式・lint・型・テスト・ビルド（pnpm check）が通ったら、指定したファイルだけをコミットする。
# ほかのツールや人が同じフォルダで編集している変更を、巻き込まないため。
# 全部をコミットするときだけ ALL=1 を付ける。
# 環境変数:
#   COMMIT_TRAILER  メッセージの末尾に付ける行（例: Co-Authored-By: ...）。なければ付けない
#   GIT_AUTHOR_NAME / GIT_AUTHOR_EMAIL  なければ、いまの git の設定を使う
set -euo pipefail

message=${1:?メッセージのファイルを指定してください}
shift
if [[ $# -eq 0 && ${ALL:-} != 1 ]]; then
  echo "コミットするファイルを指定してください（全部なら ALL=1）" >&2
  exit 1
fi

log=$(mktemp)
pnpm format >/dev/null
pnpm check >"$log" 2>&1 || { grep -v '^$' "$log" | tail -40; exit 1; }

if [[ ${ALL:-} == 1 ]]; then git add -A; else git add -- "$@"; fi

full=$(mktemp)
cat "$message" >"$full"
[[ -n ${COMMIT_TRAILER:-} ]] && printf '\n%s\n' "$COMMIT_TRAILER" >>"$full"
git commit -q -F "$full"
git log --oneline -1
