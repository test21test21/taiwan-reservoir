// 瀏覽器端（只在台灣讀者、水庫資料舊了或今天的「歷年同日」還沒補齊時才會被加到網頁上）：
// 網頁畫完、瀏覽器閒下來後，向水利署讀公開的水庫資料，挑出需要的欄位交回本站。讀者看不到，網頁不會變。
// 不帶 cookie、不帶來源網址（水利署看不到讀者在看哪一頁）；同一個瀏覽器 10 分鐘最多做一次；出任何錯就安靜放棄。
const HOURLY = "https://opendata.wra.gov.tw/api/v2/2be9044c-6e44-4856-aad5-dd108c2e6679?format=JSON";
const DAILY = "https://opendata.wra.gov.tw/api/v2/51023e88-4c76-4dbc-bbb9-470da690d539?format=JSON";
const HIST = "https://fhy.wra.gov.tw/Disaster/api/ReservoirHistoryApi/GetComparision";
const STATIONS = "https://fhy.wra.gov.tw/Disaster/api/ReservoirStationsApi/GetAll";
const NO = [-99, -998, -999, -9998, -9999, -99999];
const OPT = { credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };

const s = (v) => (v === null || v === undefined ? "" : String(v).trim());
const rowsOf = (p) => (Array.isArray(p) ? p : Object.values(p || {}).find((v) => Array.isArray(v)) || []);
const lower = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
const ts = (v) => { const m = s(v).replace(" ", "T").replace(/\//g, "-").match(/^(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{2})(?::(\d{2}))?/); return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}T${m[4].padStart(2, "0")}:${m[5]}:${(m[6] || "00")}` : ""; };
const good = (r) => { const x = Number(s(r.effectivewaterstoragecapacity)); return s(r.effectivewaterstoragecapacity) !== "" && Number.isFinite(x) && x >= 0 && !NO.includes(x); };
const get = (u, o) => fetch(u, Object.assign({}, OPT, o)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });

function hourly(p) {  // 每座水庫：最新 4 筆、加上最新有蓄水量的一筆（前後幾小時來的讀者也能互相核對）
  const by = {};
  for (const r0 of rowsOf(p)) {
    const r = lower(r0), id = s(r.reservoiridentifier), t = ts(r.observationtime);
    if (!/^\d{5}$/.test(id) || !t) continue;
    (by[id] = by[id] || []).push([id, t, s(r.effectivewaterstoragecapacity), s(r.waterlevel), s(r.inflowdischarge), s(r.totaloutflow), s(r.accumulaterainfallincatchment), s(r.statustype), good(r)]);
  }
  const out = [];
  for (const id in by) {
    const v = by[id].sort((a, b) => (a[1] < b[1] ? 1 : -1));
    const pick = new Set(v.slice(0, 4));
    const g = v.find((x) => x[8]);
    if (g) pick.add(g);
    for (const x of pick) out.push(x.slice(0, 8));
  }
  return out;
}
function daily(p) {
  const by = {};
  for (const r0 of rowsOf(p)) {
    const r = lower(r0), id = s(r.reservoiridentifier), t = ts(r.datetime);
    if (!/^\d{5}$/.test(id) || !t) continue;
    const row = [id, t, s(r.reservoirname), s(r.capacity), s(r.inflow), s(r.outflow), s(r.outflowtotal), s(r.basinrainfall), s(r.dwl), s(r.nwlmax)];
    if (!by[id] || by[id][1] < t) by[id] = row;
  }
  return Object.values(by);
}
async function history(dates) {  // 缺的日子：官方「水庫水情比對」，一次兩天、8 座，同時送出（約 1～2 秒）
  if (!dates.length) return [];
  const ids = rowsOf(await get(STATIONS)).map((x) => s(x.ST_NO)).filter((x) => /^\d{5}$/.test(x));
  const jobs = [];
  for (let i = 0; i < dates.length; i += 2) {
    for (let j = 0; j < ids.length; j += 8) {
      const body = new URLSearchParams({ ST_NO: ids.slice(j, j + 8).join(","), StartDate: dates[i].replace(/-/g, "/"), EndDate: (dates[i + 1] || dates[i]).replace(/-/g, "/") });
      jobs.push(get(HIST, { method: "POST", body }).catch(() => []));
    }
  }
  const out = [];
  for (const p of await Promise.all(jobs)) {
    for (const x of rowsOf(p)) {
      const d = s(x.DATE).slice(0, 10);
      if (dates.includes(d)) out.push([s(x.ST_NO), d, s(x.Capacity), s(x.CapacityRate), s(x.WaterLine), s(x.NAME_C)]);
    }
  }
  return out;
}

function run(back, needH) {
  try {
    const k = "td_wra", t = +localStorage.getItem(k) || 0;
    if (Date.now() - t < 6e5) return;
    localStorage.setItem(k, String(Date.now()));
  } catch (e) { /* 私密瀏覽等情況：照做，雲端也會限制次數 */ }
  // 逐時、每日資料只有本站資料舊了才讀（data-h）；歷史只讀要補的日子
  Promise.all([needH ? get(HOURLY) : [], needH ? get(DAILY) : [], history(back).catch(() => [])])
    .then(([h, d, b]) => (needH || b.length) && fetch("/data/wra/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ h: hourly(h), d: daily(d), b }), credentials: "omit" }))
    .catch(() => {});
}

(function () {
  const el = document.currentScript;
  const back = ((el && el.getAttribute("data-back")) || "").split(",").filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  const needH = !!el && el.getAttribute("data-h") === "1";
  const later = (f) => (window.requestIdleCallback ? window.requestIdleCallback(f, { timeout: 8000 }) : setTimeout(f, 3000));
  if (document.readyState === "complete") later(() => run(back, needH));
  else window.addEventListener("load", () => later(() => run(back, needH)));
})();
