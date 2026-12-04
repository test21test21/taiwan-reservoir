// 瀏覽器端：各水庫小頁用 R2 裡最新的水庫資料重畫（和 Python 版逐字相同）。
import { load, histOf, page, context } from "./reservoir_page.js";

(async function () {
  try {
    const m = location.pathname.match(/^\/(?:(en|jp|kr)\/)?reservoir\/(\d+)\/$/);
    if (!m) return;
    const lang = { en: "en", jp: "ja", kr: "ko" }[m[1]] || "zh";
    const id = m[2];
    const get = (f) => fetch("/data/" + f, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);  // 台灣日期（歷年同日用）
    const [lat, hist, info, al, sd] = await Promise.all(["latest.json", "history.csv", "reservoir_info.json", "alert.json", "reservoir/sameday/" + today.slice(5) + ".json"].map(get));
    if (!lat || !hist) return;
    const d = load(lat, hist, info);
    const r = d.latest.reservoirs.find((x) => x.id === id && x.name);
    if (!r) return; // 這座水庫這次沒有資料：保留原本的頁面
    let alert = null;
    try { alert = al ? JSON.parse(al) : null; } catch (e) { alert = null; }
    const ctx = context(d.latest, lang);
    let same = null;
    try { const doc = sd ? JSON.parse(sd) : null; if (doc && doc[id]) same = { md: today.slice(5), year: today.slice(0, 4), years: doc[id] }; } catch (e) { same = null; }
    const o = page(r, d.info[id], histOf(hist, id), alert, ctx.byRegion[r.region], ctx.updated, lang, same);
    const wrap = document.querySelector(".wrap");
    if (!wrap) return;
    wrap.innerHTML = o.body;
    document.title = o.title;
    for (const [sel, v] of [['meta[name="description"]', o.desc], ['meta[property="og:description"]', o.desc], ['meta[property="og:title"]', o.title]]) {
      const el = document.querySelector(sel);
      if (el) el.setAttribute("content", v);
    }
  } catch (e) {
    console.log("水庫頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
