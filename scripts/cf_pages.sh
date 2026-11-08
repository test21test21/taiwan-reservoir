#!/usr/bin/env bash
# 把 _site 部署到 Cloudflare Pages（專案 taiwandata）。第一次執行會自動建立專案。
# 需要 GitHub Secret：CLOUDFLARE_API_TOKEN（權限：帳號 Cloudflare Pages 編輯；taiwandata.info 的 DNS 編輯、區域讀取）。
# CLOUDFLARE_ACCOUNT_ID 可不設：只有一個帳號時自動查。
#   bash scripts/cf_pages.sh _site
set -euo pipefail
SITE_DIR="${1:-_site}"
PROJECT="${CF_PROJECT:-taiwandata}"
API=https://api.cloudflare.com/client/v4
AUTH="Authorization: Bearer ${CLOUDFLARE_API_TOKEN:?沒有 CLOUDFLARE_API_TOKEN}"

if [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  CLOUDFLARE_ACCOUNT_ID=$(curl -fsS -H "$AUTH" "$API/accounts" | jq -r '.result[0].id // empty')
  [ -n "$CLOUDFLARE_ACCOUNT_ID" ] || { echo "::error::查不到 Cloudflare 帳號，Token 權限不對"; exit 1; }
fi
export CLOUDFLARE_ACCOUNT_ID
echo "::add-mask::$CLOUDFLARE_ACCOUNT_ID"

P="$API/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects"
if ! curl -fsS -H "$AUTH" "$P/$PROJECT" -o /dev/null; then
  echo "建立 Cloudflare Pages 專案 $PROJECT"
  curl -fsS -X POST -H "$AUTH" -H "Content-Type: application/json" "$P" \
    -d "{\"name\":\"$PROJECT\",\"production_branch\":\"main\"}" -o /dev/null
fi

npx --yes wrangler@4 pages deploy "$SITE_DIR" --project-name "$PROJECT" --branch main --commit-dirty=true

SUB=$(curl -fsS -H "$AUTH" "$P/$PROJECT" | jq -r '.result.subdomain')
echo "Cloudflare 網址：https://$SUB"
echo "subdomain=$SUB" >> "${GITHUB_OUTPUT:-/dev/null}"
