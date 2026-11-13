// 瀏覽器端：首頁「水庫」「電力」兩列換成 R2 裡最新的數字（其他列每月才變）。
import { reservoirData, powerData, rows } from "./home.js";

(async function () {
  try {
    const seg = location.pathname.split("/")[1];
    const lang = { en: "en", jp: "ja", kr: "ko" }[seg] || "zh";
    const get = (f) => fetch("/data/" + f, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    const [lat, hist, pl, rv] = await Promise.all(["latest.json", "history.csv", "power/latest.json", "power/reserve.csv"].map(get));
    let hourly = null;
    if (pl) hourly = await get("power/hourly/" + JSON.parse(pl).time.slice(0, 7) + ".csv");
    const r = lat && hist ? reservoirData(lat, hist) : null;
    const p = pl && rv ? powerData(pl, rv, hourly) : null;
    const out = rows(lang, r || { pct: 0, last_year: null, when: "", spark: [] }, p || { now: 0, rate: 0, light: "green", spark: [], when: "" });
    const put = (k, o) => {
      const a = document.querySelector('a.row[href="' + (k === "power" ? "power/" : "reservoir/") + '"]');
      if (!a) return;
      const fig = a.querySelector(".fig"), viz = a.querySelector(".viz"), when = a.querySelector(".when");
      fig.querySelector(".num").innerHTML = o.num;
      const old = fig.querySelector(".chg");
      if (old) old.remove();
      if (o.chg) fig.insertAdjacentHTML("beforeend", o.chg);
      const svg = viz.querySelector("svg.chart");
      if (svg) svg.remove();
      viz.insertAdjacentHTML("afterbegin", o.chart);
      when.textContent = o.when;
    };
    if (r) put("reservoir", out.reservoir);
    if (p) put("power", out.power);
    const m = document.querySelector(".hero .meta span:nth-child(2)");
    if (r && out.updated && m) m.innerHTML = out.updated;
  } catch (e) {
    console.log("首頁即時更新失敗，顯示上一次的內容：", e);
  }
})();
