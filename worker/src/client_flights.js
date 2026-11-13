// 瀏覽器端：航班頁用 R2 裡最新的民航局資料重畫（和 Python 版逐字相同）；資料沒變就什麼都不做。
import { load, page, setLang, routeKeys, parseWorld } from "./flights_page.js";
import { JS as FJS, WMJS } from "./consts_fl.json";

(async function () {
  try {
    const mt = location.pathname.match(/^\/(?:(en|jp|kr)\/)?flights\/$/);
    if (!mt) return;
    const lang = { en: "en", jp: "ja", kr: "ko" }[mt[1]] || "zh";
    const old = document.getElementById("rt-data"), wrap = document.querySelector(".wrap");
    if (!old || !wrap) return;
    const get = (f) => fetch("/data/" + f, { cache: "no-cache" }).then((r) => (r.ok && !(r.headers.get("content-type") || "").includes("html") ? r.text() : null)).catch(() => null);
    const base = "flights/";
    const [segments, airports, loadfactor, ytd] = await Promise.all(["segments.csv", "airports.csv", "loadfactor.csv", "routes/ytd.json"].map((f) => get(base + f)));
    if (!segments || !loadfactor) return;
    const files = { "segments.csv": segments, "airports.csv": airports, "loadfactor.csv": loadfactor, "ytd.json": ytd, routes: {} };
    const d0 = load(files);
    const keys = routeKeys(d0.seg, d0.lf);
    const texts = await Promise.all(keys.map((k) => get(base + "routes/" + k + ".csv")));
    keys.forEach((k, i) => { if (texts[i]) files.routes[k] = texts[i]; });
    setLang(lang);
    const d = load(files);
    const worldText = await get("world-map.json");
    if (!worldText) return;
    const o = page(parseWorld(worldText), d);
    if (o.json === old.textContent) return; // 沒有新資料：保留原本的頁面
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
    for (const js of [WMJS, FJS]) {  // 和原本頁面一樣的順序：先世界地圖共用，再航班頁
      const s = document.createElement("script");
      s.textContent = js.replace(/^<script>|<\/script>$/g, "");
      document.body.appendChild(s);
    }
  } catch (e) {
    console.log("航班頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
