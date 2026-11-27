"""台灣房市 /housing/、/en/housing/、/jp/housing/、/kr/housing/（2026-11-27 取代電力頁）。

頁面本身由「規劃台灣房市分頁」做好：housing/page.tpl.html（中文）與 housing/{en,jp,kr}/page.tpl.html（資料位置是 __DATA__）
＋ data/housing/data.json（四種語言共用，資料鍵是中文）。
這裡只做全站共用的部分：GA、搜尋引擎標籤（含 hreflang）、分頁小圖示、頂端選單（site_nav）；縣市切換按鈕從原本頁首移到標題那一列。
另外補幾條讓窄手機不斷行的樣式（Shane 2026-11-27：「不要留白 不要斷行」）。
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://taiwandata.info"
DIR = {"zh": "", "en": "en/", "ja": "jp/", "ko": "kr/"}
HTML_LANG = {"zh": "zh-Hant-TW", "en": "en", "ja": "ja", "ko": "ko"}
TITLE = {
    "zh": "台灣房市：住宅交易、房價、預售屋與餘屋｜Taiwan Data 台灣數據",
    "en": "Taiwan Housing: Home Sales, Prices, Presales and Unsold Homes | Taiwan Data",
    "ja": "台湾の住宅市場：住宅取引・価格・プレセール・在庫｜Taiwan Data 台湾データ",
    "ko": "대만 주택시장: 주택 거래·가격·분양·미분양｜Taiwan Data 대만 데이터",
}
# 窄手機（Shane 2026-11-27「不要斷行」）：數字卡改一欄（卡片裡的小字和「較上期」標籤才放得下），表頭不換行，圖例字小一點
FIX = ("@media(max-width:380px){.kpis{grid-template-columns:minmax(0,1fr)}.kpi{grid-template-columns:minmax(0,1fr) auto;gap:2px 14px}"
       ".kpi .yo{order:0;grid-row:span 2;display:block;text-align:center;padding-left:14px;border-left:1.5px solid var(--line);min-width:108px}"
       ".kpi .yo>span{margin:0 0 4px}.kpi .yo b{font-size:17px}}"  # 一欄時增減放右邊（和平板一樣），卡片右半不留白
       "th{white-space:nowrap}")
# 圖例在窄手機的縮小由房市頁自己的樣式處理（2026-11-27 13:53 版）


def data():
    return json.loads((ROOT / "data/housing/data.json").read_text(encoding="utf-8"))


def describe(d, lang):
    """搜尋結果的說明：最新一季的交易件數與單價（跟頁面上的數字卡同一個算法）。"""
    t = d["tx"]["全國"]
    q = d["txSeasons"][-1]
    n = t["A"][-1] + t["B"][-1]
    u = (t["Au"][-1] * t["A"][-1] + t["Bu"][-1] * t["B"][-1]) / n
    if lang == "en":
        return (f"Latest official figures on Taiwan's housing market: {n:,} home sales across Taiwan in {q}, "
                f"median price NT${u:.1f}0,000 per ping. Existing and presale prices, presale filings and cancellations, "
                "building permits, unsold new homes, mortgages and housing taxes, by city and county.").replace(f"NT${u:.1f}0,000", f"NT${u * 10000:,.0f}")
    if lang == "ja":
        return (f"台湾の住宅市場の最新公式統計：{q} の全国住宅取引 {n:,} 件、価格の中央値は1坪 {u:.1f} 万台湾ドル。"
                "既存住宅とプレセールの価格、プレセール届出と解約、建築許可、新築在庫、住宅ローン、住宅関連税収を県市別に表示。")
    if lang == "ko":
        return (f"대만 주택시장 최신 공식 통계: {q} 전국 주택 거래 {n:,}건, 평당 가격 중앙값 {u:.1f}만 NT$. "
                "기존 주택과 분양 가격, 분양 신고와 해약, 건축 허가, 신축 미분양, 주택담보대출, 주택 관련 세수를 시·현별로 볼 수 있습니다.")
    return (f"台灣房市最新官方數字：{q} 全國住宅交易 {n:,} 件，單價中位數每坪 {u:.1f} 萬元。"
            "成屋與預售屋單價、預售備查與解約、建照開工使照、新建餘屋、房貸與房屋稅收，各縣市都能切換。")


def page(lang, meta, nav, d):
    tpl = ROOT / "housing" / DIR[lang] / "page.tpl.html"
    s = tpl.read_text(encoding="utf-8")
    s = s.replace("__DATA__", json.dumps(d, ensure_ascii=False), 1)
    url = f"{SITE}/{DIR[lang]}housing/"
    # 1. <head>：換成全站同一套（GA、標題、說明、canonical、hreflang、og、分頁小圖示、字型）
    a = s.index("<head>") + len("<head>")
    b = s.index("</title>") + len("</title>")
    s = s[:a] + "\n" + meta(TITLE[lang], describe(d, lang), url, lang=lang, path="/housing/") + s[b:]
    s = re.sub(r'<html lang="[^"]*">', f'<html lang="{HTML_LANG[lang]}">', s, count=1)
    # 2. 頁首：換成全站共用的選單；縣市切換按鈕（#chips）搬到標題那一列的最右邊
    top = re.search(r'<header class="top">.*?</header>', s, re.S)
    chips = re.search(r'<div class="chips" id="chips"></div>', top.group(0)).group(0)
    bar = (":root{--surface:var(--card);--chip:var(--band)}"  # 選單用的顏色名稱，對到房市頁自己的
           ".hd .chips{order:0}" + FIX)
    s = s[:top.start()] + f"<style>{bar}</style>\n" + nav(lang, "/housing/") + s[top.end():]
    hd = s.index('<div class="hd">')
    end = s.index("</div>", hd)
    s = s[:end] + chips + s[end:]
    return s


def build(out, meta, nav):
    """nav(lang, path)：頂端選單。回傳四種語言的網址（給 sitemap）。"""
    d = data()
    urls = []
    for lang in ("zh", "en", "ja", "ko"):
        p = out / DIR[lang] / "housing"
        p.mkdir(parents=True, exist_ok=True)
        (p / "index.html").write_text(page(lang, meta, nav, d), encoding="utf-8")
        urls.append(f"{SITE}/{DIR[lang]}housing/")
    return urls
