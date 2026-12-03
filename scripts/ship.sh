#!/bin/bash
# 使い方: scripts/ship.sh <ブランチ> <PRの題> <PRの本文のファイル>
# コミット済みのブランチを push して PR にし、GitHub Actions と Vercel の成功を待ち、マージして main に戻る。
# 環境変数:
#   PRE_MERGE        マージの前に実行するスクリプト（開発用 Supabase への反映なら scripts/deploy-dev.sh）
#   MERGE_TRAILER    マージコミットの本文に付ける行
#   MERGE_AUTHOR_EMAIL  マージコミットの作者のメール（なければ git の設定）
# 公開するのは、利用者が「反映して」と言ったときだけ
set -euo pipefail
cd "$(dirname "$0")/.."

branch=${1:?ブランチを指定してください}
title=${2:?PRの題を指定してください}
body=${3:?PRの本文のファイルを指定してください}
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)

git diff --quiet && git diff --cached --quiet || { echo "コミットしていない変更があります" >&2; exit 1; }

# 公開リポジトリに入れてはいけないものが、差分にないか確かめる。
# 入口QRの形・service role キーの形のほか、個別の値は .git/info/forbidden-patterns（1行1パターン、コミットされない）に書く
patterns=('KYUDO-DOJO:[0-9a-f]{8,}' 'sb_secret_[A-Za-z0-9_-]{10,}')
if [[ -f .git/info/forbidden-patterns ]]; then
  while IFS= read -r line; do [[ -n $line ]] && patterns+=("$line"); done <.git/info/forbidden-patterns
fi
pattern=$(IFS='|'; echo "${patterns[*]}")
if git log -p origin/main..HEAD | grep -qE "$pattern"; then
  echo "公開してはいけない値が差分に含まれています" >&2
  exit 1
fi

git push -q -u origin "$branch" 2>&1 | grep -v '^remote' || true
gh pr view "$branch" --json state --jq .state 2>/dev/null | grep -q OPEN \
  || gh pr create --base main --head "$branch" --title "$title" --body-file "$body"

sha=$(git rev-parse HEAD)
for _ in $(seq 1 90); do
  ci=$(gh api "repos/$repo/commits/$sha/check-runs" --jq '[.check_runs[] | select(.app.slug=="github-actions")] | if length==0 then "wait" elif any(.status!="completed") then "wait" elif all(.conclusion=="success") then "success" else "failure" end')
  vercel=$(gh api "repos/$repo/commits/$sha/status" --jq '[.statuses[] | select(.context=="Vercel")][0].state // "wait"')
  [[ $ci != wait && $vercel != wait && $vercel != pending ]] && break
  sleep 5
done
echo "ci=$ci vercel=$vercel"
[[ $ci == success && $vercel == success ]] || exit 1

# 自動チェックの成功後、マージの前に開発用の Supabase へ反映する（画面だけの変更なら不要）
if [[ -n ${PRE_MERGE:-} ]]; then bash "$PRE_MERGE" </dev/null; fi

merge_args=(--merge --match-head-commit "$sha")
[[ -n ${MERGE_AUTHOR_EMAIL:-} ]] && merge_args+=(--author-email "$MERGE_AUTHOR_EMAIL")
[[ -n ${MERGE_TRAILER:-} ]] && merge_args+=(--body "$MERGE_TRAILER")
gh pr merge "$branch" "${merge_args[@]}"
git switch -q main && git pull -q --ff-only && git log --oneline -1
