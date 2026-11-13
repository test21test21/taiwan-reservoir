#!/usr/bin/env python3
"""Cloudflare Pages 每次建置都從乾淨的程式碼開始，所以先把「上一版網站」公開的 data/ 抓回來，
接著抓新資料、累積歷史，再產生網站。網站本身就是資料的存放處（另外每天備份到 R2）。

用法：python3 scripts/restore_state.py https://taiwandata.info
只用 Python 標準函式庫。抓不到的檔案就沿用程式碼裡的版本。"""
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
TW = timezone(timedelta(hours=8))


def wanted():
    paths = set()
    for d, _, files in os.walk(os.path.join(ROOT, "data")):
        for f in files:
            paths.add(os.path.relpath(os.path.join(d, f), ROOT).replace(os.sep, "/"))
    today = datetime.now(TW).date()
    for i in range(46):  # 近 45 天的每日快照（網頁畫趨勢用）
        paths.add(f"data/snapshots/{today - timedelta(days=i)}.json")
    for m in {today.strftime("%Y-%m"), (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")}:
        paths.add(f"data/power/hourly/{m}.csv")
    return sorted(paths)


def get(site, path):
    url = f"{site.rstrip('/')}/{path}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "taiwandata-build/1.0", "Cache-Control": "no-cache"})
        with urllib.request.urlopen(req, timeout=30) as r:
            if r.status != 200 or "text/html" in (r.headers.get("content-type") or ""):
                return path, None  # 404 頁會回 HTML，不能當成資料
            return path, r.read()
    except Exception:  # noqa: BLE001
        return path, None


def main():
    site = sys.argv[1] if len(sys.argv) > 1 else "https://taiwandata.info"
    paths = wanted()
    ok = 0
    with ThreadPoolExecutor(8) as ex:
        for path, body in ex.map(lambda p: get(site, p), paths):
            if not body:
                continue
            dest = os.path.join(ROOT, path)
            # 安全：只寫進 data/ 底下
            if not os.path.abspath(dest).startswith(os.path.abspath(os.path.join(ROOT, "data")) + os.sep):
                continue
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            # 避免把比較舊的歷史蓋掉：history.csv 這類只增不減的檔案，網站版比較短就不用
            if path.endswith(".csv") and os.path.exists(dest) and len(body) < 0.9 * os.path.getsize(dest):
                print(f"  略過 {path}：網站版比程式碼裡的短很多", file=sys.stderr)
                continue
            with open(dest, "wb") as f:
                f.write(body)
            ok += 1
    print(f"還原 {ok}/{len(paths)} 個資料檔（來源 {site}）")


if __name__ == "__main__":
    main()
