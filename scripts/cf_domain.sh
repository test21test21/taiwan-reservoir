#!/usr/bin/env bash
# taiwandata.info 的網址指向：GitHub Pages ↔ Cloudflare Pages。只動根網域和 www 的 A／AAAA／CNAME，
# 信箱（MX）、驗證用 TXT 都不碰。
#   bash scripts/cf_domain.sh status    看目前的 DNS 和 Cloudflare Pages 網域狀態
#   bash scripts/cf_domain.sh switch    改指向 Cloudflare Pages
#   bash scripts/cf_domain.sh rollback  改回 GitHub Pages（repo 還是公開時才有用）
set -euo pipefail
MODE="${1:-status}"
DOMAIN=taiwandata.info
PROJECT="${CF_PROJECT:-taiwandata}"
API=https://api.cloudflare.com/client/v4
AUTH="Authorization: Bearer ${CLOUDFLARE_API_TOKEN:?沒有 CLOUDFLARE_API_TOKEN}"
JSON="Content-Type: application/json"
cf() { curl -fsS -H "$AUTH" -H "$JSON" "$@"; }

ACC="${CLOUDFLARE_ACCOUNT_ID:-$(cf "$API/accounts" | jq -r '.result[0].id')}"
echo "::add-mask::$ACC"
ZONE=$(cf "$API/zones?name=$DOMAIN" | jq -r '.result[0].id')
[ -n "$ZONE" ] && [ "$ZONE" != null ] || { echo "::error::找不到 $DOMAIN 的區域，Token 要有 區域：讀取、DNS：編輯"; exit 1; }
echo "::add-mask::$ZONE"
PROJ="$API/accounts/$ACC/pages/projects/$PROJECT"
SUB=$(cf "$PROJ" | jq -r '.result.subdomain')

show() {
  echo "== DNS（根網域、www）=="
  cf "$API/zones/$ZONE/dns_records?per_page=100" |
    jq -r --arg d "$DOMAIN" '.result[] | select((.name==$d or .name=="www."+$d) and (.type=="A" or .type=="AAAA" or .type=="CNAME")) | "\(.type)\t\(.name)\t\(.content)\tproxied=\(.proxied)"'
  echo "== Cloudflare Pages 網域（$SUB）=="
  cf "$PROJ/domains" | jq -r '.result[] | "\(.name)\t\(.status)\t\(.verification_data.status // "")"'
}

# 刪掉某個名稱的 A／AAAA／CNAME，再新增一筆
set_records() {  # name type content proxied [more content...]
  local name=$1 type=$2 proxied=$3; shift 3
  for id in $(cf "$API/zones/$ZONE/dns_records?name=$name&per_page=100" |
              jq -r '.result[] | select(.type=="A" or .type=="AAAA" or .type=="CNAME") | .id'); do
    cf -X DELETE "$API/zones/$ZONE/dns_records/$id" -o /dev/null
  done
  for c in "$@"; do
    cf -X POST "$API/zones/$ZONE/dns_records" \
      -d "{\"type\":\"$type\",\"name\":\"$name\",\"content\":\"$c\",\"proxied\":$proxied,\"ttl\":1}" -o /dev/null
    echo "  $type $name → $c（proxied=$proxied）"
  done
}

case "$MODE" in
  status) show ;;
  switch)
    [ -n "$SUB" ] && [ "$SUB" != null ] || { echo "::error::Cloudflare Pages 專案還沒建立"; exit 1; }
    code=$(curl -s -o /dev/null -w '%{http_code}' "https://$SUB/")
    [ "$code" = 200 ] || { echo "::error::https://$SUB/ 回應 $code，先不切換"; exit 1; }
    for d in "$DOMAIN" "www.$DOMAIN"; do
      cf "$PROJ/domains" | jq -e --arg d "$d" '.result[] | select(.name==$d)' >/dev/null ||
        cf -X POST "$PROJ/domains" -d "{\"name\":\"$d\"}" -o /dev/null
    done
    echo "目前（切換前）："; show
    set_records "$DOMAIN" CNAME true "$SUB"
    set_records "www.$DOMAIN" CNAME true "$SUB"
    # 讓 Cloudflare 重新驗證網域
    for d in "$DOMAIN" "www.$DOMAIN"; do cf -X PATCH "$PROJ/domains/$d" -o /dev/null || true; done
    for i in $(seq 1 30); do
      st=$(cf "$PROJ/domains" | jq -r '[.result[] | select(.status!="active")] | length')
      [ "$st" = 0 ] && break
      sleep 20
    done
    echo "切換後："; show
    ;;
  rollback)
    set_records "$DOMAIN" A false 185.199.108.153 185.199.109.153 185.199.110.153 185.199.111.153
    set_records "www.$DOMAIN" CNAME false "test21test21.github.io"
    show
    ;;
  *) echo "用法：status | switch | rollback"; exit 1 ;;
esac
