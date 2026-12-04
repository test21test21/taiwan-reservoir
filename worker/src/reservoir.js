// 水庫：抓水利署資料，算出 latest.json、更新 history.csv，存進 R2；另外每天備份會累積的資料檔。
// 邏輯和 scripts/fetch_reservoirs.py 相同。程式碼裡沒有任何金鑰。
const DAILY_URL = "https://opendata.wra.gov.tw/api/v2/51023e88-4c76-4dbc-bbb9-470da690d539?format=JSON";
const HOURLY_URL = "https://opendata.wra.gov.tw/api/v2/2be9044c-6e44-4856-aad5-dd108c2e6679?format=JSON";
export const ORIGIN = "https://taiwandata.pages.dev"; // R2 還沒有資料時的備援來源（Pages 專案網址）
const FIELDS = ["date", "id", "name", "storage", "capacity", "percent", "water_level", "inflow_daily", "outflow_daily", "rainfall_daily", "use_daily"];
const NO_DATA = new Set([-99, -998, -999, -9998, -9999, -99999]);
const TYPES = { "latest.json": "application/json; charset=utf-8", "history.csv": "text/csv; charset=utf-8" };

async function getJSON(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "reservoir-site/0.1" }, cf: { cacheTtl: 0 } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const t = (await r.text()).replace(/^\uFEFF/, "");
      // 水利署防火牆擋下時回 200 加一頁「Request Rejected」：記下拒絕編號，方便請水利署查
      if (t.startsWith("<")) throw new Error(/Request Rejected/.test(t) ? "水利署拒絕連線（Request Rejected，編號 " + ((/support ID is: (\d+)/.exec(t) || [])[1] || "?") + "）" : "水利署回傳網頁而不是資料");
      return JSON.parse(t);
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((ok) => setTimeout(ok, 5000 * (i + 1)));
    }
  }
}
const asRows = (p) => Array.isArray(p) ? p : Object.values(p || {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === "object");
const lowerKeys = (r) => {
  for (const k in r) if (k !== k.trim().toLowerCase()) return Object.fromEntries(Object.entries(r).map(([a, v]) => [String(a).trim().toLowerCase(), v]));
  return r; // 水利署目前已經是小寫欄位，不必複製
};
function num(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/,/g, "");
  if (["", "-", "--", "null", "None"].includes(s)) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}
function reading(v) { const x = num(v); return x === null || NO_DATA.has(x) ? null : x; }
const goodStorage = (r) => { const x = reading(r.effectivewaterstoragecapacity); return x !== null && x >= 0; };

// 時間一律當台灣時間，回傳 {ms, iso: "YYYY-MM-DDTHH:MM:SS+08:00", date}
function parseTime(v) {
  if (!v) return null;
  let s = String(v).trim().toUpperCase().replace(/\//g, "-");
  let m = s.match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})?$/);
  let p;
  if (m) p = [m[1], m[2], m[3], m[4], m[5], m[6] || "00"];
  else {
    s = s.replace(" ", "T");
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    p = [m[1], m[2], m[3], m[4] || "00", m[5] || "00", m[6] || "00"];
  }
  const z = (x) => String(x).padStart(2, "0");
  const date = p[0] + "-" + z(p[1]) + "-" + z(p[2]);
  const iso = date + "T" + z(p[3]) + ":" + z(p[4]) + ":" + z(p[5]) + "+08:00";
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : { ms, iso, date };
}
function latestById(rows, key, valid) {
  const best = {}, good = {};
  for (const r of rows) {
    const id = String(r.reservoiridentifier || "").trim();
    const t = parseTime(r[key]);
    if (!id || !t) continue;
    if (!best[id] || t.ms > best[id][0].ms) best[id] = [t, r];
    if (valid && valid(r) && (!good[id] || t.ms > good[id][0].ms)) good[id] = [t, r];
  }
  return { ...best, ...good };
}
function regionOf(id, info) {
  const area = (info[id] || {})["地區別"] || "";
  for (const [k, n] of [["北", "北部"], ["中", "中部"], ["南", "南部"], ["東", "東部"], ["澎湖", "澎湖"]]) if (area.includes(k)) return n;
  if (id.startsWith("501")) return "澎湖";
  if (id.startsWith("502")) return "金門";
  if (id.startsWith("503")) return "馬祖";
  return { 1: "北部", 2: "中部", 3: "南部", 4: "東部" }[id[0]] || "其他";
}
const round2 = (x) => Math.round(x * 100 + Number.EPSILON * 100) / 100;

function build(dailyRows, hourlyRows, info) {
  const daily = latestById(dailyRows.map(lowerKeys), "datetime");
  const hourly = latestById(hourlyRows.map(lowerKeys), "observationtime", goodStorage);
  const ids = [...new Set([...Object.keys(daily), ...Object.keys(hourly)])].sort();
  const out = ids.map((id) => {
    const [dt, d] = daily[id] || [null, {}];
    const [ht, h] = hourly[id] || [null, {}];
    let capacity = reading(d.capacity); capacity = capacity && capacity > 0 ? capacity : null;
    let storage = reading(h.effectivewaterstoragecapacity); storage = storage !== null && storage >= 0 ? storage : null;
    const percent = storage !== null && capacity ? round2(storage / capacity * 100) : null;
    const name = String(d.reservoirname || (info[id] || {})["水庫名稱"] || "").trim();
    return {
      id, name: name || null, region: regionOf(id, info), purpose: (info[id] || {})["功能"] || null,
      observed_at: ht ? ht.iso : null, storage, capacity, percent,
      water_level: reading(h.waterlevel), inflow_cms: reading(h.inflowdischarge), outflow_cms: reading(h.totaloutflow),
      rainfall_today: reading(h.accumulaterainfallincatchment), status: h.statustype || null,
      suspect: percent !== null && percent > 105,
      daily_date: dt ? dt.date : null, inflow_daily: reading(d.inflow), outflow_daily: reading(d.outflow),
      outflow_total_daily: reading(d.outflowtotal), rainfall_daily: reading(d.basinrainfall),
      dead_level: reading(d.dwl), full_level: reading(d.nwlmax),
    };
  });
  out.sort((a, b) => (a.name === null) - (b.name === null) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}
function dailyUse(r) {
  for (const k of ["outflow_daily", "outflow_total_daily"]) if (r[k] !== null && r[k] > 0) return r[k];
  return null;
}
// 去年同期：history 裡一年前（前後 3 天內）同一座水庫的蓄水率
function addEstimates(res, history, today) {
  const [y, m, d] = today.split("-").map(Number);
  const dates = [0, 1, -1, 2, -2, 3, -3].map((off) => {
    let t = new Date(Date.UTC(y - 1, m - 1, d));
    if (t.getUTCMonth() !== m - 1) t = new Date(Date.UTC(y, m - 1, d) - (365 - off) * 864e5); // 2/29
    else t = new Date(t.getTime() + off * 864e5);
    return t.toISOString().slice(0, 10);
  });
  // history.csv 依日期排序：直接找到那一天的區塊，不必掃整個檔案（免費方案 CPU 很少）
  const look = {};
  for (const ds of dates) {
    const i = history.indexOf("\n" + ds + ",");
    if (i < 0) continue;
    for (const line of history.slice(i + 1, i + 1 + 20000).split("\n")) {
      if (!line.startsWith(ds + ",")) break;
      const c = line.split(",");
      look[ds + "|" + c[1]] = num(c[5]);
    }
  }
  for (const r of res) {
    r.use_daily = dailyUse(r);
    r.last_year_percent = null; r.last_year_date = null;
    for (const ds of dates) {
      const p = look[ds + "|" + r.id];
      if (p !== undefined && p !== null && p >= 0 && p <= 105) { r.last_year_percent = p; r.last_year_date = ds; break; }
    }
  }
}
// 歷年同日：每年今天（月-日相同）早上 7 點的官方蓄水率（水利署「水庫水情比對」），由台灣讀者的瀏覽器幫忙讀回（見 relay.js）。
// 一天一個小檔：data/reservoir/sameday/12-04.json = { "10201": { "2021": 88.52, ..., "2026": 98.41 } }
export const SAMEDAY = "data/reservoir/sameday/";
export const SAME_YEARS = 5;  // 往前幾年（加上今年）
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export function sameDayDates(date) {
  const y = Number(date.slice(0, 4)), md = date.slice(5);
  const out = [];
  for (let k = 0; k <= SAME_YEARS; k++) if (md !== "02-29" || leap(y - k)) out.push(`${y - k}-${md}`);
  return out;
}
export function twNow() {
  const t = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19);
  return { iso: t + "+08:00", date: t.slice(0, 10) };
}
export async function readText(env, key, fallbackPath) {
  const o = await env.SITE.get(key);
  if (o) return o.text();
  const r = await fetch(ORIGIN + fallbackPath, { cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error(fallbackPath + " HTTP " + r.status);
  return r.text();
}

export const parseInfo = (infoTxt) => {
  const info = {};
  for (const r of JSON.parse(infoTxt.replace(/^\uFEFF/, ""))) info[String(r["水庫代碼"]).trim()] = r;
  return info;
};
export { build };

export async function update(env) {
  const [dailyP, hourlyP, infoTxt, history] = await Promise.all([
    getJSON(DAILY_URL), getJSON(HOURLY_URL),
    readText(env, "data/reservoir_info.json", "/data/reservoir_info.json"),
    readText(env, "data/history.csv", "/data/history.csv"),
  ]);
  const res = build(asRows(dailyP) || [], asRows(hourlyP) || [], parseInfo(infoTxt));
  if (!res.length) throw new Error("沒有抓到任何水庫資料");
  return save(env, res, history, infoTxt);
}

// 存檔（排程自己抓到的、或讀者瀏覽器交回並核對過的，都走這裡）：latest.json、當天快照、history.csv 當天的列、缺哪幾天
export async function save(env, res, history, infoTxt, extraHistory, inHistory) {
  const now = twNow();
  if (extraHistory) history = extraHistory(history);
  addEstimates(res, history, now.date);
  const doc = JSON.stringify({ generated_at: now.iso, count: res.length, reservoirs: res }, null, 1);
  // history.csv：拿掉今天舊的列，再接上今天最新的（日期最新，所以排序不變）
  const body = history.trimEnd();
  const cut = body.indexOf("\n" + now.date + ",");
  const keep = [cut < 0 ? body : body.slice(0, cut)];
  const cell = (v) => (v === null || v === undefined ? "" : String(v));
  for (const r of [...res].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (inHistory && !inHistory(r)) continue;
    keep.push([now.date, ...FIELDS.slice(1).map((k) => cell(r[k]))].join(","));
  }
  const hist = keep.join("\n") + "\n";
  const meta = (t) => ({ httpMetadata: { contentType: t } });
  await Promise.all([
    env.SITE.put("data/latest.json", doc, { ...meta(TYPES["latest.json"]), customMetadata: { generated_at: now.iso } }),
    env.SITE.put("data/snapshots/" + now.date + ".json", doc, meta(TYPES["latest.json"])),
    env.SITE.put("data/history.csv", hist, meta(TYPES["history.csv"])),
    env.SITE.put("data/reservoir_info.json", infoTxt, meta(TYPES["latest.json"])),
    env.SITE.put(MISSING_KEY, JSON.stringify(missingDays(hist, now.date))),
  ]);
  return { generated_at: now.iso, count: res.length, with_percent: res.filter((r) => r.percent !== null).length };
}

// history.csv 最近 31 天（不含今天）哪幾天幾乎沒有資料：之後由讀者的瀏覽器從水利署官方歷史資料補回
export const MISSING_KEY = "state/wra/missing.json";
const DAY = 864e5;
export function missingDays(history, today) {
  const t0 = Date.parse(today + "T00:00:00Z");
  const first = new Date(t0 - 31 * DAY).toISOString().slice(0, 10);
  const count = {};
  let end = history.length;
  while (end > 0) {  // 從檔案尾巴往前一行一行看，看到比 31 天前更早就停（不用掃整個檔案）
    const st = history.lastIndexOf("\n", end - 2) + 1;
    const d = history.slice(st, st + 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (d < first) break; count[d] = (count[d] || 0) + 1; }
    if (st === 0) break;
    end = st;
  }
  const out = [];
  for (let t = t0 - 31 * DAY; t < t0; t += DAY) { const d = new Date(t).toISOString().slice(0, 10); if ((count[d] || 0) < 5) out.push(d); }
  return out;
}

// 補回缺的日子（官方「水庫水情比對」早上 7 點的數字；格式和 scripts/backfill_history.py 相同，進出水量留空）
export function addBackfill(history, rows) {
  if (!rows.length) return history;
  const min = rows.reduce((m, r) => (r.date < m ? r.date : m), "9999");
  let cut = history.length;  // 從尾巴往前找到第一行日期比 min 早的地方，後面這段重新排序
  for (;;) {
    const st = history.lastIndexOf("\n", cut - 2) + 1;
    if (st <= 0) break;
    if (history.slice(st, st + 10) < min) break;
    cut = st;
  }
  const head = history.slice(0, cut), tail = history.slice(cut).split("\n").filter(Boolean);
  const have = new Set(tail.map((l) => l.slice(0, 16)));
  for (const r of rows) {
    if (have.has(r.date + "," + r.id)) continue;
    // 有效容量：有網站目前用的（開放資料）就用它，蓄水率照同一個容量算，和前後幾天的算法一致；沒有才用官方蓄水率反推
    const cap = r.capacity || Math.round(r.storage / r.rate * 10) / 10;
    const pct = r.capacity ? round2(r.storage / r.capacity * 100) : round2(r.rate * 100);
    tail.push([r.date, r.id, r.name, round2(r.storage), cap, pct, r.level === null ? "" : r.level, "", "", "", ""].join(","));
    have.add(r.date + "," + r.id);
  }
  tail.sort((a, b) => (a.slice(0, 16) < b.slice(0, 16) ? -1 : a.slice(0, 16) > b.slice(0, 16) ? 1 : 0));
  return head + tail.join("\n") + "\n";
}

// 會累積、丟了就補不回來的資料（其他檔案每次建置都能重抓）
const BACKUP = ["data/births/monthly.csv",
  "data/flights/loadfactor.csv", "data/flights/segments.csv", "data/flights/airports.csv",
  "data/travel/totals.csv", "data/travel/inbound.csv", "data/travel/outbound.csv", "data/travel/ports.csv", "data/travel/purpose.csv"];
export async function backup(env) {
  const day = twNow().date;
  let n = 0;
  // R2 有的（Worker 自己更新的）優先，沒有的從 Pages 拿
  for (const path of [...BACKUP, "data/history.csv", "data/latest.json"]) {
    const o = await env.SITE.get(path);
    let body = o ? await o.arrayBuffer() : null;
    if (!body) {
      const r = await fetch(ORIGIN + "/" + path, { cf: { cacheTtl: 0 } });
      if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) continue;
      body = await r.arrayBuffer();
    }
    await env.SITE.put("backup/" + day + "/" + path, body);
    n++;
  }
  return n;
}
