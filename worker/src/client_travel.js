// 瀏覽器端：旅客頁（2026-12 新版）用最新的觀光署、民航局資料重畫；資料沒變就什麼都不做。
// 選月份的小程式掛在整頁上（document），換掉 .wrap 後照樣能用，不用再補 <script>。
import { load as fload } from "./flights_page.js";
import { load, page, setLang } from "./tourism_page.js";

(async function () {
  try {
    const mt = location.pathname.match(/^\/(?:(en|jp|kr)\/)?tourism\/$/);
    if (!mt) return;
    const lang = { en: "en", jp: "ja", kr: "ko" }[mt[1]] || "zh";
    const old = document.getElementById("tv-data"), wrap = document.querySelector(".wrap");
    if (!old || !wrap || !document.getElementById("tv-month")) return;  // 舊版靜態頁：不拿新內容套舊樣式
    const get = (f) => fetch("/data/" + f, { cache: "no-cache" }).then((r) => (r.ok && !(r.headers.get("content-type") || "").includes("html") ? r.text() : null)).catch(() => null);
    const fl = ["segments.csv", "airports.csv", "loadfactor.csv"], tv = ["inbound.csv", "outbound.csv", "totals.csv", "ports.csv", "outports.csv"];
    const got = await Promise.all([...fl.map((f) => get("flights/" + f)), ...tv.map((f) => get("travel/" + f))]);
    if (got.slice(3, 7).some((x) => !x) || !got[0]) return;  // 出國各港口（outports）沒有也能畫
    const ff = { routes: {} }, tf = {};
    fl.forEach((f, i) => { ff[f] = got[i]; });
    tv.forEach((f, i) => { tf[f] = got[3 + i]; });
    setLang(lang);
    const o = page(load(tf), fload(ff));
    if (o.json === old.textContent) return;  // 觀光署（年資料）和民航局（月資料）都沒變：保留原本的頁面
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
  } catch (e) {
    console.log("旅客頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
