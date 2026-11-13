// 瀏覽器端：讀 /data/power/ 的最新資料，用和 Python 相同的程式重畫電力頁（伺服器 CPU 免費額度只有 10 毫秒，畫不動）。
import { load, page, setLang } from "./power.js";
import C from "./consts.json";

(async function () {
  try {
    const seg = location.pathname.split("/")[1];
    const lang = { en: "en", jp: "ja", kr: "ko" }[seg] || "zh";
    const base = "/data/power/";
    const get = (f) => fetch(base + f, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : null));
    const latest = await get("latest.json");
    if (!latest) return;
    const month = JSON.parse(latest).time.slice(0, 7);
    const [reserve, daily, forecast, hourly] = await Promise.all(["reserve.csv", "daily.csv", "forecast.csv", "hourly/" + month + ".csv"].map(get));
    if (!reserve || !daily) return;
    setLang(lang);
    const files = { "latest.json": latest, "reserve.csv": reserve, "daily.csv": daily, "forecast.csv": forecast || "date\n", hourly: hourly ? [hourly] : [] };
    const { html, desc } = page(() => "", () => "", ...load(files), null, null);
    const a = html.indexOf('<div class="wrap">');
    const b = html.indexOf("\n" + C.power.JS);
    const wrap = document.querySelector(".wrap");
    if (a < 0 || b < 0 || !wrap) return;
    const box = document.createElement("div");
    box.innerHTML = html.slice(a, b);
    const fresh = box.firstElementChild;
    if (!fresh) return;
    wrap.replaceWith(fresh);
    for (const sel of ['meta[name="description"]', 'meta[property="og:description"]']) {
      const m = document.querySelector(sel);
      if (m) m.setAttribute("content", desc);
    }
    const s = document.createElement("script");
    s.textContent = C.power.JS.replace(/^<script>|<\/script>$/g, "");
    document.body.appendChild(s);
  } catch (e) {
    console.log("電力頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
