"""台灣房市 /housing/（2026-11-27 取代電力頁）。

頁面本身由「規劃台灣房市分頁」做好：housing/page.tpl.html（資料位置是 __DATA__）＋ data/housing/data.json。
這裡只做全站共用的部分：GA、搜尋引擎標籤、分頁小圖示、頂端選單（site_nav）；縣市切換按鈕從原本頁首移到標題那一列。
英、日、韓文版做好之前，只有中文版。
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TITLE = "台灣房市：住宅交易、房價、預售屋與餘屋｜Taiwan Data 台灣數據"


def data():
    return json.loads((ROOT / "data/housing/data.json").read_text(encoding="utf-8"))


def describe(d):
    """搜尋結果的說明：最新一季的交易件數與單價（跟頁面上的數字卡同一個算法）。"""
    t = d["tx"]["全國"]
    q = d["txSeasons"][-1]
    n = t["A"][-1] + t["B"][-1]
    u = (t["Au"][-1] * t["A"][-1] + t["Bu"][-1] * t["B"][-1]) / n
    return (f"台灣房市最新官方數字：{q} 全國住宅交易 {n:,} 件，單價中位數每坪 {u:.1f} 萬元。"
            "成屋與預售屋單價、預售備查與解約、建照開工使照、新建餘屋、房貸與房屋稅收，各縣市都能切換。")


def page(meta, nav):
    d = data()
    s = (ROOT / "housing/page.tpl.html").read_text(encoding="utf-8")
    s = s.replace("__DATA__", json.dumps(d, ensure_ascii=False), 1)
    # 1. <head>：換成全站同一套（GA、標題、說明、canonical、og、分頁小圖示、字型）
    a = s.index("<head>") + len("<head>")
    b = s.index("</title>") + len("</title>")
    s = s[:a] + "\n" + meta(TITLE, describe(d), "https://taiwandata.info/housing/") + s[b:]
    s = s.replace('<html lang="zh-Hant">', '<html lang="zh-Hant-TW">', 1)
    # 2. 頁首：換成全站共用的選單；縣市切換按鈕（#chips）搬到標題那一列的最右邊
    top = re.search(r'<header class="top">.*?</header>', s, re.S)
    chips = re.search(r'<div class="chips" id="chips"></div>', top.group(0)).group(0)
    bar = (":root{--surface:var(--card);--chip:var(--band)}"  # 選單用的顏色名稱，對到房市頁自己的
           ".hd .chips{order:0}")
    s = s[:top.start()] + f"<style>{bar}</style>\n" + nav + s[top.end():]
    hd = s.index('<div class="hd">')
    end = s.index("</div>", hd)
    s = s[:end] + chips + s[end:]
    return s


def build(out, meta, nav):
    d = out / "housing"
    d.mkdir(parents=True, exist_ok=True)
    (d / "index.html").write_text(page(meta, nav), encoding="utf-8")
    return ["https://taiwandata.info/housing/"]
