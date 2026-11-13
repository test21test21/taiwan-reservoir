// 抓台電開放資料（scripts/fetch_power.py 的 Worker 版），寫進 R2 的 data/power/。
import { fmt, readCSV, splitCSV, writeCSV } from "./py.js";

const BASE = "https://service.taipower.com.tw/data/opendata/apply/file/";
const FUEL = { "核能": "nuclear", "燃煤": "coal", "民營電廠-燃煤": "coal", "燃氣": "lng", "民營電廠-燃氣": "lng",
  "汽電共生": "cogen", "燃料油": "oil", "燃油": "oil", "輕油": "oil", "太陽能": "solar", "風力": "wind",
  "水力": "hydro", "其它再生能源": "other", "其他再生能源": "other", "儲能": "storage", "儲能負載": "storage_load" };
const FUELS = ["nuclear", "coal", "lng", "cogen", "oil", "solar", "wind", "hydro", "other", "storage", "storage_load"];

async function get(name, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(BASE + name, { headers: { "user-agent": "Mozilla/5.0 (compatible; taiwandata.info)" }, cf: { cacheTtl: 0 } });
      if (!r.ok) throw new Error(name + " HTTP " + r.status);
      return (await r.text()).replace(/^\uFEFF/, "");
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((ok) => setTimeout(ok, 3000 * (i + 1)));
    }
  }
}
function num(x) {
  const s = String(x === null || x === undefined ? "None" : x).replace(/,/g, "").trim();
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) ? Number(s) : null;
}
const clean = (s) => (s || "").replace(/<[^>]+>/g, "").trim();
const fuelOf = (t) => FUEL[clean(t).split("(")[0].trim()] || "other";
const cell = (v) => (v === null ? "" : fmt(v, "g"));

async function live(env, read) {
  const d = JSON.parse(await get("d006001/001.json"));
  const units = [];
  for (const r of d.aaData || []) {
    const name = clean(r["機組名稱"]);
    if (!name || name.startsWith("小計")) continue;
    units.push({ type: clean(r["機組類型"]).split("(")[0].trim(), fuel: fuelOf(r["機組類型"]), name,
      cap: num(r["裝置容量(MW)"]), mw: num(r["淨發電量(MW)"]), note: clean(r["備註"]) });
  }
  const t = (d.DateTime || "").slice(0, 16);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t) || units.length < 50) throw new Error("台電即時資料不完整：" + t + "，" + units.length + " 部");
  await env.SITE.put("data/power/latest.json", JSON.stringify({ time: t, units }));
  const tot = Object.fromEntries(FUELS.map((k) => [k, 0]));
  for (const u of units) tot[u.fuel] += u.mw || 0;
  const key = "data/power/hourly/" + t.slice(0, 7) + ".csv";
  const old = await read(key);
  const rows = old ? old.trimEnd().split(/\r?\n/).map(splitCSV) : [["time", ...FUELS]];
  if (!rows.slice(1).some((r) => r[0] === t)) {
    rows.push([t, ...FUELS.map((k) => fmt(tot[k], ".1f"))]);
    const body = rows.slice(1).sort((a, b) => (a.join("\u0000") < b.join("\u0000") ? -1 : 1));
    await env.SITE.put(key, writeCSV(rows[0], body));
  }
  return { time: t, units: units.length };
}

async function table(name, n) {
  const lines = (await get(name)).split(/\r?\n/).slice(1);
  const out = new Map();
  for (const line of lines) {
    if (!line) continue;
    const r = splitCSV(line);
    if (!/^\d{8}$/.test((r[0] || "").trim())) continue;
    out.set(`${r[0].slice(0, 4)}-${r[0].slice(4, 6)}-${r[0].slice(6, 8)}`, r.slice(1, 1 + n).map(num));
  }
  return out;
}
// 舊檔的每一列原樣保留（Python 版讀進來再用 :g 寫回，結果相同），只格式化新抓到的列，省 CPU
async function merge(env, read, file, keys, fresh) {
  const text = await read("data/power/" + file);
  const all = new Map();
  if (text) {
    const lines = text.split(/\r?\n/);
    if (lines[0].trim() !== ["date", ...keys].join(",")) throw new Error(file + " 欄位不對");
    for (const l of lines.slice(1)) if (l) all.set(l.slice(0, 10), l);
  }
  for (const [k, v] of fresh) all.set(k, [k, ...v.map(cell)].join(","));
  const ks = [...all.keys()].sort();
  await env.SITE.put("data/power/" + file, ["date," + keys.join(","), ...ks.map((k) => all.get(k))].join("\r\n") + "\r\n");
  return ks.length + " 天到 " + ks[ks.length - 1];
}

// 每日表格（備轉、尖峰負載、一週預估），一天一筆，每 6 小時抓一次
async function tables(env, read, part) {
  const out = {};
  if (part === "daily") {
    const keys = ["supply", "peak", "reserve", "rate", "industry", "home"];
    out.daily = await merge(env, read, "daily.csv", keys, await table("d006005/001.csv", keys.length));
    return out;
  }
  // 2023～去年的歷史表不會再變：R2 已經有就不重抓（Python 版每次都抓，結果相同）
  const old = await read("data/power/reserve.csv");
  const year = new Date(Date.now() + 8 * 3600e3).getUTCFullYear();
  const hasPast = old && old.includes("\n" + (year - 1) + "-12-");
  const res = hasPast ? new Map() : await table("d006004/001.csv", 2);
  for (const [k, v] of await table("d006002/001.csv", 2)) res.set(k, v);
  out.reserve = await merge(env, read, "reserve.csv", ["reserve", "rate"], res);
  const fk = ["supply", "peak", "rate", "reserve"];
  const fc = await table("d006007/001.csv", fk.length);
  if (fc.size) await env.SITE.put("data/power/forecast.csv", writeCSV(["date", ...fk], [...fc.keys()].sort().map((k) => [k, ...fc.get(k).map(cell)])));
  out.forecast = fc.size;
  return out;
}

// part："live" 即時發電；"reserve" 備轉＋一週預估；"daily" 每日尖峰負載。分開跑，每次都在免費方案的 CPU 限制內
export async function updatePower(env, read, part) {
  return part === "live" ? live(env, read) : tables(env, read, part);
}
