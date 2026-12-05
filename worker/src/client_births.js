// 瀏覽器端：出生死亡頁用 R2 裡最新的 monthly.csv 重畫（和 Python 版逐字相同）；資料沒變就什麼都不做。
import { load, page, pageData, setLang, SLUGS } from "./births_page.js";
import { JS } from "./births_assets.js";

(async function () {
  try {
    const mt = location.pathname.match(/^\/(?:(en|jp|kr)\/)?births\/(?:([a-z-]+)\/)?$/);
    if (!mt) return;
    const lang = { en: "en", jp: "ja", kr: "ko" }[mt[1]] || "zh";
    const slug = mt[2] || "";
    const name = slug ? Object.keys(SLUGS).find((c) => SLUGS[c] === slug) : "全台";
    if (!name) return;
    const old = document.getElementById("bd-data"), wrap = document.querySelector(".wrap");
    if (!old || !wrap) return;
    const csv = await fetch("/data/births/monthly.csv", { cache: "no-cache" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    if (!csv) return;
    const { data, pop } = load(csv);
    if (!data[name]) return;
    setLang(lang);
    if (pageData(data, pop, name, slug) === old.textContent) return; // 沒有新月份：保留原本的頁面
    const shapes = await fetch("/reservoir/taiwan-map.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!shapes) return;
    const o = page(shapes, data, pop, name, slug);
    const box = document.createElement("div");
    box.innerHTML = o.wrap;
    const fresh = box.firstElementChild;
    if (!fresh) return;
    wrap.replaceWith(fresh);
    old.textContent = o.json;
    document.title = o.title;
    for (const [sel, v] of [['meta[name="description"]', o.desc], ['meta[property="og:description"]', o.desc], ['meta[property="og:title"]', o.title]]) {
      const el = document.querySelector(sel);
      if (el) el.setAttribute("content", v);
    }
    const s = document.createElement("script");
    s.textContent = JS.replace(/^<script>|<\/script>$/g, "");
    document.body.appendChild(s);
  } catch (e) {
    console.log("出生死亡頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
