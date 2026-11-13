#!/usr/bin/env bash
# Cloudflare Pages 的建置指令（取代原本 GitHub Actions 的「更新水庫資料並部署」）。
# Pages 設定：Build command = bash scripts/cf_build.sh ；Build output directory = _site
# 由 taiwandata-updater Worker 每 2 小時呼叫 Deploy Hook 觸發；程式碼有更新時也會觸發。
# 任何一個資料來源失敗都不會讓整個建置失敗：那一頁沿用上一版的數字。
set -u
cd "$(dirname "$0")/.."
SITE_URL="${SITE_URL:-https://taiwandata.info}"
HOUR=$(date -u +%H)
# 出生、航班、旅客每天抓一次：每天 UTC 0 點到 2 點之間的那次建置（台灣早上 8 到 10 點），或手動 FULL=1
DAILY=""
if [ "${FULL:-}" = "1" ] || [ "$HOUR" -lt 2 ]; then DAILY=1; fi
export POWER_FULL="${FULL:-}"

step() { # step 名稱 秒數 指令...
  local name="$1" secs="$2"; shift 2
  echo "== $name"
  timeout "$secs" "$@" || echo "::warning:: $name 沒有成功（沿用上一版）"
}

python3 --version
step "還原上一版的資料" 180 python3 scripts/restore_state.py "$SITE_URL"
step "水利署水庫" 300 python3 scripts/fetch_reservoirs.py
step "台電" 240 python3 scripts/fetch_power.py
if [ -n "$DAILY" ]; then
  step "戶政司出生、死亡" 360 python3 scripts/fetch_births.py
  step "民航局航班" 360 python3 scripts/fetch_flights.py
  step "觀光署旅客" 240 python3 scripts/fetch_travel.py
fi

echo "== 產生網站"
rm -rf _site && mkdir _site
cp index.html og.png favicon.ico favicon-32.png apple-touch-icon.png icon-192.png _site/
cp -r reservoir data _site/
python3 scripts/build_pages.py _site   # 這一步失敗就讓建置失敗，Cloudflare 會繼續用上一版網站
find _site -type f | wc -l

if [ -n "$DAILY" ]; then
  step "通知搜尋引擎（IndexNow）" 120 python3 scripts/indexnow.py _site/sitemap.xml
fi
echo "完成 $(TZ=Asia/Taipei date '+%Y-%m-%d %H:%M')"
