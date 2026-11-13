// 瀏覽器端：旅客頁用最新的觀光署、民航局資料重畫（和 Python 版逐字相同）；資料沒變就什麼都不做。
import { load as fload, parseWorld } from "./flights_page.js";
import { load, page, setLang } from "./travel_page.js";
import { TJS, WMJS } from "./consts_fl.json";

(async function () {
  try {
    const mt = location.pathname.match(/^\/(?:(en|jp|kr)\/)?tourism\/$/);
    if (!mt) return;
    const lang = { en: "en", jp: "ja", kr: "ko" }[mt[1]] || "zh";
    const old = document.getElementById("tv-data"), wrap = document.querySelector(".wrap");
    if (!old || !wrap) return;
    const get = (f) => fetch("/data/" + f, { cache: "no-cache" }).then((r) => (r.ok && !(r.headers.get("content-type") || "").includes("html") ? r.text() : null)).catch(() => null);
    const fl = ["segments.csv", "airports.csv", "loadfactor.csv"], tv = ["inbound.csv", "outbound.csv", "totals.csv", "purpose.csv", "ports.csv"];
    const got = await Promise.all([...fl.map((f) => get("flights/" + f)), ...tv.map((f) => get("travel/" + f))]);
    if (got.slice(3).some((x) => !x) || !got[0]) return;
    const ff = { routes: {} }, tf = {};
    fl.forEach((f, i) => { ff[f] = got[i]; });
    tv.forEach((f, i) => { tf[f] = got[3 + i]; });
    setLang(lang);
    const worldText = await get("world-map.json");
    if (!worldText) return;
    const F = fload(ff);
    const o = page(parseWorld(worldText), load(tf), F);
    // 觀光署（年資料）和民航局（月資料）都沒變：保留原本的頁面
    const last = Object.keys(F.seg).filter((p) => p.length === 7).sort().pop() || "";
    const shown = document.querySelector("#mpick option[selected]");
    if (o.json === old.textContent && (!shown || shown.value === last)) return;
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
    for (const js of [WMJS, TJS]) {  // 和原本頁面一樣的順序：先世界地圖共用，再旅客頁
      const s = document.createElement("script");
      s.textContent = js.replace(/^<script>|<\/script>$/g, "");
      document.body.appendChild(s);
    }
  } catch (e) {
    console.log("旅客頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
