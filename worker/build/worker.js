// src/reservoir.js
var DAILY_URL = "https://opendata.wra.gov.tw/api/v2/51023e88-4c76-4dbc-bbb9-470da690d539?format=JSON";
var HOURLY_URL = "https://opendata.wra.gov.tw/api/v2/2be9044c-6e44-4856-aad5-dd108c2e6679?format=JSON";
var ORIGIN = "https://taiwandata.pages.dev";
var FIELDS = ["date", "id", "name", "storage", "capacity", "percent", "water_level", "inflow_daily", "outflow_daily", "rainfall_daily", "use_daily"];
var NO_DATA = /* @__PURE__ */ new Set([-99, -998, -999, -9998, -9999, -99999]);
var TYPES = { "latest.json": "application/json; charset=utf-8", "history.csv": "text/csv; charset=utf-8" };
async function getJSON(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "reservoir-site/0.1" }, cf: { cacheTtl: 0 } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return JSON.parse((await r.text()).replace(/^\uFEFF/, ""));
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((ok2) => setTimeout(ok2, 5e3 * (i + 1)));
    }
  }
}
var asRows = (p) => Array.isArray(p) ? p : Object.values(p || {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === "object");
var lowerKeys = (r) => {
  for (const k in r) if (k !== k.trim().toLowerCase()) return Object.fromEntries(Object.entries(r).map(([a, v]) => [String(a).trim().toLowerCase(), v]));
  return r;
};
function num(v) {
  if (v === null || v === void 0) return null;
  const s = String(v).trim().replace(/,/g, "");
  if (["", "-", "--", "null", "None"].includes(s)) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}
function reading(v) {
  const x = num(v);
  return x === null || NO_DATA.has(x) ? null : x;
}
var goodStorage = (r) => {
  const x = reading(r.effectivewaterstoragecapacity);
  return x !== null && x >= 0;
};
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
function latestById(rows3, key, valid) {
  const best = {}, good = {};
  for (const r of rows3) {
    const id = String(r.reservoiridentifier || "").trim();
    const t = parseTime(r[key]);
    if (!id || !t) continue;
    if (!best[id] || t.ms > best[id][0].ms) best[id] = [t, r];
    if (valid && valid(r) && (!good[id] || t.ms > good[id][0].ms)) good[id] = [t, r];
  }
  return { ...best, ...good };
}
function regionOf(id, info) {
  const area = (info[id] || {})["\u5730\u5340\u5225"] || "";
  for (const [k, n4] of [["\u5317", "\u5317\u90E8"], ["\u4E2D", "\u4E2D\u90E8"], ["\u5357", "\u5357\u90E8"], ["\u6771", "\u6771\u90E8"], ["\u6F8E\u6E56", "\u6F8E\u6E56"]]) if (area.includes(k)) return n4;
  if (id.startsWith("501")) return "\u6F8E\u6E56";
  if (id.startsWith("502")) return "\u91D1\u9580";
  if (id.startsWith("503")) return "\u99AC\u7956";
  return { 1: "\u5317\u90E8", 2: "\u4E2D\u90E8", 3: "\u5357\u90E8", 4: "\u6771\u90E8" }[id[0]] || "\u5176\u4ED6";
}
var round2 = (x) => Math.round(x * 100 + Number.EPSILON * 100) / 100;
function build(dailyRows, hourlyRows, info) {
  const daily = latestById(dailyRows.map(lowerKeys), "datetime");
  const hourly = latestById(hourlyRows.map(lowerKeys), "observationtime", goodStorage);
  const ids = [.../* @__PURE__ */ new Set([...Object.keys(daily), ...Object.keys(hourly)])].sort();
  const out = ids.map((id) => {
    const [dt2, d] = daily[id] || [null, {}];
    const [ht, h] = hourly[id] || [null, {}];
    let capacity = reading(d.capacity);
    capacity = capacity && capacity > 0 ? capacity : null;
    let storage = reading(h.effectivewaterstoragecapacity);
    storage = storage !== null && storage >= 0 ? storage : null;
    const percent = storage !== null && capacity ? round2(storage / capacity * 100) : null;
    const name = String(d.reservoirname || (info[id] || {})["\u6C34\u5EAB\u540D\u7A31"] || "").trim();
    return {
      id,
      name: name || null,
      region: regionOf(id, info),
      purpose: (info[id] || {})["\u529F\u80FD"] || null,
      observed_at: ht ? ht.iso : null,
      storage,
      capacity,
      percent,
      water_level: reading(h.waterlevel),
      inflow_cms: reading(h.inflowdischarge),
      outflow_cms: reading(h.totaloutflow),
      rainfall_today: reading(h.accumulaterainfallincatchment),
      status: h.statustype || null,
      suspect: percent !== null && percent > 105,
      daily_date: dt2 ? dt2.date : null,
      inflow_daily: reading(d.inflow),
      outflow_daily: reading(d.outflow),
      outflow_total_daily: reading(d.outflowtotal),
      rainfall_daily: reading(d.basinrainfall),
      dead_level: reading(d.dwl),
      full_level: reading(d.nwlmax)
    };
  });
  out.sort((a, b) => (a.name === null) - (b.name === null) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}
function dailyUse(r) {
  for (const k of ["outflow_daily", "outflow_total_daily"]) if (r[k] !== null && r[k] > 0) return r[k];
  return null;
}
function addEstimates(res, history, today) {
  const [y, m, d] = today.split("-").map(Number);
  const dates = [0, 1, -1, 2, -2, 3, -3].map((off) => {
    let t = new Date(Date.UTC(y - 1, m - 1, d));
    if (t.getUTCMonth() !== m - 1) t = new Date(Date.UTC(y, m - 1, d) - (365 - off) * 864e5);
    else t = new Date(t.getTime() + off * 864e5);
    return t.toISOString().slice(0, 10);
  });
  const look = {};
  for (const ds of dates) {
    const i = history.indexOf("\n" + ds + ",");
    if (i < 0) continue;
    for (const line of history.slice(i + 1, i + 1 + 2e4).split("\n")) {
      if (!line.startsWith(ds + ",")) break;
      const c = line.split(",");
      look[ds + "|" + c[1]] = num(c[5]);
    }
  }
  for (const r of res) {
    r.use_daily = dailyUse(r);
    r.last_year_percent = null;
    r.last_year_date = null;
    for (const ds of dates) {
      const p = look[ds + "|" + r.id];
      if (p !== void 0 && p !== null && p >= 0 && p <= 105) {
        r.last_year_percent = p;
        r.last_year_date = ds;
        break;
      }
    }
  }
}
function twNow() {
  const t = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 19);
  return { iso: t + "+08:00", date: t.slice(0, 10) };
}
async function readText(env, key, fallbackPath) {
  const o = await env.SITE.get(key);
  if (o) return o.text();
  const r = await fetch(ORIGIN + fallbackPath, { cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error(fallbackPath + " HTTP " + r.status);
  return r.text();
}
async function update(env) {
  const [dailyP, hourlyP, infoTxt, history] = await Promise.all([
    getJSON(DAILY_URL),
    getJSON(HOURLY_URL),
    readText(env, "data/reservoir_info.json", "/data/reservoir_info.json"),
    readText(env, "data/history.csv", "/data/history.csv")
  ]);
  const info = {};
  for (const r of JSON.parse(infoTxt.replace(/^\uFEFF/, ""))) info[String(r["\u6C34\u5EAB\u4EE3\u78BC"]).trim()] = r;
  const res = build(asRows(dailyP) || [], asRows(hourlyP) || [], info);
  if (!res.length) throw new Error("\u6C92\u6709\u6293\u5230\u4EFB\u4F55\u6C34\u5EAB\u8CC7\u6599");
  const now = twNow();
  addEstimates(res, history, now.date);
  const doc = JSON.stringify({ generated_at: now.iso, count: res.length, reservoirs: res }, null, 1);
  const body = history.trimEnd();
  const cut = body.indexOf("\n" + now.date + ",");
  const keep = [cut < 0 ? body : body.slice(0, cut)];
  const cell2 = (v) => v === null || v === void 0 ? "" : String(v);
  for (const r of [...res].sort((a, b) => a.id < b.id ? -1 : 1)) {
    keep.push([now.date, ...FIELDS.slice(1).map((k) => cell2(r[k]))].join(","));
  }
  const meta = (t) => ({ httpMetadata: { contentType: t } });
  await Promise.all([
    env.SITE.put("data/latest.json", doc, meta(TYPES["latest.json"])),
    env.SITE.put("data/snapshots/" + now.date + ".json", doc, meta(TYPES["latest.json"])),
    env.SITE.put("data/history.csv", keep.join("\n") + "\n", meta(TYPES["history.csv"])),
    env.SITE.put("data/reservoir_info.json", infoTxt, meta(TYPES["latest.json"]))
  ]);
  return { generated_at: now.iso, count: res.length, with_percent: res.filter((r) => r.percent !== null).length };
}
var BACKUP = [
  "data/births/monthly.csv",
  "data/power/daily.csv",
  "data/power/reserve.csv",
  "data/power/forecast.csv",
  "data/flights/loadfactor.csv",
  "data/flights/segments.csv",
  "data/flights/airports.csv",
  "data/travel/totals.csv",
  "data/travel/inbound.csv",
  "data/travel/outbound.csv",
  "data/travel/ports.csv",
  "data/travel/purpose.csv"
];
async function backup(env) {
  const day = twNow().date;
  const month = day.slice(0, 7);
  let n4 = 0;
  for (const path of [...BACKUP, "data/power/hourly/" + month + ".csv", "data/history.csv", "data/latest.json"]) {
    const o = await env.SITE.get(path);
    let body = o ? await o.arrayBuffer() : null;
    if (!body) {
      const r = await fetch(ORIGIN + "/" + path, { cf: { cacheTtl: 0 } });
      if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) continue;
      body = await r.arrayBuffer();
    }
    await env.SITE.put("backup/" + day + "/" + path, body);
    n4++;
  }
  return n4;
}

// src/py.js
var group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
function fixed(x, d) {
  const ax = Math.abs(x);
  let s = ax.toFixed(d);
  const y = ax * 10 ** d, fr = y - Math.floor(y);
  if (fr < 0.4999 || fr > 0.5001) return s;
  const exact = Math.abs(x).toFixed(Math.min(100, d + 30));
  const tail = exact.slice(exact.indexOf(".") + 1 + d);
  if (/^50*$/.test(tail)) {
    const lower = exact.slice(0, exact.indexOf(".") + (d ? 1 + d : 0));
    const last = Number(lower.replace(".", "").slice(-1));
    s = last % 2 === 0 ? lower : Math.abs(x).toFixed(d);
  }
  return s;
}
function gfmt(x, p = 6) {
  if (p === 6 && x >= 1e-4 && x < 1e6) {
    const s = String(x);
    if (!s.includes("e")) {
      const dig = s.replace(".", "").replace(/^0+/, "");
      if (dig.length <= 6) return s;
    }
    let e = Math.floor(Math.log10(x));
    if (10 ** e > x) e--;
    else if (10 ** (e + 1) <= x) e++;
    let out2 = fixed(x, 5 - e);
    if (out2.indexOf(".") < 0 ? out2.length <= 6 : out2.indexOf(".") <= 6) {
      if (out2.includes(".")) out2 = out2.replace(/0+$/, "").replace(/\.$/, "");
      return out2;
    }
  }
  if (x === 0) return Object.is(x, -0) ? "-0" : "0";
  if (!Number.isFinite(x)) return x > 0 ? "inf" : x < 0 ? "-inf" : "nan";
  const neg = x < 0;
  x = Math.abs(x);
  const [m, ex] = x.toExponential(p - 1).split("e");
  const exp = Number(ex);
  let out;
  if (exp >= -4 && exp < p) {
    out = fixed(x, p - 1 - exp);
    if (out.includes(".")) out = out.replace(/0+$/, "").replace(/\.$/, "");
  } else {
    let mm = m.includes(".") ? m.replace(/0+$/, "").replace(/\.$/, "") : m;
    out = mm + "e" + (exp < 0 ? "-" : "+") + String(Math.abs(exp)).padStart(2, "0");
  }
  return (neg ? "-" : "") + out;
}
var SPECS = /* @__PURE__ */ new Map();
function fmt(x, spec) {
  let m = SPECS.get(spec);
  if (!m) {
    m = spec.match(/^(0?)(\d*)(,?)(?:\.(\d+))?([fgd%]?)$/);
    if (!m) throw new Error("fmt spec " + spec);
    SPECS.set(spec, m);
  }
  const [, zero, width, comma, prec, type] = m;
  let s, neg = x < 0 || Object.is(x, -0);
  if (type === "f" || type === "%") {
    const v = type === "%" ? x * 100 : x;
    s = fixed(v, prec === void 0 ? 6 : Number(prec));
    neg = v > 0 || v === 0 && !Object.is(v, -0) ? false : v < 0 && Number(s.replace(/[^1-9]/g, "")) !== 0 ? true : Object.is(v, -0) || v < 0;
    if (comma) {
      const [a, b] = s.split(".");
      s = group(a) + (b !== void 0 ? "." + b : "");
    }
    if (type === "%") s += "%";
  } else if (type === "g") {
    s = gfmt(Math.abs(x), prec === void 0 ? 6 : Math.max(1, Number(prec)));
    if (comma) {
      const [a, b] = s.split(".");
      s = (a.includes("e") ? a : group(a)) + (b !== void 0 ? "." + b : "");
    }
  } else {
    if (!Number.isInteger(x)) throw new Error("fmt int " + x + " " + spec);
    s = String(Math.abs(x));
    if (comma) s = group(s);
  }
  if (neg) s = "-" + s;
  if (width && s.length < Number(width)) s = zero ? neg ? "-" + s.slice(1).padStart(Number(width) - 1, "0") : s.padStart(Number(width), "0") : s.padStart(Number(width));
  return s;
}
function pyfloat(x) {
  if (Number.isInteger(x) && Math.abs(x) < 1e16) return x.toFixed(1);
  if (x !== 0 && Math.abs(x) < 1e-4) return x.toExponential().replace(/e([+-])(\d)$/, "e$10$2");
  const r = String(x);
  return r.replace(/e([+-])(\d)$/, "e$10$2");
}
var ESC = /[&<>"']/;
var esc = (s) => !ESC.test(s = String(s)) ? s : s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
function pyround(x, d = 0) {
  const s = fixed(x, d);
  const v = Number((x < 0 ? "-" : "") + s);
  return d === 0 ? v : v;
}
function readCSV(text) {
  if (!text) return [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return [];
  const head = splitCSV(lines[0]);
  return lines.slice(1).map((l) => {
    const c = splitCSV(l);
    const o = {};
    head.forEach((h, i) => o[h] = c[i] === void 0 ? "" : c[i]);
    return o;
  });
}
function splitCSV(line) {
  if (!line.includes('"')) return line.split(",");
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
var NEEDQ = /[",\r\n]/;
function csvCell(v) {
  if (typeof v === "number") return String(v);
  const s = String(v);
  return NEEDQ.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
var writeCSV = (head, rows3) => [head, ...rows3].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
var D = class _D {
  constructor(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    this.t = t;
    this.year = t.getUTCFullYear();
    this.month = t.getUTCMonth() + 1;
    this.day = t.getUTCDate();
  }
  static iso(s) {
    const [y, m, d] = s.slice(0, 10).split("-").map(Number);
    const o = new _D(y, m, d);
    if (o.month !== m || o.day !== d) throw new Error("bad date " + s);
    return o;
  }
  weekday() {
    return (this.t.getUTCDay() + 6) % 7;
  }
  add(days) {
    return _D.fromT(this.t.getTime() + days * 864e5);
  }
  static fromT(ms) {
    const t = new Date(ms);
    return new _D(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  key() {
    return this.t.getTime();
  }
  isoformat() {
    return `${String(this.year).padStart(4, "0")}-${String(this.month).padStart(2, "0")}-${String(this.day).padStart(2, "0")}`;
  }
  replaceYear(y) {
    const o = new _D(y, this.month, this.day);
    return o.month === this.month ? o : null;
  }
};
function pysum(xs) {
  let s = 0, c = 0;
  for (const x of xs) {
    const t = s + x;
    c += Math.abs(s) >= Math.abs(x) ? s - t + x : x - t + s;
    s = t;
  }
  return c && Number.isFinite(c) ? s + c : s;
}

// src/power_fetch.js
var BASE = "https://service.taipower.com.tw/data/opendata/apply/file/";
var FUEL = {
  "\u6838\u80FD": "nuclear",
  "\u71C3\u7164": "coal",
  "\u6C11\u71DF\u96FB\u5EE0-\u71C3\u7164": "coal",
  "\u71C3\u6C23": "lng",
  "\u6C11\u71DF\u96FB\u5EE0-\u71C3\u6C23": "lng",
  "\u6C7D\u96FB\u5171\u751F": "cogen",
  "\u71C3\u6599\u6CB9": "oil",
  "\u71C3\u6CB9": "oil",
  "\u8F15\u6CB9": "oil",
  "\u592A\u967D\u80FD": "solar",
  "\u98A8\u529B": "wind",
  "\u6C34\u529B": "hydro",
  "\u5176\u5B83\u518D\u751F\u80FD\u6E90": "other",
  "\u5176\u4ED6\u518D\u751F\u80FD\u6E90": "other",
  "\u5132\u80FD": "storage",
  "\u5132\u80FD\u8CA0\u8F09": "storage_load"
};
var FUELS = ["nuclear", "coal", "lng", "cogen", "oil", "solar", "wind", "hydro", "other", "storage", "storage_load"];
async function get(name, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(BASE + name, { headers: { "user-agent": "Mozilla/5.0 (compatible; taiwandata.info)" }, cf: { cacheTtl: 0 } });
      if (!r.ok) throw new Error(name + " HTTP " + r.status);
      return (await r.text()).replace(/^\uFEFF/, "");
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((ok2) => setTimeout(ok2, 3e3 * (i + 1)));
    }
  }
}
function num2(x) {
  const s = String(x === null || x === void 0 ? "None" : x).replace(/,/g, "").trim();
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) ? Number(s) : null;
}
var clean = (s) => (s || "").replace(/<[^>]+>/g, "").trim();
var fuelOf = (t) => FUEL[clean(t).split("(")[0].trim()] || "other";
var cell = (v) => v === null ? "" : fmt(v, "g");
async function live(env, read2) {
  const d = JSON.parse(await get("d006001/001.json"));
  const units = [];
  for (const r of d.aaData || []) {
    const name = clean(r["\u6A5F\u7D44\u540D\u7A31"]);
    if (!name || name.startsWith("\u5C0F\u8A08")) continue;
    units.push({
      type: clean(r["\u6A5F\u7D44\u985E\u578B"]).split("(")[0].trim(),
      fuel: fuelOf(r["\u6A5F\u7D44\u985E\u578B"]),
      name,
      cap: num2(r["\u88DD\u7F6E\u5BB9\u91CF(MW)"]),
      mw: num2(r["\u6DE8\u767C\u96FB\u91CF(MW)"]),
      note: clean(r["\u5099\u8A3B"])
    });
  }
  const t = (d.DateTime || "").slice(0, 16);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t) || units.length < 50) throw new Error("\u53F0\u96FB\u5373\u6642\u8CC7\u6599\u4E0D\u5B8C\u6574\uFF1A" + t + "\uFF0C" + units.length + " \u90E8");
  await env.SITE.put("data/power/latest.json", JSON.stringify({ time: t, units }));
  const tot = Object.fromEntries(FUELS.map((k) => [k, 0]));
  for (const u of units) tot[u.fuel] += u.mw || 0;
  const key = "data/power/hourly/" + t.slice(0, 7) + ".csv";
  const old = await read2(key);
  const rows3 = old ? old.trimEnd().split(/\r?\n/).map(splitCSV) : [["time", ...FUELS]];
  if (!rows3.slice(1).some((r) => r[0] === t)) {
    rows3.push([t, ...FUELS.map((k) => fmt(tot[k], ".1f"))]);
    const body = rows3.slice(1).sort((a, b) => a.join("\0") < b.join("\0") ? -1 : 1);
    await env.SITE.put(key, writeCSV(rows3[0], body));
  }
  return { time: t, units: units.length };
}
async function table(name, n4) {
  const lines = (await get(name)).split(/\r?\n/).slice(1);
  const out = /* @__PURE__ */ new Map();
  for (const line of lines) {
    if (!line) continue;
    const r = splitCSV(line);
    if (!/^\d{8}$/.test((r[0] || "").trim())) continue;
    out.set(`${r[0].slice(0, 4)}-${r[0].slice(4, 6)}-${r[0].slice(6, 8)}`, r.slice(1, 1 + n4).map(num2));
  }
  return out;
}
async function merge(env, read2, file, keys, fresh) {
  const text = await read2("data/power/" + file);
  const all = /* @__PURE__ */ new Map();
  if (text) {
    const lines = text.split(/\r?\n/);
    if (lines[0].trim() !== ["date", ...keys].join(",")) throw new Error(file + " \u6B04\u4F4D\u4E0D\u5C0D");
    for (const l of lines.slice(1)) if (l) all.set(l.slice(0, 10), l);
  }
  for (const [k, v] of fresh) all.set(k, [k, ...v.map(cell)].join(","));
  const ks = [...all.keys()].sort();
  await env.SITE.put("data/power/" + file, ["date," + keys.join(","), ...ks.map((k) => all.get(k))].join("\r\n") + "\r\n");
  return ks.length + " \u5929\u5230 " + ks[ks.length - 1];
}
async function tables(env, read2, part2) {
  const out = {};
  if (part2 === "daily") {
    const keys = ["supply", "peak", "reserve", "rate", "industry", "home"];
    out.daily = await merge(env, read2, "daily.csv", keys, await table("d006005/001.csv", keys.length));
    return out;
  }
  const old = await read2("data/power/reserve.csv");
  const year = new Date(Date.now() + 8 * 36e5).getUTCFullYear();
  const hasPast = old && old.includes("\n" + (year - 1) + "-12-");
  const res = hasPast ? /* @__PURE__ */ new Map() : await table("d006004/001.csv", 2);
  for (const [k, v] of await table("d006002/001.csv", 2)) res.set(k, v);
  out.reserve = await merge(env, read2, "reserve.csv", ["reserve", "rate"], res);
  const fk = ["supply", "peak", "rate", "reserve"];
  const fc = await table("d006007/001.csv", fk.length);
  if (fc.size) await env.SITE.put("data/power/forecast.csv", writeCSV(["date", ...fk], [...fc.keys()].sort().map((k) => [k, ...fc.get(k).map(cell)])));
  out.forecast = fc.size;
  return out;
}
async function updatePower(env, read2, part2) {
  return part2 === "live" ? live(env, read2) : tables(env, read2, part2);
}

// src/births_fetch.js
var API = "https://www.ris.gov.tw/rs-opendata/api/v1/datastore";
var KEY = "data/births/monthly.csv";
var STATE = "state/births.json";
var ZH = { "\u5340\u57DF\u5225": "site_id", "\u51FA\u751F\u6578_\u5408\u8A08_\u7537": "birth_total_m", "\u51FA\u751F\u6578_\u5408\u8A08_\u5973": "birth_total_f", "\u6B7B\u4EA1\u4EBA\u6578_\u7537": "death_m", "\u6B7B\u4EA1\u4EBA\u6578_\u5973": "death_f", "\u4EBA\u53E3\u6578_\u5408\u8A08": "people_total" };
var FIELDS2 = ["birth_total_m", "birth_total_f", "death_m", "death_f", "people_total"];
var n = (x) => {
  const s = String(x === void 0 || x === null ? "" : x).replace(/,/g, "").trim();
  return s === "" ? 0 : /^[+-]?\d+$/.test(s) ? parseInt(s, 10) : 0;
};
var tableFor = (y, m) => y * 100 + m >= 202009 ? "ODRP061" : "ODRP012";
function field(rec, key) {
  let i = rec.indexOf('"' + key + '":');
  if (i >= 0) i += key.length + 3;
  else {
    for (const [zh, en3] of Object.entries(ZH)) {
      if (en3 !== key) continue;
      i = rec.indexOf('"' + zh + '":');
      if (i >= 0) {
        i += zh.length + 3;
        break;
      }
    }
  }
  if (i < 0) return "";
  while (rec[i] === " ") i++;
  if (rec[i] === '"') return rec.slice(i + 1, rec.indexOf('"', i + 1));
  const m = /^[^,}]*/.exec(rec.slice(i, i + 40));
  return m ? m[0] : "";
}
function header(text, key) {
  const m = new RegExp('"' + key + '"\\s*:\\s*"?([^",}]*)').exec(text.slice(0, 600));
  return m ? m[1] : "";
}
async function updateBirths(env, read2) {
  const tw = new Date(Date.now() + 8 * 36e5);
  const today = tw.toISOString().slice(0, 10);
  let st = null;
  const so = await env.SITE.get(STATE);
  if (so) st = await so.json();
  if (!st) {
    const csv2 = await read2(KEY);
    if (!csv2) throw new Error("\u8B80\u4E0D\u5230 monthly.csv");
    const last = csv2.trimEnd().split(/\r?\n/).pop().slice(0, 7);
    let y = Number(last.slice(0, 4)), m = Number(last.slice(5, 7)) + 1;
    if (m === 13) {
      y++;
      m = 1;
    }
    if (y * 100 + m > tw.getUTCFullYear() * 100 + tw.getUTCMonth() + 1) return "\u5DF2\u662F\u6700\u65B0\uFF1A" + last;
    st = { y, m, page: 1, pages: 1, agg: {}, tried: "" };
  }
  if (st.page === 1 && st.tried === today) return `${st.y}-${st.m} \u4ECA\u5929\u5DF2\u8A66\u904E\uFF0C\u660E\u5929\u518D\u8A66`;
  const ym2 = `${st.y - 1911}${String(st.m).padStart(2, "0")}`;
  const r = await fetch(`${API}/${tableFor(st.y, st.m)}/${ym2}?PAGE=${st.page}`, { headers: { "user-agent": "taiwandata.info" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error("\u6236\u653F\u53F8 HTTP " + r.status);
  const text = await r.text();
  const start = text.indexOf("[");
  const empty = start < 0 || !/[{]\s*"/.test(text.slice(start, start + 50));
  if (empty) {
    if (st.page === 1) {
      st.tried = today;
      await env.SITE.put(STATE, JSON.stringify(st));
      return `${st.y}-${st.m} \u67E5\u7121\u8CC7\u6599\uFF08\u9084\u6C92\u516C\u5E03\uFF09`;
    }
  } else {
    st.pages = n(header(text, "totalPage")) || 1;
    const add2 = (site, vals) => {
      const county = [...site.trim()].slice(0, 3).join("");
      if (!county) return;
      const a = st.agg[county] || (st.agg[county] = [0, 0, 0, 0, 0]);
      vals.forEach((v, i) => a[i] += n(v));
    };
    const re = /"site_id":"([^"]*)"[^}]*?"people_total":"([^"]*)"[^}]*?"birth_total_m":"([^"]*)","birth_total_f":"([^"]*)"[^}]*?"death_m":"([^"]*)","death_f":"([^"]*)"/g;
    const hits = [];
    let m;
    while (m = re.exec(text)) hits.push(m);
    const size = n(header(text, "pageDataSize"));
    if (size && hits.length === size) for (const h of hits) add2(h[1], [h[3], h[4], h[5], h[6], h[2]]);
    else for (const rec of text.slice(start).split(/\}\s*,\s*\{/)) add2(field(rec, "site_id"), FIELDS2.map((k) => field(rec, k)));
  }
  if (!empty && st.page < st.pages) {
    st.page++;
    await env.SITE.put(STATE, JSON.stringify(st));
    return `${st.y}-${st.m} \u7B2C ${st.page - 1}/${st.pages} \u9801`;
  }
  const csv = await read2(KEY);
  const nl = csv.includes("\r\n") ? "\r\n" : "\n";
  const key = `${st.y}-${String(st.m).padStart(2, "0")}`;
  if (csv.includes(nl + key + ",")) {
    await env.SITE.delete(STATE);
    return key + " \u5DF2\u7D93\u6709\u4E86";
  }
  const counties = Object.keys(st.agg).sort();
  const add = counties.map((c) => [key, c, ...st.agg[c]].join(",")).join(nl);
  await env.SITE.put(KEY, csv.replace(/(\r?\n)*$/, "") + nl + add + nl);
  await env.SITE.delete(STATE);
  return `${key} \u5B8C\u6210\uFF1A${counties.length} \u7E23\u5E02`;
}

// src/alert_fetch.js
var ALERT_PAGE = "https://www.wra.gov.tw/EarlyWarning.aspx?n=18804&sms=9114";
var MAP_SIZE = [480, 568];
var COUNTY_SEEDS = {
  "\u57FA\u9686\u5E02": [386, 42],
  "\u81FA\u5317\u5E02": [362, 45],
  "\u65B0\u5317\u5E02": [345, 80],
  "\u6843\u5712\u5E02": [300, 60],
  "\u65B0\u7AF9\u5E02": [272, 97],
  "\u65B0\u7AF9\u7E23": [300, 120],
  "\u82D7\u6817\u7E23": [250, 140],
  "\u81FA\u4E2D\u5E02": [240, 185],
  "\u5F70\u5316\u7E23": [200, 230],
  "\u5357\u6295\u7E23": [280, 250],
  "\u96F2\u6797\u7E23": [190, 270],
  "\u5609\u7FA9\u5E02": [206, 306],
  "\u5609\u7FA9\u7E23": [240, 320],
  "\u81FA\u5357\u5E02": [180, 360],
  "\u9AD8\u96C4\u5E02": [250, 380],
  "\u5C4F\u6771\u7E23": [230, 460],
  "\u5B9C\u862D\u7E23": [400, 110],
  "\u82B1\u84EE\u7E23": [350, 250],
  "\u81FA\u6771\u7E23": [290, 420],
  "\u6F8E\u6E56\u7E23": [65, 333],
  "\u91D1\u9580\u7E23": [85, 178],
  "\u9023\u6C5F\u7E23": [32, 82]
};
async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function pngPixels(data, maxY = Infinity) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (sig.some((v, i2) => data[i2] !== v)) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 8, w = 0, h = 0, bpp = 4, ctype = 6, plte = null, trns = null;
  const idat = [];
  while (pos + 8 <= data.length) {
    const n4 = dv.getUint32(pos);
    const typ = String.fromCharCode(...data.subarray(pos + 4, pos + 8));
    const chunk = data.subarray(pos + 8, pos + 8 + n4);
    if (typ === "IHDR") {
      w = dv.getUint32(pos + 8);
      h = dv.getUint32(pos + 12);
      const depth = chunk[8], interlace = chunk[12];
      ctype = chunk[9];
      if (depth !== 8 || ![2, 3, 6].includes(ctype) || interlace) return null;
      bpp = { 6: 4, 2: 3, 3: 1 }[ctype];
    } else if (typ === "PLTE") plte = chunk;
    else if (typ === "tRNS") trns = chunk;
    else if (typ === "IDAT") idat.push(chunk);
    pos += 12 + n4;
  }
  const total = idat.reduce((s, c) => s + c.length, 0), all = new Uint8Array(total);
  let o = 0;
  for (const c of idat) {
    all.set(c, o);
    o += c.length;
  }
  const raw = await inflate(all);
  const stride = w * bpp, rows3 = [];
  let prev = new Uint8Array(stride), i = 0;
  for (let yy = 0; yy < Math.min(h, maxY + 1); yy++) {
    const f = raw[i], line = raw.subarray(i + 1, i + 1 + stride);
    i += 1 + stride;
    if (f === 1) for (let x = bpp; x < stride; x++) line[x] = line[x] + line[x - bpp] & 255;
    else if (f === 2) for (let x = 0; x < stride; x++) line[x] = line[x] + prev[x] & 255;
    else if (f === 3) {
      for (let x = 0; x < bpp; x++) line[x] = line[x] + (prev[x] >> 1) & 255;
      for (let x = bpp; x < stride; x++) line[x] = line[x] + (line[x - bpp] + prev[x] >> 1) & 255;
    } else if (f === 4) {
      for (let x = 0; x < bpp; x++) line[x] = line[x] + prev[x] & 255;
      for (let x = bpp; x < stride; x++) {
        const a = line[x - bpp], b = prev[x], c = prev[x - bpp];
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        line[x] = line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) & 255;
      }
    }
    prev = line;
    rows3.push(line);
  }
  const px = (yy, xx) => {
    const L4 = rows3[yy];
    if (ctype === 6) return [L4[xx * 4], L4[xx * 4 + 1], L4[xx * 4 + 2], L4[xx * 4 + 3]];
    if (ctype === 2) return [L4[xx * 3], L4[xx * 3 + 1], L4[xx * 3 + 2], 255];
    const k = L4[xx];
    return [plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2], trns && k < trns.length ? trns[k] : 255];
  };
  return [w, h, px];
}
function hue(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn, rc = (mx - r) / d, gc = (mx - g) / d, bc = (mx - b) / d;
  let h = r === mx ? bc - gc : g === mx ? 2 + rc - bc : 4 + gc - rc;
  h = h / 6;
  return h - Math.floor(h);
}
function lightOf(r, g, b, a) {
  if (a < 128 || Math.max(r, g, b) - Math.min(r, g, b) < 60) return "N";
  const h = hue(r / 255, g / 255, b / 255) * 360;
  if (h < 15 || h >= 330) return "R";
  if (h < 40) return "O";
  if (h < 70) return "Y";
  if (h < 170) return "G";
  return "N";
}
async function countyLights(img) {
  const maxY = Math.max(...Object.values(COUNTY_SEEDS).map((s) => s[1])) + 2;
  const p = await pngPixels(img, maxY);
  if (!p || p[0] !== MAP_SIZE[0] || p[1] !== MAP_SIZE[1]) return null;
  const px = p[2], out = {};
  for (const [name, [x, y]] of Object.entries(COUNTY_SEEDS)) {
    const votes = {};
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const [r, g, b, a] = px(y + dy, x + dx);
      if (a >= 128 && Math.min(r, g, b) < 100 && Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
      const k = lightOf(r, g, b, a);
      votes[k] = (votes[k] || 0) + 1;
    }
    let best = null;
    for (const k in votes) if (best === null || votes[k] > votes[best]) best = k;
    out[name] = best;
  }
  return out;
}
async function updateAlert(env, read2, checkSite) {
  const oldText = await read2("data/alert.json");
  let old = null;
  try {
    old = oldText ? JSON.parse(oldText) : null;
  } catch (e) {
    old = null;
  }
  if (old && old.pending) {
    if ((old.tries || 0) >= 3) {
      delete old.pending;
      delete old.tries;
      await putJSON(env, old);
      return "\u71C8\u865F\u5224\u8B80\u653E\u68C4\uFF08\u53EA\u986F\u793A\u5B98\u65B9\u5716\uFF09";
    }
    old.tries = (old.tries || 0) + 1;
    await putJSON(env, old);
    const o = await env.SITE.get("data/alert-map.png");
    const counties = o ? await countyLights(new Uint8Array(await o.arrayBuffer())) : null;
    delete old.pending;
    delete old.tries;
    old.counties = counties;
    old.any_alert = counties === null ? null : Object.values(counties).some((v) => v !== "N" && v !== null);
    await putJSON(env, old);
    return "\u71C8\u865F\u5224\u8B80\u5B8C\u6210\uFF1A" + old.published + (old.any_alert ? "\uFF08\u6709\u7E23\u5E02\u4EAE\u71C8\uFF09" : "");
  }
  if (!checkSite) return "\u71C8\u865F\uFF1A\u9019\u6B21\u4E0D\u6AA2\u67E5\u5B98\u7DB2";
  const r = await fetch(ALERT_PAGE, { headers: { "user-agent": "reservoir-site/0.1" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error("\u6C34\u5229\u7F72 HTTP " + r.status);
  const page6 = await r.text();
  const m = /src="([^"]*EarlyWarningMap_[^"]+)"/.exec(page6);
  const d = /現行水情燈號發布日期[\s\S]*?(\d{2,3})年(\d{1,2})月(\d{1,2})日/.exec(page6);
  if (!m) throw new Error("\u5B98\u7DB2\u627E\u4E0D\u5230\u71C8\u865F\u5716");
  const imageUrl = m[1].replace(/&amp;/g, "&");
  const published = d ? `${String(+d[1] + 1911).padStart(4, "0")}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}` : null;
  const file = (u) => (u || "").split("?")[0];
  if (old && old.published === published && file(old.image_url) === file(imageUrl)) return "\u71C8\u865F\u6C92\u8B8A\uFF1A" + published;
  let local = null, pending = false;
  try {
    const ir = await fetch(imageUrl, { headers: { "user-agent": "reservoir-site/0.1" } });
    if (!ir.ok) throw new Error("HTTP " + ir.status);
    await env.SITE.put("data/alert-map.png", await ir.arrayBuffer(), { httpMetadata: { contentType: "image/png" } });
    local = "data/alert-map.png";
    pending = true;
  } catch (e) {
    console.log("\u71C8\u865F\u5716\u4E0B\u8F09\u5931\u6557\uFF0C\u6539\u7528\u5B98\u65B9\u7DB2\u5740\uFF1A", String(e));
  }
  const doc = { published, image_url: imageUrl, local_image: local, any_alert: null, counties: null, source_url: ALERT_PAGE };
  if (pending) doc.pending = true;
  await putJSON(env, doc);
  return "\u71C8\u865F\u6709\u65B0\u5716\uFF1A" + published + "\uFF08\u4E0B\u4E00\u6B21\u6392\u7A0B\u5224\u8B80\u5404\u7E23\u5E02\uFF09";
}
var putJSON = (env, doc) => env.SITE.put("data/alert.json", JSON.stringify(doc, null, 1), { httpMetadata: { contentType: "application/json; charset=utf-8" } });

// src/inflate.js
var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var CLORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
function table2(lens, n4) {
  let m = 0;
  for (let i = 0; i < n4; i++) if (lens[i] > m) m = lens[i];
  const cnt = new Uint16Array(16), next = new Uint16Array(16);
  for (let i = 0; i < n4; i++) cnt[lens[i]]++;
  cnt[0] = 0;
  let code = 0;
  for (let b = 1; b <= 15; b++) {
    code = code + cnt[b - 1] << 1;
    next[b] = code;
  }
  const size = 1 << m, t = new Int32Array(size);
  for (let s = 0; s < n4; s++) {
    const L4 = lens[s];
    if (!L4) continue;
    let c = next[L4]++, r = 0;
    for (let k = 0; k < L4; k++) {
      r = r << 1 | c & 1;
      c >>= 1;
    }
    for (let j2 = r; j2 < size; j2 += 1 << L4) t[j2] = s << 4 | L4;
  }
  return { t, m, mask: size - 1 };
}
var FIXED;
function fixed2() {
  if (!FIXED) {
    const l = new Uint8Array(288);
    for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
    const d = new Uint8Array(30).fill(5);
    FIXED = [table2(l, 288), table2(d, 30)];
  }
  return FIXED;
}
function inflateSome(src, pos, win, budget) {
  let ip = 0, bb2 = 0, bc = 0;
  const need = (n4) => {
    while (bc < n4) {
      bb2 |= (ip < src.length ? src[ip] : 0) << bc;
      ip++;
      bc += 8;
    }
  };
  const bits = (n4) => {
    need(n4);
    const v = bb2 & (1 << n4) - 1;
    bb2 >>>= n4;
    bc -= n4;
    return v;
  };
  const sym = (h) => {
    need(h.m);
    const e = h.t[bb2 & h.mask];
    const L4 = e & 15;
    if (!L4) throw new Error("inflate: \u58DE\u6389\u7684\u8CC7\u6599");
    bb2 >>>= L4;
    bc -= L4;
    return e >> 4;
  };
  const seek = (b) => {
    ip = b >>> 3;
    bb2 = 0;
    bc = 0;
    if (b & 7) bits(b & 7);
  };
  const at = () => ip * 8 - bc;
  const header2 = () => {
    const last = bits(1), type = bits(2);
    if (type === 0) {
      bb2 >>>= bc & 7;
      bc -= bc & 7;
      ip -= bc >> 3;
      bb2 = 0;
      bc = 0;
      const left = src[ip] | src[ip + 1] << 8;
      ip += 4;
      return { last, type, left };
    }
    if (type === 1) {
      const [lt, dt2] = fixed2();
      return { last, type, lt, dt: dt2 };
    }
    if (type !== 2) throw new Error("inflate: \u4E0D\u8A8D\u8B58\u7684\u5340\u584A");
    const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4;
    const cl = new Uint8Array(19);
    for (let i = 0; i < hc; i++) cl[CLORD[i]] = bits(3);
    const ct = table2(cl, 19);
    const lens = new Uint8Array(hl + hd);
    for (let i = 0; i < hl + hd; ) {
      const s = sym(ct);
      if (s < 16) lens[i++] = s;
      else {
        let rep, v = 0;
        if (s === 16) {
          v = lens[i - 1];
          rep = 3 + bits(2);
        } else if (s === 17) rep = 3 + bits(3);
        else rep = 11 + bits(7);
        while (rep--) lens[i++] = v;
      }
    }
    return { last, type, lt: table2(lens.subarray(0, hl), hl), dt: table2(lens.subarray(hl), hd) };
  };
  const w0 = win ? win.length : 0;
  let out = new Uint8Array(w0 + budget + 1024), op = w0;
  if (w0) out.set(win);
  const room = (n4) => {
    if (op + n4 > out.length) {
      const o = new Uint8Array(Math.max(out.length * 2, op + n4));
      o.set(out.subarray(0, op));
      out = o;
    }
  };
  let blk = null, hdr = -1, done = false;
  if (pos && pos.hdr >= 0) {
    seek(pos.hdr);
    hdr = pos.hdr;
    blk = header2();
    if (blk.type === 0) blk.left = pos.left;
    seek(pos.bit);
  } else seek(pos ? pos.bit : 0);
  for (; ; ) {
    if (!blk) {
      hdr = at();
      blk = header2();
    }
    if (blk.type === 0) {
      const n4 = Math.min(blk.left, budget - (op - w0) > 0 ? budget - (op - w0) : 0);
      room(n4);
      out.set(src.subarray(ip, ip + n4), op);
      op += n4;
      ip += n4;
      blk.left -= n4;
      if (blk.left > 0) break;
    } else {
      let end = false;
      while (op - w0 < budget) {
        const s = sym(blk.lt);
        if (s < 256) {
          if (op >= out.length) room(1);
          out[op++] = s;
          continue;
        }
        if (s === 256) {
          end = true;
          break;
        }
        const li = s - 257, len = LBASE[li] + bits(LEXT[li]);
        const di = sym(blk.dt), dist = DBASE[di] + bits(DEXT[di]);
        if (dist > op) throw new Error("inflate: \u8DDD\u96E2\u8D85\u51FA\u7BC4\u570D");
        room(len);
        for (let k = 0; k < len; k++, op++) out[op] = out[op - dist];
      }
      if (!end) break;
    }
    if (blk.last) {
      done = true;
      break;
    }
    blk = null;
    if (op - w0 >= budget) break;
  }
  const np = blk && !done ? { bit: at(), hdr, left: blk.left || 0 } : { bit: at(), hdr: -1, left: 0 };
  return { out: out.slice(w0, op), pos: np, win: out.slice(Math.max(0, op - 32768), op), done };
}
function zipEntry(buf, name) {
  const u = new Uint8Array(buf), dv = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 101010256) e--;
  if (e < 0) throw new Error("zip: \u627E\u4E0D\u5230\u76EE\u9304");
  let p = dv.getUint32(e + 16, true);
  const n4 = dv.getUint16(e + 10, true), td = new TextDecoder();
  for (let i = 0; i < n4; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    if (td.decode(u.subarray(p + 46, p + 46 + nl)) === name) {
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      return { method, start, csize, usize };
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error("zip: \u6C92\u6709 " + name);
}

// src/ods_rows.js
var ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
var unent = (s) => s.indexOf("&") < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
var attr = (a, name) => {
  const m = a.match(new RegExp("(?:^|\\s)" + name + '\\s*=\\s*"([^"]*)"'));
  return m ? unent(m[1]) : null;
};
var strip = (s) => s.replace(/^[\s\u001c-\u001f\u0085]+|[\s\u001c-\u001f\u0085]+$/g, "");
var TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"]|"[^"]*")*?)(\/?)>|([^<]+)/g;
function cells(inner) {
  const row = [];
  let depth = 0, cur = null;
  TAG.lastIndex = 0;
  for (let m; m = TAG.exec(inner); ) {
    if (m[5] !== void 0) {
      if (cur && depth > 0) cur.text += m[5];
      continue;
    }
    const close = m[1] === "/", name = m[2], self = m[4] === "/";
    if (close) {
      depth--;
      if (depth === 0 && cur) {
        push(row, cur);
        cur = null;
      }
      continue;
    }
    if (depth === 0) {
      if (name === "table:table-cell" || name === "table:covered-table-cell") {
        cur = { a: m[3], text: "" };
        if (self) {
          push(row, cur);
          cur = null;
          continue;
        }
      } else cur = null;
    }
    if (!self) depth++;
  }
  while (row.length && row[row.length - 1] === "") row.pop();
  return row;
}
function push(row, c) {
  const n4 = parseInt(attr(c.a, "table:number-columns-repeated") || "1", 10);
  const v = strip(attr(c.a, "office:value") || unent(c.text));
  for (let i = 0; i < Math.min(n4, 80); i++) row.push(v);
}
var EV = /<table:table\s((?:[^>"]|"[^"]*")*)>|<table:table-row\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/g;
function scan(text) {
  const items = [];
  let end = 0;
  EV.lastIndex = 0;
  for (let m; m = EV.exec(text); ) {
    if (m[1] !== void 0) {
      if (m[1].endsWith("/")) continue;
      items.push(attr(m[1], "table:name") || "");
    } else items.push(m[3] === void 0 ? [] : cells(m[3]));
    end = EV.lastIndex;
  }
  return { items, rest: text.slice(end) };
}

// src/flights_parse.js
var AIRPORTS = {
  "\u81FA\u7063\u6843\u5712\u570B\u969B\u6A5F\u5834": "TPE",
  "\u9AD8\u96C4\u570B\u969B\u6A5F\u5834": "KHH",
  "\u81FA\u5317\u677E\u5C71\u570B\u969B\u6A5F\u5834": "TSA",
  "\u81FA\u4E2D\u570B\u969B\u6A5F\u5834": "RMQ",
  "\u82B1\u84EE\u6A5F\u5834": "HUN",
  "\u81FA\u6771\u6A5F\u5834": "TTT",
  "\u6F8E\u6E56\u6A5F\u5834": "MZG",
  "\u81FA\u5357\u6A5F\u5834": "TNN",
  "\u5609\u7FA9\u6A5F\u5834": "CYI",
  "\u4E03\u7F8E\u6A5F\u5834": "CMJ",
  "\u671B\u5B89\u6A5F\u5834": "WOT",
  "\u862D\u5DBC\u6A5F\u5834": "KYD",
  "\u7DA0\u5CF6\u6A5F\u5834": "GNI",
  "\u91D1\u9580\u6A5F\u5834": "KNH",
  "\u99AC\u7956\u5317\u7AFF\u6A5F\u5834": "MFK",
  "\u5C4F\u6771\u6A5F\u5834": "PIF",
  "\u65B0\u7AF9\u6A5F\u5834": "HSZ",
  "\u99AC\u7956\u5357\u7AFF\u6A5F\u5834": "LZN",
  "\u6046\u6625\u6A5F\u5834": "HCN"
};
var LF_SHEETS = [["32", "ALL"], ["32-1", "TPE"], ["32-2", "KHH"], ["32-3", "TSA"], ["32-4", "RMQ"], ["32-5", "HUN"], ["32-6", "TNN"]];
var ROUTE_SCOPES = { "": "ALL", "-1": "TPE", "-2": "KHH", "-3": "TSA", "-4": "RMQ" };
var pystrip = (s) => s.replace(/^[\s\u001c-\u001f\u0085]+|[\s\u001c-\u001f\u0085]+$/g, "");
var INT = /^\d{1,15}$/;
function num3(x) {
  if (INT.test(x)) return +x;
  if (x === "") return null;
  const s = pystrip(String(x).replace(/,/g, ""));
  if (/^[+-]?(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?$/.test(s)) return parseFloat(s.replace(/_/g, ""));
  if (/^[+-]?(?:inf|infinity)$/i.test(s)) return s[0] === "-" ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(s)) return NaN;
  return null;
}
var it = (x) => {
  const v = num3(x);
  return v !== null ? pyround(v) : 0;
};
var clean2 = (s) => (s || "").replace(/[\s　]+/g, "");
var ROC = (y) => parseInt(y, 10) + 1911;
var p2 = (m) => String(parseInt(m, 10)).padStart(2, "0");
var first = (sheets) => sheets.values().next().value || [];
function periodRows(rows3) {
  const out = [];
  let year = null;
  for (const r of rows3) {
    if (!r.length || !r[0]) continue;
    const lab = clean2(r[0]);
    let m = lab.match(/^(\d{2,3})年$/);
    if (m) {
      year = ROC(m[1]);
      if (r.length > 2 && num3(r[1]) !== null) out.push([String(year), r]);
      continue;
    }
    m = lab.match(/^(\d{1,2})月$/);
    if (m && year) out.push([`${year}-${p2(m[1])}`, r]);
  }
  const partial = new Set(out.filter(([p], i) => p.length === 4 && i + 1 < out.length && out[i + 1][0] === `${p}-01`).map(([p]) => p));
  return out.filter(([p]) => !partial.has(p));
}
function fixYears(rows3) {
  const seen = /* @__PURE__ */ new Map();
  for (const r of rows3) seen.set(r.period + "\0" + (r.airport ?? ""), r);
  return [...seen.values()];
}
function parseAirports(sheets) {
  const rows3 = first(sheets);
  const head = rows3.find((r) => r.length && r.some((c) => c.includes("\u81FA\u7063\u6843\u5712\u570B\u969B\u6A5F\u5834")));
  const cols = [];
  head.forEach((c, i) => {
    const name = clean2(c).replace(/^\d+\./, "");
    if (name === "\u7E3D\u8A08") cols.push(["ALL", i]);
    else if (name in AIRPORTS) cols.push([AIRPORTS[name], i]);
  });
  if (!rows3.some((r) => r.includes("\u5408\u8A08"))) throw new Error("\u88683 \u683C\u5F0F\u8B8A\u4E86\uFF08\u627E\u4E0D\u5230\u300C\u5408\u8A08\u300D\uFF09");
  const out = [];
  for (const [period, r] of periodRows(rows3)) {
    for (const [code, i] of cols) {
      const flights2 = i < r.length ? it(r[i]) : 0, pax = i + 1 < r.length ? it(r[i + 1]) : 0;
      const nxt = Math.min(...cols.map(([, k]) => k).filter((k) => k > i), head.length);
      const cargo = nxt - 1 < r.length ? num3(r[nxt - 1]) : null;
      out.push({ period, airport: code, flights: flights2, pax, cargo: cargo ? pyfloat(pyround(cargo, 1)) : "0" });
    }
  }
  return fixYears(out);
}
var SEG = ["period", "flights", "flights_intl", "flights_cross", "flights_dom", "pax", "pax_intl", "pax_cross", "pax_dom", "pax_transit"];
function parseSegments(sheets) {
  const rows3 = sheets.get("5") || first(sheets);
  const out = [];
  for (const [period, r] of periodRows(rows3)) {
    const v = r.slice(1, 10).map(it);
    if (v.length < 9) continue;
    const o = {};
    SEG.forEach((k, i) => o[k] = i ? v[i - 1] : period);
    out.push(o);
  }
  return fixYears(out);
}
function rocYear(rows3) {
  for (const r of rows3.slice(0, 8)) for (const c of r) {
    const m = clean2(c).match(/中華民國(\d{2,3})年/);
    if (m) return ROC(m[1]);
  }
  return null;
}
function parseLoadfactor(sheets) {
  const out = [];
  for (const [name, scope] of LF_SHEETS) {
    const rows3 = sheets.get(name);
    if (!rows3 || !rows3.length) continue;
    const y = rocYear(rows3);
    let block = -1;
    for (const r of rows3) {
      if (r.length && clean2(r[0]) === "\u6708\u5225") {
        block++;
        continue;
      }
      const m = (r.length ? clean2(r[0]) : "").match(/^(\d{1,2})月$/);
      if (!m || r.length < 13 || num3(r[1]) === null || !(block >= 0 && block <= 2)) continue;
      const lf = num3(r[4]);
      out.push({
        month: `${y}-${p2(m[1])}`,
        scope,
        region: ["all", "intl", "cross"][block],
        flights: it(r[1]),
        seats: it(r[2]),
        pax: it(r[3]),
        lf: lf === null ? "" : pyfloat(lf),
        in_pax: it(r[7]),
        in_seats: it(r[6]),
        out_pax: it(r[11]),
        out_seats: it(r[10])
      });
    }
  }
  return out;
}
function routeSheet(rows3) {
  const out = [];
  let region = null, dest2 = null;
  for (const r of rows3) {
    if (r.length < 14) continue;
    const a = clean2(r[0]), b = clean2(r[1]), c = clean2(r[2]);
    if (a.startsWith("\u570B\u969B")) {
      region = "intl";
      dest2 = null;
      continue;
    }
    if (a.startsWith("\u5169\u5CB8")) {
      region = "cross";
      dest2 = null;
      continue;
    }
    if (b === "\u7E3D\u8A08" || a === "\u7E3D\u8A08" || !region) continue;
    if (b && !c) {
      dest2 = b;
      continue;
    }
    if (c && dest2 && c !== "\u5408\u8A08") {
      const v = r.slice(3, 15).map(it);
      out.push({ region, dest: dest2, airline: c, flights: v[0], seats: v[1], pax: v[2], in_seats: v[5], in_pax: v[6], out_seats: v[9], out_pax: v[10] });
    }
  }
  return out;
}
function periodOf(rows3) {
  for (const r of rows3.slice(0, 10)) for (const c of r) {
    const s = clean2(c);
    let m = s.match(/中華民國(\d{2,3})年(\d{1,2})月至\d{2,3}年(\d{1,2})月/);
    if (m) return [`${ROC(m[1])}-ytd`, parseInt(m[3], 10)];
    m = s.match(/中華民國(\d{2,3})年(\d{1,2})月份/);
    if (m) return [`${ROC(m[1])}-${p2(m[2])}`, null];
    m = s.match(/^中華民國(\d{2,3})年$/);
    if (m) return [String(ROC(m[1])), null];
  }
  return [null, null];
}
function parseRoutes(sheets) {
  const out = /* @__PURE__ */ new Map(), through = /* @__PURE__ */ new Map();
  for (const [name, rows3] of sheets) {
    const m = name.match(/^(\d+)(-\d)?(_\d)?$/);
    if (!m || m[3]) continue;
    const scope = ROUTE_SCOPES[m[2] || ""];
    if (!scope) continue;
    const [period, upto] = periodOf(rows3);
    if (!period) continue;
    if (upto) through.set(period, upto);
    for (const r of routeSheet(rows3)) {
      if (!out.has(period)) out.set(period, []);
      out.get(period).push({ scope, ...r });
    }
  }
  return [out, through];
}
var FIELDS3 = {
  airports: [["period", "airport", "flights", "pax", "cargo"], ["period", "airport"]],
  segments: [SEG, ["period"]],
  loadfactor: [["month", "scope", "region", "flights", "seats", "pax", "lf", "in_pax", "in_seats", "out_pax", "out_seats"], ["month", "scope", "region"]]
};
var ROUTE_FIELDS = ["scope", "region", "dest", "airline", "flights", "seats", "pax", "in_pax", "in_seats", "out_pax", "out_seats"];
var toCSV = (fields, rows3) => writeCSV(fields, rows3.map((r) => fields.map((f) => r[f] === void 0 || r[f] === null ? "" : r[f])));
function mergeCSV(oldText, rows3, fields, key) {
  const old = /* @__PURE__ */ new Map();
  for (const r of readCSV(oldText || "")) old.set(key.map((k) => r[k]).join("\0"), r);
  for (const r of rows3) old.set(key.map((k) => String(r[k])).join("\0"), r);
  const ks = [...old.keys()].sort(pycmp);
  return toCSV(fields, ks.map((k) => old.get(k)));
}
var SUR = /[\uD800-\uDFFF]/;
function pycmp(a, b) {
  if (!SUR.test(a) && !SUR.test(b)) return a < b ? -1 : a > b ? 1 : 0;
  const A = [...a], B3 = [...b];
  for (let i = 0; i < Math.min(A.length, B3.length); i++) if (A[i] !== B3[i]) return A[i].codePointAt(0) - B3[i].codePointAt(0);
  return A.length - B3.length;
}
function parse(kind, sheets) {
  if (kind === "airports") return parseAirports(sheets);
  if (kind === "segments") return parseSegments(sheets);
  if (kind === "loadfactor") return parseLoadfactor(sheets);
  return parseRoutes(sheets);
}
function routeRow(st, r, out) {
  if (r.length < 14) return;
  const a = clean2(r[0]), b = clean2(r[1]), c = clean2(r[2]);
  if (a.startsWith("\u570B\u969B")) {
    st.region = "intl";
    st.dest = null;
    return;
  }
  if (a.startsWith("\u5169\u5CB8")) {
    st.region = "cross";
    st.dest = null;
    return;
  }
  if (b === "\u7E3D\u8A08" || a === "\u7E3D\u8A08" || !st.region) return;
  if (b && !c) {
    st.dest = b;
    return;
  }
  if (c && st.dest && c !== "\u5408\u8A08") {
    const v = r.slice(3, 15).map(it);
    const o = { scope: st.scope, region: st.region, dest: st.dest, airline: c, flights: v[0], seats: v[1], pax: v[2], in_seats: v[5], in_pax: v[6], out_seats: v[9], out_pax: v[10] };
    out.push([st.period, ROUTE_FIELDS.map((f) => csvCell(o[f] ?? "")).join(",")]);
  }
}
function routeStart(st, out) {
  const [period, upto] = periodOf(st.buf);
  if (!period) {
    st.skip = true;
    st.buf = null;
    return;
  }
  st.period = period;
  if (upto) st.through[period] = upto;
  const rows3 = st.buf;
  st.buf = null;
  for (const r of rows3) routeRow(st, r, out);
}
function feedRoutes(st, items, end, out) {
  st.through ||= {};
  for (const x of items) {
    if (typeof x === "string") {
      if (st.buf) routeStart(st, out);
      const m = x.match(/^(\d+)(-\d)?(_\d)?$/);
      const scope = m && !m[3] ? ROUTE_SCOPES[m[2] || ""] : void 0;
      Object.assign(st, { skip: !scope, scope: scope || null, buf: scope ? [] : null, period: null, region: null, dest: null });
      continue;
    }
    if (st.skip || st.skip === void 0) continue;
    if (st.buf) {
      st.buf.push(x);
      if (st.buf.length >= 10) routeStart(st, out);
      continue;
    }
    routeRow(st, x, out);
  }
  if (end && st.buf) routeStart(st, out);
}

// src/flights_fetch.js
var CAA = (id) => `https://www.caa.gov.tw/FileAtt.ashx?lang=1&id=${id}`;
var SOURCES = { airports: 30683, segments: 30682, loadfactor: 30678, routes: 30680, routes_year: 34966 };
var STATE2 = "state/flights.json";
var BUDGET = 6e4;
var W = (kind) => `work/flights/${kind}/`;
var UA = { "user-agent": "taiwandata.info" };
function splitCSVLine(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
async function updateFlights(env, read2) {
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
  const so = await env.SITE.get(STATE2);
  const st = so ? await so.json() : { checked: "", queue: [] };
  if (st.checked !== today) {
    const srcText = await read2("data/flights/source.json");
    const seen = srcText ? JSON.parse(srcText) : {};
    const queue = [];
    for (const [kind, id] of Object.entries(SOURCES)) {
      const r = await fetch(CAA(id), { headers: UA, cf: { cacheTtl: 0 } });
      if (!r.ok) throw new Error(`\u6C11\u822A\u5C40 ${kind} HTTP ${r.status}`);
      const row = splitCSVLine((await r.text()).replace(/^﻿/, "").split(/\r?\n/)[1] || "");
      const version = row[1], url = row[3];
      if (!version || !url) throw new Error(`\u6C11\u822A\u5C40 ${kind} \u7248\u672C\u8868\u770B\u4E0D\u61C2`);
      const raw = await env.SITE.head(`data/flights/raw/${kind}.ods`);
      const rawVer = raw && raw.customMetadata ? decodeURIComponent(raw.customMetadata.version || "") : "";
      const parse2 = seen[kind] !== version || !(st.done || []).includes(kind);
      if (parse2 || rawVer !== version) queue.push({ kind, version, url, parse: parse2, downloaded: rawVer === version });
    }
    st.checked = today;
    const prev = st.queue || [];
    st.queue = queue.map((q) => prev.find((p) => p.kind === q.kind && p.version === q.version) || q).concat(prev.filter((p) => !queue.some((q) => q.kind === p.kind)));
    await env.SITE.put(STATE2, JSON.stringify(st));
    return "\u6C11\u822A\u5C40\u7248\u672C\u6AA2\u67E5\uFF1A" + (queue.map((q) => q.kind + " " + q.version).join("\u3001") || "\u90FD\u6C92\u8B8A");
  }
  const job = (st.queue || []).find((q) => !q.downloaded);
  if (job) {
    const r = await fetch(job.url, { headers: UA, cf: { cacheTtl: 0 } });
    if (!r.ok) throw new Error(`\u6C11\u822A\u5C40 ${job.kind} \u6A94\u6848 HTTP ${r.status}`);
    const buf = await r.arrayBuffer();
    await env.SITE.put(`data/flights/raw/${job.kind}.ods`, buf, {
      httpMetadata: { contentType: "application/vnd.oasis.opendocument.spreadsheet" },
      customMetadata: { version: encodeURIComponent(job.version) }
    });
    job.downloaded = true;
    if (!job.parse) st.queue = st.queue.filter((q) => q !== job);
    await env.SITE.put(STATE2, JSON.stringify(st));
    return `\u6C11\u822A\u5C40 ${job.kind} ${job.version} \u539F\u6A94\u5DF2\u5B58\uFF08${buf.byteLength} bytes\uFF09`;
  }
  const pj2 = (st.queue || []).find((q) => q.downloaded && q.parse);
  if (pj2) {
    if ((pj2.tries || 0) >= 5) {
      st.queue = st.queue.filter((q) => q !== pj2);
      await env.SITE.put(STATE2, JSON.stringify(st));
      throw new Error(`\u6C11\u822A\u5C40 ${pj2.kind}\uFF1A\u6574\u7406\u4E00\u76F4\u5931\u6557\uFF0C\u5148\u653E\u68C4\uFF08\u7DB2\u7AD9\u6CBF\u7528\u820A\u8CC7\u6599\uFF09`);
    }
    pj2.tries = (pj2.tries || 0) + 1;
    await env.SITE.put(STATE2, JSON.stringify(st));
    const msg = pj2.inflated ? await finish(env, read2, pj2) : await step(env, pj2);
    pj2.tries = 0;
    if (pj2.finished) {
      st.queue = st.queue.filter((q) => q !== pj2);
      st.done = [.../* @__PURE__ */ new Set([...st.done || [], pj2.kind])];
    }
    await env.SITE.put(STATE2, JSON.stringify(st));
    return msg;
  }
  return "\u6C11\u822A\u5C40\uFF1A\u6C92\u6709\u8981\u505A\u7684\u4E8B";
}
async function step(env, job) {
  const raw = await env.SITE.get(`data/flights/raw/${job.kind}.ods`);
  if (!raw) {
    job.downloaded = false;
    return `\u6C11\u822A\u5C40 ${job.kind}\uFF1A\u539F\u6A94\u4E0D\u898B\u4E86\uFF0C\u91CD\u6293`;
  }
  const buf = await raw.arrayBuffer();
  const e = zipEntry(buf, "content.xml");
  const src = new Uint8Array(buf, e.start, e.csize);
  const [wo, co] = job.pos ? await Promise.all([env.SITE.get(W(job.kind) + "win"), env.SITE.get(W(job.kind) + "carry")]) : [null, null];
  const win = wo ? new Uint8Array(await wo.arrayBuffer()) : null;
  const carry = co ? new Uint8Array(await co.arrayBuffer()) : new Uint8Array(0);
  let r;
  if (e.method === 0) {
    const from = job.pos ? job.pos.bit >>> 3 : 0, to = Math.min(src.length, from + BUDGET);
    r = { out: src.slice(from, to), pos: { bit: to * 8, hdr: -1, left: 0 }, win: null, done: to >= src.length };
  } else r = inflateSome(src, job.pos, win, BUDGET);
  const bytes = new Uint8Array(carry.length + r.out.length);
  bytes.set(carry);
  bytes.set(r.out, carry.length);
  let cut = bytes.length;
  if (!r.done) {
    cut = bytes.lastIndexOf(60);
    if (cut < 0) cut = 0;
  }
  const { items, rest } = scan(new TextDecoder().decode(bytes.subarray(0, cut)));
  const n4 = job.parts || 0;
  let part2 = items;
  if (!(job.kind in FIELDS3)) {
    part2 = [];
    job.rs ||= {};
    feedRoutes(job.rs, items, r.done, part2);
  }
  const puts = [env.SITE.put(W(job.kind) + `p${n4}.json`, JSON.stringify(part2))];
  if (!r.done) {
    const re = new TextEncoder().encode(rest), tail = bytes.subarray(cut);
    const c2 = new Uint8Array(re.length + tail.length);
    c2.set(re);
    c2.set(tail, re.length);
    puts.push(env.SITE.put(W(job.kind) + "carry", c2));
    if (r.win) puts.push(env.SITE.put(W(job.kind) + "win", r.win));
  }
  await Promise.all(puts);
  job.parts = n4 + 1;
  job.pos = r.pos;
  job.out = (job.out || 0) + r.out.length;
  if (r.done) job.inflated = true;
  return `\u6C11\u822A\u5C40 ${job.kind}\uFF1A\u89E3\u958B\u7B2C ${n4 + 1} \u6BB5\uFF08\u5171 ${job.out} bytes${r.done ? "\uFF0C\u89E3\u5B8C\u4E86" : ""}\uFF09`;
}
async function finish(env, read2, job) {
  const parts = await Promise.all(Array.from({ length: job.parts }, (_, i) => env.SITE.get(W(job.kind) + `p${i}.json`).then((o) => o ? o.text() : null)));
  if (parts.some((p) => p === null)) {
    Object.assign(job, { pos: null, parts: 0, out: 0, inflated: false, rs: null });
    return `\u6C11\u822A\u5C40 ${job.kind}\uFF1A\u5206\u6BB5\u4E0D\u898B\u4E86\uFF0C\u91CD\u89E3`;
  }
  const puts = [];
  if (job.kind in FIELDS3) {
    const sheets = /* @__PURE__ */ new Map();
    let rows3 = null;
    for (const p of parts) for (const x of JSON.parse(p)) {
      if (typeof x === "string") {
        rows3 = [];
        sheets.set(x, rows3);
      } else if (rows3) rows3.push(x);
    }
    const res = parse(job.kind, sheets);
    if (res.length < 10) throw new Error(`\u6C11\u822A\u5C40 ${job.kind}\uFF1A\u6574\u7406\u7D50\u679C\u592A\u5C11\uFF0C\u4FDD\u7559\u820A\u8CC7\u6599`);
    const [fields, key] = FIELDS3[job.kind];
    puts.push([`data/flights/${job.kind}.csv`, mergeCSV(await read2(`data/flights/${job.kind}.csv`), res, fields, key), "text/csv; charset=utf-8"]);
  } else {
    const periods = /* @__PURE__ */ new Map();
    for (const p of parts) for (const [k, line] of JSON.parse(p)) {
      if (!periods.has(k)) periods.set(k, []);
      periods.get(k).push(line);
    }
    if (!periods.size) throw new Error(`\u6C11\u822A\u5C40 ${job.kind}\uFF1A\u627E\u4E0D\u5230\u822A\u7DDA\u8CC7\u6599\uFF0C\u4FDD\u7559\u820A\u8CC7\u6599`);
    const head = ROUTE_FIELDS.join(",") + "\r\n";
    for (const [p, ls] of periods) puts.push([`data/flights/routes/${p}.csv`, head + ls.join("\r\n") + "\r\n", "text/csv; charset=utf-8"]);
    const through = Object.entries(job.rs && job.rs.through || {});
    if (through.length) {
      const t = await read2("data/flights/routes/ytd.json");
      const old2 = t ? JSON.parse(t) : {};
      for (const [k, v] of through) old2[k] = v;
      puts.push(["data/flights/routes/ytd.json", JSON.stringify(old2, null, 1) + "\n", "application/json"]);
    }
  }
  const st = await read2("data/flights/source.json");
  const seen = st ? JSON.parse(st) : {};
  seen[job.kind] = job.version;
  puts.push(["data/flights/source.json", JSON.stringify(seen, null, 1) + "\n", "application/json"]);
  await Promise.all(puts.map(([k, v, ct]) => env.SITE.put(k, v, { httpMetadata: { contentType: ct } })));
  const old = await env.SITE.list({ prefix: W(job.kind) });
  if (old.objects.length) await env.SITE.delete(old.objects.map((o) => o.key));
  job.finished = true;
  return `\u6C11\u822A\u5C40 ${job.kind} ${job.version}\uFF1A\u7DB2\u7AD9\u8CC7\u6599\u5DF2\u66F4\u65B0\uFF08${puts.length} \u500B\u6A94\u6848\uFF09`;
}

// src/travel_build.js
var PURPOSES = ["\u696D\u52D9", "\u89C0\u5149", "\u63A2\u89AA", "\u6703\u8B70", "\u6C42\u5B78", "\u5C55\u89BD", "\u91AB\u7642", "\u5176\u4ED6"];
var PORTS = ["\u98DB\u6A5F\u677E\u5C71", "\u98DB\u6A5F\u6843\u5712", "\u98DB\u6A5F\u81FA\u4E2D", "\u98DB\u6A5F\u9AD8\u96C4", "\u98DB\u6A5F\u5176\u4ED6", "\u8F2A\u8239\u5C0F\u8A08"];
function rows(text) {
  text = text.replace(/^﻿/, "");
  const out = [];
  let row = [], cur = "", q = false, i = 0, any = false;
  const n4 = text.length;
  while (i < n4) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i += 2;
          continue;
        }
        q = false;
        i++;
        continue;
      }
      cur += ch;
      i++;
      continue;
    }
    if (ch === '"' && cur === "") {
      q = true;
      any = true;
      i++;
      continue;
    }
    if (ch === ",") {
      row.push(cur);
      cur = "";
      any = true;
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (any || cur !== "") row.push(cur);
      out.push(row);
      row = [];
      cur = "";
      any = false;
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    cur += ch;
    i++;
  }
  if (any || cur !== "") {
    row.push(cur);
    out.push(row);
  }
  return out;
}
var pyStrip = (s) => s.replace(/^[\s\u001c-\u001f\u0085]+|[\s\u001c-\u001f\u0085]+$/g, "");
var isDigit = (s) => s.length > 0 && /^\d+$/.test(s);
var INT2 = /^\d{1,15}$/;
function it2(x) {
  if (INT2.test(x)) return +x;
  x = pyStrip(String(x).replace(/,/g, "").replace(/%/g, "").trim());
  x = x.replace(/_/g, "");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(x)) return null;
  return Math.trunc(parseFloat(x));
}
function place(s) {
  s = pyStrip(s).replace(/\s+/g, " ");
  return s.replace(/([^\x00-\x7f])([A-Za-z])/g, "$1 $2");
}
var part = (r, i, n4) => {
  const m = r.length - 1, a = Math.floor(m * i / n4), b = Math.floor(m * (i + 1) / n4);
  return r.slice(1 + a, 1 + b);
};
function wide(text, i = 0, n4 = 1) {
  const r = rows(text);
  const years = r[0].slice(2);
  const out = [];
  for (const row of part(r, i, n4)) {
    if (row.length < 3) continue;
    const vals = row.slice(2);
    for (let k = 0; k < Math.min(years.length, vals.length); k++) {
      const v = it2(vals[k]), y = pyStrip(years[k]);
      if (v !== null && isDigit(y)) out.push([parseInt(years[k], 10), pyStrip(row[0]), place(row[1]), v]);
    }
  }
  return out;
}
function yearlyTotal(text, col) {
  const r = rows(text);
  const i = r[0].includes(col) ? r[0].indexOf(col) : 1;
  const o = /* @__PURE__ */ new Map();
  for (const row of r.slice(1)) if (row.length && isDigit(pyStrip(row[0])) && it2(row[i]) !== null) o.set(parseInt(row[0], 10), it2(row[i]));
  return o;
}
function long(text, cols, i = 0, n4 = 1) {
  const r = rows(text);
  const head = r[0].map(pyStrip);
  const out = [], ks = cols.map((c) => [c, head.indexOf(c)]).filter(([, k]) => k >= 0);
  for (const row of part(r, i, n4)) {
    if (row.length < head.length || !isDigit(pyStrip(row[0]))) continue;
    const p = place(row[2]), y = parseInt(row[0], 10);
    for (const [c, k] of ks) {
      const v = it2(row[k]);
      if (v !== null) out.push([y, p, c, v]);
    }
  }
  return out;
}
var JOBS = [
  ["inbound.csv", 0, 2],
  ["inbound.csv", 1, 2],
  ["outbound.csv", 0, 1],
  ["totals.csv", 0, 1],
  ...[0, 1, 2, 3].map((i) => ["purpose.csv", i, 4]),
  ...[0, 1, 2, 3].map((i) => ["ports.csv", i, 4])
];
var HEAD = {
  "inbound.csv": ["year", "area", "place", "count"],
  "outbound.csv": ["year", "area", "place", "count"],
  "totals.csv": ["year", "inbound", "outbound"],
  "purpose.csv": ["year", "place", "purpose", "count"],
  "ports.csv": ["year", "place", "port", "count"]
};
function buildPart(f, i, n4, src) {
  let body;
  if (f === "inbound.csv") body = wide(src[7], i, n4);
  else if (f === "outbound.csv") body = wide(src[1], i, n4);
  else if (f === "totals.csv") {
    const inb = yearlyTotal(src[12], "\u7E3D\u8A08\u4EBA\u6578"), outb = yearlyTotal(src[17], "\u5408\u8A08");
    const ys = [.../* @__PURE__ */ new Set([...inb.keys(), ...outb.keys()])].sort((a, b) => a - b);
    body = ys.map((y) => [y, inb.has(y) ? inb.get(y) : "", outb.has(y) ? outb.get(y) : ""]);
  } else if (f === "purpose.csv") body = long(src[6], PURPOSES, i, n4);
  else body = long(src[13], PORTS, i, n4);
  const t = writeCSV(HEAD[f], body);
  return i === 0 ? t : t.slice(t.indexOf("\r\n") + 2);
}
var SRC = { "inbound.csv": [7], "outbound.csv": [1], "totals.csv": [12, 17], "purpose.csv": [6], "ports.csv": [13] };

// src/travel_fetch.js
var URL2 = (n4) => `https://stat.taiwan.net.tw/data/opendata/${n4}`;
var TRAVEL_IDS = [7, 1, 12, 17, 6, 13];
var STATE3 = "state/travel.json";
async function sha(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function updateTravel(env) {
  const today = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
  const so = await env.SITE.get(STATE3);
  const st = so ? await so.json() : { day: "", done: [], changed: [] };
  if (st.day !== today) {
    st.day = today;
    st.done = [];
  }
  const n4 = TRAVEL_IDS.find((x) => !st.done.includes(x));
  if (n4 === void 0) {
    if (!st.changed.length && st.built) return "\u89C0\u5149\u7F72\uFF1A\u4ECA\u5929\u90FD\u6AA2\u67E5\u904E\u4E86";
    const bi = st.bi || 0;
    if (bi < JOBS.length) {
      const [f, i, n5] = JOBS[bi], src = {};
      for (const id of SRC[f]) {
        const o = await env.SITE.get(`data/travel/raw/${id}.csv`);
        if (!o) return `\u89C0\u5149\u7F72\uFF1A\u7F3A\u539F\u6A94 ${id}`;
        src[id] = new TextDecoder().decode(await o.arrayBuffer());
      }
      await env.SITE.put(`work/travel/${f}.${i}`, buildPart(f, i, n5, src));
      st.bi = bi + 1;
      await env.SITE.put(STATE3, JSON.stringify(st));
      return `\u89C0\u5149\u7F72\uFF1A\u6574\u7406 ${f} \u7B2C ${i + 1}/${n5} \u6BB5`;
    }
    const out = {};
    for (const [f, i] of JOBS) {
      const o = await env.SITE.get(`work/travel/${f}.${i}`);
      if (!o) {
        st.bi = 0;
        await env.SITE.put(STATE3, JSON.stringify(st));
        return "\u89C0\u5149\u7F72\uFF1A\u5206\u6BB5\u4E0D\u898B\u4E86\uFF0C\u91CD\u505A";
      }
      out[f] = (out[f] || "") + await o.text();
    }
    if (out["totals.csv"].split("\n").length < 30 || out["inbound.csv"].length < 1e4) throw new Error("\u89C0\u5149\u7F72\uFF1A\u6574\u7406\u7D50\u679C\u592A\u5C11\uFF0C\u4FDD\u7559\u820A\u8CC7\u6599");
    for (const f in out) await env.SITE.put(`data/travel/${f}`, out[f], { httpMetadata: { contentType: "text/csv; charset=utf-8" } });
    st.changed = [];
    st.built = true;
    st.bi = 0;
    await env.SITE.put(STATE3, JSON.stringify(st));
    return "\u89C0\u5149\u7F72\uFF1A\u7DB2\u7AD9\u8CC7\u6599\u5DF2\u66F4\u65B0";
  }
  const r = await fetch(URL2(n4), { headers: { "user-agent": "taiwandata.info" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error(`\u89C0\u5149\u7F72 ${n4} HTTP ${r.status}`);
  const buf = await r.arrayBuffer();
  if (buf.byteLength < 100) throw new Error(`\u89C0\u5149\u7F72 ${n4} \u6A94\u6848\u592A\u5C0F`);
  const h = await sha(buf);
  const key = `data/travel/raw/${n4}.csv`;
  const old = await env.SITE.head(key);
  st.done.push(n4);
  let msg = `\u89C0\u5149\u7F72 ${n4}\uFF1A\u6C92\u8B8A`;
  if (!old || (old.customMetadata || {}).sha !== h) {
    await env.SITE.put(key, buf, { httpMetadata: { contentType: "text/csv; charset=utf-8" }, customMetadata: { sha: h } });
    if (old) st.changed = [.../* @__PURE__ */ new Set([...st.changed, n4])];
    msg = `\u89C0\u5149\u7F72 ${n4}\uFF1A${old ? "\u6709\u65B0\u8CC7\u6599" : "\u539F\u6A94\u5DF2\u5B58"}\uFF08${buf.byteLength} bytes\uFF09`;
  }
  await env.SITE.put(STATE3, JSON.stringify(st));
  return msg;
}

// src/home.js
var MAJOR = /* @__PURE__ */ new Set([
  "10201",
  "10205",
  "10401",
  "10405",
  "10501",
  "10601",
  "20101",
  "20201",
  "20202",
  "20501",
  "20502",
  "20503",
  "20509",
  "30301",
  "30401",
  "30501",
  "30502",
  "30503",
  "30802",
  "30901",
  "31201"
]);
var FUELS2 = ["nuclear", "coal", "lng", "cogen", "oil", "solar", "wind", "hydro", "other", "storage"];
var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var pf = (s) => {
  const x = Number(String(s).trim());
  return String(s).trim() === "" || Number.isNaN(x) ? null : x;
};
var T = {
  zh: { power: (v) => `${fmt(v, ",.0f")}<small>\u842C\u74E9</small>`, pt: " \u500B\u767E\u5206\u9EDE", lights: { green: "\u7DA0\u71C8", yellow: "\u9EC3\u71C8", orange: "\u6A58\u71C8" }, reserve: "\u5099\u8F49\u5BB9\u91CF\u7387", vs_ly: "\u6BD4\u53BB\u5E74\u540C\u671F", updated: "\u8CC7\u6599\u66F4\u65B0" },
  en: { power: (v) => `${fmt(v / 100, ",.1f")}<small>GW</small>`, pt: " pts", lights: { green: "Green", yellow: "Yellow", orange: "Orange" }, reserve: "Operating reserve", vs_ly: "vs. a year ago", updated: "Updated" },
  ja: { power: (v) => `${fmt(v, ",.0f")}<small>\u4E07kW</small>`, pt: "\u30DD\u30A4\u30F3\u30C8", lights: { green: "\u7DD1", yellow: "\u9EC4", orange: "\u6A59" }, reserve: "\u4E88\u5099\u7387", vs_ly: "\u524D\u5E74\u540C\u671F\u6BD4", updated: "\u30C7\u30FC\u30BF\u66F4\u65B0" },
  ko: { power: (v) => `${fmt(v, ",.0f")}<small>\uB9CC kW</small>`, pt: "%p", lights: { green: "\uCD08\uB85D", yellow: "\uB178\uB791", orange: "\uC8FC\uD669" }, reserve: "\uC6B4\uC601\uC608\uBE44\uC728", vs_ly: "\uC804\uB144 \uB3D9\uAE30 \uB300\uBE44", updated: "\uB370\uC774\uD130 \uC5C5\uB370\uC774\uD2B8" }
};
function dt(lang, iso) {
  const mo = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10)), hm = iso.slice(11, 16);
  return lang === "en" ? `${MON[mo - 1]} ${d}, ${hm}` : `${mo}/${d} ${hm}`;
}
function lineChart(vals, w = 140, h = 44) {
  if (vals.length < 2) return "";
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1;
  const pts = vals.map((v, i) => [3 + i * (w - 9) / (vals.length - 1), 5 + (h - 12) * (1 - (v - lo) / span)]);
  const d = pts.map(([x2, y2]) => `${fmt(x2, ".1f")},${fmt(y2, ".1f")}`).join(" ");
  const [x, y] = pts[pts.length - 1];
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="base" d="M0 ${h - 0.5}H${w}"/><polygon class="area" points="3,${h - 1} ${d} ${fmt(x, ".1f")},${h - 1}"/><polyline class="ln" points="${d}"/><path class="pt" d="M${fmt(x, ".1f")} ${fmt(y, ".1f")}h0"/></svg>`;
}
function chip(val, label, unit2 = "%", digits = 1) {
  if (val === null || val === void 0) return "";
  const [cls, arrow] = val > 0.05 ? ["up", "\u25B2"] : val < -0.05 ? ["down", "\u25BC"] : ["flat", "\u25B6"];
  return `<span class="chg"><b class="chip ${cls}">${arrow} ${fmt(Math.abs(val), `.${digits}f`)}${unit2}</b>${esc(label)}</span>`;
}
function recent(text, n4) {
  text = text.replace(/^\uFEFF/, "");
  const nl = text.indexOf("\n"), head = splitCSV(text.slice(0, nl).replace(/\r$/, ""));
  const iD = head.indexOf("date"), iI = head.indexOf("id"), iP = head.indexOf("percent"), iC = head.indexOf("capacity");
  const seen = /* @__PURE__ */ new Set();
  let end = text.length, cut = nl + 1;
  while (end > nl + 1) {
    const s = text.lastIndexOf("\n", end - 1), line = text.slice(s + 1, end).replace(/\r$/, "");
    if (line) {
      const c = splitCSV(line);
      if (MAJOR.has(c[iI]) && c[iP] && c[iC] && Number(c[iP]) >= 0 && !seen.has(c[iD])) {
        if (seen.size === n4) {
          cut = end + 1;
          break;
        }
        seen.add(c[iD]);
      }
    }
    end = s;
  }
  return text.slice(0, nl + 1) + text.slice(cut);
}
function reservoirData(latestText, historyText) {
  const lat = JSON.parse(latestText);
  const maj = lat.reservoirs.filter((r) => MAJOR.has(r.id) && r.percent !== null && r.percent !== void 0 && r.percent >= 0 && !r.suspect && r.capacity).map((r) => ({ ...r, percent: Math.min(r.percent, 100), last_year_percent: r.last_year_percent === null || r.last_year_percent === void 0 ? null : Math.min(r.last_year_percent, 100) }));
  const cap = pysum(maj.map((r) => r.capacity));
  const ly = maj.filter((r) => r.last_year_percent !== null);
  const daily = /* @__PURE__ */ new Map();
  for (const r of readCSV(recent(historyText, 30))) {
    if (MAJOR.has(r.id) && r.percent && r.capacity && Number(r.percent) >= 0) {
      if (!daily.has(r.date)) daily.set(r.date, [0, 0]);
      const a = daily.get(r.date);
      a[0] += Math.min(Number(r.percent), 100) * Number(r.capacity);
      a[1] += Number(r.capacity);
    }
  }
  const days = [...daily.keys()].sort().slice(-30);
  return {
    pct: pysum(maj.map((r) => r.percent * r.capacity)) / cap,
    last_year: ly.length ? pysum(ly.map((r) => r.last_year_percent * r.capacity)) / pysum(ly.map((r) => r.capacity)) : null,
    when: maj.map((r) => r.observed_at).reduce((a, b) => b > a ? b : a),
    spark: days.map((d) => daily.get(d)[0] / daily.get(d)[1]),
    generated_at: lat.generated_at
  };
}
function powerData(latestText, reserveText, hourlyText) {
  const pw = JSON.parse(latestText);
  const rvAll = readCSV(reserveText);
  const rv = rvAll[rvAll.length - 1];
  const today = pw.time.slice(0, 10);
  const curve = hourlyText ? readCSV(hourlyText).filter((r) => r.time.startsWith(today)).map((r) => pysum(FUELS2.map((f) => pf(r[f] || 0))) / 10) : [];
  const rate = Number(rv.rate);
  return { now: pysum(pw.units.map((u) => u.mw || 0)) / 10, when: pw.time, rate, light: rate >= 10 ? "green" : rate >= 6 ? "yellow" : "orange", spark: curve };
}
function rows2(lang, r, p) {
  const t = T[lang];
  return {
    reservoir: { num: `${fmt(r.pct, ".1f")}<small>%</small>`, chg: chip(r.last_year !== null ? r.pct - r.last_year : null, t.vs_ly, t.pt), chart: lineChart(r.spark), when: dt(lang, r.when) },
    power: {
      num: t.power(p.now),
      chg: `<span class="chg"><b class="chip ok"><i class="lamp ${p.light}"></i>${t.lights[p.light]}</b>${esc(t.reserve)} ${fmt(p.rate, ".1f")}%</span>`,
      chart: lineChart(p.spark),
      when: dt(lang, p.when)
    },
    updated: r.generated_at ? `${t.updated} ${esc(dt(lang, r.generated_at))}` : null
  };
}

// src/consts.json
var bb = { W: 420, H: 280, L: 50, R: 14, T: 12, B: 26, MON: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], PREFIX: { zh: "", en: "en/", ja: "jp/", ko: "kr/" }, COUNTIES: [["\u81FA\u5317\u5E02", "taipei"], ["\u65B0\u5317\u5E02", "new-taipei"], ["\u6843\u5712\u5E02", "taoyuan"], ["\u81FA\u4E2D\u5E02", "taichung"], ["\u81FA\u5357\u5E02", "tainan"], ["\u9AD8\u96C4\u5E02", "kaohsiung"], ["\u57FA\u9686\u5E02", "keelung"], ["\u65B0\u7AF9\u5E02", "hsinchu-city"], ["\u65B0\u7AF9\u7E23", "hsinchu-county"], ["\u82D7\u6817\u7E23", "miaoli"], ["\u5F70\u5316\u7E23", "changhua"], ["\u5357\u6295\u7E23", "nantou"], ["\u96F2\u6797\u7E23", "yunlin"], ["\u5609\u7FA9\u5E02", "chiayi-city"], ["\u5609\u7FA9\u7E23", "chiayi-county"], ["\u5C4F\u6771\u7E23", "pingtung"], ["\u5B9C\u862D\u7E23", "yilan"], ["\u82B1\u84EE\u7E23", "hualien"], ["\u81FA\u6771\u7E23", "taitung"], ["\u6F8E\u6E56\u7E23", "penghu"], ["\u91D1\u9580\u7E23", "kinmen"], ["\u9023\u6C5F\u7E23", "lienchiang"]], JS: `<script>
(function () {
  // \u5716\u8868\uFF1A\u6ED1\u904E\uFF0F\u9EDE\u9577\u689D\u6216\u9EDE\uFF0C\u5728\u5716\u4E0A\u65B9\u986F\u793A\u90A3\u4E00\u671F\u7684\u6578\u5B57\uFF08\u6BCF\u500B .hit \u5E36 data-tip\uFF09
  document.querySelectorAll("svg.bd").forEach(function (svg) {
    var tip = svg.previousElementSibling, def = tip.textContent;
    svg.querySelectorAll(".hit").forEach(function (h) {
      function on() { tip.textContent = h.getAttribute("data-tip"); }
      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);
      h.addEventListener("mouseleave", function () { tip.textContent = def; });
    });
  });

  // \u63DB\u7E23\u5E02\u7684\u683C\u5B50
  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");
  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }
  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });
  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });

  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var D = JSON.parse(document.getElementById("bd-data").textContent);
  var cur = D.m.length - 1, key = "b";
  function f(x) { return x.toLocaleString("en-US"); }
  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\u5E74" + (+ym.slice(5)) + "\u6708" : KO ? (+ym.slice(0, 4)) + "\uB144 " + (+ym.slice(5)) + "\uC6D4" : (+ym.slice(0, 4)) + " \u5E74 " + (+ym.slice(5)) + " \u6708"; }
  function B(a) { return a[0] + a[1]; }
  function Dd(a) { return a[2] + a[3]; }
  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\u2212" : "+") + f(Math.abs(v)); }
  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\u25B2 " : d < 0 ? "\u25BC " : "\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }

  // \u55AE\u6708\uFF1A\u9078\u904E\u53BB 36 \u500B\u6708
  var box = document.getElementById("mbox");
  function setMonth(i) {
    cur = i;
    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;
    if (a) {
      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {
        var el = box.querySelector(".j-" + x[0]);
        el.querySelector(".j-v").textContent = f(x[2](a));
        el.querySelector(".j-m").textContent = f(a[x[1]]);
        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);
        var y = p ? pct(x[2](a), x[2](p)) : "";
        el.querySelector(".j-yoy").textContent = y;
        el.querySelector(".yoy").hidden = !y;
      });
      var ni = box.querySelector(".j-ni");
      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));
      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";
      ni.querySelector(".yoy").hidden = !p;
    }
    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);
    paint();
  }
  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });

  // \u5404\u7E23\u5E02\u5730\u5716\uFF1A\u5404\u7E23\u5E02\u4EBA\u53E3\u5DEE\u5F88\u591A\uFF0C\u6240\u4EE5\u770B\u300C\u6BCF\u5343\u4EBA\u300D\u6BD4\u7387\uFF08\u8FD1 12 \u500B\u6708\u5408\u8A08 \xF7 \u4EBA\u53E3 \xD7 1000\uFF0C\u5C31\u662F\u4E00\u5E74\u7684\u7C97\u51FA\u751F\u7387\uFF0F\u7C97\u6B7B\u4EA1\u7387\uFF09
  // \u984F\u8272\uFF1A\u6700\u4F4E\u5230\u6700\u9AD8\u5E73\u5747\u5207 5 \u7D1A\uFF0C\u6578\u5B57\u53D6\u5230 0.5\uFF0C\u5716\u4F8B\u4E00\u770B\u5C31\u61C2
  // \u984F\u8272\u90FD\u5F9E\u7DB2\u7AD9\u7684 10 Tableau \u8ABF\u51FA\u4F86\uFF08Shane 2026-11-03 \u9078 A\uFF09\uFF1A\u51FA\u751F \u9EC3 f1ce63 \u2192 \u6A58 f28e2b \u2192 \u7D05 e15759 \u2192 \u52A0\u6DF1\uFF1B
  // \u6B7B\u4EA1 \u6DFA\u9752 \u2192 \u9752\u7DA0 76b7b2 \u2192 \u6DF1\u9752 499894 \u2192 \u85CD 4e79a7 \u2192 \u52A0\u6DF1\u3002\u6DFA\u5230\u6DF1\uFF1Bp\uFF1A\u81EA\u7136\u589E\u52A0\u7387 0 \u4EE5\u4E0A
  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };
  function ink(h) {  // \u96E2\u5CF6\u65B9\u584A\u4E0A\u7684\u5B57\uFF1A\u5E95\u8272\u4EAE\u7528\u6DF1\u5B57\uFF0C\u5E95\u8272\u6697\u7528\u767D\u5B57
    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);
    return y > 150 ? "#1d2125" : "#ffffff";
  }
  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");
  var tipDef = tip.textContent, picked = null;
  function sum12(c, g) {  // \u5230\u6240\u9078\u6708\u4EFD\u70BA\u6B62 12 \u500B\u6708\u7684\u5408\u8A08\uFF1B\u4E0D\u8DB3 12 \u500B\u6708\u5C31\u6309\u6BD4\u4F8B\u653E\u5927
    var t = 0, k = 0;
    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }
    return k ? t * 12 / k : null;
  }
  function rates(c) {
    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);
    if (!p || b === null) return null;
    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };
  }
  function val(c) { var r = rates(c); return r ? r[key] : null; }
  function r1(x) { return x.toFixed(1); }
  function paint() {
    var vals = [];
    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });
    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;
    var ramp, edges, colorOf;
    if (key === "g") {  // \u81EA\u7136\u589E\u52A0\u7387\uFF1A\u8CA0\u7684\uFF08\u6B7B\u4EA1\u6BD4\u51FA\u751F\u591A\uFF09\u7528\u6B7B\u4EA1\u7684\u984F\u8272\u5206 4 \u7D1A\uFF0C\u6B63\u7684\u7528\u51FA\u751F\u7684\u984F\u8272
      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;
      var O = RAMP.d.slice(0, 4);  // \u6DFA\u5230\u6DF1\uFF1A\u8D8A\u8CA0\u8D8A\u6DF1
      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };
    } else {
      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);
      ramp = RAMP[key];
      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });
      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };
    }
    shapes.forEach(function (s) {
      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);
      s.style.fill = c;
      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";
    });
    function sg(v) { return (v < 0 ? "\u2212" : "") + r1(Math.abs(v)); }
    var html = "";
    if (key === "g") {
      for (var k = 3; k >= 0; k--) html += '<span><i style="background:' + colorOf(-(k + 0.5) * st) + '"></i>' + sg(-(k + 1) * st) + "\uFF5E" + sg(-k * st) + "</span>";
      html += '<span><i style="background:' + RAMP.p + '"></i>' + (EN ? "0 or more" : JA ? "0\u4EE5\u4E0A" : KO ? "0 \uC774\uC0C1" : "0 \u4EE5\u4E0A") + "</span>";
    } else {
      html = ramp.map(function (c, k) { return '<span><i style="background:' + c + '"></i>' + r1(edges[k]) + "\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");
    }
    leg.innerHTML = html + '<span class="u">' + (EN ? "per 1,000 people, last 12 months" : JA ? "\u4EBA\u53E3\u5343\u4EBA\u3042\u305F\u308A\u30FB\u76F4\u8FD112\u304B\u6708" : KO ? "\uC778\uAD6C 1,000\uBA85\uB2F9\xB7\uCD5C\uADFC 12\uAC1C\uC6D4" : "\u6BCF\u5343\u4EBA\u30FB\u8FD1 12 \u500B\u6708") + "</span>";
    if (picked) show(picked);
  }
  function show(s) {
    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];
    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\uFF1A\u30C7\u30FC\u30BF\u306A\u3057" : KO ? ": \uB370\uC774\uD130 \uC5C6\uC74C" : "\uFF1A\u6C92\u6709\u8CC7\u6599"); return; }
    var r = rates(c), u = s.getAttribute("data-u");
    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\uFF1A\u30C7\u30FC\u30BF\u306A\u3057" : KO ? ": \uB370\uC774\uD130 \uC5C6\uC74C" : "\uFF1A\u6C92\u6709\u8CC7\u6599"); return; }
    var g = (r.g < 0 ? "\u2212" : "+") + r1(Math.abs(r.g));
    tip.innerHTML = EN
      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href='" + u + "'>Open " + nm + " \u203A</a>"
      : JA ? "<b>" + nm + "</b> \u4EBA\u53E3\u5343\u4EBA\u3042\u305F\u308A\uFF08\u76F4\u8FD112\u304B\u6708\uFF09\uFF1A\u51FA\u751F " + r1(r.b) + "\u3001\u6B7B\u4EA1 " + r1(r.d) + "\uFF08" + g + "\uFF09\u3000<a href='" + u + "'>" + nm + "\u306E\u30DA\u30FC\u30B8\u3078 \u203A</a>"
      : KO ? "<b>" + nm + "</b> \uC778\uAD6C 1,000\uBA85\uB2F9(\uCD5C\uADFC 12\uAC1C\uC6D4): \uCD9C\uC0DD " + r1(r.b) + ", \uC0AC\uB9DD " + r1(r.d) + " (" + g + ")  <a href='" + u + "'>" + nm + " \uD398\uC774\uC9C0 \u203A</a>"
      : "<b>" + nm + "</b> \u6BCF\u5343\u4EBA\uFF08\u8FD1 12 \u500B\u6708\uFF09\uFF1A\u51FA\u751F " + r1(r.b) + "\u3001\u6B7B\u4EA1 " + r1(r.d) + "\uFF08" + g + "\uFF09\u3000<a href='" + u + "'>\u770B" + nm + " \u203A</a>";
  }
  shapes.forEach(function (s) {
    s.addEventListener("mouseenter", function () { show(s); });
    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });
    s.addEventListener("click", function () {
      if (picked === s) { location.href = s.getAttribute("data-u"); return; }
      if (picked) picked.classList.remove("on");
      picked = s; s.classList.add("on"); show(s);
    });
    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });
    s.addEventListener("focus", function () { show(s); });
  });
  document.querySelectorAll(".seg button").forEach(function (b) {
    b.addEventListener("click", function () {
      key = b.getAttribute("data-k");
      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
      paint();
    });
  });
  paint();
})();
<\/script>`, ISLANDS: [["\u9023\u6C5F\u7E23", 24], ["\u91D1\u9580\u7E23", 134], ["\u6F8E\u6E56\u7E23", 244]], REGIONS: [["\u5317\u90E8", ["\u81FA\u5317\u5E02", "\u65B0\u5317\u5E02", "\u57FA\u9686\u5E02", "\u6843\u5712\u5E02", "\u65B0\u7AF9\u5E02", "\u65B0\u7AF9\u7E23", "\u5B9C\u862D\u7E23"]], ["\u4E2D\u90E8", ["\u82D7\u6817\u7E23", "\u81FA\u4E2D\u5E02", "\u5F70\u5316\u7E23", "\u5357\u6295\u7E23", "\u96F2\u6797\u7E23"]], ["\u5357\u90E8", ["\u5609\u7FA9\u5E02", "\u5609\u7FA9\u7E23", "\u81FA\u5357\u5E02", "\u9AD8\u96C4\u5E02", "\u5C4F\u6771\u7E23"]], ["\u6771\u90E8\u30FB\u96E2\u5CF6", ["\u82B1\u84EE\u7E23", "\u81FA\u6771\u7E23", "\u6F8E\u6E56\u7E23", "\u91D1\u9580\u7E23", "\u9023\u6C5F\u7E23"]]], REGIONS_EN: { \u5317\u90E8: "North", \u4E2D\u90E8: "Central", \u5357\u90E8: "South", "\u6771\u90E8\u30FB\u96E2\u5CF6": "East and islands" }, REGIONS_KO: { \u5317\u90E8: "\uBD81\uBD80", \u4E2D\u90E8: "\uC911\uBD80", \u5357\u90E8: "\uB0A8\uBD80", "\u6771\u90E8\u30FB\u96E2\u5CF6": "\uB3D9\uBD80\xB7\uC12C \uC9C0\uC5ED" } };
var ja = { FOOT: "\u672C\u30B5\u30A4\u30C8\u306F\u500B\u4EBA\u304C\u904B\u55B6\u3059\u308B\u975E\u516C\u5F0F\u30B5\u30A4\u30C8\u3067\u3001\u653F\u5E9C\u3068\u306F\u95A2\u4FC2\u3042\u308A\u307E\u305B\u3093\u3002\u6570\u5024\u306F\u3059\u3079\u3066\u653F\u5E9C\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u306B\u3088\u308B\u3082\u306E\u3067\u3059\u3002", COUNTIES: { \u57FA\u9686\u5E02: "\u57FA\u9686\u5E02", \u81FA\u5317\u5E02: "\u53F0\u5317\u5E02", \u65B0\u5317\u5E02: "\u65B0\u5317\u5E02", \u6843\u5712\u5E02: "\u6843\u5712\u5E02", \u65B0\u7AF9\u5E02: "\u65B0\u7AF9\u5E02", \u65B0\u7AF9\u7E23: "\u65B0\u7AF9\u770C", \u82D7\u6817\u7E23: "\u82D7\u6817\u770C", \u81FA\u4E2D\u5E02: "\u53F0\u4E2D\u5E02", \u5F70\u5316\u7E23: "\u5F70\u5316\u770C", \u5357\u6295\u7E23: "\u5357\u6295\u770C", \u96F2\u6797\u7E23: "\u96F2\u6797\u770C", \u5609\u7FA9\u5E02: "\u5609\u7FA9\u5E02", \u5609\u7FA9\u7E23: "\u5609\u7FA9\u770C", \u81FA\u5357\u5E02: "\u53F0\u5357\u5E02", \u9AD8\u96C4\u5E02: "\u9AD8\u96C4\u5E02", \u5C4F\u6771\u7E23: "\u5C4F\u6771\u770C", \u5B9C\u862D\u7E23: "\u5B9C\u862D\u770C", \u82B1\u84EE\u7E23: "\u82B1\u84EE\u770C", \u81FA\u6771\u7E23: "\u53F0\u6771\u770C", \u6F8E\u6E56\u7E23: "\u6F8E\u6E56\u770C", \u91D1\u9580\u7E23: "\u91D1\u9580\u770C", \u9023\u6C5F\u7E23: "\u9023\u6C5F\u770C" } };
var ko = { FOOT: "\uC774 \uC0AC\uC774\uD2B8\uB294 \uAC1C\uC778\uC774 \uC6B4\uC601\uD558\uB294 \uBE44\uACF5\uC2DD \uC0AC\uC774\uD2B8\uB85C, \uC815\uBD80\uC640 \uAD00\uACC4\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4. \uBAA8\uB4E0 \uC218\uCE58\uB294 \uC815\uBD80 \uACF5\uACF5\uB370\uC774\uD130\uC5D0\uC11C \uAC00\uC838\uC654\uC2B5\uB2C8\uB2E4.", COUNTIES: { \u57FA\u9686\u5E02: "\uC9C0\uB8FD\uC2DC", \u81FA\u5317\u5E02: "\uD0C0\uC774\uBCA0\uC774\uC2DC", \u65B0\u5317\u5E02: "\uC2E0\uBCA0\uC774\uC2DC", \u6843\u5712\u5E02: "\uD0C0\uC624\uC704\uC548\uC2DC", \u65B0\u7AF9\u5E02: "\uC2E0\uC8FC\uC2DC", \u65B0\u7AF9\u7E23: "\uC2E0\uC8FC\uD604", \u82D7\u6817\u7E23: "\uBA00\uC624\uB9AC\uD604", \u81FA\u4E2D\u5E02: "\uD0C0\uC774\uC911\uC2DC", \u5F70\u5316\u7E23: "\uC7A5\uD654\uD604", \u5357\u6295\u7E23: "\uB09C\uD130\uC6B0\uD604", \u96F2\u6797\u7E23: "\uC708\uB9B0\uD604", \u5609\u7FA9\u5E02: "\uC790\uC774\uC2DC", \u5609\u7FA9\u7E23: "\uC790\uC774\uD604", \u81FA\u5357\u5E02: "\uD0C0\uC774\uB09C\uC2DC", \u9AD8\u96C4\u5E02: "\uAC00\uC624\uC29D\uC2DC", \u5C4F\u6771\u7E23: "\uD551\uB465\uD604", \u5B9C\u862D\u7E23: "\uC774\uB780\uD604", \u82B1\u84EE\u7E23: "\uD654\uB844\uD604", \u81FA\u6771\u7E23: "\uD0C0\uC774\uB465\uD604", \u6F8E\u6E56\u7E23: "\uD391\uD6C4\uD604", \u91D1\u9580\u7E23: "\uC9C4\uBA3C\uD604", \u9023\u6C5F\u7E23: "\uB844\uC7A5\uD604(\uB9C8\uCB48)" }, ISLAND_SHORT: { \u9023\u6C5F\u7E23: "\uB9C8\uCB48", \u91D1\u9580\u7E23: "\uC9C4\uBA3C", \u6F8E\u6E56\u7E23: "\uD391\uD6C4" } };
var en = { COUNTIES: { \u57FA\u9686\u5E02: "Keelung", \u81FA\u5317\u5E02: "Taipei", \u65B0\u5317\u5E02: "New Taipei", \u6843\u5712\u5E02: "Taoyuan", \u65B0\u7AF9\u5E02: "Hsinchu City", \u65B0\u7AF9\u7E23: "Hsinchu County", \u82D7\u6817\u7E23: "Miaoli", \u81FA\u4E2D\u5E02: "Taichung", \u5F70\u5316\u7E23: "Changhua", \u5357\u6295\u7E23: "Nantou", \u96F2\u6797\u7E23: "Yunlin", \u5609\u7FA9\u5E02: "Chiayi City", \u5609\u7FA9\u7E23: "Chiayi County", \u81FA\u5357\u5E02: "Tainan", \u9AD8\u96C4\u5E02: "Kaohsiung", \u5C4F\u6771\u7E23: "Pingtung", \u5B9C\u862D\u7E23: "Yilan", \u82B1\u84EE\u7E23: "Hualien", \u81FA\u6771\u7E23: "Taitung", \u6F8E\u6E56\u7E23: "Penghu", \u91D1\u9580\u7E23: "Kinmen", \u9023\u6C5F\u7E23: "Lienchiang (Matsu)" } };
var consts_default = { bb, power: { FUELS: [["lng", "\u71C3\u6C23", "Gas (LNG)", "LNG\u706B\u529B", "#f28e2b"], ["coal", "\u71C3\u7164", "Coal", "\u77F3\u70AD\u706B\u529B", "#9c755f"], ["nuclear", "\u6838\u80FD", "Nuclear", "\u539F\u5B50\u529B", "#b07aa1"], ["cogen", "\u6C7D\u96FB\u5171\u751F", "Cogeneration", "\u30B3\u30FC\u30B8\u30A7\u30CD", "#bab0ac"], ["oil", "\u71C3\u6CB9", "Oil", "\u77F3\u6CB9\u706B\u529B", "#e15759"], ["solar", "\u592A\u967D\u80FD", "Solar", "\u592A\u967D\u5149", "#edc948"], ["wind", "\u98A8\u529B", "Wind", "\u98A8\u529B", "#76b7b2"], ["hydro", "\u6C34\u529B", "Hydro", "\u6C34\u529B", "#4e79a7"], ["other", "\u5176\u4ED6\u518D\u751F\u80FD\u6E90", "Other renewables", "\u305D\u306E\u4ED6\u518D\u30A8\u30CD", "#59a14f"], ["storage", "\u5132\u80FD", "Storage", "\u84C4\u96FB\uFF08\u63DA\u6C34\u30FB\u96FB\u6C60\uFF09", "#ff9da7"]], RENEW: ["hydro", "other", "solar", "wind"], FUELS_KO: { lng: "\uAC00\uC2A4(LNG)", coal: "\uC11D\uD0C4", nuclear: "\uC6D0\uC790\uB825", cogen: "\uC5F4\uBCD1\uD569", oil: "\uC11D\uC720", solar: "\uD0DC\uC591\uAD11", wind: "\uD48D\uB825", hydro: "\uC218\uB825", other: "\uAE30\uD0C0 \uC7AC\uC0DD\uC5D0\uB108\uC9C0", storage: "\uC5D0\uB108\uC9C0\uC800\uC7A5(\uC591\uC218\xB7\uBC30\uD130\uB9AC)" }, LIGHTS: [["G", "\u7DA0\u71C8", "\u4F9B\u96FB\u5145\u88D5", "Green", "Ample supply", "#2e9e5b", "\u7DD1", "\u4F9B\u7D66\u306B\u4F59\u88D5"], ["Y", "\u9EC3\u71C8", "\u4F9B\u96FB\u5403\u7DCA", "Yellow", "Tight supply", "#e2b600", "\u9EC4", "\u9700\u7D66\u3072\u3063\u8FEB"], ["O", "\u6A58\u71C8", "\u4F9B\u96FB\u8B66\u6212", "Orange", "Supply warning", "#f08a24", "\u6A59", "\u9700\u7D66\u8B66\u6212"], ["R", "\u7D05\u71C8", "\u9650\u96FB\u8B66\u6212", "Red", "Rationing warning", "#d93c3c", "\u8D64", "\u96FB\u529B\u5236\u9650\u8B66\u6212"], ["B", "\u9ED1\u71C8", "\u9650\u96FB\u6E96\u5099", "Black", "Rationing ready", "#222222", "\u9ED2", "\u96FB\u529B\u5236\u9650\u6E96\u5099"]], LIGHTS_KO: { G: ["\uCD08\uB85D", "\uACF5\uAE09 \uC5EC\uC720"], Y: ["\uB178\uB791", "\uACF5\uAE09 \uBE60\uB4EF"], O: ["\uC8FC\uD669", "\uACF5\uAE09 \uACBD\uACC4"], R: ["\uBE68\uAC15", "\uC81C\uD55C\uC1A1\uC804 \uACBD\uACC4"], B: ["\uAC80\uC815", "\uC81C\uD55C\uC1A1\uC804 \uC900\uBE44"] }, PLANTS_EN: { \u5927\u6F6D: "Datan", \u53F0\u4E2D: "Taichung", \u8208\u9054: "Hsinta", \u6797\u53E3: "Linkou", \u5927\u6797: "Talin", \u901A\u9704: "Tunghsiao", \u5357\u90E8: "Nanbu", \u548C\u5E73: "Ho-Ping", \u9EA5\u5BEE: "Mailiao", \u5354\u548C: "Hsieh-ho", \u6D77\u6E56: "Haihu", \u65B0\u6843: "Hsin-Tao", \u570B\u5149: "Kuo Kuang", \u661F\u5F70: "Star Energy Changhua", \u661F\u5143: "Star Energy Yuan", \u5609\u60E0: "Chiahui", \u8C50\u5FB7: "Fengde", \u6C7D\u96FB\u5171\u751F: "Cogeneration plants", \u6838\u4E8C: "Kuosheng (gas turbines)", \u6838\u4E09: "Maanshan (gas turbines)", \u6F8E\u6E56\u5C16\u5C71: "Penghu Jianshan", \u91D1\u9580\u5854\u5C71: "Kinmen Tashan", \u99AC\u7956\u73E0\u5C71: "Matsu Zhushan", \u96E2\u5CF6\u5176\u5B83: "Other islands", \u660E\u6F6D: "Mingtan", \u5927\u89C0\u4E8C: "Takuan II", \u5927\u89C0\u4E00: "Takuan I", \u5FB7\u57FA: "Techi", \u9752\u5C71: "Chingshan", \u8C37\u95DC: "Kukuan", \u5929\u8F2A: "Tienlun", \u99AC\u978D: "Ma-an", \u5353\u862D: "Zhuolan", \u842C\u5927: "Wanta", \u9245\u5DE5: "Chukung", \u7FE1\u7FE0: "Feitsui", \u77F3\u9580: "Shihmen", \u66FE\u6587: "Zengwen", \u96FB\u6C60: "Batteries", \u5176\u5B83\u8CFC\u96FB\u592A\u967D\u80FD: "Other solar (purchased)", \u5176\u5B83\u8CFC\u96FB\u98A8\u529B: "Other wind (purchased)", \u5F70\u6FF1\u5149: "Changbin Solar", \u5357\u9E7D\u5149: "Nanyan Solar" }, PLANTS_KO: { \u6C7D\u96FB\u5171\u751F: "\uC5F4\uBCD1\uD569 \uBC1C\uC804\uC18C", \u5176\u5B83\u8CFC\u96FB\u592A\u967D\u80FD: "\uAE30\uD0C0 \uD0DC\uC591\uAD11(\uAD6C\uB9E4)", \u5176\u5B83\u8CFC\u96FB\u98A8\u529B: "\uAE30\uD0C0 \uD48D\uB825(\uAD6C\uB9E4)", \u96FB\u6C60: "\uBC30\uD130\uB9AC", \u96E2\u5CF6\u5176\u5B83: "\uAE30\uD0C0 \uC12C \uC9C0\uC5ED", \u6838\u4E8C: "\uAD88\uC131(\uAC00\uC2A4\uD130\uBE48)", \u6838\u4E09: "\uB9C8\uC548\uC0B0(\uAC00\uC2A4\uD130\uBE48)" }, JA_TXT: { " (": "\uFF08", ")": "\uFF09", " (solar ": "\uFF08\u592A\u967D\u5149 ", " \xB7 coal ": "\u30FB\u77F3\u70AD ", " \xB7 gas ": "\u30FBLNG ", " \xB7 renewables ": "\u30FB\u518D\u30A8\u30CD ", ", renewables ": "\u3001\u518D\u30A8\u30CD ", ": ": "\uFF1A", ": operating reserve ": "\uFF1A\u4E88\u5099\u7387 ", ": peak demand ": "\uFF1A\u6700\u5927\u96FB\u529B ", " (same day last year ": "\uFF08\u524D\u5E74\u540C\u65E5 ", "1 year": "1\u5E74", "90 days": "90\u65E5", All: "\u3059\u3079\u3066", h: "\u6642", "Daily operating reserve at peak": "\u65E5\u5225\u306E\u30D4\u30FC\u30AF\u6642\u4E88\u5099\u7387", "Daily peak demand": "\u65E5\u5225\u6700\u5927\u96FB\u529B", "Electricity used each month": "\u6708\u5225\u306E\u96FB\u529B\u4F7F\u7528\u91CF", "Generation mix by hour today": "\u4ECA\u65E5\u306E\u6642\u9593\u5225\u96FB\u6E90\u69CB\u6210", "Homes and businesses": "\u6C11\u751F\u7528\uFF08\u5BB6\u5EAD\u30FB\u696D\u52D9\uFF09", Industry: "\u7523\u696D\u7528", "Hover or tap a bar for each month (TWh)": "\u68D2\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u6708\u5225\u306E\u6570\u5024\u3092\u8868\u793A\uFF08\u5358\u4F4D\uFF1A\u5104kWh\uFF09", "Hover or tap a bar for that hour (GW)": "\u68D2\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u6642\u9593\u5225\u306E\u6570\u5024\u3092\u8868\u793A\uFF08\u5358\u4F4D\uFF1A\u4E07kW\uFF09", "Hover or tap the chart to see each day (GW)": "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u65E5\u5225\u306E\u6570\u5024\u3092\u8868\u793A\uFF08\u5358\u4F4D\uFF1A\u4E07kW\uFF09", "Hover or tap the chart to see each day": "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u65E5\u5225\u306E\u6570\u5024\u3092\u8868\u793A", "Lights follow Taipower\u2019s rules: reserve margin 10% or more is green, 6\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.": "\u30E9\u30F3\u30D7\u306F\u53F0\u6E7E\u96FB\u529B\u306E\u57FA\u6E96\u306B\u3088\u308B\uFF1A\u4E88\u5099\u738710%\u4EE5\u4E0A\u306F\u7DD1\u30016\uFF5E10%\u306F\u9EC4\u30016%\u672A\u6E80\u306F\u6A59\u3001\u4E88\u5099\u529B90\u4E07kW\u4EE5\u4E0B\u306F\u8D64\u300150\u4E07kW\u4EE5\u4E0B\u306F\u9ED2\u3002\u5358\u4F4D\uFF1A\u4E07kW\u3002", Load: "\u7A3C\u50CD\u7387", "Monthly industrial and residential use": "\u6708\u5225\u306E\u7523\u696D\u7528\u30FB\u6C11\u751F\u7528\u96FB\u529B", "Next 7 days (Taipower forecast)": "\u4ECA\u5F8C1\u9031\u9593\uFF08\u53F0\u6E7E\u96FB\u529B\u306E\u898B\u901A\u3057\uFF09", "Operating reserve each day": "\u65E5\u5225\u306E\u4E88\u5099\u7387", "Output (GW)": "\u51FA\u529B\uFF08\u4E07kW\uFF09", "Past year": "\u76F4\u8FD11\u5E74", "Peak demand each day": "\u65E5\u5225\u306E\u6700\u5927\u96FB\u529B", "Peak demand": "\u6700\u5927\u96FB\u529B", Period: "\u671F\u9593", Plant: "\u767A\u96FB\u6240", "Power demand right now": "\u3044\u307E\u306E\u96FB\u529B\u9700\u8981", "Power plants right now": "\u767A\u96FB\u6240\u5225\u306E\u3044\u307E\u306E\u51FA\u529B", "Power supply light": "\u96FB\u529B\u9700\u7D66\u30E9\u30F3\u30D7", "Reserve ": "\u4E88\u5099\u529B ", Reserve: "\u4E88\u5099\u7387", "Reserve margin at each day\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.": "\u6BCE\u65E5\u306E\u30D4\u30FC\u30AF\u6642\u306E\u4E88\u5099\u7387\uFF08\u53F0\u6E7E\u96FB\u529B\u306E\u5B9F\u7E3E\uFF09\u3002\u7834\u7DDA\u306F\u9EC4\uFF0810%\uFF09\u3068\u6A59\uFF086%\uFF09\u306E\u5883\u76EE\u3002", "Same day a year earlier": "\u524D\u5E74\u540C\u65E5", "Sum of Taipower daily industrial and residential use; complete months only.": "\u53F0\u6E7E\u96FB\u529B\u306E\u65E5\u5225\u306E\u7523\u696D\u7528\u30FB\u6C11\u751F\u7528\u96FB\u529B\u91CF\u306E\u5408\u8A08\u3002\u30C7\u30FC\u30BF\u304C\u305D\u308D\u3063\u305F\u6708\u306E\u307F\u3002", "Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.": "\u5168\u767A\u96FB\u6A5F\u306E\u9001\u96FB\u7AEF\u51FA\u529B\u306E\u5408\u8A08\u3002\u53F0\u6E7E\u96FB\u529B\u306F10\u5206\u3054\u3068\u306B\u66F4\u65B0\u3001\u3053\u306E\u30DA\u30FC\u30B8\u306F1\u6642\u9593\u3054\u3068\u306B\u66F4\u65B0\u3002\u6C11\u9593\u767A\u96FB\u6240\uFF08IPP\uFF09\u306F\u540C\u3058\u71C3\u6599\u306B\u542B\u3080\u3002", "Today\u2019s generation, hour by hour": "\u4ECA\u65E5\u306E\u6642\u9593\u5225\u767A\u96FB\u91CF", Type: "\u7A2E\u985E", "Units at the same plant are combined. Load = output \xF7 installed capacity.": "\u540C\u3058\u767A\u96FB\u6240\u306E\u767A\u96FB\u6A5F\u306F\u5408\u7B97\u3002\u7A3C\u50CD\u7387\uFF1D\u51FA\u529B\xF7\u8A2D\u5099\u5BB9\u91CF\u3002", "We record the generation mix every hour; the chart appears once today has 3 hours of records.": "\u5F53\u30B5\u30A4\u30C8\u306F1\u6642\u9593\u3054\u3068\u306B\u96FB\u6E90\u69CB\u6210\u3092\u8A18\u9332\u3057\u3066\u3044\u307E\u3059\u3002\u4ECA\u65E5\u306E\u8A18\u9332\u304C3\u6642\u9593\u5206\u305F\u307E\u308B\u3068\u30B0\u30E9\u30D5\u3092\u8868\u793A\u3057\u307E\u3059\u3002", "operating reserve": "\u4E88\u5099\u7387" }, KO_TXT: { " (": " (", ")": ")", " (solar ": " (\uD0DC\uC591\uAD11 ", " \xB7 coal ": " \xB7 \uC11D\uD0C4 ", " \xB7 gas ": " \xB7 \uAC00\uC2A4 ", " \xB7 renewables ": " \xB7 \uC7AC\uC0DD\uC5D0\uB108\uC9C0 ", ", renewables ": ", \uC7AC\uC0DD\uC5D0\uB108\uC9C0 ", ": ": ": ", ": operating reserve ": ": \uC6B4\uC601\uC608\uBE44\uC728 ", ": peak demand ": ": \uCD5C\uB300\uC804\uB825 ", " (same day last year ": " (\uC791\uB144 \uAC19\uC740 \uB0A0 ", "1 year": "1\uB144", "90 days": "90\uC77C", All: "\uC804\uCCB4", h: "\uC2DC", "Daily operating reserve at peak": "\uC77C\uBCC4 \uD53C\uD06C \uC2DC\uAC04 \uC6B4\uC601\uC608\uBE44\uC728", "Daily peak demand": "\uC77C\uBCC4 \uCD5C\uB300\uC804\uB825", "Electricity used each month": "\uC6D4\uBCC4 \uC804\uB825 \uC0AC\uC6A9\uB7C9", "Generation mix by hour today": "\uC624\uB298 \uC2DC\uAC04\uB300\uBCC4 \uC804\uC6D0 \uAD6C\uC131", "Homes and businesses": "\uAC00\uC815\xB7\uC0C1\uC5C5\uC6A9", Industry: "\uC0B0\uC5C5\uC6A9", "Hover or tap a bar for each month (TWh)": "\uB9C9\uB300\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC6D4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4(\uB2E8\uC704: \uC5B5 kWh)", "Hover or tap a bar for that hour (GW)": "\uB9C9\uB300\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC2DC\uAC04\uB300\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4(\uB2E8\uC704: \uB9CC kW)", "Hover or tap the chart to see each day (GW)": "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC77C\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4(\uB2E8\uC704: \uB9CC kW)", "Hover or tap the chart to see each day": "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC77C\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4", "Lights follow Taipower\u2019s rules: reserve margin 10% or more is green, 6\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.": "\uC2E0\uD638\uB294 \uB300\uB9CC\uC804\uB825\uACF5\uC0AC \uAE30\uC900: \uC6B4\uC601\uC608\uBE44\uC728 10% \uC774\uC0C1 \uCD08\uB85D, 6~10% \uB178\uB791, 6% \uBBF8\uB9CC \uC8FC\uD669, \uC6B4\uC601\uC608\uBE44\uB825 90\uB9CC kW \uC774\uD558 \uBE68\uAC15, 50\uB9CC kW \uC774\uD558 \uAC80\uC815. \uB2E8\uC704: \uB9CC kW.", Load: "\uAC00\uB3D9\uB960", "Monthly industrial and residential use": "\uC6D4\uBCC4 \uC0B0\uC5C5\uC6A9\xB7\uAC00\uC815\uC6A9 \uC804\uB825", "Next 7 days (Taipower forecast)": "\uD5A5\uD6C4 1\uC8FC\uC77C(\uB300\uB9CC\uC804\uB825\uACF5\uC0AC \uC804\uB9DD)", "Operating reserve each day": "\uC77C\uBCC4 \uC6B4\uC601\uC608\uBE44\uC728", "Output (GW)": "\uCD9C\uB825(\uB9CC kW)", "Past year": "\uCD5C\uADFC 1\uB144", "Peak demand each day": "\uC77C\uBCC4 \uCD5C\uB300\uC804\uB825", "Peak demand": "\uCD5C\uB300\uC804\uB825", Period: "\uAE30\uAC04", Plant: "\uBC1C\uC804\uC18C", "Power demand right now": "\uD604\uC7AC \uC804\uB825 \uC218\uC694", "Power plants right now": "\uBC1C\uC804\uC18C\uBCC4 \uD604\uC7AC \uCD9C\uB825", "Power supply light": "\uC804\uB825 \uC218\uAE09 \uC2E0\uD638", "Reserve ": "\uC6B4\uC601\uC608\uBE44\uB825 ", Reserve: "\uC6B4\uC601\uC608\uBE44\uC728", "Reserve margin at each day\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.": "\uB9E4\uC77C \uD53C\uD06C \uC2DC\uAC04\uC758 \uC6B4\uC601\uC608\uBE44\uC728(\uB300\uB9CC\uC804\uB825\uACF5\uC0AC \uC2E4\uC801). \uC810\uC120\uC740 \uB178\uB791(10%)\uACFC \uC8FC\uD669(6%)\uC758 \uACBD\uACC4\uC785\uB2C8\uB2E4.", "Same day a year earlier": "\uC791\uB144 \uAC19\uC740 \uB0A0", "Sum of Taipower daily industrial and residential use; complete months only.": "\uB300\uB9CC\uC804\uB825\uACF5\uC0AC\uC758 \uC77C\uBCC4 \uC0B0\uC5C5\uC6A9\xB7\uAC00\uC815\uC6A9 \uC804\uB825\uB7C9 \uD569\uACC4. \uB370\uC774\uD130\uAC00 \uBAA8\uB450 \uC788\uB294 \uB2EC\uB9CC \uD45C\uC2DC\uD569\uB2C8\uB2E4.", "Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.": "\uBAA8\uB4E0 \uBC1C\uC804\uAE30\uC758 \uC1A1\uC804\uB2E8 \uCD9C\uB825 \uD569\uACC4. \uB300\uB9CC\uC804\uB825\uACF5\uC0AC\uB294 10\uBD84\uB9C8\uB2E4, \uC774 \uD398\uC774\uC9C0\uB294 1\uC2DC\uAC04\uB9C8\uB2E4 \uC5C5\uB370\uC774\uD2B8\uD569\uB2C8\uB2E4. \uBBFC\uAC04 \uBC1C\uC804\uC18C\uB294 \uAC19\uC740 \uC5F0\uB8CC\uC5D0 \uD3EC\uD568\uD569\uB2C8\uB2E4.", "Today\u2019s generation, hour by hour": "\uC624\uB298 \uC2DC\uAC04\uB300\uBCC4 \uBC1C\uC804\uB7C9", Type: "\uC885\uB958", "Units at the same plant are combined. Load = output \xF7 installed capacity.": "\uAC19\uC740 \uBC1C\uC804\uC18C\uC758 \uBC1C\uC804\uAE30\uB294 \uD569\uC0B0\uD588\uC2B5\uB2C8\uB2E4. \uAC00\uB3D9\uB960 = \uCD9C\uB825 \xF7 \uC124\uBE44\uC6A9\uB7C9.", "We record the generation mix every hour; the chart appears once today has 3 hours of records.": "\uC774 \uC0AC\uC774\uD2B8\uB294 1\uC2DC\uAC04\uB9C8\uB2E4 \uC804\uC6D0 \uAD6C\uC131\uC744 \uAE30\uB85D\uD569\uB2C8\uB2E4. \uC624\uB298 \uAE30\uB85D\uC774 3\uC2DC\uAC04 \uBD84 \uC313\uC774\uBA74 \uADF8\uB798\uD504\uAC00 \uB098\uD0C0\uB0A9\uB2C8\uB2E4.", "operating reserve": "\uC6B4\uC601\uC608\uBE44\uC728" }, CSS: '\n[hidden] { display:none !important; }\n.wrap { max-width:1840px; padding-inline:max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); }\n.top, .grid { display:grid; gap:12px; align-items:start; }\n.top > .box, .grid > .box { margin-top:12px; min-width:0; }\n@media (min-width:860px) { .top, .grid { grid-template-columns:1fr 1fr; column-gap:16px; row-gap:0; } }\n@media (min-width:1360px) { .grid { grid-template-columns:1fr 1fr 1fr; } .grid > .wide { grid-column:span 2; } }\n.hero .v { font-size:clamp(34px,9vw,56px); font-weight:700; line-height:1.1; white-space:nowrap; }\n.hero .v small { font-size:16px; color:var(--muted); font-weight:500; margin-left:4px; }\n.hero .sub { font-size:14px; color:var(--muted); }\n.hero .sub b { font-weight:500; color:var(--fg); }\n.chart.bd { max-height:none; }\n:root { --rsv:#4e79a7; --y0:#4e79a7; --y1:#f28e2b; --ind:#4e79a7; --home:#f28e2b; }  /* \u5E74\u4EFD\uFF1A\u4ECA\u5E74\u85CD\u3001\u53BB\u5E74\u6A58\uFF08\u8DDF\u51FA\u751F\u9801\u4E00\u6A23\uFF09 */\n@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --rsv:#7aa6d6; --y0:#7aa6d6; --y1:#f5a05a; --ind:#7aa6d6; --home:#f5a05a; } }\n:root[data-theme="dark"] { --rsv:#7aa6d6; --y0:#7aa6d6; --y1:#f5a05a; --ind:#7aa6d6; --home:#f5a05a; }\n.bd .line.r { stroke:var(--rsv); stroke-width:2; }\n.bd .line.b { stroke:var(--y0); }\n.bd .line.y1 { stroke:var(--y1); stroke-width:2; }\n.bd .dot.b { fill:var(--y0); }\n.bd .th { stroke-width:1.5; stroke-dasharray:4 4; }\n.bd .thl { font-size:11px; font-weight:500; }\n.bd .hit { fill:transparent; }\n.bd .hit:hover, .bd .hit:focus { fill:var(--fg); fill-opacity:.06; outline:none; }\n.bd .lab { font-size:12px; font-weight:700; fill:var(--fg); }\n.legend { flex-wrap:wrap; }\n.legend .sq { width:12px; height:12px; border-radius:3px; display:inline-block; margin-left:8px; }\n.legend .sq:first-child { margin-left:0; }\n.legend .k.b { border-color:var(--y0); }\n.legend .k.y1 { border-color:var(--y1); }\n.legend .k.r { border-color:var(--rsv); }\n.tip { font-size:13px; color:var(--muted); margin:2px 0 0; min-height:1.6em; }\n.note { font-size:13px; color:var(--muted); margin:8px 0 0; }\n.seg { display:inline-flex; flex-wrap:wrap; border:1px solid var(--line); border-radius:999px; padding:2px; gap:2px; margin:2px 6px 6px 0; }\n.seg button { font:inherit; font-size:14px; border:0; background:none; color:var(--muted); padding:4px 11px; white-space:nowrap; border-radius:999px; cursor:pointer; }\n.seg button[aria-pressed="true"] { background:var(--fg); color:var(--bg); }\n.mix { display:flex; height:22px; border-radius:6px; overflow:hidden; margin:14px 0 10px; }\n.mix span { display:block; height:100%; }\n.hbars { list-style:none; margin:4px 0 0; padding:0; display:grid; gap:6px; }\n.hbars li { display:grid; grid-template-columns:7.5em 1fr auto; align-items:center; gap:8px; font-size:14px; }\nhtml[lang="en"] .hbars li, html[lang="ja"] .hbars li, html[lang="ko"] .hbars li { grid-template-columns:10em 1fr auto; }\n.hbars .nm { display:flex; align-items:center; gap:6px; overflow:hidden; white-space:nowrap; }\n.hbars .nm i { width:10px; height:10px; border-radius:3px; flex:none; }\n.hbars .track { height:14px; background:var(--chip); border-radius:4px; overflow:hidden; }\n.hbars .fill { display:block; height:100%; border-radius:4px; }\n.hbars .val { text-align:right; white-space:nowrap; min-width:7.5em; }\n.hbars .val small { color:var(--muted); margin-left:6px; display:inline-block; min-width:3.6em; text-align:right; }\n.lamp { width:14px; height:14px; border-radius:50%; display:inline-block; flex:none; box-shadow:0 0 0 1px rgba(0,0,0,.08) inset; }\n.lightnow { display:flex; align-items:center; gap:10px; margin-top:6px; }\n.lightnow .lamp { width:28px; height:28px; }\n.lightnow b { font-size:20px; }\n.fc { margin-top:14px; }\n.fc td { white-space:nowrap; }\n.fc th { white-space:normal; vertical-align:bottom; }\n.fc td .lamp { vertical-align:-2px; margin-right:6px; }\n.pl td:nth-child(2) i { width:10px; height:10px; border-radius:3px; display:inline-block; margin-right:6px; vertical-align:0; }\n.pl td.nt { color:var(--muted); font-size:13px; white-space:normal; }\n.pl td, .pl th { white-space:nowrap; }\n.pl td.r { color:var(--muted); width:2.2em; }\n.plwrap { overflow-x:auto; }\n@media (max-width:520px) { .pl .nt, .fc .rs { display:none; } }\ndetails.more summary { margin-top:8px; font-size:14px; font-weight:500; color:var(--fg); }\n', JS: '<script>\n(function () {\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  document.querySelectorAll("[data-swap]").forEach(function (grp) {\n    var box = grp.closest(".box");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        box.querySelectorAll("[data-pane]").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== b.getAttribute("data-k"); });\n      });\n    });\n  });\n})();\n<\/script>', WEEK: "\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D\u65E5", WEEK_JA: "\u6708\u706B\u6C34\u6728\u91D1\u571F\u65E5", WEEK_KO: "\uC6D4\uD654\uC218\uBAA9\uAE08\uD1A0\uC77C", WEEK_EN: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] }, ja, ko, en };

// src/charts.js
var C = { bb };
var { W: W2, H, L, R, T: T2, B, MON: MON2, PREFIX } = C.bb;
var S = { LANG: "zh", EN: false, JA: false, KO: false };
function setLang(lang) {
  Object.assign(S, { LANG: lang, EN: lang === "en", JA: lang === "ja", KO: lang === "ko" });
}
var n2 = (x) => fmt(x, ",");
function pct(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  const arrow = d > 0 ? "\u25B2" : d < 0 ? "\u25BC" : "\u25B6";
  return `${arrow} ${fmt(Math.abs(d), ".1f")}%`;
}
function ymLabel(ym2) {
  const y = parseInt(ym2.slice(0, 4), 10), m = parseInt(ym2.slice(5), 10);
  return S.EN ? `${MON2[m - 1]} ${y}` : S.JA ? `${y}\u5E74${m}\u6708` : S.KO ? `${y}\uB144 ${m}\uC6D4` : `${y} \u5E74 ${m} \u6708`;
}
function niceScale(lo, hi, ticks = 4, zero = false) {
  if (zero) lo = 0;
  const span = hi - lo || hi || 1;
  const raw = span / ticks;
  const mag = 10 ** (String(Math.trunc(raw)).length - 1);
  let step2 = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((v) => v >= raw);
  if (Math.max(Math.abs(lo), Math.abs(hi)) >= 1e4) {
    step2 = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4].map((s) => s * 1e3).find((v) => v >= step2);
  }
  lo = Math.floor(lo / step2) * step2;
  hi = -Math.floor(-hi / step2) * step2;
  if (hi === lo) hi = lo + step2;
  return [lo, hi, step2];
}
function short(v, wan2 = false) {
  v = Math.trunc(v);
  if (v < 0) return "\u2212" + short(-v, wan2);
  if (wan2) {
    if (S.EN) return v === 0 ? "0" : v >= 1e6 ? `${fmt(v / 1e6, "g")}M` : `${fmt(v / 1e3, "g")}k`;
    const w = S.JA ? "\u4E07" : S.KO ? "\uB9CC" : " \u842C";
    return v === 0 ? "0" : v >= 1e6 ? `${fmt(v / 1e4, "g")}${w}` : `${fmt(v / 1e4, ".1f")}${w}`;
  }
  return n2(v);
}
function frame(lo, hi, step2, Y) {
  let out = "", g = lo;
  const wan2 = Math.max(Math.abs(lo), Math.abs(hi)) >= 1e4;
  while (g <= hi + 1e-9) {
    out += `<line x1="${L}" x2="${W2 - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="${lo < 0 && Math.abs(g) < 1e-9 ? "z" : "g"}"/><text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${short(g, wan2)}</text>`;
    g += step2;
  }
  return out;
}
function xlabels(X, labels) {
  const k = labels.length ? Math.max(...labels.map((x) => x[0])) : 0;
  let out = "";
  for (const [i, t, ...sm] of labels) {
    if (sm.length) {
      out += `<text class="xl" x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="middle">${t}</text><text class="xs" x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="middle">${sm[0]}</text>`;
      continue;
    }
    out += `<text x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="${i === 0 && X(i) - L < 12 ? "start" : i === k && W2 - R - X(i) < 12 ? "end" : "middle"}">${t}</text>`;
  }
  return out;
}
function box(title, legend, svg, aria, defaultTip, extra = "") {
  return `<section class="box"><h2>${title}</h2>${legend}<p class="tip">${esc(defaultTip)}</p><svg class="chart bd" viewBox="0 0 ${W2} ${H}" role="img" aria-label="${esc(aria)}">${svg}</svg>${extra}</section>`;
}
function linesChart(nX, series, labels, tips, zero = false, endLabels = null, with0 = false) {
  const vals = series.flatMap(([, s]) => s.filter((v) => v !== null && v !== void 0)).concat(with0 ? [0] : []);
  const [lo, hi, step2] = niceScale(Math.min(...vals), Math.max(...vals), 4, zero);
  const k = Math.max(1, nX - 1);
  const X = (i) => L + (W2 - L - R - (endLabels ? S.EN ? 44 : 34 : 0)) * i / k;
  const Y = (v) => T2 + (H - T2 - B) * (hi - v) / (hi - lo);
  let svg = frame(lo, hi, step2, Y);
  const ends = [];
  for (const [cls, s] of series) {
    const pts = [];
    let pen = "M";
    s.forEach((v, i) => {
      if (v === null || v === void 0) {
        pen = "M";
        return;
      }
      pts.push(`${pen}${fmt(X(i), ".1f")},${fmt(Y(v), ".1f")}`);
      pen = "L";
    });
    svg += `<path d="${pts.join(" ")}" class="line ${cls}"/>`;
    let last = null;
    s.forEach((v, i) => {
      if (v !== null && v !== void 0) last = i;
    });
    if (last !== null && ["b", "d", "y0"].includes(cls)) svg += `<circle cx="${fmt(X(last), ".1f")}" cy="${fmt(Y(s[last]), ".1f")}" r="4" class="dot ${cls}"/>`;
    if (endLabels && last !== null && cls in endLabels) ends.push([Y(s[last]), X(last), endLabels[cls]]);
  }
  ends.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  for (let i = 1; i < ends.length; i++) ends[i][0] = Math.max(ends[i][0], ends[i - 1][0] + 15);
  svg += ends.map(([y, x, t]) => `<text x="${fmt(x + 8, ".1f")}" y="${fmt(y + 4, ".1f")}" class="lab">${t}</text>`).join("");
  svg += xlabels(X, labels);
  const cw = nX > 1 ? X(1) - X(0) : W2 - L - R;
  svg += tips.map((t, i) => `<rect x="${fmt(X(i) - cw / 2, ".1f")}" y="${T2}" width="${fmt(cw, ".1f")}" height="${H - T2 - B}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`).join("");
  return svg;
}
function signed(v, wan2 = false) {
  return v === 0 ? "0" : (v < 0 ? "\u2212" : "+") + short(Math.abs(v), wan2).replace(/ /g, "");
}

// src/power.js
var P = consts_default.power;
var { FUELS: FUELS3, FUELS_KO, LIGHTS, LIGHTS_KO, PLANTS_EN, PLANTS_KO, JA_TXT, KO_TXT, CSS, JS, WEEK, WEEK_JA, WEEK_KO, WEEK_EN } = P;
var RENEW = new Set(P.RENEW);
var SITE = "https://taiwandata.info";
function setLang2(lang) {
  setLang(lang);
}
function tr(zh, en3, ja3 = null, ko3 = null) {
  if (S.JA) return ja3 !== null ? ja3 : JA_TXT[en3];
  if (S.KO) return ko3 !== null ? ko3 : KO_TXT[en3];
  return S.EN ? en3 : zh;
}
function fuelName(k) {
  if (S.KO) return FUELS_KO[k] !== void 0 ? FUELS_KO[k] : k;
  for (const [key, zh, en3, ja3] of FUELS3) if (key === k) return S.EN ? en3 : S.JA ? ja3 : zh;
  return k;
}
var gw = (mw, d = 1) => S.EN ? fmt(mw / 1e3, `,.${d}f`) : fmt(mw / 10, `,.${d}f`);
var unit = () => tr("\u842C\u74E9", "GW", "\u4E07kW", "\uB9CC kW");
function lightOf2(rate, reserve) {
  if (reserve !== null && reserve !== void 0 && reserve <= 50) return LIGHTS[4];
  if (reserve !== null && reserve !== void 0 && reserve <= 90) return LIGHTS[3];
  if (rate >= 10) return LIGHTS[0];
  if (rate >= 6) return LIGHTS[1];
  return LIGHTS[2];
}
var lamp = (li) => `<i class="lamp" style="background:${li[5]}"></i>`;
function lightText(li) {
  if (S.KO) return LIGHTS_KO[li[0]].join(" \xB7 ");
  return S.EN ? `${li[3]} \xB7 ${li[4]}` : S.JA ? `${li[6]}\u30FB${li[7]}` : `${li[1]}\u30FB${li[2]}`;
}
function ddate(d, week = true) {
  const wd = d.weekday();
  const w = S.EN ? WEEK_EN[wd] : S.JA ? WEEK_JA[wd] : S.KO ? WEEK_KO[wd] : WEEK[wd];
  if (S.KO) return week ? `${d.month}/${d.day}(${w})` : `${d.year}\uB144 ${d.month}\uC6D4 ${d.day}\uC77C`;
  if (S.JA) return week ? `${d.month}/${d.day}\uFF08${w}\uFF09` : `${d.year}\u5E74${d.month}\u6708${d.day}\u65E5`;
  if (S.EN) return week ? `${w} ${MON2[d.month - 1]} ${d.day}` : `${MON2[d.month - 1]} ${d.day}, ${d.year}`;
  return week ? `${d.month}/${d.day}\uFF08${w}\uFF09` : `${d.year} \u5E74 ${d.month} \u6708 ${d.day} \u65E5`;
}
function fl(x) {
  if (x === null || x === void 0) return null;
  const s = String(x).trim();
  if (s === "" || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$|^[+-]?(inf|nan)$/i.test(s)) return null;
  return Number(s);
}
function load(files) {
  const latest = JSON.parse(files["latest.json"]);
  const reserve = readCSV(files["reserve.csv"]).filter((r) => fl(r.rate) !== null).map((r) => [D.iso(r.date), fl(r.reserve), fl(r.rate)]);
  const toObj = (r) => {
    const o = {};
    for (const k in r) if (k !== "date") o[k] = fl(r[k]);
    return o;
  };
  const daily = readCSV(files["daily.csv"]).map((r) => [D.iso(r.date), toObj(r)]).filter(([, x]) => x.peak);
  const forecast = readCSV(files["forecast.csv"]).map((r) => [D.iso(r.date), toObj(r)]);
  let hourly = [];
  for (const t of files.hourly || []) hourly = hourly.concat(readCSV(t));
  return [latest, reserve, daily, forecast, hourly];
}
function plantOf(name) {
  name = name.replace(/\(註\d+\)/g, "").trim();
  let base = name.replace(/(新)?(CC|GT)?#.*$/, "");
  base = base.replace(/Gas.*$/, "").trim();
  return base || name;
}
function plants(units) {
  const agg = /* @__PURE__ */ new Map();
  for (const u of units) {
    if (u.fuel === "storage_load") continue;
    const k = plantOf(u.name) + "\0" + u.fuel;
    if (!agg.has(k)) agg.set(k, { name: plantOf(u.name), fuel: u.fuel, mw: 0, cap: 0, n: 0, notes: /* @__PURE__ */ new Set() });
    const a = agg.get(k);
    a.mw += u.mw || 0;
    a.cap += u.cap || 0;
    a.n += 1;
    if (u.note) a.notes.add(u.note);
  }
  return [...agg.values()].sort((a, b) => b.mw - a.mw);
}
function seg(attrs, opts, cur) {
  return `<div class="seg" role="group" ${attrs}>` + opts.map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur ? "true" : "false"}">${t}</button>`).join("") + "</div>";
}
function reserveChart(rows3) {
  const vals = rows3.map((x) => x[2]);
  const [lo, hi, step2] = niceScale(0, Math.max(...vals, 12), 4, true);
  const n4 = rows3.length;
  const X = (i) => L + (W2 - L - R) * i / Math.max(1, n4 - 1);
  const Y = (v) => T2 + (H - T2 - B) * (hi - v) / (hi - lo);
  let svg = "", g = lo;
  while (g <= hi + 1e-9) {
    svg += `<line x1="${L}" x2="${W2 - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/><text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${fmt(g, "g")}%</text>`;
    g += step2;
  }
  for (const [v, li] of [[10, LIGHTS[1]], [6, LIGHTS[2]]]) {
    svg += `<line x1="${L}" x2="${W2 - R}" y1="${fmt(Y(v), ".1f")}" y2="${fmt(Y(v), ".1f")}" class="th" stroke="${li[5]}"/><text x="${W2 - R - 2}" y="${fmt(Y(v) - 3, ".1f")}" text-anchor="end" class="thl" fill="${li[5]}">${v}%</text>`;
  }
  svg += '<path d="' + rows3.map(([, , r], i) => `${i === 0 ? "M" : "L"}${fmt(X(i), ".1f")},${fmt(Y(r), ".1f")}`).join(" ") + '" class="line r"/>';
  rows3.forEach(([d, res, r], i) => {
    const li = lightOf2(r, res);
    if (li[0] !== "G") svg += `<circle cx="${fmt(X(i), ".1f")}" cy="${fmt(Y(r), ".1f")}" r="3.5" fill="${li[5]}"/>`;
  });
  const k = n4 - 1;
  const labels = [[0, `${rows3[0][0].year}/${rows3[0][0].month}`]];
  if (n4 > 1) labels.push([k, `${rows3[n4 - 1][0].month}/${rows3[n4 - 1][0].day}`]);
  if (n4 > 200) rows3.forEach(([d], i) => {
    if (d.month === 1 && d.day === 1 && 30 < i && i < k - 30) labels.push([i, String(d.year)]);
  });
  labels.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  svg += xlabels(X, labels);
  const cw = n4 > 1 ? X(1) - X(0) : W2 - L - R;
  svg += rows3.map(([d, res, r], i) => `<rect x="${fmt(X(i) - cw / 2, ".1f")}" y="${T2}" width="${fmt(Math.max(cw, 0.5), ".1f")}" height="${H - T2 - B}" class="hit" data-tip="${esc(ddate(d, false))}${tr("\uFF1A\u5099\u8F49\u5BB9\u91CF\u7387 ", ": operating reserve ")}${fmt(r, ".2f")}%${tr("\uFF08", " (")}${res !== null ? gw(res * 10) : "\u2013"} ${unit()}${tr("\uFF09", ")")}\u30FB${esc(lightText(lightOf2(r, res)))}"/>`).join("");
  return svg;
}
function peakChart(daily) {
  const last = daily[daily.length - 1][0];
  const by = new Map(daily.map(([d, x]) => [d.key(), x.peak]));
  let days = [];
  for (let i = 364; i >= 0; i--) days.push(last.add(-i));
  days = days.filter((d) => by.has(d.key()));
  if (days.length < 30) return "";
  const cur = days.map((d) => by.get(d.key()));
  const ly = (d) => {
    const p = d.replaceYear(d.year - 1);
    return p && by.has(p.key()) ? by.get(p.key()) : null;
  };
  const prev = days.map(ly);
  let series = prev.some((v) => v) ? [["y1", prev], ["b", cur]] : [["b", cur]];
  const labels = [[0, `${days[0].year}/${days[0].month}`], [days.length - 1, `${days[days.length - 1].month}/${days[days.length - 1].day}`]];
  const tips = days.map((d, i) => {
    const v = cur[i], p = prev[i];
    return `${ddate(d, false)}${tr("\uFF1A\u5C16\u5CF0\u7528\u96FB ", ": peak demand ")}${gw(v * 10)} ${unit()}` + (p ? `${tr("\uFF08\u53BB\u5E74\u540C\u4E00\u5929 ", " (same day last year ")}${gw(p * 10)}${tr("\uFF09", ")")}` : "");
  });
  if (S.EN) series = series.map(([c, s]) => [c, s.map((v) => v ? v / 100 : null)]);
  return linesChart(days.length, series, labels, tips);
}
function monthUse(daily) {
  const m = /* @__PURE__ */ new Map();
  const fix = (v) => v && v > 2e3 ? v / 100 : v || 0;
  for (const [d, x] of daily) {
    const k = `${d.year}-${String(d.month).padStart(2, "0")}`;
    if (!m.has(k)) m.set(k, [0, 0, 0]);
    const a = m.get(k);
    a[0] += fix(x.industry);
    a[1] += fix(x.home);
    a[2] += 1;
  }
  const months = [...m.keys()].sort().filter((k) => m.get(k)[2] >= 28);
  if (months.length < 3) return ["", null];
  const tot = months.map((k) => (m.get(k)[0] + m.get(k)[1]) / 100);
  const [lo, hi, step2] = niceScale(0, Math.max(...tot), 4, true);
  const n4 = months.length;
  const slot = (W2 - L - R) / n4;
  const bw = Math.max(2, slot - 3);
  const X = (i) => L + slot * (i + 0.5);
  const Y = (v) => T2 + (H - T2 - B) * (hi - v) / (hi - lo);
  let svg = "", g = lo;
  while (g <= hi + 1e-9) {
    const lab = S.EN ? fmt(g / 10, "g") : fmt(g, "g");
    svg += `<line x1="${L}" x2="${W2 - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/><text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${lab}</text>`;
    g += step2;
  }
  months.forEach((k, i) => {
    const ind = m.get(k)[0] / 100, home2 = m.get(k)[1] / 100;
    const x = X(i) - bw / 2;
    svg += `<rect x="${fmt(x, ".1f")}" y="${fmt(Y(ind), ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(Y(0) - Y(ind), ".1f")}" fill="var(--ind)"/><rect x="${fmt(x, ".1f")}" y="${fmt(Y(ind + home2), ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(Math.max(0, Y(ind) - Y(ind + home2) - 1), ".1f")}" rx="2" fill="var(--home)"/>`;
  });
  const labels = [];
  months.forEach((k, i) => {
    if (i === 0 || i === n4 - 1 || k.slice(5) === "01" && 2 <= i && i <= n4 - 3) labels.push([i, `${parseInt(k.slice(0, 4), 10)}/${parseInt(k.slice(5), 10)}`]);
  });
  svg += xlabels(X, labels);
  svg += months.map((k, i) => {
    const [a, b] = m.get(k);
    const lab = ymLabel(k);
    const tip = S.EN ? `${lab}: ${fmt((a + b) / 1e3, ".1f")} TWh (industry ${fmt(a / 1e3, ".1f")}, homes and businesses ${fmt(b / 1e3, ".1f")})` : S.JA ? `${lab}\uFF1A${fmt((a + b) / 100, ",.1f")} \u5104kWh\uFF08\u7523\u696D\u7528 ${fmt(a / 100, ",.1f")}\u3001\u6C11\u751F\u7528 ${fmt(b / 100, ",.1f")}\uFF09` : S.KO ? `${lab}: ${fmt((a + b) / 100, ",.1f")}\uC5B5 kWh(\uC0B0\uC5C5\uC6A9 ${fmt(a / 100, ",.1f")}, \uAC00\uC815\xB7\uC0C1\uC5C5\uC6A9 ${fmt(b / 100, ",.1f")})` : `${lab}\uFF1A${fmt((a + b) / 100, ",.1f")} \u5104\u5EA6\uFF08\u5DE5\u696D ${fmt(a / 100, ",.1f")}\u3001\u6C11\u751F ${fmt(b / 100, ",.1f")}\uFF09`;
    return `<rect x="${fmt(X(i) - slot / 2, ".1f")}" y="${T2}" width="${fmt(slot, ".1f")}" height="${H - T2 - B}" class="hit" tabindex="0" data-tip="` + tip + '"/>';
  }).join("");
  return [svg, months[months.length - 1]];
}
function todayChart(hourly, day) {
  const rows3 = hourly.filter((r) => (r.time || "").slice(0, 10) === day);
  if (rows3.length < 3) return "";
  const keys = FUELS3.map((f) => f[0]);
  const vals = rows3.map((r) => {
    const o = {};
    for (const k of keys) o[k] = Math.max(0, fl(r[k]) || 0);
    return o;
  });
  const tot = vals.map((v) => pysum(keys.map((k) => v[k])));
  const [lo, hi, step2] = niceScale(0, Math.max(...tot) / (S.EN ? 1e3 : 10), 4, true);
  const slot = (W2 - L - R) / 24;
  const bw = Math.max(2, slot - 2);
  const X = (h) => L + slot * (h + 0.5);
  const Y = (v) => T2 + (H - T2 - B) * (hi - v) / (hi - lo);
  const sc = S.EN ? (mw) => mw / 1e3 : (mw) => mw / 10;
  let svg = "", g = lo;
  while (g <= hi + 1e-9) {
    svg += `<line x1="${L}" x2="${W2 - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/><text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${fmt(g, ",g")}</text>`;
    g += step2;
  }
  rows3.forEach((r, j2) => {
    const v = vals[j2], t = tot[j2];
    const h = parseInt(r.time.slice(11, 13), 10);
    let acc = 0;
    for (const [k, , , , c] of FUELS3) {
      if (v[k] <= 0) continue;
      const y0 = Y(sc(acc)), y1 = Y(sc(acc + v[k]));
      svg += `<rect x="${fmt(X(h) - bw / 2, ".1f")}" y="${fmt(y1, ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(Math.max(0, y0 - y1), ".1f")}" fill="${c}"/>`;
      acc += v[k];
    }
    const ren = pysum([...RENEW].map((k) => v[k]));
    const tip = `${r.time.slice(11, 16)}${tr("\uFF1A\u767C\u96FB ", ": ")}${gw(t)} ${unit()}${tr("\uFF0C\u518D\u751F\u80FD\u6E90 ", ", renewables ")}${fmt(ren / t * 100, ".1f")}%` + tr("\uFF08\u592A\u967D\u80FD ", " (solar ") + `${fmt(v.solar / t * 100, ".1f")}%` + tr("\uFF09", ")");
    svg += `<rect x="${fmt(X(h) - slot / 2, ".1f")}" y="${T2}" width="${fmt(slot, ".1f")}" height="${H - T2 - B}" class="hit" tabindex="0" data-tip="${esc(tip)}"/>`;
  });
  svg += xlabels(X, [[0, "0"], [6, "6"], [12, "12"], [18, "18"], [23, "23" + tr(" \u6642", "h")]]);
  return svg;
}
function reserveBlock(reserve) {
  const blocks = [];
  if (reserve.length) {
    const opts = [];
    let panes = "";
    const lastD = reserve[reserve.length - 1][0];
    for (const [key, label, days] of [["90", tr("90 \u5929", "90 days"), 90], ["365", tr("1 \u5E74", "1 year"), 365], ["all", tr("\u5168\u90E8", "All"), 99999]]) {
      const cut = lastD.add(-days).key();
      const rows3 = reserve.filter((x) => x[0].key() > cut);
      opts.push([key, label]);
      panes += `<svg class="chart bd" viewBox="0 0 ${W2} ${H}" role="img" data-pane="${key}"${key === "90" ? "" : " hidden"} aria-label="${esc(tr("\u6BCF\u65E5\u5C16\u5CF0\u5099\u8F49\u5BB9\u91CF\u7387", "Daily operating reserve at peak"))}">${reserveChart(rows3)}</svg>`;
    }
    blocks.push(`<section class="box"><h2>${tr("\u6BCF\u5929\u7684\u5099\u8F49\u5BB9\u91CF\u7387", "Operating reserve each day")}</h2>` + seg('data-swap aria-label="' + tr("\u671F\u9593", "Period") + '"', opts, "90") + `<p class="tip">${tr("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u5929\u6578\u5B57", "Hover or tap the chart to see each day")}</p>${panes}<p class="note">${tr("\u6BCF\u5929\u7528\u96FB\u5C16\u5CF0\u6642\u6BB5\u7684\u5099\u8F49\u5BB9\u91CF\u7387\uFF08\u53F0\u96FB\u516C\u5E03\u7684\u5BE6\u7E3E\uFF09\u3002\u865B\u7DDA\u662F\u9EC3\u71C8\uFF0810%\uFF09\u548C\u6A58\u71C8\uFF086%\uFF09\u7684\u754C\u7DDA\u3002", "Reserve margin at each day\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.")}</p></section>`);
  }
  return blocks.join("");
}
function page(head, nav, latest, reserve, daily, forecast, hourly, foot_ja, foot_ko, pre) {
  const units = latest.units;
  const t = latest.time;
  const tday = D.iso(t.slice(0, 10));
  const tot = /* @__PURE__ */ new Map();
  const get2 = (k) => tot.has(k) ? tot.get(k) : 0;
  for (const u of units) tot.set(u.fuel, get2(u.fuel) + (u.mw || 0));
  const gen = pysum([...tot].filter(([k]) => k !== "storage_load").map(([, v]) => v));
  const load6 = gen + get2("storage_load");
  const ren = pysum([...RENEW].map((k) => get2(k)));
  const order = FUELS3.filter((f) => get2(f[0]) > 0.5).sort((a, b) => get2(b[0]) - get2(a[0]));
  const hm = t.slice(11, 16);
  const when = S.EN ? `${MON2[tday.month - 1]} ${tday.day}, ${hm}` : S.JA ? `${tday.month}\u6708${tday.day}\u65E5 ${hm}` : S.KO ? `${tday.month}\uC6D4 ${tday.day}\uC77C ${hm}` : `${tday.month} \u6708 ${tday.day} \u65E5 ${hm}`;
  const mix = order.map(([k, , , , c]) => `<span style="width:${fmt(get2(k) / gen * 100, ".2f")}%;background:${c}" title="${esc(fuelName(k))}"></span>`).join("");
  const bars = order.map(([k, , , , c]) => `<li><span class="nm"><i style="background:${c}"></i>${esc(fuelName(k))}</span><span class="track"><span class="fill" style="width:${fmt(get2(k) / get2(order[0][0]) * 100, ".1f")}%;background:${c}"></span></span><span class="val">${gw(get2(k), S.EN ? 2 : 1)}<small>${fmt(get2(k) / gen * 100, ".1f")}%</small></span></li>`).join("");
  const charge = -get2("storage_load");
  const hero = `<section class="box hero"><h2>${tr("\u73FE\u5728\u7528\u96FB", "Power demand right now")}</h2><div class="v">${gw(load6)}<small>${unit()}</small></div><div class="sub">${when}${tr("\u30FB\u518D\u751F\u80FD\u6E90 ", " \xB7 renewables ")}<b>${fmt(ren / gen * 100, ".1f")}%</b>${tr("\u30FB\u71C3\u6C23 ", " \xB7 gas ")}<b>${fmt(get2("lng") / gen * 100, ".1f")}%</b>${tr("\u30FB\u71C3\u7164 ", " \xB7 coal ")}<b>${fmt(get2("coal") / gen * 100, ".1f")}%</b></div><div class="mix" aria-hidden="true">${mix}</div><ul class="hbars">${bars}</ul>` + (charge > 0.5 ? `<p class="note">${tr(
    `\u53E6\u6709 ${gw(charge)} \u842C\u74E9\u7528\u4F86\u66FF\u5132\u80FD\u5145\u96FB\uFF08\u62BD\u84C4\u3001\u96FB\u6C60\uFF09\uFF0C\u5DF2\u5F9E\u7528\u96FB\u6263\u9664\u3002`,
    `Another ${gw(charge, 2)} GW is charging storage (pumped hydro, batteries) and is not counted as demand.`,
    `\u3053\u306E\u307B\u304B ${gw(charge)} \u4E07kW \u3092\u84C4\u96FB\uFF08\u63DA\u6C34\u30FB\u96FB\u6C60\uFF09\u306E\u5145\u96FB\u306B\u4F7F\u3063\u3066\u304A\u308A\u3001\u9700\u8981\u304B\u3089\u306F\u9664\u3044\u3066\u3044\u307E\u3059\u3002`,
    `\uC774 \uBC16\uC5D0 ${gw(charge)}\uB9CC kW\uB294 \uC5D0\uB108\uC9C0\uC800\uC7A5(\uC591\uC218\xB7\uBC30\uD130\uB9AC) \uCDA9\uC804\uC5D0 \uC4F0\uC774\uBA70 \uC218\uC694\uC5D0\uC11C \uC81C\uC678\uD588\uC2B5\uB2C8\uB2E4.`
  )}</p>` : "") + `<p class="note">${tr("\u5404\u985E\u6A5F\u7D44\u6DE8\u767C\u96FB\u91CF\u52A0\u7E3D\uFF0C\u53F0\u96FB\u6BCF 10 \u5206\u9418\u66F4\u65B0\uFF0C\u672C\u7AD9\u6BCF\u5C0F\u6642\u6293\u4E00\u6B21\u3002\u6C11\u71DF\u96FB\u5EE0\u4F75\u5165\u540C\u71C3\u6599\u3002", "Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.")}</p></section>`;
  let lightBox = "";
  if (reserve.length) {
    const [d, res, r] = reserve[reserve.length - 1];
    const li = lightOf2(r, res);
    const fcRows = forecast.filter(([fd, x]) => fd.key() > d.key() && x.rate !== null && x.rate !== void 0).map(([fd, x]) => `<tr><td>${ddate(fd)}</td><td>${lamp(lightOf2(x.rate, x.reserve === void 0 ? null : x.reserve))}${fmt(x.rate, ".2f")}%</td><td class="n">${gw((x.peak || 0) * 10, !S.EN ? 0 : 1)}</td><td class="n rs">${gw((x.reserve || 0) * 10, !S.EN ? 0 : 2)}</td></tr>`).join("");
    lightBox = `<section class="box hero"><h2>${tr("\u4F9B\u96FB\u71C8\u865F", "Power supply light")}</h2><div class="sub">${tr(`${ddate(d)}\u5C16\u5CF0\u6642\u6BB5`, `Peak hours, ${ddate(d)}`, `${ddate(d)}\u306E\u30D4\u30FC\u30AF\u6642`, `${ddate(d)} \uD53C\uD06C \uC2DC\uAC04`)}</div><div class="lightnow">${lamp(li)}<b>${esc(lightText(li))}</b></div><div class="v" style="margin-top:6px">${fmt(r, ".2f")}<small>% ${tr("\u5099\u8F49\u5BB9\u91CF\u7387", "operating reserve")}</small></div><div class="sub">${tr("\u5099\u8F49\u5BB9\u91CF ", "Reserve ")}<b>${gw(res * 10)}</b> ${unit()}</div>` + (fcRows ? `<div class="plwrap"><table class="fc"><thead><tr><th>${tr("\u672A\u4F86\u4E00\u9031\uFF08\u53F0\u96FB\u9810\u4F30\uFF09", "Next 7 days (Taipower forecast)")}</th><th>${tr("\u5099\u8F49\u5BB9\u91CF\u7387", "Reserve")}</th><th class="n">${tr("\u5C16\u5CF0\u7528\u96FB", "Peak demand")}</th><th class="n rs">${tr("\u5099\u8F49\u5BB9\u91CF", "Reserve", "\u4E88\u5099\u529B", "\uC6B4\uC601\uC608\uBE44\uB825")}</th></tr></thead><tbody>${fcRows}</tbody></table></div>` : "") + '<p class="note">' + LIGHTS.map((x) => `${lamp(x)} ${S.EN ? x[3] : S.JA ? x[6] : S.KO ? LIGHTS_KO[x[0]][0] : x[1]}`).join("\u3000") + `</p><p class="note">${tr("\u71C8\u865F\u4F9D\u53F0\u96FB\u6A19\u6E96\uFF1A\u5099\u8F49\u5BB9\u91CF\u7387 10% \u4EE5\u4E0A\u7DA0\u71C8\u30016\uFF5E10% \u9EC3\u71C8\u30016% \u4EE5\u4E0B\u6A58\u71C8\uFF1B\u5099\u8F49\u5BB9\u91CF 90 \u842C\u74E9\u4EE5\u4E0B\u7D05\u71C8\u300150 \u842C\u74E9\u4EE5\u4E0B\u9ED1\u71C8\u3002\u55AE\u4F4D\uFF1A\u842C\u74E9\u3002", "Lights follow Taipower\u2019s rules: reserve margin 10% or more is green, 6\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.")}</p></section>`;
  }
  const blocks = [];
  const rb = pre && pre.reserve !== void 0 ? pre.reserve : reserveBlock(reserve);
  if (rb) blocks.push(rb);
  const tc = todayChart(hourly, t.slice(0, 10));
  let leg = FUELS3.filter(([k]) => get2(k) > 0.5).map(([k, , , , c]) => `<span class="sq" style="background:${c}"></span>${esc(fuelName(k))}`).join("");
  blocks.push(`<section class="box"><h2>${tr("\u4ECA\u5929\u6BCF\u5C0F\u6642\u7684\u767C\u96FB", "Today\u2019s generation, hour by hour")}</h2>` + (tc ? `<p class="legend">${leg}</p><p class="tip">${tr("\u6ED1\u904E\u6216\u9EDE\u9577\u689D\u770B\u6BCF\u5C0F\u6642\u6578\u5B57\uFF08\u55AE\u4F4D\uFF1A\u842C\u74E9\uFF09", "Hover or tap a bar for that hour (GW)")}</p><svg class="chart bd" viewBox="0 0 ${W2} ${H}" role="img" aria-label="${esc(tr("\u4ECA\u5929\u6BCF\u5C0F\u6642\u767C\u96FB\u7D44\u6210", "Generation mix by hour today"))}">${tc}</svg>` : `<p class="note">${tr("\u672C\u7AD9\u5F9E 2026 \u5E74 10 \u6708\u8D77\u6BCF\u5C0F\u6642\u8A18\u9304\u4E00\u6B21\u5404\u985E\u767C\u96FB\u91CF\uFF0C\u4ECA\u5929\u8A18\u9304\u6EFF 3 \u500B\u5C0F\u6642\u5F8C\u9019\u88E1\u6703\u51FA\u73FE\u5716\u8868\u3002", "We record the generation mix every hour; the chart appears once today has 3 hours of records.")}</p>`) + "</section>");
  if (daily.length) {
    const pc = peakChart(daily);
    if (pc) {
      const hasLy = pc.includes('class="line y1"');
      leg = `<p class="legend"><span class="k b"></span>${tr("\u6700\u8FD1\u4E00\u5E74", "Past year")}` + (hasLy ? `<span class="k y1"></span>${tr("\u524D\u4E00\u5E74\u540C\u4E00\u5929", "Same day a year earlier")}` : "") + "</p>";
      const ld = ddate(daily[daily.length - 1][0], false);
      blocks.push(`<section class="box"><h2>${tr("\u6BCF\u5929\u7684\u5C16\u5CF0\u7528\u96FB", "Peak demand each day")}</h2>${leg}<p class="tip">${tr("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u5929\u6578\u5B57\uFF08\u55AE\u4F4D\uFF1A\u842C\u74E9\uFF09", "Hover or tap the chart to see each day (GW)")}</p><svg class="chart bd" viewBox="0 0 ${W2} ${H}" role="img" aria-label="${esc(tr("\u6BCF\u65E5\u5C16\u5CF0\u8CA0\u8F09", "Daily peak demand"))}">${pc}</svg><p class="note">${tr(`\u53F0\u96FB\u6BCF\u65E5\u5C16\u5CF0\u8CA0\u8F09\uFF0C\u76EE\u524D\u516C\u5E03\u5230 ${ld}\u3002`, `Taipower daily peak load, published up to ${ld}.`, `\u53F0\u6E7E\u96FB\u529B\u306E\u65E5\u5225\u6700\u5927\u96FB\u529B\u3002${ld}\u307E\u3067\u516C\u8868\u6E08\u307F\u3002`, `\uB300\uB9CC\uC804\uB825\uACF5\uC0AC\uC758 \uC77C\uBCC4 \uCD5C\uB300\uC804\uB825. ${ld}\uAE4C\uC9C0 \uACF5\uAC1C.`)}</p></section>`);
    }
    const [mu] = monthUse(daily);
    if (mu) {
      blocks.push(`<section class="box"><h2>${tr("\u6BCF\u6708\u7528\u96FB\u91CF", "Electricity used each month")}</h2><p class="legend"><span class="sq" style="background:var(--ind)"></span>${tr("\u5DE5\u696D", "Industry")}<span class="sq" style="background:var(--home)"></span>${tr("\u6C11\u751F\uFF08\u4F4F\u5B85\u3001\u5546\u696D\uFF09", "Homes and businesses")}</p><p class="tip">${tr("\u6ED1\u904E\u6216\u9EDE\u9577\u689D\u770B\u6BCF\u6708\u6578\u5B57\uFF08\u55AE\u4F4D\uFF1A\u5104\u5EA6\uFF09", "Hover or tap a bar for each month (TWh)")}</p><svg class="chart bd" viewBox="0 0 ${W2} ${H}" role="img" aria-label="${esc(tr("\u6BCF\u6708\u5DE5\u696D\u8207\u6C11\u751F\u7528\u96FB", "Monthly industrial and residential use"))}">${mu}</svg><p class="note">${tr("\u53F0\u96FB\u6BCF\u65E5\u5DE5\u696D\u3001\u6C11\u751F\u7528\u96FB\u52A0\u7E3D\uFF0C\u53EA\u5217\u8CC7\u6599\u5B8C\u6574\u7684\u6708\u4EFD\u3002", "Sum of Taipower daily industrial and residential use; complete months only.")}</p></section>`);
    }
  }
  const pl = plants(units);
  let prow = "";
  pl.forEach((a, i) => {
    const f = FUELS3.find(([k]) => k === a.fuel);
    const c = f ? f[4] : "#999";
    const nm = S.KO ? PLANTS_KO[a.name] || (PLANTS_EN[a.name] !== void 0 ? PLANTS_EN[a.name] : a.name) : S.EN ? PLANTS_EN[a.name] !== void 0 ? PLANTS_EN[a.name] : a.name : a.name;
    const cap = a.cap && a.mw <= a.cap * 1.2 ? `${fmt(a.mw / a.cap * 100, ".0f")}%` : "\u2013";
    prow += `<tr${i >= 15 ? " hidden" : ""} class="${i >= 15 ? "x" : ""}"><td class="r">${i + 1}</td><td><i style="background:${c}"></i>${esc(nm)}</td><td>${esc(fuelName(a.fuel))}</td><td class="n">${gw(a.mw)}</td><td class="n cap">${cap}</td><td class="nt">${!(S.EN || S.JA || S.KO) ? esc([...a.notes].sort().join("\u3001")) : ""}</td></tr>`;
  });
  const N = pl.length;
  blocks.push(`<section class="box wide"><h2>${tr("\u5404\u96FB\u5EE0\u73FE\u5728\u767C\u96FB", "Power plants right now")}</h2><div class="plwrap"><table class="pl"><thead><tr><th></th><th>${tr("\u96FB\u5EE0", "Plant")}</th><th>${tr("\u985E\u5225", "Type")}</th><th class="n">${tr("\u767C\u96FB\uFF08\u842C\u74E9\uFF09", "Output (GW)")}</th><th class="n cap">${tr("\u51FA\u529B", "Load")}</th><th>${S.EN || S.JA || S.KO ? "" : "\u5099\u8A3B"}</th></tr></thead><tbody>${prow}</tbody></table></div>` + (N > 15 ? `<button type="button" class="seg-more" onclick="this.parentNode.querySelectorAll('tr.x').forEach(function(r){r.hidden=false});this.remove()" style="margin-top:8px;font:inherit;font-size:14px;border:1px solid var(--line);background:var(--surface);color:var(--fg);border-radius:999px;padding:6px 14px;cursor:pointer">${tr(`\u770B\u5168\u90E8 ${N} \u5EA7`, `Show all ${N}`, `\u5168 ${N} \u304B\u6240\u3092\u898B\u308B`, `\uC804\uCCB4 ${N}\uACF3 \uBCF4\uAE30`)}</button>` : "") + `<p class="note">${tr("\u540C\u4E00\u96FB\u5EE0\u7684\u6A5F\u7D44\u5408\u4F75\u8A08\u7B97\uFF1B\u51FA\u529B\uFF1D\u767C\u96FB\xF7\u88DD\u7F6E\u5BB9\u91CF\u3002\u5099\u8A3B\u70BA\u53F0\u96FB\u6A19\u793A\uFF08\u6B72\u4FEE\u3001\u6AA2\u4FEE\u3001\u74B0\u4FDD\u505C\u6A5F\u7B49\uFF09\u3002", "Units at the same plant are combined. Load = output \xF7 installed capacity.")}</p></section>`);
  const path = "power/";
  const url = `${SITE}/${PREFIX[S.LANG]}${path}`;
  const rtxt = reserve.length ? `${fmt(reserve[reserve.length - 1][2], ".2f")}%` : "";
  const rp = fmt(ren / gen * 100, ".1f");
  let title, desc, foot;
  if (S.EN) {
    title = "Taiwan Electricity Today: Live Power Demand, Operating Reserve and Energy Mix | Taiwan Data";
    desc = `Taiwan's power demand right now (${gw(load6)} GW), the official supply light and operating reserve (${rtxt} yesterday), Taipower's 7-day forecast, and the live mix of gas, coal, solar, wind and hydro (renewables ${rp}%). Updated hourly.`;
    foot = "<div>Source: Taiwan Power Company (Taipower) open data: live generation by unit, daily operating reserve, daily supply and demand, and the 7-day forecast. This page refreshes hourly.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = "\u53F0\u6E7E\u306E\u96FB\u529B\u9700\u7D66\uFF1A\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u306E\u96FB\u529B\u9700\u8981\u30FB\u4E88\u5099\u7387\u30FB\u96FB\u6E90\u69CB\u6210\uFF5CTaiwan Data";
    desc = `\u53F0\u6E7E\u306E\u3044\u307E\u306E\u96FB\u529B\u9700\u8981 ${gw(load6)} \u4E07kW\u3001\u53F0\u6E7E\u96FB\u529B\u306E\u9700\u7D66\u30E9\u30F3\u30D7\u3068\u6628\u65E5\u306E\u4E88\u5099\u7387\uFF08${rtxt}\uFF09\u3001\u4ECA\u5F8C1\u9031\u9593\u306E\u898B\u901A\u3057\u3001LNG\u30FB\u77F3\u70AD\u30FB\u592A\u967D\u5149\u30FB\u98A8\u529B\u30FB\u6C34\u529B\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u96FB\u6E90\u69CB\u6210\uFF08\u518D\u30A8\u30CD ${rp}%\uFF09\u3068\u767A\u96FB\u6240\u5225\u306E\u51FA\u529B\u30021\u6642\u9593\u3054\u3068\u306B\u66F4\u65B0\u3002`;
    foot = `<div>\u51FA\u5178\uFF1A\u53F0\u6E7E\u96FB\u529B\u516C\u53F8\uFF08\u53F0\u6E7E\u96FB\u529B\uFF09\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\uFF08\u767A\u96FB\u6A5F\u5225\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u51FA\u529B\u3001\u65E5\u5225\u4E88\u5099\u7387\u3001\u904E\u53BB\u306E\u96FB\u529B\u9700\u7D66\u3001\u4ECA\u5F8C1\u9031\u9593\u306E\u9700\u7D66\u898B\u901A\u3057\uFF09\u3002\u3053\u306E\u30DA\u30FC\u30B8\u306F1\u6642\u9593\u3054\u3068\u306B\u66F4\u65B0\u3057\u307E\u3059\u3002</div>
    <div>${consts_default.ja.FOOT}</div>`;
  } else if (S.KO) {
    title = "\uB300\uB9CC \uC804\uB825 \uC218\uAE09: \uC2E4\uC2DC\uAC04 \uC804\uB825 \uC218\uC694, \uC6B4\uC601\uC608\uBE44\uC728, \uC804\uC6D0 \uAD6C\uC131 | Taiwan Data";
    desc = `\uB300\uB9CC\uC758 \uD604\uC7AC \uC804\uB825 \uC218\uC694 ${gw(load6)}\uB9CC kW, \uB300\uB9CC\uC804\uB825\uACF5\uC0AC \uC218\uAE09 \uC2E0\uD638\uC640 \uC5B4\uC81C \uC6B4\uC601\uC608\uBE44\uC728(${rtxt}), \uD5A5\uD6C4 1\uC8FC\uC77C \uC804\uB9DD, \uAC00\uC2A4\xB7\uC11D\uD0C4\xB7\uD0DC\uC591\uAD11\xB7\uD48D\uB825\xB7\uC218\uB825\uC758 \uC2E4\uC2DC\uAC04 \uC804\uC6D0 \uAD6C\uC131(\uC7AC\uC0DD\uC5D0\uB108\uC9C0 ${rp}%)\uACFC \uBC1C\uC804\uC18C\uBCC4 \uCD9C\uB825. \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8.`;
    foot = `<div>\uCD9C\uCC98: \uB300\uB9CC\uC804\uB825\uACF5\uC0AC(\u53F0\u7063\u96FB\u529B\u516C\u53F8) \uACF5\uACF5\uB370\uC774\uD130(\uBC1C\uC804\uAE30\uBCC4 \uC2E4\uC2DC\uAC04 \uCD9C\uB825, \uC77C\uBCC4 \uC6B4\uC601\uC608\uBE44\uC728, \uACFC\uAC70 \uC804\uB825 \uC218\uAE09, \uD5A5\uD6C4 1\uC8FC\uC77C \uC218\uAE09 \uC804\uB9DD). \uC774 \uD398\uC774\uC9C0\uB294 \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8\uB429\uB2C8\uB2E4.</div>
    <div>${consts_default.ko.FOOT}</div>`;
  } else {
    title = "\u4ECA\u65E5\u96FB\u529B\uFF1A\u53F0\u7063\u5373\u6642\u7528\u96FB\u3001\u5099\u8F49\u5BB9\u91CF\u7387\u3001\u4F9B\u96FB\u71C8\u865F\u3001\u767C\u96FB\u4F86\u6E90\uFF5CTaiwan Data \u53F0\u7063\u6578\u64DA";
    desc = `\u53F0\u7063\u73FE\u5728\u7528\u96FB ${gw(load6)} \u842C\u74E9\uFF0C\u6628\u5929\u5C16\u5CF0\u5099\u8F49\u5BB9\u91CF\u7387 ${rtxt}\u3002\u53F0\u96FB\u4F9B\u96FB\u71C8\u865F\u3001\u672A\u4F86\u4E00\u9031\u9810\u4F30\u3001\u71C3\u6C23\u3001\u71C3\u7164\u3001\u592A\u967D\u80FD\u3001\u98A8\u529B\u3001\u6C34\u529B\u5373\u6642\u767C\u96FB\u4F54\u6BD4\uFF08\u518D\u751F\u80FD\u6E90 ${rp}%\uFF09\u8207\u5404\u96FB\u5EE0\u767C\u96FB\uFF0C\u6BCF\u5C0F\u6642\u66F4\u65B0\u3002`;
    foot = "<div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u53F0\u7063\u96FB\u529B\u516C\u53F8\u958B\u653E\u8CC7\u6599\uFF08\u5404\u6A5F\u7D44\u5373\u6642\u767C\u96FB\u91CF\u3001\u6BCF\u65E5\u5099\u8F49\u5BB9\u91CF\u7387\u3001\u904E\u53BB\u96FB\u529B\u4F9B\u9700\u8CC7\u8A0A\u3001\u672A\u4F86\u4E00\u9031\u96FB\u529B\u4F9B\u9700\u9810\u6E2C\uFF09\u3002\u672C\u9801\u6BCF\u5C0F\u6642\u66F4\u65B0\u3002</div>\n    <div>\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002</div>";
  }
  const html = `${head(title, desc, url, "og.png", S.LANG, "/" + path)}
<body>
<style>${CSS}</style>
${nav(S.LANG, "/" + path)}
<div class="wrap">
  <div class="top">${hero}${lightBox}</div>
  <div class="grid">${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>
${JS}
</body>
</html>
`;
  return { html, title, desc, url };
}

// src/consts_res.json
var consts_res_default = { ISLAND_COUNTY: { \u6F8E\u6E56: "\u6F8E\u6E56\u7E23", \u91D1\u9580: "\u91D1\u9580\u7E23", \u99AC\u7956: "\u9023\u6C5F\u7E23" }, TANK: [[80, "#0b4a8f"], [60, "#1f7ad6"], [40, "#5aaee8"], [-1, "#8a55dd"]], LIGHTS: { N: ["\u85CD\u71C8", "\u6C34\u60C5\u6B63\u5E38", "#2f6fd6"], G: ["\u7DA0\u71C8", "\u6C34\u60C5\u63D0\u9192", "#2e9d4f"], Y: ["\u9EC3\u71C8", "\u6E1B\u58D3\u4F9B\u6C34", "#e2b000"], O: ["\u6A59\u71C8", "\u6E1B\u91CF\u4F9B\u6C34", "#ef7d1a"], R: ["\u7D05\u71C8", "\u5206\u5340\u4F9B\u6C34", "#d93a2f"] }, INFO_FIELDS: [["\u9109\u93AE\u5E02\u5340\u540D\u7A31", "\u4F4D\u7F6E"], ["\u6CB3\u5DDD\u540D\u7A31", "\u6CB3\u5DDD"], ["\u6A5F\u95DC\u540D\u7A31", "\u7BA1\u7406\u6A5F\u95DC"], ["\u578B\u5F0F", "\u58E9\u578B"], ["\u58E9\u5830\u9AD8", "\u58E9\u9AD8\uFF08\u516C\u5C3A\uFF09"], ["\u529F\u80FD", "\u7528\u9014"]], CHART_MIN_DAYS: 7, FOOT: { zh: "\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002", en: "An independent site, not affiliated with the government. All figures come from government open data.", ja: "\u672C\u30B5\u30A4\u30C8\u306F\u500B\u4EBA\u304C\u904B\u55B6\u3059\u308B\u975E\u516C\u5F0F\u30B5\u30A4\u30C8\u3067\u3001\u653F\u5E9C\u3068\u306F\u95A2\u4FC2\u3042\u308A\u307E\u305B\u3093\u3002\u6570\u5024\u306F\u3059\u3079\u3066\u653F\u5E9C\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u306B\u3088\u308B\u3082\u306E\u3067\u3059\u3002", ko: "\uC774 \uC0AC\uC774\uD2B8\uB294 \uAC1C\uC778\uC774 \uC6B4\uC601\uD558\uB294 \uBE44\uACF5\uC2DD \uC0AC\uC774\uD2B8\uB85C, \uC815\uBD80\uC640 \uAD00\uACC4\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4. \uBAA8\uB4E0 \uC218\uCE58\uB294 \uC815\uBD80 \uACF5\uACF5\uB370\uC774\uD130\uC5D0\uC11C \uAC00\uC838\uC654\uC2B5\uB2C8\uB2E4." }, MON: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], en: { RESERVOIRS: { "10201": "Shihmen Reservoir", "10203": "Xishi Reservoir", "10204": "Xinshan Reservoir", "10205": "Feitsui Reservoir", "10206": "Ronghua Dam", "10211": "Qingtan Weir", "10212": "Zhitan Dam", "10401": "Baoshan Reservoir", "10405": "Second Baoshan Reservoir", "10501": "Yongheshan Reservoir", "10503": "Dapu Reservoir", "10601": "Mingde Reservoir", "10802": "Luodong Weir", "20101": "Liyutan Reservoir", "20201": "Deji Reservoir", "20202": "Shigang Dam", "20405": "Shilin Weir", "20501": "Wushe Reservoir", "20502": "Sun Moon Lake Reservoir", "20503": "Jiji Weir", "20507": "Wujie Dam", "20508": "Minghu Lower Reservoir", "20509": "Hushan Reservoir", "30301": "Renyitan Reservoir", "30302": "Lantan Reservoir", "30306": "Neipuzi Reservoir", "30401": "Baihe Reservoir", "30403": "Deyuanpi Reservoir", "30501": "Wushantou Reservoir", "30502": "Zengwen Reservoir", "30503": "Nanhua Reservoir", "30504": "Jingmian Reservoir", "30601": "Hutoupi Reservoir", "30602": "Yanshuipi Reservoir", "30802": "Agongdian Reservoir", "30803": "Fengshan Reservoir", "31002": "Jiaxian Weir", "31201": "Mudan Reservoir", "31301": "Chenggong Reservoir", "50102": "Xingren Reservoir", "50103": "Dongwei Reservoir", "50104": "Chikan Underground Reservoir", "50105": "Xi'an Reservoir", "50106": "Qimei Reservoir", "50108": "Xiaochi Reservoir", "50109": "Wugou Pond", "50201": "Taihu Reservoir", "50202": "Tianpu Reservoir", "50203": "Yangminghu Reservoir", "50204": "Shanxi Reservoir", "50205": "Ronghu Reservoir", "50206": "Qingtian Reservoir", "50207": "Jinsha Reservoir", "50208": "Lianhu Reservoir", "50209": "Linghu Reservoir", "50210": "Xihu Reservoir", "50212": "Jinhu Reservoir", "50213": "Qionglin Reservoir", "50214": "Lanhu Reservoir", "50301": "Shengli Reservoir", "50302": "Qiuguishan Reservoir", "50303": "Zhuluo Dam", "50304": "Chushuiwo Upper Dam", "50305": "Chushuiwo Reservoir", "50306": "Jinsha Reservoir (Matsu)", "50307": "Jinsha No. 1 Reservoir", "50308": "Banli Reservoir", "50309": "Dongyong Reservoir", "50310": "Houwo Reservoir" }, REGIONS: { \u5168\u90E8: "All", \u5317\u90E8: "North", \u4E2D\u90E8: "Central", \u5357\u90E8: "South", \u6771\u90E8: "East", \u96E2\u5CF6: "Islands", \u6F8E\u6E56: "Penghu", \u91D1\u9580: "Kinmen", \u99AC\u7956: "Matsu" }, COUNTIES: { \u57FA\u9686\u5E02: "Keelung", \u81FA\u5317\u5E02: "Taipei", \u65B0\u5317\u5E02: "New Taipei", \u6843\u5712\u5E02: "Taoyuan", \u65B0\u7AF9\u5E02: "Hsinchu City", \u65B0\u7AF9\u7E23: "Hsinchu County", \u82D7\u6817\u7E23: "Miaoli", \u81FA\u4E2D\u5E02: "Taichung", \u5F70\u5316\u7E23: "Changhua", \u5357\u6295\u7E23: "Nantou", \u96F2\u6797\u7E23: "Yunlin", \u5609\u7FA9\u5E02: "Chiayi City", \u5609\u7FA9\u7E23: "Chiayi County", \u81FA\u5357\u5E02: "Tainan", \u9AD8\u96C4\u5E02: "Kaohsiung", \u5C4F\u6771\u7E23: "Pingtung", \u5B9C\u862D\u7E23: "Yilan", \u82B1\u84EE\u7E23: "Hualien", \u81FA\u6771\u7E23: "Taitung", \u6F8E\u6E56\u7E23: "Penghu", \u91D1\u9580\u7E23: "Kinmen", \u9023\u6C5F\u7E23: "Lienchiang (Matsu)" }, LIGHTS: { N: ["Blue", "Normal", "Normal water supply"], G: ["Green", "Advisory", "Advisory: tighter water allocation"], Y: ["Yellow", "Low pressure", "Reduced pressure at off-peak hours"], O: ["Orange", "Cutbacks", "Reduced supply to large users, pools, car washes"], R: ["Red", "Rationing", "Rotating supply cuts by district, or fixed-point supply"] }, DAM_TYPES: { \u571F\u77F3\u58E9: "Earth and rockfill", \u6EFE\u58D3\u5F0F\u571F\u77F3\u58E9: "Rolled earth and rockfill", \u6EFE\u58D3\u571F\u77F3\u58E9: "Rolled earth and rockfill", \u571F\u58E9: "Earthfill", \u6EFE\u58D3\u5F0F\u571F\u58E9: "Rolled earthfill", \u4E2D\u592E\u5FC3\u5C64\u5206\u571F\u58E9: "Zoned earthfill (central core)", \u6DF7\u51DD\u571F\u5FC3\u7246\u571F\u58E9: "Earthfill with concrete core", \u6DF7\u51DD\u571F\u91CD\u529B\u58E9: "Concrete gravity", \u6DF7\u51DD\u571F\u62F1\u58E9: "Concrete arch", \u6DF7\u51DD\u571F\u53CC\u66F2\u7DDA\u62F1\u58E9: "Concrete double-curvature arch", \u62F1\u5F62\u91CD\u529B\u5F0F\u6DF7\u51DD\u571F\u58E9: "Concrete arch-gravity", \u6DF7\u51DD\u571F\u5830: "Concrete weir", \u6DF7\u51DD\u571F\u58E9\u53CA\u5806\u77F3\u58E9: "Concrete and rockfill" }, PURPOSES: { \u516C\u5171\u7D66\u6C34: "Public water supply", \u704C\u6E89: "Irrigation", \u89C0\u5149: "Tourism", \u767C\u96FB: "Hydropower", \u9632\u6D2A: "Flood control", \u5DE5\u696D\u7528\u6C34: "Industrial water" } }, ja: { RESERVOIRS: { "10201": "\u77F3\u9580\u30C0\u30E0", "10203": "\u897F\u52E2\u30C0\u30E0", "10204": "\u65B0\u5C71\u30C0\u30E0", "10205": "\u7FE1\u7FE0\u30C0\u30E0", "10206": "\u6804\u83EF\u30C0\u30E0", "10211": "\u9752\u6F6D\u5830", "10212": "\u76F4\u6F6D\u30C0\u30E0", "10401": "\u5B9D\u5C71\u30C0\u30E0", "10405": "\u5B9D\u5C71\u7B2C\u4E8C\u30C0\u30E0", "10501": "\u6C38\u548C\u5C71\u30C0\u30E0", "10503": "\u5927\u57D4\u30C0\u30E0", "10601": "\u660E\u5FB3\u30C0\u30E0", "10802": "\u7F85\u6771\u5830", "20101": "\u9BC9\u9B5A\u6F6D\u30C0\u30E0", "20201": "\u5FB3\u57FA\u30C0\u30E0", "20202": "\u77F3\u5CA1\u30C0\u30E0", "20405": "\u58EB\u6797\u5830", "20501": "\u9727\u793E\u30C0\u30E0", "20502": "\u65E5\u6708\u6F6D\u30C0\u30E0", "20503": "\u96C6\u96C6\u5830", "20507": "\u6B66\u754C\u30C0\u30E0", "20508": "\u660E\u6E56\u4E0B\u6C60\u30C0\u30E0", "20509": "\u6E56\u5C71\u30C0\u30E0", "30301": "\u4EC1\u7FA9\u6F6D\u30C0\u30E0", "30302": "\u862D\u6F6D\u30C0\u30E0", "30306": "\u5185\u57D4\u5B50\u30C0\u30E0", "30401": "\u767D\u6CB3\u30C0\u30E0", "30403": "\u5FB3\u5143\u57E4\u30C0\u30E0", "30501": "\u70CF\u5C71\u982D\u30C0\u30E0", "30502": "\u66FD\u6587\u30C0\u30E0", "30503": "\u5357\u5316\u30C0\u30E0", "30504": "\u93E1\u9762\u30C0\u30E0", "30601": "\u864E\u982D\u57E4\u30C0\u30E0", "30602": "\u5869\u6C34\u57E4\u30C0\u30E0", "30802": "\u963F\u516C\u5E97\u30C0\u30E0", "30803": "\u9CF3\u5C71\u30C0\u30E0", "31002": "\u7532\u4ED9\u5830", "31201": "\u7261\u4E39\u30C0\u30E0", "31301": "\u6210\u529F\u30C0\u30E0", "50102": "\u8208\u4EC1\u30C0\u30E0", "50103": "\u6771\u885B\u30C0\u30E0", "50104": "\u8D64\u5D01\u5730\u4E0B\u30C0\u30E0", "50105": "\u897F\u5B89\u30C0\u30E0", "50106": "\u4E03\u7F8E\u30C0\u30E0", "50108": "\u5C0F\u6C60\u30C0\u30E0", "50109": "\u70CF\u6E9D\u8CAF\u6C34\u6C60", "50201": "\u592A\u6E56\u30C0\u30E0", "50202": "\u7530\u57D4\u30C0\u30E0", "50203": "\u967D\u660E\u6E56\u30C0\u30E0", "50204": "\u5C71\u897F\u30C0\u30E0", "50205": "\u6804\u6E56\u30C0\u30E0", "50206": "\u64CE\u5929\u30C0\u30E0", "50207": "\u91D1\u6C99\u30C0\u30E0", "50208": "\u84EE\u6E56\u30C0\u30E0", "50209": "\u83F1\u6E56\u30C0\u30E0", "50210": "\u897F\u6E56\u30C0\u30E0", "50212": "\u91D1\u6E56\u30C0\u30E0", "50213": "\u74CA\u6797\u30C0\u30E0", "50214": "\u862D\u6E56", "50301": "\u52DD\u5229\u30C0\u30E0", "50302": "\u79CB\u6842\u5C71\u30C0\u30E0", "50303": "\u73E0\u87BA\u30C0\u30E0", "50304": "\u5132\u6C34\u6C83\u4E0A\u30C0\u30E0", "50305": "\u5132\u6C34\u6C83\u30C0\u30E0", "50306": "\u6D25\u6C99\u30C0\u30E0", "50307": "\u6D25\u6C99\u4E00\u53F7\u30C0\u30E0", "50308": "\u5742\u91CC\u30C0\u30E0", "50309": "\u6771\u6E67\u30C0\u30E0", "50310": "\u540E\u6C83\u30C0\u30E0" }, REGIONS: { \u5168\u90E8: "\u3059\u3079\u3066", \u5317\u90E8: "\u5317\u90E8", \u4E2D\u90E8: "\u4E2D\u90E8", \u5357\u90E8: "\u5357\u90E8", \u6771\u90E8: "\u6771\u90E8", \u96E2\u5CF6: "\u96E2\u5CF6", \u6F8E\u6E56: "\u6F8E\u6E56", \u91D1\u9580: "\u91D1\u9580", \u99AC\u7956: "\u99AC\u7956" }, COUNTIES: { \u57FA\u9686\u5E02: "\u57FA\u9686\u5E02", \u81FA\u5317\u5E02: "\u53F0\u5317\u5E02", \u65B0\u5317\u5E02: "\u65B0\u5317\u5E02", \u6843\u5712\u5E02: "\u6843\u5712\u5E02", \u65B0\u7AF9\u5E02: "\u65B0\u7AF9\u5E02", \u65B0\u7AF9\u7E23: "\u65B0\u7AF9\u770C", \u82D7\u6817\u7E23: "\u82D7\u6817\u770C", \u81FA\u4E2D\u5E02: "\u53F0\u4E2D\u5E02", \u5F70\u5316\u7E23: "\u5F70\u5316\u770C", \u5357\u6295\u7E23: "\u5357\u6295\u770C", \u96F2\u6797\u7E23: "\u96F2\u6797\u770C", \u5609\u7FA9\u5E02: "\u5609\u7FA9\u5E02", \u5609\u7FA9\u7E23: "\u5609\u7FA9\u770C", \u81FA\u5357\u5E02: "\u53F0\u5357\u5E02", \u9AD8\u96C4\u5E02: "\u9AD8\u96C4\u5E02", \u5C4F\u6771\u7E23: "\u5C4F\u6771\u770C", \u5B9C\u862D\u7E23: "\u5B9C\u862D\u770C", \u82B1\u84EE\u7E23: "\u82B1\u84EE\u770C", \u81FA\u6771\u7E23: "\u53F0\u6771\u770C", \u6F8E\u6E56\u7E23: "\u6F8E\u6E56\u770C", \u91D1\u9580\u7E23: "\u91D1\u9580\u770C", \u9023\u6C5F\u7E23: "\u9023\u6C5F\u770C" }, LIGHTS: { N: ["\u9752\u4FE1\u53F7", "\u6C34\u60C5\u6B63\u5E38", "\u6C34\u60C5\u6B63\u5E38"], G: ["\u7DD1\u4FE1\u53F7", "\u6C34\u60C5\u6CE8\u610F", "\u6C34\u60C5\u6CE8\u610F\uFF1A\u6C34\u6E90\u306E\u878D\u901A\u30FB\u8ABF\u6574\u3092\u5F37\u5316"], Y: ["\u9EC4\u4FE1\u53F7", "\u6E1B\u5727\u7D66\u6C34", "\u6E1B\u5727\u7D66\u6C34\uFF1A\u4F7F\u7528\u306E\u5C11\u306A\u3044\u6642\u9593\u5E2F\u306B\u6C34\u5727\u3092\u4E0B\u3052\u308B"], O: ["\u30AA\u30EC\u30F3\u30B8\u4FE1\u53F7", "\u6E1B\u91CF\u7D66\u6C34", "\u6E1B\u91CF\u7D66\u6C34\uFF1A\u5927\u53E3\u5229\u7528\u8005\u30FB\u30D7\u30FC\u30EB\u30FB\u6D17\u8ECA\u306A\u3069\u3078\u306E\u7D66\u6C34\u3092\u524A\u6E1B"], R: ["\u8D64\u4FE1\u53F7", "\u533A\u57DF\u5225\u7D66\u6C34", "\u533A\u57DF\u5225\u30FB\u5B9A\u70B9\u7D66\u6C34\uFF1A\u5730\u533A\u3054\u3068\u306E\u8F2A\u756A\u65AD\u6C34\u3001\u307E\u305F\u306F\u7D66\u6C34\u6240\u3067\u306E\u7D66\u6C34"] }, DAM_TYPES: { \u571F\u77F3\u58E9: "\u30D5\u30A3\u30EB\u30C0\u30E0\uFF08\u571F\u30FB\u5CA9\uFF09", \u6EFE\u58D3\u5F0F\u571F\u77F3\u58E9: "\u8EE2\u5727\u5F0F\u30D5\u30A3\u30EB\u30C0\u30E0", \u6EFE\u58D3\u571F\u77F3\u58E9: "\u8EE2\u5727\u5F0F\u30D5\u30A3\u30EB\u30C0\u30E0", \u571F\u58E9: "\u30A2\u30FC\u30B9\u30C0\u30E0", \u6EFE\u58D3\u5F0F\u571F\u58E9: "\u8EE2\u5727\u5F0F\u30A2\u30FC\u30B9\u30C0\u30E0", \u4E2D\u592E\u5FC3\u5C64\u5206\u571F\u58E9: "\u4E2D\u592E\u30B3\u30A2\u578B\u30BE\u30FC\u30F3\u30A2\u30FC\u30B9\u30C0\u30E0", \u6DF7\u51DD\u571F\u5FC3\u7246\u571F\u58E9: "\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30B3\u30A2\u578B\u30A2\u30FC\u30B9\u30C0\u30E0", \u6DF7\u51DD\u571F\u91CD\u529B\u58E9: "\u91CD\u529B\u5F0F\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0", \u6DF7\u51DD\u571F\u62F1\u58E9: "\u30A2\u30FC\u30C1\u5F0F\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0", \u6DF7\u51DD\u571F\u53CC\u66F2\u7DDA\u62F1\u58E9: "\u30C9\u30FC\u30E0\u578B\u30A2\u30FC\u30C1\u5F0F\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0", \u62F1\u5F62\u91CD\u529B\u5F0F\u6DF7\u51DD\u571F\u58E9: "\u91CD\u529B\u5F0F\u30A2\u30FC\u30C1\u30C0\u30E0", \u6DF7\u51DD\u571F\u5830: "\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u5830", \u6DF7\u51DD\u571F\u58E9\u53CA\u5806\u77F3\u58E9: "\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0\u30FB\u30ED\u30C3\u30AF\u30D5\u30A3\u30EB\u30C0\u30E0" }, PURPOSES: { \u516C\u5171\u7D66\u6C34: "\u4E0A\u6C34\u9053\u7528\u6C34", \u704C\u6E89: "\u304B\u3093\u304C\u3044\u7528\u6C34", \u89C0\u5149: "\u89B3\u5149", \u767C\u96FB: "\u767A\u96FB", \u9632\u6D2A: "\u6D2A\u6C34\u8ABF\u7BC0", \u5DE5\u696D\u7528\u6C34: "\u5DE5\u696D\u7528\u6C34" } }, ko: { RESERVOIRS: { "10201": "\uC2A4\uBA3C \uC800\uC218\uC9C0", "10203": "\uC2DC\uC2A4 \uC800\uC218\uC9C0", "10204": "\uC2E0\uC0B0 \uC800\uC218\uC9C0", "10205": "\uD398\uC774\uCD94\uC774 \uC800\uC218\uC9C0", "10206": "\uB8FD\uD654 \uB310", "10211": "\uCE6D\uD0C4 \uBCF4", "10212": "\uC988\uD0C4 \uB310", "10401": "\uBC14\uC624\uC0B0 \uC800\uC218\uC9C0", "10405": "\uC81C2\uBC14\uC624\uC0B0 \uC800\uC218\uC9C0", "10501": "\uC735\uD5C8\uC0B0 \uC800\uC218\uC9C0", "10503": "\uB2E4\uD478 \uC800\uC218\uC9C0", "10601": "\uBC0D\uB354 \uC800\uC218\uC9C0", "10802": "\uB904\uB465 \uBCF4", "20101": "\uB9AC\uC704\uD0C4 \uC800\uC218\uC9C0", "20201": "\uB354\uC9C0 \uC800\uC218\uC9C0", "20202": "\uC2A4\uAC15 \uB310", "20405": "\uC2A4\uB9B0 \uBCF4", "20501": "\uC6B0\uC11C \uC800\uC218\uC9C0", "20502": "\uB974\uC6E8\uD0C4 \uC800\uC218\uC9C0", "20503": "\uC9C0\uC9C0 \uBCF4", "20507": "\uC6B0\uC81C \uB310", "20508": "\uBC0D\uD6C4 \uD558\uBD80 \uC800\uC218\uC9C0", "20509": "\uD6C4\uC0B0 \uC800\uC218\uC9C0", "30301": "\uB7F0\uC774\uD0C4 \uC800\uC218\uC9C0", "30302": "\uB780\uD0C4 \uC800\uC218\uC9C0", "30306": "\uB124\uC774\uD478\uCBD4 \uC800\uC218\uC9C0", "30401": "\uBC14\uC774\uD5C8 \uC800\uC218\uC9C0", "30403": "\uB354\uC704\uC548\uD53C \uC800\uC218\uC9C0", "30501": "\uC6B0\uC0B0\uD130\uC6B0 \uC800\uC218\uC9C0", "30502": "\uCA61\uC6D0 \uC800\uC218\uC9C0", "30503": "\uB09C\uD654 \uC800\uC218\uC9C0", "30504": "\uC9D5\uBA90 \uC800\uC218\uC9C0", "30601": "\uD6C4\uD130\uC6B0\uD53C \uC800\uC218\uC9C0", "30602": "\uC60C\uC218\uC774\uD53C \uC800\uC218\uC9C0", "30802": "\uC544\uAD81\uB3AC \uC800\uC218\uC9C0", "30803": "\uD391\uC0B0 \uC800\uC218\uC9C0", "31002": "\uC790\uC174 \uBCF4", "31201": "\uBB34\uB2E8 \uC800\uC218\uC9C0", "31301": "\uCCAD\uAD81 \uC800\uC218\uC9C0", "50102": "\uC2F1\uB7F0 \uC800\uC218\uC9C0", "50103": "\uB465\uC6E8\uC774 \uC800\uC218\uC9C0", "50104": "\uCE20\uCE78 \uC9C0\uD558 \uB310", "50105": "\uC2DC\uC548 \uC800\uC218\uC9C0", "50106": "\uCE58\uBA54\uC774 \uC800\uC218\uC9C0", "50108": "\uC0E4\uC624\uCE20 \uC800\uC218\uC9C0", "50109": "\uC6B0\uAC70\uC6B0 \uC800\uC218\uC9C0", "50201": "\uD0C0\uC774\uD6C4 \uC800\uC218\uC9C0", "50202": "\uD188\uD478 \uC800\uC218\uC9C0", "50203": "\uC591\uBC0D\uD6C4 \uC800\uC218\uC9C0", "50204": "\uC0B0\uC2DC \uC800\uC218\uC9C0", "50205": "\uB8FD\uD6C4 \uC800\uC218\uC9C0", "50206": "\uCE6D\uD188 \uC800\uC218\uC9C0", "50207": "\uC9C4\uC0AC \uC800\uC218\uC9C0", "50208": "\uB844\uD6C4 \uC800\uC218\uC9C0", "50209": "\uB9C1\uD6C4 \uC800\uC218\uC9C0", "50210": "\uC2DC\uD6C4 \uC800\uC218\uC9C0", "50212": "\uC9C4\uD6C4 \uC800\uC218\uC9C0", "50213": "\uCDA9\uB9B0 \uC800\uC218\uC9C0", "50214": "\uB780\uD6C4", "50301": "\uC131\uB9AC \uC800\uC218\uC9C0", "50302": "\uCD94\uAD6C\uC774\uC0B0 \uC800\uC218\uC9C0", "50303": "\uC8FC\uB904 \uC800\uC218\uC9C0", "50304": "\uCD94\uC218\uC774\uC6CC \uC0C1\uBD80 \uC800\uC218\uC9C0", "50305": "\uCD94\uC218\uC774\uC6CC \uC800\uC218\uC9C0", "50306": "\uC9C4\uC0AC(\u6D25\u6C99) \uC800\uC218\uC9C0", "50307": "\uC9C4\uC0AC 1\uD638 \uC800\uC218\uC9C0", "50308": "\uBC18\uB9AC \uC800\uC218\uC9C0", "50309": "\uB465\uC735 \uC800\uC218\uC9C0", "50310": "\uD5C8\uC6B0\uC6CC \uC800\uC218\uC9C0" }, REGIONS: { \u5168\u90E8: "\uC804\uCCB4", \u5317\u90E8: "\uBD81\uBD80", \u4E2D\u90E8: "\uC911\uBD80", \u5357\u90E8: "\uB0A8\uBD80", \u6771\u90E8: "\uB3D9\uBD80", \u96E2\u5CF6: "\uC12C \uC9C0\uC5ED", \u6F8E\u6E56: "\uD391\uD6C4", \u91D1\u9580: "\uC9C4\uBA3C", \u99AC\u7956: "\uB9C8\uCB48" }, COUNTIES: { \u57FA\u9686\u5E02: "\uC9C0\uB8FD\uC2DC", \u81FA\u5317\u5E02: "\uD0C0\uC774\uBCA0\uC774\uC2DC", \u65B0\u5317\u5E02: "\uC2E0\uBCA0\uC774\uC2DC", \u6843\u5712\u5E02: "\uD0C0\uC624\uC704\uC548\uC2DC", \u65B0\u7AF9\u5E02: "\uC2E0\uC8FC\uC2DC", \u65B0\u7AF9\u7E23: "\uC2E0\uC8FC\uD604", \u82D7\u6817\u7E23: "\uBA00\uC624\uB9AC\uD604", \u81FA\u4E2D\u5E02: "\uD0C0\uC774\uC911\uC2DC", \u5F70\u5316\u7E23: "\uC7A5\uD654\uD604", \u5357\u6295\u7E23: "\uB09C\uD130\uC6B0\uD604", \u96F2\u6797\u7E23: "\uC708\uB9B0\uD604", \u5609\u7FA9\u5E02: "\uC790\uC774\uC2DC", \u5609\u7FA9\u7E23: "\uC790\uC774\uD604", \u81FA\u5357\u5E02: "\uD0C0\uC774\uB09C\uC2DC", \u9AD8\u96C4\u5E02: "\uAC00\uC624\uC29D\uC2DC", \u5C4F\u6771\u7E23: "\uD551\uB465\uD604", \u5B9C\u862D\u7E23: "\uC774\uB780\uD604", \u82B1\u84EE\u7E23: "\uD654\uB844\uD604", \u81FA\u6771\u7E23: "\uD0C0\uC774\uB465\uD604", \u6F8E\u6E56\u7E23: "\uD391\uD6C4\uD604", \u91D1\u9580\u7E23: "\uC9C4\uBA3C\uD604", \u9023\u6C5F\u7E23: "\uB844\uC7A5\uD604(\uB9C8\uCB48)" }, LIGHTS: { N: ["\uD30C\uB780\uBD88", "\uC815\uC0C1", "\uBB3C \uC218\uAE09 \uC815\uC0C1"], G: ["\uCD08\uB85D\uBD88", "\uC8FC\uC758", "\uBB3C \uC218\uAE09 \uC8FC\uC758: \uC218\uC6D0 \uC870\uC815 \uAC15\uD654"], Y: ["\uB178\uB780\uBD88", "\uAC10\uC555 \uAE09\uC218", "\uAC10\uC555 \uAE09\uC218: \uC0AC\uC6A9\uB7C9\uC774 \uC801\uC740 \uC2DC\uAC04\uB300\uC5D0 \uC218\uC555\uC744 \uB0AE\uCDA4"], O: ["\uC8FC\uD669\uBD88", "\uAC10\uB7C9 \uAE09\uC218", "\uAC10\uB7C9 \uAE09\uC218: \uB300\uB7C9 \uC0AC\uC6A9\uC790\xB7\uC218\uC601\uC7A5\xB7\uC138\uCC28\uC7A5 \uB4F1\uC758 \uAE09\uC218\uB97C \uC904\uC784"], R: ["\uBE68\uAC04\uBD88", "\uAD6C\uC5ED\uBCC4 \uAE09\uC218", "\uAD6C\uC5ED\uBCC4\xB7\uC9C0\uC815 \uC7A5\uC18C \uAE09\uC218: \uC9C0\uC5ED\uBCC4\uB85C \uB3CC\uC544\uAC00\uBA70 \uB2E8\uC218\uD558\uAC70\uB098 \uAE09\uC218\uC18C\uC5D0\uC11C \uAE09\uC218"] }, DAM_TYPES: { \u571F\u77F3\u58E9: "\uD544\uB310(\uD759\xB7\uC554\uC11D)", \u6EFE\u58D3\u5F0F\u571F\u77F3\u58E9: "\uB2E4\uC9D0\uC2DD \uD544\uB310", \u6EFE\u58D3\u571F\u77F3\u58E9: "\uB2E4\uC9D0\uC2DD \uD544\uB310", \u571F\u58E9: "\uD759\uB310", \u6EFE\u58D3\u5F0F\u571F\u58E9: "\uB2E4\uC9D0\uC2DD \uD759\uB310", \u4E2D\u592E\u5FC3\u5C64\u5206\u571F\u58E9: "\uC911\uC2EC \uCF54\uC5B4\uD615 \uC874 \uD759\uB310", \u6DF7\u51DD\u571F\u5FC3\u7246\u571F\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uC2EC\uBCBD \uD759\uB310", \u6DF7\u51DD\u571F\u91CD\u529B\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uC911\uB825\uC2DD \uB310", \u6DF7\u51DD\u571F\u62F1\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uC544\uCE58\uB310", \u6DF7\u51DD\u571F\u53CC\u66F2\u7DDA\u62F1\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uB3D4\uD615 \uC544\uCE58\uB310", \u62F1\u5F62\u91CD\u529B\u5F0F\u6DF7\u51DD\u571F\u58E9: "\uC911\uB825\uC2DD \uC544\uCE58\uB310", \u6DF7\u51DD\u571F\u5830: "\uCF58\uD06C\uB9AC\uD2B8 \uBCF4", \u6DF7\u51DD\u571F\u58E9\u53CA\u5806\u77F3\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uB310\xB7\uC11D\uAD34\uB310" }, PURPOSES: { \u516C\u5171\u7D66\u6C34: "\uC0DD\uD65C\uC6A9\uC218", \u704C\u6E89: "\uB18D\uC5C5\uC6A9\uC218", \u89C0\u5149: "\uAD00\uAD11", \u767C\u96FB: "\uBC1C\uC804", \u9632\u6D2A: "\uD64D\uC218 \uC870\uC808", \u5DE5\u696D\u7528\u6C34: "\uACF5\uC5C5\uC6A9\uC218" } } };

// src/reservoir_page.js
var { ISLAND_COUNTY, TANK, LIGHTS: LIGHTS2, INFO_FIELDS, CHART_MIN_DAYS, FOOT, MON: MON3 } = consts_res_default;
var isNum = (x) => typeof x === "number";
var fmt2 = (n4, d = 0) => n4 === null || n4 === void 0 ? "\u2013" : fmt(n4, `,.${d}f`);
var vol = (n4) => fmt2(n4, n4 !== null && n4 !== void 0 && n4 < 100 ? 1 : 0);
function volM(n4) {
  if (n4 === null || n4 === void 0) return "\u2013";
  const v = n4 / 100;
  return fmt2(v, v < 10 ? 2 : 1);
}
var enTime = (iso) => iso ? `${MON3[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(11, 16)}` : "";
var enDate = (d) => d ? `${MON3[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : "";
var twTime = (iso) => iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))} ${iso.slice(11, 16)}` : "";
var ok = (r) => isNum(r.percent) && r.percent >= 0 && !r.suspect;
var L2 = (lang, zh, en3, ja3, ko3) => lang === "en" ? en3 : lang === "ja" ? ja3 : lang === "ko" ? ko3 : zh;
var pstr = (v) => String(v);
var truthy = (v) => v !== null && v !== void 0 && v !== "" && v !== 0 && v !== false;
function countyOf(r, info) {
  if (ISLAND_COUNTY[r.region] !== void 0) return ISLAND_COUNTY[r.region];
  const loc = (info || {})["\u9109\u93AE\u5E02\u5340\u540D\u7A31"] || "";
  const c = [...loc].slice(0, 3).join("").replace(/巿/g, "\u5E02").replace(/台/g, "\u81FA");
  return c.endsWith("\u5E02") || c.endsWith("\u7E23") ? c : null;
}
var T3 = (lang) => consts_res_default[lang];
var trName = (lang, x) => lang === "zh" ? x.name : T3(lang).RESERVOIRS[String(x.id)] !== void 0 ? T3(lang).RESERVOIRS[String(x.id)] : x.name;
var purposes = (lang, zh) => String(zh || "").replace(/,/g, "\u3001").split("\u3001").filter((p) => p.trim()).map((p) => T3(lang).PURPOSES[p.trim()] !== void 0 ? T3(lang).PURPOSES[p.trim()] : p.trim()).join(lang === "ja" ? "\u3001" : ", ");
function load2(latestText, historyText, infoText) {
  const latest = JSON.parse(latestText);
  for (const r of latest.reservoirs) {
    if (isNum(r.percent) && !r.suspect) r.percent = Math.min(r.percent, 100);
    if (isNum(r.last_year_percent)) r.last_year_percent = Math.min(r.last_year_percent, 100);
  }
  const info = {};
  if (infoText) for (const x of JSON.parse(infoText.replace(/^﻿/, ""))) info[String(x["\u6C34\u5EAB\u4EE3\u78BC"])] = x;
  return { latest, info, history: historyText };
}
function historyChart(rows3, lang) {
  const en3 = lang === "en";
  const allRows = rows3.filter((r) => r.percent);
  rows3 = allRows.slice(-30);
  if (rows3.length < CHART_MIN_DAYS) return "";
  const byDate = new Map(allRows.map((r) => [r.date, Number(r.percent)]));
  const days = rows3.map((r) => D.iso(r.date));
  const now = rows3.map((r) => Number(r.percent));
  const last = days.map((d) => {
    const ly = d.replaceYear(d.year - 1) || d.add(-365);
    return byDate.has(ly.isoformat()) ? byDate.get(ly.isoformat()) : null;
  });
  const hasLast = last.filter((v) => v !== null).length >= CHART_MIN_DAYS;
  const vals = now.concat(hasLast ? last.filter((v) => v !== null) : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  lo = Math.max(0, Math.floor(Math.trunc(lo) / 10) * 10);
  hi = Math.min(110, -Math.floor(-Math.trunc(hi + 0.999) / 10) * 10);
  if (hi - lo < 20) {
    lo = Math.max(0, hi - 20);
    hi = lo + 20;
  }
  const W5 = 420, H5 = 220, L_ = 46, Rr = 12, Tt = 12, B3 = 26;
  const t0 = days[0], span = Math.max(1, Math.round((days[days.length - 1].key() - t0.key()) / 864e5));
  const X = (d) => L_ + (W5 - L_ - Rr) * Math.round((d.key() - t0.key()) / 864e5) / span;
  const Y = (v) => Tt + (H5 - Tt - B3) * (hi - v) / (hi - lo);
  const path = (series) => {
    const out = [];
    let pen = "M";
    days.forEach((d, i) => {
      const v = series[i];
      if (v === null) {
        pen = "M";
        return;
      }
      out.push(`${pen}${fmt(X(d), ".1f")},${fmt(Y(v), ".1f")}`);
      pen = "L";
    });
    return out.join(" ");
  };
  const step2 = hi - lo <= 40 ? 10 : 20;
  let grid = "";
  for (let g = lo; g < hi + 1; g += step2) grid += `<line x1="${L_}" x2="${W5 - Rr}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/><text x="${L_ - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${g}%</text>`;
  const ticks = [.../* @__PURE__ */ new Set([0, Math.floor(days.length / 2), days.length - 1])].sort((a, b) => a - b);
  const xlab = ticks.map((i) => `<text x="${fmt(X(days[i]), ".1f")}" y="${H5 - 8}" text-anchor="${i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}">${en3 ? enDate(days[i].isoformat()) : `${days[i].month}/${days[i].day}`}</text>`).join("");
  const lyLine = hasLast ? `<path d="${path(last)}" class="ly"/>` : "";
  const dot = `<circle cx="${fmt(X(days[days.length - 1]), ".1f")}" cy="${fmt(Y(now[now.length - 1]), ".1f")}" r="4" class="dot"/>`;
  const legend = hasLast ? `<p class="legend"><span class="k now"></span>${L2(lang, "\u4ECA\u5E74", "This year", "\u4ECA\u5E74", "\uC62C\uD574")}<span class="k ly"></span>${L2(lang, "\u53BB\u5E74\u540C\u671F", "Same day last year", "\u524D\u5E74\u540C\u65E5", "\uC791\uB144 \uAC19\uC740 \uB0A0")}</p>` : "";
  const n4 = days.length;
  const title = L2(lang, `\u904E\u53BB ${n4} \u5929\u84C4\u6C34\u7387`, `Storage over the last ${n4} days`, `\u904E\u53BB${n4}\u65E5\u9593\u306E\u8CAF\u6C34\u7387`, `\uCD5C\uADFC ${n4}\uC77C \uC800\uC218\uC728`);
  return `<section class="box"><h2>${title}</h2>${legend}<svg class="chart" viewBox="0 0 ${W5} ${H5}" role="img" aria-label="${title}">${grid}${lyLine}<path d="${path(now)}" class="line"/>${dot}${xlab}</svg></section>`;
}
var md = (d, en3) => en3 ? enDate(d) : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
function historyTable(rows3, lang) {
  const en3 = lang === "en";
  rows3 = rows3.filter((r) => r.percent).slice(-30);
  if (rows3.length < 2) return "";
  const v = en3 ? volM : vol;
  const flow = en3 ? (x) => fmt2(x / 100, 2) : (x) => fmt2(x, 1);
  const body = [...rows3].reverse().map((r) => `<tr><td>${md(r.date, en3)}</td><td class="n">${fmt(Number(r.percent), ".1f")}%</td><td class="n">${r.storage ? v(Number(r.storage)) : "\u2013"}</td><td class="n">${r.inflow_daily ? flow(Number(r.inflow_daily)) : "\u2013"}</td></tr>`).join("");
  let table3, summary, h2;
  const n4 = rows3.length;
  if (en3) {
    table3 = `<table><tr><th>Date</th><th class="n">Storage %</th><th class="n">Storage</th><th class="n">Inflow</th></tr>${body}</table><p class="lead">Storage and inflow in million m\xB3</p>`;
    summary = "Daily figures";
    h2 = `Storage over the last ${n4} days`;
  } else if (lang === "ja") {
    table3 = `<table><tr><th>\u65E5\u4ED8</th><th class="n">\u8CAF\u6C34\u7387</th><th class="n">\u8CAF\u6C34\u91CF</th><th class="n">\u6D41\u5165\u91CF</th></tr>${body}</table><p class="lead">\u8CAF\u6C34\u91CF\u30FB\u6D41\u5165\u91CF\u306E\u5358\u4F4D\uFF1A\u4E07m\xB3\uFF08\u7D041\u4E07\u30C8\u30F3\uFF09</p>`;
    summary = "\u65E5\u5225\u306E\u6570\u5024\u3092\u898B\u308B";
    h2 = `\u76F4\u8FD1${n4}\u65E5\u9593\u306E\u8CAF\u6C34\u7387`;
  } else if (lang === "ko") {
    table3 = `<table><tr><th>\uB0A0\uC9DC</th><th class="n">\uC800\uC218\uC728</th><th class="n">\uC800\uC218\uB7C9</th><th class="n">\uC720\uC785\uB7C9</th></tr>${body}</table><p class="lead">\uC800\uC218\uB7C9\xB7\uC720\uC785\uB7C9 \uB2E8\uC704: \uB9CC m\xB3(\uC57D 1\uB9CC \uD1A4)</p>`;
    summary = "\uC77C\uBCC4 \uC218\uCE58 \uBCF4\uAE30";
    h2 = `\uCD5C\uADFC ${n4}\uC77C \uC800\uC218\uC728`;
  } else {
    table3 = `<table><tr><th>\u65E5\u671F</th><th class="n">\u84C4\u6C34\u7387</th><th class="n">\u84C4\u6C34\u91CF</th><th class="n">\u9032\u6C34\u91CF</th></tr>${body}</table><p class="lead">\u84C4\u6C34\u91CF\u3001\u9032\u6C34\u91CF\u55AE\u4F4D\uFF1A\u842C\u7ACB\u65B9\u516C\u5C3A\uFF08\u7D04\u842C\u5678\uFF09</p>`;
    summary = "\u770B\u6BCF\u65E5\u6578\u5B57";
    h2 = `\u6700\u8FD1 ${n4} \u5929\u84C4\u6C34\u7387`;
  }
  if (n4 >= CHART_MIN_DAYS) return `<section class="box"><details><summary>${summary}</summary>${table3}</details></section>`;
  return `<section class="box"><h2>${h2}</h2>${table3}</section>`;
}
var STATS = [
  ["water_level", "\u6C34\u4F4D", "Water level", "\u6C34\u4F4D", "\uC218\uC704", "\u516C\u5C3A", "m", "m", "m", 2, false],
  ["full_level", "\u6EFF\u6C34\u4F4D", "Full level", "\u6E80\u6C34\u4F4D", "\uB9CC\uC218\uC704", "\u516C\u5C3A", "m", "m", "m", 1, false],
  ["inflow_daily", "\u6628\u65E5\u9032\u6C34\u91CF", "Inflow yesterday", "\u524D\u65E5\u306E\u6D41\u5165\u91CF", "\uC5B4\uC81C \uC720\uC785\uB7C9", "\u842C\u5678", "million m\xB3", "\u4E07m\xB3", "\uB9CC m\xB3", 1, true],
  ["outflow_daily", "\u6628\u65E5\u53D6\u7528\u91CF", "Drawn yesterday", "\u524D\u65E5\u306E\u53D6\u6C34\u91CF", "\uC5B4\uC81C \uCDE8\uC218\uB7C9", "\u842C\u5678", "million m\xB3", "\u4E07m\xB3", "\uB9CC m\xB3", 1, true],
  ["rainfall_daily", "\u6628\u65E5\u96C6\u6C34\u5340\u96E8\u91CF", "Catchment rain yesterday", "\u524D\u65E5\u306E\u6D41\u57DF\u96E8\u91CF", "\uC5B4\uC81C \uC720\uC5ED \uAC15\uC6B0\uB7C9", "\u6BEB\u7C73", "mm", "mm", "mm", 1, false],
  ["inflow_cms", "\u76EE\u524D\u9032\u6C34", "Inflow now", "\u73FE\u5728\u306E\u6D41\u5165\u91CF", "\uD604\uC7AC \uC720\uC785\uB7C9", "\u7ACB\u65B9\u516C\u5C3A/\u79D2", "m\xB3/s", "m\xB3/s", "m\xB3/s", 1, false]
];
function page2(r, info, hist, alert, peers, updated, lang) {
  const en3 = lang === "en", ja3 = lang === "ja", ko3 = lang === "ko";
  const rid = r.id;
  const name = trName(lang, r);
  const region = lang === "zh" ? r.region : T3(lang).REGIONS[r.region] !== void 0 ? T3(lang).REGIONS[r.region] : r.region;
  const when = en3 ? enTime(r.observed_at) || enDate(r.daily_date) : twTime(r.observed_at) || (r.daily_date || "").slice(5).replace(/-/g, "/");
  let title, desc, big, tank;
  if (ok(r)) {
    const p = r.percent, ps = fmt(p, ".1f");
    if (en3) {
      title = `${name} Storage ${ps}% (${when}) | Taiwan Reservoir Levels`;
      desc = `${name}, Taiwan, is at ${ps}% of capacity: ${volM(r.storage)} of ${volM(r.capacity)} million m\xB3 effective storage (observed ${when}). Updated hourly from Water Resources Agency open data.`;
    } else if (ja3) {
      title = `${name}\u306E\u8CAF\u6C34\u7387 ${ps}%\uFF08${when} \u66F4\u65B0\uFF09\uFF5C\u53F0\u6E7E\u30C0\u30E0\u8CAF\u6C34\u7387`;
      desc = `\u53F0\u6E7E\u30FB${name}\u306E\u73FE\u5728\u306E\u8CAF\u6C34\u7387\u306F ${ps}%\u3001\u6709\u52B9\u8CAF\u6C34\u91CF ${vol(r.storage)} \u4E07m\xB3\u3001\u6709\u52B9\u8CAF\u6C34\u5BB9\u91CF ${vol(r.capacity)} \u4E07m\xB3\uFF08${when} \u89B3\u6E2C\uFF09\u3002\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u304B\u3089\u6BCE\u6642\u66F4\u65B0\u3002`;
    } else if (ko3) {
      title = `${name} \uC800\uC218\uC728 ${ps}% (${when} \uC5C5\uB370\uC774\uD2B8) | \uB300\uB9CC \uC800\uC218\uC9C0 \uC800\uC218\uC728`;
      desc = `\uB300\uB9CC ${name}\uC758 \uD604\uC7AC \uC800\uC218\uC728\uC740 ${ps}%, \uC720\uD6A8\uC800\uC218\uB7C9 ${vol(r.storage)}\uB9CC m\xB3, \uC720\uD6A8\uC800\uC218\uC6A9\uB7C9 ${vol(r.capacity)}\uB9CC m\xB3(${when} \uAD00\uCE21). \uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C \uACF5\uACF5\uB370\uC774\uD130\uB85C \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8.`;
    } else {
      title = `${name}\u84C4\u6C34\u7387 ${ps}%\uFF08${when} \u66F4\u65B0\uFF09\uFF5C\u53F0\u7063\u6C34\u5EAB\u6C34\u60C5`;
      desc = `${name}\u76EE\u524D\u84C4\u6C34\u7387 ${ps}%\uFF0C\u6709\u6548\u84C4\u6C34\u91CF ${vol(r.storage)} \u842C\u7ACB\u65B9\u516C\u5C3A\uFF0C\u6709\u6548\u5BB9\u91CF ${vol(r.capacity)} \u842C\u7ACB\u65B9\u516C\u5C3A\uFF08${when} \u89C0\u6E2C\uFF09\u3002\u6BCF\u5C0F\u6642\u66F4\u65B0\uFF0C\u8CC7\u6599\u4F86\u81EA\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72\u3002`;
    }
    const today = (r.observed_at || "").slice(0, 10);
    const prev = hist.filter((x) => x.percent && x.date < today);
    let change = "";
    if (prev.length) {
      const d = pyround(p - Number(prev[prev.length - 1].percent), 1);
      const [cls, arrow] = d > 0 ? ["up", "\u25B2"] : d < 0 ? ["down", "\u25BC"] : ["flat", "\u25B6"];
      change = `<span class="delta">${L2(lang, "\u6BD4\u6628\u5929", "vs yesterday", "\u524D\u65E5\u6BD4", "\uC804\uC77C \uB300\uBE44")} <b class="${cls}">${arrow} ${fmt(Math.abs(d), ".1f")}%</b></span>`;
    }
    const lvl = Math.max(0, Math.min(100, p));
    const wc = (TANK.find(([m]) => p >= m) || TANK[TANK.length - 1])[1];
    tank = `<div class="tank${p >= 58 ? " deep" : ""}" style="--p:${fmt(lvl, ".1f")}%;--wc:${wc}"><div class="pct">${ps}<small>%</small></div>${change}</div>`;
    big = en3 ? `<div class="lead">Effective storage ${volM(r.storage)} / ${volM(r.capacity)} million m\xB3</div>` : ja3 ? `<div class="lead">\u6709\u52B9\u8CAF\u6C34\u91CF ${vol(r.storage)} / ${vol(r.capacity)} \u4E07m\xB3</div>` : ko3 ? `<div class="lead">\uC720\uD6A8\uC800\uC218\uB7C9 ${vol(r.storage)} / ${vol(r.capacity)}\uB9CC m\xB3</div>` : `<div class="lead">\u6709\u6548\u84C4\u6C34\u91CF ${vol(r.storage)} / ${vol(r.capacity)} \u842C\u7ACB\u65B9\u516C\u5C3A</div>`;
  } else {
    let msg;
    if (en3) {
      title = `${name} Live Conditions | Taiwan Reservoir Levels`;
      desc = `Water level, inflow and facts for ${name}, Taiwan. Updated hourly from Water Resources Agency open data.`;
      msg = r.suspect ? "The official figure looks wrong, so storage % is hidden for now" : "The Water Resources Agency doesn't publish a storage % for this reservoir";
    } else if (ja3) {
      title = `${name}\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u6C34\u60C5\uFF5C\u53F0\u6E7E\u30C0\u30E0\u8CAF\u6C34\u7387`;
      desc = `\u53F0\u6E7E\u30FB${name}\u306E\u6C34\u4F4D\u3001\u6D41\u5165\u91CF\u3001\u57FA\u672C\u30C7\u30FC\u30BF\u3002\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u304B\u3089\u6BCE\u6642\u66F4\u65B0\u3002`;
      msg = r.suspect ? "\u516C\u5F0F\u5024\u306B\u8AA4\u308A\u306E\u53EF\u80FD\u6027\u304C\u3042\u308B\u305F\u3081\u3001\u8CAF\u6C34\u7387\u3092\u4E00\u6642\u7684\u306B\u8868\u793A\u3057\u3066\u3044\u307E\u305B\u3093" : "\u6C34\u5229\u7F72\u306F\u3053\u306E\u30C0\u30E0\u306E\u8CAF\u6C34\u7387\u3092\u516C\u8868\u3057\u3066\u3044\u307E\u305B\u3093";
    } else if (ko3) {
      title = `${name} \uC2E4\uC2DC\uAC04 \uC218\uBB38 \uD604\uD669 | \uB300\uB9CC \uC800\uC218\uC9C0 \uC800\uC218\uC728`;
      desc = `\uB300\uB9CC ${name}\uC758 \uC218\uC704, \uC720\uC785\uB7C9, \uAE30\uBCF8 \uC815\uBCF4. \uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C \uACF5\uACF5\uB370\uC774\uD130\uB85C \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8.`;
      msg = r.suspect ? "\uACF5\uC2DD \uC218\uCE58\uC5D0 \uC624\uB958 \uAC00\uB2A5\uC131\uC774 \uC788\uC5B4 \uC800\uC218\uC728\uC744 \uC7A0\uC2DC \uD45C\uC2DC\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4" : "\uC218\uB9AC\uC11C\uB294 \uC774 \uC800\uC218\uC9C0\uC758 \uC800\uC218\uC728\uC744 \uACF5\uAC1C\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4";
    } else {
      title = `${name}\u5373\u6642\u6C34\u60C5\uFF5C\u53F0\u7063\u6C34\u5EAB\u6C34\u60C5`;
      desc = `${name}\u7684\u6C34\u4F4D\u3001\u9032\u51FA\u6C34\u91CF\u8207\u57FA\u672C\u8CC7\u6599\uFF0C\u6BCF\u5C0F\u6642\u66F4\u65B0\uFF0C\u8CC7\u6599\u4F86\u81EA\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72\u3002`;
      msg = r.suspect ? "\u5B98\u65B9\u6578\u5B57\u7591\u4F3C\u6709\u8AA4\uFF0C\u66AB\u4E0D\u986F\u793A\u84C4\u6C34\u7387" : "\u6C34\u5229\u7F72\u76EE\u524D\u6C92\u6709\u63D0\u4F9B\u9019\u5EA7\u6C34\u5EAB\u7684\u84C4\u6C34\u7387";
    }
    big = `<div class="pct none">${msg}</div>`;
    tank = "";
  }
  const stats = [];
  for (const [key, label, labelEn, labelJa, labelKo, unit2, unitEn, unitJa, unitKo, d, mm] of STATS) {
    if (r[key] !== null && r[key] !== void 0) {
      const v = en3 && mm ? fmt2(r[key] / 100, 2) : fmt2(r[key], d);
      stats.push(`<div><dt>${L2(lang, label, labelEn, labelJa, labelKo)}</dt><dd>${v}<small>${L2(lang, unit2, unitEn, unitJa, unitKo)}</small></dd></div>`);
    }
  }
  const county = countyOf(r, info);
  let light = "";
  const ak = alert && county && alert.counties ? alert.counties[county] : void 0;
  if (ak !== void 0 && LIGHTS2[ak]) {
    let [nm, lbl, c] = LIGHTS2[ak];
    const pub = alert.published || "";
    if (en3) {
      [nm, lbl] = T3("en").LIGHTS[ak];
      const cn = T3("en").COUNTIES[county] !== void 0 ? T3("en").COUNTIES[county] : county;
      light = `<section class="box"><h2>${esc(cn)} water alert</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl} (${nm} light)</b>  <span class="lead">Water Resources Agency, ${esc(enDate(pub))}</span></span></div></section>`;
    } else if (ja3) {
      [nm, lbl] = T3("ja").LIGHTS[ak];
      const cn = T3("ja").COUNTIES[county] !== void 0 ? T3("ja").COUNTIES[county] : county;
      light = `<section class="box"><h2>${esc(cn)}\u306E\u6C34\u60C5\u4FE1\u53F7</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}\uFF08${nm}\uFF09</b>\u3000<span class="lead">\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72 ${esc(pub)} \u767A\u8868</span></span></div></section>`;
    } else if (ko3) {
      [nm, lbl] = T3("ko").LIGHTS[ak];
      const cn = T3("ko").COUNTIES[county] !== void 0 ? T3("ko").COUNTIES[county] : county;
      light = `<section class="box"><h2>${esc(cn)} \uBB3C \uC218\uAE09 \uC2E0\uD638</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}(${nm})</b>  <span class="lead">\uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C ${esc(pub)} \uBC1C\uD45C</span></span></div></section>`;
    } else light = `<section class="box"><h2>${esc(county)}\u6C34\u60C5\u71C8\u865F</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}\uFF08${nm}\uFF09</b>\u3000<span class="lead">\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72 ${esc(pub)} \u516C\u544A</span></span></div></section>`;
  }
  const sv = (k) => (info && truthy(info[k]) ? pstr(info[k]) : "").trim();
  let facts = "";
  if (en3 || ja3 || ko3) {
    const t = T3(lang);
    let rows3 = "";
    if (county) rows3 += `<tr><th>${L2(lang, "", "Location", "\u6240\u5728\u5730", "\uC704\uCE58")}</th><td>${esc(t.COUNTIES[county] !== void 0 ? t.COUNTIES[county] : county)}</td></tr>`;
    if (info && t.DAM_TYPES[sv("\u578B\u5F0F")] !== void 0) rows3 += `<tr><th>${L2(lang, "", "Dam type", "\u578B\u5F0F", "\uD615\uC2DD")}</th><td>${esc(t.DAM_TYPES[sv("\u578B\u5F0F")])}</td></tr>`;
    if (info && !["", "\u2026"].includes(sv("\u58E9\u5830\u9AD8"))) rows3 += `<tr><th>${L2(lang, "", "Dam height", "\u5824\u9AD8", "\uB310 \uB192\uC774")}</th><td>${esc(sv("\u58E9\u5830\u9AD8"))} m</td></tr>`;
    const purpose = truthy((info || {})["\u529F\u80FD"]) ? info["\u529F\u80FD"] : r.purpose;
    if (truthy(purpose)) rows3 += `<tr><th>${L2(lang, "", "Purpose", "\u76EE\u7684", "\uC6A9\uB3C4")}</th><td>${esc(purposes(lang, purpose))}</td></tr>`;
    if (rows3) facts = `<section class="box"><h2>${L2(lang, "", `About ${esc(name)}`, `${esc(name)}\u306E\u57FA\u672C\u30C7\u30FC\u30BF`, `${esc(name)} \uAE30\uBCF8 \uC815\uBCF4`)}</h2><table>${rows3}</table></section>`;
  } else if (info && Object.keys(info).length) {
    let rows3 = INFO_FIELDS.filter(([k]) => !["", "\u2026"].includes(sv(k))).map(([k, lbl]) => `<tr><th>${lbl}</th><td>${esc(sv(k))}</td></tr>`).join("");
    if (truthy(r.purpose) && !("\u529F\u80FD" in info)) rows3 += `<tr><th>\u7528\u9014</th><td>${esc(r.purpose)}</td></tr>`;
    facts = `<section class="box"><h2>${esc(name)}\u57FA\u672C\u8CC7\u6599</h2><table>${rows3}</table></section>`;
  } else if (truthy(r.purpose)) {
    facts = `<section class="box"><h2>${esc(name)}\u57FA\u672C\u8CC7\u6599</h2><table><tr><th>\u7528\u9014</th><td>${esc(r.purpose)}</td></tr></table></section>`;
  }
  let others = peers.filter((x) => x.id !== rid).map((x) => `<li><a href="../${x.id}/">${esc(trName(lang, x))}</a>` + (ok(x) ? `<span>${fmt(x.percent, ".1f")}%</span>` : "") + "</li>").join("");
  if (others) {
    const h = L2(lang, `${esc(region)}\u5176\u4ED6\u6C34\u5EAB`, `Other reservoirs in ${esc(region)}`, `${esc(region)}\u306E\u305D\u306E\u4ED6\u306E\u30C0\u30E0`, `${esc(region)}\uC758 \uB2E4\uB978 \uC800\uC218\uC9C0`);
    others = `<section class="box"><h2>${h}</h2><ul class="links">${others}</ul></section>`;
  }
  let top, cta, foot;
  if (en3) {
    top = `<nav class="crumb"><a href="../">Taiwan reservoirs</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name)}</h1>
  <p class="lead">${esc(region)} \xB7 observed ${esc(when)} \xB7 updated ${esc(updated)}</p>`;
    cta = "See all reservoirs on the map";
    foot = `<div>Source: Water Resources Agency (WRA), Ministry of Economic Affairs, open data (hourly reservoir conditions, daily operations, reservoir facts); updated hourly. Storage % = effective storage \xF7 effective capacity. 1 million m\xB3 = 1 billion litres.</div>
    <div>${FOOT[lang]}</div>`;
  } else if (ja3) {
    top = `<nav class="crumb"><a href="../../">Taiwan Data \u53F0\u6E7E\u30C7\u30FC\u30BF</a> \u203A <a href="../">\u53F0\u6E7E\u306E\u30C0\u30E0\u8CAF\u6C34\u7387</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name)}\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u8CAF\u6C34\u7387</h1>
  <p class="lead">${esc(region)}\u30FB${esc(when)} \u89B3\u6E2C\u30FB\u66F4\u65B0 ${esc(updated)}</p>`;
    cta = "\u53F0\u6E7E\u5168\u4F53\u306E\u30C0\u30E0\u5730\u56F3\u3092\u898B\u308B";
    foot = `<div>\u51FA\u5178\uFF1A\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\uFF08\u30C0\u30E0\u6C34\u60C5\u30C7\u30FC\u30BF\u3001\u30C0\u30E0\u65E5\u5831\u3001\u30C0\u30E0\u57FA\u672C\u30C7\u30FC\u30BF\uFF09\u3001\u6BCE\u6642\u66F4\u65B0\u3002\u8CAF\u6C34\u7387\uFF1D\u6709\u52B9\u8CAF\u6C34\u91CF \xF7 \u6709\u52B9\u8CAF\u6C34\u5BB9\u91CF\u30021\u4E07m\xB3\u306F\u7D041\u4E07\u30C8\u30F3\u306E\u6C34\u3067\u3059\u3002</div>
    <div>${FOOT[lang]}</div>`;
  } else if (ko3) {
    top = `<nav class="crumb"><a href="../../">Taiwan Data \uB300\uB9CC \uB370\uC774\uD130</a> \u203A <a href="../">\uB300\uB9CC \uC800\uC218\uC9C0 \uC800\uC218\uC728</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name)} \uC2E4\uC2DC\uAC04 \uC800\uC218\uC728</h1>
  <p class="lead">${esc(region)} \xB7 ${esc(when)} \uAD00\uCE21 \xB7 \uC5C5\uB370\uC774\uD2B8 ${esc(updated)}</p>`;
    cta = "\uB300\uB9CC \uC804\uCCB4 \uC800\uC218\uC9C0 \uC9C0\uB3C4 \uBCF4\uAE30";
    foot = `<div>\uCD9C\uCC98: \uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C \uACF5\uACF5\uB370\uC774\uD130(\uC800\uC218\uC9C0 \uC218\uBB38 \uB370\uC774\uD130, \uC800\uC218\uC9C0 \uC77C\uC77C \uC6B4\uC601 \uD604\uD669, \uC800\uC218\uC9C0 \uAE30\uBCF8 \uB370\uC774\uD130), \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8. \uC800\uC218\uC728 = \uC720\uD6A8\uC800\uC218\uB7C9 \xF7 \uC720\uD6A8\uC800\uC218\uC6A9\uB7C9. 1\uB9CC m\xB3\uB294 \uBB3C \uC57D 1\uB9CC \uD1A4\uC785\uB2C8\uB2E4.</div>
    <div>${FOOT[lang]}</div>`;
  } else {
    top = `<nav class="crumb"><a href="../../">Taiwan Data \u53F0\u7063\u6578\u64DA</a> \u203A <a href="../">\u53F0\u7063\u6C34\u5EAB\u6C34\u60C5</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name)}\u5373\u6642\u84C4\u6C34\u7387</h1>
  <p class="lead">${esc(region)}\u30FB${esc(when)} \u89C0\u6E2C\u30FB\u8CC7\u6599\u66F4\u65B0 ${esc(updated)}</p>`;
    cta = "\u770B\u5168\u53F0\u6C34\u5EAB\u5730\u5716";
    foot = `<div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72\u958B\u653E\u8CC7\u6599\uFF08\u6C34\u5EAB\u6C34\u60C5\u8CC7\u6599\u3001\u6C34\u5EAB\u6BCF\u65E5\u71DF\u904B\u72C0\u6CC1\u3001\u6C34\u5EAB\u57FA\u672C\u8CC7\u6599\uFF09\uFF0C\u6BCF\u5C0F\u6642\u66F4\u65B0\u3002\u84C4\u6C34\u7387\uFF1D\u6709\u6548\u84C4\u6C34\u91CF \xF7 \u6709\u6548\u5BB9\u91CF\uFF0C1 \u842C\u7ACB\u65B9\u516C\u5C3A\u7D04\u7B49\u65BC 1 \u842C\u5678\u6C34\u3002</div>
    <div>${FOOT[lang]}</div>`;
  }
  const body = `
  ${top}
  <section class="box hero${tank ? " has-tank" : ""}">
    <div class="info">
      <div class="big">${big}</div>
      <dl class="stats">${stats.join("")}</dl>
      <a class="cta" href="../">${cta}</a>
    </div>
    ${tank}
  </section>
  ${light}
  ${historyChart(hist, lang)}
  ${historyTable(hist, lang)}
  ${facts}
  ${others}
  <footer>
    ${foot}
  </footer>
`;
  return { title, desc, body };
}
function context(latest, lang) {
  const named = latest.reservoirs.filter((r) => r.name);
  const byRegion = {};
  for (const r of [...named].sort((a, b) => -(a.capacity || 0) + (b.capacity || 0))) (byRegion[r.region] = byRegion[r.region] || []).push(r);
  const g = latest.generated_at;
  return { byRegion, updated: lang === "en" ? enTime(g) : twTime(g) };
}

// src/births_page.js
var C2 = { bb, ja, ko, en };
var { MON: MON4, PREFIX: PREFIX2, COUNTIES, ISLANDS, REGIONS, REGIONS_EN, REGIONS_KO } = C2.bb;
var SLUG = Object.fromEntries(COUNTIES);
var SITE2 = "https://taiwandata.info";
var tr2 = (zh, en3, ja3, ko3) => S.EN ? en3 : S.JA ? ja3 : S.KO ? ko3 : zh;
var f1 = (x) => fmt(x, ".1f");
function cname(c) {
  if (S.JA) return c === "\u5168\u53F0" ? "\u53F0\u6E7E\u5168\u4F53" : C2.ja.COUNTIES[c] ?? c;
  if (S.KO) return c === "\u5168\u53F0" ? "\uB300\uB9CC \uC804\uCCB4" : C2.ko.COUNTIES[c] ?? c;
  if (!S.EN) return c;
  return c === "\u5168\u53F0" ? "All Taiwan" : c === "\u9023\u6C5F\u7E23" ? "Matsu" : C2.en.COUNTIES[c] ?? c;
}
var births = (a) => a[0] + a[1];
var deaths = (a) => a[2] + a[3];
var has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
var ym = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
function load3(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((x) => x);
  const head = splitCSV(lines[0]);
  const ix = (k) => head.indexOf(k);
  const iM = ix("month"), iC = ix("county"), iP = ix("population");
  const iv = ["births_m", "births_f", "deaths_m", "deaths_f"].map(ix);
  const data = {}, pop = {};
  for (let li = 1; li < lines.length; li++) {
    const r = splitCSV(lines[li]);
    const c = r[iC].replace(/台/g, "\u81FA"), mo = r[iM];
    const v = iv.map((i) => parseInt(r[i], 10));
    for (const key of [c, "\u5168\u53F0"]) {
      const dd = data[key] ||= {};
      const a = dd[mo] ||= [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) a[i] += v[i];
    }
    if (iP >= 0 && r[iP]) (pop[c] ||= {})[mo] = parseInt(r[iP], 10);
  }
  return { data, pop };
}
function rightScale(neg, pos, nint) {
  for (let ex = 0; ex < 8; ex++) {
    for (const m of [1, 2, 2.5, 5]) {
      const st = m * 10 ** ex;
      if (nint * st >= 1e4 && st % 1e3) continue;
      const up = pos ? Math.ceil(pos / st) : 0, down = neg ? Math.ceil(neg / st) : 0;
      if (up + down <= nint) return [st, nint - down];
    }
  }
  return [Math.max(neg, pos, 1), 0];
}
function niceScale5(lo, hi) {
  lo = 0;
  const span = hi - lo || hi || 1;
  const raw = span / 5;
  const mag = 10 ** (String(Math.trunc(raw)).length - 1);
  let step2 = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((v) => v >= raw);
  if (Math.max(Math.abs(lo), Math.abs(hi)) >= 1e4) step2 = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1e3, 2e3, 5e3, 1e4].map((s) => s * 1e3).find((v) => v >= step2);
  lo = Math.floor(lo / step2) * step2;
  hi = -Math.floor(-hi / step2) * step2;
  if (hi === lo) hi = lo + step2;
  return [lo, hi, step2];
}
function bdChart(months, b, d, labels, tips) {
  const ni = b.map((x, i) => x - d[i]);
  const [lo, hi, step2] = niceScale5(0, Math.max(...b, ...d));
  const nint = Math.max(1, pyround((hi - lo) / step2));
  const [st2, j2] = rightScale(-Math.min(...ni, 0), Math.max(...ni, 0), nint);
  const hi2 = j2 * st2, lo2 = hi2 - nint * st2;
  const k = Math.max(1, months.length - 1);
  const PR = W2 - 50;
  const X = (i) => L + 6 + (PR - L - 12) * i / k;
  const Y = (v) => T2 + (H - T2 - B) * (hi - v) / (hi - lo);
  const Y2 = (v) => T2 + (H - T2 - B) * (hi2 - v) / (hi2 - lo2);
  const wan2 = hi >= 1e4, wan22 = Math.max(Math.abs(lo2), Math.abs(hi2)) >= 1e4;
  let svg = "";
  for (let i = 0; i <= nint; i++) {
    const g = lo + i * step2, g2 = lo2 + i * st2, y = Y(g);
    svg += `<line x1="${L}" x2="${PR}" y1="${f1(y)}" y2="${f1(y)}" class="${g2 === 0 ? "z" : "g"}"/><text x="${L - 5}" y="${f1(y + 4)}" text-anchor="end">${short(g, wan2)}</text><text x="${PR + 5}" y="${f1(y + 4)}" class="rax">${signed(g2, wan22)}</text>`;
  }
  const slot = k ? X(1) - X(0) : PR - L;
  const bw = Math.max(2, slot * 0.66);
  svg += ni.map((v, i) => `<rect x="${f1(X(i) - bw / 2)}" y="${f1(Math.min(Y2(0), Y2(v)))}" width="${f1(bw)}" height="${f1(Math.abs(Y2(v) - Y2(0)))}" class="bar ni"/>`).join("");
  for (const [cls, ser] of [["b", b], ["d", d]]) {
    svg += `<path d="${ser.map((v, i) => `${i === 0 ? "M" : "L"}${f1(X(i))},${f1(Y(v))}`).join(" ")}" class="line ${cls}"/>`;
    svg += `<circle cx="${f1(X(k))}" cy="${f1(Y(ser[ser.length - 1]))}" r="4" class="dot ${cls}"/>`;
  }
  svg += xlabels(X, labels);
  svg += tips.map((t, i) => `<rect x="${f1(X(i) - slot / 2)}" y="${T2}" width="${f1(slot)}" height="${H - T2 - B}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`).join("");
  return svg;
}
function pageBody(name, d) {
  const months = Object.keys(d).sort();
  const last = months[months.length - 1];
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const get2 = (mm) => d[mm] || [0, 0, 0, 0];
  const a = get2(last), la = d[ym(y - 1, m)] || null;
  const ytd = (yy) => {
    const rows3 = [];
    for (let i = 1; i <= m; i++) if (has(d, ym(yy, i))) rows3.push(d[ym(yy, i)]);
    return rows3.length ? [0, 1, 2, 3].map((j2) => rows3.reduce((s, r) => s + r[j2], 0)) : null;
  };
  function duo(a2, la2, cmp, cmpNi) {
    const one = (key, cls, v2, before, sex) => {
      const yoy = `<div class="yoy"${before ? "" : " hidden"}>${tr2("\u6BD4", "", "", "")}${cmp} <b class="j-yoy">${pct(v2, before)}</b></div>`;
      return `<div class="j-${cls}"><div class="k"><i style="background:var(--${cls})"></i>${key}</div><div class="v"><span class="j-v">${n2(v2)}</span><small>${tr2("\u4EBA", "", "\u4EBA", "\uBA85")}</small></div><div class="sex"><span><i style="background:var(--male)"></i>${tr2("\u7537", "Male", "\u7537", "\uB0A8")} <span class="j-m">${n2(sex[0])}</span></span><span><i style="background:var(--female)"></i>${tr2("\u5973", "Female", "\u5973", "\uC5EC")} <span class="j-f">${n2(sex[1])}</span></span></div>${yoy}</div>`;
    };
    const v = births(a2) - deaths(a2), pv = la2 ? births(la2) - deaths(la2) : null;
    const ni = `<div class="j-ni"><div class="k"><i style="background:var(--ni)"></i>${tr2("\u81EA\u7136\u589E\u6E1B", "Natural change", "\u81EA\u7136\u5897\u6E1B", "\uC790\uC5F0 \uC99D\uAC10")}</div><div class="v"><span class="j-v">${signed(v)}</span><small>${tr2("\u4EBA", "", "\u4EBA", "\uBA85")}</small></div><div class="sex">${tr2("\u51FA\u751F\u6E1B\u6B7B\u4EA1", "Births \u2212 deaths", "\u51FA\u751F\uFF0D\u6B7B\u4EA1", "\uCD9C\uC0DD\u2212\uC0AC\uB9DD")}</div><div class="yoy"${pv !== null ? "" : " hidden"}>${cmpNi} <b class="j-yoy">${pv !== null ? signed(pv) : ""}</b></div></div>`;
    return `<div class="duo">${one(tr2("\u51FA\u751F", "Births", "\u51FA\u751F", "\uCD9C\uC0DD"), "birth", births(a2), la2 && births(la2), a2.slice(0, 2))}${one(tr2("\u6B7B\u4EA1", "Deaths", "\u6B7B\u4EA1", "\uC0AC\uB9DD"), "death", deaths(a2), la2 && deaths(la2), a2.slice(2, 4))}${ni}</div>`;
  }
  const where = name === "\u5168\u53F0" ? "" : cname(name) + (S.JA ? "\u306E" : " ");
  const pick = months.slice(-36).reverse();
  const opts = pick.map((mm) => `<option value="${mm}"${mm === last ? " selected" : ""}>${ymLabel(mm)}</option>`).join("");
  const hero = duo(a, la, tr2("\u53BB\u5E74\u540C\u6708", "YoY", "\u524D\u5E74\u540C\u6708\u6BD4", "\uC804\uB144 \uB3D9\uC6D4 \uB300\uBE44"), tr2("\u53BB\u5E74\u540C\u6708", "Same month last year", "\u524D\u5E74\u540C\u6708", "\uC804\uB144 \uB3D9\uC6D4"));
  const top = [`<section class="box" id="mbox"><h2 class="mhead"><select id="mpick" aria-label="${tr2("\u9078\u6708\u4EFD", "Choose month", "\u6708\u3092\u9078\u629E", "\uC6D4 \uC120\uD0DD")}">${opts}</select></h2>${hero}</section>`];
  const cy = ytd(y), ly = ytd(y - 1);
  if (m > 1 && cy) {
    top.push(`<section class="box"><h2>${tr2("\u4ECA\u5E74\u7D2F\u8A08", `${y} YTD (Jan\u2013${MON4[m - 1]})`, `${y}\u5E741\uFF5E${m}\u6708\u306E\u7D2F\u8A08`, `${y}\uB144 1~${m}\uC6D4 \uB204\uACC4`)}</h2>${duo(cy, ly, tr2("\u53BB\u5E74\u540C\u671F", "YoY", "\u524D\u5E74\u540C\u671F\u6BD4", "\uC804\uB144 \uB3D9\uAE30 \uB300\uBE44"), tr2("\u53BB\u5E74\u540C\u671F", "Same period last year", "\u524D\u5E74\u540C\u671F", "\uC804\uB144 \uB3D9\uAE30"))}</section>`);
  }
  const hoverTip = tr2("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u6708\u6578\u5B57", "Hover or tap the chart to see each month", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u6708\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC6D4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4");
  function yoyChart(title, fn, cls, word, fm = n2, lead = "", zero = false) {
    const yrs = [y, y - 1, y - 2].filter((yy) => [...Array(12)].some((_, i) => has(d, ym(yy, i + 1))));
    const cs = ["y0", "y1", "y2"];
    const series = yrs.map((yy, ix) => [cs[ix], [...Array(12)].map((_, i) => has(d, ym(yy, i + 1)) ? fn(d[ym(yy, i + 1)]) : null)]);
    const legend = '<p class="legend">' + yrs.map((yy, ix) => `<span class="k ${cs[ix]}"></span>${yy}${tr2(" \u5E74", "", "\u5E74", "\uB144")}`).join("") + "</p>";
    const tips2 = [];
    for (let i = 1; i <= 12; i++) {
      const parts = yrs.filter((yy) => has(d, ym(yy, i))).map((yy) => `${yy}${tr2(" \u5E74 ", ": ", "\u5E74 ", "\uB144: ")}${fm(fn(d[ym(yy, i)]))}`);
      tips2.push(tr2(`${i} \u6708${word}\uFF1A`, `${MON4[i - 1]} ${word}: `, `${i}\u6708\u306E${word}\uFF1A`, `${i}\uC6D4 ${word}: `) + parts.join(tr2("\u3001", ", ", "\u3001", ", ")));
    }
    const labels = [...Array(12)].map((_, j2) => {
      const i = j2 + 1;
      return [i - 1, tr2(`${i}\u6708`, MON4[i - 1], `${i}\u6708`, `${i}\uC6D4`), tr2(String(i), MON4[i - 1][0], String(i), String(i))];
    });
    return box(
      title,
      (lead ? `<p class="lead">${lead}</p>` : "") + legend,
      linesChart(12, series.slice().reverse(), labels, tips2, false, null, zero),
      tr2(`${where}${title}\u6298\u7DDA\u5716`, `${where}${title}`, `${where}${title}\u306E\u6298\u308C\u7DDA\u30B0\u30E9\u30D5`, `${where}${title} \uAEBE\uC740\uC120 \uADF8\uB798\uD504`),
      hoverTip
    );
  }
  const out = [];
  const recent2 = months.slice(-12);
  const bs = recent2.map((mm) => births(get2(mm))), ds = recent2.map((mm) => deaths(get2(mm)));
  const nis = bs.map((x, i) => x - ds[i]);
  const tips = recent2.map((mm, i) => {
    const x = bs[i], z = ds[i];
    return tr2(
      `${ymLabel(mm)}\uFF1A\u51FA\u751F ${n2(x)}\u3001\u6B7B\u4EA1 ${n2(z)}\u3001\u81EA\u7136\u589E\u6E1B ${signed(x - z)}`,
      `${ymLabel(mm)}: ${n2(x)} births, ${n2(z)} deaths, natural change ${signed(x - z)}`,
      `${ymLabel(mm)}\uFF1A\u51FA\u751F ${n2(x)}\u3001\u6B7B\u4EA1 ${n2(z)}\u3001\u81EA\u7136\u5897\u6E1B ${signed(x - z)}`,
      `${ymLabel(mm)}: \uCD9C\uC0DD ${n2(x)}, \uC0AC\uB9DD ${n2(z)}, \uC790\uC5F0 \uC99D\uAC10 ${signed(x - z)}`
    );
  });
  const ticks = recent2.map((mm, i) => {
    const mo = parseInt(mm.slice(5), 10);
    return [i, tr2(`${mo}\u6708`, MON4[mo - 1], `${mo}\u6708`, `${mo}\uC6D4`), tr2(String(mo), MON4[mo - 1][0], String(mo), String(mo))];
  });
  const svg = bdChart(recent2, bs, ds, ticks, tips);
  const gap = nis[nis.length - 1], negs = nis.filter((v) => v < 0).length, K = nis.length;
  const lastL = ymLabel(last);
  const first2 = gap < 0 ? tr2(`${lastL}\u6B7B\u4EA1\u6BD4\u51FA\u751F\u591A <b>${n2(-gap)}</b> \u4EBA`, `In ${lastL}, deaths exceeded births by <b>${n2(-gap)}</b>`, `${lastL}\u306F\u6B7B\u4EA1\u304C\u51FA\u751F\u3092 <b>${n2(-gap)}</b>\u4EBA\u4E0A\u56DE\u308A\u307E\u3057\u305F`, `${lastL}\uC5D0\uB294 \uC0AC\uB9DD\uC774 \uCD9C\uC0DD\uBCF4\uB2E4 <b>${n2(-gap)}</b>\uBA85 \uB9CE\uC558\uC2B5\uB2C8\uB2E4`) : gap > 0 ? tr2(`${lastL}\u51FA\u751F\u6BD4\u6B7B\u4EA1\u591A <b>${n2(gap)}</b> \u4EBA`, `In ${lastL}, births exceeded deaths by <b>${n2(gap)}</b>`, `${lastL}\u306F\u51FA\u751F\u304C\u6B7B\u4EA1\u3092 <b>${n2(gap)}</b>\u4EBA\u4E0A\u56DE\u308A\u307E\u3057\u305F`, `${lastL}\uC5D0\uB294 \uCD9C\uC0DD\uC774 \uC0AC\uB9DD\uBCF4\uB2E4 <b>${n2(gap)}</b>\uBA85 \uB9CE\uC558\uC2B5\uB2C8\uB2E4`) : tr2(`${lastL}\u51FA\u751F\u548C\u6B7B\u4EA1\u4E00\u6A23\u591A`, `In ${lastL}, births and deaths were equal`, `${lastL}\u306F\u51FA\u751F\u3068\u6B7B\u4EA1\u304C\u540C\u6570\u3067\u3057\u305F`, `${lastL}\uC5D0\uB294 \uCD9C\uC0DD\uACFC \uC0AC\uB9DD\uC774 \uAC19\uC558\uC2B5\uB2C8\uB2E4`);
  const rest = negs === K ? tr2(`\uFF0C\u6700\u8FD1 ${K} \u500B\u6708\u6BCF\u500B\u6708\u90FD\u662F\u6B7B\u4EA1\u6BD4\u8F03\u591A\u3002`, `; deaths have outnumbered births in every one of the last ${K} months.`, `\u3002\u76F4\u8FD1${K}\u304B\u6708\u306F\u3059\u3079\u3066\u306E\u6708\u3067\u6B7B\u4EA1\u304C\u51FA\u751F\u3092\u4E0A\u56DE\u3063\u3066\u3044\u307E\u3059\u3002`, `. \uCD5C\uADFC ${K}\uAC1C\uC6D4 \uB3D9\uC548 \uB9E4\uB2EC \uC0AC\uB9DD\uC774 \uCD9C\uC0DD\uBCF4\uB2E4 \uB9CE\uC558\uC2B5\uB2C8\uB2E4.`) : tr2(`\uFF0C\u6700\u8FD1 ${K} \u500B\u6708\u6709 ${negs} \u500B\u6708\u6B7B\u4EA1\u6BD4\u51FA\u751F\u591A\u3002`, `; deaths outnumbered births in ${negs} of the last ${K} months.`, `\u3002\u76F4\u8FD1${K}\u304B\u6708\u306E\u3046\u3061${negs}\u304B\u6708\u3067\u6B7B\u4EA1\u304C\u51FA\u751F\u3092\u4E0A\u56DE\u308A\u307E\u3057\u305F\u3002`, `. \uCD5C\uADFC ${K}\uAC1C\uC6D4 \uC911 ${negs}\uAC1C\uC6D4\uC740 \uC0AC\uB9DD\uC774 \uCD9C\uC0DD\uBCF4\uB2E4 \uB9CE\uC558\uC2B5\uB2C8\uB2E4.`);
  const R3 = recent2.length;
  out.push(box(
    tr2(`\u51FA\u751F\u8207\u6B7B\u4EA1\uFF1A\u6700\u8FD1 ${R3} \u500B\u6708`, `Births and deaths: last ${R3} months`, `\u51FA\u751F\u3068\u6B7B\u4EA1\uFF1A\u76F4\u8FD1${R3}\u304B\u6708`, `\uCD9C\uC0DD\uACFC \uC0AC\uB9DD: \uCD5C\uADFC ${R3}\uAC1C\uC6D4`),
    `<p class="lead">${first2}${rest}</p><p class="legend"><span class="li"><span class="k b"></span>${tr2("\u51FA\u751F", "Births", "\u51FA\u751F", "\uCD9C\uC0DD")}</span><span class="li"><span class="k d"></span>${tr2("\u6B7B\u4EA1", "Deaths", "\u6B7B\u4EA1", "\uC0AC\uB9DD")}</span><span class="li"><i class="sq" style="background:var(--ni)"></i>${tr2("\u81EA\u7136\u589E\u6E1B\uFF08\u51FA\u751F\u6E1B\u6B7B\u4EA1\uFF0C\u53F3\u8EF8\uFF09", "Natural change (births \u2212 deaths, right axis)", "\u81EA\u7136\u5897\u6E1B\uFF08\u51FA\u751F\uFF0D\u6B7B\u4EA1\u3001\u53F3\u8EF8\uFF09", "\uC790\uC5F0 \uC99D\uAC10(\uCD9C\uC0DD\u2212\uC0AC\uB9DD, \uC624\uB978\uCABD \uCD95)")}</span></p>`,
    svg,
    tr2(`${where}\u6700\u8FD1 ${R3} \u500B\u6708\u6BCF\u6708\u51FA\u751F\u3001\u6B7B\u4EA1\u4EBA\u6578\u6298\u7DDA\u5716\uFF0C\u4EE5\u53CA\u81EA\u7136\u589E\u6E1B\u9577\u689D\u5716`, `${where}monthly births and deaths, last ${R3} months, with natural change as bars`, `${where}\u76F4\u8FD1${R3}\u304B\u6708\u306E\u6708\u5225\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\u306E\u6298\u308C\u7DDA\u30B0\u30E9\u30D5\u3068\u81EA\u7136\u5897\u6E1B\u306E\u68D2\u30B0\u30E9\u30D5`, `${where}\uCD5C\uADFC ${R3}\uAC1C\uC6D4 \uC6D4\uBCC4 \uCD9C\uC0DD\xB7\uC0AC\uB9DD \uAEBE\uC740\uC120 \uADF8\uB798\uD504\uC640 \uC790\uC5F0 \uC99D\uAC10 \uB9C9\uB300\uADF8\uB798\uD504`),
    hoverTip
  ));
  if (cy) {
    const g1 = births(cy) - deaths(cy);
    const g0 = ly ? births(ly) - deaths(ly) : null;
    const span = tr2(
      m > 1 ? `${y} \u5E74 1\uFF5E${m} \u6708` : `${y} \u5E74 1 \u6708`,
      m > 1 ? `Jan\u2013${MON4[m - 1]} ${y}` : `Jan ${y}`,
      m > 1 ? `${y}\u5E741\uFF5E${m}\u6708` : `${y}\u5E741\u6708`,
      m > 1 ? `${y}\uB144 1~${m}\uC6D4` : `${y}\uB144 1\uC6D4`
    );
    const gp = (v) => v < 0 ? tr2(`\u6B7B\u4EA1\u6BD4\u51FA\u751F\u591A <b>${n2(-v)}</b> \u4EBA`, `deaths exceeded births by <b>${n2(-v)}</b>`, `\u6B7B\u4EA1\u304C\u51FA\u751F\u3092 <b>${n2(-v)}</b>\u4EBA\u4E0A\u56DE\u308A`, `\uC0AC\uB9DD\uC774 \uCD9C\uC0DD\uBCF4\uB2E4 <b>${n2(-v)}</b>\uBA85 \uB9CE\uC558\uACE0`) : v > 0 ? tr2(`\u51FA\u751F\u6BD4\u6B7B\u4EA1\u591A <b>${n2(v)}</b> \u4EBA`, `births exceeded deaths by <b>${n2(v)}</b>`, `\u51FA\u751F\u304C\u6B7B\u4EA1\u3092 <b>${n2(v)}</b>\u4EBA\u4E0A\u56DE\u308A`, `\uCD9C\uC0DD\uC774 \uC0AC\uB9DD\uBCF4\uB2E4 <b>${n2(v)}</b>\uBA85 \uB9CE\uC558\uACE0`) : tr2("\u51FA\u751F\u548C\u6B7B\u4EA1\u4E00\u6A23\u591A", "births and deaths were equal", "\u51FA\u751F\u3068\u6B7B\u4EA1\u304C\u540C\u6570\u3068\u306A", "\uCD9C\uC0DD\uACFC \uC0AC\uB9DD\uC774 \uAC19\uC558\uACE0");
    let lead;
    if (S.EN) lead = `${span}: ${gp(g1)}` + (g0 !== null ? ` (same period last year: ${gp(g0)}).` : ".");
    else if (S.JA) lead = `${span}\u306F${gp(g1)}` + (g0 !== null ? `\u307E\u3057\u305F\uFF08\u524D\u5E74\u540C\u671F\u306F${gp(g0)}\u307E\u3057\u305F\uFF09\u3002` : "\u307E\u3057\u305F\u3002");
    else if (S.KO) lead = `${span}\uC5D0\uB294 ${gp(g1)}` + (g0 !== null ? `, \uC804\uB144 \uB3D9\uAE30\uC5D0\uB294 ${gp(g0).slice(0, -1)}\uC2B5\uB2C8\uB2E4.` : "");
    else lead = `${span}${gp(g1)}` + (g0 !== null ? `\uFF1B\u53BB\u5E74\u540C\u671F${gp(g0)}\u3002` : "\u3002");
    lead = lead.replaceAll("\uB9CE\uC558\uACE0\uC2B5\uB2C8\uB2E4", "\uB9CE\uC558\uC2B5\uB2C8\uB2E4");
    if (S.KO && g0 === null) lead = lead.endsWith("\uACE0") ? lead.slice(0, -1) + "\uC2B5\uB2C8\uB2E4." : lead;
    out.push(yoyChart(
      tr2("\u6BCF\u6708\u81EA\u7136\u589E\u6E1B\uFF1A\u8DDF\u524D\u5169\u5E74\u6BD4", "Monthly natural change vs the past two years", "\u6708\u5225\u81EA\u7136\u5897\u6E1B\uFF1A\u904E\u53BB2\u5E74\u3068\u306E\u6BD4\u8F03", "\uC6D4\uBCC4 \uC790\uC5F0 \uC99D\uAC10: \uCD5C\uADFC 2\uB144\uACFC \uBE44\uAD50"),
      (r) => births(r) - deaths(r),
      "g",
      tr2("\u81EA\u7136\u589E\u6E1B", "natural change", "\u81EA\u7136\u5897\u6E1B", "\uC790\uC5F0 \uC99D\uAC10"),
      signed,
      lead,
      true
    ));
  }
  out.push(yoyChart(tr2("\u6BCF\u6708\u51FA\u751F\uFF1A\u8DDF\u524D\u5169\u5E74\u6BD4", "Monthly births vs the past two years", "\u6708\u5225\u51FA\u751F\u6570\uFF1A\u904E\u53BB2\u5E74\u3068\u306E\u6BD4\u8F03", "\uC6D4\uBCC4 \uCD9C\uC0DD\uC544 \uC218: \uCD5C\uADFC 2\uB144\uACFC \uBE44\uAD50"), births, "b", tr2("\u51FA\u751F", "births", "\u51FA\u751F\u6570", "\uCD9C\uC0DD\uC544 \uC218")));
  out.push(yoyChart(tr2("\u6BCF\u6708\u6B7B\u4EA1\uFF1A\u8DDF\u524D\u5169\u5E74\u6BD4", "Monthly deaths vs the past two years", "\u6708\u5225\u6B7B\u4EA1\u6570\uFF1A\u904E\u53BB2\u5E74\u3068\u306E\u6BD4\u8F03", "\uC6D4\uBCC4 \uC0AC\uB9DD\uC790 \uC218: \uCD5C\uADFC 2\uB144\uACFC \uBE44\uAD50"), deaths, "d", tr2("\u6B7B\u4EA1", "deaths", "\u6B7B\u4EA1\u6570", "\uC0AC\uB9DD\uC790 \uC218")));
  return { top, out, last, a, cy };
}
function countyTable(data, last, current, prefix) {
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const rows3 = COUNTIES.map(([c, slug]) => {
    const dd = data[c] || {};
    const t = [0, 1, 2, 3].map((j2) => {
      let s = 0;
      for (let i = 1; i <= m; i++) if (has(dd, ym(y, i))) s += dd[ym(y, i)][j2];
      return s;
    });
    return [c, slug, births(t), deaths(t)];
  });
  const span = m > 1 ? tr2(`${y} \u5E74 1\uFF5E${m} \u6708`, `Jan\u2013${MON4[m - 1]} ${y}`, `${y}\u5E741\uFF5E${m}\u6708`, `${y}\uB144 1~${m}\uC6D4`) : ymLabel(last);
  const body = rows3.slice().sort((p, q) => q[2] - p[2]).map(([c, slug, b, dd]) => `<tr${c === current ? ' class="me"' : ""}><td><a href="${prefix}${slug}/">${esc(cname(c))}</a></td><td class="n">${n2(b)}</td><td class="n">${n2(dd)}</td><td class="n${b < dd ? " neg" : ""}">${b >= dd ? "+" : "\u2212"}${n2(Math.abs(b - dd))}</td></tr>`).join("");
  return `<p class="note">${tr2(`${span}\u7D2F\u8A08\uFF0C\u4F9D\u51FA\u751F\u4EBA\u6578\u6392\u5E8F\u3002`, `${span} total, sorted by births.`, `${span}\u306E\u7D2F\u8A08\u3001\u51FA\u751F\u6570\u306E\u591A\u3044\u9806\u3002`, `${span} \uB204\uACC4, \uCD9C\uC0DD\uC544 \uC218\uAC00 \uB9CE\uC740 \uC21C.`)}</p><table class="tw"><tr><th>${tr2("\u7E23\u5E02", "County", "\u770C\u30FB\u5E02", "\uC2DC\xB7\uD604")}</th><th class="n">${tr2("\u51FA\u751F", "Births", "\u51FA\u751F", "\uCD9C\uC0DD")}</th><th class="n">${tr2("\u6B7B\u4EA1", "Deaths", "\u6B7B\u4EA1", "\uC0AC\uB9DD")}</th><th class="n">${tr2("\u51FA\u751F\u6E1B\u6B7B\u4EA1", "Births \u2212 deaths", "\u51FA\u751F\uFF0D\u6B7B\u4EA1", "\uCD9C\uC0DD\u2212\uC0AC\uB9DD")}</th></tr>${body}</table>`;
}
function mapBox(shapes, data, last, current, prefix) {
  const paths = Object.entries(shapes.counties).filter(([c]) => has(SLUG, c)).map(([c, d]) => `<path d="${d}" data-c="${c}" data-n="${cname(c)}" data-u="${prefix}${SLUG[c]}/" tabindex="0"${c === current ? ' class="me"' : ""}/>`).join("");
  const isl = ISLANDS.map(([c, yy]) => `<rect x="24" y="${yy}" width="170" height="90" rx="12" class="isl${c === current ? " me" : ""}" data-c="${c}" data-n="${cname(c)}" data-u="${prefix}${SLUG[c]}/" tabindex="0"/><text x="109" y="${yy + 53}" text-anchor="middle">${tr2(c.slice(0, 2), cname(c), c.slice(0, 2), C2.ko.ISLAND_SHORT[c])}</text>`).join("");
  const seg2 = `<div class="seg" role="group" aria-label="${tr2("\u5730\u5716\u986F\u793A", "Map shows", "\u5730\u56F3\u306E\u8868\u793A", "\uC9C0\uB3C4 \uD45C\uC2DC")}"><button type="button" data-k="b" aria-pressed="true">${tr2("\u51FA\u751F\u7387", "Birth rate", "\u51FA\u751F\u7387", "\uCD9C\uC0DD\uB960")}</button><button type="button" data-k="d" aria-pressed="false">${tr2("\u6B7B\u4EA1\u7387", "Death rate", "\u6B7B\u4EA1\u7387", "\uC0AC\uB9DD\uB960")}</button><button type="button" data-k="g" aria-pressed="false">${tr2("\u81EA\u7136\u589E\u52A0\u7387", "Natural increase", "\u81EA\u7136\u5897\u52A0\u7387", "\uC790\uC5F0\uC99D\uAC00\uC728")}</button></div>`;
  return `<section class="box mapbox"><h2>${tr2("\u5404\u7E23\u5E02\u5730\u5716\uFF08", "By county (", "\u770C\u30FB\u5E02\u5225\u306E\u5730\u56F3\uFF08", "\uC2DC\xB7\uD604\uBCC4 \uC9C0\uB3C4(")}<span class="j-mapmonth">${ymLabel(last)}</span>${tr2("\uFF09", ")", "\uFF09", ")")}</h2>${seg2}<p class="tip" id="maptip">${tr2("\u6ED1\u904E\u6216\u9EDE\u7E23\u5E02\u770B\u6578\u5B57\uFF0C\u518D\u9EDE\u4E00\u6B21\u9032\u5165\u8A72\u7E23\u5E02", "Hover or tap a county for its numbers; tap again to open it", "\u770C\u30FB\u5E02\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u6570\u5024\u3092\u8868\u793A\u3001\u3082\u3046\u4E00\u5EA6\u30BF\u30C3\u30D7\u3067\u305D\u306E\u770C\u30FB\u5E02\u306E\u30DA\u30FC\u30B8\u3078", "\uC2DC\xB7\uD604\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC218\uCE58\uAC00 \uB098\uC624\uACE0, \uD55C \uBC88 \uB354 \uD0ED\uD558\uBA74 \uD574\uB2F9 \uC2DC\xB7\uD604 \uD398\uC774\uC9C0\uB85C \uC774\uB3D9\uD569\uB2C8\uB2E4")}</p><svg class="tmap" viewBox="0 0 ${shapes.width} ${shapes.height}" role="img" aria-label="${tr2("\u5404\u7E23\u5E02\u51FA\u751F\u3001\u6B7B\u4EA1\u4EBA\u6578\u5730\u5716", "Map of births and deaths by county", "\u770C\u30FB\u5E02\u5225\u306E\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\u306E\u5730\u56F3", "\uC2DC\xB7\uD604\uBCC4 \uCD9C\uC0DD\xB7\uC0AC\uB9DD \uC9C0\uB3C4")}">${paths}${isl}</svg><div class="mleg" id="mapleg"></div><details><summary>${tr2("\u770B\u5404\u7E23\u5E02\u6578\u5B57", "Numbers by county", "\u770C\u30FB\u5E02\u5225\u306E\u6570\u5024\u3092\u898B\u308B", "\uC2DC\xB7\uD604\uBCC4 \uC218\uCE58 \uBCF4\uAE30")}</summary>${countyTable(data, last, current, prefix)}</details></section>`;
}
function picker(current, prefix) {
  const a = (c, url) => `<a href="${url}"${c === current ? ' class="on" aria-current="page"' : ""}>${cname(c)}</a>`;
  const groups = `<div class="g">${a("\u5168\u53F0", prefix || "./")}</div>` + REGIONS.map(([r, cs]) => `<h4>${tr2(r, REGIONS_EN[r], r, REGIONS_KO[r])}</h4><div class="g">` + cs.map((c) => a(c, `${prefix}${SLUG[c]}/`)).join("") + "</div>").join("");
  return `<div class="pick"><button type="button" id="pickbtn" aria-expanded="false" aria-controls="pickpanel">${cname(current)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><small>${tr2("\u63DB\u7E23\u5E02", "Change county", "\u770C\u30FB\u5E02\u3092\u5909\u66F4", "\uC2DC\xB7\uD604 \uBCC0\uACBD")}</small></button><nav class="pickpanel" id="pickpanel" aria-label="${tr2("\u9078\u7E23\u5E02", "Choose county", "\u770C\u30FB\u5E02\u3092\u9078\u629E", "\uC2DC\xB7\uD604 \uC120\uD0DD")}" hidden>${groups}</nav></div>`;
}
function pageData(data, pop, name) {
  const months = Object.keys(data["\u5168\u53F0"]).sort().slice(-48);
  const pack = (dd) => months.map((mm) => dd[mm] === void 0 ? null : dd[mm]);
  const c = {}, p = {};
  for (const [k] of COUNTIES) c[k] = pack(data[k] || {});
  for (const [k] of COUNTIES) p[k] = months.map((mm) => pop[k] && pop[k][mm] !== void 0 ? pop[k][mm] : null);
  return JSON.stringify({ m: months, t: pack(data[name]), c, p });
}
function page3(shapes, data, pop, name, slug) {
  const { top, out: blocks, last, a, cy } = pageBody(name, data[name]);
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const path = `births/${slug ? slug + "/" : ""}`;
  const url = `${SITE2}/${PREFIX2[S.LANG]}${path}`;
  const L_ = ymLabel(last);
  let title, desc, foot, where;
  if (S.EN) {
    where = name === "\u5168\u53F0" ? "Taiwan" : `${cname(name)}, Taiwan`;
    title = `${where} Births and Deaths, ${L_}: ${n2(births(a))} Births, ${n2(deaths(a))} Deaths | Taiwan Vital Statistics`;
    desc = `Taiwan vital statistics from the Ministry of the Interior: ${where} recorded ${n2(births(a))} births and ${n2(deaths(a))} deaths in ${L_}.` + (cy ? ` Jan\u2013${MON4[m - 1]} ${y}: ${n2(births(cy))} births, ${n2(deaths(cy))} deaths.` : "") + " Natural change (births minus deaths), comparison with the past two years, and a county map.";
    foot = "<div>Source: Department of Household Registration, Ministry of the Interior, open data (monthly births and deaths by village, added up here by county and for all of Taiwan). Figures are by month of registration, not the month of birth or death. Checked daily; usually published early in the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    where = name === "\u5168\u53F0" ? "\u53F0\u6E7E" : `\u53F0\u6E7E\u30FB${cname(name)}`;
    title = `${where}\u306E\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\uFF1A${L_}\u306F\u51FA\u751F ${n2(births(a))}\u4EBA\u3001\u6B7B\u4EA1 ${n2(deaths(a))}\u4EBA\uFF5C\u53F0\u6E7E\u306E\u4EBA\u53E3\u52D5\u614B\u7D71\u8A08`;
    desc = `\u5185\u653F\u90E8\u6238\u653F\u53F8\u306E\u6700\u65B0\u7D71\u8A08\uFF1A${L_}\u306E${where}\u306E\u51FA\u751F\u6570\u306F ${n2(births(a))}\u4EBA\u3001\u6B7B\u4EA1\u6570\u306F ${n2(deaths(a))}\u4EBA\u3002` + (cy ? `${y}\u5E741\uFF5E${m}\u6708\u306E\u7D2F\u8A08\u306F\u51FA\u751F ${n2(births(cy))}\u4EBA\u3001\u6B7B\u4EA1 ${n2(deaths(cy))}\u4EBA\u3002` : "") + "\u81EA\u7136\u5897\u6E1B\uFF08\u51FA\u751F\uFF0D\u6B7B\u4EA1\uFF09\u3001\u904E\u53BB2\u5E74\u3068\u306E\u6BD4\u8F03\u3001\u770C\u30FB\u5E02\u5225\u306E\u5730\u56F3\u3002";
    foot = `<div>\u51FA\u5178\uFF1A\u5185\u653F\u90E8\u6238\u653F\u53F8\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u300C\u52D5\u614B\u8CC7\u6599\u7D71\u8A08\u8868\u300D\uFF08\u6751\u91CC\u5225\u306E\u6BCE\u6708\u306E\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\u3092\u3001\u672C\u30B5\u30A4\u30C8\u3067\u770C\u30FB\u5E02\u5225\u3068\u53F0\u6E7E\u5168\u4F53\u306B\u96C6\u8A08\uFF09\u3002\u6570\u5024\u306F\u6238\u7C4D\u767B\u9332\u306E\u6708\u306B\u3088\u308B\u3082\u306E\u3067\u3001\u5B9F\u969B\u306B\u51FA\u751F\u30FB\u6B7B\u4EA1\u3057\u305F\u6708\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002\u6BCE\u65E5\u78BA\u8A8D\u3057\u3066\u304A\u308A\u3001\u901A\u5E38\u306F\u7FCC\u6708\u4E0A\u65EC\u306B\u524D\u6708\u5206\u304C\u767A\u8868\u3055\u308C\u307E\u3059\u3002</div>
    <div>${C2.ja.FOOT}</div>`;
  } else if (S.KO) {
    where = name === "\u5168\u53F0" ? "\uB300\uB9CC" : `\uB300\uB9CC ${cname(name)}`;
    title = `${where} \uCD9C\uC0DD\xB7\uC0AC\uB9DD\uC790 \uC218: ${L_} \uCD9C\uC0DD ${n2(births(a))}\uBA85, \uC0AC\uB9DD ${n2(deaths(a))}\uBA85 | \uB300\uB9CC \uC778\uAD6C \uB3D9\uD0DC \uD1B5\uACC4`;
    desc = `\uB0B4\uC815\uBD80 \uD638\uC815\uC0AC \uCD5C\uC2E0 \uD1B5\uACC4: ${L_} ${where}\uC758 \uCD9C\uC0DD\uC544 \uC218\uB294 ${n2(births(a))}\uBA85, \uC0AC\uB9DD\uC790 \uC218\uB294 ${n2(deaths(a))}\uBA85.` + (cy ? ` ${y}\uB144 1~${m}\uC6D4 \uB204\uACC4\uB294 \uCD9C\uC0DD ${n2(births(cy))}\uBA85, \uC0AC\uB9DD ${n2(deaths(cy))}\uBA85.` : "") + " \uC790\uC5F0 \uC99D\uAC10(\uCD9C\uC0DD\u2212\uC0AC\uB9DD), \uCD5C\uADFC 2\uB144\uACFC\uC758 \uBE44\uAD50, \uC2DC\xB7\uD604\uBCC4 \uC9C0\uB3C4.";
    foot = `<div>\uCD9C\uCC98: \uB0B4\uC815\uBD80 \uD638\uC815\uC0AC \uACF5\uACF5\uB370\uC774\uD130 \u300C\uB3D9\uD0DC\uC790\uB8CC\uD1B5\uACC4\uD45C\u300D(\uCD0C\uB9AC\uBCC4 \uC6D4\uAC04 \uCD9C\uC0DD\xB7\uC0AC\uB9DD\uC790 \uC218\uB97C \uC774 \uC0AC\uC774\uD2B8\uC5D0\uC11C \uC2DC\xB7\uD604\uBCC4\uACFC \uB300\uB9CC \uC804\uCCB4\uB85C \uD569\uC0B0). \uC218\uCE58\uB294 \uD638\uC801 \uB4F1\uB85D \uC6D4 \uAE30\uC900\uC774\uBA70 \uC2E4\uC81C \uCD9C\uC0DD\xB7\uC0AC\uB9DD \uC6D4\uC774 \uC544\uB2D9\uB2C8\uB2E4. \uB9E4\uC77C \uD655\uC778\uD558\uBA70, \uBCF4\uD1B5 \uB2E4\uC74C \uB2EC \uCD08\uC5D0 \uC804\uC6D4\uBD84\uC774 \uBC1C\uD45C\uB429\uB2C8\uB2E4.</div>
    <div>${C2.ko.FOOT}</div>`;
  } else {
    where = name === "\u5168\u53F0" ? "\u53F0\u7063" : name;
    title = `${where}\u51FA\u751F\u8207\u6B7B\u4EA1\u4EBA\u6578\uFF1A${L_}\u51FA\u751F ${n2(births(a))} \u4EBA\u3001\u6B7B\u4EA1 ${n2(deaths(a))} \u4EBA\uFF5CTaiwan Data \u53F0\u7063\u6578\u64DA`;
    desc = `\u5167\u653F\u90E8\u6236\u653F\u53F8\u6700\u65B0\u7D71\u8A08\uFF1A${L_}${name === "\u5168\u53F0" ? "\u5168\u53F0" : name}\u51FA\u751F ${n2(births(a))} \u4EBA\u3001\u6B7B\u4EA1 ${n2(deaths(a))} \u4EBA\u3002` + (cy ? `${y} \u5E74 1\uFF5E${m} \u6708\u7D2F\u8A08\u51FA\u751F ${n2(births(cy))} \u4EBA\u3001\u6B7B\u4EA1 ${n2(deaths(cy))} \u4EBA\u3002` : "") + "\u81EA\u7136\u589E\u6E1B\uFF08\u51FA\u751F\u6E1B\u6B7B\u4EA1\uFF09\u3001\u8DDF\u524D\u5169\u5E74\u6BD4\u8F03\u3001\u5404\u7E23\u5E02\u5730\u5716\u3002";
    foot = "<div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u5167\u653F\u90E8\u6236\u653F\u53F8\u958B\u653E\u8CC7\u6599\u300C\u52D5\u614B\u8CC7\u6599\u7D71\u8A08\u8868\u300D\uFF08\u5404\u6751\u91CC\u6BCF\u6708\u51FA\u751F\u3001\u6B7B\u4EA1\u6578\uFF0C\u672C\u7AD9\u52A0\u7E3D\u6210\u7E23\u5E02\u8207\u5168\u53F0\uFF09\u3002\u6578\u5B57\u4F9D\u6236\u7C4D\u767B\u8A18\u6708\u4EFD\u8A08\u7B97\uFF0C\u4E0D\u662F\u5BE6\u969B\u51FA\u751F\u6216\u6B7B\u4EA1\u7684\u6708\u4EFD\uFF1B\u6BCF\u5929\u6AA2\u67E5\u4E00\u6B21\uFF0C\u901A\u5E38\u6BCF\u6708\u4E0A\u65EC\u516C\u5E03\u4E0A\u500B\u6708\u3002</div>\n    <div>\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002</div>";
  }
  const prefix = slug ? "../" : "";
  const extra = mapBox(shapes, data, last, name, prefix);
  const wrap = `<div class="wrap">
  ${picker(name, prefix)}
  <div class="top">${top.join("")}</div>
  <div class="grid">${extra}${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url, wrap, json: pageData(data, pop, name) };
}
var SLUGS = SLUG;
var JS2 = C2.bb.JS;

// src/consts_fl.json
var SCOPES = ["ALL", "TPE", "KHH", "TSA", "RMQ"];
var TAIWAN = "158";
var VIEWS = { asia: "327.8 86.4 177.8 179.0", world: "0 0 1000 386" };
var DEST_XY = { \u4E0A\u6D77\u6D66\u6771: "[421.7,135.4]", \u4E0A\u6D77\u8679\u6A4B: "[420.4,135.2]", \u4E0B\u5730\u5CF6: "[430.9,154.8]", \u4E9E\u5E87: "[405.7,213.1]", \u4ED9\u53F0: "[474.8,113.8]", \u4F0A\u65AF\u5766\u5821: "[163.2,104.1]", \u4F11\u58EB\u9813: "[818.5,139.0]", \u4F50\u8CC0: "[445.3,129.2]", \u502B\u6566\u5E0C\u65AF\u6D1B: "[82.1,72.6]", \u514B\u62C9\u514B: "[418.2,184.6]", \u51FD\u9928: "[474.5,102.6]", \u5317\u4E5D\u5DDE: "[447.3,127.0]", \u5317\u4EAC: "[407.2,107.8]", \u5357\u4EAC: "[413.5,133.5]", \u5409\u9686\u5761: "[365.9,223.0]", \u540D\u53E4\u5C4B: "[463.4,123.9]", \u58A8\u723E\u672C: "[485.7,347.7]", \u591A\u502B\u591A: "[862.1,96.7]", \u5927\u5206: "[449.3,128.1]", \u5927\u90B1: "[440.7,120.7]", \u5927\u962A: "[459.0,125.2]", \u5967\u514B\u862D: "[568.9,345.7]", \u5B89\u5927\u7565: "[756.7,126.4]", \u5BAE\u5D0E: "[448.5,133.1]", \u5BBF\u9727: "[427.7,199.7]", \u5BCC\u570B\u5CF6: "[372.2,200.1]", \u5BE7\u6CE2: "[420.7,139.4]", \u5C0F\u677E: "[462.3,119.2]", \u5CA1\u5C71: "[455.2,124.2]", \u5CC7\u91CC\u5CF6: "[403.3,258.5]", \u5CF4\u6E2F: "[383.9,182.0]", \u5DF4\u9ECE: "[90.4,80.2]", \u5E03\u62C9\u683C: "[122.9,76.9]", \u5E03\u91CC\u65AF\u672C: "[508.7,316.0]", \u5E1B\u7409: "[457.1,208.7]", \u5EC8\u9580: "[411.5,155.7]", \u5EE3\u5CF6: "[452.6,125.2]", \u5EE3\u5DDE: "[398.1,159.3]", \u6155\u5C3C\u9ED1: "[116.1,82.3]", \u6210\u90FD\u5929\u5E9C: "[373.4,137.9]", \u65B0\u52A0\u5761: "[372.2,227.3]", \u65B0\u6F5F: "[469.8,114.3]", \u65ED\u5DDD: "[479.0,96.7]", \u666E\u5409: "[356.4,206.5]", \u66FC\u8C37\u5ECA\u66FC: "[362.8,188.5]", \u66FC\u8C37\u8607\u51E1\u7D0D\u5E03: "[363.2,189.2]", \u672D\u5E4C: "[476.9,99.4]", \u675C\u62DC: "[237.1,153.5]", \u676D\u5DDE: "[417.9,138.2]", \u6771\u4EAC\u6210\u7530: "[473.3,121.1]", \u6771\u4EAC\u7FBD\u7530: "[471.6,121.8]", \u677E\u5C71: "[451.9,127.1]", \u69AE\u5E02: "[376.9,173.6]", \u6A80\u9999\u5C71: "[644.7,165.7]", \u6AB3\u57CE: "[361.9,215.1]", \u6B66\u6F22: "[400.6,136.5]", \u6C76\u840A: "[402.6,216.2]", \u6C96\u7E69: "[437.9,150.6]", \u6CB3\u5167: "[377.3,166.0]", \u6CD5\u862D\u514B\u798F: "[107.1,77.0]", \u6D1B\u6749\u78EF: "[754.4,126.7]", \u6DF1\u5733: "[399.5,161.6]", \u6E05\u5DDE: "[437.5,118.1]", \u6E05\u9081: "[358.2,173.5]", \u6EAB\u54E5\u83EF: "[741.2,79.7]", \u6FB3\u9580: "[398.9,163.1]", \u6FDF\u5DDE: "[434.7,128.1]", \u718A\u672C: "[446.8,130.1]", \u77F3\u57A3\u5CF6: "[428.5,156.2]", \u795E\u6236: "[458.9,124.6]", \u798F\u5CA1: "[445.7,127.8]", \u798F\u5CF6: "[473.4,116.6]", \u798F\u5DDE: "[415.7,151.4]", \u79CB\u7530: "[472.8,109.2]", \u7C73\u5B50: "[453.4,121.9]", \u7C73\u862D: "[107.6,90.6]", \u7D10\u7D04: "[878.4,106.0]", \u7DAD\u4E5F\u7D0D: "[129.4,83.0]", \u7F85\u99AC: "[117.4,102.5]", \u80E1\u5FD7\u660E\u5E02: "[379.6,198.1]", \u820A\u91D1\u5C71: "[743.4,115.4]", \u829D\u52A0\u54E5: "[839.2,101.9]", \u82B1\u5377: "[475.4,109.8]", \u82BD\u838A\u91D1\u862D: "[386.7,194.5]", \u8328\u57CE: "[473.4,119.8]", \u84EE\u59DC: "[384.4,195.2]", \u8584\u8377\u5CF6: "[427.1,201.9]", \u897F\u96C5\u5716: "[743.6,85.0]", \u9054\u62C9\u65AF: "[813.8,129.9]", \u912D\u5DDE: "[399.6,124.9]", \u91CD\u6176: "[379.6,139.8]", \u91D1\u908A: "[374.6,195.8]", \u91DC\u5C71: "[441.5,122.9]", "\u9577\u7058\u5CF6(\u5361\u63D0\u514B\u862D)": "[422.1,194.7]", \u95DC\u5CF6: "[485.6,189.9]", \u963F\u59C6\u65AF\u7279\u4E39: "[96.6,70.0]", \u963F\u5E03\u9054\u6BD4: "[235.1,156.1]", \u96C5\u52A0\u9054: "[379.6,250.4]", \u96EA\u68A8: "[503.3,336.2]", \u9752\u5CF6: "[416.9,119.3]", \u9752\u68EE: "[474.1,105.8]", \u975C\u5CA1: "[467.2,124.1]", \u9996\u723E\u4EC1\u5DDD: "[434.6,115.9]", \u9996\u723E\u91D1\u6D66: "[435.6,115.6]", \u9999\u6E2F: "[399.8,162.6]", \u99AC\u5C3C\u62C9: "[419.5,186.7]", \u9AD8\u677E: "[455.6,125.9]", \u9AD8\u77E5: "[454.6,127.9]", \u9CF3\u51F0\u57CE: "[772.2,128.3]", \u9E7F\u5152\u5CF6: "[446.4,133.3]", \u4EF0\u5149: "[350.4,179.3]", \u5929\u6D25: "[409.3,110.7]", \u700B\u967D: "[426.3,103.0]", \u5927\u9023: "[420.9,111.2]", \u9577\u6C99: "[397.8,144.5]", \u897F\u5B89: "[385.4,125.2]", \u6606\u660E: "[369.3,154.0]", \u5357\u660C: "[405.3,142.4]", \u5408\u80A5: "[408.3,132.7]", \u6FDF\u5357: "[408.9,117.7]", \u7159\u53F0: "[419.4,115.2]", \u6EAB\u5DDE: "[419.0,145.3]", \u6CC9\u5DDE: "[412.8,154.9]", \u7121\u932B: "[417.9,134.3]", \u63DA\u5DDE: "[415.9,131.0]", \u5357\u5BE7: "[383.8,161.7]", \u8CB4\u967D: "[380.0,149.6]", \u6D77\u53E3: "[390.2,170.0]", \u4E09\u4E9E: "[387.3,175.0]", \u54C8\u723E\u6FF1: "[434.0,90.7]", \u77F3\u5BB6\u838A: "[401.9,113.3]", \u592A\u539F: "[396.2,115.0]", \u862D\u5DDE: "[371.2,118.8]", \u5E38\u5DDE: "[416.1,133.0]", \u90A3\u9738: "[437.9,150.6]", \u5BAE\u53E4\u5CF6: "[431.4,155.0]", \u5FB7\u91CC: "[297.5,143.3]", \u5B5F\u8CB7: "[285.8,172.6]", \u6D77\u9632: "[379.8,167.2]", \u66B9\u7C92: "[371.7,190.1]", \u585E\u73ED: "[488.1,184.8]", \u5BCC\u5C71: "[464.4,118.4]", \u6210\u90FD\u96D9\u6D41: "[372.1,137.1]", \u83EF\u76DB\u9813\u675C\u52D2\u65AF: "[868.2,111.3]", \u502B\u6566: "[82.1,72.6]", \u66FC\u8C37: "[363.2,189.2]", \u80E1\u5FD7\u660E: "[379.6,198.1]" };
var AIRPORT_XY = { ALL: "[420.1,154.1]", TPE: "[420.1,154.1]", KHH: "[417.6,161.8]", TSA: "[421.0,154.1]", RMQ: "[418.4,156.6]" };
var SMALL_XY = { \u65B0\u52A0\u5761: "[371.7,227.3]", \u9999\u6E2F: "[400.5,162.6]", \u6FB3\u9580: "[398.8,163.0]", \u6E2F\u6FB3: "[399.9,162.7]", \u5E1B\u7409: "[457.2,208.3]", \u6C76\u840A: "[401.9,217.6]" };
var PLACE_ISO = { \u65E5\u672C: "392", \u97D3\u570B: "410", \u4E2D\u570B\u5927\u9678: "156", \u8D8A\u5357: "704", \u6CF0\u570B: "764", \u99AC\u4F86\u897F\u4E9E: "458", \u83F2\u5F8B\u8CD3: "608", \u5370\u5C3C: "360", \u5370\u5EA6: "356", \u5357\u975E: "710", \u7F8E\u570B: "840", \u52A0\u62FF\u5927: "124", \u58A8\u897F\u54E5: "484", \u963F\u6839\u5EF7: "032", \u5DF4\u897F: "076", \u6FB3\u6D32: "036", \u7D10\u897F\u862D: "554", \u6BD4\u5229\u6642: "056", \u6CD5\u570B: "250", \u5FB7\u570B: "276", \u7FA9\u5927\u5229: "380", \u8377\u862D: "528", \u82F1\u570B: "826", \u897F\u73ED\u7259: "724", \u745E\u5178: "752", \u745E\u58EB: "756", \u5967\u5730\u5229: "040", \u5E0C\u81D8: "300", \u4FC4\u7F85\u65AF: "643", \u6C76\u840A: "096", \u67EC\u57D4\u5BE8: "116", \u7DEC\u7538: "104", \u963F\u806F: "784", \u571F\u8033\u5176: "792", \u65B0\u52A0\u5761: "702", \u9999\u6E2F: "344", \u6FB3\u9580: "446", \u5E1B\u7409: "585" };
var PURPOSE_EN = { \u696D\u52D9: "Business", \u89C0\u5149: "Leisure", \u63A2\u89AA: "Visiting relatives", \u6703\u8B70: "Conferences", \u6C42\u5B78: "Study", \u5C55\u89BD: "Exhibitions", \u91AB\u7642: "Medical", \u5176\u4ED6: "Other" };
var PORT = { \u98DB\u6A5F\u6843\u5712: ["\u6843\u5712\u6A5F\u5834", "Taoyuan Airport"], \u98DB\u6A5F\u9AD8\u96C4: ["\u9AD8\u96C4\u6A5F\u5834", "Kaohsiung Airport"], \u98DB\u6A5F\u677E\u5C71: ["\u677E\u5C71\u6A5F\u5834", "Songshan Airport"], \u98DB\u6A5F\u81FA\u4E2D: ["\u53F0\u4E2D\u6A5F\u5834", "Taichung Airport"], \u8F2A\u8239\u5C0F\u8A08: ["\u642D\u8239", "By sea"], \u98DB\u6A5F\u5176\u4ED6: ["\u5176\u4ED6\u6A5F\u5834", "Other airports"] };
var EN_FIX = { "HongKong. Macao": "Hong Kong & Macau", "U.K.": "UK", USA: "USA", UAE: "UAE", "S. Africa": "South Africa", "Russian Federation": "Russia", Macao: "Macau" };
var ZH_FIX = { \u963F\u62C9\u4F2F\u806F\u5408\u5927\u516C\u570B: "\u963F\u806F", "\u9999\u6E2F.\u6FB3\u9580": "\u6E2F\u6FB3" };
var TOP5 = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f"];
var en2 = { AIRPORTS: { ALL: ["\u5168\u90E8\u6A5F\u5834", "All airports"], TPE: ["\u6843\u5712", "Taoyuan"], KHH: ["\u9AD8\u96C4", "Kaohsiung"], TSA: ["\u677E\u5C71", "Taipei Songshan"], RMQ: ["\u53F0\u4E2D", "Taichung"], HUN: ["\u82B1\u84EE", "Hualien"], TTT: ["\u53F0\u6771", "Taitung"], MZG: ["\u6F8E\u6E56", "Penghu"], TNN: ["\u53F0\u5357", "Tainan"], CYI: ["\u5609\u7FA9", "Chiayi"], CMJ: ["\u4E03\u7F8E", "Qimei"], WOT: ["\u671B\u5B89", "Wang-an"], KYD: ["\u862D\u5DBC", "Lanyu"], GNI: ["\u7DA0\u5CF6", "Green Island"], KNH: ["\u91D1\u9580", "Kinmen"], MFK: ["\u99AC\u7956\u5317\u7AFF", "Matsu Beigan"], PIF: ["\u5C4F\u6771", "Pingtung"], HSZ: ["\u65B0\u7AF9", "Hsinchu"], LZN: ["\u99AC\u7956\u5357\u7AFF", "Matsu Nangan"], HCN: ["\u6046\u6625", "Hengchun"] }, DESTS: { \u4E0A\u6D77\u6D66\u6771: "Shanghai Pudong", \u4E0A\u6D77\u8679\u6A4B: "Shanghai Hongqiao", \u4E0B\u5730\u5CF6: "Shimojishima", \u4E9E\u5E87: "Kota Kinabalu", \u4ED9\u53F0: "Sendai", \u4F0A\u65AF\u5766\u5821: "Istanbul", \u4F11\u58EB\u9813: "Houston", \u4F50\u8CC0: "Saga", \u502B\u6566\u5E0C\u65AF\u6D1B: "London Heathrow", \u514B\u62C9\u514B: "Clark", \u51FD\u9928: "Hakodate", \u5317\u4E5D\u5DDE: "Kitakyushu", \u5317\u4EAC: "Beijing", \u5357\u4EAC: "Nanjing", \u5409\u9686\u5761: "Kuala Lumpur", \u540D\u53E4\u5C4B: "Nagoya", \u58A8\u723E\u672C: "Melbourne", \u591A\u502B\u591A: "Toronto", \u5927\u5206: "Oita", \u5927\u90B1: "Daegu", \u5927\u962A: "Osaka", \u5967\u514B\u862D: "Auckland", \u5B89\u5927\u7565: "Ontario (California)", \u5BAE\u5D0E: "Miyazaki", \u5BBF\u9727: "Cebu", \u5BCC\u570B\u5CF6: "Phu Quoc", \u5BE7\u6CE2: "Ningbo", \u5C0F\u677E: "Komatsu", \u5CA1\u5C71: "Okayama", \u5CC7\u91CC\u5CF6: "Bali", \u5CF4\u6E2F: "Da Nang", \u5DF4\u9ECE: "Paris", \u5E03\u62C9\u683C: "Prague", \u5E03\u91CC\u65AF\u672C: "Brisbane", \u5E1B\u7409: "Palau", \u5EC8\u9580: "Xiamen", \u5EE3\u5CF6: "Hiroshima", \u5EE3\u5DDE: "Guangzhou", \u6155\u5C3C\u9ED1: "Munich", \u6210\u90FD\u5929\u5E9C: "Chengdu Tianfu", \u65B0\u52A0\u5761: "Singapore", \u65B0\u6F5F: "Niigata", \u65ED\u5DDD: "Asahikawa", \u666E\u5409: "Phuket", \u66FC\u8C37\u5ECA\u66FC: "Bangkok Don Mueang", \u66FC\u8C37\u8607\u51E1\u7D0D\u5E03: "Bangkok Suvarnabhumi", \u672D\u5E4C: "Sapporo", \u675C\u62DC: "Dubai", \u676D\u5DDE: "Hangzhou", \u6771\u4EAC\u6210\u7530: "Tokyo Narita", \u6771\u4EAC\u7FBD\u7530: "Tokyo Haneda", \u677E\u5C71: "Matsuyama", \u69AE\u5E02: "Vinh", \u6A80\u9999\u5C71: "Honolulu", \u6AB3\u57CE: "Penang", \u6B66\u6F22: "Wuhan", \u6C76\u840A: "Brunei", \u6C96\u7E69: "Okinawa", \u6CB3\u5167: "Hanoi", \u6CD5\u862D\u514B\u798F: "Frankfurt", \u6D1B\u6749\u78EF: "Los Angeles", \u6DF1\u5733: "Shenzhen", \u6E05\u5DDE: "Cheongju", \u6E05\u9081: "Chiang Mai", \u6EAB\u54E5\u83EF: "Vancouver", \u6FB3\u9580: "Macau", \u6FDF\u5DDE: "Jeju", \u718A\u672C: "Kumamoto", \u77F3\u57A3\u5CF6: "Ishigaki", \u795E\u6236: "Kobe", \u798F\u5CA1: "Fukuoka", \u798F\u5CF6: "Fukushima", \u798F\u5DDE: "Fuzhou", \u79CB\u7530: "Akita", \u7C73\u5B50: "Yonago", \u7C73\u862D: "Milan", \u7D10\u7D04: "New York", \u7DAD\u4E5F\u7D0D: "Vienna", \u7F85\u99AC: "Rome", \u80E1\u5FD7\u660E\u5E02: "Ho Chi Minh City", \u820A\u91D1\u5C71: "San Francisco", \u829D\u52A0\u54E5: "Chicago", \u82B1\u5377: "Hanamaki", \u82BD\u838A\u91D1\u862D: "Nha Trang (Cam Ranh)", \u8328\u57CE: "Ibaraki", \u84EE\u59DC: "Da Lat", \u8584\u8377\u5CF6: "Bohol", \u897F\u96C5\u5716: "Seattle", \u9054\u62C9\u65AF: "Dallas", \u912D\u5DDE: "Zhengzhou", \u91CD\u6176: "Chongqing", \u91D1\u908A: "Phnom Penh", \u91DC\u5C71: "Busan", "\u9577\u7058\u5CF6(\u5361\u63D0\u514B\u862D)": "Boracay (Caticlan)", \u95DC\u5CF6: "Guam", \u963F\u59C6\u65AF\u7279\u4E39: "Amsterdam", \u963F\u5E03\u9054\u6BD4: "Abu Dhabi", \u96C5\u52A0\u9054: "Jakarta", \u96EA\u68A8: "Sydney", \u9752\u5CF6: "Qingdao", \u9752\u68EE: "Aomori", \u975C\u5CA1: "Shizuoka", \u9996\u723E\u4EC1\u5DDD: "Seoul Incheon", \u9996\u723E\u91D1\u6D66: "Seoul Gimpo", \u9999\u6E2F: "Hong Kong", \u99AC\u5C3C\u62C9: "Manila", \u9AD8\u677E: "Takamatsu", \u9AD8\u77E5: "Kochi", \u9CF3\u51F0\u57CE: "Phoenix", \u9E7F\u5152\u5CF6: "Kagoshima", \u4EF0\u5149: "Yangon", \u5929\u6D25: "Tianjin", \u700B\u967D: "Shenyang", \u5927\u9023: "Dalian", \u9577\u6C99: "Changsha", \u897F\u5B89: "Xi'an", \u6606\u660E: "Kunming", \u5357\u660C: "Nanchang", \u5408\u80A5: "Hefei", \u6FDF\u5357: "Jinan", \u7159\u53F0: "Yantai", \u6EAB\u5DDE: "Wenzhou", \u6CC9\u5DDE: "Quanzhou", \u7121\u932B: "Wuxi", \u63DA\u5DDE: "Yangzhou", \u5357\u5BE7: "Nanning", \u8CB4\u967D: "Guiyang", \u6D77\u53E3: "Haikou", \u4E09\u4E9E: "Sanya", \u54C8\u723E\u6FF1: "Harbin", \u77F3\u5BB6\u838A: "Shijiazhuang", \u592A\u539F: "Taiyuan", \u862D\u5DDE: "Lanzhou", \u5E38\u5DDE: "Changzhou", \u90A3\u9738: "Naha", \u5BAE\u53E4\u5CF6: "Miyako", \u5FB7\u91CC: "Delhi", \u5B5F\u8CB7: "Mumbai", \u80E1\u5FD7\u660E: "Ho Chi Minh City", \u6D77\u9632: "Hai Phong", \u91D1\u862D: "Cam Ranh", \u66B9\u7C92: "Siem Reap", \u66FC\u8C37: "Bangkok", \u585E\u73ED: "Saipan", \u52A0\u5DDE\u5B89\u5927\u7565: "Ontario (California)", \u502B\u6566: "London", \u5BCC\u5C71: "Toyama", \u6210\u90FD\u96D9\u6D41: "Chengdu Shuangliu", \u83EF\u76DB\u9813\u675C\u52D2\u65AF: "Washington Dulles" }, AIRLINES: { \u4E0A\u6D77: "Shanghai Airlines", \u4E2D\u83EF: "China Airlines", \u5168\u4E9E\u6D32: "AirAsia X", \u5168\u65E5\u7A7A: "ANA", \u5357\u65B9: "China Southern", \u53EF\u4F9D: "Aero K", \u53F0\u7063\u864E\u822A: "Tigerair Taiwan", \u5409\u7965: "Juneyao Air", \u56DB\u5DDD: "Sichuan Airlines", \u570B\u6CF0: "Cathay Pacific", \u570B\u822A: "Air China", \u571F\u8033\u5176: "Turkish Airlines", \u5927\u7063\u5340: "Greater Bay Airlines", \u5927\u97D3: "Korean Air", \u592A\u967D\u5BCC\u570B: "Sun PhuQuoc Airways", \u5BBF\u9727\u592A\u5E73\u6D0B: "Cebu Pacific", \u5C71\u6771: "Shandong Airlines", \u5EC8\u9580: "Xiamen Airlines", \u5FB7\u5A01: "T'way Air", \u6377\u661F\u65E5\u672C: "Jetstar Japan", \u65B0\u52A0\u5761: "Singapore Airlines", \u65E5\u672C: "Japan Airlines", \u65E5\u672C\u8D8A\u6D0B: "Japan Transocean Air", \u6613\u65AF\u9054: "Eastar Jet", \u661F\u5B87: "STARLUX", \u661F\u6085: "StarFlyer", \u6625\u79CB: "Spring Airlines", \u6771\u65B9: "China Eastern", \u6A02\u6843: "Peach", \u6C76\u840A\u7687\u5BB6: "Royal Brunei", \u6CF0\u4E9E\u6D32: "Thai AirAsia", \u6CF0\u570B: "Thai Airways", \u6CF0\u7345: "Thai Lion Air", "\u6CF0\u745E(\u5FB7\u5A01)": "T'way Air", \u6CF0\u8D8A\u6377: "Thai Vietjet", \u6D77\u5357: "Hainan Airlines", \u6DF1\u5733: "Shenzhen Airlines", \u6FB3\u9580: "Air Macau", \u6FDF\u5DDE: "Jeju Air", \u771F\u822A: "Jin Air", \u7ACB\u69AE: "UNI Air", \u7D10\u897F\u862D: "Air New Zealand", \u806F\u5408: "United Airlines", \u8377\u862D\u7687\u5BB6: "KLM", \u83EF\u4FE1: "Mandarin Airlines", \u83F2\u4E9E\u6D32: "Philippines AirAsia", \u83F2\u5F8B\u8CD3: "Philippine Airlines", \u83F2\u5F8B\u8CD3\u7687\u5BB6: "Royal Air Philippines", \u8D8A\u5357: "Vietnam Airlines", \u8D8A\u6377: "Vietjet", \u8D8A\u7AF9: "Bamboo Airways", \u9054\u7F8E: "Delta", \u9177\u822A: "Scoot", \u91DC\u5C71: "Air Busan", \u9577\u69AE: "EVA Air", \u9577\u9F8D: "Loong Air", \u963F\u63D0\u54C8\u5FB7: "Etihad", \u963F\u806F\u914B: "Emirates", \u97D3\u4E9E: "Asiana", \u9999\u6E2F: "Hong Kong Airlines", \u9999\u6E2F\u5FEB\u904B: "HK Express", \u99AC\u4E9E\u6D32: "AirAsia", \u99AC\u4F86\u897F\u4E9E: "Malaysia Airlines", \u99AC\u5370: "Batik Air Malaysia", \u7DEC\u7538: "Myanmar Airways", \u9996\u723E: "Air Seoul", \u5370\u5C3C\u4E9E\u6D32: "Indonesia AirAsia", \u5929\u6D25: "Tianjin Airlines", \u5CC7\u8FEA: "Batik Air", \u7F8E\u570B: "American Airlines", \u52A0\u62FF\u5927: "Air Canada", \u6CD5\u570B: "Air France", \u5FB7\u570B\u6F22\u838E: "Lufthansa", \u65B0\u52A0\u5761\u9177\u822A: "Scoot", \u5370\u5EA6: "Air India", \u4EE5\u8272\u5217: "El Al", \u5361\u9054: "Qatar Airways" } };
var ja2 = { AIRPORTS: { ALL: "\u3059\u3079\u3066\u306E\u7A7A\u6E2F", TPE: "\u6843\u5712", KHH: "\u9AD8\u96C4", TSA: "\u53F0\u5317\u677E\u5C71", RMQ: "\u53F0\u4E2D", HUN: "\u82B1\u84EE", TTT: "\u53F0\u6771", MZG: "\u6F8E\u6E56", TNN: "\u53F0\u5357", CYI: "\u5609\u7FA9", CMJ: "\u4E03\u7F8E", WOT: "\u671B\u5B89", KYD: "\u862D\u5DBC", GNI: "\u7DD1\u5CF6", KNH: "\u91D1\u9580", MFK: "\u99AC\u7956\u5317\u7AFF", PIF: "\u5C4F\u6771", HSZ: "\u65B0\u7AF9", LZN: "\u99AC\u7956\u5357\u7AFF", HCN: "\u6052\u6625" }, DESTS: { \u4E0A\u6D77\u6D66\u6771: "\u4E0A\u6D77\u6D66\u6771", \u4E0A\u6D77\u8679\u6A4B: "\u4E0A\u6D77\u8679\u6A4B", \u4E0B\u5730\u5CF6: "\u4E0B\u5730\u5CF6", \u4E9E\u5E87: "\u30B3\u30BF\u30AD\u30CA\u30D0\u30EB", \u4ED9\u53F0: "\u4ED9\u53F0", \u4F0A\u65AF\u5766\u5821: "\u30A4\u30B9\u30BF\u30F3\u30D6\u30FC\u30EB", \u4F11\u58EB\u9813: "\u30D2\u30E5\u30FC\u30B9\u30C8\u30F3", \u4F50\u8CC0: "\u4F50\u8CC0", \u502B\u6566\u5E0C\u65AF\u6D1B: "\u30ED\u30F3\u30C9\u30F3\u30FB\u30D2\u30FC\u30B9\u30ED\u30FC", \u514B\u62C9\u514B: "\u30AF\u30E9\u30FC\u30AF", \u51FD\u9928: "\u51FD\u9928", \u5317\u4E5D\u5DDE: "\u5317\u4E5D\u5DDE", \u5317\u4EAC: "\u5317\u4EAC", \u5357\u4EAC: "\u5357\u4EAC", \u5409\u9686\u5761: "\u30AF\u30A2\u30E9\u30EB\u30F3\u30D7\u30FC\u30EB", \u540D\u53E4\u5C4B: "\u540D\u53E4\u5C4B", \u58A8\u723E\u672C: "\u30E1\u30EB\u30DC\u30EB\u30F3", \u591A\u502B\u591A: "\u30C8\u30ED\u30F3\u30C8", \u5927\u5206: "\u5927\u5206", \u5927\u90B1: "\u5927\u90B1", \u5927\u962A: "\u5927\u962A", \u5967\u514B\u862D: "\u30AA\u30FC\u30AF\u30E9\u30F3\u30C9", \u5B89\u5927\u7565: "\u30AA\u30F3\u30BF\u30EA\u30AA\uFF08\u7C73\u56FD\uFF09", \u5BAE\u5D0E: "\u5BAE\u5D0E", \u5BBF\u9727: "\u30BB\u30D6", \u5BCC\u570B\u5CF6: "\u30D5\u30FC\u30B3\u30C3\u30AF", \u5BCC\u5C71: "\u5BCC\u5C71", \u5BE7\u6CE2: "\u5BE7\u6CE2", \u5C0F\u677E: "\u5C0F\u677E", \u5CA1\u5C71: "\u5CA1\u5C71", \u5CC7\u91CC\u5CF6: "\u30D0\u30EA", \u5CF4\u6E2F: "\u30C0\u30CA\u30F3", \u5DF4\u9ECE: "\u30D1\u30EA", \u5E03\u62C9\u683C: "\u30D7\u30E9\u30CF", \u5E03\u91CC\u65AF\u672C: "\u30D6\u30EA\u30B9\u30D9\u30F3", \u5E1B\u7409: "\u30D1\u30E9\u30AA", \u5EC8\u9580: "\u53A6\u9580", \u5EE3\u5CF6: "\u5E83\u5CF6", \u5EE3\u5DDE: "\u5E83\u5DDE", \u6155\u5C3C\u9ED1: "\u30DF\u30E5\u30F3\u30D8\u30F3", \u6210\u90FD\u5929\u5E9C: "\u6210\u90FD\u5929\u5E9C", \u6210\u90FD\u96D9\u6D41: "\u6210\u90FD\u53CC\u6D41", \u65B0\u52A0\u5761: "\u30B7\u30F3\u30AC\u30DD\u30FC\u30EB", \u65B0\u6F5F: "\u65B0\u6F5F", \u65ED\u5DDD: "\u65ED\u5DDD", \u666E\u5409: "\u30D7\u30FC\u30B1\u30C3\u30C8", \u66FC\u8C37\u5ECA\u66FC: "\u30D0\u30F3\u30B3\u30AF\u30FB\u30C9\u30F3\u30E0\u30A2\u30F3", \u66FC\u8C37\u8607\u51E1\u7D0D\u5E03: "\u30D0\u30F3\u30B3\u30AF\u30FB\u30B9\u30EF\u30F3\u30CA\u30D7\u30FC\u30E0", \u672D\u5E4C: "\u672D\u5E4C", \u675C\u62DC: "\u30C9\u30D0\u30A4", \u676D\u5DDE: "\u676D\u5DDE", \u6771\u4EAC\u6210\u7530: "\u6771\u4EAC\u30FB\u6210\u7530", \u6771\u4EAC\u7FBD\u7530: "\u6771\u4EAC\u30FB\u7FBD\u7530", \u677E\u5C71: "\u677E\u5C71\uFF08\u611B\u5A9B\uFF09", \u69AE\u5E02: "\u30F4\u30A3\u30F3", \u6A80\u9999\u5C71: "\u30DB\u30CE\u30EB\u30EB", \u6AB3\u57CE: "\u30DA\u30CA\u30F3", \u6B66\u6F22: "\u6B66\u6F22", \u6C76\u840A: "\u30D6\u30EB\u30CD\u30A4", \u6C96\u7E69: "\u6C96\u7E04", \u6CB3\u5167: "\u30CF\u30CE\u30A4", \u6CD5\u862D\u514B\u798F: "\u30D5\u30E9\u30F3\u30AF\u30D5\u30EB\u30C8", \u6D1B\u6749\u78EF: "\u30ED\u30B5\u30F3\u30BC\u30EB\u30B9", \u6DF1\u5733: "\u6DF1\u5733", \u6E05\u5DDE: "\u6E05\u5DDE", \u6E05\u9081: "\u30C1\u30A7\u30F3\u30DE\u30A4", \u6EAB\u54E5\u83EF: "\u30D0\u30F3\u30AF\u30FC\u30D0\u30FC", \u6FB3\u9580: "\u30DE\u30AB\u30AA", \u6FDF\u5DDE: "\u6E08\u5DDE", \u718A\u672C: "\u718A\u672C", \u77F3\u57A3\u5CF6: "\u77F3\u57A3\u5CF6", \u795E\u6236: "\u795E\u6238", \u798F\u5CA1: "\u798F\u5CA1", \u798F\u5CF6: "\u798F\u5CF6", \u798F\u5DDE: "\u798F\u5DDE", \u79CB\u7530: "\u79CB\u7530", \u7C73\u5B50: "\u7C73\u5B50", \u7C73\u862D: "\u30DF\u30E9\u30CE", \u7D10\u7D04: "\u30CB\u30E5\u30FC\u30E8\u30FC\u30AF", \u7DAD\u4E5F\u7D0D: "\u30A6\u30A3\u30FC\u30F3", \u7F85\u99AC: "\u30ED\u30FC\u30DE", \u80E1\u5FD7\u660E\u5E02: "\u30DB\u30FC\u30C1\u30DF\u30F3", \u820A\u91D1\u5C71: "\u30B5\u30F3\u30D5\u30E9\u30F3\u30B7\u30B9\u30B3", \u829D\u52A0\u54E5: "\u30B7\u30AB\u30B4", \u82B1\u5377: "\u82B1\u5DFB", \u82BD\u838A\u91D1\u862D: "\u30CB\u30E3\u30C1\u30E3\u30F3\uFF08\u30AB\u30E0\u30E9\u30F3\uFF09", \u8328\u57CE: "\u8328\u57CE", \u83EF\u76DB\u9813\u675C\u52D2\u65AF: "\u30EF\u30B7\u30F3\u30C8\u30F3\u30FB\u30C0\u30EC\u30B9", \u84EE\u59DC: "\u30C0\u30E9\u30C3\u30C8\uFF08\u30EA\u30A8\u30F3\u30AF\u30AA\u30F3\uFF09", \u8584\u8377\u5CF6: "\u30DC\u30DB\u30FC\u30EB", \u897F\u96C5\u5716: "\u30B7\u30A2\u30C8\u30EB", \u9054\u62C9\u65AF: "\u30C0\u30E9\u30B9", \u912D\u5DDE: "\u912D\u5DDE", \u91CD\u6176: "\u91CD\u6176", \u91D1\u908A: "\u30D7\u30CE\u30F3\u30DA\u30F3", \u91DC\u5C71: "\u91DC\u5C71", "\u9577\u7058\u5CF6(\u5361\u63D0\u514B\u862D)": "\u30DC\u30E9\u30AB\u30A4\uFF08\u30AB\u30C6\u30A3\u30AF\u30E9\u30F3\uFF09", \u95DC\u5CF6: "\u30B0\u30A2\u30E0", \u963F\u59C6\u65AF\u7279\u4E39: "\u30A2\u30E0\u30B9\u30C6\u30EB\u30C0\u30E0", \u963F\u5E03\u9054\u6BD4: "\u30A2\u30D6\u30C0\u30D3", \u96C5\u52A0\u9054: "\u30B8\u30E3\u30AB\u30EB\u30BF", \u96EA\u68A8: "\u30B7\u30C9\u30CB\u30FC", \u9752\u5CF6: "\u9752\u5CF6", \u9752\u68EE: "\u9752\u68EE", \u975C\u5CA1: "\u9759\u5CA1", \u9996\u723E\u4EC1\u5DDD: "\u30BD\u30A6\u30EB\u30FB\u4EC1\u5DDD", \u9996\u723E\u91D1\u6D66: "\u30BD\u30A6\u30EB\u30FB\u91D1\u6D66", \u9999\u6E2F: "\u9999\u6E2F", \u99AC\u5C3C\u62C9: "\u30DE\u30CB\u30E9", \u9AD8\u677E: "\u9AD8\u677E", \u9AD8\u77E5: "\u9AD8\u77E5", \u9CF3\u51F0\u57CE: "\u30D5\u30A7\u30CB\u30C3\u30AF\u30B9", \u9E7F\u5152\u5CF6: "\u9E7F\u5150\u5CF6", \u4EF0\u5149: "\u30E4\u30F3\u30B4\u30F3", \u5929\u6D25: "\u5929\u6D25", \u700B\u967D: "\u700B\u967D", \u5927\u9023: "\u5927\u9023", \u9577\u6C99: "\u9577\u6C99", \u897F\u5B89: "\u897F\u5B89", \u6606\u660E: "\u6606\u660E", \u5357\u660C: "\u5357\u660C", \u5408\u80A5: "\u5408\u80A5", \u6FDF\u5357: "\u6E08\u5357", \u7159\u53F0: "\u7159\u53F0", \u6EAB\u5DDE: "\u6E29\u5DDE", \u6CC9\u5DDE: "\u6CC9\u5DDE", \u7121\u932B: "\u7121\u932B", \u63DA\u5DDE: "\u63DA\u5DDE", \u5357\u5BE7: "\u5357\u5BE7", \u8CB4\u967D: "\u8CB4\u967D", \u6D77\u53E3: "\u6D77\u53E3", \u4E09\u4E9E: "\u4E09\u4E9C", \u54C8\u723E\u6FF1: "\u30CF\u30EB\u30D3\u30F3", \u77F3\u5BB6\u838A: "\u77F3\u5BB6\u8358", \u592A\u539F: "\u592A\u539F", \u862D\u5DDE: "\u862D\u5DDE", \u5E38\u5DDE: "\u5E38\u5DDE", \u90A3\u9738: "\u90A3\u8987", \u5BAE\u53E4\u5CF6: "\u5BAE\u53E4\u5CF6", \u5FB7\u91CC: "\u30C7\u30EA\u30FC", \u5B5F\u8CB7: "\u30E0\u30F3\u30D0\u30A4", \u80E1\u5FD7\u660E: "\u30DB\u30FC\u30C1\u30DF\u30F3", \u6D77\u9632: "\u30CF\u30A4\u30D5\u30A9\u30F3", \u91D1\u862D: "\u30AB\u30E0\u30E9\u30F3", \u66B9\u7C92: "\u30B7\u30A7\u30E0\u30EA\u30A2\u30C3\u30D7", \u66FC\u8C37: "\u30D0\u30F3\u30B3\u30AF", \u585E\u73ED: "\u30B5\u30A4\u30D1\u30F3", \u52A0\u5DDE\u5B89\u5927\u7565: "\u30AA\u30F3\u30BF\u30EA\u30AA\uFF08\u7C73\u56FD\uFF09", \u502B\u6566: "\u30ED\u30F3\u30C9\u30F3" }, AIRLINES: { \u4E0A\u6D77: "\u4E0A\u6D77\u822A\u7A7A", \u4E2D\u83EF: "\u30C1\u30E3\u30A4\u30CA\u30A8\u30A2\u30E9\u30A4\u30F3", \u5168\u4E9E\u6D32: "\u30A8\u30A2\u30A2\u30B8\u30A2X", \u5168\u65E5\u7A7A: "\u5168\u65E5\u7A7A\uFF08ANA\uFF09", \u5357\u65B9: "\u4E2D\u56FD\u5357\u65B9\u822A\u7A7A", \u53EF\u4F9D: "\u30A8\u30A2\u30EDK", \u53F0\u7063\u864E\u822A: "\u30BF\u30A4\u30AC\u30FC\u30A8\u30A2\u53F0\u6E7E", \u5409\u7965: "\u5409\u7965\u822A\u7A7A", \u56DB\u5DDD: "\u56DB\u5DDD\u822A\u7A7A", \u570B\u6CF0: "\u30AD\u30E3\u30BB\u30A4\u30D1\u30B7\u30D5\u30A3\u30C3\u30AF\u822A\u7A7A", \u570B\u822A: "\u4E2D\u56FD\u56FD\u969B\u822A\u7A7A", \u571F\u8033\u5176: "\u30BF\u30FC\u30AD\u30C3\u30B7\u30E5 \u30A8\u30A2\u30E9\u30A4\u30F3\u30BA", \u5927\u7063\u5340: "\u30B0\u30EC\u30FC\u30BF\u30FC\u30D9\u30A4\u822A\u7A7A", \u5927\u97D3: "\u5927\u97D3\u822A\u7A7A", \u592A\u967D\u5BCC\u570B: "\u30B5\u30F3\u30FB\u30D5\u30FC\u30B3\u30C3\u30AF\u822A\u7A7A", \u5BBF\u9727\u592A\u5E73\u6D0B: "\u30BB\u30D6\u30D1\u30B7\u30D5\u30A3\u30C3\u30AF\u822A\u7A7A", \u5C71\u6771: "\u5C71\u6771\u822A\u7A7A", \u5EC8\u9580: "\u53A6\u9580\u822A\u7A7A", \u5FB7\u5A01: "\u30C6\u30A3\u30FC\u30A6\u30A7\u30A4\u822A\u7A7A", \u6377\u661F\u65E5\u672C: "\u30B8\u30A7\u30C3\u30C8\u30B9\u30BF\u30FC\u30FB\u30B8\u30E3\u30D1\u30F3", \u65B0\u52A0\u5761: "\u30B7\u30F3\u30AC\u30DD\u30FC\u30EB\u822A\u7A7A", \u65E5\u672C: "\u65E5\u672C\u822A\u7A7A\uFF08JAL\uFF09", \u65E5\u672C\u8D8A\u6D0B: "\u65E5\u672C\u30C8\u30E9\u30F3\u30B9\u30AA\u30FC\u30B7\u30E3\u30F3\u822A\u7A7A", \u6613\u65AF\u9054: "\u30A4\u30FC\u30B9\u30BF\u30FC\u822A\u7A7A", \u661F\u5B87: "\u30B9\u30BF\u30FC\u30E9\u30C3\u30AF\u30B9\u822A\u7A7A", \u661F\u6085: "\u30B9\u30BF\u30FC\u30D5\u30E9\u30A4\u30E4\u30FC", \u6625\u79CB: "\u6625\u79CB\u822A\u7A7A", \u6771\u65B9: "\u4E2D\u56FD\u6771\u65B9\u822A\u7A7A", \u6A02\u6843: "\u30D4\u30FC\u30C1", \u6C76\u840A\u7687\u5BB6: "\u30ED\u30A4\u30E4\u30EB\u30D6\u30EB\u30CD\u30A4\u822A\u7A7A", \u6CF0\u4E9E\u6D32: "\u30BF\u30A4\u30FB\u30A8\u30A2\u30A2\u30B8\u30A2", \u6CF0\u570B: "\u30BF\u30A4\u56FD\u969B\u822A\u7A7A", \u6CF0\u7345: "\u30BF\u30A4\u30FB\u30E9\u30A4\u30AA\u30F3\u30FB\u30A8\u30A2", "\u6CF0\u745E(\u5FB7\u5A01)": "\u30C6\u30A3\u30FC\u30A6\u30A7\u30A4\u822A\u7A7A", \u6CF0\u8D8A\u6377: "\u30BF\u30A4\u30FB\u30D9\u30C8\u30B8\u30A7\u30C3\u30C8\u30A8\u30A2", \u6D77\u5357: "\u6D77\u5357\u822A\u7A7A", \u6DF1\u5733: "\u6DF1\u5733\u822A\u7A7A", \u6FB3\u9580: "\u30DE\u30AB\u30AA\u822A\u7A7A", \u6FDF\u5DDE: "\u30C1\u30A7\u30B8\u30E5\u822A\u7A7A", \u771F\u822A: "\u30B8\u30F3\u30A8\u30A2\u30FC", \u7ACB\u69AE: "\u30E6\u30CB\u30FC\u822A\u7A7A", \u7D10\u897F\u862D: "\u30CB\u30E5\u30FC\u30B8\u30FC\u30E9\u30F3\u30C9\u822A\u7A7A", \u806F\u5408: "\u30E6\u30CA\u30A4\u30C6\u30C3\u30C9\u822A\u7A7A", \u8377\u862D\u7687\u5BB6: "KLM\u30AA\u30E9\u30F3\u30C0\u822A\u7A7A", \u83EF\u4FE1: "\u30DE\u30F3\u30C0\u30EA\u30F3\u822A\u7A7A", \u83F2\u4E9E\u6D32: "\u30D5\u30A3\u30EA\u30D4\u30F3\u30FB\u30A8\u30A2\u30A2\u30B8\u30A2", \u83F2\u5F8B\u8CD3: "\u30D5\u30A3\u30EA\u30D4\u30F3\u822A\u7A7A", \u83F2\u5F8B\u8CD3\u7687\u5BB6: "\u30ED\u30A4\u30E4\u30EB\u30A8\u30A2\u30D5\u30A3\u30EA\u30D4\u30F3", \u8D8A\u5357: "\u30D9\u30C8\u30CA\u30E0\u822A\u7A7A", \u8D8A\u6377: "\u30D9\u30C8\u30B8\u30A7\u30C3\u30C8\u30A8\u30A2", \u8D8A\u7AF9: "\u30D0\u30F3\u30D6\u30FC\u30FB\u30A8\u30A2\u30A6\u30A7\u30A4\u30BA", \u9054\u7F8E: "\u30C7\u30EB\u30BF\u822A\u7A7A", \u9177\u822A: "\u30B9\u30AF\u30FC\u30C8", \u91DC\u5C71: "\u30A8\u30A2\u30D7\u30B5\u30F3", \u9577\u69AE: "\u30A8\u30D0\u30FC\u822A\u7A7A", \u9577\u9F8D: "\u9577\u7ADC\u822A\u7A7A", \u963F\u63D0\u54C8\u5FB7: "\u30A8\u30C6\u30A3\u30CF\u30C9\u822A\u7A7A", \u963F\u806F\u914B: "\u30A8\u30DF\u30EC\u30FC\u30C4\u822A\u7A7A", \u97D3\u4E9E: "\u30A2\u30B7\u30A2\u30CA\u822A\u7A7A", \u9999\u6E2F: "\u9999\u6E2F\u822A\u7A7A", \u9999\u6E2F\u5FEB\u904B: "\u9999\u6E2F\u30A8\u30AF\u30B9\u30D7\u30EC\u30B9", \u99AC\u4E9E\u6D32: "\u30A8\u30A2\u30A2\u30B8\u30A2", \u99AC\u4F86\u897F\u4E9E: "\u30DE\u30EC\u30FC\u30B7\u30A2\u822A\u7A7A", \u99AC\u5370: "\u30D0\u30C6\u30A3\u30C3\u30AF\u30FB\u30A8\u30A2\u30FB\u30DE\u30EC\u30FC\u30B7\u30A2", \u7DEC\u7538: "\u30DF\u30E3\u30F3\u30DE\u30FC\u30FB\u30A8\u30A2\u30A6\u30A7\u30A4\u30BA", \u9996\u723E: "\u30A8\u30A2\u30BD\u30A6\u30EB", \u5370\u5C3C\u4E9E\u6D32: "\u30A4\u30F3\u30C9\u30CD\u30B7\u30A2\u30FB\u30A8\u30A2\u30A2\u30B8\u30A2", \u5929\u6D25: "\u5929\u6D25\u822A\u7A7A", \u5CC7\u8FEA: "\u30D0\u30C6\u30A3\u30C3\u30AF\u30FB\u30A8\u30A2", \u7F8E\u570B: "\u30A2\u30E1\u30EA\u30AB\u30F3\u822A\u7A7A", \u52A0\u62FF\u5927: "\u30A8\u30A2\u30FB\u30AB\u30CA\u30C0", \u6CD5\u570B: "\u30A8\u30FC\u30EB\u30D5\u30E9\u30F3\u30B9\u822A\u7A7A", \u5FB7\u570B\u6F22\u838E: "\u30EB\u30D5\u30C8\u30CF\u30F3\u30B6 \u30C9\u30A4\u30C4\u822A\u7A7A", \u65B0\u52A0\u5761\u9177\u822A: "\u30B9\u30AF\u30FC\u30C8", \u5370\u5EA6: "\u30A8\u30A2\u30FB\u30A4\u30F3\u30C7\u30A3\u30A2", \u4EE5\u8272\u5217: "\u30A8\u30EB\u30FB\u30A2\u30EB\u822A\u7A7A", \u5361\u9054: "\u30AB\u30BF\u30FC\u30EB\u822A\u7A7A" }, PLACES: { \u4E2D\u570B\u5927\u9678: "\u4E2D\u56FD\u5927\u9678", \u4E2D\u6771: "\u4E2D\u6771", \u4FC4\u7F85\u65AF: "\u30ED\u30B7\u30A2", \u52A0\u62FF\u5927: "\u30AB\u30CA\u30C0", \u5357\u975E: "\u5357\u30A2\u30D5\u30EA\u30AB", \u5370\u5C3C: "\u30A4\u30F3\u30C9\u30CD\u30B7\u30A2", \u5370\u5EA6: "\u30A4\u30F3\u30C9", \u571F\u8033\u5176: "\u30C8\u30EB\u30B3", \u58A8\u897F\u54E5: "\u30E1\u30AD\u30B7\u30B3", \u5967\u5730\u5229: "\u30AA\u30FC\u30B9\u30C8\u30EA\u30A2", \u5DF4\u897F: "\u30D6\u30E9\u30B8\u30EB", \u5E0C\u81D8: "\u30AE\u30EA\u30B7\u30E3", \u5E1B\u7409: "\u30D1\u30E9\u30AA", \u5FB7\u570B: "\u30C9\u30A4\u30C4", \u65B0\u52A0\u5761: "\u30B7\u30F3\u30AC\u30DD\u30FC\u30EB", \u65E5\u672C: "\u65E5\u672C", \u67EC\u57D4\u5BE8: "\u30AB\u30F3\u30DC\u30B8\u30A2", \u6BD4\u5229\u6642: "\u30D9\u30EB\u30AE\u30FC", \u6C76\u840A: "\u30D6\u30EB\u30CD\u30A4", \u6CD5\u570B: "\u30D5\u30E9\u30F3\u30B9", \u6CF0\u570B: "\u30BF\u30A4", \u6FB3\u6D32: "\u30AA\u30FC\u30B9\u30C8\u30E9\u30EA\u30A2", \u6FB3\u9580: "\u30DE\u30AB\u30AA", \u745E\u5178: "\u30B9\u30A6\u30A7\u30FC\u30C7\u30F3", \u745E\u58EB: "\u30B9\u30A4\u30B9", \u7D10\u897F\u862D: "\u30CB\u30E5\u30FC\u30B8\u30FC\u30E9\u30F3\u30C9", \u7DEC\u7538: "\u30DF\u30E3\u30F3\u30DE\u30FC", \u7F8E\u570B: "\u7C73\u56FD", \u7FA9\u5927\u5229: "\u30A4\u30BF\u30EA\u30A2", \u82F1\u570B: "\u82F1\u56FD", \u8377\u862D: "\u30AA\u30E9\u30F3\u30C0", \u83F2\u5F8B\u8CD3: "\u30D5\u30A3\u30EA\u30D4\u30F3", \u897F\u73ED\u7259: "\u30B9\u30DA\u30A4\u30F3", \u8D8A\u5357: "\u30D9\u30C8\u30CA\u30E0", \u963F\u806F: "\u30A2\u30E9\u30D6\u9996\u9577\u56FD\u9023\u90A6", \u963F\u6839\u5EF7: "\u30A2\u30EB\u30BC\u30F3\u30C1\u30F3", \u97D3\u570B: "\u97D3\u56FD", \u9999\u6E2F: "\u9999\u6E2F", \u6E2F\u6FB3: "\u9999\u6E2F\u30FB\u30DE\u30AB\u30AA", \u99AC\u4F86\u897F\u4E9E: "\u30DE\u30EC\u30FC\u30B7\u30A2" }, PURPOSE: { \u696D\u52D9: "\u30D3\u30B8\u30CD\u30B9", \u89C0\u5149: "\u89B3\u5149", \u63A2\u89AA: "\u89AA\u65CF\u8A2A\u554F", \u6703\u8B70: "\u4F1A\u8B70", \u6C42\u5B78: "\u7559\u5B66", \u5C55\u89BD: "\u5C55\u793A\u4F1A", \u91AB\u7642: "\u533B\u7642", \u5176\u4ED6: "\u305D\u306E\u4ED6" }, PORT: { \u98DB\u6A5F\u6843\u5712: "\u6843\u5712\u7A7A\u6E2F", \u98DB\u6A5F\u9AD8\u96C4: "\u9AD8\u96C4\u7A7A\u6E2F", \u98DB\u6A5F\u677E\u5C71: "\u677E\u5C71\u7A7A\u6E2F", \u98DB\u6A5F\u81FA\u4E2D: "\u53F0\u4E2D\u7A7A\u6E2F", \u8F2A\u8239\u5C0F\u8A08: "\u8239\u8236", \u98DB\u6A5F\u5176\u4ED6: "\u305D\u306E\u4ED6\u306E\u7A7A\u6E2F" } };
var ko2 = { AIRPORTS: { ALL: "\uC804\uCCB4 \uACF5\uD56D", TPE: "\uD0C0\uC624\uC704\uC548", KHH: "\uAC00\uC624\uC29D", TSA: "\uD0C0\uC774\uBCA0\uC774 \uC479\uC0B0", RMQ: "\uD0C0\uC774\uC911", HUN: "\uD654\uB844", TTT: "\uD0C0\uC774\uB465", MZG: "\uD391\uD6C4", TNN: "\uD0C0\uC774\uB09C", CYI: "\uC790\uC774", CMJ: "\uCE58\uBA54\uC774", WOT: "\uC655\uC548", KYD: "\uB780\uC704", GNI: "\uB93C\uB2E4\uC624", KNH: "\uC9C4\uBA3C", MFK: "\uB9C8\uCB48 \uBCA0\uC774\uAC04", PIF: "\uD551\uB465", HSZ: "\uC2E0\uC8FC", LZN: "\uB9C8\uCB48 \uB09C\uAC04", HCN: "\uD5DD\uCD98" }, DESTS: { \u4E0A\u6D77\u6D66\u6771: "\uC0C1\uD558\uC774 \uD478\uB465", \u4E0A\u6D77\u8679\u6A4B: "\uC0C1\uD558\uC774 \uD6D9\uCC28\uC624", \u4E0B\u5730\u5CF6: "\uC2DC\uBAA8\uC9C0\uC2DC\uB9C8", \u4E9E\u5E87: "\uCF54\uD0C0\uD0A4\uB098\uBC1C\uB8E8", \u4ED9\u53F0: "\uC13C\uB2E4\uC774", \u4F0A\u65AF\u5766\u5821: "\uC774\uC2A4\uD0C4\uBD88", \u4F11\u58EB\u9813: "\uD734\uC2A4\uD134", \u4F50\u8CC0: "\uC0AC\uAC00", \u502B\u6566\u5E0C\u65AF\u6D1B: "\uB7F0\uB358 \uD788\uC2A4\uB85C", \u514B\u62C9\u514B: "\uD074\uB77C\uD06C", \u51FD\u9928: "\uD558\uCF54\uB2E4\uD14C", \u5317\u4E5D\u5DDE: "\uAE30\uD0C0\uD050\uC288", \u5317\u4EAC: "\uBCA0\uC774\uC9D5", \u5357\u4EAC: "\uB09C\uC9D5", \u5409\u9686\u5761: "\uCFE0\uC54C\uB77C\uB8F8\uD478\uB974", \u540D\u53E4\u5C4B: "\uB098\uACE0\uC57C", \u58A8\u723E\u672C: "\uBA5C\uBC84\uB978", \u591A\u502B\u591A: "\uD1A0\uB860\uD1A0", \u5927\u5206: "\uC624\uC774\uD0C0", \u5927\u90B1: "\uB300\uAD6C", \u5927\u962A: "\uC624\uC0AC\uCE74", \u5967\u514B\u862D: "\uC624\uD074\uB79C\uB4DC", \u5B89\u5927\u7565: "\uC628\uD0C0\uB9AC\uC624(\uBBF8\uAD6D)", \u5BAE\u5D0E: "\uBBF8\uC57C\uC790\uD0A4", \u5BBF\u9727: "\uC138\uBD80", \u5BCC\u570B\u5CF6: "\uD478\uAFB8\uC625", \u5BCC\u5C71: "\uB3C4\uC57C\uB9C8", \u5BE7\u6CE2: "\uB2DD\uBCF4", \u5C0F\u677E: "\uACE0\uB9C8\uC4F0", \u5CA1\u5C71: "\uC624\uCE74\uC57C\uB9C8", \u5CC7\u91CC\u5CF6: "\uBC1C\uB9AC", \u5CF4\u6E2F: "\uB2E4\uB0AD", \u5DF4\u9ECE: "\uD30C\uB9AC", \u5E03\u62C9\u683C: "\uD504\uB77C\uD558", \u5E03\u91CC\u65AF\u672C: "\uBE0C\uB9AC\uC988\uBC88", \u5E1B\u7409: "\uD314\uB77C\uC6B0", \u5EC8\u9580: "\uC0E4\uBA3C", \u5EE3\u5CF6: "\uD788\uB85C\uC2DC\uB9C8", \u5EE3\u5DDE: "\uAD11\uC800\uC6B0", \u6155\u5C3C\u9ED1: "\uBB8C\uD5E8", \u6210\u90FD\u5929\u5E9C: "\uCCAD\uB450 \uD188\uD478", \u6210\u90FD\u96D9\u6D41: "\uCCAD\uB450 \uC1BD\uB958", \u65B0\u52A0\u5761: "\uC2F1\uAC00\uD3EC\uB974", \u65B0\u6F5F: "\uB2C8\uAC00\uD0C0", \u65ED\u5DDD: "\uC544\uC0AC\uD788\uCE74\uC640", \u666E\u5409: "\uD478\uAEEB", \u66FC\u8C37\u5ECA\u66FC: "\uBC29\uCF55 \uB3C8\uBBC0\uC559", \u66FC\u8C37\u8607\u51E1\u7D0D\u5E03: "\uBC29\uCF55 \uC218\uC644\uB098\uD488", \u672D\u5E4C: "\uC0BF\uD3EC\uB85C", \u675C\u62DC: "\uB450\uBC14\uC774", \u676D\u5DDE: "\uD56D\uC800\uC6B0", \u6771\u4EAC\u6210\u7530: "\uB3C4\uCFC4 \uB098\uB9AC\uD0C0", \u6771\u4EAC\u7FBD\u7530: "\uB3C4\uCFC4 \uD558\uB124\uB2E4", \u677E\u5C71: "\uB9C8\uC4F0\uC57C\uB9C8(\uC5D0\uD788\uBA54)", \u69AE\u5E02: "\uBE48", \u6A80\u9999\u5C71: "\uD638\uB180\uB8F0\uB8E8", \u6AB3\u57CE: "\uD398\uB0AD", \u6B66\u6F22: "\uC6B0\uD55C", \u6C76\u840A: "\uBE0C\uB8E8\uB098\uC774", \u6C96\u7E69: "\uC624\uD0A4\uB098\uC640", \u6CB3\u5167: "\uD558\uB178\uC774", \u6CD5\u862D\u514B\u798F: "\uD504\uB791\uD06C\uD478\uB974\uD2B8", \u6D1B\u6749\u78EF: "\uB85C\uC2A4\uC564\uC824\uB808\uC2A4", \u6DF1\u5733: "\uC120\uC804", \u6E05\u5DDE: "\uCCAD\uC8FC", \u6E05\u9081: "\uCE58\uC559\uB9C8\uC774", \u6EAB\u54E5\u83EF: "\uBC34\uCFE0\uBC84", \u6FB3\u9580: "\uB9C8\uCE74\uC624", \u6FDF\u5DDE: "\uC81C\uC8FC", \u718A\u672C: "\uAD6C\uB9C8\uBAA8\uD1A0", \u77F3\u57A3\u5CF6: "\uC774\uC2DC\uAC00\uD0A4\uC9C0\uB9C8", \u795E\u6236: "\uACE0\uBCA0", \u798F\u5CA1: "\uD6C4\uCFE0\uC624\uCE74", \u798F\u5CF6: "\uD6C4\uCFE0\uC2DC\uB9C8", \u798F\u5DDE: "\uD478\uC800\uC6B0", \u79CB\u7530: "\uC544\uD0A4\uD0C0", \u7C73\u5B50: "\uC694\uB098\uACE0", \u7C73\u862D: "\uBC00\uB77C\uB178", \u7D10\u7D04: "\uB274\uC695", \u7DAD\u4E5F\u7D0D: "\uBE48(\uC624\uC2A4\uD2B8\uB9AC\uC544)", \u7F85\u99AC: "\uB85C\uB9C8", \u80E1\u5FD7\u660E\u5E02: "\uD638\uCC0C\uBBFC", \u820A\u91D1\u5C71: "\uC0CC\uD504\uB780\uC2DC\uC2A4\uCF54", \u829D\u52A0\u54E5: "\uC2DC\uCE74\uACE0", \u82B1\u5377: "\uD558\uB098\uB9C8\uD0A4", \u82BD\u838A\u91D1\u862D: "\uB098\uD2B8\uB791(\uAE5C\uB780)", \u8328\u57CE: "\uC774\uBC14\uB77C\uD0A4", \u83EF\u76DB\u9813\u675C\u52D2\u65AF: "\uC6CC\uC2F1\uD134 \uB35C\uB808\uC2A4", \u84EE\u59DC: "\uB2EC\uB78F(\uB9AC\uC5D4\uD06C\uC5C9)", \u8584\u8377\u5CF6: "\uBCF4\uD640", \u897F\u96C5\u5716: "\uC2DC\uC560\uD2C0", \u9054\u62C9\u65AF: "\uB308\uB7EC\uC2A4", \u912D\u5DDE: "\uC815\uC800\uC6B0", \u91CD\u6176: "\uCDA9\uCE6D", \u91D1\u908A: "\uD504\uB188\uD39C", \u91DC\u5C71: "\uBD80\uC0B0", "\u9577\u7058\u5CF6(\u5361\u63D0\u514B\u862D)": "\uBCF4\uB77C\uCE74\uC774(\uCE74\uD2F0\uD074\uB780)", \u95DC\u5CF6: "\uAD0C", \u963F\u59C6\u65AF\u7279\u4E39: "\uC554\uC2A4\uD14C\uB974\uB2F4", \u963F\u5E03\u9054\u6BD4: "\uC544\uBD80\uB2E4\uBE44", \u96C5\u52A0\u9054: "\uC790\uCE74\uB974\uD0C0", \u96EA\u68A8: "\uC2DC\uB4DC\uB2C8", \u9752\u5CF6: "\uCE6D\uB2E4\uC624", \u9752\u68EE: "\uC544\uC624\uBAA8\uB9AC", \u975C\u5CA1: "\uC2DC\uC988\uC624\uCE74", \u9996\u723E\u4EC1\u5DDD: "\uC11C\uC6B8 \uC778\uCC9C", \u9996\u723E\u91D1\u6D66: "\uC11C\uC6B8 \uAE40\uD3EC", \u9999\u6E2F: "\uD64D\uCF69", \u99AC\u5C3C\u62C9: "\uB9C8\uB2D0\uB77C", \u9AD8\u677E: "\uB2E4\uCE74\uB9C8\uC4F0", \u9AD8\u77E5: "\uACE0\uCE58", \u9CF3\u51F0\u57CE: "\uD53C\uB2C9\uC2A4", \u9E7F\u5152\u5CF6: "\uAC00\uACE0\uC2DC\uB9C8", \u4EF0\u5149: "\uC591\uACE4", \u5929\u6D25: "\uD188\uC9C4", \u700B\u967D: "\uC120\uC591", \u5927\u9023: "\uB2E4\uB844", \u9577\u6C99: "\uCC3D\uC0AC", \u897F\u5B89: "\uC2DC\uC548", \u6606\u660E: "\uCFE4\uBC0D", \u5357\u660C: "\uB09C\uCC3D", \u5408\u80A5: "\uD5C8\uD398\uC774", \u6FDF\u5357: "\uC9C0\uB09C", \u7159\u53F0: "\uC60C\uD0C0\uC774", \u6EAB\u5DDE: "\uC6D0\uC800\uC6B0", \u6CC9\u5DDE: "\uCDE8\uC548\uC800\uC6B0", \u7121\u932B: "\uC6B0\uC2DC", \u63DA\u5DDE: "\uC591\uC800\uC6B0", \u5357\u5BE7: "\uB09C\uB2DD", \u8CB4\u967D: "\uAD6C\uC774\uC591", \u6D77\u53E3: "\uD558\uC774\uCEE4\uC6B0", \u4E09\u4E9E: "\uC2FC\uC57C", \u54C8\u723E\u6FF1: "\uD558\uC5BC\uBE48", \u77F3\u5BB6\u838A: "\uC2A4\uC790\uC8A1", \u592A\u539F: "\uD0C0\uC774\uC704\uC548", \u862D\u5DDE: "\uB780\uC800\uC6B0", \u5E38\u5DDE: "\uCC3D\uC800\uC6B0", \u90A3\u9738: "\uB098\uD558", \u5BAE\u53E4\u5CF6: "\uBBF8\uC57C\uCF54\uC9C0\uB9C8", \u5FB7\u91CC: "\uB378\uB9AC", \u5B5F\u8CB7: "\uBB44\uBC14\uC774", \u80E1\u5FD7\u660E: "\uD638\uCC0C\uBBFC", \u6D77\u9632: "\uD558\uC774\uD401", \u91D1\u862D: "\uAE5C\uB780", \u66B9\u7C92: "\uC2DC\uC5E0\uB808\uC544\uD504", \u66FC\u8C37: "\uBC29\uCF55", \u585E\u73ED: "\uC0AC\uC774\uD310", \u52A0\u5DDE\u5B89\u5927\u7565: "\uC628\uD0C0\uB9AC\uC624(\uBBF8\uAD6D)", \u502B\u6566: "\uB7F0\uB358" }, AIRLINES: { \u4E0A\u6D77: "\uC0C1\uD558\uC774\uD56D\uACF5", \u4E2D\u83EF: "\uC911\uD654\uD56D\uACF5", \u5168\u4E9E\u6D32: "\uC5D0\uC5B4\uC544\uC2DC\uC544 X", \u5168\u65E5\u7A7A: "\uC804\uC77C\uBCF8\uACF5\uC218(ANA)", \u5357\u65B9: "\uC911\uAD6D\uB0A8\uBC29\uD56D\uACF5", \u53EF\u4F9D: "\uC5D0\uC5B4\uB85C\uCF00\uC774", \u53F0\u7063\u864E\u822A: "\uD0C0\uC774\uAC70\uC5D0\uC5B4 \uD0C0\uC774\uC644", \u5409\u7965: "\uAE38\uC0C1\uD56D\uACF5", \u56DB\u5DDD: "\uC4F0\uCD28\uD56D\uACF5", \u570B\u6CF0: "\uCE90\uC138\uC774\uD37C\uC2DC\uD53D", \u570B\u822A: "\uC911\uAD6D\uAD6D\uC81C\uD56D\uACF5", \u571F\u8033\u5176: "\uD130\uD0A4\uD56D\uACF5", \u5927\u7063\u5340: "\uADF8\uB808\uC774\uD130\uBCA0\uC774\uD56D\uACF5", \u5927\u97D3: "\uB300\uD55C\uD56D\uACF5", \u592A\u967D\u5BCC\u570B: "\uC120\uD478\uAFB8\uC625\uD56D\uACF5", \u5BBF\u9727\u592A\u5E73\u6D0B: "\uC138\uBD80\uD37C\uC2DC\uD53D", \u5C71\u6771: "\uC0B0\uB465\uD56D\uACF5", \u5EC8\u9580: "\uC0E4\uBA3C\uD56D\uACF5", \u5FB7\u5A01: "\uD2F0\uC6E8\uC774\uD56D\uACF5", \u6377\u661F\u65E5\u672C: "\uC82F\uC2A4\uD0C0 \uC7AC\uD32C", \u65B0\u52A0\u5761: "\uC2F1\uAC00\uD3EC\uB974\uD56D\uACF5", \u65E5\u672C: "\uC77C\uBCF8\uD56D\uACF5(JAL)", \u65E5\u672C\u8D8A\u6D0B: "\uC77C\uBCF8\uD2B8\uB79C\uC2A4\uC624\uC158\uD56D\uACF5", \u6613\u65AF\u9054: "\uC774\uC2A4\uD0C0\uD56D\uACF5", \u661F\u5B87: "\uC2A4\uD0C0\uB7ED\uC2A4\uD56D\uACF5", \u661F\u6085: "\uC2A4\uD0C0\uD50C\uB77C\uC774\uC5B4", \u6625\u79CB: "\uCD98\uCD94\uD56D\uACF5", \u6771\u65B9: "\uC911\uAD6D\uB3D9\uBC29\uD56D\uACF5", \u6A02\u6843: "\uD53C\uCE58\uD56D\uACF5", \u6C76\u840A\u7687\u5BB6: "\uB85C\uC5F4\uBE0C\uB8E8\uB098\uC774\uD56D\uACF5", \u6CF0\u4E9E\u6D32: "\uD0C0\uC774 \uC5D0\uC5B4\uC544\uC2DC\uC544", \u6CF0\u570B: "\uD0C0\uC774\uD56D\uACF5", \u6CF0\u7345: "\uD0C0\uC774 \uB77C\uC774\uC628\uC5D0\uC5B4", "\u6CF0\u745E(\u5FB7\u5A01)": "\uD2F0\uC6E8\uC774\uD56D\uACF5", \u6CF0\u8D8A\u6377: "\uD0C0\uC774 \uBE44\uC5E3\uC82F\uD56D\uACF5", \u6D77\u5357: "\uD558\uC774\uB09C\uD56D\uACF5", \u6DF1\u5733: "\uC120\uC804\uD56D\uACF5", \u6FB3\u9580: "\uB9C8\uCE74\uC624\uD56D\uACF5", \u6FDF\u5DDE: "\uC81C\uC8FC\uD56D\uACF5", \u771F\u822A: "\uC9C4\uC5D0\uC5B4", \u7ACB\u69AE: "\uC720\uB2C8\uD56D\uACF5", \u7D10\u897F\u862D: "\uC5D0\uC5B4\uB274\uC9C8\uB79C\uB4DC", \u806F\u5408: "\uC720\uB098\uC774\uD2F0\uB4DC\uD56D\uACF5", \u8377\u862D\u7687\u5BB6: "KLM \uB124\uB35C\uB780\uB4DC\uD56D\uACF5", \u83EF\u4FE1: "\uB9CC\uB2E4\uB9B0\uD56D\uACF5", \u83F2\u4E9E\u6D32: "\uD544\uB9AC\uD540 \uC5D0\uC5B4\uC544\uC2DC\uC544", \u83F2\u5F8B\u8CD3: "\uD544\uB9AC\uD540\uD56D\uACF5", \u83F2\u5F8B\u8CD3\u7687\u5BB6: "\uB85C\uC5F4\uC5D0\uC5B4 \uD544\uB9AC\uD540", \u8D8A\u5357: "\uBCA0\uD2B8\uB0A8\uD56D\uACF5", \u8D8A\u6377: "\uBE44\uC5E3\uC82F\uD56D\uACF5", \u8D8A\u7AF9: "\uBC40\uBD80\uD56D\uACF5", \u9054\u7F8E: "\uB378\uD0C0\uD56D\uACF5", \u9177\u822A: "\uC2A4\uCFE0\uD2B8", \u91DC\u5C71: "\uC5D0\uC5B4\uBD80\uC0B0", \u9577\u69AE: "\uC5D0\uBC14\uD56D\uACF5", \u9577\u9F8D: "\uCC3D\uB8FD\uD56D\uACF5", \u963F\u63D0\u54C8\u5FB7: "\uC5D0\uD2F0\uD558\uB4DC\uD56D\uACF5", \u963F\u806F\u914B: "\uC5D0\uBBF8\uB808\uC774\uD2B8\uD56D\uACF5", \u97D3\u4E9E: "\uC544\uC2DC\uC544\uB098\uD56D\uACF5", \u9999\u6E2F: "\uD64D\uCF69\uD56D\uACF5", \u9999\u6E2F\u5FEB\u904B: "\uD64D\uCF69\uC775\uC2A4\uD504\uB808\uC2A4", \u99AC\u4E9E\u6D32: "\uC5D0\uC5B4\uC544\uC2DC\uC544", \u99AC\u4F86\u897F\u4E9E: "\uB9D0\uB808\uC774\uC2DC\uC544\uD56D\uACF5", \u99AC\u5370: "\uBC14\uD2F1\uC5D0\uC5B4 \uB9D0\uB808\uC774\uC2DC\uC544", \u7DEC\u7538: "\uBBF8\uC580\uB9C8\uAD6D\uC81C\uD56D\uACF5", \u9996\u723E: "\uC5D0\uC5B4\uC11C\uC6B8", \u5370\u5C3C\u4E9E\u6D32: "\uC778\uB3C4\uB124\uC2DC\uC544 \uC5D0\uC5B4\uC544\uC2DC\uC544", \u5929\u6D25: "\uD188\uC9C4\uD56D\uACF5", \u5CC7\u8FEA: "\uBC14\uD2F1\uC5D0\uC5B4", \u7F8E\u570B: "\uC544\uBA54\uB9AC\uCE78\uD56D\uACF5", \u52A0\u62FF\u5927: "\uC5D0\uC5B4\uCE90\uB098\uB2E4", \u6CD5\u570B: "\uC5D0\uC5B4\uD504\uB791\uC2A4", \u5FB7\u570B\u6F22\u838E: "\uB8E8\uD504\uD2B8\uD55C\uC790", \u65B0\u52A0\u5761\u9177\u822A: "\uC2A4\uCFE0\uD2B8", \u5370\u5EA6: "\uC5D0\uC5B4\uC778\uB514\uC544", \u4EE5\u8272\u5217: "\uC5D8\uC54C \uC774\uC2A4\uB77C\uC5D8\uD56D\uACF5", \u5361\u9054: "\uCE74\uD0C0\uB974\uD56D\uACF5" }, PLACES: { \u4E2D\u570B\u5927\u9678: "\uC911\uAD6D \uBCF8\uD1A0", \u4E2D\u6771: "\uC911\uB3D9", \u4FC4\u7F85\u65AF: "\uB7EC\uC2DC\uC544", \u52A0\u62FF\u5927: "\uCE90\uB098\uB2E4", \u5357\u975E: "\uB0A8\uC544\uD504\uB9AC\uCE74\uACF5\uD654\uAD6D", \u5370\u5C3C: "\uC778\uB3C4\uB124\uC2DC\uC544", \u5370\u5EA6: "\uC778\uB3C4", \u571F\u8033\u5176: "\uD280\uB974\uD0A4\uC608", \u58A8\u897F\u54E5: "\uBA55\uC2DC\uCF54", \u5967\u5730\u5229: "\uC624\uC2A4\uD2B8\uB9AC\uC544", \u5DF4\u897F: "\uBE0C\uB77C\uC9C8", \u5E0C\u81D8: "\uADF8\uB9AC\uC2A4", \u5E1B\u7409: "\uD314\uB77C\uC6B0", \u5FB7\u570B: "\uB3C5\uC77C", \u65B0\u52A0\u5761: "\uC2F1\uAC00\uD3EC\uB974", \u65E5\u672C: "\uC77C\uBCF8", \u67EC\u57D4\u5BE8: "\uCE84\uBCF4\uB514\uC544", \u6BD4\u5229\u6642: "\uBCA8\uAE30\uC5D0", \u6C76\u840A: "\uBE0C\uB8E8\uB098\uC774", \u6CD5\u570B: "\uD504\uB791\uC2A4", \u6CF0\u570B: "\uD0DC\uAD6D", \u6FB3\u6D32: "\uD638\uC8FC", \u6FB3\u9580: "\uB9C8\uCE74\uC624", \u745E\u5178: "\uC2A4\uC6E8\uB374", \u745E\u58EB: "\uC2A4\uC704\uC2A4", \u7D10\u897F\u862D: "\uB274\uC9C8\uB79C\uB4DC", \u7DEC\u7538: "\uBBF8\uC580\uB9C8", \u7F8E\u570B: "\uBBF8\uAD6D", \u7FA9\u5927\u5229: "\uC774\uD0C8\uB9AC\uC544", \u82F1\u570B: "\uC601\uAD6D", \u8377\u862D: "\uB124\uB35C\uB780\uB4DC", \u83F2\u5F8B\u8CD3: "\uD544\uB9AC\uD540", \u897F\u73ED\u7259: "\uC2A4\uD398\uC778", \u8D8A\u5357: "\uBCA0\uD2B8\uB0A8", \u963F\u806F: "\uC544\uB78D\uC5D0\uBBF8\uB9AC\uD2B8", \u963F\u6839\u5EF7: "\uC544\uB974\uD5E8\uD2F0\uB098", \u97D3\u570B: "\uD55C\uAD6D", \u9999\u6E2F: "\uD64D\uCF69", \u6E2F\u6FB3: "\uD64D\uCF69\xB7\uB9C8\uCE74\uC624", \u99AC\u4F86\u897F\u4E9E: "\uB9D0\uB808\uC774\uC2DC\uC544" }, PURPOSE: { \u696D\u52D9: "\uBE44\uC988\uB2C8\uC2A4", \u89C0\u5149: "\uAD00\uAD11", \u63A2\u89AA: "\uCE5C\uC9C0 \uBC29\uBB38", \u6703\u8B70: "\uD68C\uC758", \u6C42\u5B78: "\uC720\uD559", \u5C55\u89BD: "\uC804\uC2DC\uD68C", \u91AB\u7642: "\uC758\uB8CC", \u5176\u4ED6: "\uAE30\uD0C0" }, PORT: { \u98DB\u6A5F\u6843\u5712: "\uD0C0\uC624\uC704\uC548 \uACF5\uD56D", \u98DB\u6A5F\u9AD8\u96C4: "\uAC00\uC624\uC29D \uACF5\uD56D", \u98DB\u6A5F\u677E\u5C71: "\uC479\uC0B0 \uACF5\uD56D", \u98DB\u6A5F\u81FA\u4E2D: "\uD0C0\uC774\uC911 \uACF5\uD56D", \u8F2A\u8239\u5C0F\u8A08: "\uC120\uBC15", \u98DB\u6A5F\u5176\u4ED6: "\uAE30\uD0C0 \uACF5\uD56D" } };

// src/flights_page.js
var C3 = { bb, ja, ko };
var F = { SCOPES, TAIWAN, VIEWS, DEST_XY, AIRPORT_XY, en: en2, ja: ja2, ko: ko2 };
var { W: W3, H: H2, L: L3, R: R2, T: T4, B: B2, MON: MON5, PREFIX: PREFIX3 } = C3.bb;
var SITE3 = "https://taiwandata.info";
var SCOPES2 = F.SCOPES;
var tr3 = (zh, en3, ja3, ko3) => S.EN ? en3 : S.JA ? ja3 : S.KO ? ko3 : zh;
var n3 = (x) => fmt(x, ",");
var f12 = (x) => fmt(x, ".1f");
function setLang3(lang) {
  setLang(lang);
}
function wan(x) {
  if (S.EN) return x >= 1e6 ? `${fmt(x / 1e6, ".2f")}M` : x >= 1e4 ? `${fmt(x / 1e3, ".0f")}k` : n3(x);
  return x >= 1e4 ? `${fmt(x / 1e4, ",.1f")}${S.JA ? "\u4E07" : S.KO ? "\uB9CC" : " \u842C"}` : n3(x);
}
function pct2(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  return `${d > 0 ? "\u25B2" : d < 0 ? "\u25BC" : "\u25B6"} ${f12(Math.abs(d))}%`;
}
function ap(code) {
  const [zh, en3] = F.en.AIRPORTS[code] || [code, code];
  return S.EN ? en3 : S.JA ? F.ja.AIRPORTS[code] ?? zh : S.KO ? F.ko.AIRPORTS[code] ?? zh : zh;
}
var dest = (x) => S.EN ? F.en.DESTS[x] ?? x : S.JA ? F.ja.DESTS[x] ?? x : S.KO ? F.ko.DESTS[x] ?? x : x;
function parseWorld(text) {
  const w = JSON.parse(text);
  const i = text.indexOf('"countries"'), j2 = text.indexOf("{", i);
  let depth = 0, end = j2;
  for (; end < text.length; end++) {
    if (text[end] === "{") depth++;
    else if (text[end] === "}" && --depth === 0) break;
  }
  const list = [], re = /"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g, body = text.slice(j2 + 1, end);
  let m;
  while (m = re.exec(body)) list.push([JSON.parse('"' + m[1] + '"'), JSON.parse('"' + m[2] + '"')]);
  return { width: w.width, height: w.height, list };
}
function worldSvg(world, id, label, classes = "", extra = "") {
  let paths = "";
  for (const [k, d] of world.list) paths += `<path data-id="${k}" class="c${k === F.TAIWAN ? " tw" : ""}" d="${d}"/>`;
  const v = F.VIEWS;
  return `<div class="wmwrap"><svg class="wm ${classes}" id="${id}" viewBox="${v.asia}" data-asia="${v.asia}" data-world="${v.world}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${label}"><rect class="sea" x="-500" y="-500" width="${world.width + 1e3}" height="${world.height + 1e3}"/><g class="land">${paths}</g><g class="ov"></g></svg>${extra}</div>`;
}
function load4(files) {
  const seg2 = {};
  for (const r of readCSV(files["segments.csv"] || "")) {
    const o = {};
    for (const k in r) if (k !== "period") o[k] = parseInt(r[k], 10);
    seg2[r.period] = o;
  }
  const airports = {};
  for (const r of readCSV(files["airports.csv"] || "")) (airports[r.period] ||= {})[r.airport] = parseInt(r.pax, 10);
  const lf = {};
  for (const r of readCSV(files["loadfactor.csv"] || "")) {
    if ((r.region ?? "all") !== "all") continue;
    const o = {};
    for (const k in r) if (!["month", "scope", "region"].includes(k)) o[k] = k === "lf" ? parseFloat(r[k]) : parseInt(r[k], 10);
    (lf[r.scope] ||= {})[r.month] = o;
  }
  const routes = {};
  for (const p of Object.keys(files.routes || {}).sort()) routes[p] = readCSV(files.routes[p]);
  const ytd = files["ytd.json"] ? JSON.parse(files["ytd.json"]) : {};
  return { seg: seg2, airports, lf, routes, ytd };
}
function segButtons(attr2, items, on) {
  return `<div class="seg" role="group" ${attr2}>` + items.map(([k, label]) => `<button type="button" data-k="${k}" aria-pressed="${k === on ? "true" : "false"}">${label}</button>`).join("") + "</div>";
}
function scale(hi, ticks = 4) {
  const raw = hi / ticks;
  const mag = 10 ** (String(Math.trunc(raw)).length - 1);
  const step2 = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((v) => v >= raw);
  return [0, -Math.floor(-hi / step2) * step2, step2];
}
function axis(v) {
  if (v === 0) return "0";
  if (S.EN) return v >= 1e6 ? `${fmt(v / 1e6, "g")}M` : `${fmt(v / 1e3, "g")}k`;
  return v >= 1e4 ? `${fmt(v / 1e4, "g")}${S.JA ? "\u4E07" : S.KO ? "\uB9CC" : " \u842C"}` : n3(v);
}
function frame2(lo, hi, step2, Y) {
  let out = "", g = lo;
  while (g <= hi + 1e-9) {
    out += `<line x1="${L3}" x2="${W3 - R2}" y1="${f12(Y(g))}" y2="${f12(Y(g))}" class="g"/><text x="${L3 - 5}" y="${f12(Y(g) + 4)}" text-anchor="end">${axis(g)}</text>`;
    g += step2;
  }
  return out;
}
function monthTicks(months) {
  const k = months.length - 1;
  return months.map((mm, i) => [i, `${parseInt(mm.slice(0, 4), 10)}/${parseInt(mm.slice(5), 10)}`, mm]).filter(([i, , mm]) => i === 0 || i === k || mm.slice(5) === "01" && 2 <= i && i <= k - 2).map(([i, t]) => [i, t]);
}
function paxBars(seg2, months) {
  const tot = months.map((m) => seg2[m].pax_intl + seg2[m].pax_cross + seg2[m].pax_dom);
  const [lo, hi, step2] = scale(Math.max(...tot));
  const slot = (W3 - L3 - R2) / months.length;
  const bw = Math.max(2, slot * 0.7);
  const X = (i) => L3 + slot * (i + 0.5);
  const Y = (v) => T4 + (H2 - T4 - B2) * (hi - v) / (hi - lo);
  let svg = frame2(lo, hi, step2, Y);
  months.forEach((m, i) => {
    const s = seg2[m];
    let y = 0;
    for (const [key, cls] of [["pax_intl", "i"], ["pax_cross", "c"], ["pax_dom", "o"]]) {
      const y1 = Y(y), y2 = Y(y + s[key]);
      svg += `<rect x="${f12(X(i) - bw / 2)}" y="${f12(y2)}" width="${f12(bw)}" height="${f12(Math.max(0, y1 - y2 - 0.6))}" class="bar ${cls}"/>`;
      y += s[key];
    }
  });
  svg += xlabels(X, monthTicks(months));
  months.forEach((m, i) => {
    const s = seg2[m], ym2 = ymLabel(m);
    const t = tr3(
      `${ym2}\uFF1A\u5171 ${n3(tot[i])} \u4EBA\u6B21\uFF08\u570B\u969B ${n3(s.pax_intl)}\u3001\u5169\u5CB8 ${n3(s.pax_cross)}\u3001\u570B\u5167 ${n3(s.pax_dom)}\uFF09`,
      `${ym2}: ${n3(tot[i])} passengers (international ${n3(s.pax_intl)}, mainland China ${n3(s.pax_cross)}, domestic ${n3(s.pax_dom)})`,
      `${ym2}\uFF1A\u8A08 ${n3(tot[i])} \u4EBA\uFF08\u56FD\u969B\u7DDA ${n3(s.pax_intl)}\u3001\u4E2D\u56FD\u5927\u9678\u7DDA ${n3(s.pax_cross)}\u3001\u56FD\u5185\u7DDA ${n3(s.pax_dom)}\uFF09`,
      `${ym2}: \uCD1D ${n3(tot[i])}\uBA85(\uAD6D\uC81C\uC120 ${n3(s.pax_intl)}, \uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 ${n3(s.pax_cross)}, \uAD6D\uB0B4\uC120 ${n3(s.pax_dom)})`
    );
    svg += `<rect x="${f12(X(i) - slot / 2)}" y="${T4}" width="${f12(slot)}" height="${H2 - T4 - B2}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`;
  });
  return svg;
}
function yearLf(routes, year, scope) {
  const rows3 = (routes[String(year)] || []).filter((r) => r.scope === scope);
  let seats = 0, pax = 0;
  for (const r of rows3) {
    seats += parseInt(r.seats, 10);
    pax += parseInt(r.pax, 10);
  }
  return seats ? pax / seats * 100 : null;
}
function lfChart(lf, routes, scope) {
  const d = lf[scope] || {};
  const months = Object.keys(d).sort().slice(-24);
  if (!months.length) return "";
  const avg = yearLf(routes, parseInt(months[0].slice(0, 4), 10) - 1, scope);
  const series = [["b", months.map((m) => d[m].lf)]];
  if (avg) series.push(["d", months.map(() => avg)]);
  const vals = series.flatMap(([, s]) => s);
  const lo = Math.min(60, Math.trunc(Math.floor(Math.min(...vals) / 5) * 5)), hi = Math.max(95, Math.ceil(Math.trunc(Math.max(...vals)) / 5) * 5);
  const k = Math.max(1, months.length - 1);
  const X = (i) => L3 + (W3 - L3 - R2 - 40) * i / k;
  const Y = (v) => T4 + (H2 - T4 - B2) * (hi - v) / (hi - lo);
  let svg = "";
  for (let g = lo; g < hi + 1; g += hi - lo <= 25 ? 5 : 10) svg += `<line x1="${L3}" x2="${W3 - R2}" y1="${f12(Y(g))}" y2="${f12(Y(g))}" class="g"/><text x="${L3 - 5}" y="${f12(Y(g) + 4)}" text-anchor="end">${g}%</text>`;
  for (const [cls, s] of series) svg += `<path d="${s.map((v, i) => (i === 0 ? "M" : "L") + `${f12(X(i))},${f12(Y(v))}`).join(" ")}" class="line ${cls}"/>`;
  const lastV = series[0][1][series[0][1].length - 1], li = months.length - 1;
  svg += `<circle cx="${f12(X(li))}" cy="${f12(Y(lastV))}" r="4" class="dot b"/>`;
  svg += `<text x="${f12(X(li) + 8)}" y="${f12(Y(lastV) + 4)}" class="lab">${f12(lastV)}%</text>`;
  const labels = months.length <= 12 ? months.map((m, i) => {
    const mo = parseInt(m.slice(5), 10);
    return [i, tr3(`${mo}\u6708`, MON5[mo - 1], `${mo}\u6708`, `${mo}\uC6D4`)];
  }) : monthTicks(months);
  svg += xlabels(X, labels);
  const cw = months.length > 1 ? X(1) - X(0) : W3 - L3 - R2;
  months.forEach((m, i) => {
    const x = d[m], ym2 = ymLabel(m);
    const inLf = x.in_seats ? x.in_pax / x.in_seats * 100 : 0, outLf = x.out_seats ? x.out_pax / x.out_seats * 100 : 0;
    const t = tr3(
      `${ym2}\uFF1A\u8F09\u5BA2\u7387 ${f12(x.lf)}%\uFF08\u5165\u5883 ${f12(inLf)}%\u3001\u51FA\u5883 ${f12(outLf)}%\uFF09\uFF0C${n3(x.flights)} \u500B\u822A\u73ED\u3001${n3(x.pax)} \u4EBA\u6B21`,
      `${ym2}: load factor ${f12(x.lf)}% (arrivals ${f12(inLf)}%, departures ${f12(outLf)}%), ${n3(x.flights)} flights, ${n3(x.pax)} passengers`,
      `${ym2}\uFF1A\u642D\u4E57\u7387 ${f12(x.lf)}%\uFF08\u5230\u7740 ${f12(inLf)}%\u3001\u51FA\u767A ${f12(outLf)}%\uFF09\u3001${n3(x.flights)} \u4FBF\u3001${n3(x.pax)} \u4EBA`,
      `${ym2}: \uD0D1\uC2B9\uB960 ${f12(x.lf)}%(\uB3C4\uCC29 ${f12(inLf)}%, \uCD9C\uBC1C ${f12(outLf)}%), ${n3(x.flights)}\uD3B8, ${n3(x.pax)}\uBA85`
    );
    svg += `<rect x="${f12(X(i) - cw / 2)}" y="${T4}" width="${f12(cw)}" height="${H2 - T4 - B2}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`;
  });
  const py = parseInt(months[0].slice(0, 4), 10) - 1;
  const legend = `<p class="legend"><span class="k b"></span>${tr3("\u6BCF\u6708\u8F09\u5BA2\u7387", "Monthly load factor", "\u6708\u5225\u642D\u4E57\u7387", "\uC6D4\uBCC4 \uD0D1\uC2B9\uB960")}` + (avg ? `<span class="k d"></span>${tr3(`${py} \u5E74\u5168\u5E74\u5E73\u5747 ${f12(avg)}%`, `${py} average ${f12(avg)}%`, `${py}\u5E74\u306E\u5E74\u9593\u5E73\u5747 ${f12(avg)}%`, `${py}\uB144 \uC5F0\uD3C9\uADE0 ${f12(avg)}%`)}` : "") + "</p>";
  const a = ap(scope);
  return `<div data-pane="${scope}"${scope === "ALL" ? "" : " hidden"}>${legend}<svg class="chart bd" viewBox="0 0 ${W3} ${H2}" role="img" aria-label="${esc(tr3(`${a}\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u6BCF\u6708\u8F09\u5BA2\u7387`, `Monthly load factor, ${a}`, `${a}\u306E\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u5B9A\u671F\u4FBF\u306E\u6708\u5225\u642D\u4E57\u7387`, `${a} \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8 \uC6D4\uBCC4 \uD0D1\uC2B9\uB960`))}">${svg}</svg></div>`;
}
function airportList(airports, last) {
  const prev = `${parseInt(last.slice(0, 4), 10) - 1}-${last.slice(5)}`;
  const now = airports[last] || {}, before = airports[prev] || {};
  const rows3 = Object.entries(now).filter(([c, v]) => c !== "ALL" && v > 0).sort((a, b) => b[1] - a[1]);
  const top = rows3.length ? rows3[0][1] : 1;
  let out = "";
  for (const [c, v] of rows3) {
    const d = pct2(v, before[c]);
    const cls = d.startsWith("\u25B2") ? "up" : d.startsWith("\u25BC") ? "down" : "";
    out += `<li><span class="nm">${ap(c)}</span><span class="track"><span class="fill" style="width:${f12(v / top * 100)}%"></span></span><span class="val">${n3(v)}<small class="${cls}">${d}</small></span></li>`;
  }
  return out;
}
function routeData(routes, periods, extra) {
  const dn = [], an = [], packed = {}, di = {}, ai = {};
  for (const [key] of periods) {
    packed[key] = {};
    for (const r of routes[key] || []) {
      if (!SCOPES2.includes(r.scope)) continue;
      if (!(r.dest in di)) {
        di[r.dest] = dn.length;
        dn.push(r.dest);
      }
      if (!(r.airline in ai)) {
        ai[r.airline] = an.length;
        an.push(r.airline);
      }
      (packed[key][r.scope] ||= []).push([r.region === "intl" ? 0 : 1, di[r.dest], ai[r.airline], parseInt(r.flights, 10), parseInt(r.seats, 10), parseInt(r.pax, 10)]);
    }
  }
  const Tn = S.JA ? F.ja : S.KO ? F.ko : F.en;
  const j2 = JSON.stringify;
  return `{"dn":${j2([dn, dn.map((x) => Tn.DESTS[x] ?? null)])},"an":${j2([an, an.map((x) => Tn.AIRLINES[x] ?? null)])},"D":{${periods.map(([k]) => j2(k) + ":" + j2(packed[k])).join(",")}},"xy":[${dn.map((x) => F.DEST_XY[x] || "null").join(",")}],"o":{${SCOPES2.map((c) => j2(c) + ":" + F.AIRPORT_XY[c]).join(",")}},"P":${j2(periods)},"min":{${periods.map(([k]) => j2(k) + ":" + j2(extra[k])).join(",")}}}`;
}
function defaultdictSum(rows3, scope) {
  const out = {};
  for (const r of rows3) if (r.scope === scope) out[r.dest] = (out[r.dest] || 0) + parseInt(r.pax, 10);
  return out;
}
function page4(world, { seg: seg2, airports, lf, routes, ytd: ytdThrough }) {
  const lfa = lf.ALL || {};
  const cands = Object.keys(lfa).length ? Object.keys(lfa) : Object.keys(seg2).filter((p) => p.length === 7);
  const last = cands.reduce((a, b) => b > a ? b : a);
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const ym2 = ymLabel(last);
  function stat(title2, x, sub) {
    const inLf = x.in_seats ? x.in_pax / x.in_seats * 100 : 0, outLf = x.out_seats ? x.out_pax / x.out_seats * 100 : 0;
    return `<section class="box hero"><h2>${title2}</h2><div class="v">${f12(x.pax / x.seats * 100)}<small>% ${tr3("\u8F09\u5BA2\u7387", "load factor", "\u642D\u4E57\u7387", "\uD0D1\uC2B9\uB960")}</small></div>${sub}<dl class="split"><div><dt>${tr3("\u822A\u73ED", "Flights", "\u4FBF\u6570", "\uD3B8\uC218")}</dt><dd>${n3(x.flights)}</dd></div><div><dt>${tr3("\u5EA7\u4F4D", "Seats", "\u5EA7\u5E2D\u6570", "\uC88C\uC11D \uC218")}</dt><dd>${wan(x.seats)}</dd></div><div><dt>${tr3("\u8F09\u5BA2", "Passengers", "\u65C5\u5BA2\u6570", "\uC5EC\uAC1D \uC218")}</dt><dd>${wan(x.pax)}</dd></div></dl><p class="note">${tr3(`\u5165\u5883 ${f12(inLf)}%\u30FB\u51FA\u5883 ${f12(outLf)}%\u3002\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u3002`, `Arrivals ${f12(inLf)}% \xB7 departures ${f12(outLf)}%. Scheduled international and mainland China flights.`, `\u5230\u7740 ${f12(inLf)}%\u30FB\u51FA\u767A ${f12(outLf)}%\u3002\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3002`, `\uB3C4\uCC29 ${f12(inLf)}% \xB7 \uCD9C\uBC1C ${f12(outLf)}%. \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8.`)}</p></section>`;
  }
  const cur = lfa[last];
  const avg = yearLf(routes, y - 1, "ALL");
  const hero = cur ? stat(
    tr3(`${ym2}\u30FB\u822A\u73ED\u8F09\u5BA2\u7387`, `Load factor, ${ym2}`, `${ym2}\u30FB\u822A\u7A7A\u4FBF\u306E\u642D\u4E57\u7387`, `${ym2} \uD56D\uACF5\uD3B8 \uD0D1\uC2B9\uB960`),
    cur,
    avg ? `<div class="yoy">${tr3(`${y - 1} \u5E74\u5E73\u5747`, `${y - 1} average`, `${y - 1}\u5E74\u306E\u5E73\u5747`, `${y - 1}\uB144 \uD3C9\uADE0`)} <b>${f12(avg)}%</b></div>` : ""
  ) : "";
  const ytdM = [];
  for (let i = 1; i <= m; i++) ytdM.push(`${y}-${String(i).padStart(2, "0")}`);
  let ytdBox = "";
  if (m > 1 && ytdM.every((mm) => mm in lfa)) {
    const agg = {};
    for (const k of ["flights", "seats", "pax", "in_pax", "in_seats", "out_pax", "out_seats"]) agg[k] = ytdM.reduce((s, mm) => s + lfa[mm][k], 0);
    ytdBox = stat(tr3(`${y} \u5E74 1\uFF5E${m} \u6708\u7D2F\u8A08`, `Year to date (Jan\u2013${MON5[m - 1]} ${y})`, `${y}\u5E741\uFF5E${m}\u6708\u306E\u7D2F\u8A08`, `${y}\uB144 1~${m}\uC6D4 \uB204\uACC4`), agg, "");
  }
  const blocks = [];
  let periods = [[last, tr3(`${y} \u5E74 ${m} \u6708`, `${MON5[m - 1]} ${y}`, `${y}\u5E74${m}\u6708`, `${y}\uB144 ${m}\uC6D4`)]];
  const yk = `${y}-ytd`;
  if (yk in routes && (ytdThrough[yk] || 0) > 1) {
    const t = ytdThrough[yk];
    periods.push([yk, tr3(`\u4ECA\u5E74 1\uFF5E${t} \u6708`, `Jan\u2013${MON5[t - 1]}`, `\u4ECA\u5E741\uFF5E${t}\u6708`, `\uC62C\uD574 1~${t}\uC6D4`)]);
  }
  if (String(y - 1) in routes) periods.push([String(y - 1), tr3(`${y - 1} \u5168\u5E74`, `${y - 1}`, `${y - 1}\u5E74\uFF08\u901A\u5E74\uFF09`, `${y - 1}\uB144(\uC5F0\uAC04)`)]);
  periods = periods.filter((p) => p[0] in routes);
  const monthsIn = { [last]: 1, [yk]: ytdThrough[yk] ?? 1, [String(y - 1)]: 12 };
  const minv = {};
  for (const [k] of periods) minv[k] = 30 * (monthsIn[k] ?? 1);
  const json = routeData(routes, periods, minv);
  const th = `<tr><th></th><th>${tr3("\u822A\u9EDE", "Destination", "\u5C31\u822A\u5730", "\uCDE8\uD56D\uC9C0")}</th><th class="n">${tr3("\u65C5\u5BA2", "Passengers", "\u65C5\u5BA2\u6570", "\uC5EC\uAC1D \uC218")}</th><th class="n">${tr3("\u8F09\u5BA2\u7387", "Load factor", "\u642D\u4E57\u7387", "\uD0D1\uC2B9\uB960")}</th><th class="n fl">${tr3("\u822A\u73ED", "Flights", "\u4FBF\u6570", "\uD3B8\uC218")}</th></tr>`;
  const tha = `<tr><th></th><th>${tr3("\u822A\u7A7A\u516C\u53F8", "Airline", "\u822A\u7A7A\u4F1A\u793E", "\uD56D\uACF5\uC0AC")}</th><th class="n">${tr3("\u65C5\u5BA2", "Passengers", "\u65C5\u5BA2\u6570", "\uC5EC\uAC1D \uC218")}</th><th class="n">${tr3("\u8F09\u5BA2\u7387", "Load factor", "\u642D\u4E57\u7387", "\uD0D1\uC2B9\uB960")}</th><th class="n fl">${tr3("\u822A\u9EDE", "Routes", "\u5C31\u822A\u5730\u6570", "\uCDE8\uD56D\uC9C0 \uC218")}</th></tr>`;
  const all = tr3("\u5168\u90E8", "All", "\u3059\u3079\u3066", "\uC804\uCCB4");
  blocks.push(
    `<section class="box wide" id="routes"><h2>${tr3("\u822A\u7DDA\u5730\u5716\u8207\u71B1\u9580\u822A\u9EDE", "Route map and top destinations", "\u8DEF\u7DDA\u5730\u56F3\u3068\u4EBA\u6C17\u306E\u5C31\u822A\u5730", "\uB178\uC120 \uC9C0\uB3C4\uC640 \uC778\uAE30 \uCDE8\uD56D\uC9C0")}</h2>` + segButtons('data-st="p" aria-label="' + tr3("\u671F\u9593", "Period", "\u671F\u9593", "\uAE30\uAC04") + '"', periods, periods[0][0]) + segButtons('data-st="s" aria-label="' + tr3("\u6A5F\u5834", "Airport", "\u7A7A\u6E2F", "\uACF5\uD56D") + '"', SCOPES2.map((c) => [c, c !== "ALL" ? ap(c) : all]), "ALL") + segButtons('data-wmview aria-label="' + tr3("\u5730\u5716\u7BC4\u570D", "Map view", "\u5730\u56F3\u306E\u7BC4\u56F2", "\uC9C0\uB3C4 \uBC94\uC704") + '"', [["asia", tr3("\u4E9E\u6D32", "Asia", "\u30A2\u30B8\u30A2", "\uC544\uC2DC\uC544")], ["world", tr3("\u5168\u7403", "World", "\u4E16\u754C", "\uC138\uACC4")]], "asia") + worldSvg(world, "rt-map", tr3("\u53F0\u7063\u98DB\u5F80\u5404\u57CE\u5E02\u7684\u822A\u7DDA\u5730\u5716", "Map of routes from Taiwan", "\u53F0\u6E7E\u304B\u3089\u5404\u90FD\u5E02\u3078\u306E\u8DEF\u7DDA\u5730\u56F3", "\uB300\uB9CC\uBC1C \uB178\uC120 \uC9C0\uB3C4")) + '<div class="wmleg"><span>' + tr3("\u7DDA\u8D8A\u7C97\u65C5\u5BA2\u8D8A\u591A\uFF1B\u984F\u8272\u662F\u8F09\u5BA2\u7387\uFF1A", "Thicker line = more passengers. Colour = load factor:", "\u7DDA\u304C\u592A\u3044\u307B\u3069\u65C5\u5BA2\u304C\u591A\u304F\u3001\u8272\u306F\u642D\u4E57\u7387\uFF1A", "\uC120\uC774 \uAD75\uC744\uC218\uB85D \uC5EC\uAC1D\uC774 \uB9CE\uACE0, \uC0C9\uC740 \uD0D1\uC2B9\uB960:") + "</span>" + [["#a9d3cf", tr3("70% \u4EE5\u4E0B", "under 70%", "70%\u672A\u6E80", "70% \uBBF8\uB9CC")], ["#76b7b2", "70\u201380%"], ["#4b8e89", "80\u201390%"], ["#2b5f5b", tr3("90% \u4EE5\u4E0A", "90%+", "90%\u4EE5\u4E0A", "90% \uC774\uC0C1")]].map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("") + '</div><div class="wminfo" id="rt-info" aria-live="polite"></div>' + segButtons(
      'data-st="o" aria-label="' + tr3("\u6392\u5E8F", "Sort", "\u4E26\u3079\u66FF\u3048", "\uC815\uB82C") + '"',
      [["pax", tr3("\u65C5\u5BA2\u6700\u591A", "Most passengers", "\u65C5\u5BA2\u304C\u591A\u3044\u9806", "\uC5EC\uAC1D \uB9CE\uC740 \uC21C")], ["hi", tr3("\u6700\u6EFF", "Fullest", "\u642D\u4E57\u7387\u304C\u9AD8\u3044\u9806", "\uD0D1\uC2B9\uB960 \uB192\uC740 \uC21C")], ["lo", tr3("\u6700\u7A7A", "Emptiest", "\u642D\u4E57\u7387\u304C\u4F4E\u3044\u9806", "\uD0D1\uC2B9\uB960 \uB0AE\uC740 \uC21C")]],
      "pax"
    ) + `<p class="note" id="rt-note"></p><div class="tables"><div><h3>${tr3("\u822A\u9EDE\uFF08\u9EDE\u4E00\u4E0B\u770B\u5404\u822A\u7A7A\u516C\u53F8\uFF09", "Destinations (tap for airlines)", "\u5C31\u822A\u5730\uFF08\u30BF\u30C3\u30D7\u3067\u822A\u7A7A\u4F1A\u793E\u5225\uFF09", "\uCDE8\uD56D\uC9C0(\uD0ED\uD558\uBA74 \uD56D\uACF5\uC0AC\uBCC4)")}</h3><table class="rt">${th}<tbody id="rt-routes"></tbody></table><button type="button" class="more" id="rt-more" hidden></button></div><div><h3>${tr3("\u822A\u7A7A\u516C\u53F8", "Airlines", "\u822A\u7A7A\u4F1A\u793E", "\uD56D\uACF5\uC0AC")}</h3><table class="rt">${tha}<tbody id="rt-airlines"></tbody></table></div></div><p class="note">${tr3("\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\uFF0C\u542B\u6240\u6709\u6A5F\u5834\u9032\u51FA\uFF08\u5165\u5883\uFF0B\u51FA\u5883\uFF09\u3002\u8F09\u5BA2\u7387\uFF1D\u8F09\u5BA2\u4EBA\u6578\xF7\u5EA7\u4F4D\u6578\u3002", "Scheduled international and mainland China flights, arrivals plus departures. Load factor = passengers \xF7 seats.", "\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3001\u5168\u7A7A\u6E2F\u306E\u5230\u7740\uFF0B\u51FA\u767A\u3002\u642D\u4E57\u7387\uFF1D\u65C5\u5BA2\u6570\xF7\u5EA7\u5E2D\u6570\u3002", "\uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8, \uC804\uCCB4 \uACF5\uD56D\uC758 \uB3C4\uCC29+\uCD9C\uBC1C. \uD0D1\uC2B9\uB960 = \uC5EC\uAC1D \uC218 \xF7 \uC88C\uC11D \uC218.")}</p></section>`
  );
  const scopes = SCOPES2.filter((c) => lf[c] && Object.keys(lf[c]).length);
  blocks.push(
    `<section class="box"><h2>${tr3("\u5B9A\u671F\u822A\u73ED\u8F09\u5BA2\u7387", "Monthly load factor", "\u5B9A\u671F\u4FBF\u306E\u642D\u4E57\u7387", "\uC815\uAE30\uD3B8 \uD0D1\uC2B9\uB960")}</h2>` + segButtons('data-swap aria-label="' + tr3("\u6A5F\u5834", "Airport", "\u7A7A\u6E2F", "\uACF5\uD56D") + '"', scopes.map((c) => [c, c !== "ALL" ? ap(c) : all]), "ALL") + `<p class="tip">${tr3("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u6708\u6578\u5B57", "Hover or tap the chart to see each month", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u6708\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC6D4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")}</p>` + scopes.map((c) => lfChart(lf, routes, c)).join("") + `<p class="note">${tr3("\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u3002", "Scheduled international and mainland China flights.", "\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3002", "\uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8.")}</p></section>`
  );
  const topDest = Object.entries(defaultdictSum(routes[last] || [], "ALL")).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const lfTxt = cur ? `${f12(cur.pax / cur.seats * 100)}%` : "";
  let title, desc, foot;
  if (S.EN) {
    title = `Taiwan Flight Load Factors by Route and Airline, ${ym2} | Taiwan Data`;
    desc = `How full were flights to and from Taiwan in ${ym2}? Scheduled international and mainland China flights were ${lfTxt} full. Rankings of the busiest, fullest and emptiest routes (${topDest.map(([d]) => dest(d)).join(", ")}\u2026) and airlines, by airport, from Civil Aeronautics Administration data.`;
    foot = "<div>Source: Civil Aeronautics Administration (CAA), Ministry of Transportation and Communications, civil aviation statistics (open data). Figures cover scheduled international and mainland China flights. Checked daily; the CAA usually publishes each month's figures near the end of the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = `\u53F0\u6E7E\u306E\u822A\u7A7A\u4FBF\u642D\u4E57\u7387\uFF1A${ym2}\u306E\u8DEF\u7DDA\u5225\u30FB\u822A\u7A7A\u4F1A\u793E\u5225\u30E9\u30F3\u30AD\u30F3\u30B0\uFF5CTaiwan Data`;
    desc = `\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u306E\u6700\u65B0\u7D71\u8A08\uFF1A${ym2}\u306E\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u5B9A\u671F\u4FBF\u306E\u642D\u4E57\u7387\u306F ${lfTxt}\u3002\u4EBA\u6C17\u306E\u5C31\u822A\u5730\uFF08${topDest.map(([d]) => dest(d)).join("\u3001")}\u2026\uFF09\u3068\u822A\u7A7A\u4F1A\u793E\u306E\u65C5\u5BA2\u6570\u30FB\u642D\u4E57\u7387\u30E9\u30F3\u30AD\u30F3\u30B0\u3092\u3001\u7A7A\u6E2F\u5225\u3001\u642D\u4E57\u7387\u306E\u9AD8\u3044\u9806\u30FB\u4F4E\u3044\u9806\u3067\u3002`;
    foot = `<div>\u51FA\u5178\uFF1A\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u300C\u6C11\u822A\u904B\u8F38\u7D71\u8A08\u300D\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u3002\u6570\u5024\u306F\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3067\u3059\u3002\u6BCE\u65E5\u78BA\u8A8D\u3057\u3066\u304A\u308A\u3001\u6C11\u7528\u822A\u7A7A\u5C40\u306F\u901A\u5E38\u3001\u7FCC\u6708\u672B\u306B\u524D\u6708\u5206\u3092\u767A\u8868\u3057\u307E\u3059\u3002</div>
    <div>${C3.ja.FOOT}</div>`;
  } else if (S.KO) {
    title = `\uB300\uB9CC \uD56D\uACF5\uD3B8 \uD0D1\uC2B9\uB960: ${ym2} \uB178\uC120\uBCC4\xB7\uD56D\uACF5\uC0AC\uBCC4 \uC21C\uC704 | Taiwan Data`;
    desc = `\uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D \uCD5C\uC2E0 \uD1B5\uACC4: ${ym2} \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8 \uD0D1\uC2B9\uB960\uC740 ${lfTxt}. \uC778\uAE30 \uCDE8\uD56D\uC9C0(${topDest.map(([d]) => dest(d)).join(", ")}\u2026)\uC640 \uD56D\uACF5\uC0AC\uBCC4 \uC5EC\uAC1D \uC218\xB7\uD0D1\uC2B9\uB960 \uC21C\uC704\uB97C \uACF5\uD56D\uBCC4, \uD0D1\uC2B9\uB960 \uB192\uC740 \uC21C\xB7\uB0AE\uC740 \uC21C\uC73C\uB85C.`;
    foot = `<div>\uCD9C\uCC98: \uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D \u300C\uBBFC\uD56D\uC6B4\uC218\uD1B5\uACC4\u300D \uACF5\uACF5\uB370\uC774\uD130. \uC218\uCE58\uB294 \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8\uC785\uB2C8\uB2E4. \uB9E4\uC77C \uD655\uC778\uD558\uBA70, \uBBFC\uC6A9\uD56D\uACF5\uAD6D\uC740 \uBCF4\uD1B5 \uB2E4\uC74C \uB2EC \uB9D0\uC5D0 \uC804\uC6D4\uBD84\uC744 \uBC1C\uD45C\uD569\uB2C8\uB2E4.</div>
    <div>${C3.ko.FOOT}</div>`;
  } else {
    title = `\u53F0\u7063\u822A\u73ED\u8F09\u5BA2\u7387\uFF1A${ym2}\u5404\u822A\u7DDA\u3001\u822A\u7A7A\u516C\u53F8\u6392\u884C\uFF5CTaiwan Data \u53F0\u7063\u6578\u64DA`;
    desc = `\u6C11\u822A\u5C40\u6700\u65B0\u7D71\u8A08\uFF1A${ym2}\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u8F09\u5BA2\u7387 ${lfTxt}\u3002\u71B1\u9580\u822A\u9EDE\uFF08${topDest.map(([d]) => d).join("\u3001")}\u2026\uFF09\u8207\u822A\u7A7A\u516C\u53F8\u7684\u65C5\u5BA2\u3001\u8F09\u5BA2\u7387\u6392\u884C\uFF0C\u53EF\u4F9D\u6A5F\u5834\u3001\u6700\u6EFF\u3001\u6700\u7A7A\u67E5\u770B\u3002`;
    foot = "<div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u300C\u6C11\u822A\u904B\u8F38\u7D71\u8A08\u300D\u958B\u653E\u8CC7\u6599\u3002\u6578\u5B57\u70BA\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u3002\u6BCF\u5929\u6AA2\u67E5\u4E00\u6B21\uFF0C\u6C11\u822A\u5C40\u901A\u5E38\u5728\u6B21\u6708\u6708\u5E95\u516C\u5E03\u4E0A\u500B\u6708\u6578\u5B57\u3002</div>\n    <div>\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002</div>";
  }
  const wrap = `<div class="wrap">
  <div class="top">${hero}${ytdBox}</div>
  <div class="grid">${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url: `${SITE3}/${PREFIX3[S.LANG]}flights/`, wrap, json, last };
}
function routeKeys(seg2, lf) {
  const lfa = lf.ALL || {};
  const cands = Object.keys(lfa).length ? Object.keys(lfa) : Object.keys(seg2).filter((p) => p.length === 7);
  if (!cands.length) return [];
  const last = cands.reduce((a, b) => b > a ? b : a);
  const y = parseInt(last.slice(0, 4), 10);
  const keys = /* @__PURE__ */ new Set([last, `${y}-ytd`, String(y - 1)]);
  for (const c of SCOPES2) {
    const ms = Object.keys(lf[c] || {}).sort().slice(-24);
    if (ms.length) keys.add(String(parseInt(ms[0].slice(0, 4), 10) - 1));
  }
  return [...keys];
}

// src/travel_page.js
var { MON: MON6, PREFIX: PREFIX4, W: W4, H: H3 } = bb;
var SITE4 = "https://taiwandata.info";
var f13 = (x) => fmt(x, ".1f");
var j = JSON.stringify;
function sgn(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  const cls = d > 0 ? "up" : d < 0 ? "down" : "";
  return `<b class="${cls}">${d > 0 ? "+" : d < 0 ? "-" : ""}${f13(Math.abs(d))}%</b>`;
}
function ymFull(p) {
  const y = parseInt(p.slice(0, 4), 10), m = parseInt(p.slice(5), 10);
  return S.EN ? `${MON6[m - 1]} ${y}` : S.JA ? `${y}\u5E74${m}\u6708` : S.KO ? `${y}\uB144 ${m}\uC6D4` : `${y} \u5E74 ${m} \u6708`;
}
var mk = (y, i) => `${y}-${String(i).padStart(2, "0")}`;
function ytdPrev(seg2, y, m, keys) {
  const mm = [];
  for (let i = 1; i <= m; i++) mm.push(mk(y, i));
  const o = {};
  if (mm.every((k) => k in seg2)) {
    for (const k of keys) o[k] = mm.reduce((s, x) => s + seg2[x][k], 0);
    return o;
  }
  const rest = [];
  for (let i = m + 1; i <= 12; i++) rest.push(mk(y, i));
  if (String(y) in seg2 && rest.every((k) => k in seg2)) {
    for (const k of keys) o[k] = seg2[String(y)][k] - rest.reduce((s, x) => s + seg2[x][k], 0);
    return o;
  }
  return null;
}
function splitName(s) {
  const m = /[A-Za-z]/.exec(s);
  if (!m) return [s, s];
  const en3 = s.slice(m.index).trim(), zh = s.slice(0, m.index).trim();
  return [ZH_FIX[zh] ?? zh, EN_FIX[en3] ?? en3];
}
var countable = (p) => !["\u5408\u8A08", "\u5C0F\u8A08", "\u7E3D\u8A08", "\u672A\u5217\u660E", "\u5176\u4ED6"].some((k) => p.includes(k));
function byYear(rows3, key = "place") {
  const out = /* @__PURE__ */ new Map();
  for (const r of rows3) {
    const y = parseInt(r.year, 10);
    if (!out.has(y)) out.set(y, /* @__PURE__ */ new Map());
    out.get(y).set(r[key], parseInt(r.count, 10));
  }
  return out;
}
function load5(files) {
  const inbound = byYear(readCSV(files["inbound.csv"])), outbound = byYear(readCSV(files["outbound.csv"]));
  const totals = /* @__PURE__ */ new Map();
  for (const r of readCSV(files["totals.csv"])) totals.set(parseInt(r.year, 10), [parseInt(r.inbound || "0", 10), parseInt(r.outbound || "0", 10)]);
  const purpose = /* @__PURE__ */ new Map(), port = /* @__PURE__ */ new Map();
  for (const r of readCSV(files["purpose.csv"])) if (r.place.startsWith("\u7E3D\u8A08")) {
    const y = parseInt(r.year, 10);
    if (!purpose.has(y)) purpose.set(y, /* @__PURE__ */ new Map());
    purpose.get(y).set(r.purpose, parseInt(r.count, 10));
  }
  for (const r of readCSV(files["ports.csv"])) if (r.place.startsWith("\u7E3D\u8A08")) {
    const y = parseInt(r.year, 10);
    if (!port.has(y)) port.set(y, /* @__PURE__ */ new Map());
    port.get(y).set(r.port, parseInt(r.count, 10));
  }
  return { inbound, outbound, totals, purpose, port };
}
function pj(v) {
  if (v instanceof Map) return "{" + [...v].map(([k, x]) => j(String(k)) + ":" + pj(x)).join(",") + "}";
  return j(v);
}
function barsHtml(cur, prev, names, limit) {
  const rows3 = [...cur].sort((a, b) => b[1] - a[1]).slice(0, limit);
  const top = rows3.length ? rows3[0][1] : 1;
  let out = "";
  for (const [k, v] of rows3) {
    const d = prev ? pct2(v, prev.get(k)) : "";
    const cls = d.startsWith("\u25B2") ? "up" : d.startsWith("\u25BC") ? "down" : "";
    out += `<li><span class="nm">${names.get(k) ?? k}</span><span class="track"><span class="fill" style="width:${f13(v / top * 100)}%"></span></span><span class="val">${n3(v)}<small class="${cls}">${d}</small></span></li>`;
  }
  return out;
}
function page5(world, { inbound, outbound, totals, purpose, port }, { seg: seg2, airports }) {
  let y = -Infinity;
  for (const [yy, [i, o]] of totals) if (i && o && yy > y) y = yy;
  const [ti, to] = totals.get(y);
  const [pi, po] = totals.get(y - 1) || [0, 0];
  const pre = totals.get(2019);
  const one = (label, cls, v, before, preV) => {
    const rec = preV && y > 2019 ? `<div class="yoy">${tr3("\u75AB\u60C5\u524D 2019 \u5E74\u7684", "", "\u30B3\u30ED\u30CA\u524D\u306E2019\u5E74\u306E", "\uCF54\uB85C\uB098 \uC774\uC804 2019\uB144 \uB300\uBE44")} <b>${fmt(v / preV * 100, ".0f")}%</b>${tr3("", " of the 2019 (pre-Covid) level", "", "")}</div>` : "";
    return `<div><div class="k"><i style="background:var(--${cls})"></i>${label}</div><div class="v">${n3(v)}<small>${tr3("\u4EBA\u6B21", "", "\u4EBA", "\uBA85")}</small></div><div class="yoy">${tr3("\u6BD4\u524D\u4E00\u5E74", "vs previous year", "\u524D\u5E74\u6BD4", "\uC804\uB144 \uB300\uBE44")} <b>${pct2(v, before)}</b></div>${rec}</div>`;
  };
  const hero = `<section class="box"><h2>${tr3(`${y} \u5E74\u5168\u5E74`, `Full year ${y}`, `${y}\u5E74\uFF08\u901A\u5E74\uFF09`, `${y}\uB144(\uC5F0\uAC04)`)}</h2><div class="duo">` + one(tr3("\u4F86\u53F0\u65C5\u5BA2", "Visitors to Taiwan", "\u8A2A\u53F0\u5BA2", "\uB300\uB9CC \uBC29\uBB38\uAC1D"), "in", ti, pi, pre && pre[0]) + one(tr3("\u570B\u4EBA\u51FA\u570B", "Outbound trips by Taiwanese", "\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD", "\uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790"), "out", to, po, pre && pre[1]) + `</div><p class="note">${tr3("\u89C0\u5149\u7F72\u6BCF\u5E74\u516C\u5E03\u4E00\u6B21\u5168\u5E74\u7D71\u8A08\u3002", "Published once a year by the Tourism Administration.", "\u4EA4\u901A\u90E8\u89B3\u5149\u7F72\u304C\u5E741\u56DE\u3001\u901A\u5E74\u306E\u7D71\u8A08\u3092\u767A\u8868\u3057\u307E\u3059\u3002", "\uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C\uAC00 1\uB144\uC5D0 \uD55C \uBC88 \uC5F0\uAC04 \uD1B5\uACC4\uB97C \uBC1C\uD45C\uD569\uB2C8\uB2E4.")}</p></section>`;
  let latest = "", airBox = "", barsBox = "", ytdBox = "";
  const months = Object.keys(seg2).filter((p) => p.length === 7).sort();
  if (months.length) {
    const last = months[months.length - 1];
    const ly = parseInt(last.slice(0, 4), 10), lm = parseInt(last.slice(5), 10);
    const items = [
      [tr3("\u570B\u969B", "International", "\u56FD\u969B\u7DDA", "\uAD6D\uC81C\uC120"), "intl", "pax_intl"],
      [tr3("\u5169\u5CB8", "Mainland China", "\u4E2D\u56FD\u5927\u9678\u7DDA", "\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120"), "cross", "pax_cross"],
      [tr3("\u570B\u5167", "Domestic", "\u56FD\u5185\u7DDA", "\uAD6D\uB0B4\uC120"), "dom", "pax_dom"]
    ];
    const keys = ["pax", ...items.map((x) => x[2])];
    const block = (x, prev, vs) => {
      const d = sgn(x.pax, prev && prev.pax);
      const split = '<dl class="split">' + items.map(([k, c, f]) => `<div><dt><i style="background:var(--${c})"></i>${k}</dt><dd>${wan(x[f])}${prev ? "<small>" + sgn(x[f], prev[f]) + "</small>" : ""}</dd></div>`).join("") + "</dl>";
      return `<div class="big">${n3(x.pax)}<small>${tr3("\u4EBA\u6B21", "", "\u4EBA", "\uBA85")}</small></div><div class="yoy">${vs} ${d || tr3("\uFF08\u53BB\u5E74\u8CC7\u6599\u5C1A\u672A\u6536\u9304\uFF09", "(no data for last year yet)", "\uFF08\u524D\u5E74\u306E\u30C7\u30FC\u30BF\u306F\u672A\u53CE\u9332\uFF09", "(\uC804\uB144 \uB370\uC774\uD130\uB294 \uC544\uC9C1 \uC5C6\uC74C)")}</div>${split}`;
    };
    const prevMonth = (p) => seg2[`${parseInt(p.slice(0, 4), 10) - 1}-${p.slice(5)}`];
    let pickM = months.filter((p) => prevMonth(p));
    if (!pickM.length) pickM = [last];
    const panes = pickM.map((p) => `<div data-mpane="${p}"${p === last ? "" : " hidden"}>${block(seg2[p], prevMonth(p), tr3("\u6BD4\u53BB\u5E74\u540C\u6708", "vs same month last year", "\u524D\u5E74\u540C\u6708\u6BD4", "\uC804\uB144 \uB3D9\uC6D4 \uB300\uBE44"))}</div>`).join("");
    const opts = pickM.slice().reverse().map((p) => `<option value="${p}"${p === last ? " selected" : ""}>${ymFull(p)}</option>`).join("");
    latest = `<section class="box"><h2><select id="mpick" aria-label="${tr3("\u6708\u4EFD", "Month", "\u6708", "\uC6D4")}">${opts}</select>${tr3("\u30FB\u5168\u53F0\u6A5F\u5834\u65C5\u5BA2", " \xB7 airport passengers in Taiwan", "\u30FB\u53F0\u6E7E\u306E\u7A7A\u6E2F\u306E\u65C5\u5BA2\u6570", " \xB7 \uB300\uB9CC \uACF5\uD56D \uC5EC\uAC1D \uC218")}</h2>${panes}<p class="note">${tr3("\u542B\u5165\u5883\u3001\u51FA\u5883\u53CA\u904E\u5883\u65C5\u5BA2\uFF1B\u6C11\u822A\u5C40\u6BCF\u6708\u516C\u5E03\u3002", "Arrivals, departures and transit; published monthly by the Civil Aeronautics Administration.", "\u5230\u7740\u30FB\u51FA\u767A\u30FB\u4E57\u308A\u7D99\u304E\u306E\u65C5\u5BA2\u3092\u542B\u3080\u3002\u6C11\u7528\u822A\u7A7A\u5C40\u304C\u6BCE\u6708\u767A\u8868\u3002", "\uB3C4\uCC29\xB7\uCD9C\uBC1C\xB7\uD658\uC2B9 \uC5EC\uAC1D \uD3EC\uD568. \uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D\uC774 \uB9E4\uC6D4 \uBC1C\uD45C.")}</p></section>`;
    const ym2 = [];
    for (let i = 1; i <= lm; i++) ym2.push(mk(ly, i));
    let ytd = null;
    if (ym2.every((k) => k in seg2)) {
      ytd = {};
      for (const k of keys) ytd[k] = ym2.reduce((s, x) => s + seg2[x][k], 0);
    }
    if (ytd) {
      ytdBox = `<section class="box"><h2>${tr3(`${ly} \u5E74 1\uFF5E${lm} \u6708\u7D2F\u8A08\u30FB\u5168\u53F0\u6A5F\u5834\u65C5\u5BA2`, `Year to date (Jan\u2013${MON6[lm - 1]} ${ly}): airport passengers`, `${ly}\u5E741\uFF5E${lm}\u6708\u306E\u7D2F\u8A08\u30FB\u53F0\u6E7E\u306E\u7A7A\u6E2F\u306E\u65C5\u5BA2\u6570`, `${ly}\uB144 1~${lm}\uC6D4 \uB204\uACC4 \xB7 \uB300\uB9CC \uACF5\uD56D \uC5EC\uAC1D \uC218`)}</h2>` + block(ytd, ytdPrev(seg2, ly - 1, lm, keys), tr3("\u6BD4\u53BB\u5E74\u540C\u671F", "vs same period last year", "\u524D\u5E74\u540C\u671F\u6BD4", "\uC804\uB144 \uB3D9\uAE30 \uB300\uBE44")) + `<p class="note">${tr3("\u4ECA\u5E74\u5230\u6700\u65B0\u6708\u4EFD\u7684\u5408\u8A08\u3002", "Total from January to the latest month.", "1\u6708\u304B\u3089\u6700\u65B0\u6708\u307E\u3067\u306E\u5408\u8A08\u3002", "1\uC6D4\uBD80\uD130 \uCD5C\uC2E0 \uC6D4\uAE4C\uC9C0\uC758 \uD569\uACC4.")}</p></section>`;
    }
    airBox = `<section class="box"><h2>${tr3(`\u5404\u6A5F\u5834\u65C5\u5BA2\uFF08${ly} \u5E74 ${lm} \u6708\uFF09`, `Passengers by airport (${MON6[lm - 1]} ${ly})`, `\u7A7A\u6E2F\u5225\u306E\u65C5\u5BA2\u6570\uFF08${ly}\u5E74${lm}\u6708\uFF09`, `\uACF5\uD56D\uBCC4 \uC5EC\uAC1D \uC218(${ly}\uB144 ${lm}\uC6D4)`)}</h2><p class="note" style="margin:0 0 6px">${tr3("\u53F3\u908A\u662F\u6BD4\u53BB\u5E74\u540C\u6708", "Right: change vs. the same month last year", "\u53F3\u5074\u306F\u524D\u5E74\u540C\u6708\u6BD4", "\uC624\uB978\uCABD\uC740 \uC804\uB144 \uB3D9\uC6D4 \uB300\uBE44")}</p><ul class="hbars in">${airportList(airports, last)}</ul></section>`;
    const recent2 = months.slice(-24);
    barsBox = `<section class="box"><h2>${tr3("\u6BCF\u6708\u6A5F\u5834\u65C5\u5BA2", "Airport passengers per month", "\u7A7A\u6E2F\u306E\u6708\u5225\u65C5\u5BA2\u6570", "\uACF5\uD56D \uC6D4\uBCC4 \uC5EC\uAC1D \uC218")}</h2><p class="legend"><i class="sq" style="background:var(--intl)"></i>${tr3("\u570B\u969B", "International", "\u56FD\u969B\u7DDA", "\uAD6D\uC81C\uC120")}<i class="sq" style="background:var(--cross)"></i>${tr3("\u5169\u5CB8", "Mainland China", "\u4E2D\u56FD\u5927\u9678\u7DDA", "\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120")}<i class="sq" style="background:var(--dom)"></i>${tr3("\u570B\u5167", "Domestic", "\u56FD\u5185\u7DDA", "\uAD6D\uB0B4\uC120")}</p><p class="tip">${tr3("\u6ED1\u904E\u6216\u9EDE\u9577\u689D\u770B\u7576\u6708\u6578\u5B57", "Hover or tap a bar to see that month", "\u68D2\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u305D\u306E\u6708\u306E\u6570\u5024\u3092\u8868\u793A", "\uB9C9\uB300\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uD574\uB2F9 \uC6D4\uC758 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")}</p><svg class="chart bd" viewBox="0 0 ${W4} ${H3}" role="img" aria-label="${tr3("\u6BCF\u6708\u6A5F\u5834\u65C5\u5BA2\u4EBA\u6B21", "Airport passengers per month", "\u7A7A\u6E2F\u306E\u6708\u5225\u65C5\u5BA2\u6570", "\uACF5\uD56D \uC6D4\uBCC4 \uC5EC\uAC1D \uC218")}">${paxBars(seg2, recent2)}</svg></section>`;
  }
  const yrs = [...totals.keys()].sort((a, b) => a - b).filter((yy) => yy >= 1990 && yy <= y);
  const T5 = (yy) => totals.get(yy);
  let tips = yrs.map((yy) => tr3(`${yy} \u5E74\uFF1A\u4F86\u53F0 ${n3(T5(yy)[0])}\u3001\u51FA\u570B ${n3(T5(yy)[1])}`, `${yy}: ${n3(T5(yy)[0])} visitors, ${n3(T5(yy)[1])} trips abroad`, `${yy}\u5E74\uFF1A\u8A2A\u53F0 ${n3(T5(yy)[0])}\u3001\u51FA\u56FD ${n3(T5(yy)[1])}`, `${yy}\uB144: \uBC29\uBB38 ${n3(T5(yy)[0])}, \uCD9C\uAD6D ${n3(T5(yy)[1])}`));
  const labels = yrs.map((yy, i) => [i, String(yy), yy]).filter(([i, , yy]) => yy % 10 === 0 && yy < yrs[yrs.length - 1] - 4 || i === yrs.length - 1).map(([i, t]) => [i, t]);
  const trend = box(
    tr3(`\u6B77\u5E74\u4F86\u53F0\u8207\u51FA\u570B\u4EBA\u6B21\uFF08${yrs[0]}\uFF5E${y}\uFF09`, `Visitors and trips abroad, ${yrs[0]}\u2013${y}`, `\u8A2A\u53F0\u5BA2\u6570\u3068\u51FA\u56FD\u8005\u6570\u306E\u63A8\u79FB\uFF08${yrs[0]}\uFF5E${y}\u5E74\uFF09`, `\uB300\uB9CC \uBC29\uBB38\uAC1D\uACFC \uCD9C\uAD6D\uC790 \uCD94\uC774(${yrs[0]}~${y}\uB144)`),
    `<p class="legend"><span class="k b"></span>${tr3("\u4F86\u53F0\u65C5\u5BA2", "Visitors to Taiwan", "\u8A2A\u53F0\u5BA2", "\uB300\uB9CC \uBC29\uBB38\uAC1D")}<span class="k d"></span>${tr3("\u570B\u4EBA\u51FA\u570B", "Outbound trips", "\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD", "\uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790")}</p>`,
    linesChart(yrs.length, [["b", yrs.map((yy) => T5(yy)[0])], ["d", yrs.map((yy) => T5(yy)[1])]], labels, tips, true),
    tr3("\u6B77\u5E74\u4F86\u53F0\u65C5\u5BA2\u8207\u570B\u4EBA\u51FA\u570B\u4EBA\u6B21\u6298\u7DDA\u5716", "Visitors to Taiwan and trips abroad by year", "\u8A2A\u53F0\u5BA2\u6570\u3068\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD\u8005\u6570\u306E\u63A8\u79FB\u306E\u6298\u308C\u7DDA\u30B0\u30E9\u30D5", "\uB300\uB9CC \uBC29\uBB38\uAC1D\uACFC \uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790 \uC5F0\uB3C4\uBCC4 \uAEBE\uC740\uC120 \uADF8\uB798\uD504"),
    tr3("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u5E74\u6578\u5B57", "Hover or tap the chart to see each year", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u5E74\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC5F0\uB3C4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")
  ).replaceAll(" \u842C<", "\u842C<");
  const EN_FIX2 = { China: "Mainland China", Korea: "South Korea" };
  const names = /* @__PURE__ */ new Map();
  for (const d of [inbound, outbound]) for (const [, ps] of d) for (const p of ps.keys()) {
    const [zh, en3] = splitName(p);
    names.set(p, S.EN ? EN_FIX2[en3] ?? en3 : S.JA ? ja2.PLACES[zh] ?? zh : S.KO ? ko2.PLACES[zh] ?? zh : zh);
  }
  for (const k in PURPOSE_EN) names.set(k, S.EN ? PURPOSE_EN[k] : S.JA ? ja2.PURPOSE[k] ?? k : S.KO ? ko2.PURPOSE[k] ?? k : k);
  for (const k in PORT) {
    const [zh, en3] = PORT[k];
    names.set(k, S.EN ? en3 : S.JA ? ja2.PORT[k] ?? zh : S.KO ? ko2.PORT[k] ?? zh : zh);
  }
  const only = (d) => {
    const o = /* @__PURE__ */ new Map();
    for (const [yy, ps] of d) o.set(yy, new Map([...ps].filter(([p]) => countable(p))));
    return o;
  };
  const ib = only(inbound), ob = only(outbound);
  const years = [...ib.keys()].filter((yy) => ob.has(yy)).sort((a, b) => b - a);
  const pick = `<div class="yearpick"><label for="ypick">${tr3("\u770B\u54EA\u4E00\u5E74\uFF1A", "Year:", "\u5E74\u3092\u9078\u629E\uFF1A", "\uC5F0\uB3C4:")}</label><select id="ypick">` + years.map((yy) => `<option value="${yy}"${yy === y ? " selected" : ""}>${yy}</option>`).join("") + `</select><span>${tr3("\u4E0B\u9762\u56DB\u5F35\u5716\u8DDF\u8457\u63DB\uFF1B\u53F3\u908A\u662F\u6BD4\u524D\u4E00\u5E74", "Applies to the four charts below. Right column: change vs. the previous year.", "\u4E0B\u306E4\u3064\u306E\u30B0\u30E9\u30D5\u304C\u5207\u308A\u66FF\u308F\u308A\u307E\u3059\u3002\u53F3\u5074\u306F\u524D\u5E74\u6BD4", "\uC544\uB798 4\uAC1C \uADF8\uB798\uD504\uAC00 \uBC14\uB01D\uB2C8\uB2E4. \uC624\uB978\uCABD\uC740 \uC804\uB144 \uB300\uBE44")}</span></div>`;
  const hbox = (title2, key, d, cls, limit, note = "") => `<section class="box"><h2>${title2}${tr3("\uFF08", " (", "\uFF08", " (")}<span class="j-year">${y}</span>${tr3("\uFF09", ")", "\uFF09", ")")}</h2><ul class="hbars ${cls}" data-set="${key}" data-n="${limit}">${barsHtml(d.get(y) || /* @__PURE__ */ new Map(), d.get(y - 1), names, limit)}</ul>` + (note ? `<p class="note">${note}</p>` : "") + "</section>";
  const blocks = [
    hbox(tr3("\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90", "Visitor origins", "\u8A2A\u53F0\u5BA2\u306E\u5C45\u4F4F\u56FD\u30FB\u5730\u57DF", "\uBC29\uBB38\uAC1D \uAC70\uC8FC \uAD6D\uAC00\xB7\uC9C0\uC5ED"), "in", ib, "in", 15, tr3("\u4F9D\u65C5\u5BA2\u5C45\u4F4F\u5730\u3002", "By country of residence.", "\u65C5\u5BA2\u306E\u5C45\u4F4F\u5730\u5225\u3002", "\uBC29\uBB38\uAC1D \uAC70\uC8FC\uC9C0\uBCC4.")),
    hbox(tr3("\u51FA\u570B\u76EE\u7684\u5730", "Destinations abroad", "\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148", "\uB300\uB9CC\uC778 \uCD9C\uAD6D \uBAA9\uC801\uC9C0"), "out", ob, "out", 15, tr3("\u4F9D\u51FA\u570B\u5F8C\u7B2C\u4E00\u7AD9\u62B5\u9054\u7684\u5730\u65B9\u3002", "By first destination after leaving Taiwan.", "\u51FA\u56FD\u5F8C\u306B\u6700\u521D\u306B\u5230\u7740\u3057\u305F\u56FD\u30FB\u5730\u57DF\u5225\u3002", "\uCD9C\uAD6D \uD6C4 \uCC98\uC74C \uB3C4\uCC29\uD55C \uAD6D\uAC00\xB7\uC9C0\uC5ED\uBCC4.")),
    hbox(tr3("\u4F86\u53F0\u76EE\u7684", "Purpose of visit", "\u8A2A\u53F0\u76EE\u7684", "\uBC29\uBB38 \uBAA9\uC801"), "purpose", purpose, "in", 8),
    hbox(tr3("\u5165\u5883\u5730\u9EDE", "Ports of entry", "\u5165\u56FD\u5730\u70B9", "\uC785\uAD6D \uC9C0\uC810"), "port", port, "in", 6)
  ];
  const top = [...ib.get(y) || /* @__PURE__ */ new Map()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const ys = [];
  for (let yy = y - 10; yy <= y; yy++) if (ib.has(yy)) ys.push(yy);
  const series = top.map(([p], i) => [`c${i}`, ys.map((yy) => ib.get(yy).get(p) ?? null)]);
  tips = ys.map((yy) => tr3(`${yy} \u5E74\uFF1A`, `${yy}: `, `${yy}\u5E74\uFF1A`, `${yy}\uB144: `) + top.map(([p]) => `${names.get(p)} ${n3(ib.get(yy).get(p) ?? 0)}`).join(tr3("\u3001", ", ", "\u3001", ", ")));
  const style = TOP5.map((c, i) => `.bd .line.c${i} { stroke:${c}; }`).join("");
  const legend = '<p class="legend">' + top.map(([p], i) => `<span class="sw" style="border-color:${TOP5[i]}"></span>${names.get(p)}`).join("") + "</p>";
  blocks.push(box(
    tr3(`\u524D\u4E94\u5927\u4F86\u6E90\u5730\uFF1A\u8FD1 ${ys.length} \u5E74`, `Top five source markets, last ${ys.length} years`, `\u8A2A\u53F0\u5BA2\u306E\u4E0A\u4F4D5\u304B\u56FD\u30FB\u5730\u57DF\uFF1A\u76F4\u8FD1${ys.length}\u5E74`, `\uB300\uB9CC \uBC29\uBB38\uAC1D \uC0C1\uC704 5\uAC1C \uAD6D\uAC00\xB7\uC9C0\uC5ED: \uCD5C\uADFC ${ys.length}\uB144`),
    legend,
    linesChart(ys.length, series, ys.map((yy, i) => [i, String(yy)]).filter(([i]) => i % 2 === 0 || i === ys.length - 1), tips, true),
    tr3("\u524D\u4E94\u5927\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90\u5730\u6B77\u5E74\u4EBA\u6B21", "Visitors from the top five markets by year", "\u8A2A\u53F0\u5BA2\u306E\u4E0A\u4F4D5\u304B\u56FD\u30FB\u5730\u57DF\u306E\u63A8\u79FB", "\uB300\uB9CC \uBC29\uBB38\uAC1D \uC0C1\uC704 5\uAC1C \uAD6D\uAC00\xB7\uC9C0\uC5ED \uCD94\uC774"),
    tr3("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u5E74\u6578\u5B57", "Hover or tap the chart to see each year", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u5E74\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC5F0\uB3C4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")
  ));
  const yearsAll = [...ib.keys()].filter((yy) => ob.has(yy)).sort((a, b) => a - b);
  const iso = /* @__PURE__ */ new Map(), dot = /* @__PURE__ */ new Map();
  for (const yy of yearsAll) for (const p of [...ib.get(yy).keys(), ...ob.get(yy).keys()]) {
    const zh = splitName(p)[0];
    if (zh in PLACE_ISO) iso.set(p, PLACE_ISO[zh]);
    if (zh in SMALL_XY) dot.set(p, SMALL_XY[zh]);
  }
  const bins = [
    tr3("100 \u842C\u4EE5\u4E0A", "1M+", "100\u4E07\u4EE5\u4E0A", "100\uB9CC \uC774\uC0C1"),
    tr3("30\uFF5E100 \u842C", "300k\u20131M", "30\uFF5E100\u4E07", "30\uB9CC~100\uB9CC"),
    tr3("10\uFF5E30 \u842C", "100k\u2013300k", "10\uFF5E30\u4E07", "10\uB9CC~30\uB9CC"),
    tr3("3\uFF5E10 \u842C", "30k\u2013100k", "3\uFF5E10\u4E07", "3\uB9CC~10\uB9CC"),
    tr3("1\uFF5E3 \u842C", "10k\u201330k", "1\uFF5E3\u4E07", "1\uB9CC~3\uB9CC"),
    tr3("1 \u842C\u4EE5\u4E0B", "under 10k", "1\u4E07\u672A\u6E80", "1\uB9CC \uBBF8\uB9CC")
  ];
  const palIn = ["#1f3f66", "#2f5b8f", "#4e79a7", "#7fa3c8", "#aec7e0", "#d6e3f0"];
  const tmap = `<section class="box" id="tmap"><h2>${tr3("\u4E16\u754C\u5730\u5716\uFF1A\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90\u8207\u51FA\u570B\u76EE\u7684\u5730", "World map: visitor origins and destinations abroad", "\u4E16\u754C\u5730\u56F3\uFF1A\u8A2A\u53F0\u5BA2\u306E\u5C45\u4F4F\u56FD\u3068\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148", "\uC138\uACC4 \uC9C0\uB3C4: \uB300\uB9CC \uBC29\uBB38\uAC1D \uAC70\uC8FC\uAD6D\uACFC \uB300\uB9CC\uC778 \uCD9C\uAD6D \uBAA9\uC801\uC9C0")}</h2>` + segButtons('data-tmdir aria-label="' + tr3("\u65B9\u5411", "Direction", "\u65B9\u5411", "\uBC29\uD5A5") + '"', [["in", tr3("\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90", "Visitor origins", "\u8A2A\u53F0\u5BA2\u306E\u5C45\u4F4F\u56FD", "\uBC29\uBB38\uAC1D \uAC70\uC8FC\uAD6D")], ["out", tr3("\u51FA\u570B\u76EE\u7684\u5730", "Destinations abroad", "\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148", "\uCD9C\uAD6D \uBAA9\uC801\uC9C0")]], "in") + segButtons('data-wmview aria-label="' + tr3("\u5730\u5716\u7BC4\u570D", "Map view", "\u5730\u56F3\u306E\u7BC4\u56F2", "\uC9C0\uB3C4 \uBC94\uC704") + '"', [["asia", tr3("\u4E9E\u6D32", "Asia", "\u30A2\u30B8\u30A2", "\uC544\uC2DC\uC544")], ["world", tr3("\u5168\u7403", "World", "\u4E16\u754C", "\uC138\uACC4")]], "asia") + worldSvg(world, "tm-map", tr3("\u5404\u570B\u65C5\u5BA2\u4EBA\u6578\u4E16\u754C\u5730\u5716", "World map of travellers by country", "\u56FD\u5225\u65C5\u5BA2\u6570\u306E\u4E16\u754C\u5730\u56F3", "\uAD6D\uAC00\uBCC4 \uC5EC\uD589\uAC1D \uC218 \uC138\uACC4 \uC9C0\uB3C4"), "", '<div class="tm-year" id="tm-year"></div>') + `<div class="play"><button type="button" id="tm-play">${tr3("\u25B6 \u64AD\u653E", "\u25B6 Play", "\u25B6 \u518D\u751F", "\u25B6 \uC7AC\uC0DD")}</button><input type="range" id="tm-slider" min="${yearsAll[0]}" max="${yearsAll[yearsAll.length - 1]}" step="1" value="${y}" aria-label="${tr3("\u5E74\u4EFD", "Year", "\u5E74", "\uC5F0\uB3C4")}"></div><div class="wmleg"><span>` + tr3("\u4EBA\u6B21\uFF1A", "Travellers:", "\u4EBA\u6570\uFF1A", "\uC778\uC6D0:") + "</span>" + bins.map((t, i) => `<span><i class="tm-sw" data-i="${i}" style="background:${palIn[i]}"></i>${t}</span>`).join("") + `</div><div class="wminfo" id="tm-info" aria-live="polite"></div><p class="note">${tr3("\u89C0\u5149\u7F72\u6BCF\u5E74\u7D71\u8A08\uFF1A\u4F86\u53F0\u4F9D\u5C45\u4F4F\u5730\uFF0C\u51FA\u570B\u4F9D\u7B2C\u4E00\u7AD9\u62B5\u9054\u5730\u3002\u7070\u8272\u662F\u6C92\u6709\u55AE\u7368\u7D71\u8A08\u7684\u570B\u5BB6\uFF1B\u9999\u6E2F\u3001\u6FB3\u9580\u7B49\u5C0F\u5730\u65B9\u756B\u6210\u5713\u9EDE\u3002", "Tourism Administration yearly figures: visitors by country of residence, trips abroad by first destination. Grey countries are not counted separately; small places such as Hong Kong and Macau are shown as dots.", "\u4EA4\u901A\u90E8\u89B3\u5149\u7F72\u306E\u5E74\u9593\u7D71\u8A08\uFF1A\u8A2A\u53F0\u5BA2\u306F\u5C45\u4F4F\u5730\u5225\u3001\u51FA\u56FD\u8005\u306F\u6700\u521D\u306E\u5230\u7740\u5730\u5225\u3002\u7070\u8272\u306F\u500B\u5225\u306B\u96C6\u8A08\u3055\u308C\u3066\u3044\u306A\u3044\u56FD\u3067\u3059\u3002\u9999\u6E2F\u30FB\u30DE\u30AB\u30AA\u306A\u3069\u5C0F\u3055\u306A\u5730\u57DF\u306F\u5186\u3067\u8868\u793A\u3057\u3066\u3044\u307E\u3059\u3002", "\uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C \uC5F0\uAC04 \uD1B5\uACC4: \uBC29\uBB38\uAC1D\uC740 \uAC70\uC8FC\uC9C0\uBCC4, \uCD9C\uAD6D\uC790\uB294 \uCCAB \uB3C4\uCC29\uC9C0\uBCC4. \uD68C\uC0C9\uC740 \uB530\uB85C \uC9D1\uACC4\uB418\uC9C0 \uC54A\uC740 \uB098\uB77C\uC785\uB2C8\uB2E4. \uD64D\uCF69\xB7\uB9C8\uCE74\uC624\uCC98\uB7FC \uC791\uC740 \uC9C0\uC5ED\uC740 \uC6D0\uC73C\uB85C \uD45C\uC2DC\uD588\uC2B5\uB2C8\uB2E4.")}</p></section>`;
  const tot = new Map(yearsAll.filter((yy) => totals.has(yy)).map((yy) => [yy, totals.get(yy)]));
  const json = `{"names":${pj(names)},"in":${pj(ib)},"out":${pj(ob)},"purpose":${pj(purpose)},"port":${pj(port)},"iso":${pj(iso)},"dot":{${[...dot].map(([k, v]) => j(k) + ":" + v).join(",")}},"years":${j(yearsAll)},"tot":${pj(tot)}}`;
  const top3 = S.EN || S.KO ? top.slice(0, 3).map(([p]) => names.get(p)).join(", ") : top.slice(0, 3).map(([p]) => names.get(p)).join("\u3001");
  let title, desc, foot;
  if (S.EN) {
    title = `Taiwan Tourism and Travellers ${y}: ${fmt(ti / 1e6, ".2f")}M Visitors, ${fmt(to / 1e6, ".2f")}M Trips Abroad | Taiwan Data`;
    desc = `Taiwan welcomed ${n3(ti)} visitors in ${y} (${pct2(ti, pi)}) and Taiwanese made ${n3(to)} trips abroad (${pct2(to, po)}). Top markets: ${top3}. Visitors by country, purpose and port of entry, destinations of Taiwanese travellers, and trends since ${yrs[0]}.`;
    foot = "<div>Sources: Tourism Administration, Ministry of Transportation and Communications, tourism statistics open data (yearly); monthly airport passengers from the Civil Aeronautics Administration. Checked daily.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = `\u53F0\u6E7E\u306E\u65C5\u5BA2\u6570\uFF1A${y}\u5E74\u306E\u8A2A\u53F0\u5BA2 ${fmt(ti / 1e4, ",.0f")}\u4E07\u4EBA\u3001\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD ${fmt(to / 1e4, ",.0f")}\u4E07\u4EBA\uFF5CTaiwan Data`;
    desc = `\u4EA4\u901A\u90E8\u89B3\u5149\u7F72\u306E\u6700\u65B0\u7D71\u8A08\uFF1A${y}\u5E74\u306E\u8A2A\u53F0\u5BA2\u306F ${n3(ti)}\u4EBA\uFF08${pct2(ti, pi)}\uFF09\u3001\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD\u8005\u306F ${n3(to)}\u4EBA\uFF08${pct2(to, po)}\uFF09\u3002\u7A7A\u6E2F\u5225\u306E\u65C5\u5BA2\u6570\u3001\u4E3B\u306A\u5C45\u4F4F\u56FD\u30FB\u5730\u57DF\uFF08${top3}\uFF09\u3001\u8A2A\u53F0\u76EE\u7684\u3001\u5165\u56FD\u5730\u70B9\u3001\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148\u3001${yrs[0]}\u5E74\u4EE5\u964D\u306E\u63A8\u79FB\u3002`;
    foot = `<div>\u51FA\u5178\uFF1A\u4EA4\u901A\u90E8\u89B3\u5149\u7F72 \u89B3\u5149\u7D71\u8A08\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\uFF08\u5E74\u6B21\uFF09\u3001\u7A7A\u6E2F\u306E\u6708\u5225\u65C5\u5BA2\u6570\u306F\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u3002\u6BCE\u65E5\u78BA\u8A8D\u3057\u3066\u3044\u307E\u3059\u3002</div>
    <div>${ja.FOOT}</div>`;
  } else if (S.KO) {
    title = `\uB300\uB9CC \uC5EC\uAC1D \uC218: ${y}\uB144 \uB300\uB9CC \uBC29\uBB38\uAC1D ${fmt(ti / 1e4, ",.0f")}\uB9CC \uBA85, \uB300\uB9CC\uC778 \uCD9C\uAD6D ${fmt(to / 1e4, ",.0f")}\uB9CC \uBA85 | Taiwan Data`;
    desc = `\uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C \uCD5C\uC2E0 \uD1B5\uACC4: ${y}\uB144 \uB300\uB9CC \uBC29\uBB38\uAC1D\uC740 ${n3(ti)}\uBA85(${pct2(ti, pi)}), \uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790\uB294 ${n3(to)}\uBA85(${pct2(to, po)}). \uACF5\uD56D\uBCC4 \uC5EC\uAC1D \uC218, \uC8FC\uC694 \uAC70\uC8FC \uAD6D\uAC00\xB7\uC9C0\uC5ED(${top3}), \uBC29\uBB38 \uBAA9\uC801, \uC785\uAD6D \uC9C0\uC810, \uB300\uB9CC\uC778 \uCD9C\uAD6D \uBAA9\uC801\uC9C0, ${yrs[0]}\uB144 \uC774\uD6C4 \uCD94\uC774.`;
    foot = `<div>\uCD9C\uCC98: \uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C \uAD00\uAD11\uD1B5\uACC4 \uACF5\uACF5\uB370\uC774\uD130(\uC5F0\uAC04), \uACF5\uD56D \uC6D4\uBCC4 \uC5EC\uAC1D \uC218\uB294 \uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D. \uB9E4\uC77C \uD655\uC778\uD569\uB2C8\uB2E4.</div>
    <div>${ko.FOOT}</div>`;
  } else {
    title = `\u53F0\u7063\u65C5\u5BA2\u4EBA\u6B21\uFF1A${y} \u5E74\u4F86\u53F0 ${fmt(ti / 1e4, ",.0f")} \u842C\u4EBA\u6B21\u3001\u51FA\u570B ${fmt(to / 1e4, ",.0f")} \u842C\u4EBA\u6B21\uFF5CTaiwan Data \u53F0\u7063\u6578\u64DA`;
    desc = `\u89C0\u5149\u7F72\u6700\u65B0\u7D71\u8A08\uFF1A${y} \u5E74\u4F86\u53F0\u65C5\u5BA2 ${n3(ti)} \u4EBA\u6B21\uFF08${pct2(ti, pi)}\uFF09\uFF0C\u570B\u4EBA\u51FA\u570B ${n3(to)} \u4EBA\u6B21\uFF08${pct2(to, po)}\uFF09\u3002\u5404\u6A5F\u5834\u65C5\u5BA2\u3001\u4E3B\u8981\u4F86\u6E90\u5730${top3}\uFF1B\u4F86\u53F0\u76EE\u7684\u3001\u5165\u5883\u6E2F\u53E3\u3001\u570B\u4EBA\u51FA\u570B\u76EE\u7684\u5730\u8207 ${yrs[0]} \u5E74\u4EE5\u4F86\u8DA8\u52E2\u3002`;
    foot = "<div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u4EA4\u901A\u90E8\u89C0\u5149\u7F72\u89C0\u5149\u7D71\u8A08\u958B\u653E\u8CC7\u6599\uFF08\u6BCF\u5E74\uFF09\uFF1B\u6BCF\u6708\u6A5F\u5834\u65C5\u5BA2\u4F86\u81EA\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u3002\u6BCF\u5929\u6AA2\u67E5\u4E00\u6B21\u3002</div>\n    <div>\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002</div>";
  }
  const wrap = `<div class="wrap">
  <div class="top">${latest}${ytdBox}</div>
  ${tmap}
  <div class="grid">${hero}${airBox}${barsBox}${trend}${blocks[blocks.length - 1]}</div>
  ${pick}
  <div class="grid">${blocks.slice(0, -1).join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url: `${SITE4}/${PREFIX4[S.LANG]}tourism/`, style, wrap, json };
}

// src/prerender.js
var LANGS = [["zh", ""], ["en", "en/"], ["ja", "jp/"], ["ko", "kr/"]];
var STATE4 = "state/render.json";
var BATCH = 12;
var pageKey = (path) => "pages/" + path + "index.html";
async function shell(path) {
  const r = await fetch(ORIGIN + "/" + path, { cf: { cacheTtl: 0 } });
  if (!r.ok || !(r.headers.get("content-type") || "").includes("text/html")) throw new Error("\u62FF\u4E0D\u5230\u975C\u614B\u9801 " + path);
  return r;
}
var H4 = { html: true };
function swap(rw, o, dataId) {
  if (o.wrap) rw.on("div.wrap", { element(e) {
    e.replace(o.wrap, H4);
  } });
  if (o.title) rw.on("title", { element(e) {
    e.setInnerContent(o.title);
  } }).on('meta[property="og:title"]', { element(e) {
    e.setAttribute("content", o.title);
  } });
  rw.on('meta[name="description"]', { element(e) {
    e.setAttribute("content", o.desc);
  } }).on('meta[property="og:description"]', { element(e) {
    e.setAttribute("content", o.desc);
  } });
  if (dataId) rw.on("script#" + dataId, { element(e) {
    e.setInnerContent(o.json, H4);
  } });
  return rw;
}
async function save(env, path, res) {
  const html = (await res.text()).replace(/<script src="\/data\/[a-z]+\/live\.js" defer><\/script>/g, "");
  if (html.length < 2e3 || !html.includes("</html>")) throw new Error("\u756B\u51FA\u4F86\u7684\u9801\u9762\u4E0D\u5B8C\u6574 " + path);
  await env.SITE.put(pageKey(path), html, { httpMetadata: { contentType: "text/html; charset=utf-8" } });
}
function reader(env, read2) {
  const memo = /* @__PURE__ */ new Map(), ver = /* @__PURE__ */ new Map();
  return {
    text: (k) => {
      if (!memo.has(k)) memo.set(k, read2(k));
      return memo.get(k);
    },
    // 資料版本：R2 檔案的 etag；R2 沒有（還在用 Pages 的舊檔）就是 "p"
    ver: (k) => {
      if (!ver.has(k)) ver.set(k, env.SITE.head(k).then((o) => o ? o.etag : "p"));
      return ver.get(k);
    }
  };
}
var RES_SRC = ["data/latest.json", "data/history.csv", "data/reservoir_info.json", "data/alert.json"];
var POWER_SRC = ["data/power/latest.json", "data/power/reserve.csv", "data/power/daily.csv", "data/power/forecast.csv"];
var FL_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", "data/flights/loadfactor.csv", "data/flights/routes/ytd.json", "data/flights/source.json"];
var TV_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", ...["inbound", "outbound", "totals", "purpose", "ports"].map((f) => `data/travel/${f}.csv`)];
async function jobs(R3) {
  const out = [];
  for (const [lang, pre] of LANGS) out.push({ key: "home:" + lang, paths: [pre], src: [...RES_SRC.slice(0, 2), ...POWER_SRC.slice(0, 2)], run: (env) => home(env, R3, lang, pre) });
  for (const [lang] of LANGS) out.push({ key: "powres:" + lang, paths: [], src: ["data/power/reserve.csv"], run: (env) => powerReserve(env, R3, lang) });
  for (const [lang, pre] of LANGS) out.push({ key: "power:" + lang, paths: [pre + "power/"], src: [...POWER_SRC, PWR(lang)], run: (env) => power(env, R3, lang, pre) });
  const lat = await R3.text("data/latest.json");
  const ids = lat ? [...new Set(JSON.parse(lat).reservoirs.filter((r) => r.name).map((r) => String(r.id)))].sort() : [];
  for (let i = 0; i < ids.length; i += BATCH) for (const [lang, pre] of LANGS) {
    const part2 = ids.slice(i, i + BATCH);
    out.push({ key: `res:${lang}:${part2[0]}`, paths: part2.map((id) => `${pre}reservoir/${id}/`), src: RES_SRC, run: (env) => reservoirs(env, R3, lang, pre, part2) });
  }
  for (const [lang, pre] of LANGS) out.push({ key: "flights:" + lang, paths: [pre + "flights/"], src: FL_SRC, run: (env) => flights(env, R3, lang, pre) });
  for (const [lang, pre] of LANGS) out.push({ key: "tourism:" + lang, paths: [pre + "tourism/"], src: TV_SRC, run: (env) => tourism(env, R3, lang, pre) });
  for (const slug of ["", ...Object.values(SLUGS)]) for (const [lang, pre] of LANGS)
    out.push({ key: `births:${lang}:${slug}`, paths: [`${pre}births/${slug ? slug + "/" : ""}`], src: ["data/births/monthly.csv"], run: (env) => births2(env, R3, lang, pre, slug) });
  return out;
}
async function renderNext(env, read2) {
  const R3 = reader(env, read2);
  const so = await env.SITE.get(STATE4);
  const st = so ? await so.json() : { done: {}, fail: {} };
  for (const j2 of await jobs(R3)) {
    const v = (await Promise.all(j2.src.map(R3.ver))).join("|");
    if (st.done[j2.key] === v) continue;
    if ((st.fail[j2.key] || 0) >= 3 && st.failv && st.failv[j2.key] === v) continue;
    st.fail[j2.key] = (st.failv && st.failv[j2.key] === v ? st.fail[j2.key] || 0 : 0) + 1;
    (st.failv ||= {})[j2.key] = v;
    if (st.fail[j2.key] >= 3) {
      await env.SITE.delete(j2.paths.map(pageKey));
    }
    await env.SITE.put(STATE4, JSON.stringify(st));
    await j2.run(env);
    st.done[j2.key] = v;
    delete st.fail[j2.key];
    delete st.failv[j2.key];
    await env.SITE.put(STATE4, JSON.stringify(st));
    return "\u756B\u597D " + j2.key;
  }
  return "\u9801\u9762\u90FD\u662F\u6700\u65B0\u7684";
}
async function home(env, R3, lang, pre) {
  const [lat, hist, pl, rv] = await Promise.all(["data/latest.json", "data/history.csv", "data/power/latest.json", "data/power/reserve.csv"].map(R3.text));
  const hourly = pl ? await R3.text("data/power/hourly/" + JSON.parse(pl).time.slice(0, 7) + ".csv") : null;
  const r = lat && hist ? reservoirData(lat, hist) : null;
  const p = pl && rv ? powerData(pl, rv, hourly) : null;
  if (!r || !p) throw new Error("\u9996\u9801\u8CC7\u6599\u4E0D\u9F4A");
  const o = rows2(lang, r, p);
  const rw = new HTMLRewriter();
  for (const [k, href] of [["reservoir", "reservoir/"], ["power", "power/"]]) {
    const x = o[k], row = `a.row[href="${href}"] `;
    rw.on(row + ".fig .num", { element(e) {
      e.setInnerContent(x.num, H4);
    } }).on(row + ".fig .chg", { element(e) {
      e.remove();
    } }).on(row + ".fig", { element(e) {
      if (x.chg) e.append(x.chg, H4);
    } }).on(row + ".viz svg.chart", { element(e) {
      e.remove();
    } }).on(row + ".viz", { element(e) {
      e.prepend(x.chart, H4);
    } }).on(row + ".when", { element(e) {
      e.setInnerContent(x.when);
    } });
  }
  if (o.updated) rw.on(".hero .meta span:nth-child(2)", { element(e) {
    e.setInnerContent(o.updated, H4);
  } });
  await save(env, pre, rw.transform(await shell(pre)));
}
var PWR = (lang) => `work/render/power-reserve.${lang}.html`;
async function powerReserve(env, R3, lang) {
  setLang2(lang);
  const rv = await R3.text("data/power/reserve.csv");
  const [, reserve] = load({ "latest.json": "{}", "reserve.csv": rv, "daily.csv": "date\n", "forecast.csv": "date\n", hourly: [] });
  await env.SITE.put(PWR(lang), reserveBlock(reserve), { customMetadata: { v: await R3.ver("data/power/reserve.csv") } });
}
async function power(env, R3, lang, pre) {
  const latest = await R3.text("data/power/latest.json");
  const month = JSON.parse(latest).time.slice(0, 7);
  const [reserve, daily, forecast, hourly] = await Promise.all(["reserve.csv", "daily.csv", "forecast.csv", "hourly/" + month + ".csv"].map((f) => R3.text("data/power/" + f)));
  setLang2(lang);
  const files = { "latest.json": latest, "reserve.csv": reserve, "daily.csv": daily, "forecast.csv": forecast || "date\n", hourly: hourly ? [hourly] : [] };
  const cached = await env.SITE.get(PWR(lang));
  const fresh = cached && cached.customMetadata && cached.customMetadata.v === await R3.ver("data/power/reserve.csv");
  const { html, desc } = page(() => "", () => "", ...load(files), null, null, fresh ? { reserve: await cached.text() } : void 0);
  const a = html.indexOf('<div class="wrap">'), b = html.indexOf("\n" + consts_default.power.JS);
  if (a < 0 || b < 0) throw new Error("\u96FB\u529B\u9801\u756B\u4E0D\u51FA\u4F86");
  const path = pre + "power/";
  await save(env, path, swap(new HTMLRewriter(), { wrap: html.slice(a, b), desc }).transform(await shell(path)));
}
async function reservoirs(env, R3, lang, pre, ids) {
  const [lat, hist, info, al] = await Promise.all(RES_SRC.map(R3.text));
  const d = load2(lat, hist, info);
  let alert = null;
  try {
    alert = al ? JSON.parse(al) : null;
  } catch (e) {
    alert = null;
  }
  const ctx = context(d.latest, lang);
  const lines = hist.split("\n"), want = new Set(ids), mine = new Map(ids.map((id) => [id, []]));
  const idCol = lines[0].split(",").indexOf("id");
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    const a = l.indexOf(","), id = idCol === 1 ? l.slice(a + 1, l.indexOf(",", a + 1)) : l.split(",")[idCol];
    if (want.has(id)) mine.get(id).push(l);
  }
  for (const id of ids) {
    const r = d.latest.reservoirs.find((x) => String(x.id) === id && x.name);
    if (!r) continue;
    const h = histRows(lines[0], mine.get(id), id);
    const o = page2(r, d.info[id], h, alert, ctx.byRegion[r.region], ctx.updated, lang);
    const path = `${pre}reservoir/${id}/`;
    const rw = new HTMLRewriter().on("div.wrap", { element(e) {
      e.setInnerContent(o.body, H4);
    } });
    await save(env, path, swap(rw, { title: o.title, desc: o.desc, wrap: null }, null).transform(await shell(path)));
  }
}
function histRows(head, ls, id) {
  const out = [];
  for (const row of readCSV([head, ...ls].join("\n"))) {
    if (row.id !== id) continue;
    const s = row.percent || "0";
    const v = Number(s.trim());
    if (s.trim() === "" || Number.isNaN(v)) row.percent = "";
    else if (v < 0 || v > 105) row.percent = "";
    else if (v > 100) row.percent = "100";
    out.push(row);
  }
  return out;
}
async function births2(env, R3, lang, pre, slug) {
  const csv = await R3.text("data/births/monthly.csv");
  const name = slug ? Object.keys(SLUGS).find((c) => SLUGS[c] === slug) : "\u5168\u53F0";
  const { data, pop } = load3(csv);
  if (!data[name]) return;
  const shapes = JSON.parse(await R3.text("reservoir/taiwan-map.json"));
  setLang(lang);
  const o = page3(shapes, data, pop, name, slug);
  const path = `${pre}births/${slug ? slug + "/" : ""}`;
  await save(env, path, swap(new HTMLRewriter(), o, "bd-data").transform(await shell(path)));
}
async function flightFiles(R3, withRoutes) {
  const [segments, airports, loadfactor, ytd] = await Promise.all(["segments.csv", "airports.csv", "loadfactor.csv", "routes/ytd.json"].map((f) => R3.text("data/flights/" + f)));
  const files = { "segments.csv": segments, "airports.csv": airports, "loadfactor.csv": loadfactor, "ytd.json": ytd, routes: {} };
  if (withRoutes) {
    const d0 = load4(files);
    const keys = routeKeys(d0.seg, d0.lf);
    const texts = await Promise.all(keys.map((k) => R3.text("data/flights/routes/" + k + ".csv")));
    keys.forEach((k, i) => {
      if (texts[i]) files.routes[k] = texts[i];
    });
  }
  return files;
}
async function flights(env, R3, lang, pre) {
  const files = await flightFiles(R3, true);
  setLang3(lang);
  const o = page4(parseWorld(await R3.text("data/world-map.json")), load4(files));
  const path = pre + "flights/";
  await save(env, path, swap(new HTMLRewriter(), o, "rt-data").transform(await shell(path)));
}
async function tourism(env, R3, lang, pre) {
  const ff = await flightFiles(R3, false);
  const tf = {};
  for (const f of ["inbound", "outbound", "totals", "purpose", "ports"]) tf[f + ".csv"] = await R3.text(`data/travel/${f}.csv`);
  setLang3(lang);
  const o = page5(parseWorld(await R3.text("data/world-map.json")), load5(tf), load4(ff));
  const path = pre + "tourism/";
  await save(env, path, swap(new HTMLRewriter(), o, "tv-data").transform(await shell(path)));
}

// build/client_power.txt
var client_power_default = '(()=>{var ke={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}};var F={bb:ke,power:{FUELS:[["lng","\\u71C3\\u6C23","Gas (LNG)","LNG\\u706B\\u529B","#f28e2b"],["coal","\\u71C3\\u7164","Coal","\\u77F3\\u70AD\\u706B\\u529B","#9c755f"],["nuclear","\\u6838\\u80FD","Nuclear","\\u539F\\u5B50\\u529B","#b07aa1"],["cogen","\\u6C7D\\u96FB\\u5171\\u751F","Cogeneration","\\u30B3\\u30FC\\u30B8\\u30A7\\u30CD","#bab0ac"],["oil","\\u71C3\\u6CB9","Oil","\\u77F3\\u6CB9\\u706B\\u529B","#e15759"],["solar","\\u592A\\u967D\\u80FD","Solar","\\u592A\\u967D\\u5149","#edc948"],["wind","\\u98A8\\u529B","Wind","\\u98A8\\u529B","#76b7b2"],["hydro","\\u6C34\\u529B","Hydro","\\u6C34\\u529B","#4e79a7"],["other","\\u5176\\u4ED6\\u518D\\u751F\\u80FD\\u6E90","Other renewables","\\u305D\\u306E\\u4ED6\\u518D\\u30A8\\u30CD","#59a14f"],["storage","\\u5132\\u80FD","Storage","\\u84C4\\u96FB\\uFF08\\u63DA\\u6C34\\u30FB\\u96FB\\u6C60\\uFF09","#ff9da7"]],RENEW:["hydro","other","solar","wind"],FUELS_KO:{lng:"\\uAC00\\uC2A4(LNG)",coal:"\\uC11D\\uD0C4",nuclear:"\\uC6D0\\uC790\\uB825",cogen:"\\uC5F4\\uBCD1\\uD569",oil:"\\uC11D\\uC720",solar:"\\uD0DC\\uC591\\uAD11",wind:"\\uD48D\\uB825",hydro:"\\uC218\\uB825",other:"\\uAE30\\uD0C0 \\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0",storage:"\\uC5D0\\uB108\\uC9C0\\uC800\\uC7A5(\\uC591\\uC218\\xB7\\uBC30\\uD130\\uB9AC)"},LIGHTS:[["G","\\u7DA0\\u71C8","\\u4F9B\\u96FB\\u5145\\u88D5","Green","Ample supply","#2e9e5b","\\u7DD1","\\u4F9B\\u7D66\\u306B\\u4F59\\u88D5"],["Y","\\u9EC3\\u71C8","\\u4F9B\\u96FB\\u5403\\u7DCA","Yellow","Tight supply","#e2b600","\\u9EC4","\\u9700\\u7D66\\u3072\\u3063\\u8FEB"],["O","\\u6A58\\u71C8","\\u4F9B\\u96FB\\u8B66\\u6212","Orange","Supply warning","#f08a24","\\u6A59","\\u9700\\u7D66\\u8B66\\u6212"],["R","\\u7D05\\u71C8","\\u9650\\u96FB\\u8B66\\u6212","Red","Rationing warning","#d93c3c","\\u8D64","\\u96FB\\u529B\\u5236\\u9650\\u8B66\\u6212"],["B","\\u9ED1\\u71C8","\\u9650\\u96FB\\u6E96\\u5099","Black","Rationing ready","#222222","\\u9ED2","\\u96FB\\u529B\\u5236\\u9650\\u6E96\\u5099"]],LIGHTS_KO:{G:["\\uCD08\\uB85D","\\uACF5\\uAE09 \\uC5EC\\uC720"],Y:["\\uB178\\uB791","\\uACF5\\uAE09 \\uBE60\\uB4EF"],O:["\\uC8FC\\uD669","\\uACF5\\uAE09 \\uACBD\\uACC4"],R:["\\uBE68\\uAC15","\\uC81C\\uD55C\\uC1A1\\uC804 \\uACBD\\uACC4"],B:["\\uAC80\\uC815","\\uC81C\\uD55C\\uC1A1\\uC804 \\uC900\\uBE44"]},PLANTS_EN:{\\u5927\\u6F6D:"Datan",\\u53F0\\u4E2D:"Taichung",\\u8208\\u9054:"Hsinta",\\u6797\\u53E3:"Linkou",\\u5927\\u6797:"Talin",\\u901A\\u9704:"Tunghsiao",\\u5357\\u90E8:"Nanbu",\\u548C\\u5E73:"Ho-Ping",\\u9EA5\\u5BEE:"Mailiao",\\u5354\\u548C:"Hsieh-ho",\\u6D77\\u6E56:"Haihu",\\u65B0\\u6843:"Hsin-Tao",\\u570B\\u5149:"Kuo Kuang",\\u661F\\u5F70:"Star Energy Changhua",\\u661F\\u5143:"Star Energy Yuan",\\u5609\\u60E0:"Chiahui",\\u8C50\\u5FB7:"Fengde",\\u6C7D\\u96FB\\u5171\\u751F:"Cogeneration plants",\\u6838\\u4E8C:"Kuosheng (gas turbines)",\\u6838\\u4E09:"Maanshan (gas turbines)",\\u6F8E\\u6E56\\u5C16\\u5C71:"Penghu Jianshan",\\u91D1\\u9580\\u5854\\u5C71:"Kinmen Tashan",\\u99AC\\u7956\\u73E0\\u5C71:"Matsu Zhushan",\\u96E2\\u5CF6\\u5176\\u5B83:"Other islands",\\u660E\\u6F6D:"Mingtan",\\u5927\\u89C0\\u4E8C:"Takuan II",\\u5927\\u89C0\\u4E00:"Takuan I",\\u5FB7\\u57FA:"Techi",\\u9752\\u5C71:"Chingshan",\\u8C37\\u95DC:"Kukuan",\\u5929\\u8F2A:"Tienlun",\\u99AC\\u978D:"Ma-an",\\u5353\\u862D:"Zhuolan",\\u842C\\u5927:"Wanta",\\u9245\\u5DE5:"Chukung",\\u7FE1\\u7FE0:"Feitsui",\\u77F3\\u9580:"Shihmen",\\u66FE\\u6587:"Zengwen",\\u96FB\\u6C60:"Batteries",\\u5176\\u5B83\\u8CFC\\u96FB\\u592A\\u967D\\u80FD:"Other solar (purchased)",\\u5176\\u5B83\\u8CFC\\u96FB\\u98A8\\u529B:"Other wind (purchased)",\\u5F70\\u6FF1\\u5149:"Changbin Solar",\\u5357\\u9E7D\\u5149:"Nanyan Solar"},PLANTS_KO:{\\u6C7D\\u96FB\\u5171\\u751F:"\\uC5F4\\uBCD1\\uD569 \\uBC1C\\uC804\\uC18C",\\u5176\\u5B83\\u8CFC\\u96FB\\u592A\\u967D\\u80FD:"\\uAE30\\uD0C0 \\uD0DC\\uC591\\uAD11(\\uAD6C\\uB9E4)",\\u5176\\u5B83\\u8CFC\\u96FB\\u98A8\\u529B:"\\uAE30\\uD0C0 \\uD48D\\uB825(\\uAD6C\\uB9E4)",\\u96FB\\u6C60:"\\uBC30\\uD130\\uB9AC",\\u96E2\\u5CF6\\u5176\\u5B83:"\\uAE30\\uD0C0 \\uC12C \\uC9C0\\uC5ED",\\u6838\\u4E8C:"\\uAD88\\uC131(\\uAC00\\uC2A4\\uD130\\uBE48)",\\u6838\\u4E09:"\\uB9C8\\uC548\\uC0B0(\\uAC00\\uC2A4\\uD130\\uBE48)"},JA_TXT:{" (":"\\uFF08",")":"\\uFF09"," (solar ":"\\uFF08\\u592A\\u967D\\u5149 "," \\xB7 coal ":"\\u30FB\\u77F3\\u70AD "," \\xB7 gas ":"\\u30FBLNG "," \\xB7 renewables ":"\\u30FB\\u518D\\u30A8\\u30CD ",", renewables ":"\\u3001\\u518D\\u30A8\\u30CD ",": ":"\\uFF1A",": operating reserve ":"\\uFF1A\\u4E88\\u5099\\u7387 ",": peak demand ":"\\uFF1A\\u6700\\u5927\\u96FB\\u529B "," (same day last year ":"\\uFF08\\u524D\\u5E74\\u540C\\u65E5 ","1 year":"1\\u5E74","90 days":"90\\u65E5",All:"\\u3059\\u3079\\u3066",h:"\\u6642","Daily operating reserve at peak":"\\u65E5\\u5225\\u306E\\u30D4\\u30FC\\u30AF\\u6642\\u4E88\\u5099\\u7387","Daily peak demand":"\\u65E5\\u5225\\u6700\\u5927\\u96FB\\u529B","Electricity used each month":"\\u6708\\u5225\\u306E\\u96FB\\u529B\\u4F7F\\u7528\\u91CF","Generation mix by hour today":"\\u4ECA\\u65E5\\u306E\\u6642\\u9593\\u5225\\u96FB\\u6E90\\u69CB\\u6210","Homes and businesses":"\\u6C11\\u751F\\u7528\\uFF08\\u5BB6\\u5EAD\\u30FB\\u696D\\u52D9\\uFF09",Industry:"\\u7523\\u696D\\u7528","Hover or tap a bar for each month (TWh)":"\\u68D2\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u6708\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A\\uFF08\\u5358\\u4F4D\\uFF1A\\u5104kWh\\uFF09","Hover or tap a bar for that hour (GW)":"\\u68D2\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u6642\\u9593\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A\\uFF08\\u5358\\u4F4D\\uFF1A\\u4E07kW\\uFF09","Hover or tap the chart to see each day (GW)":"\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u65E5\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A\\uFF08\\u5358\\u4F4D\\uFF1A\\u4E07kW\\uFF09","Hover or tap the chart to see each day":"\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u65E5\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","Lights follow Taipower\\u2019s rules: reserve margin 10% or more is green, 6\\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.":"\\u30E9\\u30F3\\u30D7\\u306F\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u57FA\\u6E96\\u306B\\u3088\\u308B\\uFF1A\\u4E88\\u5099\\u738710%\\u4EE5\\u4E0A\\u306F\\u7DD1\\u30016\\uFF5E10%\\u306F\\u9EC4\\u30016%\\u672A\\u6E80\\u306F\\u6A59\\u3001\\u4E88\\u5099\\u529B90\\u4E07kW\\u4EE5\\u4E0B\\u306F\\u8D64\\u300150\\u4E07kW\\u4EE5\\u4E0B\\u306F\\u9ED2\\u3002\\u5358\\u4F4D\\uFF1A\\u4E07kW\\u3002",Load:"\\u7A3C\\u50CD\\u7387","Monthly industrial and residential use":"\\u6708\\u5225\\u306E\\u7523\\u696D\\u7528\\u30FB\\u6C11\\u751F\\u7528\\u96FB\\u529B","Next 7 days (Taipower forecast)":"\\u4ECA\\u5F8C1\\u9031\\u9593\\uFF08\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u898B\\u901A\\u3057\\uFF09","Operating reserve each day":"\\u65E5\\u5225\\u306E\\u4E88\\u5099\\u7387","Output (GW)":"\\u51FA\\u529B\\uFF08\\u4E07kW\\uFF09","Past year":"\\u76F4\\u8FD11\\u5E74","Peak demand each day":"\\u65E5\\u5225\\u306E\\u6700\\u5927\\u96FB\\u529B","Peak demand":"\\u6700\\u5927\\u96FB\\u529B",Period:"\\u671F\\u9593",Plant:"\\u767A\\u96FB\\u6240","Power demand right now":"\\u3044\\u307E\\u306E\\u96FB\\u529B\\u9700\\u8981","Power plants right now":"\\u767A\\u96FB\\u6240\\u5225\\u306E\\u3044\\u307E\\u306E\\u51FA\\u529B","Power supply light":"\\u96FB\\u529B\\u9700\\u7D66\\u30E9\\u30F3\\u30D7","Reserve ":"\\u4E88\\u5099\\u529B ",Reserve:"\\u4E88\\u5099\\u7387","Reserve margin at each day\\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.":"\\u6BCE\\u65E5\\u306E\\u30D4\\u30FC\\u30AF\\u6642\\u306E\\u4E88\\u5099\\u7387\\uFF08\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u5B9F\\u7E3E\\uFF09\\u3002\\u7834\\u7DDA\\u306F\\u9EC4\\uFF0810%\\uFF09\\u3068\\u6A59\\uFF086%\\uFF09\\u306E\\u5883\\u76EE\\u3002","Same day a year earlier":"\\u524D\\u5E74\\u540C\\u65E5","Sum of Taipower daily industrial and residential use; complete months only.":"\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u65E5\\u5225\\u306E\\u7523\\u696D\\u7528\\u30FB\\u6C11\\u751F\\u7528\\u96FB\\u529B\\u91CF\\u306E\\u5408\\u8A08\\u3002\\u30C7\\u30FC\\u30BF\\u304C\\u305D\\u308D\\u3063\\u305F\\u6708\\u306E\\u307F\\u3002","Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.":"\\u5168\\u767A\\u96FB\\u6A5F\\u306E\\u9001\\u96FB\\u7AEF\\u51FA\\u529B\\u306E\\u5408\\u8A08\\u3002\\u53F0\\u6E7E\\u96FB\\u529B\\u306F10\\u5206\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3001\\u3053\\u306E\\u30DA\\u30FC\\u30B8\\u306F1\\u6642\\u9593\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3002\\u6C11\\u9593\\u767A\\u96FB\\u6240\\uFF08IPP\\uFF09\\u306F\\u540C\\u3058\\u71C3\\u6599\\u306B\\u542B\\u3080\\u3002","Today\\u2019s generation, hour by hour":"\\u4ECA\\u65E5\\u306E\\u6642\\u9593\\u5225\\u767A\\u96FB\\u91CF",Type:"\\u7A2E\\u985E","Units at the same plant are combined. Load = output \\xF7 installed capacity.":"\\u540C\\u3058\\u767A\\u96FB\\u6240\\u306E\\u767A\\u96FB\\u6A5F\\u306F\\u5408\\u7B97\\u3002\\u7A3C\\u50CD\\u7387\\uFF1D\\u51FA\\u529B\\xF7\\u8A2D\\u5099\\u5BB9\\u91CF\\u3002","We record the generation mix every hour; the chart appears once today has 3 hours of records.":"\\u5F53\\u30B5\\u30A4\\u30C8\\u306F1\\u6642\\u9593\\u3054\\u3068\\u306B\\u96FB\\u6E90\\u69CB\\u6210\\u3092\\u8A18\\u9332\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002\\u4ECA\\u65E5\\u306E\\u8A18\\u9332\\u304C3\\u6642\\u9593\\u5206\\u305F\\u307E\\u308B\\u3068\\u30B0\\u30E9\\u30D5\\u3092\\u8868\\u793A\\u3057\\u307E\\u3059\\u3002","operating reserve":"\\u4E88\\u5099\\u7387"},KO_TXT:{" (":" (",")":")"," (solar ":" (\\uD0DC\\uC591\\uAD11 "," \\xB7 coal ":" \\xB7 \\uC11D\\uD0C4 "," \\xB7 gas ":" \\xB7 \\uAC00\\uC2A4 "," \\xB7 renewables ":" \\xB7 \\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0 ",", renewables ":", \\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0 ",": ":": ",": operating reserve ":": \\uC6B4\\uC601\\uC608\\uBE44\\uC728 ",": peak demand ":": \\uCD5C\\uB300\\uC804\\uB825 "," (same day last year ":" (\\uC791\\uB144 \\uAC19\\uC740 \\uB0A0 ","1 year":"1\\uB144","90 days":"90\\uC77C",All:"\\uC804\\uCCB4",h:"\\uC2DC","Daily operating reserve at peak":"\\uC77C\\uBCC4 \\uD53C\\uD06C \\uC2DC\\uAC04 \\uC6B4\\uC601\\uC608\\uBE44\\uC728","Daily peak demand":"\\uC77C\\uBCC4 \\uCD5C\\uB300\\uC804\\uB825","Electricity used each month":"\\uC6D4\\uBCC4 \\uC804\\uB825 \\uC0AC\\uC6A9\\uB7C9","Generation mix by hour today":"\\uC624\\uB298 \\uC2DC\\uAC04\\uB300\\uBCC4 \\uC804\\uC6D0 \\uAD6C\\uC131","Homes and businesses":"\\uAC00\\uC815\\xB7\\uC0C1\\uC5C5\\uC6A9",Industry:"\\uC0B0\\uC5C5\\uC6A9","Hover or tap a bar for each month (TWh)":"\\uB9C9\\uB300\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC6D4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4(\\uB2E8\\uC704: \\uC5B5 kWh)","Hover or tap a bar for that hour (GW)":"\\uB9C9\\uB300\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC2DC\\uAC04\\uB300\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4(\\uB2E8\\uC704: \\uB9CC kW)","Hover or tap the chart to see each day (GW)":"\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC77C\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4(\\uB2E8\\uC704: \\uB9CC kW)","Hover or tap the chart to see each day":"\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC77C\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4","Lights follow Taipower\\u2019s rules: reserve margin 10% or more is green, 6\\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.":"\\uC2E0\\uD638\\uB294 \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uAE30\\uC900: \\uC6B4\\uC601\\uC608\\uBE44\\uC728 10% \\uC774\\uC0C1 \\uCD08\\uB85D, 6~10% \\uB178\\uB791, 6% \\uBBF8\\uB9CC \\uC8FC\\uD669, \\uC6B4\\uC601\\uC608\\uBE44\\uB825 90\\uB9CC kW \\uC774\\uD558 \\uBE68\\uAC15, 50\\uB9CC kW \\uC774\\uD558 \\uAC80\\uC815. \\uB2E8\\uC704: \\uB9CC kW.",Load:"\\uAC00\\uB3D9\\uB960","Monthly industrial and residential use":"\\uC6D4\\uBCC4 \\uC0B0\\uC5C5\\uC6A9\\xB7\\uAC00\\uC815\\uC6A9 \\uC804\\uB825","Next 7 days (Taipower forecast)":"\\uD5A5\\uD6C4 1\\uC8FC\\uC77C(\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uC804\\uB9DD)","Operating reserve each day":"\\uC77C\\uBCC4 \\uC6B4\\uC601\\uC608\\uBE44\\uC728","Output (GW)":"\\uCD9C\\uB825(\\uB9CC kW)","Past year":"\\uCD5C\\uADFC 1\\uB144","Peak demand each day":"\\uC77C\\uBCC4 \\uCD5C\\uB300\\uC804\\uB825","Peak demand":"\\uCD5C\\uB300\\uC804\\uB825",Period:"\\uAE30\\uAC04",Plant:"\\uBC1C\\uC804\\uC18C","Power demand right now":"\\uD604\\uC7AC \\uC804\\uB825 \\uC218\\uC694","Power plants right now":"\\uBC1C\\uC804\\uC18C\\uBCC4 \\uD604\\uC7AC \\uCD9C\\uB825","Power supply light":"\\uC804\\uB825 \\uC218\\uAE09 \\uC2E0\\uD638","Reserve ":"\\uC6B4\\uC601\\uC608\\uBE44\\uB825 ",Reserve:"\\uC6B4\\uC601\\uC608\\uBE44\\uC728","Reserve margin at each day\\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.":"\\uB9E4\\uC77C \\uD53C\\uD06C \\uC2DC\\uAC04\\uC758 \\uC6B4\\uC601\\uC608\\uBE44\\uC728(\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uC2E4\\uC801). \\uC810\\uC120\\uC740 \\uB178\\uB791(10%)\\uACFC \\uC8FC\\uD669(6%)\\uC758 \\uACBD\\uACC4\\uC785\\uB2C8\\uB2E4.","Same day a year earlier":"\\uC791\\uB144 \\uAC19\\uC740 \\uB0A0","Sum of Taipower daily industrial and residential use; complete months only.":"\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC\\uC758 \\uC77C\\uBCC4 \\uC0B0\\uC5C5\\uC6A9\\xB7\\uAC00\\uC815\\uC6A9 \\uC804\\uB825\\uB7C9 \\uD569\\uACC4. \\uB370\\uC774\\uD130\\uAC00 \\uBAA8\\uB450 \\uC788\\uB294 \\uB2EC\\uB9CC \\uD45C\\uC2DC\\uD569\\uB2C8\\uB2E4.","Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.":"\\uBAA8\\uB4E0 \\uBC1C\\uC804\\uAE30\\uC758 \\uC1A1\\uC804\\uB2E8 \\uCD9C\\uB825 \\uD569\\uACC4. \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC\\uB294 10\\uBD84\\uB9C8\\uB2E4, \\uC774 \\uD398\\uC774\\uC9C0\\uB294 1\\uC2DC\\uAC04\\uB9C8\\uB2E4 \\uC5C5\\uB370\\uC774\\uD2B8\\uD569\\uB2C8\\uB2E4. \\uBBFC\\uAC04 \\uBC1C\\uC804\\uC18C\\uB294 \\uAC19\\uC740 \\uC5F0\\uB8CC\\uC5D0 \\uD3EC\\uD568\\uD569\\uB2C8\\uB2E4.","Today\\u2019s generation, hour by hour":"\\uC624\\uB298 \\uC2DC\\uAC04\\uB300\\uBCC4 \\uBC1C\\uC804\\uB7C9",Type:"\\uC885\\uB958","Units at the same plant are combined. Load = output \\xF7 installed capacity.":"\\uAC19\\uC740 \\uBC1C\\uC804\\uC18C\\uC758 \\uBC1C\\uC804\\uAE30\\uB294 \\uD569\\uC0B0\\uD588\\uC2B5\\uB2C8\\uB2E4. \\uAC00\\uB3D9\\uB960 = \\uCD9C\\uB825 \\xF7 \\uC124\\uBE44\\uC6A9\\uB7C9.","We record the generation mix every hour; the chart appears once today has 3 hours of records.":"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 1\\uC2DC\\uAC04\\uB9C8\\uB2E4 \\uC804\\uC6D0 \\uAD6C\\uC131\\uC744 \\uAE30\\uB85D\\uD569\\uB2C8\\uB2E4. \\uC624\\uB298 \\uAE30\\uB85D\\uC774 3\\uC2DC\\uAC04 \\uBD84 \\uC313\\uC774\\uBA74 \\uADF8\\uB798\\uD504\\uAC00 \\uB098\\uD0C0\\uB0A9\\uB2C8\\uB2E4.","operating reserve":"\\uC6B4\\uC601\\uC608\\uBE44\\uC728"},CSS:`\n[hidden] { display:none !important; }\n.wrap { max-width:1840px; padding-inline:max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); }\n.top, .grid { display:grid; gap:12px; align-items:start; }\n.top > .box, .grid > .box { margin-top:12px; min-width:0; }\n@media (min-width:860px) { .top, .grid { grid-template-columns:1fr 1fr; column-gap:16px; row-gap:0; } }\n@media (min-width:1360px) { .grid { grid-template-columns:1fr 1fr 1fr; } .grid > .wide { grid-column:span 2; } }\n.hero .v { font-size:clamp(34px,9vw,56px); font-weight:700; line-height:1.1; white-space:nowrap; }\n.hero .v small { font-size:16px; color:var(--muted); font-weight:500; margin-left:4px; }\n.hero .sub { font-size:14px; color:var(--muted); }\n.hero .sub b { font-weight:500; color:var(--fg); }\n.chart.bd { max-height:none; }\n:root { --rsv:#4e79a7; --y0:#4e79a7; --y1:#f28e2b; --ind:#4e79a7; --home:#f28e2b; }  /* \\u5E74\\u4EFD\\uFF1A\\u4ECA\\u5E74\\u85CD\\u3001\\u53BB\\u5E74\\u6A58\\uFF08\\u8DDF\\u51FA\\u751F\\u9801\\u4E00\\u6A23\\uFF09 */\n@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --rsv:#7aa6d6; --y0:#7aa6d6; --y1:#f5a05a; --ind:#7aa6d6; --home:#f5a05a; } }\n:root[data-theme="dark"] { --rsv:#7aa6d6; --y0:#7aa6d6; --y1:#f5a05a; --ind:#7aa6d6; --home:#f5a05a; }\n.bd .line.r { stroke:var(--rsv); stroke-width:2; }\n.bd .line.b { stroke:var(--y0); }\n.bd .line.y1 { stroke:var(--y1); stroke-width:2; }\n.bd .dot.b { fill:var(--y0); }\n.bd .th { stroke-width:1.5; stroke-dasharray:4 4; }\n.bd .thl { font-size:11px; font-weight:500; }\n.bd .hit { fill:transparent; }\n.bd .hit:hover, .bd .hit:focus { fill:var(--fg); fill-opacity:.06; outline:none; }\n.bd .lab { font-size:12px; font-weight:700; fill:var(--fg); }\n.legend { flex-wrap:wrap; }\n.legend .sq { width:12px; height:12px; border-radius:3px; display:inline-block; margin-left:8px; }\n.legend .sq:first-child { margin-left:0; }\n.legend .k.b { border-color:var(--y0); }\n.legend .k.y1 { border-color:var(--y1); }\n.legend .k.r { border-color:var(--rsv); }\n.tip { font-size:13px; color:var(--muted); margin:2px 0 0; min-height:1.6em; }\n.note { font-size:13px; color:var(--muted); margin:8px 0 0; }\n.seg { display:inline-flex; flex-wrap:wrap; border:1px solid var(--line); border-radius:999px; padding:2px; gap:2px; margin:2px 6px 6px 0; }\n.seg button { font:inherit; font-size:14px; border:0; background:none; color:var(--muted); padding:4px 11px; white-space:nowrap; border-radius:999px; cursor:pointer; }\n.seg button[aria-pressed="true"] { background:var(--fg); color:var(--bg); }\n.mix { display:flex; height:22px; border-radius:6px; overflow:hidden; margin:14px 0 10px; }\n.mix span { display:block; height:100%; }\n.hbars { list-style:none; margin:4px 0 0; padding:0; display:grid; gap:6px; }\n.hbars li { display:grid; grid-template-columns:7.5em 1fr auto; align-items:center; gap:8px; font-size:14px; }\nhtml[lang="en"] .hbars li, html[lang="ja"] .hbars li, html[lang="ko"] .hbars li { grid-template-columns:10em 1fr auto; }\n.hbars .nm { display:flex; align-items:center; gap:6px; overflow:hidden; white-space:nowrap; }\n.hbars .nm i { width:10px; height:10px; border-radius:3px; flex:none; }\n.hbars .track { height:14px; background:var(--chip); border-radius:4px; overflow:hidden; }\n.hbars .fill { display:block; height:100%; border-radius:4px; }\n.hbars .val { text-align:right; white-space:nowrap; min-width:7.5em; }\n.hbars .val small { color:var(--muted); margin-left:6px; display:inline-block; min-width:3.6em; text-align:right; }\n.lamp { width:14px; height:14px; border-radius:50%; display:inline-block; flex:none; box-shadow:0 0 0 1px rgba(0,0,0,.08) inset; }\n.lightnow { display:flex; align-items:center; gap:10px; margin-top:6px; }\n.lightnow .lamp { width:28px; height:28px; }\n.lightnow b { font-size:20px; }\n.fc { margin-top:14px; }\n.fc td { white-space:nowrap; }\n.fc th { white-space:normal; vertical-align:bottom; }\n.fc td .lamp { vertical-align:-2px; margin-right:6px; }\n.pl td:nth-child(2) i { width:10px; height:10px; border-radius:3px; display:inline-block; margin-right:6px; vertical-align:0; }\n.pl td.nt { color:var(--muted); font-size:13px; white-space:normal; }\n.pl td, .pl th { white-space:nowrap; }\n.pl td.r { color:var(--muted); width:2.2em; }\n.plwrap { overflow-x:auto; }\n@media (max-width:520px) { .pl .nt, .fc .rs { display:none; } }\ndetails.more summary { margin-top:8px; font-size:14px; font-weight:500; color:var(--fg); }\n`,JS:`<script>\n(function () {\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  document.querySelectorAll("[data-swap]").forEach(function (grp) {\n    var box = grp.closest(".box");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        box.querySelectorAll("[data-pane]").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== b.getAttribute("data-k"); });\n      });\n    });\n  });\n})();\n<\\/script>`,WEEK:"\\u4E00\\u4E8C\\u4E09\\u56DB\\u4E94\\u516D\\u65E5",WEEK_JA:"\\u6708\\u706B\\u6C34\\u6728\\u91D1\\u571F\\u65E5",WEEK_KO:"\\uC6D4\\uD654\\uC218\\uBAA9\\uAE08\\uD1A0\\uC77C",WEEK_EN:["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]},ja:{FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},ko:{FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}},en:{COUNTIES:{\\u57FA\\u9686\\u5E02:"Keelung",\\u81FA\\u5317\\u5E02:"Taipei",\\u65B0\\u5317\\u5E02:"New Taipei",\\u6843\\u5712\\u5E02:"Taoyuan",\\u65B0\\u7AF9\\u5E02:"Hsinchu City",\\u65B0\\u7AF9\\u7E23:"Hsinchu County",\\u82D7\\u6817\\u7E23:"Miaoli",\\u81FA\\u4E2D\\u5E02:"Taichung",\\u5F70\\u5316\\u7E23:"Changhua",\\u5357\\u6295\\u7E23:"Nantou",\\u96F2\\u6797\\u7E23:"Yunlin",\\u5609\\u7FA9\\u5E02:"Chiayi City",\\u5609\\u7FA9\\u7E23:"Chiayi County",\\u81FA\\u5357\\u5E02:"Tainan",\\u9AD8\\u96C4\\u5E02:"Kaohsiung",\\u5C4F\\u6771\\u7E23:"Pingtung",\\u5B9C\\u862D\\u7E23:"Yilan",\\u82B1\\u84EE\\u7E23:"Hualien",\\u81FA\\u6771\\u7E23:"Taitung",\\u6F8E\\u6E56\\u7E23:"Penghu",\\u91D1\\u9580\\u7E23:"Kinmen",\\u9023\\u6C5F\\u7E23:"Lienchiang (Matsu)"}}};var me=e=>e.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function ge(e,t){let a=Math.abs(e),n=a.toFixed(t),o=a*10**t,i=o-Math.floor(o);if(i<.4999||i>.5001)return n;let h=Math.abs(e).toFixed(Math.min(100,t+30)),s=h.slice(h.indexOf(".")+1+t);if(/^50*$/.test(s)){let l=h.slice(0,h.indexOf(".")+(t?1+t:0));n=Number(l.replace(".","").slice(-1))%2===0?l:Math.abs(e).toFixed(t)}return n}function Ie(e,t=6){if(t===6&&e>=1e-4&&e<1e6){let s=String(e);if(!s.includes("e")&&s.replace(".","").replace(/^0+/,"").length<=6)return s;let l=Math.floor(Math.log10(e));10**l>e?l--:10**(l+1)<=e&&l++;let y=ge(e,5-l);if(y.indexOf(".")<0?y.length<=6:y.indexOf(".")<=6)return y.includes(".")&&(y=y.replace(/0+$/,"").replace(/\\.$/,"")),y}if(e===0)return Object.is(e,-0)?"-0":"0";if(!Number.isFinite(e))return e>0?"inf":e<0?"-inf":"nan";let a=e<0;e=Math.abs(e);let[n,o]=e.toExponential(t-1).split("e"),i=Number(o),h;return i>=-4&&i<t?(h=ge(e,t-1-i),h.includes(".")&&(h=h.replace(/0+$/,"").replace(/\\.$/,""))):h=(n.includes(".")?n.replace(/0+$/,"").replace(/\\.$/,""):n)+"e"+(i<0?"-":"+")+String(Math.abs(i)).padStart(2,"0"),(a?"-":"")+h}var Ee=new Map;function r(e,t){let a=Ee.get(t);if(!a){if(a=t.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!a)throw new Error("fmt spec "+t);Ee.set(t,a)}let[,n,o,i,h,s]=a,l,y=e<0||Object.is(e,-0);if(s==="f"||s==="%"){let $=s==="%"?e*100:e;if(l=ge($,h===void 0?6:Number(h)),y=$>0||$===0&&!Object.is($,-0)?!1:$<0&&Number(l.replace(/[^1-9]/g,""))!==0?!0:Object.is($,-0)||$<0,i){let[x,v]=l.split(".");l=me(x)+(v!==void 0?"."+v:"")}s==="%"&&(l+="%")}else if(s==="g"){if(l=Ie(Math.abs(e),h===void 0?6:Math.max(1,Number(h))),i){let[$,x]=l.split(".");l=($.includes("e")?$:me($))+(x!==void 0?"."+x:"")}}else{if(!Number.isInteger(e))throw new Error("fmt int "+e+" "+t);l=String(Math.abs(e)),i&&(l=me(l))}return y&&(l="-"+l),o&&l.length<Number(o)&&(l=n?y?"-"+l.slice(1).padStart(Number(o)-1,"0"):l.padStart(Number(o),"0"):l.padStart(Number(o))),l}var He=/[&<>"\']/,O=e=>He.test(e=String(e))?e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):e;function Q(e){if(!e)return[];let t=e.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(n=>n.length);if(!t.length)return[];let a=Se(t[0]);return t.slice(1).map(n=>{let o=Se(n),i={};return a.forEach((h,s)=>i[h]=o[s]===void 0?"":o[s]),i})}function Se(e){if(!e.includes(\'"\'))return e.split(",");let t=[],a="",n=!1;for(let o=0;o<e.length;o++){let i=e[o];n?i===\'"\'?e[o+1]===\'"\'?(a+=\'"\',o++):n=!1:a+=i:i===\'"\'?n=!0:i===","?(t.push(a),a=""):a+=i}return t.push(a),t}var _=class e{constructor(t,a,n){let o=new Date(Date.UTC(t,a-1,n));this.t=o,this.year=o.getUTCFullYear(),this.month=o.getUTCMonth()+1,this.day=o.getUTCDate()}static iso(t){let[a,n,o]=t.slice(0,10).split("-").map(Number),i=new e(a,n,o);if(i.month!==n||i.day!==o)throw new Error("bad date "+t);return i}weekday(){return(this.t.getUTCDay()+6)%7}add(t){return e.fromT(this.t.getTime()+t*864e5)}static fromT(t){let a=new Date(t);return new e(a.getUTCFullYear(),a.getUTCMonth()+1,a.getUTCDate())}key(){return this.t.getTime()}isoformat(){return`${String(this.year).padStart(4,"0")}-${String(this.month).padStart(2,"0")}-${String(this.day).padStart(2,"0")}`}replaceYear(t){let a=new e(t,this.month,this.day);return a.month===this.month?a:null}};function ee(e){let t=0,a=0;for(let n of e){let o=t+n;a+=Math.abs(t)>=Math.abs(n)?t-o+n:n-o+t,t=o}return a&&Number.isFinite(a)?t+a:t}var Re={bb:ke},{W:N,H:L,L:S,R:W,T:A,B:J,MON:te,PREFIX:Me}=Re.bb,m={LANG:"zh",EN:!1,JA:!1,KO:!1};function Ne(e){Object.assign(m,{LANG:e,EN:e==="en",JA:e==="ja",KO:e==="ko"})}var qe=e=>r(e,",");function Te(e){let t=parseInt(e.slice(0,4),10),a=parseInt(e.slice(5),10);return m.EN?`${te[a-1]} ${t}`:m.JA?`${t}\\u5E74${a}\\u6708`:m.KO?`${t}\\uB144 ${a}\\uC6D4`:`${t} \\u5E74 ${a} \\u6708`}function ne(e,t,a=4,n=!1){n&&(e=0);let i=(t-e||t||1)/a,h=10**(String(Math.trunc(i)).length-1),s=[1,2,2.5,5,10].map(l=>l*h).find(l=>l>=i);return Math.max(Math.abs(e),Math.abs(t))>=1e4&&(s=[1,2,5,10,20,50,100,200,500,1e3,2e3,5e3,1e4].map(l=>l*1e3).find(l=>l>=s)),e=Math.floor(e/s)*s,t=-Math.floor(-t/s)*s,t===e&&(t=e+s),[e,t,s]}function Oe(e,t=!1){if(e=Math.trunc(e),e<0)return"\\u2212"+Oe(-e,t);if(t){if(m.EN)return e===0?"0":e>=1e6?`${r(e/1e6,"g")}M`:`${r(e/1e3,"g")}k`;let a=m.JA?"\\u4E07":m.KO?"\\uB9CC":" \\u842C";return e===0?"0":e>=1e6?`${r(e/1e4,"g")}${a}`:`${r(e/1e4,".1f")}${a}`}return qe(e)}function Be(e,t,a,n){let o="",i=e,h=Math.max(Math.abs(e),Math.abs(t))>=1e4;for(;i<=t+1e-9;)o+=`<line x1="${S}" x2="${N-W}" y1="${r(n(i),".1f")}" y2="${r(n(i),".1f")}" class="${e<0&&Math.abs(i)<1e-9?"z":"g"}"/><text x="${S-5}" y="${r(n(i)+4,".1f")}" text-anchor="end">${Oe(i,h)}</text>`,i+=a;return o}function ae(e,t){let a=t.length?Math.max(...t.map(o=>o[0])):0,n="";for(let[o,i,...h]of t){if(h.length){n+=`<text class="xl" x="${r(e(o),".1f")}" y="${L-8}" text-anchor="middle">${i}</text><text class="xs" x="${r(e(o),".1f")}" y="${L-8}" text-anchor="middle">${h[0]}</text>`;continue}n+=`<text x="${r(e(o),".1f")}" y="${L-8}" text-anchor="${o===0&&e(o)-S<12?"start":o===a&&N-W-e(o)<12?"end":"middle"}">${i}</text>`}return n}function Ae(e,t,a,n,o=!1,i=null,h=!1){let s=t.flatMap(([,u])=>u.filter(g=>g!=null)).concat(h?[0]:[]),[l,y,$]=ne(Math.min(...s),Math.max(...s),4,o),x=Math.max(1,e-1),v=u=>S+(N-S-W-(i?m.EN?44:34:0))*u/x,b=u=>A+(L-A-J)*(y-u)/(y-l),d=Be(l,y,$,b),w=[];for(let[u,g]of t){let k=[],E="M";g.forEach((j,P)=>{if(j==null){E="M";return}k.push(`${E}${r(v(P),".1f")},${r(b(j),".1f")}`),E="L"}),d+=`<path d="${k.join(" ")}" class="line ${u}"/>`;let C=null;g.forEach((j,P)=>{j!=null&&(C=P)}),C!==null&&["b","d","y0"].includes(u)&&(d+=`<circle cx="${r(v(C),".1f")}" cy="${r(b(g[C]),".1f")}" r="4" class="dot ${u}"/>`),i&&C!==null&&u in i&&w.push([b(g[C]),v(C),i[u]])}w.sort((u,g)=>u[0]-g[0]||u[1]-g[1]||(u[2]<g[2]?-1:u[2]>g[2]?1:0));for(let u=1;u<w.length;u++)w[u][0]=Math.max(w[u][0],w[u-1][0]+15);d+=w.map(([u,g,k])=>`<text x="${r(g+8,".1f")}" y="${r(u+4,".1f")}" class="lab">${k}</text>`).join(""),d+=ae(v,a);let c=e>1?v(1)-v(0):N-S-W;return d+=n.map((u,g)=>`<rect x="${r(v(g)-c/2,".1f")}" y="${A}" width="${r(c,".1f")}" height="${L-A-J}" class="hit" tabindex="0" data-tip="${O(u)}"/>`).join(""),d}var We=F.power,{FUELS:Y,FUELS_KO:Le,LIGHTS:R,LIGHTS_KO:Pe,PLANTS_EN:de,PLANTS_KO:Fe,JA_TXT:_e,KO_TXT:Ue,CSS:ze,JS:Ye,WEEK:Xe,WEEK_JA:Ve,WEEK_KO:Ze,WEEK_EN:Qe}=We,Ge=new Set(We.RENEW),et="https://taiwandata.info";function Ke(e){Ne(e)}function p(e,t,a=null,n=null){return m.JA?a!==null?a:_e[t]:m.KO?n!==null?n:Ue[t]:m.EN?t:e}function pe(e){if(m.KO)return Le[e]!==void 0?Le[e]:e;for(let[t,a,n,o]of Y)if(t===e)return m.EN?n:m.JA?o:a;return e}var T=(e,t=1)=>m.EN?r(e/1e3,`,.${t}f`):r(e/10,`,.${t}f`),oe=()=>p("\\u842C\\u74E9","GW","\\u4E07kW","\\uB9CC kW");function he(e,t){return t!=null&&t<=50?R[4]:t!=null&&t<=90?R[3]:e>=10?R[0]:e>=6?R[1]:R[2]}var $e=e=>`<i class="lamp" style="background:${e[5]}"></i>`;function je(e){return m.KO?Pe[e[0]].join(" \\xB7 "):m.EN?`${e[3]} \\xB7 ${e[4]}`:m.JA?`${e[6]}\\u30FB${e[7]}`:`${e[1]}\\u30FB${e[2]}`}function H(e,t=!0){let a=e.weekday(),n=m.EN?Qe[a]:m.JA?Ve[a]:m.KO?Ze[a]:Xe[a];return m.KO?t?`${e.month}/${e.day}(${n})`:`${e.year}\\uB144 ${e.month}\\uC6D4 ${e.day}\\uC77C`:m.JA?t?`${e.month}/${e.day}\\uFF08${n}\\uFF09`:`${e.year}\\u5E74${e.month}\\u6708${e.day}\\u65E5`:m.EN?t?`${n} ${te[e.month-1]} ${e.day}`:`${te[e.month-1]} ${e.day}, ${e.year}`:t?`${e.month}/${e.day}\\uFF08${n}\\uFF09`:`${e.year} \\u5E74 ${e.month} \\u6708 ${e.day} \\u65E5`}function re(e){if(e==null)return null;let t=String(e).trim();return t===""||!/^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?$|^[+-]?(inf|nan)$/i.test(t)?null:Number(t)}function De(e){let t=JSON.parse(e["latest.json"]),a=Q(e["reserve.csv"]).filter(s=>re(s.rate)!==null).map(s=>[_.iso(s.date),re(s.reserve),re(s.rate)]),n=s=>{let l={};for(let y in s)y!=="date"&&(l[y]=re(s[y]));return l},o=Q(e["daily.csv"]).map(s=>[_.iso(s.date),n(s)]).filter(([,s])=>s.peak),i=Q(e["forecast.csv"]).map(s=>[_.iso(s.date),n(s)]),h=[];for(let s of e.hourly||[])h=h.concat(Q(s));return[t,a,o,i,h]}function Ce(e){e=e.replace(/\\(\u8A3B\\d+\\)/g,"").trim();let t=e.replace(/(\u65B0)?(CC|GT)?#.*$/,"");return t=t.replace(/Gas.*$/,"").trim(),t||e}function tt(e){let t=new Map;for(let a of e){if(a.fuel==="storage_load")continue;let n=Ce(a.name)+"\\0"+a.fuel;t.has(n)||t.set(n,{name:Ce(a.name),fuel:a.fuel,mw:0,cap:0,n:0,notes:new Set});let o=t.get(n);o.mw+=a.mw||0,o.cap+=a.cap||0,o.n+=1,a.note&&o.notes.add(a.note)}return[...t.values()].sort((a,n)=>n.mw-a.mw)}function nt(e,t,a){return`<div class="seg" role="group" ${e}>`+t.map(([n,o])=>`<button type="button" data-k="${n}" aria-pressed="${n===a?"true":"false"}">${o}</button>`).join("")+"</div>"}function at(e){let t=e.map(b=>b[2]),[a,n,o]=ne(0,Math.max(...t,12),4,!0),i=e.length,h=b=>S+(N-S-W)*b/Math.max(1,i-1),s=b=>A+(L-A-J)*(n-b)/(n-a),l="",y=a;for(;y<=n+1e-9;)l+=`<line x1="${S}" x2="${N-W}" y1="${r(s(y),".1f")}" y2="${r(s(y),".1f")}" class="g"/><text x="${S-5}" y="${r(s(y)+4,".1f")}" text-anchor="end">${r(y,"g")}%</text>`,y+=o;for(let[b,d]of[[10,R[1]],[6,R[2]]])l+=`<line x1="${S}" x2="${N-W}" y1="${r(s(b),".1f")}" y2="${r(s(b),".1f")}" class="th" stroke="${d[5]}"/><text x="${N-W-2}" y="${r(s(b)-3,".1f")}" text-anchor="end" class="thl" fill="${d[5]}">${b}%</text>`;l+=\'<path d="\'+e.map(([,,b],d)=>`${d===0?"M":"L"}${r(h(d),".1f")},${r(s(b),".1f")}`).join(" ")+\'" class="line r"/>\',e.forEach(([b,d,w],c)=>{let u=he(w,d);u[0]!=="G"&&(l+=`<circle cx="${r(h(c),".1f")}" cy="${r(s(w),".1f")}" r="3.5" fill="${u[5]}"/>`)});let $=i-1,x=[[0,`${e[0][0].year}/${e[0][0].month}`]];i>1&&x.push([$,`${e[i-1][0].month}/${e[i-1][0].day}`]),i>200&&e.forEach(([b],d)=>{b.month===1&&b.day===1&&30<d&&d<$-30&&x.push([d,String(b.year)])}),x.sort((b,d)=>b[0]-d[0]||(b[1]<d[1]?-1:b[1]>d[1]?1:0)),l+=ae(h,x);let v=i>1?h(1)-h(0):N-S-W;return l+=e.map(([b,d,w],c)=>`<rect x="${r(h(c)-v/2,".1f")}" y="${A}" width="${r(Math.max(v,.5),".1f")}" height="${L-A-J}" class="hit" data-tip="${O(H(b,!1))}${p("\\uFF1A\\u5099\\u8F49\\u5BB9\\u91CF\\u7387 ",": operating reserve ")}${r(w,".2f")}%${p("\\uFF08"," (")}${d!==null?T(d*10):"\\u2013"} ${oe()}${p("\\uFF09",")")}\\u30FB${O(je(he(w,d)))}"/>`).join(""),l}function rt(e){let t=e[e.length-1][0],a=new Map(e.map(([$,x])=>[$.key(),x.peak])),n=[];for(let $=364;$>=0;$--)n.push(t.add(-$));if(n=n.filter($=>a.has($.key())),n.length<30)return"";let o=n.map($=>a.get($.key())),i=$=>{let x=$.replaceYear($.year-1);return x&&a.has(x.key())?a.get(x.key()):null},h=n.map(i),s=h.some($=>$)?[["y1",h],["b",o]]:[["b",o]],l=[[0,`${n[0].year}/${n[0].month}`],[n.length-1,`${n[n.length-1].month}/${n[n.length-1].day}`]],y=n.map(($,x)=>{let v=o[x],b=h[x];return`${H($,!1)}${p("\\uFF1A\\u5C16\\u5CF0\\u7528\\u96FB ",": peak demand ")}${T(v*10)} ${oe()}`+(b?`${p("\\uFF08\\u53BB\\u5E74\\u540C\\u4E00\\u5929 "," (same day last year ")}${T(b*10)}${p("\\uFF09",")")}`:"")});return m.EN&&(s=s.map(([$,x])=>[$,x.map(v=>v?v/100:null)])),Ae(n.length,s,l,y)}function ot(e){let t=new Map,a=c=>c&&c>2e3?c/100:c||0;for(let[c,u]of e){let g=`${c.year}-${String(c.month).padStart(2,"0")}`;t.has(g)||t.set(g,[0,0,0]);let k=t.get(g);k[0]+=a(u.industry),k[1]+=a(u.home),k[2]+=1}let n=[...t.keys()].sort().filter(c=>t.get(c)[2]>=28);if(n.length<3)return["",null];let o=n.map(c=>(t.get(c)[0]+t.get(c)[1])/100),[i,h,s]=ne(0,Math.max(...o),4,!0),l=n.length,y=(N-S-W)/l,$=Math.max(2,y-3),x=c=>S+y*(c+.5),v=c=>A+(L-A-J)*(h-c)/(h-i),b="",d=i;for(;d<=h+1e-9;){let c=m.EN?r(d/10,"g"):r(d,"g");b+=`<line x1="${S}" x2="${N-W}" y1="${r(v(d),".1f")}" y2="${r(v(d),".1f")}" class="g"/><text x="${S-5}" y="${r(v(d)+4,".1f")}" text-anchor="end">${c}</text>`,d+=s}n.forEach((c,u)=>{let g=t.get(c)[0]/100,k=t.get(c)[1]/100,E=x(u)-$/2;b+=`<rect x="${r(E,".1f")}" y="${r(v(g),".1f")}" width="${r($,".1f")}" height="${r(v(0)-v(g),".1f")}" fill="var(--ind)"/><rect x="${r(E,".1f")}" y="${r(v(g+k),".1f")}" width="${r($,".1f")}" height="${r(Math.max(0,v(g)-v(g+k)-1),".1f")}" rx="2" fill="var(--home)"/>`});let w=[];return n.forEach((c,u)=>{(u===0||u===l-1||c.slice(5)==="01"&&2<=u&&u<=l-3)&&w.push([u,`${parseInt(c.slice(0,4),10)}/${parseInt(c.slice(5),10)}`])}),b+=ae(x,w),b+=n.map((c,u)=>{let[g,k]=t.get(c),E=Te(c),C=m.EN?`${E}: ${r((g+k)/1e3,".1f")} TWh (industry ${r(g/1e3,".1f")}, homes and businesses ${r(k/1e3,".1f")})`:m.JA?`${E}\\uFF1A${r((g+k)/100,",.1f")} \\u5104kWh\\uFF08\\u7523\\u696D\\u7528 ${r(g/100,",.1f")}\\u3001\\u6C11\\u751F\\u7528 ${r(k/100,",.1f")}\\uFF09`:m.KO?`${E}: ${r((g+k)/100,",.1f")}\\uC5B5 kWh(\\uC0B0\\uC5C5\\uC6A9 ${r(g/100,",.1f")}, \\uAC00\\uC815\\xB7\\uC0C1\\uC5C5\\uC6A9 ${r(k/100,",.1f")})`:`${E}\\uFF1A${r((g+k)/100,",.1f")} \\u5104\\u5EA6\\uFF08\\u5DE5\\u696D ${r(g/100,",.1f")}\\u3001\\u6C11\\u751F ${r(k/100,",.1f")}\\uFF09`;return`<rect x="${r(x(u)-y/2,".1f")}" y="${A}" width="${r(y,".1f")}" height="${L-A-J}" class="hit" tabindex="0" data-tip="`+C+\'"/>\'}).join(""),[b,n[n.length-1]]}function st(e,t){let a=e.filter(c=>(c.time||"").slice(0,10)===t);if(a.length<3)return"";let n=Y.map(c=>c[0]),o=a.map(c=>{let u={};for(let g of n)u[g]=Math.max(0,re(c[g])||0);return u}),i=o.map(c=>ee(n.map(u=>c[u]))),[h,s,l]=ne(0,Math.max(...i)/(m.EN?1e3:10),4,!0),y=(N-S-W)/24,$=Math.max(2,y-2),x=c=>S+y*(c+.5),v=c=>A+(L-A-J)*(s-c)/(s-h),b=m.EN?c=>c/1e3:c=>c/10,d="",w=h;for(;w<=s+1e-9;)d+=`<line x1="${S}" x2="${N-W}" y1="${r(v(w),".1f")}" y2="${r(v(w),".1f")}" class="g"/><text x="${S-5}" y="${r(v(w)+4,".1f")}" text-anchor="end">${r(w,",g")}</text>`,w+=l;return a.forEach((c,u)=>{let g=o[u],k=i[u],E=parseInt(c.time.slice(11,13),10),C=0;for(let[q,,,,se]of Y){if(g[q]<=0)continue;let I=v(b(C)),X=v(b(C+g[q]));d+=`<rect x="${r(x(E)-$/2,".1f")}" y="${r(X,".1f")}" width="${r($,".1f")}" height="${r(Math.max(0,I-X),".1f")}" fill="${se}"/>`,C+=g[q]}let j=ee([...Ge].map(q=>g[q])),P=`${c.time.slice(11,16)}${p("\\uFF1A\\u767C\\u96FB ",": ")}${T(k)} ${oe()}${p("\\uFF0C\\u518D\\u751F\\u80FD\\u6E90 ",", renewables ")}${r(j/k*100,".1f")}%`+p("\\uFF08\\u592A\\u967D\\u80FD "," (solar ")+`${r(g.solar/k*100,".1f")}%`+p("\\uFF09",")");d+=`<rect x="${r(x(E)-y/2,".1f")}" y="${A}" width="${r(y,".1f")}" height="${L-A-J}" class="hit" tabindex="0" data-tip="${O(P)}"/>`}),d+=ae(x,[[0,"0"],[6,"6"],[12,"12"],[18,"18"],[23,"23"+p(" \\u6642","h")]]),d}function it(e){let t=[];if(e.length){let a=[],n="",o=e[e.length-1][0];for(let[i,h,s]of[["90",p("90 \\u5929","90 days"),90],["365",p("1 \\u5E74","1 year"),365],["all",p("\\u5168\\u90E8","All"),99999]]){let l=o.add(-s).key(),y=e.filter($=>$[0].key()>l);a.push([i,h]),n+=`<svg class="chart bd" viewBox="0 0 ${N} ${L}" role="img" data-pane="${i}"${i==="90"?"":" hidden"} aria-label="${O(p("\\u6BCF\\u65E5\\u5C16\\u5CF0\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","Daily operating reserve at peak"))}">${at(y)}</svg>`}t.push(`<section class="box"><h2>${p("\\u6BCF\\u5929\\u7684\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","Operating reserve each day")}</h2>`+nt(\'data-swap aria-label="\'+p("\\u671F\\u9593","Period")+\'"\',a,"90")+`<p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5929\\u6578\\u5B57","Hover or tap the chart to see each day")}</p>${n}<p class="note">${p("\\u6BCF\\u5929\\u7528\\u96FB\\u5C16\\u5CF0\\u6642\\u6BB5\\u7684\\u5099\\u8F49\\u5BB9\\u91CF\\u7387\\uFF08\\u53F0\\u96FB\\u516C\\u5E03\\u7684\\u5BE6\\u7E3E\\uFF09\\u3002\\u865B\\u7DDA\\u662F\\u9EC3\\u71C8\\uFF0810%\\uFF09\\u548C\\u6A58\\u71C8\\uFF086%\\uFF09\\u7684\\u754C\\u7DDA\\u3002","Reserve margin at each day\\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.")}</p></section>`)}return t.join("")}function Je(e,t,a,n,o,i,h,s,l,y){let $=a.units,x=a.time,v=_.iso(x.slice(0,10)),b=new Map,d=f=>b.has(f)?b.get(f):0;for(let f of $)b.set(f.fuel,d(f.fuel)+(f.mw||0));let w=ee([...b].filter(([f])=>f!=="storage_load").map(([,f])=>f)),c=w+d("storage_load"),u=ee([...Ge].map(f=>d(f))),g=Y.filter(f=>d(f[0])>.5).sort((f,M)=>d(M[0])-d(f[0])),k=x.slice(11,16),E=m.EN?`${te[v.month-1]} ${v.day}, ${k}`:m.JA?`${v.month}\\u6708${v.day}\\u65E5 ${k}`:m.KO?`${v.month}\\uC6D4 ${v.day}\\uC77C ${k}`:`${v.month} \\u6708 ${v.day} \\u65E5 ${k}`,C=g.map(([f,,,,M])=>`<span style="width:${r(d(f)/w*100,".2f")}%;background:${M}" title="${O(pe(f))}"></span>`).join(""),j=g.map(([f,,,,M])=>`<li><span class="nm"><i style="background:${M}"></i>${O(pe(f))}</span><span class="track"><span class="fill" style="width:${r(d(f)/d(g[0][0])*100,".1f")}%;background:${M}"></span></span><span class="val">${T(d(f),m.EN?2:1)}<small>${r(d(f)/w*100,".1f")}%</small></span></li>`).join(""),P=-d("storage_load"),q=`<section class="box hero"><h2>${p("\\u73FE\\u5728\\u7528\\u96FB","Power demand right now")}</h2><div class="v">${T(c)}<small>${oe()}</small></div><div class="sub">${E}${p("\\u30FB\\u518D\\u751F\\u80FD\\u6E90 "," \\xB7 renewables ")}<b>${r(u/w*100,".1f")}%</b>${p("\\u30FB\\u71C3\\u6C23 "," \\xB7 gas ")}<b>${r(d("lng")/w*100,".1f")}%</b>${p("\\u30FB\\u71C3\\u7164 "," \\xB7 coal ")}<b>${r(d("coal")/w*100,".1f")}%</b></div><div class="mix" aria-hidden="true">${C}</div><ul class="hbars">${j}</ul>`+(P>.5?`<p class="note">${p(`\\u53E6\\u6709 ${T(P)} \\u842C\\u74E9\\u7528\\u4F86\\u66FF\\u5132\\u80FD\\u5145\\u96FB\\uFF08\\u62BD\\u84C4\\u3001\\u96FB\\u6C60\\uFF09\\uFF0C\\u5DF2\\u5F9E\\u7528\\u96FB\\u6263\\u9664\\u3002`,`Another ${T(P,2)} GW is charging storage (pumped hydro, batteries) and is not counted as demand.`,`\\u3053\\u306E\\u307B\\u304B ${T(P)} \\u4E07kW \\u3092\\u84C4\\u96FB\\uFF08\\u63DA\\u6C34\\u30FB\\u96FB\\u6C60\\uFF09\\u306E\\u5145\\u96FB\\u306B\\u4F7F\\u3063\\u3066\\u304A\\u308A\\u3001\\u9700\\u8981\\u304B\\u3089\\u306F\\u9664\\u3044\\u3066\\u3044\\u307E\\u3059\\u3002`,`\\uC774 \\uBC16\\uC5D0 ${T(P)}\\uB9CC kW\\uB294 \\uC5D0\\uB108\\uC9C0\\uC800\\uC7A5(\\uC591\\uC218\\xB7\\uBC30\\uD130\\uB9AC) \\uCDA9\\uC804\\uC5D0 \\uC4F0\\uC774\\uBA70 \\uC218\\uC694\\uC5D0\\uC11C \\uC81C\\uC678\\uD588\\uC2B5\\uB2C8\\uB2E4.`)}</p>`:"")+`<p class="note">${p("\\u5404\\u985E\\u6A5F\\u7D44\\u6DE8\\u767C\\u96FB\\u91CF\\u52A0\\u7E3D\\uFF0C\\u53F0\\u96FB\\u6BCF 10 \\u5206\\u9418\\u66F4\\u65B0\\uFF0C\\u672C\\u7AD9\\u6BCF\\u5C0F\\u6642\\u6293\\u4E00\\u6B21\\u3002\\u6C11\\u71DF\\u96FB\\u5EE0\\u4F75\\u5165\\u540C\\u71C3\\u6599\\u3002","Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.")}</p></section>`,se="";if(n.length){let[f,M,B]=n[n.length-1],D=he(B,M),ce=i.filter(([G,K])=>G.key()>f.key()&&K.rate!==null&&K.rate!==void 0).map(([G,K])=>`<tr><td>${H(G)}</td><td>${$e(he(K.rate,K.reserve===void 0?null:K.reserve))}${r(K.rate,".2f")}%</td><td class="n">${T((K.peak||0)*10,m.EN?1:0)}</td><td class="n rs">${T((K.reserve||0)*10,m.EN?2:0)}</td></tr>`).join("");se=`<section class="box hero"><h2>${p("\\u4F9B\\u96FB\\u71C8\\u865F","Power supply light")}</h2><div class="sub">${p(`${H(f)}\\u5C16\\u5CF0\\u6642\\u6BB5`,`Peak hours, ${H(f)}`,`${H(f)}\\u306E\\u30D4\\u30FC\\u30AF\\u6642`,`${H(f)} \\uD53C\\uD06C \\uC2DC\\uAC04`)}</div><div class="lightnow">${$e(D)}<b>${O(je(D))}</b></div><div class="v" style="margin-top:6px">${r(B,".2f")}<small>% ${p("\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","operating reserve")}</small></div><div class="sub">${p("\\u5099\\u8F49\\u5BB9\\u91CF ","Reserve ")}<b>${T(M*10)}</b> ${oe()}</div>`+(ce?`<div class="plwrap"><table class="fc"><thead><tr><th>${p("\\u672A\\u4F86\\u4E00\\u9031\\uFF08\\u53F0\\u96FB\\u9810\\u4F30\\uFF09","Next 7 days (Taipower forecast)")}</th><th>${p("\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","Reserve")}</th><th class="n">${p("\\u5C16\\u5CF0\\u7528\\u96FB","Peak demand")}</th><th class="n rs">${p("\\u5099\\u8F49\\u5BB9\\u91CF","Reserve","\\u4E88\\u5099\\u529B","\\uC6B4\\uC601\\uC608\\uBE44\\uB825")}</th></tr></thead><tbody>${ce}</tbody></table></div>`:"")+\'<p class="note">\'+R.map(G=>`${$e(G)} ${m.EN?G[3]:m.JA?G[6]:m.KO?Pe[G[0]][0]:G[1]}`).join("\\u3000")+`</p><p class="note">${p("\\u71C8\\u865F\\u4F9D\\u53F0\\u96FB\\u6A19\\u6E96\\uFF1A\\u5099\\u8F49\\u5BB9\\u91CF\\u7387 10% \\u4EE5\\u4E0A\\u7DA0\\u71C8\\u30016\\uFF5E10% \\u9EC3\\u71C8\\u30016% \\u4EE5\\u4E0B\\u6A58\\u71C8\\uFF1B\\u5099\\u8F49\\u5BB9\\u91CF 90 \\u842C\\u74E9\\u4EE5\\u4E0B\\u7D05\\u71C8\\u300150 \\u842C\\u74E9\\u4EE5\\u4E0B\\u9ED1\\u71C8\\u3002\\u55AE\\u4F4D\\uFF1A\\u842C\\u74E9\\u3002","Lights follow Taipower\\u2019s rules: reserve margin 10% or more is green, 6\\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.")}</p></section>`}let I=[],X=y&&y.reserve!==void 0?y.reserve:it(n);X&&I.push(X);let ye=st(h,x.slice(0,10)),ue=Y.filter(([f])=>d(f)>.5).map(([f,,,,M])=>`<span class="sq" style="background:${M}"></span>${O(pe(f))}`).join("");if(I.push(`<section class="box"><h2>${p("\\u4ECA\\u5929\\u6BCF\\u5C0F\\u6642\\u7684\\u767C\\u96FB","Today\\u2019s generation, hour by hour")}</h2>`+(ye?`<p class="legend">${ue}</p><p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u9577\\u689D\\u770B\\u6BCF\\u5C0F\\u6642\\u6578\\u5B57\\uFF08\\u55AE\\u4F4D\\uFF1A\\u842C\\u74E9\\uFF09","Hover or tap a bar for that hour (GW)")}</p><svg class="chart bd" viewBox="0 0 ${N} ${L}" role="img" aria-label="${O(p("\\u4ECA\\u5929\\u6BCF\\u5C0F\\u6642\\u767C\\u96FB\\u7D44\\u6210","Generation mix by hour today"))}">${ye}</svg>`:`<p class="note">${p("\\u672C\\u7AD9\\u5F9E 2026 \\u5E74 10 \\u6708\\u8D77\\u6BCF\\u5C0F\\u6642\\u8A18\\u9304\\u4E00\\u6B21\\u5404\\u985E\\u767C\\u96FB\\u91CF\\uFF0C\\u4ECA\\u5929\\u8A18\\u9304\\u6EFF 3 \\u500B\\u5C0F\\u6642\\u5F8C\\u9019\\u88E1\\u6703\\u51FA\\u73FE\\u5716\\u8868\\u3002","We record the generation mix every hour; the chart appears once today has 3 hours of records.")}</p>`)+"</section>"),o.length){let f=rt(o);if(f){let B=f.includes(\'class="line y1"\');ue=`<p class="legend"><span class="k b"></span>${p("\\u6700\\u8FD1\\u4E00\\u5E74","Past year")}`+(B?`<span class="k y1"></span>${p("\\u524D\\u4E00\\u5E74\\u540C\\u4E00\\u5929","Same day a year earlier")}`:"")+"</p>";let D=H(o[o.length-1][0],!1);I.push(`<section class="box"><h2>${p("\\u6BCF\\u5929\\u7684\\u5C16\\u5CF0\\u7528\\u96FB","Peak demand each day")}</h2>${ue}<p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5929\\u6578\\u5B57\\uFF08\\u55AE\\u4F4D\\uFF1A\\u842C\\u74E9\\uFF09","Hover or tap the chart to see each day (GW)")}</p><svg class="chart bd" viewBox="0 0 ${N} ${L}" role="img" aria-label="${O(p("\\u6BCF\\u65E5\\u5C16\\u5CF0\\u8CA0\\u8F09","Daily peak demand"))}">${f}</svg><p class="note">${p(`\\u53F0\\u96FB\\u6BCF\\u65E5\\u5C16\\u5CF0\\u8CA0\\u8F09\\uFF0C\\u76EE\\u524D\\u516C\\u5E03\\u5230 ${D}\\u3002`,`Taipower daily peak load, published up to ${D}.`,`\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u65E5\\u5225\\u6700\\u5927\\u96FB\\u529B\\u3002${D}\\u307E\\u3067\\u516C\\u8868\\u6E08\\u307F\\u3002`,`\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC\\uC758 \\uC77C\\uBCC4 \\uCD5C\\uB300\\uC804\\uB825. ${D}\\uAE4C\\uC9C0 \\uACF5\\uAC1C.`)}</p></section>`)}let[M]=ot(o);M&&I.push(`<section class="box"><h2>${p("\\u6BCF\\u6708\\u7528\\u96FB\\u91CF","Electricity used each month")}</h2><p class="legend"><span class="sq" style="background:var(--ind)"></span>${p("\\u5DE5\\u696D","Industry")}<span class="sq" style="background:var(--home)"></span>${p("\\u6C11\\u751F\\uFF08\\u4F4F\\u5B85\\u3001\\u5546\\u696D\\uFF09","Homes and businesses")}</p><p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u9577\\u689D\\u770B\\u6BCF\\u6708\\u6578\\u5B57\\uFF08\\u55AE\\u4F4D\\uFF1A\\u5104\\u5EA6\\uFF09","Hover or tap a bar for each month (TWh)")}</p><svg class="chart bd" viewBox="0 0 ${N} ${L}" role="img" aria-label="${O(p("\\u6BCF\\u6708\\u5DE5\\u696D\\u8207\\u6C11\\u751F\\u7528\\u96FB","Monthly industrial and residential use"))}">${M}</svg><p class="note">${p("\\u53F0\\u96FB\\u6BCF\\u65E5\\u5DE5\\u696D\\u3001\\u6C11\\u751F\\u7528\\u96FB\\u52A0\\u7E3D\\uFF0C\\u53EA\\u5217\\u8CC7\\u6599\\u5B8C\\u6574\\u7684\\u6708\\u4EFD\\u3002","Sum of Taipower daily industrial and residential use; complete months only.")}</p></section>`)}let be=tt($),ve="";be.forEach((f,M)=>{let B=Y.find(([K])=>K===f.fuel),D=B?B[4]:"#999",ce=m.KO?Fe[f.name]||(de[f.name]!==void 0?de[f.name]:f.name):m.EN&&de[f.name]!==void 0?de[f.name]:f.name,G=f.cap&&f.mw<=f.cap*1.2?`${r(f.mw/f.cap*100,".0f")}%`:"\\u2013";ve+=`<tr${M>=15?" hidden":""} class="${M>=15?"x":""}"><td class="r">${M+1}</td><td><i style="background:${D}"></i>${O(ce)}</td><td>${O(pe(f.fuel))}</td><td class="n">${T(f.mw)}</td><td class="n cap">${G}</td><td class="nt">${m.EN||m.JA||m.KO?"":O([...f.notes].sort().join("\\u3001"))}</td></tr>`});let V=be.length;I.push(`<section class="box wide"><h2>${p("\\u5404\\u96FB\\u5EE0\\u73FE\\u5728\\u767C\\u96FB","Power plants right now")}</h2><div class="plwrap"><table class="pl"><thead><tr><th></th><th>${p("\\u96FB\\u5EE0","Plant")}</th><th>${p("\\u985E\\u5225","Type")}</th><th class="n">${p("\\u767C\\u96FB\\uFF08\\u842C\\u74E9\\uFF09","Output (GW)")}</th><th class="n cap">${p("\\u51FA\\u529B","Load")}</th><th>${m.EN||m.JA||m.KO?"":"\\u5099\\u8A3B"}</th></tr></thead><tbody>${ve}</tbody></table></div>`+(V>15?`<button type="button" class="seg-more" onclick="this.parentNode.querySelectorAll(\'tr.x\').forEach(function(r){r.hidden=false});this.remove()" style="margin-top:8px;font:inherit;font-size:14px;border:1px solid var(--line);background:var(--surface);color:var(--fg);border-radius:999px;padding:6px 14px;cursor:pointer">${p(`\\u770B\\u5168\\u90E8 ${V} \\u5EA7`,`Show all ${V}`,`\\u5168 ${V} \\u304B\\u6240\\u3092\\u898B\\u308B`,`\\uC804\\uCCB4 ${V}\\uACF3 \\uBCF4\\uAE30`)}</button>`:"")+`<p class="note">${p("\\u540C\\u4E00\\u96FB\\u5EE0\\u7684\\u6A5F\\u7D44\\u5408\\u4F75\\u8A08\\u7B97\\uFF1B\\u51FA\\u529B\\uFF1D\\u767C\\u96FB\\xF7\\u88DD\\u7F6E\\u5BB9\\u91CF\\u3002\\u5099\\u8A3B\\u70BA\\u53F0\\u96FB\\u6A19\\u793A\\uFF08\\u6B72\\u4FEE\\u3001\\u6AA2\\u4FEE\\u3001\\u74B0\\u4FDD\\u505C\\u6A5F\\u7B49\\uFF09\\u3002","Units at the same plant are combined. Load = output \\xF7 installed capacity.")}</p></section>`);let fe="power/",xe=`${et}/${Me[m.LANG]}${fe}`,ie=n.length?`${r(n[n.length-1][2],".2f")}%`:"",le=r(u/w*100,".1f"),U,z,Z;return m.EN?(U="Taiwan Electricity Today: Live Power Demand, Operating Reserve and Energy Mix | Taiwan Data",z=`Taiwan\'s power demand right now (${T(c)} GW), the official supply light and operating reserve (${ie} yesterday), Taipower\'s 7-day forecast, and the live mix of gas, coal, solar, wind and hydro (renewables ${le}%). Updated hourly.`,Z=`<div>Source: Taiwan Power Company (Taipower) open data: live generation by unit, daily operating reserve, daily supply and demand, and the 7-day forecast. This page refreshes hourly.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):m.JA?(U="\\u53F0\\u6E7E\\u306E\\u96FB\\u529B\\u9700\\u7D66\\uFF1A\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u306E\\u96FB\\u529B\\u9700\\u8981\\u30FB\\u4E88\\u5099\\u7387\\u30FB\\u96FB\\u6E90\\u69CB\\u6210\\uFF5CTaiwan Data",z=`\\u53F0\\u6E7E\\u306E\\u3044\\u307E\\u306E\\u96FB\\u529B\\u9700\\u8981 ${T(c)} \\u4E07kW\\u3001\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u9700\\u7D66\\u30E9\\u30F3\\u30D7\\u3068\\u6628\\u65E5\\u306E\\u4E88\\u5099\\u7387\\uFF08${ie}\\uFF09\\u3001\\u4ECA\\u5F8C1\\u9031\\u9593\\u306E\\u898B\\u901A\\u3057\\u3001LNG\\u30FB\\u77F3\\u70AD\\u30FB\\u592A\\u967D\\u5149\\u30FB\\u98A8\\u529B\\u30FB\\u6C34\\u529B\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u96FB\\u6E90\\u69CB\\u6210\\uFF08\\u518D\\u30A8\\u30CD ${le}%\\uFF09\\u3068\\u767A\\u96FB\\u6240\\u5225\\u306E\\u51FA\\u529B\\u30021\\u6642\\u9593\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3002`,Z=`<div>\\u51FA\\u5178\\uFF1A\\u53F0\\u6E7E\\u96FB\\u529B\\u516C\\u53F8\\uFF08\\u53F0\\u6E7E\\u96FB\\u529B\\uFF09\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\uFF08\\u767A\\u96FB\\u6A5F\\u5225\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u51FA\\u529B\\u3001\\u65E5\\u5225\\u4E88\\u5099\\u7387\\u3001\\u904E\\u53BB\\u306E\\u96FB\\u529B\\u9700\\u7D66\\u3001\\u4ECA\\u5F8C1\\u9031\\u9593\\u306E\\u9700\\u7D66\\u898B\\u901A\\u3057\\uFF09\\u3002\\u3053\\u306E\\u30DA\\u30FC\\u30B8\\u306F1\\u6642\\u9593\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3057\\u307E\\u3059\\u3002</div>\n    <div>${F.ja.FOOT}</div>`):m.KO?(U="\\uB300\\uB9CC \\uC804\\uB825 \\uC218\\uAE09: \\uC2E4\\uC2DC\\uAC04 \\uC804\\uB825 \\uC218\\uC694, \\uC6B4\\uC601\\uC608\\uBE44\\uC728, \\uC804\\uC6D0 \\uAD6C\\uC131 | Taiwan Data",z=`\\uB300\\uB9CC\\uC758 \\uD604\\uC7AC \\uC804\\uB825 \\uC218\\uC694 ${T(c)}\\uB9CC kW, \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uC218\\uAE09 \\uC2E0\\uD638\\uC640 \\uC5B4\\uC81C \\uC6B4\\uC601\\uC608\\uBE44\\uC728(${ie}), \\uD5A5\\uD6C4 1\\uC8FC\\uC77C \\uC804\\uB9DD, \\uAC00\\uC2A4\\xB7\\uC11D\\uD0C4\\xB7\\uD0DC\\uC591\\uAD11\\xB7\\uD48D\\uB825\\xB7\\uC218\\uB825\\uC758 \\uC2E4\\uC2DC\\uAC04 \\uC804\\uC6D0 \\uAD6C\\uC131(\\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0 ${le}%)\\uACFC \\uBC1C\\uC804\\uC18C\\uBCC4 \\uCD9C\\uB825. \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8.`,Z=`<div>\\uCD9C\\uCC98: \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC(\\u53F0\\u7063\\u96FB\\u529B\\u516C\\u53F8) \\uACF5\\uACF5\\uB370\\uC774\\uD130(\\uBC1C\\uC804\\uAE30\\uBCC4 \\uC2E4\\uC2DC\\uAC04 \\uCD9C\\uB825, \\uC77C\\uBCC4 \\uC6B4\\uC601\\uC608\\uBE44\\uC728, \\uACFC\\uAC70 \\uC804\\uB825 \\uC218\\uAE09, \\uD5A5\\uD6C4 1\\uC8FC\\uC77C \\uC218\\uAE09 \\uC804\\uB9DD). \\uC774 \\uD398\\uC774\\uC9C0\\uB294 \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8\\uB429\\uB2C8\\uB2E4.</div>\n    <div>${F.ko.FOOT}</div>`):(U="\\u4ECA\\u65E5\\u96FB\\u529B\\uFF1A\\u53F0\\u7063\\u5373\\u6642\\u7528\\u96FB\\u3001\\u5099\\u8F49\\u5BB9\\u91CF\\u7387\\u3001\\u4F9B\\u96FB\\u71C8\\u865F\\u3001\\u767C\\u96FB\\u4F86\\u6E90\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA",z=`\\u53F0\\u7063\\u73FE\\u5728\\u7528\\u96FB ${T(c)} \\u842C\\u74E9\\uFF0C\\u6628\\u5929\\u5C16\\u5CF0\\u5099\\u8F49\\u5BB9\\u91CF\\u7387 ${ie}\\u3002\\u53F0\\u96FB\\u4F9B\\u96FB\\u71C8\\u865F\\u3001\\u672A\\u4F86\\u4E00\\u9031\\u9810\\u4F30\\u3001\\u71C3\\u6C23\\u3001\\u71C3\\u7164\\u3001\\u592A\\u967D\\u80FD\\u3001\\u98A8\\u529B\\u3001\\u6C34\\u529B\\u5373\\u6642\\u767C\\u96FB\\u4F54\\u6BD4\\uFF08\\u518D\\u751F\\u80FD\\u6E90 ${le}%\\uFF09\\u8207\\u5404\\u96FB\\u5EE0\\u767C\\u96FB\\uFF0C\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\u3002`,Z=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u53F0\\u7063\\u96FB\\u529B\\u516C\\u53F8\\u958B\\u653E\\u8CC7\\u6599\\uFF08\\u5404\\u6A5F\\u7D44\\u5373\\u6642\\u767C\\u96FB\\u91CF\\u3001\\u6BCF\\u65E5\\u5099\\u8F49\\u5BB9\\u91CF\\u7387\\u3001\\u904E\\u53BB\\u96FB\\u529B\\u4F9B\\u9700\\u8CC7\\u8A0A\\u3001\\u672A\\u4F86\\u4E00\\u9031\\u96FB\\u529B\\u4F9B\\u9700\\u9810\\u6E2C\\uFF09\\u3002\\u672C\\u9801\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`),{html:`${e(U,z,xe,"og.png",m.LANG,"/"+fe)}\n<body>\n<style>${ze}</style>\n${t(m.LANG,"/"+fe)}\n<div class="wrap">\n  <div class="top">${q}${se}</div>\n  <div class="grid">${I.join("")}</div>\n  <footer>\n    ${Z}\n  </footer>\n</div>\n${Ye}\n</body>\n</html>\n`,title:U,desc:z,url:xe}}(async function(){try{let e=location.pathname.split("/")[1],t={en:"en",jp:"ja",kr:"ko"}[e]||"zh",a="/data/power/",n=k=>fetch(a+k,{cache:"no-cache"}).then(E=>E.ok?E.text():null),o=await n("latest.json");if(!o)return;let i=JSON.parse(o).time.slice(0,7),[h,s,l,y]=await Promise.all(["reserve.csv","daily.csv","forecast.csv","hourly/"+i+".csv"].map(n));if(!h||!s)return;Ke(t);let $={"latest.json":o,"reserve.csv":h,"daily.csv":s,"forecast.csv":l||`date\n`,hourly:y?[y]:[]},{html:x,desc:v}=Je(()=>"",()=>"",...De($),null,null),b=x.indexOf(\'<div class="wrap">\'),d=x.indexOf(`\n`+F.power.JS),w=document.querySelector(".wrap");if(b<0||d<0||!w)return;let c=document.createElement("div");c.innerHTML=x.slice(b,d);let u=c.firstElementChild;if(!u)return;w.replaceWith(u);for(let k of[\'meta[name="description"]\',\'meta[property="og:description"]\']){let E=document.querySelector(k);E&&E.setAttribute("content",v)}let g=document.createElement("script");g.textContent=F.power.JS.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(g)}catch(e){console.log("\\u96FB\\u529B\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",e)}})();})();\n';

// build/client_home.txt
var client_home_default = '(()=>{var M=e=>e.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function v(e,n){let r=Math.abs(e),a=r.toFixed(n),s=r*10**n,o=s-Math.floor(s);if(o<.4999||o>.5001)return a;let c=Math.abs(e).toFixed(Math.min(100,n+30)),l=c.slice(c.indexOf(".")+1+n);if(/^50*$/.test(l)){let t=c.slice(0,c.indexOf(".")+(n?1+n:0));a=Number(t.replace(".","").slice(-1))%2===0?t:Math.abs(e).toFixed(n)}return a}function U(e,n=6){if(n===6&&e>=1e-4&&e<1e6){let l=String(e);if(!l.includes("e")&&l.replace(".","").replace(/^0+/,"").length<=6)return l;let t=Math.floor(Math.log10(e));10**t>e?t--:10**(t+1)<=e&&t++;let i=v(e,5-t);if(i.indexOf(".")<0?i.length<=6:i.indexOf(".")<=6)return i.includes(".")&&(i=i.replace(/0+$/,"").replace(/\\.$/,"")),i}if(e===0)return Object.is(e,-0)?"-0":"0";if(!Number.isFinite(e))return e>0?"inf":e<0?"-inf":"nan";let r=e<0;e=Math.abs(e);let[a,s]=e.toExponential(n-1).split("e"),o=Number(s),c;return o>=-4&&o<n?(c=v(e,n-1-o),c.includes(".")&&(c=c.replace(/0+$/,"").replace(/\\.$/,""))):c=(a.includes(".")?a.replace(/0+$/,"").replace(/\\.$/,""):a)+"e"+(o<0?"-":"+")+String(Math.abs(o)).padStart(2,"0"),(r?"-":"")+c}var T=new Map;function f(e,n){let r=T.get(n);if(!r){if(r=n.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!r)throw new Error("fmt spec "+n);T.set(n,r)}let[,a,s,o,c,l]=r,t,i=e<0||Object.is(e,-0);if(l==="f"||l==="%"){let p=l==="%"?e*100:e;if(t=v(p,c===void 0?6:Number(c)),i=p>0||p===0&&!Object.is(p,-0)?!1:p<0&&Number(t.replace(/[^1-9]/g,""))!==0?!0:Object.is(p,-0)||p<0,o){let[u,d]=t.split(".");t=M(u)+(d!==void 0?"."+d:"")}l==="%"&&(t+="%")}else if(l==="g"){if(t=U(Math.abs(e),c===void 0?6:Math.max(1,Number(c))),o){let[p,u]=t.split(".");t=(p.includes("e")?p:M(p))+(u!==void 0?"."+u:"")}}else{if(!Number.isInteger(e))throw new Error("fmt int "+e+" "+n);t=String(Math.abs(e)),o&&(t=M(t))}return i&&(t="-"+t),s&&t.length<Number(s)&&(t=a?i?"-"+t.slice(1).padStart(Number(s)-1,"0"):t.padStart(Number(s),"0"):t.padStart(Number(s))),t}var A=/[&<>"\']/,$=e=>A.test(e=String(e))?e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):e;function b(e){if(!e)return[];let n=e.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(a=>a.length);if(!n.length)return[];let r=y(n[0]);return n.slice(1).map(a=>{let s=y(a),o={};return r.forEach((c,l)=>o[c]=s[l]===void 0?"":s[l]),o})}function y(e){if(!e.includes(\'"\'))return e.split(",");let n=[],r="",a=!1;for(let s=0;s<e.length;s++){let o=e[s];a?o===\'"\'?e[s+1]===\'"\'?(r+=\'"\',s++):a=!1:r+=o:o===\'"\'?a=!0:o===","?(n.push(r),r=""):r+=o}return n.push(r),n}function g(e){let n=0,r=0;for(let a of e){let s=n+a;r+=Math.abs(n)>=Math.abs(a)?n-s+a:a-s+n,n=s}return r&&Number.isFinite(r)?n+r:n}var O=new Set(["10201","10205","10401","10405","10501","10601","20101","20201","20202","20501","20502","20503","20509","30301","30401","30501","30502","30503","30802","30901","31201"]),J=["nuclear","coal","lng","cogen","oil","solar","wind","hydro","other","storage"],z=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],x=e=>{let n=Number(String(e).trim());return String(e).trim()===""||Number.isNaN(n)?null:n},H={zh:{power:e=>`${f(e,",.0f")}<small>\\u842C\\u74E9</small>`,pt:" \\u500B\\u767E\\u5206\\u9EDE",lights:{green:"\\u7DA0\\u71C8",yellow:"\\u9EC3\\u71C8",orange:"\\u6A58\\u71C8"},reserve:"\\u5099\\u8F49\\u5BB9\\u91CF\\u7387",vs_ly:"\\u6BD4\\u53BB\\u5E74\\u540C\\u671F",updated:"\\u8CC7\\u6599\\u66F4\\u65B0"},en:{power:e=>`${f(e/100,",.1f")}<small>GW</small>`,pt:" pts",lights:{green:"Green",yellow:"Yellow",orange:"Orange"},reserve:"Operating reserve",vs_ly:"vs. a year ago",updated:"Updated"},ja:{power:e=>`${f(e,",.0f")}<small>\\u4E07kW</small>`,pt:"\\u30DD\\u30A4\\u30F3\\u30C8",lights:{green:"\\u7DD1",yellow:"\\u9EC4",orange:"\\u6A59"},reserve:"\\u4E88\\u5099\\u7387",vs_ly:"\\u524D\\u5E74\\u540C\\u671F\\u6BD4",updated:"\\u30C7\\u30FC\\u30BF\\u66F4\\u65B0"},ko:{power:e=>`${f(e,",.0f")}<small>\\uB9CC kW</small>`,pt:"%p",lights:{green:"\\uCD08\\uB85D",yellow:"\\uB178\\uB791",orange:"\\uC8FC\\uD669"},reserve:"\\uC6B4\\uC601\\uC608\\uBE44\\uC728",vs_ly:"\\uC804\\uB144 \\uB3D9\\uAE30 \\uB300\\uBE44",updated:"\\uB370\\uC774\\uD130 \\uC5C5\\uB370\\uC774\\uD2B8"}};function N(e,n){let r=Number(n.slice(5,7)),a=Number(n.slice(8,10)),s=n.slice(11,16);return e==="en"?`${z[r-1]} ${a}, ${s}`:`${r}/${a} ${s}`}function j(e,n=140,r=44){if(e.length<2)return"";let a=Math.min(...e),o=Math.max(...e)-a||1,c=e.map((p,u)=>[3+u*(n-9)/(e.length-1),5+(r-12)*(1-(p-a)/o)]),l=c.map(([p,u])=>`${f(p,".1f")},${f(u,".1f")}`).join(" "),[t,i]=c[c.length-1];return`<svg class="chart" viewBox="0 0 ${n} ${r}" preserveAspectRatio="none" aria-hidden="true"><path class="base" d="M0 ${r-.5}H${n}"/><polygon class="area" points="3,${r-1} ${l} ${f(t,".1f")},${r-1}"/><polyline class="ln" points="${l}"/><path class="pt" d="M${f(t,".1f")} ${f(i,".1f")}h0"/></svg>`}function L(e,n,r="%",a=1){if(e==null)return"";let[s,o]=e>.05?["up","\\u25B2"]:e<-.05?["down","\\u25BC"]:["flat","\\u25B6"];return`<span class="chg"><b class="chip ${s}">${o} ${f(Math.abs(e),`.${a}f`)}${r}</b>${$(n)}</span>`}function V(e,n){e=e.replace(/^\\uFEFF/,"");let r=e.indexOf(`\n`),a=y(e.slice(0,r).replace(/\\r$/,"")),s=a.indexOf("date"),o=a.indexOf("id"),c=a.indexOf("percent"),l=a.indexOf("capacity"),t=new Set,i=e.length,p=r+1;for(;i>r+1;){let u=e.lastIndexOf(`\n`,i-1),d=e.slice(u+1,i).replace(/\\r$/,"");if(d){let h=y(d);if(O.has(h[o])&&h[c]&&h[l]&&Number(h[c])>=0&&!t.has(h[s])){if(t.size===n){p=i+1;break}t.add(h[s])}}i=u}return e.slice(0,r+1)+e.slice(p)}function F(e,n){let r=JSON.parse(e),a=r.reservoirs.filter(t=>O.has(t.id)&&t.percent!==null&&t.percent!==void 0&&t.percent>=0&&!t.suspect&&t.capacity).map(t=>({...t,percent:Math.min(t.percent,100),last_year_percent:t.last_year_percent===null||t.last_year_percent===void 0?null:Math.min(t.last_year_percent,100)})),s=g(a.map(t=>t.capacity)),o=a.filter(t=>t.last_year_percent!==null),c=new Map;for(let t of b(V(n,30)))if(O.has(t.id)&&t.percent&&t.capacity&&Number(t.percent)>=0){c.has(t.date)||c.set(t.date,[0,0]);let i=c.get(t.date);i[0]+=Math.min(Number(t.percent),100)*Number(t.capacity),i[1]+=Number(t.capacity)}let l=[...c.keys()].sort().slice(-30);return{pct:g(a.map(t=>t.percent*t.capacity))/s,last_year:o.length?g(o.map(t=>t.last_year_percent*t.capacity))/g(o.map(t=>t.capacity)):null,when:a.map(t=>t.observed_at).reduce((t,i)=>i>t?i:t),spark:l.map(t=>c.get(t)[0]/c.get(t)[1]),generated_at:r.generated_at}}function D(e,n,r){let a=JSON.parse(e),s=b(n),o=s[s.length-1],c=a.time.slice(0,10),l=r?b(r).filter(i=>i.time.startsWith(c)).map(i=>g(J.map(p=>x(i[p]||0)))/10):[],t=Number(o.rate);return{now:g(a.units.map(i=>i.mw||0))/10,when:a.time,rate:t,light:t>=10?"green":t>=6?"yellow":"orange",spark:l}}function E(e,n,r){let a=H[e];return{reservoir:{num:`${f(n.pct,".1f")}<small>%</small>`,chg:L(n.last_year!==null?n.pct-n.last_year:null,a.vs_ly,a.pt),chart:j(n.spark),when:N(e,n.when)},power:{num:a.power(r.now),chg:`<span class="chg"><b class="chip ok"><i class="lamp ${r.light}"></i>${a.lights[r.light]}</b>${$(a.reserve)} ${f(r.rate,".1f")}%</span>`,chart:j(r.spark),when:N(e,r.when)},updated:n.generated_at?`${a.updated} ${$(N(e,n.generated_at))}`:null}}(async function(){try{let e=location.pathname.split("/")[1],n={en:"en",jp:"ja",kr:"ko"}[e]||"zh",r=h=>fetch("/data/"+h,{cache:"no-cache"}).then(m=>m.ok?m.text():null).catch(()=>null),[a,s,o,c]=await Promise.all(["latest.json","history.csv","power/latest.json","power/reserve.csv"].map(r)),l=null;o&&(l=await r("power/hourly/"+JSON.parse(o).time.slice(0,7)+".csv"));let t=a&&s?F(a,s):null,i=o&&c?D(o,c,l):null,p=E(n,t||{pct:0,last_year:null,when:"",spark:[]},i||{now:0,rate:0,light:"green",spark:[],when:""}),u=(h,m)=>{let w=document.querySelector(\'a.row[href="\'+(h==="power"?"power/":"reservoir/")+\'"]\');if(!w)return;let S=w.querySelector(".fig"),_=w.querySelector(".viz"),q=w.querySelector(".when");S.querySelector(".num").innerHTML=m.num;let C=S.querySelector(".chg");C&&C.remove(),m.chg&&S.insertAdjacentHTML("beforeend",m.chg);let k=_.querySelector("svg.chart");k&&k.remove(),_.insertAdjacentHTML("afterbegin",m.chart),q.textContent=m.when};t&&u("reservoir",p.reservoir),i&&u("power",p.power);let d=document.querySelector(".hero .meta span:nth-child(2)");t&&p.updated&&d&&(d.innerHTML=p.updated)}catch(e){console.log("\\u9996\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",e)}})();})();\n';

// build/client_reservoir.txt
var client_reservoir_default = '(()=>{var Q={ISLAND_COUNTY:{\\u6F8E\\u6E56:"\\u6F8E\\u6E56\\u7E23",\\u91D1\\u9580:"\\u91D1\\u9580\\u7E23",\\u99AC\\u7956:"\\u9023\\u6C5F\\u7E23"},TANK:[[80,"#0b4a8f"],[60,"#1f7ad6"],[40,"#5aaee8"],[-1,"#8a55dd"]],LIGHTS:{N:["\\u85CD\\u71C8","\\u6C34\\u60C5\\u6B63\\u5E38","#2f6fd6"],G:["\\u7DA0\\u71C8","\\u6C34\\u60C5\\u63D0\\u9192","#2e9d4f"],Y:["\\u9EC3\\u71C8","\\u6E1B\\u58D3\\u4F9B\\u6C34","#e2b000"],O:["\\u6A59\\u71C8","\\u6E1B\\u91CF\\u4F9B\\u6C34","#ef7d1a"],R:["\\u7D05\\u71C8","\\u5206\\u5340\\u4F9B\\u6C34","#d93a2f"]},INFO_FIELDS:[["\\u9109\\u93AE\\u5E02\\u5340\\u540D\\u7A31","\\u4F4D\\u7F6E"],["\\u6CB3\\u5DDD\\u540D\\u7A31","\\u6CB3\\u5DDD"],["\\u6A5F\\u95DC\\u540D\\u7A31","\\u7BA1\\u7406\\u6A5F\\u95DC"],["\\u578B\\u5F0F","\\u58E9\\u578B"],["\\u58E9\\u5830\\u9AD8","\\u58E9\\u9AD8\\uFF08\\u516C\\u5C3A\\uFF09"],["\\u529F\\u80FD","\\u7528\\u9014"]],CHART_MIN_DAYS:7,FOOT:{zh:"\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002",en:"An independent site, not affiliated with the government. All figures come from government open data.",ja:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",ko:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4."},MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],en:{RESERVOIRS:{"10201":"Shihmen Reservoir","10203":"Xishi Reservoir","10204":"Xinshan Reservoir","10205":"Feitsui Reservoir","10206":"Ronghua Dam","10211":"Qingtan Weir","10212":"Zhitan Dam","10401":"Baoshan Reservoir","10405":"Second Baoshan Reservoir","10501":"Yongheshan Reservoir","10503":"Dapu Reservoir","10601":"Mingde Reservoir","10802":"Luodong Weir","20101":"Liyutan Reservoir","20201":"Deji Reservoir","20202":"Shigang Dam","20405":"Shilin Weir","20501":"Wushe Reservoir","20502":"Sun Moon Lake Reservoir","20503":"Jiji Weir","20507":"Wujie Dam","20508":"Minghu Lower Reservoir","20509":"Hushan Reservoir","30301":"Renyitan Reservoir","30302":"Lantan Reservoir","30306":"Neipuzi Reservoir","30401":"Baihe Reservoir","30403":"Deyuanpi Reservoir","30501":"Wushantou Reservoir","30502":"Zengwen Reservoir","30503":"Nanhua Reservoir","30504":"Jingmian Reservoir","30601":"Hutoupi Reservoir","30602":"Yanshuipi Reservoir","30802":"Agongdian Reservoir","30803":"Fengshan Reservoir","31002":"Jiaxian Weir","31201":"Mudan Reservoir","31301":"Chenggong Reservoir","50102":"Xingren Reservoir","50103":"Dongwei Reservoir","50104":"Chikan Underground Reservoir","50105":"Xi\'an Reservoir","50106":"Qimei Reservoir","50108":"Xiaochi Reservoir","50109":"Wugou Pond","50201":"Taihu Reservoir","50202":"Tianpu Reservoir","50203":"Yangminghu Reservoir","50204":"Shanxi Reservoir","50205":"Ronghu Reservoir","50206":"Qingtian Reservoir","50207":"Jinsha Reservoir","50208":"Lianhu Reservoir","50209":"Linghu Reservoir","50210":"Xihu Reservoir","50212":"Jinhu Reservoir","50213":"Qionglin Reservoir","50214":"Lanhu Reservoir","50301":"Shengli Reservoir","50302":"Qiuguishan Reservoir","50303":"Zhuluo Dam","50304":"Chushuiwo Upper Dam","50305":"Chushuiwo Reservoir","50306":"Jinsha Reservoir (Matsu)","50307":"Jinsha No. 1 Reservoir","50308":"Banli Reservoir","50309":"Dongyong Reservoir","50310":"Houwo Reservoir"},REGIONS:{\\u5168\\u90E8:"All",\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South",\\u6771\\u90E8:"East",\\u96E2\\u5CF6:"Islands",\\u6F8E\\u6E56:"Penghu",\\u91D1\\u9580:"Kinmen",\\u99AC\\u7956:"Matsu"},COUNTIES:{\\u57FA\\u9686\\u5E02:"Keelung",\\u81FA\\u5317\\u5E02:"Taipei",\\u65B0\\u5317\\u5E02:"New Taipei",\\u6843\\u5712\\u5E02:"Taoyuan",\\u65B0\\u7AF9\\u5E02:"Hsinchu City",\\u65B0\\u7AF9\\u7E23:"Hsinchu County",\\u82D7\\u6817\\u7E23:"Miaoli",\\u81FA\\u4E2D\\u5E02:"Taichung",\\u5F70\\u5316\\u7E23:"Changhua",\\u5357\\u6295\\u7E23:"Nantou",\\u96F2\\u6797\\u7E23:"Yunlin",\\u5609\\u7FA9\\u5E02:"Chiayi City",\\u5609\\u7FA9\\u7E23:"Chiayi County",\\u81FA\\u5357\\u5E02:"Tainan",\\u9AD8\\u96C4\\u5E02:"Kaohsiung",\\u5C4F\\u6771\\u7E23:"Pingtung",\\u5B9C\\u862D\\u7E23:"Yilan",\\u82B1\\u84EE\\u7E23:"Hualien",\\u81FA\\u6771\\u7E23:"Taitung",\\u6F8E\\u6E56\\u7E23:"Penghu",\\u91D1\\u9580\\u7E23:"Kinmen",\\u9023\\u6C5F\\u7E23:"Lienchiang (Matsu)"},LIGHTS:{N:["Blue","Normal","Normal water supply"],G:["Green","Advisory","Advisory: tighter water allocation"],Y:["Yellow","Low pressure","Reduced pressure at off-peak hours"],O:["Orange","Cutbacks","Reduced supply to large users, pools, car washes"],R:["Red","Rationing","Rotating supply cuts by district, or fixed-point supply"]},DAM_TYPES:{\\u571F\\u77F3\\u58E9:"Earth and rockfill",\\u6EFE\\u58D3\\u5F0F\\u571F\\u77F3\\u58E9:"Rolled earth and rockfill",\\u6EFE\\u58D3\\u571F\\u77F3\\u58E9:"Rolled earth and rockfill",\\u571F\\u58E9:"Earthfill",\\u6EFE\\u58D3\\u5F0F\\u571F\\u58E9:"Rolled earthfill",\\u4E2D\\u592E\\u5FC3\\u5C64\\u5206\\u571F\\u58E9:"Zoned earthfill (central core)",\\u6DF7\\u51DD\\u571F\\u5FC3\\u7246\\u571F\\u58E9:"Earthfill with concrete core",\\u6DF7\\u51DD\\u571F\\u91CD\\u529B\\u58E9:"Concrete gravity",\\u6DF7\\u51DD\\u571F\\u62F1\\u58E9:"Concrete arch",\\u6DF7\\u51DD\\u571F\\u53CC\\u66F2\\u7DDA\\u62F1\\u58E9:"Concrete double-curvature arch",\\u62F1\\u5F62\\u91CD\\u529B\\u5F0F\\u6DF7\\u51DD\\u571F\\u58E9:"Concrete arch-gravity",\\u6DF7\\u51DD\\u571F\\u5830:"Concrete weir",\\u6DF7\\u51DD\\u571F\\u58E9\\u53CA\\u5806\\u77F3\\u58E9:"Concrete and rockfill"},PURPOSES:{\\u516C\\u5171\\u7D66\\u6C34:"Public water supply",\\u704C\\u6E89:"Irrigation",\\u89C0\\u5149:"Tourism",\\u767C\\u96FB:"Hydropower",\\u9632\\u6D2A:"Flood control",\\u5DE5\\u696D\\u7528\\u6C34:"Industrial water"}},ja:{RESERVOIRS:{"10201":"\\u77F3\\u9580\\u30C0\\u30E0","10203":"\\u897F\\u52E2\\u30C0\\u30E0","10204":"\\u65B0\\u5C71\\u30C0\\u30E0","10205":"\\u7FE1\\u7FE0\\u30C0\\u30E0","10206":"\\u6804\\u83EF\\u30C0\\u30E0","10211":"\\u9752\\u6F6D\\u5830","10212":"\\u76F4\\u6F6D\\u30C0\\u30E0","10401":"\\u5B9D\\u5C71\\u30C0\\u30E0","10405":"\\u5B9D\\u5C71\\u7B2C\\u4E8C\\u30C0\\u30E0","10501":"\\u6C38\\u548C\\u5C71\\u30C0\\u30E0","10503":"\\u5927\\u57D4\\u30C0\\u30E0","10601":"\\u660E\\u5FB3\\u30C0\\u30E0","10802":"\\u7F85\\u6771\\u5830","20101":"\\u9BC9\\u9B5A\\u6F6D\\u30C0\\u30E0","20201":"\\u5FB3\\u57FA\\u30C0\\u30E0","20202":"\\u77F3\\u5CA1\\u30C0\\u30E0","20405":"\\u58EB\\u6797\\u5830","20501":"\\u9727\\u793E\\u30C0\\u30E0","20502":"\\u65E5\\u6708\\u6F6D\\u30C0\\u30E0","20503":"\\u96C6\\u96C6\\u5830","20507":"\\u6B66\\u754C\\u30C0\\u30E0","20508":"\\u660E\\u6E56\\u4E0B\\u6C60\\u30C0\\u30E0","20509":"\\u6E56\\u5C71\\u30C0\\u30E0","30301":"\\u4EC1\\u7FA9\\u6F6D\\u30C0\\u30E0","30302":"\\u862D\\u6F6D\\u30C0\\u30E0","30306":"\\u5185\\u57D4\\u5B50\\u30C0\\u30E0","30401":"\\u767D\\u6CB3\\u30C0\\u30E0","30403":"\\u5FB3\\u5143\\u57E4\\u30C0\\u30E0","30501":"\\u70CF\\u5C71\\u982D\\u30C0\\u30E0","30502":"\\u66FD\\u6587\\u30C0\\u30E0","30503":"\\u5357\\u5316\\u30C0\\u30E0","30504":"\\u93E1\\u9762\\u30C0\\u30E0","30601":"\\u864E\\u982D\\u57E4\\u30C0\\u30E0","30602":"\\u5869\\u6C34\\u57E4\\u30C0\\u30E0","30802":"\\u963F\\u516C\\u5E97\\u30C0\\u30E0","30803":"\\u9CF3\\u5C71\\u30C0\\u30E0","31002":"\\u7532\\u4ED9\\u5830","31201":"\\u7261\\u4E39\\u30C0\\u30E0","31301":"\\u6210\\u529F\\u30C0\\u30E0","50102":"\\u8208\\u4EC1\\u30C0\\u30E0","50103":"\\u6771\\u885B\\u30C0\\u30E0","50104":"\\u8D64\\u5D01\\u5730\\u4E0B\\u30C0\\u30E0","50105":"\\u897F\\u5B89\\u30C0\\u30E0","50106":"\\u4E03\\u7F8E\\u30C0\\u30E0","50108":"\\u5C0F\\u6C60\\u30C0\\u30E0","50109":"\\u70CF\\u6E9D\\u8CAF\\u6C34\\u6C60","50201":"\\u592A\\u6E56\\u30C0\\u30E0","50202":"\\u7530\\u57D4\\u30C0\\u30E0","50203":"\\u967D\\u660E\\u6E56\\u30C0\\u30E0","50204":"\\u5C71\\u897F\\u30C0\\u30E0","50205":"\\u6804\\u6E56\\u30C0\\u30E0","50206":"\\u64CE\\u5929\\u30C0\\u30E0","50207":"\\u91D1\\u6C99\\u30C0\\u30E0","50208":"\\u84EE\\u6E56\\u30C0\\u30E0","50209":"\\u83F1\\u6E56\\u30C0\\u30E0","50210":"\\u897F\\u6E56\\u30C0\\u30E0","50212":"\\u91D1\\u6E56\\u30C0\\u30E0","50213":"\\u74CA\\u6797\\u30C0\\u30E0","50214":"\\u862D\\u6E56","50301":"\\u52DD\\u5229\\u30C0\\u30E0","50302":"\\u79CB\\u6842\\u5C71\\u30C0\\u30E0","50303":"\\u73E0\\u87BA\\u30C0\\u30E0","50304":"\\u5132\\u6C34\\u6C83\\u4E0A\\u30C0\\u30E0","50305":"\\u5132\\u6C34\\u6C83\\u30C0\\u30E0","50306":"\\u6D25\\u6C99\\u30C0\\u30E0","50307":"\\u6D25\\u6C99\\u4E00\\u53F7\\u30C0\\u30E0","50308":"\\u5742\\u91CC\\u30C0\\u30E0","50309":"\\u6771\\u6E67\\u30C0\\u30E0","50310":"\\u540E\\u6C83\\u30C0\\u30E0"},REGIONS:{\\u5168\\u90E8:"\\u3059\\u3079\\u3066",\\u5317\\u90E8:"\\u5317\\u90E8",\\u4E2D\\u90E8:"\\u4E2D\\u90E8",\\u5357\\u90E8:"\\u5357\\u90E8",\\u6771\\u90E8:"\\u6771\\u90E8",\\u96E2\\u5CF6:"\\u96E2\\u5CF6",\\u6F8E\\u6E56:"\\u6F8E\\u6E56",\\u91D1\\u9580:"\\u91D1\\u9580",\\u99AC\\u7956:"\\u99AC\\u7956"},COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"},LIGHTS:{N:["\\u9752\\u4FE1\\u53F7","\\u6C34\\u60C5\\u6B63\\u5E38","\\u6C34\\u60C5\\u6B63\\u5E38"],G:["\\u7DD1\\u4FE1\\u53F7","\\u6C34\\u60C5\\u6CE8\\u610F","\\u6C34\\u60C5\\u6CE8\\u610F\\uFF1A\\u6C34\\u6E90\\u306E\\u878D\\u901A\\u30FB\\u8ABF\\u6574\\u3092\\u5F37\\u5316"],Y:["\\u9EC4\\u4FE1\\u53F7","\\u6E1B\\u5727\\u7D66\\u6C34","\\u6E1B\\u5727\\u7D66\\u6C34\\uFF1A\\u4F7F\\u7528\\u306E\\u5C11\\u306A\\u3044\\u6642\\u9593\\u5E2F\\u306B\\u6C34\\u5727\\u3092\\u4E0B\\u3052\\u308B"],O:["\\u30AA\\u30EC\\u30F3\\u30B8\\u4FE1\\u53F7","\\u6E1B\\u91CF\\u7D66\\u6C34","\\u6E1B\\u91CF\\u7D66\\u6C34\\uFF1A\\u5927\\u53E3\\u5229\\u7528\\u8005\\u30FB\\u30D7\\u30FC\\u30EB\\u30FB\\u6D17\\u8ECA\\u306A\\u3069\\u3078\\u306E\\u7D66\\u6C34\\u3092\\u524A\\u6E1B"],R:["\\u8D64\\u4FE1\\u53F7","\\u533A\\u57DF\\u5225\\u7D66\\u6C34","\\u533A\\u57DF\\u5225\\u30FB\\u5B9A\\u70B9\\u7D66\\u6C34\\uFF1A\\u5730\\u533A\\u3054\\u3068\\u306E\\u8F2A\\u756A\\u65AD\\u6C34\\u3001\\u307E\\u305F\\u306F\\u7D66\\u6C34\\u6240\\u3067\\u306E\\u7D66\\u6C34"]},DAM_TYPES:{\\u571F\\u77F3\\u58E9:"\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0\\uFF08\\u571F\\u30FB\\u5CA9\\uFF09",\\u6EFE\\u58D3\\u5F0F\\u571F\\u77F3\\u58E9:"\\u8EE2\\u5727\\u5F0F\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0",\\u6EFE\\u58D3\\u571F\\u77F3\\u58E9:"\\u8EE2\\u5727\\u5F0F\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0",\\u571F\\u58E9:"\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u6EFE\\u58D3\\u5F0F\\u571F\\u58E9:"\\u8EE2\\u5727\\u5F0F\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u4E2D\\u592E\\u5FC3\\u5C64\\u5206\\u571F\\u58E9:"\\u4E2D\\u592E\\u30B3\\u30A2\\u578B\\u30BE\\u30FC\\u30F3\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u5FC3\\u7246\\u571F\\u58E9:"\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30B3\\u30A2\\u578B\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u91CD\\u529B\\u58E9:"\\u91CD\\u529B\\u5F0F\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u62F1\\u58E9:"\\u30A2\\u30FC\\u30C1\\u5F0F\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u53CC\\u66F2\\u7DDA\\u62F1\\u58E9:"\\u30C9\\u30FC\\u30E0\\u578B\\u30A2\\u30FC\\u30C1\\u5F0F\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0",\\u62F1\\u5F62\\u91CD\\u529B\\u5F0F\\u6DF7\\u51DD\\u571F\\u58E9:"\\u91CD\\u529B\\u5F0F\\u30A2\\u30FC\\u30C1\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u5830:"\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u5830",\\u6DF7\\u51DD\\u571F\\u58E9\\u53CA\\u5806\\u77F3\\u58E9:"\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0\\u30FB\\u30ED\\u30C3\\u30AF\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0"},PURPOSES:{\\u516C\\u5171\\u7D66\\u6C34:"\\u4E0A\\u6C34\\u9053\\u7528\\u6C34",\\u704C\\u6E89:"\\u304B\\u3093\\u304C\\u3044\\u7528\\u6C34",\\u89C0\\u5149:"\\u89B3\\u5149",\\u767C\\u96FB:"\\u767A\\u96FB",\\u9632\\u6D2A:"\\u6D2A\\u6C34\\u8ABF\\u7BC0",\\u5DE5\\u696D\\u7528\\u6C34:"\\u5DE5\\u696D\\u7528\\u6C34"}},ko:{RESERVOIRS:{"10201":"\\uC2A4\\uBA3C \\uC800\\uC218\\uC9C0","10203":"\\uC2DC\\uC2A4 \\uC800\\uC218\\uC9C0","10204":"\\uC2E0\\uC0B0 \\uC800\\uC218\\uC9C0","10205":"\\uD398\\uC774\\uCD94\\uC774 \\uC800\\uC218\\uC9C0","10206":"\\uB8FD\\uD654 \\uB310","10211":"\\uCE6D\\uD0C4 \\uBCF4","10212":"\\uC988\\uD0C4 \\uB310","10401":"\\uBC14\\uC624\\uC0B0 \\uC800\\uC218\\uC9C0","10405":"\\uC81C2\\uBC14\\uC624\\uC0B0 \\uC800\\uC218\\uC9C0","10501":"\\uC735\\uD5C8\\uC0B0 \\uC800\\uC218\\uC9C0","10503":"\\uB2E4\\uD478 \\uC800\\uC218\\uC9C0","10601":"\\uBC0D\\uB354 \\uC800\\uC218\\uC9C0","10802":"\\uB904\\uB465 \\uBCF4","20101":"\\uB9AC\\uC704\\uD0C4 \\uC800\\uC218\\uC9C0","20201":"\\uB354\\uC9C0 \\uC800\\uC218\\uC9C0","20202":"\\uC2A4\\uAC15 \\uB310","20405":"\\uC2A4\\uB9B0 \\uBCF4","20501":"\\uC6B0\\uC11C \\uC800\\uC218\\uC9C0","20502":"\\uB974\\uC6E8\\uD0C4 \\uC800\\uC218\\uC9C0","20503":"\\uC9C0\\uC9C0 \\uBCF4","20507":"\\uC6B0\\uC81C \\uB310","20508":"\\uBC0D\\uD6C4 \\uD558\\uBD80 \\uC800\\uC218\\uC9C0","20509":"\\uD6C4\\uC0B0 \\uC800\\uC218\\uC9C0","30301":"\\uB7F0\\uC774\\uD0C4 \\uC800\\uC218\\uC9C0","30302":"\\uB780\\uD0C4 \\uC800\\uC218\\uC9C0","30306":"\\uB124\\uC774\\uD478\\uCBD4 \\uC800\\uC218\\uC9C0","30401":"\\uBC14\\uC774\\uD5C8 \\uC800\\uC218\\uC9C0","30403":"\\uB354\\uC704\\uC548\\uD53C \\uC800\\uC218\\uC9C0","30501":"\\uC6B0\\uC0B0\\uD130\\uC6B0 \\uC800\\uC218\\uC9C0","30502":"\\uCA61\\uC6D0 \\uC800\\uC218\\uC9C0","30503":"\\uB09C\\uD654 \\uC800\\uC218\\uC9C0","30504":"\\uC9D5\\uBA90 \\uC800\\uC218\\uC9C0","30601":"\\uD6C4\\uD130\\uC6B0\\uD53C \\uC800\\uC218\\uC9C0","30602":"\\uC60C\\uC218\\uC774\\uD53C \\uC800\\uC218\\uC9C0","30802":"\\uC544\\uAD81\\uB3AC \\uC800\\uC218\\uC9C0","30803":"\\uD391\\uC0B0 \\uC800\\uC218\\uC9C0","31002":"\\uC790\\uC174 \\uBCF4","31201":"\\uBB34\\uB2E8 \\uC800\\uC218\\uC9C0","31301":"\\uCCAD\\uAD81 \\uC800\\uC218\\uC9C0","50102":"\\uC2F1\\uB7F0 \\uC800\\uC218\\uC9C0","50103":"\\uB465\\uC6E8\\uC774 \\uC800\\uC218\\uC9C0","50104":"\\uCE20\\uCE78 \\uC9C0\\uD558 \\uB310","50105":"\\uC2DC\\uC548 \\uC800\\uC218\\uC9C0","50106":"\\uCE58\\uBA54\\uC774 \\uC800\\uC218\\uC9C0","50108":"\\uC0E4\\uC624\\uCE20 \\uC800\\uC218\\uC9C0","50109":"\\uC6B0\\uAC70\\uC6B0 \\uC800\\uC218\\uC9C0","50201":"\\uD0C0\\uC774\\uD6C4 \\uC800\\uC218\\uC9C0","50202":"\\uD188\\uD478 \\uC800\\uC218\\uC9C0","50203":"\\uC591\\uBC0D\\uD6C4 \\uC800\\uC218\\uC9C0","50204":"\\uC0B0\\uC2DC \\uC800\\uC218\\uC9C0","50205":"\\uB8FD\\uD6C4 \\uC800\\uC218\\uC9C0","50206":"\\uCE6D\\uD188 \\uC800\\uC218\\uC9C0","50207":"\\uC9C4\\uC0AC \\uC800\\uC218\\uC9C0","50208":"\\uB844\\uD6C4 \\uC800\\uC218\\uC9C0","50209":"\\uB9C1\\uD6C4 \\uC800\\uC218\\uC9C0","50210":"\\uC2DC\\uD6C4 \\uC800\\uC218\\uC9C0","50212":"\\uC9C4\\uD6C4 \\uC800\\uC218\\uC9C0","50213":"\\uCDA9\\uB9B0 \\uC800\\uC218\\uC9C0","50214":"\\uB780\\uD6C4","50301":"\\uC131\\uB9AC \\uC800\\uC218\\uC9C0","50302":"\\uCD94\\uAD6C\\uC774\\uC0B0 \\uC800\\uC218\\uC9C0","50303":"\\uC8FC\\uB904 \\uC800\\uC218\\uC9C0","50304":"\\uCD94\\uC218\\uC774\\uC6CC \\uC0C1\\uBD80 \\uC800\\uC218\\uC9C0","50305":"\\uCD94\\uC218\\uC774\\uC6CC \\uC800\\uC218\\uC9C0","50306":"\\uC9C4\\uC0AC(\\u6D25\\u6C99) \\uC800\\uC218\\uC9C0","50307":"\\uC9C4\\uC0AC 1\\uD638 \\uC800\\uC218\\uC9C0","50308":"\\uBC18\\uB9AC \\uC800\\uC218\\uC9C0","50309":"\\uB465\\uC735 \\uC800\\uC218\\uC9C0","50310":"\\uD5C8\\uC6B0\\uC6CC \\uC800\\uC218\\uC9C0"},REGIONS:{\\u5168\\u90E8:"\\uC804\\uCCB4",\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80",\\u6771\\u90E8:"\\uB3D9\\uBD80",\\u96E2\\u5CF6:"\\uC12C \\uC9C0\\uC5ED",\\u6F8E\\u6E56:"\\uD391\\uD6C4",\\u91D1\\u9580:"\\uC9C4\\uBA3C",\\u99AC\\u7956:"\\uB9C8\\uCB48"},COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},LIGHTS:{N:["\\uD30C\\uB780\\uBD88","\\uC815\\uC0C1","\\uBB3C \\uC218\\uAE09 \\uC815\\uC0C1"],G:["\\uCD08\\uB85D\\uBD88","\\uC8FC\\uC758","\\uBB3C \\uC218\\uAE09 \\uC8FC\\uC758: \\uC218\\uC6D0 \\uC870\\uC815 \\uAC15\\uD654"],Y:["\\uB178\\uB780\\uBD88","\\uAC10\\uC555 \\uAE09\\uC218","\\uAC10\\uC555 \\uAE09\\uC218: \\uC0AC\\uC6A9\\uB7C9\\uC774 \\uC801\\uC740 \\uC2DC\\uAC04\\uB300\\uC5D0 \\uC218\\uC555\\uC744 \\uB0AE\\uCDA4"],O:["\\uC8FC\\uD669\\uBD88","\\uAC10\\uB7C9 \\uAE09\\uC218","\\uAC10\\uB7C9 \\uAE09\\uC218: \\uB300\\uB7C9 \\uC0AC\\uC6A9\\uC790\\xB7\\uC218\\uC601\\uC7A5\\xB7\\uC138\\uCC28\\uC7A5 \\uB4F1\\uC758 \\uAE09\\uC218\\uB97C \\uC904\\uC784"],R:["\\uBE68\\uAC04\\uBD88","\\uAD6C\\uC5ED\\uBCC4 \\uAE09\\uC218","\\uAD6C\\uC5ED\\uBCC4\\xB7\\uC9C0\\uC815 \\uC7A5\\uC18C \\uAE09\\uC218: \\uC9C0\\uC5ED\\uBCC4\\uB85C \\uB3CC\\uC544\\uAC00\\uBA70 \\uB2E8\\uC218\\uD558\\uAC70\\uB098 \\uAE09\\uC218\\uC18C\\uC5D0\\uC11C \\uAE09\\uC218"]},DAM_TYPES:{\\u571F\\u77F3\\u58E9:"\\uD544\\uB310(\\uD759\\xB7\\uC554\\uC11D)",\\u6EFE\\u58D3\\u5F0F\\u571F\\u77F3\\u58E9:"\\uB2E4\\uC9D0\\uC2DD \\uD544\\uB310",\\u6EFE\\u58D3\\u571F\\u77F3\\u58E9:"\\uB2E4\\uC9D0\\uC2DD \\uD544\\uB310",\\u571F\\u58E9:"\\uD759\\uB310",\\u6EFE\\u58D3\\u5F0F\\u571F\\u58E9:"\\uB2E4\\uC9D0\\uC2DD \\uD759\\uB310",\\u4E2D\\u592E\\u5FC3\\u5C64\\u5206\\u571F\\u58E9:"\\uC911\\uC2EC \\uCF54\\uC5B4\\uD615 \\uC874 \\uD759\\uB310",\\u6DF7\\u51DD\\u571F\\u5FC3\\u7246\\u571F\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uC2EC\\uBCBD \\uD759\\uB310",\\u6DF7\\u51DD\\u571F\\u91CD\\u529B\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uC911\\uB825\\uC2DD \\uB310",\\u6DF7\\u51DD\\u571F\\u62F1\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uC544\\uCE58\\uB310",\\u6DF7\\u51DD\\u571F\\u53CC\\u66F2\\u7DDA\\u62F1\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uB3D4\\uD615 \\uC544\\uCE58\\uB310",\\u62F1\\u5F62\\u91CD\\u529B\\u5F0F\\u6DF7\\u51DD\\u571F\\u58E9:"\\uC911\\uB825\\uC2DD \\uC544\\uCE58\\uB310",\\u6DF7\\u51DD\\u571F\\u5830:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uBCF4",\\u6DF7\\u51DD\\u571F\\u58E9\\u53CA\\u5806\\u77F3\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uB310\\xB7\\uC11D\\uAD34\\uB310"},PURPOSES:{\\u516C\\u5171\\u7D66\\u6C34:"\\uC0DD\\uD65C\\uC6A9\\uC218",\\u704C\\u6E89:"\\uB18D\\uC5C5\\uC6A9\\uC218",\\u89C0\\u5149:"\\uAD00\\uAD11",\\u767C\\u96FB:"\\uBC1C\\uC804",\\u9632\\u6D2A:"\\uD64D\\uC218 \\uC870\\uC808",\\u5DE5\\u696D\\u7528\\u6C34:"\\uACF5\\uC5C5\\uC6A9\\uC218"}}};var q=e=>e.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function J(e,t){let i=Math.abs(e),r=i.toFixed(t),c=i*10**t,s=c-Math.floor(c);if(s<.4999||s>.5001)return r;let n=Math.abs(e).toFixed(Math.min(100,t+30)),h=n.slice(n.indexOf(".")+1+t);if(/^50*$/.test(h)){let a=n.slice(0,n.indexOf(".")+(t?1+t:0));r=Number(a.replace(".","").slice(-1))%2===0?a:Math.abs(e).toFixed(t)}return r}function be(e,t=6){if(t===6&&e>=1e-4&&e<1e6){let h=String(e);if(!h.includes("e")&&h.replace(".","").replace(/^0+/,"").length<=6)return h;let a=Math.floor(Math.log10(e));10**a>e?a--:10**(a+1)<=e&&a++;let $=J(e,5-a);if($.indexOf(".")<0?$.length<=6:$.indexOf(".")<=6)return $.includes(".")&&($=$.replace(/0+$/,"").replace(/\\.$/,"")),$}if(e===0)return Object.is(e,-0)?"-0":"0";if(!Number.isFinite(e))return e>0?"inf":e<0?"-inf":"nan";let i=e<0;e=Math.abs(e);let[r,c]=e.toExponential(t-1).split("e"),s=Number(c),n;return s>=-4&&s<t?(n=J(e,t-1-s),n.includes(".")&&(n=n.replace(/0+$/,"").replace(/\\.$/,""))):n=(r.includes(".")?r.replace(/0+$/,"").replace(/\\.$/,""):r)+"e"+(s<0?"-":"+")+String(Math.abs(s)).padStart(2,"0"),(i?"-":"")+n}var se=new Map;function T(e,t){let i=se.get(t);if(!i){if(i=t.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!i)throw new Error("fmt spec "+t);se.set(t,i)}let[,r,c,s,n,h]=i,a,$=e<0||Object.is(e,-0);if(h==="f"||h==="%"){let f=h==="%"?e*100:e;if(a=J(f,n===void 0?6:Number(n)),$=f>0||f===0&&!Object.is(f,-0)?!1:f<0&&Number(a.replace(/[^1-9]/g,""))!==0?!0:Object.is(f,-0)||f<0,s){let[d,m]=a.split(".");a=q(d)+(m!==void 0?"."+m:"")}h==="%"&&(a+="%")}else if(h==="g"){if(a=be(Math.abs(e),n===void 0?6:Math.max(1,Number(n))),s){let[f,d]=a.split(".");a=(f.includes("e")?f:q(f))+(d!==void 0?"."+d:"")}}else{if(!Number.isInteger(e))throw new Error("fmt int "+e+" "+t);a=String(Math.abs(e)),s&&(a=q(a))}return $&&(a="-"+a),c&&a.length<Number(c)&&(a=r?$?"-"+a.slice(1).padStart(Number(c)-1,"0"):a.padStart(Number(c),"0"):a.padStart(Number(c))),a}var Re=/[&<>"\']/,l=e=>Re.test(e=String(e))?e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):e;function ie(e,t=0){let i=J(e,t),r=+((e<0?"-":"")+i);return r}function ae(e){if(!e)return[];let t=e.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(r=>r.length);if(!t.length)return[];let i=ne(t[0]);return t.slice(1).map(r=>{let c=ne(r),s={};return i.forEach((n,h)=>s[n]=c[h]===void 0?"":c[h]),s})}function ne(e){if(!e.includes(\'"\'))return e.split(",");let t=[],i="",r=!1;for(let c=0;c<e.length;c++){let s=e[c];r?s===\'"\'?e[c+1]===\'"\'?(i+=\'"\',c++):r=!1:i+=s:s===\'"\'?r=!0:s===","?(t.push(i),i=""):i+=s}return t.push(i),t}var V=class e{constructor(t,i,r){let c=new Date(Date.UTC(t,i-1,r));this.t=c,this.year=c.getUTCFullYear(),this.month=c.getUTCMonth()+1,this.day=c.getUTCDate()}static iso(t){let[i,r,c]=t.slice(0,10).split("-").map(Number),s=new e(i,r,c);if(s.month!==r||s.day!==c)throw new Error("bad date "+t);return s}weekday(){return(this.t.getUTCDay()+6)%7}add(t){return e.fromT(this.t.getTime()+t*864e5)}static fromT(t){let i=new Date(t);return new e(i.getUTCFullYear(),i.getUTCMonth()+1,i.getUTCDate())}key(){return this.t.getTime()}isoformat(){return`${String(this.year).padStart(4,"0")}-${String(this.month).padStart(2,"0")}-${String(this.day).padStart(2,"0")}`}replaceYear(t){let i=new e(t,this.month,this.day);return i.month===this.month?i:null}};var{ISLAND_COUNTY:re,TANK:Z,LIGHTS:oe,INFO_FIELDS:Se,CHART_MIN_DAYS:ee,FOOT:B,MON:ue}=Q,te=e=>typeof e=="number",P=(e,t=0)=>e==null?"\\u2013":T(e,`,.${t}f`),w=e=>P(e,e!=null&&e<100?1:0);function G(e){if(e==null)return"\\u2013";let t=e/100;return P(t,t<10?2:1)}var de=e=>e?`${ue[Number(e.slice(5,7))-1]} ${Number(e.slice(8,10))}, ${e.slice(11,16)}`:"",K=e=>e?`${ue[Number(e.slice(5,7))-1]} ${Number(e.slice(8,10))}`:"",he=e=>e?`${Number(e.slice(5,7))}/${Number(e.slice(8,10))} ${e.slice(11,16)}`:"",ce=e=>te(e.percent)&&e.percent>=0&&!e.suspect,E=(e,t,i,r,c)=>e==="en"?i:e==="ja"?r:e==="ko"?c:t,Ne=e=>String(e),H=e=>e!=null&&e!==""&&e!==0&&e!==!1;function Te(e,t){if(re[e.region]!==void 0)return re[e.region];let r=[...(t||{}).\\u9109\\u93AE\\u5E02\\u5340\\u540D\\u7A31||""].slice(0,3).join("").replace(/\u5DFF/g,"\\u5E02").replace(/\u53F0/g,"\\u81FA");return r.endsWith("\\u5E02")||r.endsWith("\\u7E23")?r:null}var N=e=>Q[e],le=(e,t)=>e==="zh"?t.name:N(e).RESERVOIRS[String(t.id)]!==void 0?N(e).RESERVOIRS[String(t.id)]:t.name,we=(e,t)=>String(t||"").replace(/,/g,"\\u3001").split("\\u3001").filter(i=>i.trim()).map(i=>N(e).PURPOSES[i.trim()]!==void 0?N(e).PURPOSES[i.trim()]:i.trim()).join(e==="ja"?"\\u3001":", ");function fe(e,t,i){let r=JSON.parse(e);for(let s of r.reservoirs)te(s.percent)&&!s.suspect&&(s.percent=Math.min(s.percent,100)),te(s.last_year_percent)&&(s.last_year_percent=Math.min(s.last_year_percent,100));let c={};if(i)for(let s of JSON.parse(i.replace(/^\uFEFF/,"")))c[String(s.\\u6C34\\u5EAB\\u4EE3\\u78BC)]=s;return{latest:r,info:c,history:t}}function pe(e,t){let i=[],r=e.split(`\n`),c=","+t+",",s=[r[0],...r.filter(n=>n.slice(10,11+c.length-1)===c)].join(`\n`);for(let n of ae(s)){if(n.id!==t)continue;let h=n.percent||"0",a=Number(h.trim());h.trim()===""||Number.isNaN(a)||a<0||a>105?n.percent="":a>100&&(n.percent="100"),i.push(n)}return i}function Me(e,t){let i=t==="en",r=e.filter(o=>o.percent);if(e=r.slice(-30),e.length<ee)return"";let c=new Map(r.map(o=>[o.date,Number(o.percent)])),s=e.map(o=>V.iso(o.date)),n=e.map(o=>Number(o.percent)),h=s.map(o=>{let b=o.replaceYear(o.year-1)||o.add(-365);return c.has(b.isoformat())?c.get(b.isoformat()):null}),a=h.filter(o=>o!==null).length>=ee,$=n.concat(a?h.filter(o=>o!==null):[]),f=Math.min(...$),d=Math.max(...$);f=Math.max(0,Math.floor(Math.trunc(f)/10)*10),d=Math.min(110,-Math.floor(-Math.trunc(d+.999)/10)*10),d-f<20&&(f=Math.max(0,d-20),d=f+20);let m=420,g=220,v=46,R=12,C=12,_=26,W=s[0],y=Math.max(1,Math.round((s[s.length-1].key()-W.key())/864e5)),I=o=>v+(m-v-R)*Math.round((o.key()-W.key())/864e5)/y,M=o=>C+(g-C-_)*(d-o)/(d-f),k=o=>{let b=[],A="M";return s.forEach((F,O)=>{let Y=o[O];if(Y===null){A="M";return}b.push(`${A}${T(I(F),".1f")},${T(M(Y),".1f")}`),A="L"}),b.join(" ")},U=d-f<=40?10:20,D="";for(let o=f;o<d+1;o+=U)D+=`<line x1="${v}" x2="${m-R}" y1="${T(M(o),".1f")}" y2="${T(M(o),".1f")}" class="g"/><text x="${v-5}" y="${T(M(o)+4,".1f")}" text-anchor="end">${o}%</text>`;let j=[...new Set([0,Math.floor(s.length/2),s.length-1])].sort((o,b)=>o-b).map(o=>`<text x="${T(I(s[o]),".1f")}" y="${g-8}" text-anchor="${o===0?"start":o===s.length-1?"end":"middle"}">${i?K(s[o].isoformat()):`${s[o].month}/${s[o].day}`}</text>`).join(""),L=a?`<path d="${k(h)}" class="ly"/>`:"",X=`<circle cx="${T(I(s[s.length-1]),".1f")}" cy="${T(M(n[n.length-1]),".1f")}" r="4" class="dot"/>`,u=a?`<p class="legend"><span class="k now"></span>${E(t,"\\u4ECA\\u5E74","This year","\\u4ECA\\u5E74","\\uC62C\\uD574")}<span class="k ly"></span>${E(t,"\\u53BB\\u5E74\\u540C\\u671F","Same day last year","\\u524D\\u5E74\\u540C\\u65E5","\\uC791\\uB144 \\uAC19\\uC740 \\uB0A0")}</p>`:"",p=s.length,S=E(t,`\\u904E\\u53BB ${p} \\u5929\\u84C4\\u6C34\\u7387`,`Storage over the last ${p} days`,`\\u904E\\u53BB${p}\\u65E5\\u9593\\u306E\\u8CAF\\u6C34\\u7387`,`\\uCD5C\\uADFC ${p}\\uC77C \\uC800\\uC218\\uC728`);return`<section class="box"><h2>${S}</h2>${u}<svg class="chart" viewBox="0 0 ${m} ${g}" role="img" aria-label="${S}">${D}${L}<path d="${k(n)}" class="line"/>${X}${j}</svg></section>`}var Oe=(e,t)=>t?K(e):`${Number(e.slice(5,7))}/${Number(e.slice(8,10))}`;function Ee(e,t){let i=t==="en";if(e=e.filter(f=>f.percent).slice(-30),e.length<2)return"";let r=i?G:w,c=i?f=>P(f/100,2):f=>P(f,1),s=[...e].reverse().map(f=>`<tr><td>${Oe(f.date,i)}</td><td class="n">${T(Number(f.percent),".1f")}%</td><td class="n">${f.storage?r(Number(f.storage)):"\\u2013"}</td><td class="n">${f.inflow_daily?c(Number(f.inflow_daily)):"\\u2013"}</td></tr>`).join(""),n,h,a,$=e.length;return i?(n=`<table><tr><th>Date</th><th class="n">Storage %</th><th class="n">Storage</th><th class="n">Inflow</th></tr>${s}</table><p class="lead">Storage and inflow in million m\\xB3</p>`,h="Daily figures",a=`Storage over the last ${$} days`):t==="ja"?(n=`<table><tr><th>\\u65E5\\u4ED8</th><th class="n">\\u8CAF\\u6C34\\u7387</th><th class="n">\\u8CAF\\u6C34\\u91CF</th><th class="n">\\u6D41\\u5165\\u91CF</th></tr>${s}</table><p class="lead">\\u8CAF\\u6C34\\u91CF\\u30FB\\u6D41\\u5165\\u91CF\\u306E\\u5358\\u4F4D\\uFF1A\\u4E07m\\xB3\\uFF08\\u7D041\\u4E07\\u30C8\\u30F3\\uFF09</p>`,h="\\u65E5\\u5225\\u306E\\u6570\\u5024\\u3092\\u898B\\u308B",a=`\\u76F4\\u8FD1${$}\\u65E5\\u9593\\u306E\\u8CAF\\u6C34\\u7387`):t==="ko"?(n=`<table><tr><th>\\uB0A0\\uC9DC</th><th class="n">\\uC800\\uC218\\uC728</th><th class="n">\\uC800\\uC218\\uB7C9</th><th class="n">\\uC720\\uC785\\uB7C9</th></tr>${s}</table><p class="lead">\\uC800\\uC218\\uB7C9\\xB7\\uC720\\uC785\\uB7C9 \\uB2E8\\uC704: \\uB9CC m\\xB3(\\uC57D 1\\uB9CC \\uD1A4)</p>`,h="\\uC77C\\uBCC4 \\uC218\\uCE58 \\uBCF4\\uAE30",a=`\\uCD5C\\uADFC ${$}\\uC77C \\uC800\\uC218\\uC728`):(n=`<table><tr><th>\\u65E5\\u671F</th><th class="n">\\u84C4\\u6C34\\u7387</th><th class="n">\\u84C4\\u6C34\\u91CF</th><th class="n">\\u9032\\u6C34\\u91CF</th></tr>${s}</table><p class="lead">\\u84C4\\u6C34\\u91CF\\u3001\\u9032\\u6C34\\u91CF\\u55AE\\u4F4D\\uFF1A\\u842C\\u7ACB\\u65B9\\u516C\\u5C3A\\uFF08\\u7D04\\u842C\\u5678\\uFF09</p>`,h="\\u770B\\u6BCF\\u65E5\\u6578\\u5B57",a=`\\u6700\\u8FD1 ${$} \\u5929\\u84C4\\u6C34\\u7387`),$>=ee?`<section class="box"><details><summary>${h}</summary>${n}</details></section>`:`<section class="box"><h2>${a}</h2>${n}</section>`}var Ce=[["water_level","\\u6C34\\u4F4D","Water level","\\u6C34\\u4F4D","\\uC218\\uC704","\\u516C\\u5C3A","m","m","m",2,!1],["full_level","\\u6EFF\\u6C34\\u4F4D","Full level","\\u6E80\\u6C34\\u4F4D","\\uB9CC\\uC218\\uC704","\\u516C\\u5C3A","m","m","m",1,!1],["inflow_daily","\\u6628\\u65E5\\u9032\\u6C34\\u91CF","Inflow yesterday","\\u524D\\u65E5\\u306E\\u6D41\\u5165\\u91CF","\\uC5B4\\uC81C \\uC720\\uC785\\uB7C9","\\u842C\\u5678","million m\\xB3","\\u4E07m\\xB3","\\uB9CC m\\xB3",1,!0],["outflow_daily","\\u6628\\u65E5\\u53D6\\u7528\\u91CF","Drawn yesterday","\\u524D\\u65E5\\u306E\\u53D6\\u6C34\\u91CF","\\uC5B4\\uC81C \\uCDE8\\uC218\\uB7C9","\\u842C\\u5678","million m\\xB3","\\u4E07m\\xB3","\\uB9CC m\\xB3",1,!0],["rainfall_daily","\\u6628\\u65E5\\u96C6\\u6C34\\u5340\\u96E8\\u91CF","Catchment rain yesterday","\\u524D\\u65E5\\u306E\\u6D41\\u57DF\\u96E8\\u91CF","\\uC5B4\\uC81C \\uC720\\uC5ED \\uAC15\\uC6B0\\uB7C9","\\u6BEB\\u7C73","mm","mm","mm",1,!1],["inflow_cms","\\u76EE\\u524D\\u9032\\u6C34","Inflow now","\\u73FE\\u5728\\u306E\\u6D41\\u5165\\u91CF","\\uD604\\uC7AC \\uC720\\uC785\\uB7C9","\\u7ACB\\u65B9\\u516C\\u5C3A/\\u79D2","m\\xB3/s","m\\xB3/s","m\\xB3/s",1,!1]];function $e(e,t,i,r,c,s,n){let h=n==="en",a=n==="ja",$=n==="ko",f=e.id,d=le(n,e),m=n==="zh"?e.region:N(n).REGIONS[e.region]!==void 0?N(n).REGIONS[e.region]:e.region,g=h?de(e.observed_at)||K(e.daily_date):he(e.observed_at)||(e.daily_date||"").slice(5).replace(/-/g,"/"),v,R,C,_;if(ce(e)){let u=e.percent,p=T(u,".1f");h?(v=`${d} Storage ${p}% (${g}) | Taiwan Reservoir Levels`,R=`${d}, Taiwan, is at ${p}% of capacity: ${G(e.storage)} of ${G(e.capacity)} million m\\xB3 effective storage (observed ${g}). Updated hourly from Water Resources Agency open data.`):a?(v=`${d}\\u306E\\u8CAF\\u6C34\\u7387 ${p}%\\uFF08${g} \\u66F4\\u65B0\\uFF09\\uFF5C\\u53F0\\u6E7E\\u30C0\\u30E0\\u8CAF\\u6C34\\u7387`,R=`\\u53F0\\u6E7E\\u30FB${d}\\u306E\\u73FE\\u5728\\u306E\\u8CAF\\u6C34\\u7387\\u306F ${p}%\\u3001\\u6709\\u52B9\\u8CAF\\u6C34\\u91CF ${w(e.storage)} \\u4E07m\\xB3\\u3001\\u6709\\u52B9\\u8CAF\\u6C34\\u5BB9\\u91CF ${w(e.capacity)} \\u4E07m\\xB3\\uFF08${g} \\u89B3\\u6E2C\\uFF09\\u3002\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u304B\\u3089\\u6BCE\\u6642\\u66F4\\u65B0\\u3002`):$?(v=`${d} \\uC800\\uC218\\uC728 ${p}% (${g} \\uC5C5\\uB370\\uC774\\uD2B8) | \\uB300\\uB9CC \\uC800\\uC218\\uC9C0 \\uC800\\uC218\\uC728`,R=`\\uB300\\uB9CC ${d}\\uC758 \\uD604\\uC7AC \\uC800\\uC218\\uC728\\uC740 ${p}%, \\uC720\\uD6A8\\uC800\\uC218\\uB7C9 ${w(e.storage)}\\uB9CC m\\xB3, \\uC720\\uD6A8\\uC800\\uC218\\uC6A9\\uB7C9 ${w(e.capacity)}\\uB9CC m\\xB3(${g} \\uAD00\\uCE21). \\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uB85C \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8.`):(v=`${d}\\u84C4\\u6C34\\u7387 ${p}%\\uFF08${g} \\u66F4\\u65B0\\uFF09\\uFF5C\\u53F0\\u7063\\u6C34\\u5EAB\\u6C34\\u60C5`,R=`${d}\\u76EE\\u524D\\u84C4\\u6C34\\u7387 ${p}%\\uFF0C\\u6709\\u6548\\u84C4\\u6C34\\u91CF ${w(e.storage)} \\u842C\\u7ACB\\u65B9\\u516C\\u5C3A\\uFF0C\\u6709\\u6548\\u5BB9\\u91CF ${w(e.capacity)} \\u842C\\u7ACB\\u65B9\\u516C\\u5C3A\\uFF08${g} \\u89C0\\u6E2C\\uFF09\\u3002\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\uFF0C\\u8CC7\\u6599\\u4F86\\u81EA\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72\\u3002`);let S=(e.observed_at||"").slice(0,10),o=i.filter(O=>O.percent&&O.date<S),b="";if(o.length){let O=ie(u-Number(o[o.length-1].percent),1),[Y,z]=O>0?["up","\\u25B2"]:O<0?["down","\\u25BC"]:["flat","\\u25B6"];b=`<span class="delta">${E(n,"\\u6BD4\\u6628\\u5929","vs yesterday","\\u524D\\u65E5\\u6BD4","\\uC804\\uC77C \\uB300\\uBE44")} <b class="${Y}">${z} ${T(Math.abs(O),".1f")}%</b></span>`}let A=Math.max(0,Math.min(100,u)),F=(Z.find(([O])=>u>=O)||Z[Z.length-1])[1];_=`<div class="tank${u>=58?" deep":""}" style="--p:${T(A,".1f")}%;--wc:${F}"><div class="pct">${p}<small>%</small></div>${b}</div>`,C=h?`<div class="lead">Effective storage ${G(e.storage)} / ${G(e.capacity)} million m\\xB3</div>`:a?`<div class="lead">\\u6709\\u52B9\\u8CAF\\u6C34\\u91CF ${w(e.storage)} / ${w(e.capacity)} \\u4E07m\\xB3</div>`:$?`<div class="lead">\\uC720\\uD6A8\\uC800\\uC218\\uB7C9 ${w(e.storage)} / ${w(e.capacity)}\\uB9CC m\\xB3</div>`:`<div class="lead">\\u6709\\u6548\\u84C4\\u6C34\\u91CF ${w(e.storage)} / ${w(e.capacity)} \\u842C\\u7ACB\\u65B9\\u516C\\u5C3A</div>`}else{let u;h?(v=`${d} Live Conditions | Taiwan Reservoir Levels`,R=`Water level, inflow and facts for ${d}, Taiwan. Updated hourly from Water Resources Agency open data.`,u=e.suspect?"The official figure looks wrong, so storage % is hidden for now":"The Water Resources Agency doesn\'t publish a storage % for this reservoir"):a?(v=`${d}\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u6C34\\u60C5\\uFF5C\\u53F0\\u6E7E\\u30C0\\u30E0\\u8CAF\\u6C34\\u7387`,R=`\\u53F0\\u6E7E\\u30FB${d}\\u306E\\u6C34\\u4F4D\\u3001\\u6D41\\u5165\\u91CF\\u3001\\u57FA\\u672C\\u30C7\\u30FC\\u30BF\\u3002\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u304B\\u3089\\u6BCE\\u6642\\u66F4\\u65B0\\u3002`,u=e.suspect?"\\u516C\\u5F0F\\u5024\\u306B\\u8AA4\\u308A\\u306E\\u53EF\\u80FD\\u6027\\u304C\\u3042\\u308B\\u305F\\u3081\\u3001\\u8CAF\\u6C34\\u7387\\u3092\\u4E00\\u6642\\u7684\\u306B\\u8868\\u793A\\u3057\\u3066\\u3044\\u307E\\u305B\\u3093":"\\u6C34\\u5229\\u7F72\\u306F\\u3053\\u306E\\u30C0\\u30E0\\u306E\\u8CAF\\u6C34\\u7387\\u3092\\u516C\\u8868\\u3057\\u3066\\u3044\\u307E\\u305B\\u3093"):$?(v=`${d} \\uC2E4\\uC2DC\\uAC04 \\uC218\\uBB38 \\uD604\\uD669 | \\uB300\\uB9CC \\uC800\\uC218\\uC9C0 \\uC800\\uC218\\uC728`,R=`\\uB300\\uB9CC ${d}\\uC758 \\uC218\\uC704, \\uC720\\uC785\\uB7C9, \\uAE30\\uBCF8 \\uC815\\uBCF4. \\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uB85C \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8.`,u=e.suspect?"\\uACF5\\uC2DD \\uC218\\uCE58\\uC5D0 \\uC624\\uB958 \\uAC00\\uB2A5\\uC131\\uC774 \\uC788\\uC5B4 \\uC800\\uC218\\uC728\\uC744 \\uC7A0\\uC2DC \\uD45C\\uC2DC\\uD558\\uC9C0 \\uC54A\\uC2B5\\uB2C8\\uB2E4":"\\uC218\\uB9AC\\uC11C\\uB294 \\uC774 \\uC800\\uC218\\uC9C0\\uC758 \\uC800\\uC218\\uC728\\uC744 \\uACF5\\uAC1C\\uD558\\uC9C0 \\uC54A\\uC2B5\\uB2C8\\uB2E4"):(v=`${d}\\u5373\\u6642\\u6C34\\u60C5\\uFF5C\\u53F0\\u7063\\u6C34\\u5EAB\\u6C34\\u60C5`,R=`${d}\\u7684\\u6C34\\u4F4D\\u3001\\u9032\\u51FA\\u6C34\\u91CF\\u8207\\u57FA\\u672C\\u8CC7\\u6599\\uFF0C\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\uFF0C\\u8CC7\\u6599\\u4F86\\u81EA\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72\\u3002`,u=e.suspect?"\\u5B98\\u65B9\\u6578\\u5B57\\u7591\\u4F3C\\u6709\\u8AA4\\uFF0C\\u66AB\\u4E0D\\u986F\\u793A\\u84C4\\u6C34\\u7387":"\\u6C34\\u5229\\u7F72\\u76EE\\u524D\\u6C92\\u6709\\u63D0\\u4F9B\\u9019\\u5EA7\\u6C34\\u5EAB\\u7684\\u84C4\\u6C34\\u7387"),C=`<div class="pct none">${u}</div>`,_=""}let W=[];for(let[u,p,S,o,b,A,F,O,Y,z,ve]of Ce)if(e[u]!==null&&e[u]!==void 0){let ge=h&&ve?P(e[u]/100,2):P(e[u],z);W.push(`<div><dt>${E(n,p,S,o,b)}</dt><dd>${ge}<small>${E(n,A,F,O,Y)}</small></dd></div>`)}let y=Te(e,t),I="",M=r&&y&&r.counties?r.counties[y]:void 0;if(M!==void 0&&oe[M]){let[u,p,S]=oe[M],o=r.published||"";if(h){[u,p]=N("en").LIGHTS[M];let b=N("en").COUNTIES[y]!==void 0?N("en").COUNTIES[y]:y;I=`<section class="box"><h2>${l(b)} water alert</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${p} (${u} light)</b>  <span class="lead">Water Resources Agency, ${l(K(o))}</span></span></div></section>`}else if(a){[u,p]=N("ja").LIGHTS[M];let b=N("ja").COUNTIES[y]!==void 0?N("ja").COUNTIES[y]:y;I=`<section class="box"><h2>${l(b)}\\u306E\\u6C34\\u60C5\\u4FE1\\u53F7</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${p}\\uFF08${u}\\uFF09</b>\\u3000<span class="lead">\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72 ${l(o)} \\u767A\\u8868</span></span></div></section>`}else if($){[u,p]=N("ko").LIGHTS[M];let b=N("ko").COUNTIES[y]!==void 0?N("ko").COUNTIES[y]:y;I=`<section class="box"><h2>${l(b)} \\uBB3C \\uC218\\uAE09 \\uC2E0\\uD638</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${p}(${u})</b>  <span class="lead">\\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C ${l(o)} \\uBC1C\\uD45C</span></span></div></section>`}else I=`<section class="box"><h2>${l(y)}\\u6C34\\u60C5\\u71C8\\u865F</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${p}\\uFF08${u}\\uFF09</b>\\u3000<span class="lead">\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72 ${l(o)} \\u516C\\u544A</span></span></div></section>`}let k=u=>(t&&H(t[u])?Ne(t[u]):"").trim(),U="";if(h||a||$){let u=N(n),p="";y&&(p+=`<tr><th>${E(n,"","Location","\\u6240\\u5728\\u5730","\\uC704\\uCE58")}</th><td>${l(u.COUNTIES[y]!==void 0?u.COUNTIES[y]:y)}</td></tr>`),t&&u.DAM_TYPES[k("\\u578B\\u5F0F")]!==void 0&&(p+=`<tr><th>${E(n,"","Dam type","\\u578B\\u5F0F","\\uD615\\uC2DD")}</th><td>${l(u.DAM_TYPES[k("\\u578B\\u5F0F")])}</td></tr>`),t&&!["","\\u2026"].includes(k("\\u58E9\\u5830\\u9AD8"))&&(p+=`<tr><th>${E(n,"","Dam height","\\u5824\\u9AD8","\\uB310 \\uB192\\uC774")}</th><td>${l(k("\\u58E9\\u5830\\u9AD8"))} m</td></tr>`);let S=H((t||{}).\\u529F\\u80FD)?t.\\u529F\\u80FD:e.purpose;H(S)&&(p+=`<tr><th>${E(n,"","Purpose","\\u76EE\\u7684","\\uC6A9\\uB3C4")}</th><td>${l(we(n,S))}</td></tr>`),p&&(U=`<section class="box"><h2>${E(n,"",`About ${l(d)}`,`${l(d)}\\u306E\\u57FA\\u672C\\u30C7\\u30FC\\u30BF`,`${l(d)} \\uAE30\\uBCF8 \\uC815\\uBCF4`)}</h2><table>${p}</table></section>`)}else if(t&&Object.keys(t).length){let u=Se.filter(([p])=>!["","\\u2026"].includes(k(p))).map(([p,S])=>`<tr><th>${S}</th><td>${l(k(p))}</td></tr>`).join("");H(e.purpose)&&!("\\u529F\\u80FD"in t)&&(u+=`<tr><th>\\u7528\\u9014</th><td>${l(e.purpose)}</td></tr>`),U=`<section class="box"><h2>${l(d)}\\u57FA\\u672C\\u8CC7\\u6599</h2><table>${u}</table></section>`}else H(e.purpose)&&(U=`<section class="box"><h2>${l(d)}\\u57FA\\u672C\\u8CC7\\u6599</h2><table><tr><th>\\u7528\\u9014</th><td>${l(e.purpose)}</td></tr></table></section>`);let D=c.filter(u=>u.id!==f).map(u=>`<li><a href="../${u.id}/">${l(le(n,u))}</a>`+(ce(u)?`<span>${T(u.percent,".1f")}%</span>`:"")+"</li>").join("");D&&(D=`<section class="box"><h2>${E(n,`${l(m)}\\u5176\\u4ED6\\u6C34\\u5EAB`,`Other reservoirs in ${l(m)}`,`${l(m)}\\u306E\\u305D\\u306E\\u4ED6\\u306E\\u30C0\\u30E0`,`${l(m)}\\uC758 \\uB2E4\\uB978 \\uC800\\uC218\\uC9C0`)}</h2><ul class="links">${D}</ul></section>`);let x,j,L;h?(x=`<nav class="crumb"><a href="../">Taiwan reservoirs</a> \\u203A ${l(m)}</nav>\n  <h1>${l(d)}</h1>\n  <p class="lead">${l(m)} \\xB7 observed ${l(g)} \\xB7 updated ${l(s)}</p>`,j="See all reservoirs on the map",L=`<div>Source: Water Resources Agency (WRA), Ministry of Economic Affairs, open data (hourly reservoir conditions, daily operations, reservoir facts); updated hourly. Storage % = effective storage \\xF7 effective capacity. 1 million m\\xB3 = 1 billion litres.</div>\n    <div>${B[n]}</div>`):a?(x=`<nav class="crumb"><a href="../../">Taiwan Data \\u53F0\\u6E7E\\u30C7\\u30FC\\u30BF</a> \\u203A <a href="../">\\u53F0\\u6E7E\\u306E\\u30C0\\u30E0\\u8CAF\\u6C34\\u7387</a> \\u203A ${l(m)}</nav>\n  <h1>${l(d)}\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u8CAF\\u6C34\\u7387</h1>\n  <p class="lead">${l(m)}\\u30FB${l(g)} \\u89B3\\u6E2C\\u30FB\\u66F4\\u65B0 ${l(s)}</p>`,j="\\u53F0\\u6E7E\\u5168\\u4F53\\u306E\\u30C0\\u30E0\\u5730\\u56F3\\u3092\\u898B\\u308B",L=`<div>\\u51FA\\u5178\\uFF1A\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\uFF08\\u30C0\\u30E0\\u6C34\\u60C5\\u30C7\\u30FC\\u30BF\\u3001\\u30C0\\u30E0\\u65E5\\u5831\\u3001\\u30C0\\u30E0\\u57FA\\u672C\\u30C7\\u30FC\\u30BF\\uFF09\\u3001\\u6BCE\\u6642\\u66F4\\u65B0\\u3002\\u8CAF\\u6C34\\u7387\\uFF1D\\u6709\\u52B9\\u8CAF\\u6C34\\u91CF \\xF7 \\u6709\\u52B9\\u8CAF\\u6C34\\u5BB9\\u91CF\\u30021\\u4E07m\\xB3\\u306F\\u7D041\\u4E07\\u30C8\\u30F3\\u306E\\u6C34\\u3067\\u3059\\u3002</div>\n    <div>${B[n]}</div>`):$?(x=`<nav class="crumb"><a href="../../">Taiwan Data \\uB300\\uB9CC \\uB370\\uC774\\uD130</a> \\u203A <a href="../">\\uB300\\uB9CC \\uC800\\uC218\\uC9C0 \\uC800\\uC218\\uC728</a> \\u203A ${l(m)}</nav>\n  <h1>${l(d)} \\uC2E4\\uC2DC\\uAC04 \\uC800\\uC218\\uC728</h1>\n  <p class="lead">${l(m)} \\xB7 ${l(g)} \\uAD00\\uCE21 \\xB7 \\uC5C5\\uB370\\uC774\\uD2B8 ${l(s)}</p>`,j="\\uB300\\uB9CC \\uC804\\uCCB4 \\uC800\\uC218\\uC9C0 \\uC9C0\\uB3C4 \\uBCF4\\uAE30",L=`<div>\\uCD9C\\uCC98: \\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C \\uACF5\\uACF5\\uB370\\uC774\\uD130(\\uC800\\uC218\\uC9C0 \\uC218\\uBB38 \\uB370\\uC774\\uD130, \\uC800\\uC218\\uC9C0 \\uC77C\\uC77C \\uC6B4\\uC601 \\uD604\\uD669, \\uC800\\uC218\\uC9C0 \\uAE30\\uBCF8 \\uB370\\uC774\\uD130), \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8. \\uC800\\uC218\\uC728 = \\uC720\\uD6A8\\uC800\\uC218\\uB7C9 \\xF7 \\uC720\\uD6A8\\uC800\\uC218\\uC6A9\\uB7C9. 1\\uB9CC m\\xB3\\uB294 \\uBB3C \\uC57D 1\\uB9CC \\uD1A4\\uC785\\uB2C8\\uB2E4.</div>\n    <div>${B[n]}</div>`):(x=`<nav class="crumb"><a href="../../">Taiwan Data \\u53F0\\u7063\\u6578\\u64DA</a> \\u203A <a href="../">\\u53F0\\u7063\\u6C34\\u5EAB\\u6C34\\u60C5</a> \\u203A ${l(m)}</nav>\n  <h1>${l(d)}\\u5373\\u6642\\u84C4\\u6C34\\u7387</h1>\n  <p class="lead">${l(m)}\\u30FB${l(g)} \\u89C0\\u6E2C\\u30FB\\u8CC7\\u6599\\u66F4\\u65B0 ${l(s)}</p>`,j="\\u770B\\u5168\\u53F0\\u6C34\\u5EAB\\u5730\\u5716",L=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72\\u958B\\u653E\\u8CC7\\u6599\\uFF08\\u6C34\\u5EAB\\u6C34\\u60C5\\u8CC7\\u6599\\u3001\\u6C34\\u5EAB\\u6BCF\\u65E5\\u71DF\\u904B\\u72C0\\u6CC1\\u3001\\u6C34\\u5EAB\\u57FA\\u672C\\u8CC7\\u6599\\uFF09\\uFF0C\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\u3002\\u84C4\\u6C34\\u7387\\uFF1D\\u6709\\u6548\\u84C4\\u6C34\\u91CF \\xF7 \\u6709\\u6548\\u5BB9\\u91CF\\uFF0C1 \\u842C\\u7ACB\\u65B9\\u516C\\u5C3A\\u7D04\\u7B49\\u65BC 1 \\u842C\\u5678\\u6C34\\u3002</div>\n    <div>${B[n]}</div>`);let X=`\n  ${x}\n  <section class="box hero${_?" has-tank":""}">\n    <div class="info">\n      <div class="big">${C}</div>\n      <dl class="stats">${W.join("")}</dl>\n      <a class="cta" href="../">${j}</a>\n    </div>\n    ${_}\n  </section>\n  ${I}\n  ${Me(i,n)}\n  ${Ee(i,n)}\n  ${U}\n  ${D}\n  <footer>\n    ${L}\n  </footer>\n`;return{title:v,desc:R,body:X}}function me(e,t){let i=e.reservoirs.filter(s=>s.name),r={};for(let s of[...i].sort((n,h)=>-(n.capacity||0)+(h.capacity||0)))(r[s.region]=r[s.region]||[]).push(s);let c=e.generated_at;return{byRegion:r,updated:t==="en"?de(c):he(c)}}(async function(){try{let e=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?reservoir\\/(\\d+)\\/$/);if(!e)return;let t={en:"en",jp:"ja",kr:"ko"}[e[1]]||"zh",i=e[2],r=v=>fetch("/data/"+v,{cache:"no-cache"}).then(R=>R.ok?R.text():null).catch(()=>null),[c,s,n,h]=await Promise.all(["latest.json","history.csv","reservoir_info.json","alert.json"].map(r));if(!c||!s)return;let a=fe(c,s,n),$=a.latest.reservoirs.find(v=>v.id===i&&v.name);if(!$)return;let f=null;try{f=h?JSON.parse(h):null}catch(v){f=null}let d=me(a.latest,t),m=$e($,a.info[i],pe(s,i),f,d.byRegion[$.region],d.updated,t),g=document.querySelector(".wrap");if(!g)return;g.innerHTML=m.body,document.title=m.title;for(let[v,R]of[[\'meta[name="description"]\',m.desc],[\'meta[property="og:description"]\',m.desc],[\'meta[property="og:title"]\',m.title]]){let C=document.querySelector(v);C&&C.setAttribute("content",R)}}catch(e){console.log("\\u6C34\\u5EAB\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",e)}})();})();\n';

// build/client_births.txt
var client_births_default = '(()=>{var bt={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}};var Ct={FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},At={FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}},Lt={COUNTIES:{\\u57FA\\u9686\\u5E02:"Keelung",\\u81FA\\u5317\\u5E02:"Taipei",\\u65B0\\u5317\\u5E02:"New Taipei",\\u6843\\u5712\\u5E02:"Taoyuan",\\u65B0\\u7AF9\\u5E02:"Hsinchu City",\\u65B0\\u7AF9\\u7E23:"Hsinchu County",\\u82D7\\u6817\\u7E23:"Miaoli",\\u81FA\\u4E2D\\u5E02:"Taichung",\\u5F70\\u5316\\u7E23:"Changhua",\\u5357\\u6295\\u7E23:"Nantou",\\u96F2\\u6797\\u7E23:"Yunlin",\\u5609\\u7FA9\\u5E02:"Chiayi City",\\u5609\\u7FA9\\u7E23:"Chiayi County",\\u81FA\\u5357\\u5E02:"Tainan",\\u9AD8\\u96C4\\u5E02:"Kaohsiung",\\u5C4F\\u6771\\u7E23:"Pingtung",\\u5B9C\\u862D\\u7E23:"Yilan",\\u82B1\\u84EE\\u7E23:"Hualien",\\u81FA\\u6771\\u7E23:"Taitung",\\u6F8E\\u6E56\\u7E23:"Penghu",\\u91D1\\u9580\\u7E23:"Kinmen",\\u9023\\u6C5F\\u7E23:"Lienchiang (Matsu)"}};var wt=t=>t.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function yt(t,e){let i=Math.abs(t),r=i.toFixed(e),s=i*10**e,n=s-Math.floor(s);if(n<.4999||n>.5001)return r;let c=Math.abs(t).toFixed(Math.min(100,e+30)),l=c.slice(c.indexOf(".")+1+e);if(/^50*$/.test(l)){let a=c.slice(0,c.indexOf(".")+(e?1+e:0));r=Number(a.replace(".","").slice(-1))%2===0?a:Math.abs(t).toFixed(e)}return r}function Rt(t,e=6){if(e===6&&t>=1e-4&&t<1e6){let l=String(t);if(!l.includes("e")&&l.replace(".","").replace(/^0+/,"").length<=6)return l;let a=Math.floor(Math.log10(t));10**a>t?a--:10**(a+1)<=t&&a++;let d=yt(t,5-a);if(d.indexOf(".")<0?d.length<=6:d.indexOf(".")<=6)return d.includes(".")&&(d=d.replace(/0+$/,"").replace(/\\.$/,"")),d}if(t===0)return Object.is(t,-0)?"-0":"0";if(!Number.isFinite(t))return t>0?"inf":t<0?"-inf":"nan";let i=t<0;t=Math.abs(t);let[r,s]=t.toExponential(e-1).split("e"),n=Number(s),c;return n>=-4&&n<e?(c=yt(t,e-1-n),c.includes(".")&&(c=c.replace(/0+$/,"").replace(/\\.$/,""))):c=(r.includes(".")?r.replace(/0+$/,"").replace(/\\.$/,""):r)+"e"+(n<0?"-":"+")+String(Math.abs(n)).padStart(2,"0"),(i?"-":"")+c}var jt=new Map;function O(t,e){let i=jt.get(e);if(!i){if(i=e.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!i)throw new Error("fmt spec "+e);jt.set(e,i)}let[,r,s,n,c,l]=i,a,d=t<0||Object.is(t,-0);if(l==="f"||l==="%"){let h=l==="%"?t*100:t;if(a=yt(h,c===void 0?6:Number(c)),d=h>0||h===0&&!Object.is(h,-0)?!1:h<0&&Number(a.replace(/[^1-9]/g,""))!==0?!0:Object.is(h,-0)||h<0,n){let[m,b]=a.split(".");a=wt(m)+(b!==void 0?"."+b:"")}l==="%"&&(a+="%")}else if(l==="g"){if(a=Rt(Math.abs(t),c===void 0?6:Math.max(1,Number(c))),n){let[h,m]=a.split(".");a=(h.includes("e")?h:wt(h))+(m!==void 0?"."+m:"")}}else{if(!Number.isInteger(t))throw new Error("fmt int "+t+" "+e);a=String(Math.abs(t)),n&&(a=wt(a))}return d&&(a="-"+a),s&&a.length<Number(s)&&(a=r?d?"-"+a.slice(1).padStart(Number(s)-1,"0"):a.padStart(Number(s),"0"):a.padStart(Number(s))),a}var qt=/[&<>"\']/,nt=t=>qt.test(t=String(t))?t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):t;function It(t,e=0){let i=yt(t,e),r=+((t<0?"-":"")+i);return r}function kt(t){if(!t.includes(\'"\'))return t.split(",");let e=[],i="",r=!1;for(let s=0;s<t.length;s++){let n=t[s];r?n===\'"\'?t[s+1]===\'"\'?(i+=\'"\',s++):r=!1:i+=n:n===\'"\'?r=!0:n===","?(e.push(i),i=""):i+=n}return e.push(i),e}var Ht={bb:bt},{W:at,H:F,L:K,R:vt,T:R,B:st,MON:Ft,PREFIX:pe}=Ht.bb,E={LANG:"zh",EN:!1,JA:!1,KO:!1};function St(t){Object.assign(E,{LANG:t,EN:t==="en",JA:t==="ja",KO:t==="ko"})}var p=t=>O(t,",");function Dt(t,e){if(!e)return"";let i=(t-e)/e*100;return`${i>0?"\\u25B2":i<0?"\\u25BC":"\\u25B6"} ${O(Math.abs(i),".1f")}%`}function U(t){let e=parseInt(t.slice(0,4),10),i=parseInt(t.slice(5),10);return E.EN?`${Ft[i-1]} ${e}`:E.JA?`${e}\\u5E74${i}\\u6708`:E.KO?`${e}\\uB144 ${i}\\uC6D4`:`${e} \\u5E74 ${i} \\u6708`}function Ut(t,e,i=4,r=!1){r&&(t=0);let n=(e-t||e||1)/i,c=10**(String(Math.trunc(n)).length-1),l=[1,2,2.5,5,10].map(a=>a*c).find(a=>a>=n);return Math.max(Math.abs(t),Math.abs(e))>=1e4&&(l=[1,2,5,10,20,50,100,200,500,1e3,2e3,5e3,1e4].map(a=>a*1e3).find(a=>a>=l)),t=Math.floor(t/l)*l,e=-Math.floor(-e/l)*l,e===t&&(e=t+l),[t,e,l]}function pt(t,e=!1){if(t=Math.trunc(t),t<0)return"\\u2212"+pt(-t,e);if(e){if(E.EN)return t===0?"0":t>=1e6?`${O(t/1e6,"g")}M`:`${O(t/1e3,"g")}k`;let i=E.JA?"\\u4E07":E.KO?"\\uB9CC":" \\u842C";return t===0?"0":t>=1e6?`${O(t/1e4,"g")}${i}`:`${O(t/1e4,".1f")}${i}`}return p(t)}function zt(t,e,i,r){let s="",n=t,c=Math.max(Math.abs(t),Math.abs(e))>=1e4;for(;n<=e+1e-9;)s+=`<line x1="${K}" x2="${at-vt}" y1="${O(r(n),".1f")}" y2="${O(r(n),".1f")}" class="${t<0&&Math.abs(n)<1e-9?"z":"g"}"/><text x="${K-5}" y="${O(r(n)+4,".1f")}" text-anchor="end">${pt(n,c)}</text>`,n+=i;return s}function Mt(t,e){let i=e.length?Math.max(...e.map(s=>s[0])):0,r="";for(let[s,n,...c]of e){if(c.length){r+=`<text class="xl" x="${O(t(s),".1f")}" y="${F-8}" text-anchor="middle">${n}</text><text class="xs" x="${O(t(s),".1f")}" y="${F-8}" text-anchor="middle">${c[0]}</text>`;continue}r+=`<text x="${O(t(s),".1f")}" y="${F-8}" text-anchor="${s===0&&t(s)-K<12?"start":s===i&&at-vt-t(s)<12?"end":"middle"}">${n}</text>`}return r}function Et(t,e,i,r,s,n=""){return`<section class="box"><h2>${t}</h2>${e}<p class="tip">${nt(s)}</p><svg class="chart bd" viewBox="0 0 ${at} ${F}" role="img" aria-label="${nt(r)}">${i}</svg>${n}</section>`}function Pt(t,e,i,r,s=!1,n=null,c=!1){let l=e.flatMap(([,u])=>u.filter(f=>f!=null)).concat(c?[0]:[]),[a,d,h]=Ut(Math.min(...l),Math.max(...l),4,s),m=Math.max(1,t-1),b=u=>K+(at-K-vt-(n?E.EN?44:34:0))*u/m,N=u=>R+(F-R-st)*(d-u)/(d-a),$=zt(a,d,h,N),y=[];for(let[u,f]of e){let G=[],J="M";f.forEach((D,q)=>{if(D==null){J="M";return}G.push(`${J}${O(b(q),".1f")},${O(N(D),".1f")}`),J="L"}),$+=`<path d="${G.join(" ")}" class="line ${u}"/>`;let M=null;f.forEach((D,q)=>{D!=null&&(M=q)}),M!==null&&["b","d","y0"].includes(u)&&($+=`<circle cx="${O(b(M),".1f")}" cy="${O(N(f[M]),".1f")}" r="4" class="dot ${u}"/>`),n&&M!==null&&u in n&&y.push([N(f[M]),b(M),n[u]])}y.sort((u,f)=>u[0]-f[0]||u[1]-f[1]||(u[2]<f[2]?-1:u[2]>f[2]?1:0));for(let u=1;u<y.length;u++)y[u][0]=Math.max(y[u][0],y[u-1][0]+15);$+=y.map(([u,f,G])=>`<text x="${O(f+8,".1f")}" y="${O(u+4,".1f")}" class="lab">${G}</text>`).join(""),$+=Mt(b,i);let w=t>1?b(1)-b(0):at-K-vt;return $+=r.map((u,f)=>`<rect x="${O(b(f)-w/2,".1f")}" y="${R}" width="${O(w,".1f")}" height="${F-R-st}" class="hit" tabindex="0" data-tip="${nt(u)}"/>`).join(""),$}function Z(t,e=!1){return t===0?"0":(t<0?"\\u2212":"+")+pt(Math.abs(t),e).replace(/ /g,"")}var et={bb:bt,ja:Ct,ko:At,en:Lt};var{MON:X,PREFIX:_t,COUNTIES:xt,ISLANDS:Yt,REGIONS:Vt,REGIONS_EN:Zt,REGIONS_KO:Xt}=et.bb,ht=Object.fromEntries(xt),Qt="https://taiwandata.info",o=(t,e,i,r)=>E.EN?e:E.JA?i:E.KO?r:t,W=t=>O(t,".1f");function _(t){var e,i,r;return E.JA?t==="\\u5168\\u53F0"?"\\u53F0\\u6E7E\\u5168\\u4F53":(e=et.ja.COUNTIES[t])!=null?e:t:E.KO?t==="\\u5168\\u53F0"?"\\uB300\\uB9CC \\uC804\\uCCB4":(i=et.ko.COUNTIES[t])!=null?i:t:E.EN?t==="\\u5168\\u53F0"?"All Taiwan":t==="\\u9023\\u6C5F\\u7E23"?"Matsu":(r=et.en.COUNTIES[t])!=null?r:t:t}var T=t=>t[0]+t[1],C=t=>t[2]+t[3],it=(t,e)=>Object.prototype.hasOwnProperty.call(t,e),z=(t,e)=>`${t}-${String(e).padStart(2,"0")}`;function Wt(t){let e=t.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(h=>h),i=kt(e[0]),r=h=>i.indexOf(h),s=r("month"),n=r("county"),c=r("population"),l=["births_m","births_f","deaths_m","deaths_f"].map(r),a={},d={};for(let h=1;h<e.length;h++){let m=kt(e[h]),b=m[n].replace(/\u53F0/g,"\\u81FA"),N=m[s],$=l.map(y=>parseInt(m[y],10));for(let y of[b,"\\u5168\\u53F0"]){let w=a[y]||(a[y]={}),u=w[N]||(w[N]=[0,0,0,0]);for(let f=0;f<4;f++)u[f]+=$[f]}c>=0&&m[c]&&((d[b]||(d[b]={}))[N]=parseInt(m[c],10))}return{data:a,pop:d}}function te(t,e,i){for(let r=0;r<8;r++)for(let s of[1,2,2.5,5]){let n=s*10**r;if(i*n>=1e4&&n%1e3)continue;let c=e?Math.ceil(e/n):0,l=t?Math.ceil(t/n):0;if(c+l<=i)return[n,i-l]}return[Math.max(t,e,1),0]}function ee(t,e){t=0;let r=(e-t||e||1)/5,s=10**(String(Math.trunc(r)).length-1),n=[1,2,2.5,5,10].map(c=>c*s).find(c=>c>=r);return Math.max(Math.abs(t),Math.abs(e))>=1e4&&(n=[1,2,5,10,20,50,100,200,500,1e3,2e3,5e3,1e4].map(c=>c*1e3).find(c=>c>=n)),t=Math.floor(t/n)*n,e=-Math.floor(-e/n)*n,e===t&&(e=t+n),[t,e,n]}function ne(t,e,i,r,s){let n=e.map((S,P)=>S-i[P]),[c,l,a]=ee(0,Math.max(...e,...i)),d=Math.max(1,It((l-c)/a)),[h,m]=te(-Math.min(...n,0),Math.max(...n,0),d),b=m*h,N=b-d*h,$=Math.max(1,t.length-1),y=at-50,w=S=>K+6+(y-K-12)*S/$,u=S=>R+(F-R-st)*(l-S)/(l-c),f=S=>R+(F-R-st)*(b-S)/(b-N),G=l>=1e4,J=Math.max(Math.abs(N),Math.abs(b))>=1e4,M="";for(let S=0;S<=d;S++){let P=c+S*a,rt=N+S*h,Y=u(P);M+=`<line x1="${K}" x2="${y}" y1="${W(Y)}" y2="${W(Y)}" class="${rt===0?"z":"g"}"/><text x="${K-5}" y="${W(Y+4)}" text-anchor="end">${pt(P,G)}</text><text x="${y+5}" y="${W(Y+4)}" class="rax">${Z(rt,J)}</text>`}let D=$?w(1)-w(0):y-K,q=Math.max(2,D*.66);M+=n.map((S,P)=>`<rect x="${W(w(P)-q/2)}" y="${W(Math.min(f(0),f(S)))}" width="${W(q)}" height="${W(Math.abs(f(S)-f(0)))}" class="bar ni"/>`).join("");for(let[S,P]of[["b",e],["d",i]])M+=`<path d="${P.map((rt,Y)=>`${Y===0?"M":"L"}${W(w(Y))},${W(u(rt))}`).join(" ")}" class="line ${S}"/>`,M+=`<circle cx="${W(w($))}" cy="${W(u(P[P.length-1]))}" r="4" class="dot ${S}"/>`;return M+=Mt(w,r),M+=s.map((S,P)=>`<rect x="${W(w(P)-D/2)}" y="${R}" width="${W(D)}" height="${F-R-st}" class="hit" tabindex="0" data-tip="${nt(S)}"/>`).join(""),M}function ae(t,e){let i=Object.keys(e).sort(),r=i[i.length-1],s=parseInt(r.slice(0,4),10),n=parseInt(r.slice(5),10),c=g=>e[g]||[0,0,0,0],l=c(r),a=e[z(s-1,n)]||null,d=g=>{let x=[];for(let v=1;v<=n;v++)it(e,z(g,v))&&x.push(e[z(g,v)]);return x.length?[0,1,2,3].map(v=>x.reduce((k,A)=>k+A[v],0)):null};function h(g,x,v,k){let A=(ut,ft,gt,dt,mt)=>{let j=`<div class="yoy"${dt?"":" hidden"}>${o("\\u6BD4","","","")}${v} <b class="j-yoy">${Dt(gt,dt)}</b></div>`;return`<div class="j-${ft}"><div class="k"><i style="background:var(--${ft})"></i>${ut}</div><div class="v"><span class="j-v">${p(gt)}</span><small>${o("\\u4EBA","","\\u4EBA","\\uBA85")}</small></div><div class="sex"><span><i style="background:var(--male)"></i>${o("\\u7537","Male","\\u7537","\\uB0A8")} <span class="j-m">${p(mt[0])}</span></span><span><i style="background:var(--female)"></i>${o("\\u5973","Female","\\u5973","\\uC5EC")} <span class="j-f">${p(mt[1])}</span></span></div>${j}</div>`},L=T(g)-C(g),lt=x?T(x)-C(x):null,ct=`<div class="j-ni"><div class="k"><i style="background:var(--ni)"></i>${o("\\u81EA\\u7136\\u589E\\u6E1B","Natural change","\\u81EA\\u7136\\u5897\\u6E1B","\\uC790\\uC5F0 \\uC99D\\uAC10")}</div><div class="v"><span class="j-v">${Z(L)}</span><small>${o("\\u4EBA","","\\u4EBA","\\uBA85")}</small></div><div class="sex">${o("\\u51FA\\u751F\\u6E1B\\u6B7B\\u4EA1","Births \\u2212 deaths","\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1","\\uCD9C\\uC0DD\\u2212\\uC0AC\\uB9DD")}</div><div class="yoy"${lt!==null?"":" hidden"}>${k} <b class="j-yoy">${lt!==null?Z(lt):""}</b></div></div>`;return`<div class="duo">${A(o("\\u51FA\\u751F","Births","\\u51FA\\u751F","\\uCD9C\\uC0DD"),"birth",T(g),x&&T(x),g.slice(0,2))}${A(o("\\u6B7B\\u4EA1","Deaths","\\u6B7B\\u4EA1","\\uC0AC\\uB9DD"),"death",C(g),x&&C(x),g.slice(2,4))}${ct}</div>`}let m=t==="\\u5168\\u53F0"?"":_(t)+(E.JA?"\\u306E":" "),N=i.slice(-36).reverse().map(g=>`<option value="${g}"${g===r?" selected":""}>${U(g)}</option>`).join(""),$=h(l,a,o("\\u53BB\\u5E74\\u540C\\u6708","YoY","\\u524D\\u5E74\\u540C\\u6708\\u6BD4","\\uC804\\uB144 \\uB3D9\\uC6D4 \\uB300\\uBE44"),o("\\u53BB\\u5E74\\u540C\\u6708","Same month last year","\\u524D\\u5E74\\u540C\\u6708","\\uC804\\uB144 \\uB3D9\\uC6D4")),y=[`<section class="box" id="mbox"><h2 class="mhead"><select id="mpick" aria-label="${o("\\u9078\\u6708\\u4EFD","Choose month","\\u6708\\u3092\\u9078\\u629E","\\uC6D4 \\uC120\\uD0DD")}">${N}</select></h2>${$}</section>`],w=d(s),u=d(s-1);n>1&&w&&y.push(`<section class="box"><h2>${o("\\u4ECA\\u5E74\\u7D2F\\u8A08",`${s} YTD (Jan\\u2013${X[n-1]})`,`${s}\\u5E741\\uFF5E${n}\\u6708\\u306E\\u7D2F\\u8A08`,`${s}\\uB144 1~${n}\\uC6D4 \\uB204\\uACC4`)}</h2>${h(w,u,o("\\u53BB\\u5E74\\u540C\\u671F","YoY","\\u524D\\u5E74\\u540C\\u671F\\u6BD4","\\uC804\\uB144 \\uB3D9\\uAE30 \\uB300\\uBE44"),o("\\u53BB\\u5E74\\u540C\\u671F","Same period last year","\\u524D\\u5E74\\u540C\\u671F","\\uC804\\uB144 \\uB3D9\\uAE30"))}</section>`);let f=o("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u6708\\u6578\\u5B57","Hover or tap the chart to see each month","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u6708\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC6D4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4");function G(g,x,v,k,A=p,L="",lt=!1){let ct=[s,s-1,s-2].filter(j=>[...Array(12)].some((tt,I)=>it(e,z(j,I+1)))),ut=["y0","y1","y2"],ft=ct.map((j,tt)=>[ut[tt],[...Array(12)].map((I,Tt)=>it(e,z(j,Tt+1))?x(e[z(j,Tt+1)]):null)]),gt=\'<p class="legend">\'+ct.map((j,tt)=>`<span class="k ${ut[tt]}"></span>${j}${o(" \\u5E74","","\\u5E74","\\uB144")}`).join("")+"</p>",dt=[];for(let j=1;j<=12;j++){let tt=ct.filter(I=>it(e,z(I,j))).map(I=>`${I}${o(" \\u5E74 ",": ","\\u5E74 ","\\uB144: ")}${A(x(e[z(I,j)]))}`);dt.push(o(`${j} \\u6708${k}\\uFF1A`,`${X[j-1]} ${k}: `,`${j}\\u6708\\u306E${k}\\uFF1A`,`${j}\\uC6D4 ${k}: `)+tt.join(o("\\u3001",", ","\\u3001",", ")))}let mt=[...Array(12)].map((j,tt)=>{let I=tt+1;return[I-1,o(`${I}\\u6708`,X[I-1],`${I}\\u6708`,`${I}\\uC6D4`),o(String(I),X[I-1][0],String(I),String(I))]});return Et(g,(L?`<p class="lead">${L}</p>`:"")+gt,Pt(12,ft.slice().reverse(),mt,dt,!1,null,lt),o(`${m}${g}\\u6298\\u7DDA\\u5716`,`${m}${g}`,`${m}${g}\\u306E\\u6298\\u308C\\u7DDA\\u30B0\\u30E9\\u30D5`,`${m}${g} \\uAEBE\\uC740\\uC120 \\uADF8\\uB798\\uD504`),f)}let J=[],M=i.slice(-12),D=M.map(g=>T(c(g))),q=M.map(g=>C(c(g))),S=D.map((g,x)=>g-q[x]),P=M.map((g,x)=>{let v=D[x],k=q[x];return o(`${U(g)}\\uFF1A\\u51FA\\u751F ${p(v)}\\u3001\\u6B7B\\u4EA1 ${p(k)}\\u3001\\u81EA\\u7136\\u589E\\u6E1B ${Z(v-k)}`,`${U(g)}: ${p(v)} births, ${p(k)} deaths, natural change ${Z(v-k)}`,`${U(g)}\\uFF1A\\u51FA\\u751F ${p(v)}\\u3001\\u6B7B\\u4EA1 ${p(k)}\\u3001\\u81EA\\u7136\\u5897\\u6E1B ${Z(v-k)}`,`${U(g)}: \\uCD9C\\uC0DD ${p(v)}, \\uC0AC\\uB9DD ${p(k)}, \\uC790\\uC5F0 \\uC99D\\uAC10 ${Z(v-k)}`)}),rt=M.map((g,x)=>{let v=parseInt(g.slice(5),10);return[x,o(`${v}\\u6708`,X[v-1],`${v}\\u6708`,`${v}\\uC6D4`),o(String(v),X[v-1][0],String(v),String(v))]}),Y=ne(M,D,q,rt,P),H=S[S.length-1],ot=S.filter(g=>g<0).length,V=S.length,B=U(r),Bt=H<0?o(`${B}\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A <b>${p(-H)}</b> \\u4EBA`,`In ${B}, deaths exceeded births by <b>${p(-H)}</b>`,`${B}\\u306F\\u6B7B\\u4EA1\\u304C\\u51FA\\u751F\\u3092 <b>${p(-H)}</b>\\u4EBA\\u4E0A\\u56DE\\u308A\\u307E\\u3057\\u305F`,`${B}\\uC5D0\\uB294 \\uC0AC\\uB9DD\\uC774 \\uCD9C\\uC0DD\\uBCF4\\uB2E4 <b>${p(-H)}</b>\\uBA85 \\uB9CE\\uC558\\uC2B5\\uB2C8\\uB2E4`):H>0?o(`${B}\\u51FA\\u751F\\u6BD4\\u6B7B\\u4EA1\\u591A <b>${p(H)}</b> \\u4EBA`,`In ${B}, births exceeded deaths by <b>${p(H)}</b>`,`${B}\\u306F\\u51FA\\u751F\\u304C\\u6B7B\\u4EA1\\u3092 <b>${p(H)}</b>\\u4EBA\\u4E0A\\u56DE\\u308A\\u307E\\u3057\\u305F`,`${B}\\uC5D0\\uB294 \\uCD9C\\uC0DD\\uC774 \\uC0AC\\uB9DD\\uBCF4\\uB2E4 <b>${p(H)}</b>\\uBA85 \\uB9CE\\uC558\\uC2B5\\uB2C8\\uB2E4`):o(`${B}\\u51FA\\u751F\\u548C\\u6B7B\\u4EA1\\u4E00\\u6A23\\u591A`,`In ${B}, births and deaths were equal`,`${B}\\u306F\\u51FA\\u751F\\u3068\\u6B7B\\u4EA1\\u304C\\u540C\\u6570\\u3067\\u3057\\u305F`,`${B}\\uC5D0\\uB294 \\uCD9C\\uC0DD\\uACFC \\uC0AC\\uB9DD\\uC774 \\uAC19\\uC558\\uC2B5\\uB2C8\\uB2E4`),Kt=ot===V?o(`\\uFF0C\\u6700\\u8FD1 ${V} \\u500B\\u6708\\u6BCF\\u500B\\u6708\\u90FD\\u662F\\u6B7B\\u4EA1\\u6BD4\\u8F03\\u591A\\u3002`,`; deaths have outnumbered births in every one of the last ${V} months.`,`\\u3002\\u76F4\\u8FD1${V}\\u304B\\u6708\\u306F\\u3059\\u3079\\u3066\\u306E\\u6708\\u3067\\u6B7B\\u4EA1\\u304C\\u51FA\\u751F\\u3092\\u4E0A\\u56DE\\u3063\\u3066\\u3044\\u307E\\u3059\\u3002`,`. \\uCD5C\\uADFC ${V}\\uAC1C\\uC6D4 \\uB3D9\\uC548 \\uB9E4\\uB2EC \\uC0AC\\uB9DD\\uC774 \\uCD9C\\uC0DD\\uBCF4\\uB2E4 \\uB9CE\\uC558\\uC2B5\\uB2C8\\uB2E4.`):o(`\\uFF0C\\u6700\\u8FD1 ${V} \\u500B\\u6708\\u6709 ${ot} \\u500B\\u6708\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\u3002`,`; deaths outnumbered births in ${ot} of the last ${V} months.`,`\\u3002\\u76F4\\u8FD1${V}\\u304B\\u6708\\u306E\\u3046\\u3061${ot}\\u304B\\u6708\\u3067\\u6B7B\\u4EA1\\u304C\\u51FA\\u751F\\u3092\\u4E0A\\u56DE\\u308A\\u307E\\u3057\\u305F\\u3002`,`. \\uCD5C\\uADFC ${V}\\uAC1C\\uC6D4 \\uC911 ${ot}\\uAC1C\\uC6D4\\uC740 \\uC0AC\\uB9DD\\uC774 \\uCD9C\\uC0DD\\uBCF4\\uB2E4 \\uB9CE\\uC558\\uC2B5\\uB2C8\\uB2E4.`),Q=M.length;if(J.push(Et(o(`\\u51FA\\u751F\\u8207\\u6B7B\\u4EA1\\uFF1A\\u6700\\u8FD1 ${Q} \\u500B\\u6708`,`Births and deaths: last ${Q} months`,`\\u51FA\\u751F\\u3068\\u6B7B\\u4EA1\\uFF1A\\u76F4\\u8FD1${Q}\\u304B\\u6708`,`\\uCD9C\\uC0DD\\uACFC \\uC0AC\\uB9DD: \\uCD5C\\uADFC ${Q}\\uAC1C\\uC6D4`),`<p class="lead">${Bt}${Kt}</p><p class="legend"><span class="li"><span class="k b"></span>${o("\\u51FA\\u751F","Births","\\u51FA\\u751F","\\uCD9C\\uC0DD")}</span><span class="li"><span class="k d"></span>${o("\\u6B7B\\u4EA1","Deaths","\\u6B7B\\u4EA1","\\uC0AC\\uB9DD")}</span><span class="li"><i class="sq" style="background:var(--ni)"></i>${o("\\u81EA\\u7136\\u589E\\u6E1B\\uFF08\\u51FA\\u751F\\u6E1B\\u6B7B\\u4EA1\\uFF0C\\u53F3\\u8EF8\\uFF09","Natural change (births \\u2212 deaths, right axis)","\\u81EA\\u7136\\u5897\\u6E1B\\uFF08\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1\\u3001\\u53F3\\u8EF8\\uFF09","\\uC790\\uC5F0 \\uC99D\\uAC10(\\uCD9C\\uC0DD\\u2212\\uC0AC\\uB9DD, \\uC624\\uB978\\uCABD \\uCD95)")}</span></p>`,Y,o(`${m}\\u6700\\u8FD1 ${Q} \\u500B\\u6708\\u6BCF\\u6708\\u51FA\\u751F\\u3001\\u6B7B\\u4EA1\\u4EBA\\u6578\\u6298\\u7DDA\\u5716\\uFF0C\\u4EE5\\u53CA\\u81EA\\u7136\\u589E\\u6E1B\\u9577\\u689D\\u5716`,`${m}monthly births and deaths, last ${Q} months, with natural change as bars`,`${m}\\u76F4\\u8FD1${Q}\\u304B\\u6708\\u306E\\u6708\\u5225\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\u306E\\u6298\\u308C\\u7DDA\\u30B0\\u30E9\\u30D5\\u3068\\u81EA\\u7136\\u5897\\u6E1B\\u306E\\u68D2\\u30B0\\u30E9\\u30D5`,`${m}\\uCD5C\\uADFC ${Q}\\uAC1C\\uC6D4 \\uC6D4\\uBCC4 \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD \\uAEBE\\uC740\\uC120 \\uADF8\\uB798\\uD504\\uC640 \\uC790\\uC5F0 \\uC99D\\uAC10 \\uB9C9\\uB300\\uADF8\\uB798\\uD504`),f)),w){let g=T(w)-C(w),x=u?T(u)-C(u):null,v=o(n>1?`${s} \\u5E74 1\\uFF5E${n} \\u6708`:`${s} \\u5E74 1 \\u6708`,n>1?`Jan\\u2013${X[n-1]} ${s}`:`Jan ${s}`,n>1?`${s}\\u5E741\\uFF5E${n}\\u6708`:`${s}\\u5E741\\u6708`,n>1?`${s}\\uB144 1~${n}\\uC6D4`:`${s}\\uB144 1\\uC6D4`),k=L=>L<0?o(`\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A <b>${p(-L)}</b> \\u4EBA`,`deaths exceeded births by <b>${p(-L)}</b>`,`\\u6B7B\\u4EA1\\u304C\\u51FA\\u751F\\u3092 <b>${p(-L)}</b>\\u4EBA\\u4E0A\\u56DE\\u308A`,`\\uC0AC\\uB9DD\\uC774 \\uCD9C\\uC0DD\\uBCF4\\uB2E4 <b>${p(-L)}</b>\\uBA85 \\uB9CE\\uC558\\uACE0`):L>0?o(`\\u51FA\\u751F\\u6BD4\\u6B7B\\u4EA1\\u591A <b>${p(L)}</b> \\u4EBA`,`births exceeded deaths by <b>${p(L)}</b>`,`\\u51FA\\u751F\\u304C\\u6B7B\\u4EA1\\u3092 <b>${p(L)}</b>\\u4EBA\\u4E0A\\u56DE\\u308A`,`\\uCD9C\\uC0DD\\uC774 \\uC0AC\\uB9DD\\uBCF4\\uB2E4 <b>${p(L)}</b>\\uBA85 \\uB9CE\\uC558\\uACE0`):o("\\u51FA\\u751F\\u548C\\u6B7B\\u4EA1\\u4E00\\u6A23\\u591A","births and deaths were equal","\\u51FA\\u751F\\u3068\\u6B7B\\u4EA1\\u304C\\u540C\\u6570\\u3068\\u306A","\\uCD9C\\uC0DD\\uACFC \\uC0AC\\uB9DD\\uC774 \\uAC19\\uC558\\uACE0"),A;E.EN?A=`${v}: ${k(g)}`+(x!==null?` (same period last year: ${k(x)}).`:"."):E.JA?A=`${v}\\u306F${k(g)}`+(x!==null?`\\u307E\\u3057\\u305F\\uFF08\\u524D\\u5E74\\u540C\\u671F\\u306F${k(x)}\\u307E\\u3057\\u305F\\uFF09\\u3002`:"\\u307E\\u3057\\u305F\\u3002"):E.KO?A=`${v}\\uC5D0\\uB294 ${k(g)}`+(x!==null?`, \\uC804\\uB144 \\uB3D9\\uAE30\\uC5D0\\uB294 ${k(x).slice(0,-1)}\\uC2B5\\uB2C8\\uB2E4.`:""):A=`${v}${k(g)}`+(x!==null?`\\uFF1B\\u53BB\\u5E74\\u540C\\u671F${k(x)}\\u3002`:"\\u3002"),A=A.replaceAll("\\uB9CE\\uC558\\uACE0\\uC2B5\\uB2C8\\uB2E4","\\uB9CE\\uC558\\uC2B5\\uB2C8\\uB2E4"),E.KO&&x===null&&(A=A.endsWith("\\uACE0")?A.slice(0,-1)+"\\uC2B5\\uB2C8\\uB2E4.":A),J.push(G(o("\\u6BCF\\u6708\\u81EA\\u7136\\u589E\\u6E1B\\uFF1A\\u8DDF\\u524D\\u5169\\u5E74\\u6BD4","Monthly natural change vs the past two years","\\u6708\\u5225\\u81EA\\u7136\\u5897\\u6E1B\\uFF1A\\u904E\\u53BB2\\u5E74\\u3068\\u306E\\u6BD4\\u8F03","\\uC6D4\\uBCC4 \\uC790\\uC5F0 \\uC99D\\uAC10: \\uCD5C\\uADFC 2\\uB144\\uACFC \\uBE44\\uAD50"),L=>T(L)-C(L),"g",o("\\u81EA\\u7136\\u589E\\u6E1B","natural change","\\u81EA\\u7136\\u5897\\u6E1B","\\uC790\\uC5F0 \\uC99D\\uAC10"),Z,A,!0))}return J.push(G(o("\\u6BCF\\u6708\\u51FA\\u751F\\uFF1A\\u8DDF\\u524D\\u5169\\u5E74\\u6BD4","Monthly births vs the past two years","\\u6708\\u5225\\u51FA\\u751F\\u6570\\uFF1A\\u904E\\u53BB2\\u5E74\\u3068\\u306E\\u6BD4\\u8F03","\\uC6D4\\uBCC4 \\uCD9C\\uC0DD\\uC544 \\uC218: \\uCD5C\\uADFC 2\\uB144\\uACFC \\uBE44\\uAD50"),T,"b",o("\\u51FA\\u751F","births","\\u51FA\\u751F\\u6570","\\uCD9C\\uC0DD\\uC544 \\uC218"))),J.push(G(o("\\u6BCF\\u6708\\u6B7B\\u4EA1\\uFF1A\\u8DDF\\u524D\\u5169\\u5E74\\u6BD4","Monthly deaths vs the past two years","\\u6708\\u5225\\u6B7B\\u4EA1\\u6570\\uFF1A\\u904E\\u53BB2\\u5E74\\u3068\\u306E\\u6BD4\\u8F03","\\uC6D4\\uBCC4 \\uC0AC\\uB9DD\\uC790 \\uC218: \\uCD5C\\uADFC 2\\uB144\\uACFC \\uBE44\\uAD50"),C,"d",o("\\u6B7B\\u4EA1","deaths","\\u6B7B\\u4EA1\\u6570","\\uC0AC\\uB9DD\\uC790 \\uC218"))),{top:y,out:J,last:r,a:l,cy:w}}function re(t,e,i,r){let s=parseInt(e.slice(0,4),10),n=parseInt(e.slice(5),10),c=xt.map(([d,h])=>{let m=t[d]||{},b=[0,1,2,3].map(N=>{let $=0;for(let y=1;y<=n;y++)it(m,z(s,y))&&($+=m[z(s,y)][N]);return $});return[d,h,T(b),C(b)]}),l=n>1?o(`${s} \\u5E74 1\\uFF5E${n} \\u6708`,`Jan\\u2013${X[n-1]} ${s}`,`${s}\\u5E741\\uFF5E${n}\\u6708`,`${s}\\uB144 1~${n}\\uC6D4`):U(e),a=c.slice().sort((d,h)=>h[2]-d[2]).map(([d,h,m,b])=>`<tr${d===i?\' class="me"\':""}><td><a href="${r}${h}/">${nt(_(d))}</a></td><td class="n">${p(m)}</td><td class="n">${p(b)}</td><td class="n${m<b?" neg":""}">${m>=b?"+":"\\u2212"}${p(Math.abs(m-b))}</td></tr>`).join("");return`<p class="note">${o(`${l}\\u7D2F\\u8A08\\uFF0C\\u4F9D\\u51FA\\u751F\\u4EBA\\u6578\\u6392\\u5E8F\\u3002`,`${l} total, sorted by births.`,`${l}\\u306E\\u7D2F\\u8A08\\u3001\\u51FA\\u751F\\u6570\\u306E\\u591A\\u3044\\u9806\\u3002`,`${l} \\uB204\\uACC4, \\uCD9C\\uC0DD\\uC544 \\uC218\\uAC00 \\uB9CE\\uC740 \\uC21C.`)}</p><table class="tw"><tr><th>${o("\\u7E23\\u5E02","County","\\u770C\\u30FB\\u5E02","\\uC2DC\\xB7\\uD604")}</th><th class="n">${o("\\u51FA\\u751F","Births","\\u51FA\\u751F","\\uCD9C\\uC0DD")}</th><th class="n">${o("\\u6B7B\\u4EA1","Deaths","\\u6B7B\\u4EA1","\\uC0AC\\uB9DD")}</th><th class="n">${o("\\u51FA\\u751F\\u6E1B\\u6B7B\\u4EA1","Births \\u2212 deaths","\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1","\\uCD9C\\uC0DD\\u2212\\uC0AC\\uB9DD")}</th></tr>${a}</table>`}function se(t,e,i,r,s){let n=Object.entries(t.counties).filter(([a])=>it(ht,a)).map(([a,d])=>`<path d="${d}" data-c="${a}" data-n="${_(a)}" data-u="${s}${ht[a]}/" tabindex="0"${a===r?\' class="me"\':""}/>`).join(""),c=Yt.map(([a,d])=>`<rect x="24" y="${d}" width="170" height="90" rx="12" class="isl${a===r?" me":""}" data-c="${a}" data-n="${_(a)}" data-u="${s}${ht[a]}/" tabindex="0"/><text x="109" y="${d+53}" text-anchor="middle">${o(a.slice(0,2),_(a),a.slice(0,2),et.ko.ISLAND_SHORT[a])}</text>`).join(""),l=`<div class="seg" role="group" aria-label="${o("\\u5730\\u5716\\u986F\\u793A","Map shows","\\u5730\\u56F3\\u306E\\u8868\\u793A","\\uC9C0\\uB3C4 \\uD45C\\uC2DC")}"><button type="button" data-k="b" aria-pressed="true">${o("\\u51FA\\u751F\\u7387","Birth rate","\\u51FA\\u751F\\u7387","\\uCD9C\\uC0DD\\uB960")}</button><button type="button" data-k="d" aria-pressed="false">${o("\\u6B7B\\u4EA1\\u7387","Death rate","\\u6B7B\\u4EA1\\u7387","\\uC0AC\\uB9DD\\uB960")}</button><button type="button" data-k="g" aria-pressed="false">${o("\\u81EA\\u7136\\u589E\\u52A0\\u7387","Natural increase","\\u81EA\\u7136\\u5897\\u52A0\\u7387","\\uC790\\uC5F0\\uC99D\\uAC00\\uC728")}</button></div>`;return`<section class="box mapbox"><h2>${o("\\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF08","By county (","\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u5730\\u56F3\\uFF08","\\uC2DC\\xB7\\uD604\\uBCC4 \\uC9C0\\uB3C4(")}<span class="j-mapmonth">${U(i)}</span>${o("\\uFF09",")","\\uFF09",")")}</h2>${l}<p class="tip" id="maptip">${o("\\u6ED1\\u904E\\u6216\\u9EDE\\u7E23\\u5E02\\u770B\\u6578\\u5B57\\uFF0C\\u518D\\u9EDE\\u4E00\\u6B21\\u9032\\u5165\\u8A72\\u7E23\\u5E02","Hover or tap a county for its numbers; tap again to open it","\\u770C\\u30FB\\u5E02\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u6570\\u5024\\u3092\\u8868\\u793A\\u3001\\u3082\\u3046\\u4E00\\u5EA6\\u30BF\\u30C3\\u30D7\\u3067\\u305D\\u306E\\u770C\\u30FB\\u5E02\\u306E\\u30DA\\u30FC\\u30B8\\u3078","\\uC2DC\\xB7\\uD604\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC218\\uCE58\\uAC00 \\uB098\\uC624\\uACE0, \\uD55C \\uBC88 \\uB354 \\uD0ED\\uD558\\uBA74 \\uD574\\uB2F9 \\uC2DC\\xB7\\uD604 \\uD398\\uC774\\uC9C0\\uB85C \\uC774\\uB3D9\\uD569\\uB2C8\\uB2E4")}</p><svg class="tmap" viewBox="0 0 ${t.width} ${t.height}" role="img" aria-label="${o("\\u5404\\u7E23\\u5E02\\u51FA\\u751F\\u3001\\u6B7B\\u4EA1\\u4EBA\\u6578\\u5730\\u5716","Map of births and deaths by county","\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\u306E\\u5730\\u56F3","\\uC2DC\\xB7\\uD604\\uBCC4 \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD \\uC9C0\\uB3C4")}">${n}${c}</svg><div class="mleg" id="mapleg"></div><details><summary>${o("\\u770B\\u5404\\u7E23\\u5E02\\u6578\\u5B57","Numbers by county","\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u6570\\u5024\\u3092\\u898B\\u308B","\\uC2DC\\xB7\\uD604\\uBCC4 \\uC218\\uCE58 \\uBCF4\\uAE30")}</summary>${re(e,i,r,s)}</details></section>`}function ie(t,e){let i=(s,n)=>`<a href="${n}"${s===t?\' class="on" aria-current="page"\':""}>${_(s)}</a>`,r=`<div class="g">${i("\\u5168\\u53F0",e||"./")}</div>`+Vt.map(([s,n])=>`<h4>${o(s,Zt[s],s,Xt[s])}</h4><div class="g">`+n.map(c=>i(c,`${e}${ht[c]}/`)).join("")+"</div>").join("");return`<div class="pick"><button type="button" id="pickbtn" aria-expanded="false" aria-controls="pickpanel">${_(t)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><small>${o("\\u63DB\\u7E23\\u5E02","Change county","\\u770C\\u30FB\\u5E02\\u3092\\u5909\\u66F4","\\uC2DC\\xB7\\uD604 \\uBCC0\\uACBD")}</small></button><nav class="pickpanel" id="pickpanel" aria-label="${o("\\u9078\\u7E23\\u5E02","Choose county","\\u770C\\u30FB\\u5E02\\u3092\\u9078\\u629E","\\uC2DC\\xB7\\uD604 \\uC120\\uD0DD")}" hidden>${r}</nav></div>`}function Ot(t,e,i){let r=Object.keys(t.\\u5168\\u53F0).sort().slice(-48),s=l=>r.map(a=>l[a]===void 0?null:l[a]),n={},c={};for(let[l]of xt)n[l]=s(t[l]||{});for(let[l]of xt)c[l]=r.map(a=>e[l]&&e[l][a]!==void 0?e[l][a]:null);return JSON.stringify({m:r,t:s(t[i]),c:n,p:c})}function Gt(t,e,i,r,s){let{top:n,out:c,last:l,a,cy:d}=ae(r,e[r]),h=parseInt(l.slice(0,4),10),m=parseInt(l.slice(5),10),b=`births/${s?s+"/":""}`,N=`${Qt}/${_t[E.LANG]}${b}`,$=U(l),y,w,u,f;E.EN?(f=r==="\\u5168\\u53F0"?"Taiwan":`${_(r)}, Taiwan`,y=`${f} Births and Deaths, ${$}: ${p(T(a))} Births, ${p(C(a))} Deaths | Taiwan Vital Statistics`,w=`Taiwan vital statistics from the Ministry of the Interior: ${f} recorded ${p(T(a))} births and ${p(C(a))} deaths in ${$}.`+(d?` Jan\\u2013${X[m-1]} ${h}: ${p(T(d))} births, ${p(C(d))} deaths.`:"")+" Natural change (births minus deaths), comparison with the past two years, and a county map.",u=`<div>Source: Department of Household Registration, Ministry of the Interior, open data (monthly births and deaths by village, added up here by county and for all of Taiwan). Figures are by month of registration, not the month of birth or death. Checked daily; usually published early in the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):E.JA?(f=r==="\\u5168\\u53F0"?"\\u53F0\\u6E7E":`\\u53F0\\u6E7E\\u30FB${_(r)}`,y=`${f}\\u306E\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\uFF1A${$}\\u306F\\u51FA\\u751F ${p(T(a))}\\u4EBA\\u3001\\u6B7B\\u4EA1 ${p(C(a))}\\u4EBA\\uFF5C\\u53F0\\u6E7E\\u306E\\u4EBA\\u53E3\\u52D5\\u614B\\u7D71\\u8A08`,w=`\\u5185\\u653F\\u90E8\\u6238\\u653F\\u53F8\\u306E\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${$}\\u306E${f}\\u306E\\u51FA\\u751F\\u6570\\u306F ${p(T(a))}\\u4EBA\\u3001\\u6B7B\\u4EA1\\u6570\\u306F ${p(C(a))}\\u4EBA\\u3002`+(d?`${h}\\u5E741\\uFF5E${m}\\u6708\\u306E\\u7D2F\\u8A08\\u306F\\u51FA\\u751F ${p(T(d))}\\u4EBA\\u3001\\u6B7B\\u4EA1 ${p(C(d))}\\u4EBA\\u3002`:"")+"\\u81EA\\u7136\\u5897\\u6E1B\\uFF08\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1\\uFF09\\u3001\\u904E\\u53BB2\\u5E74\\u3068\\u306E\\u6BD4\\u8F03\\u3001\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u5730\\u56F3\\u3002",u=`<div>\\u51FA\\u5178\\uFF1A\\u5185\\u653F\\u90E8\\u6238\\u653F\\u53F8\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u300C\\u52D5\\u614B\\u8CC7\\u6599\\u7D71\\u8A08\\u8868\\u300D\\uFF08\\u6751\\u91CC\\u5225\\u306E\\u6BCE\\u6708\\u306E\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\u3092\\u3001\\u672C\\u30B5\\u30A4\\u30C8\\u3067\\u770C\\u30FB\\u5E02\\u5225\\u3068\\u53F0\\u6E7E\\u5168\\u4F53\\u306B\\u96C6\\u8A08\\uFF09\\u3002\\u6570\\u5024\\u306F\\u6238\\u7C4D\\u767B\\u9332\\u306E\\u6708\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3001\\u5B9F\\u969B\\u306B\\u51FA\\u751F\\u30FB\\u6B7B\\u4EA1\\u3057\\u305F\\u6708\\u3067\\u306F\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6BCE\\u65E5\\u78BA\\u8A8D\\u3057\\u3066\\u304A\\u308A\\u3001\\u901A\\u5E38\\u306F\\u7FCC\\u6708\\u4E0A\\u65EC\\u306B\\u524D\\u6708\\u5206\\u304C\\u767A\\u8868\\u3055\\u308C\\u307E\\u3059\\u3002</div>\n    <div>${et.ja.FOOT}</div>`):E.KO?(f=r==="\\u5168\\u53F0"?"\\uB300\\uB9CC":`\\uB300\\uB9CC ${_(r)}`,y=`${f} \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD\\uC790 \\uC218: ${$} \\uCD9C\\uC0DD ${p(T(a))}\\uBA85, \\uC0AC\\uB9DD ${p(C(a))}\\uBA85 | \\uB300\\uB9CC \\uC778\\uAD6C \\uB3D9\\uD0DC \\uD1B5\\uACC4`,w=`\\uB0B4\\uC815\\uBD80 \\uD638\\uC815\\uC0AC \\uCD5C\\uC2E0 \\uD1B5\\uACC4: ${$} ${f}\\uC758 \\uCD9C\\uC0DD\\uC544 \\uC218\\uB294 ${p(T(a))}\\uBA85, \\uC0AC\\uB9DD\\uC790 \\uC218\\uB294 ${p(C(a))}\\uBA85.`+(d?` ${h}\\uB144 1~${m}\\uC6D4 \\uB204\\uACC4\\uB294 \\uCD9C\\uC0DD ${p(T(d))}\\uBA85, \\uC0AC\\uB9DD ${p(C(d))}\\uBA85.`:"")+" \\uC790\\uC5F0 \\uC99D\\uAC10(\\uCD9C\\uC0DD\\u2212\\uC0AC\\uB9DD), \\uCD5C\\uADFC 2\\uB144\\uACFC\\uC758 \\uBE44\\uAD50, \\uC2DC\\xB7\\uD604\\uBCC4 \\uC9C0\\uB3C4.",u=`<div>\\uCD9C\\uCC98: \\uB0B4\\uC815\\uBD80 \\uD638\\uC815\\uC0AC \\uACF5\\uACF5\\uB370\\uC774\\uD130 \\u300C\\uB3D9\\uD0DC\\uC790\\uB8CC\\uD1B5\\uACC4\\uD45C\\u300D(\\uCD0C\\uB9AC\\uBCC4 \\uC6D4\\uAC04 \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD\\uC790 \\uC218\\uB97C \\uC774 \\uC0AC\\uC774\\uD2B8\\uC5D0\\uC11C \\uC2DC\\xB7\\uD604\\uBCC4\\uACFC \\uB300\\uB9CC \\uC804\\uCCB4\\uB85C \\uD569\\uC0B0). \\uC218\\uCE58\\uB294 \\uD638\\uC801 \\uB4F1\\uB85D \\uC6D4 \\uAE30\\uC900\\uC774\\uBA70 \\uC2E4\\uC81C \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD \\uC6D4\\uC774 \\uC544\\uB2D9\\uB2C8\\uB2E4. \\uB9E4\\uC77C \\uD655\\uC778\\uD558\\uBA70, \\uBCF4\\uD1B5 \\uB2E4\\uC74C \\uB2EC \\uCD08\\uC5D0 \\uC804\\uC6D4\\uBD84\\uC774 \\uBC1C\\uD45C\\uB429\\uB2C8\\uB2E4.</div>\n    <div>${et.ko.FOOT}</div>`):(f=r==="\\u5168\\u53F0"?"\\u53F0\\u7063":r,y=`${f}\\u51FA\\u751F\\u8207\\u6B7B\\u4EA1\\u4EBA\\u6578\\uFF1A${$}\\u51FA\\u751F ${p(T(a))} \\u4EBA\\u3001\\u6B7B\\u4EA1 ${p(C(a))} \\u4EBA\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA`,w=`\\u5167\\u653F\\u90E8\\u6236\\u653F\\u53F8\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${$}${r==="\\u5168\\u53F0"?"\\u5168\\u53F0":r}\\u51FA\\u751F ${p(T(a))} \\u4EBA\\u3001\\u6B7B\\u4EA1 ${p(C(a))} \\u4EBA\\u3002`+(d?`${h} \\u5E74 1\\uFF5E${m} \\u6708\\u7D2F\\u8A08\\u51FA\\u751F ${p(T(d))} \\u4EBA\\u3001\\u6B7B\\u4EA1 ${p(C(d))} \\u4EBA\\u3002`:"")+"\\u81EA\\u7136\\u589E\\u6E1B\\uFF08\\u51FA\\u751F\\u6E1B\\u6B7B\\u4EA1\\uFF09\\u3001\\u8DDF\\u524D\\u5169\\u5E74\\u6BD4\\u8F03\\u3001\\u5404\\u7E23\\u5E02\\u5730\\u5716\\u3002",u=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u5167\\u653F\\u90E8\\u6236\\u653F\\u53F8\\u958B\\u653E\\u8CC7\\u6599\\u300C\\u52D5\\u614B\\u8CC7\\u6599\\u7D71\\u8A08\\u8868\\u300D\\uFF08\\u5404\\u6751\\u91CC\\u6BCF\\u6708\\u51FA\\u751F\\u3001\\u6B7B\\u4EA1\\u6578\\uFF0C\\u672C\\u7AD9\\u52A0\\u7E3D\\u6210\\u7E23\\u5E02\\u8207\\u5168\\u53F0\\uFF09\\u3002\\u6578\\u5B57\\u4F9D\\u6236\\u7C4D\\u767B\\u8A18\\u6708\\u4EFD\\u8A08\\u7B97\\uFF0C\\u4E0D\\u662F\\u5BE6\\u969B\\u51FA\\u751F\\u6216\\u6B7B\\u4EA1\\u7684\\u6708\\u4EFD\\uFF1B\\u6BCF\\u5929\\u6AA2\\u67E5\\u4E00\\u6B21\\uFF0C\\u901A\\u5E38\\u6BCF\\u6708\\u4E0A\\u65EC\\u516C\\u5E03\\u4E0A\\u500B\\u6708\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`);let G=s?"../":"",J=se(t,e,l,r,G),M=`<div class="wrap">\n  ${ie(r,G)}\n  <div class="top">${n.join("")}</div>\n  <div class="grid">${J}${c.join("")}</div>\n  <footer>\n    ${u}\n  </footer>\n</div>`;return{title:y,desc:w,url:N,wrap:M,json:Ot(e,i,r)}}var Nt=ht,Jt=et.bb.JS;(async function(){try{let t=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?births\\/(?:([a-z-]+)\\/)?$/);if(!t)return;let e={en:"en",jp:"ja",kr:"ko"}[t[1]]||"zh",i=t[2]||"",r=i?Object.keys(Nt).find($=>Nt[$]===i):"\\u5168\\u53F0";if(!r)return;let s=document.getElementById("bd-data"),n=document.querySelector(".wrap");if(!s||!n)return;let c=await fetch("/data/births/monthly.csv",{cache:"no-cache"}).then($=>$.ok?$.text():null).catch(()=>null);if(!c)return;let{data:l,pop:a}=Wt(c);if(!l[r]||Ot(l,a,r)===s.textContent)return;let d=await fetch("/reservoir/taiwan-map.json").then($=>$.ok?$.json():null).catch(()=>null);if(!d)return;St(e);let h=Gt(d,l,a,r,i),m=document.createElement("div");m.innerHTML=h.wrap;let b=m.firstElementChild;if(!b)return;n.replaceWith(b),s.textContent=h.json,document.title=h.title;for(let[$,y]of[[\'meta[name="description"]\',h.desc],[\'meta[property="og:description"]\',h.desc],[\'meta[property="og:title"]\',h.title]]){let w=document.querySelector($);w&&w.setAttribute("content",y)}let N=document.createElement("script");N.textContent=Jt.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(N)}catch(t){console.log("\\u51FA\\u751F\\u6B7B\\u4EA1\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",t)}})();})();\n';

// build/client_flights.txt
var client_flights_default = '(()=>{var U={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}};var ht={FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},ft={FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}};var gt=["ALL","TPE","KHH","TSA","RMQ"],mt=`<script>\n(function () {\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  function L(zh, en, ja, ko) { return EN ? en : JA ? ja : KO ? ko : zh; }\n  function f(x) { return x.toLocaleString("en-US"); }\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u6578\\u5B57\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  // \\u8F09\\u5BA2\\u7387\\u5716\\uFF1A\\u63DB\\u6A5F\\u5834\n  document.querySelectorAll("[data-swap]").forEach(function (grp) {\n    var box = grp.closest(".box");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        box.querySelectorAll("[data-pane]").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== b.getAttribute("data-k"); });\n      });\n    });\n  });\n\n  // \\u822A\\u9EDE\\u3001\\u822A\\u7A7A\\u516C\\u53F8\\u6392\\u884C\n  var D = JSON.parse(document.getElementById("rt-data").textContent);\n  var st = { p: D.P[0][0], s: "ALL", o: "pax", all: false };\n  var rbody = document.getElementById("rt-routes"), abody = document.getElementById("rt-airlines");\n  var more = document.getElementById("rt-more"), note = document.getElementById("rt-note");\n  function nm(list, i) { return (EN || JA || KO ? list[1][i] : null) || list[0][i]; }\n  function lfCell(p, s) {\n    var v = s ? p / s * 100 : 0;\n    return \'<td class="n lfc">\' + v.toFixed(1) + \'%<i><b style="width:\' + Math.min(100, v).toFixed(0) + \'%"></b></i></td>\';\n  }\n  function agg(rows, key) {\n    var m = {};\n    rows.forEach(function (r) {\n      var k = r[key], a = m[k] || (m[k] = { k: k, reg: r[0], f: 0, s: 0, p: 0, sub: [] });\n      a.f += r[3]; a.s += r[4]; a.p += r[5]; a.sub.push(r);\n    });\n    return Object.keys(m).map(function (k) { return m[k]; });\n  }\n  function sort(list) {\n    var min = D.min[st.p] || 0;\n    if (st.o === "pax") return list.sort(function (a, b) { return b.p - a.p; });\n    var ok = list.filter(function (a) { return a.f >= min; });\n    return ok.sort(function (a, b) { return st.o === "hi" ? b.p / b.s - a.p / a.s : a.p / a.s - b.p / b.s; });\n  }\n  function render() {\n    var rows = (D.D[st.p] || {})[st.s] || [];\n    var routes = sort(agg(rows, 1)), lines = sort(agg(rows, 2));\n    var lim = st.all ? 1e9 : 20, h = "";\n    routes.slice(0, lim).forEach(function (a, i) {\n      h += \'<tr class="main" data-i="\' + i + \'"><td class="r">\' + (i + 1) + "</td><td>" + nm(D.dn, a.k) +\n        (a.reg === 1 ? \'<span class="tag">\' + L("\\u5169\\u5CB8", "Mainland China", "\\u4E2D\\u56FD\\u5927\\u9678", "\\uC911\\uAD6D \\uBCF8\\uD1A0") + "</span>" : "") + \'</td><td class="n">\' + f(a.p) +\n        "</td>" + lfCell(a.p, a.s) + \'<td class="n fl">\' + f(a.f) + "</td></tr>";\n      a.sub.sort(function (x, y) { return y[5] - x[5]; }).forEach(function (r) {\n        h += \'<tr class="sub" data-of="\' + i + \'" hidden><td></td><td>\' + nm(D.an, r[2]) + \'</td><td class="n">\' + f(r[5]) + "</td>" +\n          lfCell(r[5], r[4]) + \'<td class="n fl">\' + f(r[3]) + "</td></tr>";\n      });\n    });\n    rbody.innerHTML = h;\n    more.hidden = routes.length <= 20;\n    more.textContent = st.all ? L("\\u53EA\\u770B\\u524D 20 \\u540D", "Show top 20", "\\u4E0A\\u4F4D20\\u4F4D\\u3060\\u3051\\u8868\\u793A", "\\uC0C1\\uC704 20\\uAC1C\\uB9CC \\uBCF4\\uAE30") : L("\\u770B\\u5168\\u90E8 " + routes.length + " \\u500B\\u822A\\u9EDE", "Show all " + routes.length + " destinations", "\\u5168" + routes.length + "\\u5C31\\u822A\\u5730\\u3092\\u8868\\u793A", "\\uC804\\uCCB4 \\uCDE8\\uD56D\\uC9C0 " + routes.length + "\\uACF3 \\uBCF4\\uAE30");\n    h = "";\n    lines.slice(0, st.all ? 1e9 : 20).forEach(function (a, i) {\n      var d = {}; a.sub.forEach(function (r) { d[r[1]] = 1; });\n      h += \'<tr><td class="r">\' + (i + 1) + "</td><td>" + nm(D.an, a.k) + \'</td><td class="n">\' + f(a.p) + "</td>" + lfCell(a.p, a.s) +\n        \'<td class="n fl">\' + Object.keys(d).length + "</td></tr>";\n    });\n    abody.innerHTML = h;\n    drawMap();\n    note.textContent = st.o === "pax" ? "" : L("\\u53EA\\u5217\\u9019\\u6BB5\\u671F\\u9593\\u81F3\\u5C11 " + f(D.min[st.p]) + " \\u500B\\u822A\\u73ED\\u7684\\u822A\\u9EDE\\u548C\\u822A\\u7A7A\\u516C\\u53F8\\u3002",\n      "Only routes and airlines with at least " + f(D.min[st.p]) + " flights in this period.",\n      "\\u3053\\u306E\\u671F\\u9593\\u306B " + f(D.min[st.p]) + " \\u4FBF\\u4EE5\\u4E0A\\u3042\\u308B\\u5C31\\u822A\\u5730\\u30FB\\u822A\\u7A7A\\u4F1A\\u793E\\u3060\\u3051\\u3092\\u8868\\u793A\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002",\n      "\\uC774 \\uAE30\\uAC04\\uC5D0 " + f(D.min[st.p]) + "\\uD3B8 \\uC774\\uC0C1 \\uC6B4\\uD56D\\uD55C \\uCDE8\\uD56D\\uC9C0\\uC640 \\uD56D\\uACF5\\uC0AC\\uB9CC \\uD45C\\uC2DC\\uD569\\uB2C8\\uB2E4.");\n  }\n  // \\u822A\\u7DDA\\u5730\\u5716\\uFF1A\\u7DDA\\u8D8A\\u7C97\\u65C5\\u5BA2\\u8D8A\\u591A\\uFF0C\\u984F\\u8272\\u662F\\u8F09\\u5BA2\\u7387\\uFF08\\u6DFA\\u8272\\u5730\\u5716\\uFF0C\\u8D8A\\u6EFF\\u8D8A\\u6DF1\\uFF09\\uFF1B\\u9EDE\\u57CE\\u5E02\\u770B\\u5404\\u822A\\u7A7A\\u516C\\u53F8\n  var svg = document.getElementById("rt-map"), ov = svg.querySelector(".ov"), info = document.getElementById("rt-info");\n  var LFC = [[90, "#2b5f5b"], [80, "#4b8e89"], [70, "#76b7b2"], [0, "#a9d3cf"]], sel = null, cur = [];\n  function lfColor(v) { for (var i = 0; i < LFC.length; i++) if (v >= LFC[i][0]) return LFC[i][1]; }\n  function showInfo(a) {\n    if (!a) {\n      var tp = 0; cur.forEach(function (x) { tp += x.p; });\n      info.innerHTML = \'<span class="muted">\' + L("\\u5171 " + cur.length + " \\u500B\\u822A\\u9EDE\\u3001\\u65C5\\u5BA2 " + f(tp) + " \\u4EBA\\u6B21\\u3002\\u9EDE\\u5730\\u5716\\u4E0A\\u7684\\u57CE\\u5E02\\u770B\\u5404\\u822A\\u7A7A\\u516C\\u53F8\\u3002",\n        cur.length + " destinations, " + f(tp) + " passengers. Tap a city to see its airlines.",\n        "\\u5C31\\u822A\\u5730 " + cur.length + " \\u304B\\u6240\\u3001\\u65C5\\u5BA2 " + f(tp) + " \\u4EBA\\u3002\\u5730\\u56F3\\u4E0A\\u306E\\u90FD\\u5E02\\u3092\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u822A\\u7A7A\\u4F1A\\u793E\\u5225\\u306B\\u8868\\u793A\\u3057\\u307E\\u3059\\u3002",\n        "\\uCDE8\\uD56D\\uC9C0 " + cur.length + "\\uACF3, \\uC5EC\\uAC1D " + f(tp) + "\\uBA85. \\uC9C0\\uB3C4\\uC758 \\uB3C4\\uC2DC\\uB97C \\uD0ED\\uD558\\uBA74 \\uD56D\\uACF5\\uC0AC\\uBCC4\\uB85C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4.") + "</span>";\n      return;\n    }\n    var h = "<h3>" + nm(D.dn, a.k) + "</h3><div>" + L("\\u65C5\\u5BA2 ", "Passengers ", "\\u65C5\\u5BA2 ", "\\uC5EC\\uAC1D ") + f(a.p) + L("\\u30FB\\u8F09\\u5BA2\\u7387 ", " \\xB7 load factor ", "\\u30FB\\u642D\\u4E57\\u7387 ", " \\xB7 \\uD0D1\\uC2B9\\uB960 ") +\n      (a.p / a.s * 100).toFixed(1) + "%" + L("\\u30FB\\u822A\\u73ED ", " \\xB7 flights ", "\\u30FB\\u4FBF\\u6570 ", " \\xB7 \\uD3B8\\uC218 ") + f(a.f) + "</div>";\n    var top = a.sub.slice().sort(function (x, y) { return y[5] - x[5]; }), mx = top[0][5] || 1;\n    h += \'<ul class="hbars">\' + top.slice(0, 8).map(function (r) {\n      return \'<li><span class="nm">\' + nm(D.an, r[2]) + \'</span><span class="track"><span class="fill" style="width:\' + (r[5] / mx * 100).toFixed(1) +\n        \'%;background:\' + lfColor(r[5] / r[4] * 100) + \'"></span></span><span class="val">\' + f(r[5]) + "<small>" + (r[5] / r[4] * 100).toFixed(1) + "%</small></span></li>";\n    }).join("") + "</ul>";\n    info.innerHTML = h;\n  }\n  function pick(k) {\n    sel = sel === k ? null : k;\n    ov.classList.toggle("dim", sel !== null);\n    ov.querySelectorAll("[data-k]").forEach(function (e) { e.classList.toggle("on", +e.getAttribute("data-k") === sel); });\n    showInfo(cur.filter(function (a) { return a.k === sel; })[0]);\n  }\n  function drawMap() {\n    var rows = (D.D[st.p] || {})[st.s] || [], u = WM.unit(svg), o = D.o[st.s], vb = svg.viewBox.baseVal;\n    cur = agg(rows, 1).filter(function (a) { return D.xy[a.k]; }).sort(function (a, b) { return a.p - b.p; });\n    if (!cur.some(function (a) { return a.k === sel; })) sel = null;\n    var mx = cur.length ? cur[cur.length - 1].p : 1;\n    ov.innerHTML = ""; ov.classList.toggle("dim", sel !== null);\n    var arcs = WM.el("g", {}), dots = WM.el("g", {}), labs = WM.el("g", {});\n    cur.forEach(function (a) {\n      var d = D.xy[a.k], dx = d[0] - o[0], dy = d[1] - o[1], len = Math.sqrt(dx * dx + dy * dy) || 1;\n      var bend = len * 0.22, nx = -dy / len, ny = dx / len;\n      if (ny > 0) { nx = -nx; ny = -ny; }   // \\u5F27\\u7DDA\\u5F80\\u5317\\u5F4E\n      var cx = (o[0] + d[0]) / 2 + nx * bend, cy = (o[1] + d[1]) / 2 + ny * bend;\n      var w = Math.max(1, Math.sqrt(a.p / mx) * 9), c = lfColor(a.p / a.s * 100), on = a.k === sel ? " on" : "";\n      var g = WM.el("g", { "class": "rt-arc" + on, "data-k": a.k });\n      var path = "M" + o[0] + "," + o[1] + "Q" + cx.toFixed(1) + "," + cy.toFixed(1) + " " + d[0] + "," + d[1];\n      g.appendChild(WM.el("path", { d: path, stroke: c, "stroke-width": w, "class": "ln" }));\n      g.appendChild(WM.el("path", { d: path, "class": "hit" }));\n      arcs.appendChild(g);\n      var dot = WM.el("g", { "class": "rt-dot" + on, "data-k": a.k });\n      dot.appendChild(WM.el("path", { d: "M" + d[0] + "," + d[1] + "h0", stroke: c, "stroke-width": Math.max(5, w + 3), "class": "pt" }));\n      dot.appendChild(WM.el("circle", { cx: d[0], cy: d[1], r: 11 * u, "class": "tap" }));\n      var t = WM.el("title", {}); t.textContent = nm(D.dn, a.k) + " " + f(a.p); dot.appendChild(t);\n      dots.appendChild(dot);\n    });\n    // \\u57CE\\u5E02\\u540D\\uFF1A\\u65C5\\u5BA2\\u591A\\u7684\\u5148\\u653E\\uFF0C\\u4E92\\u76F8\\u91CD\\u758A\\u6216\\u8D85\\u51FA\\u756B\\u9762\\u5C31\\u4E0D\\u653E\n    var fs = 12 * u, placed = [], x0 = vb.x, x1 = vb.x + vb.width, y0 = vb.y, y1 = vb.y + vb.height;\n    var r = svg.getBoundingClientRect();\n    x0 = vb.x + (vb.width - r.width * u) / 2; x1 = x0 + r.width * u; y0 = vb.y + (vb.height - r.height * u) / 2; y1 = y0 + r.height * u;\n    cur.slice().reverse().slice(0, 40).forEach(function (a) {\n      var d = D.xy[a.k], s = nm(D.dn, a.k), w = s.length * fs * (EN ? 0.56 : 1), bx = d[0] + 5 * u, by = d[1] - fs * 0.5;\n      var b = [bx, by - fs * 0.5, bx + w, by + fs * 0.6];\n      if (b[0] < x0 || b[2] > x1 || b[1] < y0 || b[3] > y1) return;\n      if (placed.some(function (q) { return b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]; })) return;\n      placed.push(b);\n      var t = WM.el("text", { x: bx, y: by + fs * 0.35, "font-size": fs, "style": "stroke-width:" + 3 * u });\n      t.textContent = s; labs.appendChild(t);\n    });\n    ov.appendChild(arcs); ov.appendChild(dots); ov.appendChild(labs);\n    showInfo(cur.filter(function (a) { return a.k === sel; })[0]);\n  }\n  ov.addEventListener("click", function (ev) { var g = ev.target.closest("[data-k]"); if (g) pick(+g.getAttribute("data-k")); });\n  svg.addEventListener("wmview", drawMap);\n  rbody.addEventListener("click", function (ev) {\n    var tr = ev.target.closest("tr.main"); if (!tr) return;\n    var open = !tr.classList.contains("open"); tr.classList.toggle("open", open);\n    rbody.querySelectorAll(\'tr.sub[data-of="\' + tr.getAttribute("data-i") + \'"]\').forEach(function (s) { s.hidden = !open; });\n  });\n  more.addEventListener("click", function () { st.all = !st.all; render(); });\n  document.querySelectorAll("[data-st]").forEach(function (grp) {\n    var key = grp.getAttribute("data-st");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        st[key] = b.getAttribute("data-k"); st.all = false; render();\n      });\n    });\n  });\n  WM.init(svg);\n  render();\n})();\n<\\/script>`;var vt=`<script>\n// \\u4E16\\u754C\\u5730\\u5716\\u5171\\u7528\\uFF1A\\u4E9E\\u6D32\\uFF0F\\u5168\\u7403\\u5207\\u63DB\\uFF0C\\u4EE5\\u53CA\\u300C\\u4E00\\u500B\\u87A2\\u5E55\\u50CF\\u7D20\\u7B49\\u65BC\\u5E7E\\u500B SVG \\u55AE\\u4F4D\\u300D\\uFF08\\u756B\\u7DDA\\u3001\\u5B57\\u7528\\uFF09\nwindow.WM = {\n  view: function (svg, v) {\n    svg.setAttribute("viewBox", svg.getAttribute("data-" + v));\n    svg.classList.toggle("world", v === "world");\n    svg.dispatchEvent(new Event("wmview"));\n  },\n  unit: function (svg) {\n    var vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();\n    return Math.max(vb.width / (r.width || 1), vb.height / (r.height || 1));\n  },\n  el: function (tag, attrs) {\n    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);\n    for (var k in attrs) e.setAttribute(k, attrs[k]);\n    return e;\n  },\n  init: function (svg) {\n    var box = svg.closest(".box");\n    var start = box.getBoundingClientRect().width >= 700 ? "world" : "asia";\n    box.querySelectorAll("[data-wmview] button").forEach(function (b) {\n      b.setAttribute("aria-pressed", b.getAttribute("data-k") === start);\n      b.addEventListener("click", function () {\n        b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        WM.view(svg, b.getAttribute("data-k"));\n      });\n    });\n    WM.view(svg, start);\n    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(function () { svg.dispatchEvent(new Event("wmview")); }, 150); });\n  }\n};\n<\\/script>`,yt="158",bt={asia:"327.8 86.4 177.8 179.0",world:"0 0 1000 386"},xt={\\u4E0A\\u6D77\\u6D66\\u6771:"[421.7,135.4]",\\u4E0A\\u6D77\\u8679\\u6A4B:"[420.4,135.2]",\\u4E0B\\u5730\\u5CF6:"[430.9,154.8]",\\u4E9E\\u5E87:"[405.7,213.1]",\\u4ED9\\u53F0:"[474.8,113.8]",\\u4F0A\\u65AF\\u5766\\u5821:"[163.2,104.1]",\\u4F11\\u58EB\\u9813:"[818.5,139.0]",\\u4F50\\u8CC0:"[445.3,129.2]",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"[82.1,72.6]",\\u514B\\u62C9\\u514B:"[418.2,184.6]",\\u51FD\\u9928:"[474.5,102.6]",\\u5317\\u4E5D\\u5DDE:"[447.3,127.0]",\\u5317\\u4EAC:"[407.2,107.8]",\\u5357\\u4EAC:"[413.5,133.5]",\\u5409\\u9686\\u5761:"[365.9,223.0]",\\u540D\\u53E4\\u5C4B:"[463.4,123.9]",\\u58A8\\u723E\\u672C:"[485.7,347.7]",\\u591A\\u502B\\u591A:"[862.1,96.7]",\\u5927\\u5206:"[449.3,128.1]",\\u5927\\u90B1:"[440.7,120.7]",\\u5927\\u962A:"[459.0,125.2]",\\u5967\\u514B\\u862D:"[568.9,345.7]",\\u5B89\\u5927\\u7565:"[756.7,126.4]",\\u5BAE\\u5D0E:"[448.5,133.1]",\\u5BBF\\u9727:"[427.7,199.7]",\\u5BCC\\u570B\\u5CF6:"[372.2,200.1]",\\u5BE7\\u6CE2:"[420.7,139.4]",\\u5C0F\\u677E:"[462.3,119.2]",\\u5CA1\\u5C71:"[455.2,124.2]",\\u5CC7\\u91CC\\u5CF6:"[403.3,258.5]",\\u5CF4\\u6E2F:"[383.9,182.0]",\\u5DF4\\u9ECE:"[90.4,80.2]",\\u5E03\\u62C9\\u683C:"[122.9,76.9]",\\u5E03\\u91CC\\u65AF\\u672C:"[508.7,316.0]",\\u5E1B\\u7409:"[457.1,208.7]",\\u5EC8\\u9580:"[411.5,155.7]",\\u5EE3\\u5CF6:"[452.6,125.2]",\\u5EE3\\u5DDE:"[398.1,159.3]",\\u6155\\u5C3C\\u9ED1:"[116.1,82.3]",\\u6210\\u90FD\\u5929\\u5E9C:"[373.4,137.9]",\\u65B0\\u52A0\\u5761:"[372.2,227.3]",\\u65B0\\u6F5F:"[469.8,114.3]",\\u65ED\\u5DDD:"[479.0,96.7]",\\u666E\\u5409:"[356.4,206.5]",\\u66FC\\u8C37\\u5ECA\\u66FC:"[362.8,188.5]",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"[363.2,189.2]",\\u672D\\u5E4C:"[476.9,99.4]",\\u675C\\u62DC:"[237.1,153.5]",\\u676D\\u5DDE:"[417.9,138.2]",\\u6771\\u4EAC\\u6210\\u7530:"[473.3,121.1]",\\u6771\\u4EAC\\u7FBD\\u7530:"[471.6,121.8]",\\u677E\\u5C71:"[451.9,127.1]",\\u69AE\\u5E02:"[376.9,173.6]",\\u6A80\\u9999\\u5C71:"[644.7,165.7]",\\u6AB3\\u57CE:"[361.9,215.1]",\\u6B66\\u6F22:"[400.6,136.5]",\\u6C76\\u840A:"[402.6,216.2]",\\u6C96\\u7E69:"[437.9,150.6]",\\u6CB3\\u5167:"[377.3,166.0]",\\u6CD5\\u862D\\u514B\\u798F:"[107.1,77.0]",\\u6D1B\\u6749\\u78EF:"[754.4,126.7]",\\u6DF1\\u5733:"[399.5,161.6]",\\u6E05\\u5DDE:"[437.5,118.1]",\\u6E05\\u9081:"[358.2,173.5]",\\u6EAB\\u54E5\\u83EF:"[741.2,79.7]",\\u6FB3\\u9580:"[398.9,163.1]",\\u6FDF\\u5DDE:"[434.7,128.1]",\\u718A\\u672C:"[446.8,130.1]",\\u77F3\\u57A3\\u5CF6:"[428.5,156.2]",\\u795E\\u6236:"[458.9,124.6]",\\u798F\\u5CA1:"[445.7,127.8]",\\u798F\\u5CF6:"[473.4,116.6]",\\u798F\\u5DDE:"[415.7,151.4]",\\u79CB\\u7530:"[472.8,109.2]",\\u7C73\\u5B50:"[453.4,121.9]",\\u7C73\\u862D:"[107.6,90.6]",\\u7D10\\u7D04:"[878.4,106.0]",\\u7DAD\\u4E5F\\u7D0D:"[129.4,83.0]",\\u7F85\\u99AC:"[117.4,102.5]",\\u80E1\\u5FD7\\u660E\\u5E02:"[379.6,198.1]",\\u820A\\u91D1\\u5C71:"[743.4,115.4]",\\u829D\\u52A0\\u54E5:"[839.2,101.9]",\\u82B1\\u5377:"[475.4,109.8]",\\u82BD\\u838A\\u91D1\\u862D:"[386.7,194.5]",\\u8328\\u57CE:"[473.4,119.8]",\\u84EE\\u59DC:"[384.4,195.2]",\\u8584\\u8377\\u5CF6:"[427.1,201.9]",\\u897F\\u96C5\\u5716:"[743.6,85.0]",\\u9054\\u62C9\\u65AF:"[813.8,129.9]",\\u912D\\u5DDE:"[399.6,124.9]",\\u91CD\\u6176:"[379.6,139.8]",\\u91D1\\u908A:"[374.6,195.8]",\\u91DC\\u5C71:"[441.5,122.9]","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"[422.1,194.7]",\\u95DC\\u5CF6:"[485.6,189.9]",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"[96.6,70.0]",\\u963F\\u5E03\\u9054\\u6BD4:"[235.1,156.1]",\\u96C5\\u52A0\\u9054:"[379.6,250.4]",\\u96EA\\u68A8:"[503.3,336.2]",\\u9752\\u5CF6:"[416.9,119.3]",\\u9752\\u68EE:"[474.1,105.8]",\\u975C\\u5CA1:"[467.2,124.1]",\\u9996\\u723E\\u4EC1\\u5DDD:"[434.6,115.9]",\\u9996\\u723E\\u91D1\\u6D66:"[435.6,115.6]",\\u9999\\u6E2F:"[399.8,162.6]",\\u99AC\\u5C3C\\u62C9:"[419.5,186.7]",\\u9AD8\\u677E:"[455.6,125.9]",\\u9AD8\\u77E5:"[454.6,127.9]",\\u9CF3\\u51F0\\u57CE:"[772.2,128.3]",\\u9E7F\\u5152\\u5CF6:"[446.4,133.3]",\\u4EF0\\u5149:"[350.4,179.3]",\\u5929\\u6D25:"[409.3,110.7]",\\u700B\\u967D:"[426.3,103.0]",\\u5927\\u9023:"[420.9,111.2]",\\u9577\\u6C99:"[397.8,144.5]",\\u897F\\u5B89:"[385.4,125.2]",\\u6606\\u660E:"[369.3,154.0]",\\u5357\\u660C:"[405.3,142.4]",\\u5408\\u80A5:"[408.3,132.7]",\\u6FDF\\u5357:"[408.9,117.7]",\\u7159\\u53F0:"[419.4,115.2]",\\u6EAB\\u5DDE:"[419.0,145.3]",\\u6CC9\\u5DDE:"[412.8,154.9]",\\u7121\\u932B:"[417.9,134.3]",\\u63DA\\u5DDE:"[415.9,131.0]",\\u5357\\u5BE7:"[383.8,161.7]",\\u8CB4\\u967D:"[380.0,149.6]",\\u6D77\\u53E3:"[390.2,170.0]",\\u4E09\\u4E9E:"[387.3,175.0]",\\u54C8\\u723E\\u6FF1:"[434.0,90.7]",\\u77F3\\u5BB6\\u838A:"[401.9,113.3]",\\u592A\\u539F:"[396.2,115.0]",\\u862D\\u5DDE:"[371.2,118.8]",\\u5E38\\u5DDE:"[416.1,133.0]",\\u90A3\\u9738:"[437.9,150.6]",\\u5BAE\\u53E4\\u5CF6:"[431.4,155.0]",\\u5FB7\\u91CC:"[297.5,143.3]",\\u5B5F\\u8CB7:"[285.8,172.6]",\\u6D77\\u9632:"[379.8,167.2]",\\u66B9\\u7C92:"[371.7,190.1]",\\u585E\\u73ED:"[488.1,184.8]",\\u5BCC\\u5C71:"[464.4,118.4]",\\u6210\\u90FD\\u96D9\\u6D41:"[372.1,137.1]",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"[868.2,111.3]",\\u502B\\u6566:"[82.1,72.6]",\\u66FC\\u8C37:"[363.2,189.2]",\\u80E1\\u5FD7\\u660E:"[379.6,198.1]"},$t={ALL:"[420.1,154.1]",TPE:"[420.1,154.1]",KHH:"[417.6,161.8]",TSA:"[421.0,154.1]",RMQ:"[418.4,156.6]"};var kt={AIRPORTS:{ALL:["\\u5168\\u90E8\\u6A5F\\u5834","All airports"],TPE:["\\u6843\\u5712","Taoyuan"],KHH:["\\u9AD8\\u96C4","Kaohsiung"],TSA:["\\u677E\\u5C71","Taipei Songshan"],RMQ:["\\u53F0\\u4E2D","Taichung"],HUN:["\\u82B1\\u84EE","Hualien"],TTT:["\\u53F0\\u6771","Taitung"],MZG:["\\u6F8E\\u6E56","Penghu"],TNN:["\\u53F0\\u5357","Tainan"],CYI:["\\u5609\\u7FA9","Chiayi"],CMJ:["\\u4E03\\u7F8E","Qimei"],WOT:["\\u671B\\u5B89","Wang-an"],KYD:["\\u862D\\u5DBC","Lanyu"],GNI:["\\u7DA0\\u5CF6","Green Island"],KNH:["\\u91D1\\u9580","Kinmen"],MFK:["\\u99AC\\u7956\\u5317\\u7AFF","Matsu Beigan"],PIF:["\\u5C4F\\u6771","Pingtung"],HSZ:["\\u65B0\\u7AF9","Hsinchu"],LZN:["\\u99AC\\u7956\\u5357\\u7AFF","Matsu Nangan"],HCN:["\\u6046\\u6625","Hengchun"]},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"Shanghai Pudong",\\u4E0A\\u6D77\\u8679\\u6A4B:"Shanghai Hongqiao",\\u4E0B\\u5730\\u5CF6:"Shimojishima",\\u4E9E\\u5E87:"Kota Kinabalu",\\u4ED9\\u53F0:"Sendai",\\u4F0A\\u65AF\\u5766\\u5821:"Istanbul",\\u4F11\\u58EB\\u9813:"Houston",\\u4F50\\u8CC0:"Saga",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"London Heathrow",\\u514B\\u62C9\\u514B:"Clark",\\u51FD\\u9928:"Hakodate",\\u5317\\u4E5D\\u5DDE:"Kitakyushu",\\u5317\\u4EAC:"Beijing",\\u5357\\u4EAC:"Nanjing",\\u5409\\u9686\\u5761:"Kuala Lumpur",\\u540D\\u53E4\\u5C4B:"Nagoya",\\u58A8\\u723E\\u672C:"Melbourne",\\u591A\\u502B\\u591A:"Toronto",\\u5927\\u5206:"Oita",\\u5927\\u90B1:"Daegu",\\u5927\\u962A:"Osaka",\\u5967\\u514B\\u862D:"Auckland",\\u5B89\\u5927\\u7565:"Ontario (California)",\\u5BAE\\u5D0E:"Miyazaki",\\u5BBF\\u9727:"Cebu",\\u5BCC\\u570B\\u5CF6:"Phu Quoc",\\u5BE7\\u6CE2:"Ningbo",\\u5C0F\\u677E:"Komatsu",\\u5CA1\\u5C71:"Okayama",\\u5CC7\\u91CC\\u5CF6:"Bali",\\u5CF4\\u6E2F:"Da Nang",\\u5DF4\\u9ECE:"Paris",\\u5E03\\u62C9\\u683C:"Prague",\\u5E03\\u91CC\\u65AF\\u672C:"Brisbane",\\u5E1B\\u7409:"Palau",\\u5EC8\\u9580:"Xiamen",\\u5EE3\\u5CF6:"Hiroshima",\\u5EE3\\u5DDE:"Guangzhou",\\u6155\\u5C3C\\u9ED1:"Munich",\\u6210\\u90FD\\u5929\\u5E9C:"Chengdu Tianfu",\\u65B0\\u52A0\\u5761:"Singapore",\\u65B0\\u6F5F:"Niigata",\\u65ED\\u5DDD:"Asahikawa",\\u666E\\u5409:"Phuket",\\u66FC\\u8C37\\u5ECA\\u66FC:"Bangkok Don Mueang",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"Bangkok Suvarnabhumi",\\u672D\\u5E4C:"Sapporo",\\u675C\\u62DC:"Dubai",\\u676D\\u5DDE:"Hangzhou",\\u6771\\u4EAC\\u6210\\u7530:"Tokyo Narita",\\u6771\\u4EAC\\u7FBD\\u7530:"Tokyo Haneda",\\u677E\\u5C71:"Matsuyama",\\u69AE\\u5E02:"Vinh",\\u6A80\\u9999\\u5C71:"Honolulu",\\u6AB3\\u57CE:"Penang",\\u6B66\\u6F22:"Wuhan",\\u6C76\\u840A:"Brunei",\\u6C96\\u7E69:"Okinawa",\\u6CB3\\u5167:"Hanoi",\\u6CD5\\u862D\\u514B\\u798F:"Frankfurt",\\u6D1B\\u6749\\u78EF:"Los Angeles",\\u6DF1\\u5733:"Shenzhen",\\u6E05\\u5DDE:"Cheongju",\\u6E05\\u9081:"Chiang Mai",\\u6EAB\\u54E5\\u83EF:"Vancouver",\\u6FB3\\u9580:"Macau",\\u6FDF\\u5DDE:"Jeju",\\u718A\\u672C:"Kumamoto",\\u77F3\\u57A3\\u5CF6:"Ishigaki",\\u795E\\u6236:"Kobe",\\u798F\\u5CA1:"Fukuoka",\\u798F\\u5CF6:"Fukushima",\\u798F\\u5DDE:"Fuzhou",\\u79CB\\u7530:"Akita",\\u7C73\\u5B50:"Yonago",\\u7C73\\u862D:"Milan",\\u7D10\\u7D04:"New York",\\u7DAD\\u4E5F\\u7D0D:"Vienna",\\u7F85\\u99AC:"Rome",\\u80E1\\u5FD7\\u660E\\u5E02:"Ho Chi Minh City",\\u820A\\u91D1\\u5C71:"San Francisco",\\u829D\\u52A0\\u54E5:"Chicago",\\u82B1\\u5377:"Hanamaki",\\u82BD\\u838A\\u91D1\\u862D:"Nha Trang (Cam Ranh)",\\u8328\\u57CE:"Ibaraki",\\u84EE\\u59DC:"Da Lat",\\u8584\\u8377\\u5CF6:"Bohol",\\u897F\\u96C5\\u5716:"Seattle",\\u9054\\u62C9\\u65AF:"Dallas",\\u912D\\u5DDE:"Zhengzhou",\\u91CD\\u6176:"Chongqing",\\u91D1\\u908A:"Phnom Penh",\\u91DC\\u5C71:"Busan","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"Boracay (Caticlan)",\\u95DC\\u5CF6:"Guam",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"Amsterdam",\\u963F\\u5E03\\u9054\\u6BD4:"Abu Dhabi",\\u96C5\\u52A0\\u9054:"Jakarta",\\u96EA\\u68A8:"Sydney",\\u9752\\u5CF6:"Qingdao",\\u9752\\u68EE:"Aomori",\\u975C\\u5CA1:"Shizuoka",\\u9996\\u723E\\u4EC1\\u5DDD:"Seoul Incheon",\\u9996\\u723E\\u91D1\\u6D66:"Seoul Gimpo",\\u9999\\u6E2F:"Hong Kong",\\u99AC\\u5C3C\\u62C9:"Manila",\\u9AD8\\u677E:"Takamatsu",\\u9AD8\\u77E5:"Kochi",\\u9CF3\\u51F0\\u57CE:"Phoenix",\\u9E7F\\u5152\\u5CF6:"Kagoshima",\\u4EF0\\u5149:"Yangon",\\u5929\\u6D25:"Tianjin",\\u700B\\u967D:"Shenyang",\\u5927\\u9023:"Dalian",\\u9577\\u6C99:"Changsha",\\u897F\\u5B89:"Xi\'an",\\u6606\\u660E:"Kunming",\\u5357\\u660C:"Nanchang",\\u5408\\u80A5:"Hefei",\\u6FDF\\u5357:"Jinan",\\u7159\\u53F0:"Yantai",\\u6EAB\\u5DDE:"Wenzhou",\\u6CC9\\u5DDE:"Quanzhou",\\u7121\\u932B:"Wuxi",\\u63DA\\u5DDE:"Yangzhou",\\u5357\\u5BE7:"Nanning",\\u8CB4\\u967D:"Guiyang",\\u6D77\\u53E3:"Haikou",\\u4E09\\u4E9E:"Sanya",\\u54C8\\u723E\\u6FF1:"Harbin",\\u77F3\\u5BB6\\u838A:"Shijiazhuang",\\u592A\\u539F:"Taiyuan",\\u862D\\u5DDE:"Lanzhou",\\u5E38\\u5DDE:"Changzhou",\\u90A3\\u9738:"Naha",\\u5BAE\\u53E4\\u5CF6:"Miyako",\\u5FB7\\u91CC:"Delhi",\\u5B5F\\u8CB7:"Mumbai",\\u80E1\\u5FD7\\u660E:"Ho Chi Minh City",\\u6D77\\u9632:"Hai Phong",\\u91D1\\u862D:"Cam Ranh",\\u66B9\\u7C92:"Siem Reap",\\u66FC\\u8C37:"Bangkok",\\u585E\\u73ED:"Saipan",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"Ontario (California)",\\u502B\\u6566:"London",\\u5BCC\\u5C71:"Toyama",\\u6210\\u90FD\\u96D9\\u6D41:"Chengdu Shuangliu",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"Washington Dulles"},AIRLINES:{\\u4E0A\\u6D77:"Shanghai Airlines",\\u4E2D\\u83EF:"China Airlines",\\u5168\\u4E9E\\u6D32:"AirAsia X",\\u5168\\u65E5\\u7A7A:"ANA",\\u5357\\u65B9:"China Southern",\\u53EF\\u4F9D:"Aero K",\\u53F0\\u7063\\u864E\\u822A:"Tigerair Taiwan",\\u5409\\u7965:"Juneyao Air",\\u56DB\\u5DDD:"Sichuan Airlines",\\u570B\\u6CF0:"Cathay Pacific",\\u570B\\u822A:"Air China",\\u571F\\u8033\\u5176:"Turkish Airlines",\\u5927\\u7063\\u5340:"Greater Bay Airlines",\\u5927\\u97D3:"Korean Air",\\u592A\\u967D\\u5BCC\\u570B:"Sun PhuQuoc Airways",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"Cebu Pacific",\\u5C71\\u6771:"Shandong Airlines",\\u5EC8\\u9580:"Xiamen Airlines",\\u5FB7\\u5A01:"T\'way Air",\\u6377\\u661F\\u65E5\\u672C:"Jetstar Japan",\\u65B0\\u52A0\\u5761:"Singapore Airlines",\\u65E5\\u672C:"Japan Airlines",\\u65E5\\u672C\\u8D8A\\u6D0B:"Japan Transocean Air",\\u6613\\u65AF\\u9054:"Eastar Jet",\\u661F\\u5B87:"STARLUX",\\u661F\\u6085:"StarFlyer",\\u6625\\u79CB:"Spring Airlines",\\u6771\\u65B9:"China Eastern",\\u6A02\\u6843:"Peach",\\u6C76\\u840A\\u7687\\u5BB6:"Royal Brunei",\\u6CF0\\u4E9E\\u6D32:"Thai AirAsia",\\u6CF0\\u570B:"Thai Airways",\\u6CF0\\u7345:"Thai Lion Air","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"T\'way Air",\\u6CF0\\u8D8A\\u6377:"Thai Vietjet",\\u6D77\\u5357:"Hainan Airlines",\\u6DF1\\u5733:"Shenzhen Airlines",\\u6FB3\\u9580:"Air Macau",\\u6FDF\\u5DDE:"Jeju Air",\\u771F\\u822A:"Jin Air",\\u7ACB\\u69AE:"UNI Air",\\u7D10\\u897F\\u862D:"Air New Zealand",\\u806F\\u5408:"United Airlines",\\u8377\\u862D\\u7687\\u5BB6:"KLM",\\u83EF\\u4FE1:"Mandarin Airlines",\\u83F2\\u4E9E\\u6D32:"Philippines AirAsia",\\u83F2\\u5F8B\\u8CD3:"Philippine Airlines",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"Royal Air Philippines",\\u8D8A\\u5357:"Vietnam Airlines",\\u8D8A\\u6377:"Vietjet",\\u8D8A\\u7AF9:"Bamboo Airways",\\u9054\\u7F8E:"Delta",\\u9177\\u822A:"Scoot",\\u91DC\\u5C71:"Air Busan",\\u9577\\u69AE:"EVA Air",\\u9577\\u9F8D:"Loong Air",\\u963F\\u63D0\\u54C8\\u5FB7:"Etihad",\\u963F\\u806F\\u914B:"Emirates",\\u97D3\\u4E9E:"Asiana",\\u9999\\u6E2F:"Hong Kong Airlines",\\u9999\\u6E2F\\u5FEB\\u904B:"HK Express",\\u99AC\\u4E9E\\u6D32:"AirAsia",\\u99AC\\u4F86\\u897F\\u4E9E:"Malaysia Airlines",\\u99AC\\u5370:"Batik Air Malaysia",\\u7DEC\\u7538:"Myanmar Airways",\\u9996\\u723E:"Air Seoul",\\u5370\\u5C3C\\u4E9E\\u6D32:"Indonesia AirAsia",\\u5929\\u6D25:"Tianjin Airlines",\\u5CC7\\u8FEA:"Batik Air",\\u7F8E\\u570B:"American Airlines",\\u52A0\\u62FF\\u5927:"Air Canada",\\u6CD5\\u570B:"Air France",\\u5FB7\\u570B\\u6F22\\u838E:"Lufthansa",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"Scoot",\\u5370\\u5EA6:"Air India",\\u4EE5\\u8272\\u5217:"El Al",\\u5361\\u9054:"Qatar Airways"}},wt={AIRPORTS:{ALL:"\\u3059\\u3079\\u3066\\u306E\\u7A7A\\u6E2F",TPE:"\\u6843\\u5712",KHH:"\\u9AD8\\u96C4",TSA:"\\u53F0\\u5317\\u677E\\u5C71",RMQ:"\\u53F0\\u4E2D",HUN:"\\u82B1\\u84EE",TTT:"\\u53F0\\u6771",MZG:"\\u6F8E\\u6E56",TNN:"\\u53F0\\u5357",CYI:"\\u5609\\u7FA9",CMJ:"\\u4E03\\u7F8E",WOT:"\\u671B\\u5B89",KYD:"\\u862D\\u5DBC",GNI:"\\u7DD1\\u5CF6",KNH:"\\u91D1\\u9580",MFK:"\\u99AC\\u7956\\u5317\\u7AFF",PIF:"\\u5C4F\\u6771",HSZ:"\\u65B0\\u7AF9",LZN:"\\u99AC\\u7956\\u5357\\u7AFF",HCN:"\\u6052\\u6625"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\u4E0A\\u6D77\\u6D66\\u6771",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\u4E0A\\u6D77\\u8679\\u6A4B",\\u4E0B\\u5730\\u5CF6:"\\u4E0B\\u5730\\u5CF6",\\u4E9E\\u5E87:"\\u30B3\\u30BF\\u30AD\\u30CA\\u30D0\\u30EB",\\u4ED9\\u53F0:"\\u4ED9\\u53F0",\\u4F0A\\u65AF\\u5766\\u5821:"\\u30A4\\u30B9\\u30BF\\u30F3\\u30D6\\u30FC\\u30EB",\\u4F11\\u58EB\\u9813:"\\u30D2\\u30E5\\u30FC\\u30B9\\u30C8\\u30F3",\\u4F50\\u8CC0:"\\u4F50\\u8CC0",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\u30ED\\u30F3\\u30C9\\u30F3\\u30FB\\u30D2\\u30FC\\u30B9\\u30ED\\u30FC",\\u514B\\u62C9\\u514B:"\\u30AF\\u30E9\\u30FC\\u30AF",\\u51FD\\u9928:"\\u51FD\\u9928",\\u5317\\u4E5D\\u5DDE:"\\u5317\\u4E5D\\u5DDE",\\u5317\\u4EAC:"\\u5317\\u4EAC",\\u5357\\u4EAC:"\\u5357\\u4EAC",\\u5409\\u9686\\u5761:"\\u30AF\\u30A2\\u30E9\\u30EB\\u30F3\\u30D7\\u30FC\\u30EB",\\u540D\\u53E4\\u5C4B:"\\u540D\\u53E4\\u5C4B",\\u58A8\\u723E\\u672C:"\\u30E1\\u30EB\\u30DC\\u30EB\\u30F3",\\u591A\\u502B\\u591A:"\\u30C8\\u30ED\\u30F3\\u30C8",\\u5927\\u5206:"\\u5927\\u5206",\\u5927\\u90B1:"\\u5927\\u90B1",\\u5927\\u962A:"\\u5927\\u962A",\\u5967\\u514B\\u862D:"\\u30AA\\u30FC\\u30AF\\u30E9\\u30F3\\u30C9",\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u5BAE\\u5D0E:"\\u5BAE\\u5D0E",\\u5BBF\\u9727:"\\u30BB\\u30D6",\\u5BCC\\u570B\\u5CF6:"\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF",\\u5BCC\\u5C71:"\\u5BCC\\u5C71",\\u5BE7\\u6CE2:"\\u5BE7\\u6CE2",\\u5C0F\\u677E:"\\u5C0F\\u677E",\\u5CA1\\u5C71:"\\u5CA1\\u5C71",\\u5CC7\\u91CC\\u5CF6:"\\u30D0\\u30EA",\\u5CF4\\u6E2F:"\\u30C0\\u30CA\\u30F3",\\u5DF4\\u9ECE:"\\u30D1\\u30EA",\\u5E03\\u62C9\\u683C:"\\u30D7\\u30E9\\u30CF",\\u5E03\\u91CC\\u65AF\\u672C:"\\u30D6\\u30EA\\u30B9\\u30D9\\u30F3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5EC8\\u9580:"\\u53A6\\u9580",\\u5EE3\\u5CF6:"\\u5E83\\u5CF6",\\u5EE3\\u5DDE:"\\u5E83\\u5DDE",\\u6155\\u5C3C\\u9ED1:"\\u30DF\\u30E5\\u30F3\\u30D8\\u30F3",\\u6210\\u90FD\\u5929\\u5E9C:"\\u6210\\u90FD\\u5929\\u5E9C",\\u6210\\u90FD\\u96D9\\u6D41:"\\u6210\\u90FD\\u53CC\\u6D41",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65B0\\u6F5F:"\\u65B0\\u6F5F",\\u65ED\\u5DDD:"\\u65ED\\u5DDD",\\u666E\\u5409:"\\u30D7\\u30FC\\u30B1\\u30C3\\u30C8",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30C9\\u30F3\\u30E0\\u30A2\\u30F3",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30B9\\u30EF\\u30F3\\u30CA\\u30D7\\u30FC\\u30E0",\\u672D\\u5E4C:"\\u672D\\u5E4C",\\u675C\\u62DC:"\\u30C9\\u30D0\\u30A4",\\u676D\\u5DDE:"\\u676D\\u5DDE",\\u6771\\u4EAC\\u6210\\u7530:"\\u6771\\u4EAC\\u30FB\\u6210\\u7530",\\u6771\\u4EAC\\u7FBD\\u7530:"\\u6771\\u4EAC\\u30FB\\u7FBD\\u7530",\\u677E\\u5C71:"\\u677E\\u5C71\\uFF08\\u611B\\u5A9B\\uFF09",\\u69AE\\u5E02:"\\u30F4\\u30A3\\u30F3",\\u6A80\\u9999\\u5C71:"\\u30DB\\u30CE\\u30EB\\u30EB",\\u6AB3\\u57CE:"\\u30DA\\u30CA\\u30F3",\\u6B66\\u6F22:"\\u6B66\\u6F22",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6C96\\u7E69:"\\u6C96\\u7E04",\\u6CB3\\u5167:"\\u30CF\\u30CE\\u30A4",\\u6CD5\\u862D\\u514B\\u798F:"\\u30D5\\u30E9\\u30F3\\u30AF\\u30D5\\u30EB\\u30C8",\\u6D1B\\u6749\\u78EF:"\\u30ED\\u30B5\\u30F3\\u30BC\\u30EB\\u30B9",\\u6DF1\\u5733:"\\u6DF1\\u5733",\\u6E05\\u5DDE:"\\u6E05\\u5DDE",\\u6E05\\u9081:"\\u30C1\\u30A7\\u30F3\\u30DE\\u30A4",\\u6EAB\\u54E5\\u83EF:"\\u30D0\\u30F3\\u30AF\\u30FC\\u30D0\\u30FC",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u6FDF\\u5DDE:"\\u6E08\\u5DDE",\\u718A\\u672C:"\\u718A\\u672C",\\u77F3\\u57A3\\u5CF6:"\\u77F3\\u57A3\\u5CF6",\\u795E\\u6236:"\\u795E\\u6238",\\u798F\\u5CA1:"\\u798F\\u5CA1",\\u798F\\u5CF6:"\\u798F\\u5CF6",\\u798F\\u5DDE:"\\u798F\\u5DDE",\\u79CB\\u7530:"\\u79CB\\u7530",\\u7C73\\u5B50:"\\u7C73\\u5B50",\\u7C73\\u862D:"\\u30DF\\u30E9\\u30CE",\\u7D10\\u7D04:"\\u30CB\\u30E5\\u30FC\\u30E8\\u30FC\\u30AF",\\u7DAD\\u4E5F\\u7D0D:"\\u30A6\\u30A3\\u30FC\\u30F3",\\u7F85\\u99AC:"\\u30ED\\u30FC\\u30DE",\\u80E1\\u5FD7\\u660E\\u5E02:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u820A\\u91D1\\u5C71:"\\u30B5\\u30F3\\u30D5\\u30E9\\u30F3\\u30B7\\u30B9\\u30B3",\\u829D\\u52A0\\u54E5:"\\u30B7\\u30AB\\u30B4",\\u82B1\\u5377:"\\u82B1\\u5DFB",\\u82BD\\u838A\\u91D1\\u862D:"\\u30CB\\u30E3\\u30C1\\u30E3\\u30F3\\uFF08\\u30AB\\u30E0\\u30E9\\u30F3\\uFF09",\\u8328\\u57CE:"\\u8328\\u57CE",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\u30EF\\u30B7\\u30F3\\u30C8\\u30F3\\u30FB\\u30C0\\u30EC\\u30B9",\\u84EE\\u59DC:"\\u30C0\\u30E9\\u30C3\\u30C8\\uFF08\\u30EA\\u30A8\\u30F3\\u30AF\\u30AA\\u30F3\\uFF09",\\u8584\\u8377\\u5CF6:"\\u30DC\\u30DB\\u30FC\\u30EB",\\u897F\\u96C5\\u5716:"\\u30B7\\u30A2\\u30C8\\u30EB",\\u9054\\u62C9\\u65AF:"\\u30C0\\u30E9\\u30B9",\\u912D\\u5DDE:"\\u912D\\u5DDE",\\u91CD\\u6176:"\\u91CD\\u6176",\\u91D1\\u908A:"\\u30D7\\u30CE\\u30F3\\u30DA\\u30F3",\\u91DC\\u5C71:"\\u91DC\\u5C71","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\u30DC\\u30E9\\u30AB\\u30A4\\uFF08\\u30AB\\u30C6\\u30A3\\u30AF\\u30E9\\u30F3\\uFF09",\\u95DC\\u5CF6:"\\u30B0\\u30A2\\u30E0",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\u30A2\\u30E0\\u30B9\\u30C6\\u30EB\\u30C0\\u30E0",\\u963F\\u5E03\\u9054\\u6BD4:"\\u30A2\\u30D6\\u30C0\\u30D3",\\u96C5\\u52A0\\u9054:"\\u30B8\\u30E3\\u30AB\\u30EB\\u30BF",\\u96EA\\u68A8:"\\u30B7\\u30C9\\u30CB\\u30FC",\\u9752\\u5CF6:"\\u9752\\u5CF6",\\u9752\\u68EE:"\\u9752\\u68EE",\\u975C\\u5CA1:"\\u9759\\u5CA1",\\u9996\\u723E\\u4EC1\\u5DDD:"\\u30BD\\u30A6\\u30EB\\u30FB\\u4EC1\\u5DDD",\\u9996\\u723E\\u91D1\\u6D66:"\\u30BD\\u30A6\\u30EB\\u30FB\\u91D1\\u6D66",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u99AC\\u5C3C\\u62C9:"\\u30DE\\u30CB\\u30E9",\\u9AD8\\u677E:"\\u9AD8\\u677E",\\u9AD8\\u77E5:"\\u9AD8\\u77E5",\\u9CF3\\u51F0\\u57CE:"\\u30D5\\u30A7\\u30CB\\u30C3\\u30AF\\u30B9",\\u9E7F\\u5152\\u5CF6:"\\u9E7F\\u5150\\u5CF6",\\u4EF0\\u5149:"\\u30E4\\u30F3\\u30B4\\u30F3",\\u5929\\u6D25:"\\u5929\\u6D25",\\u700B\\u967D:"\\u700B\\u967D",\\u5927\\u9023:"\\u5927\\u9023",\\u9577\\u6C99:"\\u9577\\u6C99",\\u897F\\u5B89:"\\u897F\\u5B89",\\u6606\\u660E:"\\u6606\\u660E",\\u5357\\u660C:"\\u5357\\u660C",\\u5408\\u80A5:"\\u5408\\u80A5",\\u6FDF\\u5357:"\\u6E08\\u5357",\\u7159\\u53F0:"\\u7159\\u53F0",\\u6EAB\\u5DDE:"\\u6E29\\u5DDE",\\u6CC9\\u5DDE:"\\u6CC9\\u5DDE",\\u7121\\u932B:"\\u7121\\u932B",\\u63DA\\u5DDE:"\\u63DA\\u5DDE",\\u5357\\u5BE7:"\\u5357\\u5BE7",\\u8CB4\\u967D:"\\u8CB4\\u967D",\\u6D77\\u53E3:"\\u6D77\\u53E3",\\u4E09\\u4E9E:"\\u4E09\\u4E9C",\\u54C8\\u723E\\u6FF1:"\\u30CF\\u30EB\\u30D3\\u30F3",\\u77F3\\u5BB6\\u838A:"\\u77F3\\u5BB6\\u8358",\\u592A\\u539F:"\\u592A\\u539F",\\u862D\\u5DDE:"\\u862D\\u5DDE",\\u5E38\\u5DDE:"\\u5E38\\u5DDE",\\u90A3\\u9738:"\\u90A3\\u8987",\\u5BAE\\u53E4\\u5CF6:"\\u5BAE\\u53E4\\u5CF6",\\u5FB7\\u91CC:"\\u30C7\\u30EA\\u30FC",\\u5B5F\\u8CB7:"\\u30E0\\u30F3\\u30D0\\u30A4",\\u80E1\\u5FD7\\u660E:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u6D77\\u9632:"\\u30CF\\u30A4\\u30D5\\u30A9\\u30F3",\\u91D1\\u862D:"\\u30AB\\u30E0\\u30E9\\u30F3",\\u66B9\\u7C92:"\\u30B7\\u30A7\\u30E0\\u30EA\\u30A2\\u30C3\\u30D7",\\u66FC\\u8C37:"\\u30D0\\u30F3\\u30B3\\u30AF",\\u585E\\u73ED:"\\u30B5\\u30A4\\u30D1\\u30F3",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u502B\\u6566:"\\u30ED\\u30F3\\u30C9\\u30F3"},AIRLINES:{\\u4E0A\\u6D77:"\\u4E0A\\u6D77\\u822A\\u7A7A",\\u4E2D\\u83EF:"\\u30C1\\u30E3\\u30A4\\u30CA\\u30A8\\u30A2\\u30E9\\u30A4\\u30F3",\\u5168\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2X",\\u5168\\u65E5\\u7A7A:"\\u5168\\u65E5\\u7A7A\\uFF08ANA\\uFF09",\\u5357\\u65B9:"\\u4E2D\\u56FD\\u5357\\u65B9\\u822A\\u7A7A",\\u53EF\\u4F9D:"\\u30A8\\u30A2\\u30EDK",\\u53F0\\u7063\\u864E\\u822A:"\\u30BF\\u30A4\\u30AC\\u30FC\\u30A8\\u30A2\\u53F0\\u6E7E",\\u5409\\u7965:"\\u5409\\u7965\\u822A\\u7A7A",\\u56DB\\u5DDD:"\\u56DB\\u5DDD\\u822A\\u7A7A",\\u570B\\u6CF0:"\\u30AD\\u30E3\\u30BB\\u30A4\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u570B\\u822A:"\\u4E2D\\u56FD\\u56FD\\u969B\\u822A\\u7A7A",\\u571F\\u8033\\u5176:"\\u30BF\\u30FC\\u30AD\\u30C3\\u30B7\\u30E5 \\u30A8\\u30A2\\u30E9\\u30A4\\u30F3\\u30BA",\\u5927\\u7063\\u5340:"\\u30B0\\u30EC\\u30FC\\u30BF\\u30FC\\u30D9\\u30A4\\u822A\\u7A7A",\\u5927\\u97D3:"\\u5927\\u97D3\\u822A\\u7A7A",\\u592A\\u967D\\u5BCC\\u570B:"\\u30B5\\u30F3\\u30FB\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\u30BB\\u30D6\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5C71\\u6771:"\\u5C71\\u6771\\u822A\\u7A7A",\\u5EC8\\u9580:"\\u53A6\\u9580\\u822A\\u7A7A",\\u5FB7\\u5A01:"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6377\\u661F\\u65E5\\u672C:"\\u30B8\\u30A7\\u30C3\\u30C8\\u30B9\\u30BF\\u30FC\\u30FB\\u30B8\\u30E3\\u30D1\\u30F3",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB\\u822A\\u7A7A",\\u65E5\\u672C:"\\u65E5\\u672C\\u822A\\u7A7A\\uFF08JAL\\uFF09",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\u65E5\\u672C\\u30C8\\u30E9\\u30F3\\u30B9\\u30AA\\u30FC\\u30B7\\u30E3\\u30F3\\u822A\\u7A7A",\\u6613\\u65AF\\u9054:"\\u30A4\\u30FC\\u30B9\\u30BF\\u30FC\\u822A\\u7A7A",\\u661F\\u5B87:"\\u30B9\\u30BF\\u30FC\\u30E9\\u30C3\\u30AF\\u30B9\\u822A\\u7A7A",\\u661F\\u6085:"\\u30B9\\u30BF\\u30FC\\u30D5\\u30E9\\u30A4\\u30E4\\u30FC",\\u6625\\u79CB:"\\u6625\\u79CB\\u822A\\u7A7A",\\u6771\\u65B9:"\\u4E2D\\u56FD\\u6771\\u65B9\\u822A\\u7A7A",\\u6A02\\u6843:"\\u30D4\\u30FC\\u30C1",\\u6C76\\u840A\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30D6\\u30EB\\u30CD\\u30A4\\u822A\\u7A7A",\\u6CF0\\u4E9E\\u6D32:"\\u30BF\\u30A4\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u6CF0\\u570B:"\\u30BF\\u30A4\\u56FD\\u969B\\u822A\\u7A7A",\\u6CF0\\u7345:"\\u30BF\\u30A4\\u30FB\\u30E9\\u30A4\\u30AA\\u30F3\\u30FB\\u30A8\\u30A2","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6CF0\\u8D8A\\u6377:"\\u30BF\\u30A4\\u30FB\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u6D77\\u5357:"\\u6D77\\u5357\\u822A\\u7A7A",\\u6DF1\\u5733:"\\u6DF1\\u5733\\u822A\\u7A7A",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA\\u822A\\u7A7A",\\u6FDF\\u5DDE:"\\u30C1\\u30A7\\u30B8\\u30E5\\u822A\\u7A7A",\\u771F\\u822A:"\\u30B8\\u30F3\\u30A8\\u30A2\\u30FC",\\u7ACB\\u69AE:"\\u30E6\\u30CB\\u30FC\\u822A\\u7A7A",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9\\u822A\\u7A7A",\\u806F\\u5408:"\\u30E6\\u30CA\\u30A4\\u30C6\\u30C3\\u30C9\\u822A\\u7A7A",\\u8377\\u862D\\u7687\\u5BB6:"KLM\\u30AA\\u30E9\\u30F3\\u30C0\\u822A\\u7A7A",\\u83EF\\u4FE1:"\\u30DE\\u30F3\\u30C0\\u30EA\\u30F3\\u822A\\u7A7A",\\u83F2\\u4E9E\\u6D32:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u822A\\u7A7A",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30A8\\u30A2\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0\\u822A\\u7A7A",\\u8D8A\\u6377:"\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u8D8A\\u7AF9:"\\u30D0\\u30F3\\u30D6\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9054\\u7F8E:"\\u30C7\\u30EB\\u30BF\\u822A\\u7A7A",\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u91DC\\u5C71:"\\u30A8\\u30A2\\u30D7\\u30B5\\u30F3",\\u9577\\u69AE:"\\u30A8\\u30D0\\u30FC\\u822A\\u7A7A",\\u9577\\u9F8D:"\\u9577\\u7ADC\\u822A\\u7A7A",\\u963F\\u63D0\\u54C8\\u5FB7:"\\u30A8\\u30C6\\u30A3\\u30CF\\u30C9\\u822A\\u7A7A",\\u963F\\u806F\\u914B:"\\u30A8\\u30DF\\u30EC\\u30FC\\u30C4\\u822A\\u7A7A",\\u97D3\\u4E9E:"\\u30A2\\u30B7\\u30A2\\u30CA\\u822A\\u7A7A",\\u9999\\u6E2F:"\\u9999\\u6E2F\\u822A\\u7A7A",\\u9999\\u6E2F\\u5FEB\\u904B:"\\u9999\\u6E2F\\u30A8\\u30AF\\u30B9\\u30D7\\u30EC\\u30B9",\\u99AC\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2\\u822A\\u7A7A",\\u99AC\\u5370:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2\\u30FB\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9996\\u723E:"\\u30A8\\u30A2\\u30BD\\u30A6\\u30EB",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u5929\\u6D25:"\\u5929\\u6D25\\u822A\\u7A7A",\\u5CC7\\u8FEA:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2",\\u7F8E\\u570B:"\\u30A2\\u30E1\\u30EA\\u30AB\\u30F3\\u822A\\u7A7A",\\u52A0\\u62FF\\u5927:"\\u30A8\\u30A2\\u30FB\\u30AB\\u30CA\\u30C0",\\u6CD5\\u570B:"\\u30A8\\u30FC\\u30EB\\u30D5\\u30E9\\u30F3\\u30B9\\u822A\\u7A7A",\\u5FB7\\u570B\\u6F22\\u838E:"\\u30EB\\u30D5\\u30C8\\u30CF\\u30F3\\u30B6 \\u30C9\\u30A4\\u30C4\\u822A\\u7A7A",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u5370\\u5EA6:"\\u30A8\\u30A2\\u30FB\\u30A4\\u30F3\\u30C7\\u30A3\\u30A2",\\u4EE5\\u8272\\u5217:"\\u30A8\\u30EB\\u30FB\\u30A2\\u30EB\\u822A\\u7A7A",\\u5361\\u9054:"\\u30AB\\u30BF\\u30FC\\u30EB\\u822A\\u7A7A"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\u4E2D\\u56FD\\u5927\\u9678",\\u4E2D\\u6771:"\\u4E2D\\u6771",\\u4FC4\\u7F85\\u65AF:"\\u30ED\\u30B7\\u30A2",\\u52A0\\u62FF\\u5927:"\\u30AB\\u30CA\\u30C0",\\u5357\\u975E:"\\u5357\\u30A2\\u30D5\\u30EA\\u30AB",\\u5370\\u5C3C:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2",\\u5370\\u5EA6:"\\u30A4\\u30F3\\u30C9",\\u571F\\u8033\\u5176:"\\u30C8\\u30EB\\u30B3",\\u58A8\\u897F\\u54E5:"\\u30E1\\u30AD\\u30B7\\u30B3",\\u5967\\u5730\\u5229:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30EA\\u30A2",\\u5DF4\\u897F:"\\u30D6\\u30E9\\u30B8\\u30EB",\\u5E0C\\u81D8:"\\u30AE\\u30EA\\u30B7\\u30E3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5FB7\\u570B:"\\u30C9\\u30A4\\u30C4",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65E5\\u672C:"\\u65E5\\u672C",\\u67EC\\u57D4\\u5BE8:"\\u30AB\\u30F3\\u30DC\\u30B8\\u30A2",\\u6BD4\\u5229\\u6642:"\\u30D9\\u30EB\\u30AE\\u30FC",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6CD5\\u570B:"\\u30D5\\u30E9\\u30F3\\u30B9",\\u6CF0\\u570B:"\\u30BF\\u30A4",\\u6FB3\\u6D32:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30E9\\u30EA\\u30A2",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u745E\\u5178:"\\u30B9\\u30A6\\u30A7\\u30FC\\u30C7\\u30F3",\\u745E\\u58EB:"\\u30B9\\u30A4\\u30B9",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC",\\u7F8E\\u570B:"\\u7C73\\u56FD",\\u7FA9\\u5927\\u5229:"\\u30A4\\u30BF\\u30EA\\u30A2",\\u82F1\\u570B:"\\u82F1\\u56FD",\\u8377\\u862D:"\\u30AA\\u30E9\\u30F3\\u30C0",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u897F\\u73ED\\u7259:"\\u30B9\\u30DA\\u30A4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0",\\u963F\\u806F:"\\u30A2\\u30E9\\u30D6\\u9996\\u9577\\u56FD\\u9023\\u90A6",\\u963F\\u6839\\u5EF7:"\\u30A2\\u30EB\\u30BC\\u30F3\\u30C1\\u30F3",\\u97D3\\u570B:"\\u97D3\\u56FD",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u6E2F\\u6FB3:"\\u9999\\u6E2F\\u30FB\\u30DE\\u30AB\\u30AA",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2"},PURPOSE:{\\u696D\\u52D9:"\\u30D3\\u30B8\\u30CD\\u30B9",\\u89C0\\u5149:"\\u89B3\\u5149",\\u63A2\\u89AA:"\\u89AA\\u65CF\\u8A2A\\u554F",\\u6703\\u8B70:"\\u4F1A\\u8B70",\\u6C42\\u5B78:"\\u7559\\u5B66",\\u5C55\\u89BD:"\\u5C55\\u793A\\u4F1A",\\u91AB\\u7642:"\\u533B\\u7642",\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\u6843\\u5712\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\u9AD8\\u96C4\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u677E\\u5C71:"\\u677E\\u5C71\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\u53F0\\u4E2D\\u7A7A\\u6E2F",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\u8239\\u8236",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6\\u306E\\u7A7A\\u6E2F"}},At={AIRPORTS:{ALL:"\\uC804\\uCCB4 \\uACF5\\uD56D",TPE:"\\uD0C0\\uC624\\uC704\\uC548",KHH:"\\uAC00\\uC624\\uC29D",TSA:"\\uD0C0\\uC774\\uBCA0\\uC774 \\uC479\\uC0B0",RMQ:"\\uD0C0\\uC774\\uC911",HUN:"\\uD654\\uB844",TTT:"\\uD0C0\\uC774\\uB465",MZG:"\\uD391\\uD6C4",TNN:"\\uD0C0\\uC774\\uB09C",CYI:"\\uC790\\uC774",CMJ:"\\uCE58\\uBA54\\uC774",WOT:"\\uC655\\uC548",KYD:"\\uB780\\uC704",GNI:"\\uB93C\\uB2E4\\uC624",KNH:"\\uC9C4\\uBA3C",MFK:"\\uB9C8\\uCB48 \\uBCA0\\uC774\\uAC04",PIF:"\\uD551\\uB465",HSZ:"\\uC2E0\\uC8FC",LZN:"\\uB9C8\\uCB48 \\uB09C\\uAC04",HCN:"\\uD5DD\\uCD98"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\uC0C1\\uD558\\uC774 \\uD478\\uB465",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\uC0C1\\uD558\\uC774 \\uD6D9\\uCC28\\uC624",\\u4E0B\\u5730\\u5CF6:"\\uC2DC\\uBAA8\\uC9C0\\uC2DC\\uB9C8",\\u4E9E\\u5E87:"\\uCF54\\uD0C0\\uD0A4\\uB098\\uBC1C\\uB8E8",\\u4ED9\\u53F0:"\\uC13C\\uB2E4\\uC774",\\u4F0A\\u65AF\\u5766\\u5821:"\\uC774\\uC2A4\\uD0C4\\uBD88",\\u4F11\\u58EB\\u9813:"\\uD734\\uC2A4\\uD134",\\u4F50\\u8CC0:"\\uC0AC\\uAC00",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\uB7F0\\uB358 \\uD788\\uC2A4\\uB85C",\\u514B\\u62C9\\u514B:"\\uD074\\uB77C\\uD06C",\\u51FD\\u9928:"\\uD558\\uCF54\\uB2E4\\uD14C",\\u5317\\u4E5D\\u5DDE:"\\uAE30\\uD0C0\\uD050\\uC288",\\u5317\\u4EAC:"\\uBCA0\\uC774\\uC9D5",\\u5357\\u4EAC:"\\uB09C\\uC9D5",\\u5409\\u9686\\u5761:"\\uCFE0\\uC54C\\uB77C\\uB8F8\\uD478\\uB974",\\u540D\\u53E4\\u5C4B:"\\uB098\\uACE0\\uC57C",\\u58A8\\u723E\\u672C:"\\uBA5C\\uBC84\\uB978",\\u591A\\u502B\\u591A:"\\uD1A0\\uB860\\uD1A0",\\u5927\\u5206:"\\uC624\\uC774\\uD0C0",\\u5927\\u90B1:"\\uB300\\uAD6C",\\u5927\\u962A:"\\uC624\\uC0AC\\uCE74",\\u5967\\u514B\\u862D:"\\uC624\\uD074\\uB79C\\uB4DC",\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u5BAE\\u5D0E:"\\uBBF8\\uC57C\\uC790\\uD0A4",\\u5BBF\\u9727:"\\uC138\\uBD80",\\u5BCC\\u570B\\u5CF6:"\\uD478\\uAFB8\\uC625",\\u5BCC\\u5C71:"\\uB3C4\\uC57C\\uB9C8",\\u5BE7\\u6CE2:"\\uB2DD\\uBCF4",\\u5C0F\\u677E:"\\uACE0\\uB9C8\\uC4F0",\\u5CA1\\u5C71:"\\uC624\\uCE74\\uC57C\\uB9C8",\\u5CC7\\u91CC\\u5CF6:"\\uBC1C\\uB9AC",\\u5CF4\\u6E2F:"\\uB2E4\\uB0AD",\\u5DF4\\u9ECE:"\\uD30C\\uB9AC",\\u5E03\\u62C9\\u683C:"\\uD504\\uB77C\\uD558",\\u5E03\\u91CC\\u65AF\\u672C:"\\uBE0C\\uB9AC\\uC988\\uBC88",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5EC8\\u9580:"\\uC0E4\\uBA3C",\\u5EE3\\u5CF6:"\\uD788\\uB85C\\uC2DC\\uB9C8",\\u5EE3\\u5DDE:"\\uAD11\\uC800\\uC6B0",\\u6155\\u5C3C\\u9ED1:"\\uBB8C\\uD5E8",\\u6210\\u90FD\\u5929\\u5E9C:"\\uCCAD\\uB450 \\uD188\\uD478",\\u6210\\u90FD\\u96D9\\u6D41:"\\uCCAD\\uB450 \\uC1BD\\uB958",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65B0\\u6F5F:"\\uB2C8\\uAC00\\uD0C0",\\u65ED\\u5DDD:"\\uC544\\uC0AC\\uD788\\uCE74\\uC640",\\u666E\\u5409:"\\uD478\\uAEEB",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\uBC29\\uCF55 \\uB3C8\\uBBC0\\uC559",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\uBC29\\uCF55 \\uC218\\uC644\\uB098\\uD488",\\u672D\\u5E4C:"\\uC0BF\\uD3EC\\uB85C",\\u675C\\u62DC:"\\uB450\\uBC14\\uC774",\\u676D\\u5DDE:"\\uD56D\\uC800\\uC6B0",\\u6771\\u4EAC\\u6210\\u7530:"\\uB3C4\\uCFC4 \\uB098\\uB9AC\\uD0C0",\\u6771\\u4EAC\\u7FBD\\u7530:"\\uB3C4\\uCFC4 \\uD558\\uB124\\uB2E4",\\u677E\\u5C71:"\\uB9C8\\uC4F0\\uC57C\\uB9C8(\\uC5D0\\uD788\\uBA54)",\\u69AE\\u5E02:"\\uBE48",\\u6A80\\u9999\\u5C71:"\\uD638\\uB180\\uB8F0\\uB8E8",\\u6AB3\\u57CE:"\\uD398\\uB0AD",\\u6B66\\u6F22:"\\uC6B0\\uD55C",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6C96\\u7E69:"\\uC624\\uD0A4\\uB098\\uC640",\\u6CB3\\u5167:"\\uD558\\uB178\\uC774",\\u6CD5\\u862D\\u514B\\u798F:"\\uD504\\uB791\\uD06C\\uD478\\uB974\\uD2B8",\\u6D1B\\u6749\\u78EF:"\\uB85C\\uC2A4\\uC564\\uC824\\uB808\\uC2A4",\\u6DF1\\u5733:"\\uC120\\uC804",\\u6E05\\u5DDE:"\\uCCAD\\uC8FC",\\u6E05\\u9081:"\\uCE58\\uC559\\uB9C8\\uC774",\\u6EAB\\u54E5\\u83EF:"\\uBC34\\uCFE0\\uBC84",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC",\\u718A\\u672C:"\\uAD6C\\uB9C8\\uBAA8\\uD1A0",\\u77F3\\u57A3\\u5CF6:"\\uC774\\uC2DC\\uAC00\\uD0A4\\uC9C0\\uB9C8",\\u795E\\u6236:"\\uACE0\\uBCA0",\\u798F\\u5CA1:"\\uD6C4\\uCFE0\\uC624\\uCE74",\\u798F\\u5CF6:"\\uD6C4\\uCFE0\\uC2DC\\uB9C8",\\u798F\\u5DDE:"\\uD478\\uC800\\uC6B0",\\u79CB\\u7530:"\\uC544\\uD0A4\\uD0C0",\\u7C73\\u5B50:"\\uC694\\uB098\\uACE0",\\u7C73\\u862D:"\\uBC00\\uB77C\\uB178",\\u7D10\\u7D04:"\\uB274\\uC695",\\u7DAD\\u4E5F\\u7D0D:"\\uBE48(\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544)",\\u7F85\\u99AC:"\\uB85C\\uB9C8",\\u80E1\\u5FD7\\u660E\\u5E02:"\\uD638\\uCC0C\\uBBFC",\\u820A\\u91D1\\u5C71:"\\uC0CC\\uD504\\uB780\\uC2DC\\uC2A4\\uCF54",\\u829D\\u52A0\\u54E5:"\\uC2DC\\uCE74\\uACE0",\\u82B1\\u5377:"\\uD558\\uB098\\uB9C8\\uD0A4",\\u82BD\\u838A\\u91D1\\u862D:"\\uB098\\uD2B8\\uB791(\\uAE5C\\uB780)",\\u8328\\u57CE:"\\uC774\\uBC14\\uB77C\\uD0A4",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\uC6CC\\uC2F1\\uD134 \\uB35C\\uB808\\uC2A4",\\u84EE\\u59DC:"\\uB2EC\\uB78F(\\uB9AC\\uC5D4\\uD06C\\uC5C9)",\\u8584\\u8377\\u5CF6:"\\uBCF4\\uD640",\\u897F\\u96C5\\u5716:"\\uC2DC\\uC560\\uD2C0",\\u9054\\u62C9\\u65AF:"\\uB308\\uB7EC\\uC2A4",\\u912D\\u5DDE:"\\uC815\\uC800\\uC6B0",\\u91CD\\u6176:"\\uCDA9\\uCE6D",\\u91D1\\u908A:"\\uD504\\uB188\\uD39C",\\u91DC\\u5C71:"\\uBD80\\uC0B0","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\uBCF4\\uB77C\\uCE74\\uC774(\\uCE74\\uD2F0\\uD074\\uB780)",\\u95DC\\u5CF6:"\\uAD0C",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\uC554\\uC2A4\\uD14C\\uB974\\uB2F4",\\u963F\\u5E03\\u9054\\u6BD4:"\\uC544\\uBD80\\uB2E4\\uBE44",\\u96C5\\u52A0\\u9054:"\\uC790\\uCE74\\uB974\\uD0C0",\\u96EA\\u68A8:"\\uC2DC\\uB4DC\\uB2C8",\\u9752\\u5CF6:"\\uCE6D\\uB2E4\\uC624",\\u9752\\u68EE:"\\uC544\\uC624\\uBAA8\\uB9AC",\\u975C\\u5CA1:"\\uC2DC\\uC988\\uC624\\uCE74",\\u9996\\u723E\\u4EC1\\u5DDD:"\\uC11C\\uC6B8 \\uC778\\uCC9C",\\u9996\\u723E\\u91D1\\u6D66:"\\uC11C\\uC6B8 \\uAE40\\uD3EC",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u99AC\\u5C3C\\u62C9:"\\uB9C8\\uB2D0\\uB77C",\\u9AD8\\u677E:"\\uB2E4\\uCE74\\uB9C8\\uC4F0",\\u9AD8\\u77E5:"\\uACE0\\uCE58",\\u9CF3\\u51F0\\u57CE:"\\uD53C\\uB2C9\\uC2A4",\\u9E7F\\u5152\\u5CF6:"\\uAC00\\uACE0\\uC2DC\\uB9C8",\\u4EF0\\u5149:"\\uC591\\uACE4",\\u5929\\u6D25:"\\uD188\\uC9C4",\\u700B\\u967D:"\\uC120\\uC591",\\u5927\\u9023:"\\uB2E4\\uB844",\\u9577\\u6C99:"\\uCC3D\\uC0AC",\\u897F\\u5B89:"\\uC2DC\\uC548",\\u6606\\u660E:"\\uCFE4\\uBC0D",\\u5357\\u660C:"\\uB09C\\uCC3D",\\u5408\\u80A5:"\\uD5C8\\uD398\\uC774",\\u6FDF\\u5357:"\\uC9C0\\uB09C",\\u7159\\u53F0:"\\uC60C\\uD0C0\\uC774",\\u6EAB\\u5DDE:"\\uC6D0\\uC800\\uC6B0",\\u6CC9\\u5DDE:"\\uCDE8\\uC548\\uC800\\uC6B0",\\u7121\\u932B:"\\uC6B0\\uC2DC",\\u63DA\\u5DDE:"\\uC591\\uC800\\uC6B0",\\u5357\\u5BE7:"\\uB09C\\uB2DD",\\u8CB4\\u967D:"\\uAD6C\\uC774\\uC591",\\u6D77\\u53E3:"\\uD558\\uC774\\uCEE4\\uC6B0",\\u4E09\\u4E9E:"\\uC2FC\\uC57C",\\u54C8\\u723E\\u6FF1:"\\uD558\\uC5BC\\uBE48",\\u77F3\\u5BB6\\u838A:"\\uC2A4\\uC790\\uC8A1",\\u592A\\u539F:"\\uD0C0\\uC774\\uC704\\uC548",\\u862D\\u5DDE:"\\uB780\\uC800\\uC6B0",\\u5E38\\u5DDE:"\\uCC3D\\uC800\\uC6B0",\\u90A3\\u9738:"\\uB098\\uD558",\\u5BAE\\u53E4\\u5CF6:"\\uBBF8\\uC57C\\uCF54\\uC9C0\\uB9C8",\\u5FB7\\u91CC:"\\uB378\\uB9AC",\\u5B5F\\u8CB7:"\\uBB44\\uBC14\\uC774",\\u80E1\\u5FD7\\u660E:"\\uD638\\uCC0C\\uBBFC",\\u6D77\\u9632:"\\uD558\\uC774\\uD401",\\u91D1\\u862D:"\\uAE5C\\uB780",\\u66B9\\u7C92:"\\uC2DC\\uC5E0\\uB808\\uC544\\uD504",\\u66FC\\u8C37:"\\uBC29\\uCF55",\\u585E\\u73ED:"\\uC0AC\\uC774\\uD310",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u502B\\u6566:"\\uB7F0\\uB358"},AIRLINES:{\\u4E0A\\u6D77:"\\uC0C1\\uD558\\uC774\\uD56D\\uACF5",\\u4E2D\\u83EF:"\\uC911\\uD654\\uD56D\\uACF5",\\u5168\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544 X",\\u5168\\u65E5\\u7A7A:"\\uC804\\uC77C\\uBCF8\\uACF5\\uC218(ANA)",\\u5357\\u65B9:"\\uC911\\uAD6D\\uB0A8\\uBC29\\uD56D\\uACF5",\\u53EF\\u4F9D:"\\uC5D0\\uC5B4\\uB85C\\uCF00\\uC774",\\u53F0\\u7063\\u864E\\u822A:"\\uD0C0\\uC774\\uAC70\\uC5D0\\uC5B4 \\uD0C0\\uC774\\uC644",\\u5409\\u7965:"\\uAE38\\uC0C1\\uD56D\\uACF5",\\u56DB\\u5DDD:"\\uC4F0\\uCD28\\uD56D\\uACF5",\\u570B\\u6CF0:"\\uCE90\\uC138\\uC774\\uD37C\\uC2DC\\uD53D",\\u570B\\u822A:"\\uC911\\uAD6D\\uAD6D\\uC81C\\uD56D\\uACF5",\\u571F\\u8033\\u5176:"\\uD130\\uD0A4\\uD56D\\uACF5",\\u5927\\u7063\\u5340:"\\uADF8\\uB808\\uC774\\uD130\\uBCA0\\uC774\\uD56D\\uACF5",\\u5927\\u97D3:"\\uB300\\uD55C\\uD56D\\uACF5",\\u592A\\u967D\\u5BCC\\u570B:"\\uC120\\uD478\\uAFB8\\uC625\\uD56D\\uACF5",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\uC138\\uBD80\\uD37C\\uC2DC\\uD53D",\\u5C71\\u6771:"\\uC0B0\\uB465\\uD56D\\uACF5",\\u5EC8\\u9580:"\\uC0E4\\uBA3C\\uD56D\\uACF5",\\u5FB7\\u5A01:"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6377\\u661F\\u65E5\\u672C:"\\uC82F\\uC2A4\\uD0C0 \\uC7AC\\uD32C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974\\uD56D\\uACF5",\\u65E5\\u672C:"\\uC77C\\uBCF8\\uD56D\\uACF5(JAL)",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\uC77C\\uBCF8\\uD2B8\\uB79C\\uC2A4\\uC624\\uC158\\uD56D\\uACF5",\\u6613\\u65AF\\u9054:"\\uC774\\uC2A4\\uD0C0\\uD56D\\uACF5",\\u661F\\u5B87:"\\uC2A4\\uD0C0\\uB7ED\\uC2A4\\uD56D\\uACF5",\\u661F\\u6085:"\\uC2A4\\uD0C0\\uD50C\\uB77C\\uC774\\uC5B4",\\u6625\\u79CB:"\\uCD98\\uCD94\\uD56D\\uACF5",\\u6771\\u65B9:"\\uC911\\uAD6D\\uB3D9\\uBC29\\uD56D\\uACF5",\\u6A02\\u6843:"\\uD53C\\uCE58\\uD56D\\uACF5",\\u6C76\\u840A\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uBE0C\\uB8E8\\uB098\\uC774\\uD56D\\uACF5",\\u6CF0\\u4E9E\\u6D32:"\\uD0C0\\uC774 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u6CF0\\u570B:"\\uD0C0\\uC774\\uD56D\\uACF5",\\u6CF0\\u7345:"\\uD0C0\\uC774 \\uB77C\\uC774\\uC628\\uC5D0\\uC5B4","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6CF0\\u8D8A\\u6377:"\\uD0C0\\uC774 \\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u6D77\\u5357:"\\uD558\\uC774\\uB09C\\uD56D\\uACF5",\\u6DF1\\u5733:"\\uC120\\uC804\\uD56D\\uACF5",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624\\uD56D\\uACF5",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC\\uD56D\\uACF5",\\u771F\\u822A:"\\uC9C4\\uC5D0\\uC5B4",\\u7ACB\\u69AE:"\\uC720\\uB2C8\\uD56D\\uACF5",\\u7D10\\u897F\\u862D:"\\uC5D0\\uC5B4\\uB274\\uC9C8\\uB79C\\uB4DC",\\u806F\\u5408:"\\uC720\\uB098\\uC774\\uD2F0\\uB4DC\\uD56D\\uACF5",\\u8377\\u862D\\u7687\\u5BB6:"KLM \\uB124\\uB35C\\uB780\\uB4DC\\uD56D\\uACF5",\\u83EF\\u4FE1:"\\uB9CC\\uB2E4\\uB9B0\\uD56D\\uACF5",\\u83F2\\u4E9E\\u6D32:"\\uD544\\uB9AC\\uD540 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540\\uD56D\\uACF5",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uC5D0\\uC5B4 \\uD544\\uB9AC\\uD540",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8\\uD56D\\uACF5",\\u8D8A\\u6377:"\\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u8D8A\\u7AF9:"\\uBC40\\uBD80\\uD56D\\uACF5",\\u9054\\u7F8E:"\\uB378\\uD0C0\\uD56D\\uACF5",\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u91DC\\u5C71:"\\uC5D0\\uC5B4\\uBD80\\uC0B0",\\u9577\\u69AE:"\\uC5D0\\uBC14\\uD56D\\uACF5",\\u9577\\u9F8D:"\\uCC3D\\uB8FD\\uD56D\\uACF5",\\u963F\\u63D0\\u54C8\\u5FB7:"\\uC5D0\\uD2F0\\uD558\\uB4DC\\uD56D\\uACF5",\\u963F\\u806F\\u914B:"\\uC5D0\\uBBF8\\uB808\\uC774\\uD2B8\\uD56D\\uACF5",\\u97D3\\u4E9E:"\\uC544\\uC2DC\\uC544\\uB098\\uD56D\\uACF5",\\u9999\\u6E2F:"\\uD64D\\uCF69\\uD56D\\uACF5",\\u9999\\u6E2F\\u5FEB\\u904B:"\\uD64D\\uCF69\\uC775\\uC2A4\\uD504\\uB808\\uC2A4",\\u99AC\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544\\uD56D\\uACF5",\\u99AC\\u5370:"\\uBC14\\uD2F1\\uC5D0\\uC5B4 \\uB9D0\\uB808\\uC774\\uC2DC\\uC544",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8\\uAD6D\\uC81C\\uD56D\\uACF5",\\u9996\\u723E:"\\uC5D0\\uC5B4\\uC11C\\uC6B8",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u5929\\u6D25:"\\uD188\\uC9C4\\uD56D\\uACF5",\\u5CC7\\u8FEA:"\\uBC14\\uD2F1\\uC5D0\\uC5B4",\\u7F8E\\u570B:"\\uC544\\uBA54\\uB9AC\\uCE78\\uD56D\\uACF5",\\u52A0\\u62FF\\u5927:"\\uC5D0\\uC5B4\\uCE90\\uB098\\uB2E4",\\u6CD5\\u570B:"\\uC5D0\\uC5B4\\uD504\\uB791\\uC2A4",\\u5FB7\\u570B\\u6F22\\u838E:"\\uB8E8\\uD504\\uD2B8\\uD55C\\uC790",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u5370\\u5EA6:"\\uC5D0\\uC5B4\\uC778\\uB514\\uC544",\\u4EE5\\u8272\\u5217:"\\uC5D8\\uC54C \\uC774\\uC2A4\\uB77C\\uC5D8\\uD56D\\uACF5",\\u5361\\u9054:"\\uCE74\\uD0C0\\uB974\\uD56D\\uACF5"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\uC911\\uAD6D \\uBCF8\\uD1A0",\\u4E2D\\u6771:"\\uC911\\uB3D9",\\u4FC4\\u7F85\\u65AF:"\\uB7EC\\uC2DC\\uC544",\\u52A0\\u62FF\\u5927:"\\uCE90\\uB098\\uB2E4",\\u5357\\u975E:"\\uB0A8\\uC544\\uD504\\uB9AC\\uCE74\\uACF5\\uD654\\uAD6D",\\u5370\\u5C3C:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544",\\u5370\\u5EA6:"\\uC778\\uB3C4",\\u571F\\u8033\\u5176:"\\uD280\\uB974\\uD0A4\\uC608",\\u58A8\\u897F\\u54E5:"\\uBA55\\uC2DC\\uCF54",\\u5967\\u5730\\u5229:"\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544",\\u5DF4\\u897F:"\\uBE0C\\uB77C\\uC9C8",\\u5E0C\\u81D8:"\\uADF8\\uB9AC\\uC2A4",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5FB7\\u570B:"\\uB3C5\\uC77C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65E5\\u672C:"\\uC77C\\uBCF8",\\u67EC\\u57D4\\u5BE8:"\\uCE84\\uBCF4\\uB514\\uC544",\\u6BD4\\u5229\\u6642:"\\uBCA8\\uAE30\\uC5D0",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6CD5\\u570B:"\\uD504\\uB791\\uC2A4",\\u6CF0\\u570B:"\\uD0DC\\uAD6D",\\u6FB3\\u6D32:"\\uD638\\uC8FC",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u745E\\u5178:"\\uC2A4\\uC6E8\\uB374",\\u745E\\u58EB:"\\uC2A4\\uC704\\uC2A4",\\u7D10\\u897F\\u862D:"\\uB274\\uC9C8\\uB79C\\uB4DC",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8",\\u7F8E\\u570B:"\\uBBF8\\uAD6D",\\u7FA9\\u5927\\u5229:"\\uC774\\uD0C8\\uB9AC\\uC544",\\u82F1\\u570B:"\\uC601\\uAD6D",\\u8377\\u862D:"\\uB124\\uB35C\\uB780\\uB4DC",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540",\\u897F\\u73ED\\u7259:"\\uC2A4\\uD398\\uC778",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8",\\u963F\\u806F:"\\uC544\\uB78D\\uC5D0\\uBBF8\\uB9AC\\uD2B8",\\u963F\\u6839\\u5EF7:"\\uC544\\uB974\\uD5E8\\uD2F0\\uB098",\\u97D3\\u570B:"\\uD55C\\uAD6D",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u6E2F\\u6FB3:"\\uD64D\\uCF69\\xB7\\uB9C8\\uCE74\\uC624",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544"},PURPOSE:{\\u696D\\u52D9:"\\uBE44\\uC988\\uB2C8\\uC2A4",\\u89C0\\u5149:"\\uAD00\\uAD11",\\u63A2\\u89AA:"\\uCE5C\\uC9C0 \\uBC29\\uBB38",\\u6703\\u8B70:"\\uD68C\\uC758",\\u6C42\\u5B78:"\\uC720\\uD559",\\u5C55\\u89BD:"\\uC804\\uC2DC\\uD68C",\\u91AB\\u7642:"\\uC758\\uB8CC",\\u5176\\u4ED6:"\\uAE30\\uD0C0"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\uD0C0\\uC624\\uC704\\uC548 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\uAC00\\uC624\\uC29D \\uACF5\\uD56D",\\u98DB\\u6A5F\\u677E\\u5C71:"\\uC479\\uC0B0 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\uD0C0\\uC774\\uC911 \\uACF5\\uD56D",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\uC120\\uBC15",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\uAE30\\uD0C0 \\uACF5\\uD56D"}};var nt=t=>t.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function et(t,r){let e=Math.abs(t),a=e.toFixed(r),n=e*10**r,o=n-Math.floor(n);if(o<.4999||o>.5001)return a;let l=Math.abs(t).toFixed(Math.min(100,r+30)),p=l.slice(l.indexOf(".")+1+r);if(/^50*$/.test(p)){let s=l.slice(0,l.indexOf(".")+(r?1+r:0));a=Number(s.replace(".","").slice(-1))%2===0?s:Math.abs(t).toFixed(r)}return a}function Ht(t,r=6){if(r===6&&t>=1e-4&&t<1e6){let p=String(t);if(!p.includes("e")&&p.replace(".","").replace(/^0+/,"").length<=6)return p;let s=Math.floor(Math.log10(t));10**s>t?s--:10**(s+1)<=t&&s++;let i=et(t,5-s);if(i.indexOf(".")<0?i.length<=6:i.indexOf(".")<=6)return i.includes(".")&&(i=i.replace(/0+$/,"").replace(/\\.$/,"")),i}if(t===0)return Object.is(t,-0)?"-0":"0";if(!Number.isFinite(t))return t>0?"inf":t<0?"-inf":"nan";let e=t<0;t=Math.abs(t);let[a,n]=t.toExponential(r-1).split("e"),o=Number(n),l;return o>=-4&&o<r?(l=et(t,r-1-o),l.includes(".")&&(l=l.replace(/0+$/,"").replace(/\\.$/,""))):l=(a.includes(".")?a.replace(/0+$/,"").replace(/\\.$/,""):a)+"e"+(o<0?"-":"+")+String(Math.abs(o)).padStart(2,"0"),(e?"-":"")+l}var St=new Map;function L(t,r){let e=St.get(r);if(!e){if(e=r.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!e)throw new Error("fmt spec "+r);St.set(r,e)}let[,a,n,o,l,p]=e,s,i=t<0||Object.is(t,-0);if(p==="f"||p==="%"){let f=p==="%"?t*100:t;if(s=et(f,l===void 0?6:Number(l)),i=f>0||f===0&&!Object.is(f,-0)?!1:f<0&&Number(s.replace(/[^1-9]/g,""))!==0?!0:Object.is(f,-0)||f<0,o){let[u,m]=s.split(".");s=nt(u)+(m!==void 0?"."+m:"")}p==="%"&&(s+="%")}else if(p==="g"){if(s=Ht(Math.abs(t),l===void 0?6:Math.max(1,Number(l))),o){let[f,u]=s.split(".");s=(f.includes("e")?f:nt(f))+(u!==void 0?"."+u:"")}}else{if(!Number.isInteger(t))throw new Error("fmt int "+t+" "+r);s=String(Math.abs(t)),o&&(s=nt(s))}return i&&(s="-"+s),n&&s.length<Number(n)&&(s=a?i?"-"+s.slice(1).padStart(Number(n)-1,"0"):s.padStart(Number(n),"0"):s.padStart(Number(n))),s}var Wt=/[&<>"\']/,Y=t=>Wt.test(t=String(t))?t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):t;function R(t){if(!t)return[];let r=t.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(a=>a.length);if(!r.length)return[];let e=Mt(r[0]);return r.slice(1).map(a=>{let n=Mt(a),o={};return e.forEach((l,p)=>o[l]=n[p]===void 0?"":n[p]),o})}function Mt(t){if(!t.includes(\'"\'))return t.split(",");let r=[],e="",a=!1;for(let n=0;n<t.length;n++){let o=t[n];a?o===\'"\'?t[n+1]===\'"\'?(e+=\'"\',n++):a=!1:e+=o:o===\'"\'?a=!0:o===","?(r.push(e),e=""):e+=o}return r.push(e),r}var Kt={bb:U},{W:Rt,H:at,L:Bt,R:Ft,T:en,B:an,MON:Jt,PREFIX:rn}=Kt.bb,x={LANG:"zh",EN:!1,JA:!1,KO:!1};function Et(t){Object.assign(x,{LANG:t,EN:t==="en",JA:t==="ja",KO:t==="ko"})}function rt(t){let r=parseInt(t.slice(0,4),10),e=parseInt(t.slice(5),10);return x.EN?`${Jt[e-1]} ${r}`:x.JA?`${r}\\u5E74${e}\\u6708`:x.KO?`${r}\\uB144 ${e}\\uC6D4`:`${r} \\u5E74 ${e} \\u6708`}function Lt(t,r){let e=r.length?Math.max(...r.map(n=>n[0])):0,a="";for(let[n,o,...l]of r){if(l.length){a+=`<text class="xl" x="${L(t(n),".1f")}" y="${at-8}" text-anchor="middle">${o}</text><text class="xs" x="${L(t(n),".1f")}" y="${at-8}" text-anchor="middle">${l[0]}</text>`;continue}a+=`<text x="${L(t(n),".1f")}" y="${at-8}" text-anchor="${n===0&&t(n)-Bt<12?"start":n===e&&Rt-Ft-t(n)<12?"end":"middle"}">${o}</text>`}return a}var lt={bb:U,ja:ht,ko:ft},w={SCOPES:gt,TAIWAN:yt,VIEWS:bt,DEST_XY:xt,AIRPORT_XY:$t,en:kt,ja:wt,ko:At},{W:V,H:it,L:B,R:ot,T:X,B:Tt,MON:Z,PREFIX:qt}=lt.bb,Gt="https://taiwandata.info",J=w.SCOPES,d=(t,r,e,a)=>x.EN?r:x.JA?e:x.KO?a:t,M=t=>L(t,","),h=t=>L(t,".1f");function Ot(t){Et(t)}function Ct(t){return x.EN?t>=1e6?`${L(t/1e6,".2f")}M`:t>=1e4?`${L(t/1e3,".0f")}k`:M(t):t>=1e4?`${L(t/1e4,",.1f")}${x.JA?"\\u4E07":x.KO?"\\uB9CC":" \\u842C"}`:M(t)}function ct(t){var a,n;let[r,e]=w.en.AIRPORTS[t]||[t,t];return x.EN?e:x.JA?(a=w.ja.AIRPORTS[t])!=null?a:r:x.KO&&(n=w.ko.AIRPORTS[t])!=null?n:r}var st=t=>{var r,e,a;return x.EN?(r=w.en.DESTS[t])!=null?r:t:x.JA?(e=w.ja.DESTS[t])!=null?e:t:x.KO&&(a=w.ko.DESTS[t])!=null?a:t};function Nt(t){let r=JSON.parse(t),e=t.indexOf(\'"countries"\'),a=t.indexOf("{",e),n=0,o=a;for(;o<t.length;o++)if(t[o]==="{")n++;else if(t[o]==="}"&&--n===0)break;let l=[],p=/"((?:[^"\\\\]|\\\\.)*)"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"/g,s=t.slice(a+1,o),i;for(;i=p.exec(s);)l.push([JSON.parse(\'"\'+i[1]+\'"\'),JSON.parse(\'"\'+i[2]+\'"\')]);return{width:r.width,height:r.height,list:l}}function _t(t,r,e,a="",n=""){let o="";for(let[p,s]of t.list)o+=`<path data-id="${p}" class="c${p===w.TAIWAN?" tw":""}" d="${s}"/>`;let l=w.VIEWS;return`<div class="wmwrap"><svg class="wm ${a}" id="${r}" viewBox="${l.asia}" data-asia="${l.asia}" data-world="${l.world}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${e}"><rect class="sea" x="-500" y="-500" width="${t.width+1e3}" height="${t.height+1e3}"/><g class="land">${o}</g><g class="ov"></g></svg>${n}</div>`}function dt(t){var l,p,s;let r={};for(let i of R(t["segments.csv"]||"")){let f={};for(let u in i)u!=="period"&&(f[u]=parseInt(i[u],10));r[i.period]=f}let e={};for(let i of R(t["airports.csv"]||""))(e[l=i.period]||(e[l]={}))[i.airport]=parseInt(i.pax,10);let a={};for(let i of R(t["loadfactor.csv"]||"")){if(((p=i.region)!=null?p:"all")!=="all")continue;let f={};for(let u in i)["month","scope","region"].includes(u)||(f[u]=u==="lf"?parseFloat(i[u]):parseInt(i[u],10));(a[s=i.scope]||(a[s]={}))[i.month]=f}let n={};for(let i of Object.keys(t.routes||{}).sort())n[i]=R(t.routes[i]);let o=t["ytd.json"]?JSON.parse(t["ytd.json"]):{};return{seg:r,airports:e,lf:a,routes:n,ytd:o}}function F(t,r,e){return`<div class="seg" role="group" ${t}>`+r.map(([a,n])=>`<button type="button" data-k="${a}" aria-pressed="${a===e?"true":"false"}">${n}</button>`).join("")+"</div>"}function zt(t){let r=t.length-1;return t.map((e,a)=>[a,`${parseInt(e.slice(0,4),10)}/${parseInt(e.slice(5),10)}`,e]).filter(([e,,a])=>e===0||e===r||a.slice(5)==="01"&&2<=e&&e<=r-2).map(([e,a])=>[e,a])}function It(t,r,e){let a=(t[String(r)]||[]).filter(l=>l.scope===e),n=0,o=0;for(let l of a)n+=parseInt(l.seats,10),o+=parseInt(l.pax,10);return n?o/n*100:null}function Ut(t,r,e){let a=t[e]||{},n=Object.keys(a).sort().slice(-24);if(!n.length)return"";let o=It(r,parseInt(n[0].slice(0,4),10)-1,e),l=[["b",n.map(y=>a[y].lf)]];o&&l.push(["d",n.map(()=>o)]);let p=l.flatMap(([,y])=>y),s=Math.min(60,Math.trunc(Math.floor(Math.min(...p)/5)*5)),i=Math.max(95,Math.ceil(Math.trunc(Math.max(...p))/5)*5),f=Math.max(1,n.length-1),u=y=>B+(V-B-ot-40)*y/f,m=y=>X+(it-X-Tt)*(i-y)/(i-s),g="";for(let y=s;y<i+1;y+=i-s<=25?5:10)g+=`<line x1="${B}" x2="${V-ot}" y1="${h(m(y))}" y2="${h(m(y))}" class="g"/><text x="${B-5}" y="${h(m(y)+4)}" text-anchor="end">${y}%</text>`;for(let[y,N]of l)g+=`<path d="${N.map((v,T)=>(T===0?"M":"L")+`${h(u(T))},${h(m(v))}`).join(" ")}" class="line ${y}"/>`;let C=l[0][1][l[0][1].length-1],I=n.length-1;g+=`<circle cx="${h(u(I))}" cy="${h(m(C))}" r="4" class="dot b"/>`,g+=`<text x="${h(u(I)+8)}" y="${h(m(C)+4)}" class="lab">${h(C)}%</text>`;let A=n.length<=12?n.map((y,N)=>{let v=parseInt(y.slice(5),10);return[N,d(`${v}\\u6708`,Z[v-1],`${v}\\u6708`,`${v}\\uC6D4`)]}):zt(n);g+=Lt(u,A);let O=n.length>1?u(1)-u(0):V-B-ot;n.forEach((y,N)=>{let v=a[y],T=rt(y),D=v.in_seats?v.in_pax/v.in_seats*100:0,P=v.out_seats?v.out_pax/v.out_seats*100:0,q=d(`${T}\\uFF1A\\u8F09\\u5BA2\\u7387 ${h(v.lf)}%\\uFF08\\u5165\\u5883 ${h(D)}%\\u3001\\u51FA\\u5883 ${h(P)}%\\uFF09\\uFF0C${M(v.flights)} \\u500B\\u822A\\u73ED\\u3001${M(v.pax)} \\u4EBA\\u6B21`,`${T}: load factor ${h(v.lf)}% (arrivals ${h(D)}%, departures ${h(P)}%), ${M(v.flights)} flights, ${M(v.pax)} passengers`,`${T}\\uFF1A\\u642D\\u4E57\\u7387 ${h(v.lf)}%\\uFF08\\u5230\\u7740 ${h(D)}%\\u3001\\u51FA\\u767A ${h(P)}%\\uFF09\\u3001${M(v.flights)} \\u4FBF\\u3001${M(v.pax)} \\u4EBA`,`${T}: \\uD0D1\\uC2B9\\uB960 ${h(v.lf)}%(\\uB3C4\\uCC29 ${h(D)}%, \\uCD9C\\uBC1C ${h(P)}%), ${M(v.flights)}\\uD3B8, ${M(v.pax)}\\uBA85`);g+=`<rect x="${h(u(N)-O/2)}" y="${X}" width="${h(O)}" height="${it-X-Tt}" class="hit" tabindex="0" data-tip="${Y(q)}"/>`});let S=parseInt(n[0].slice(0,4),10)-1,$=`<p class="legend"><span class="k b"></span>${d("\\u6BCF\\u6708\\u8F09\\u5BA2\\u7387","Monthly load factor","\\u6708\\u5225\\u642D\\u4E57\\u7387","\\uC6D4\\uBCC4 \\uD0D1\\uC2B9\\uB960")}`+(o?`<span class="k d"></span>${d(`${S} \\u5E74\\u5168\\u5E74\\u5E73\\u5747 ${h(o)}%`,`${S} average ${h(o)}%`,`${S}\\u5E74\\u306E\\u5E74\\u9593\\u5E73\\u5747 ${h(o)}%`,`${S}\\uB144 \\uC5F0\\uD3C9\\uADE0 ${h(o)}%`)}`:"")+"</p>",b=ct(e);return`<div data-pane="${e}"${e==="ALL"?"":" hidden"}>${$}<svg class="chart bd" viewBox="0 0 ${V} ${it}" role="img" aria-label="${Y(d(`${b}\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u6BCF\\u6708\\u8F09\\u5BA2\\u7387`,`Monthly load factor, ${b}`,`${b}\\u306E\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u5B9A\\u671F\\u4FBF\\u306E\\u6708\\u5225\\u642D\\u4E57\\u7387`,`${b} \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8 \\uC6D4\\uBCC4 \\uD0D1\\uC2B9\\uB960`))}">${g}</svg></div>`}function Yt(t,r,e){var f,u;let a=[],n=[],o={},l={},p={};for(let[m]of r){o[m]={};for(let g of t[m]||[])J.includes(g.scope)&&(g.dest in l||(l[g.dest]=a.length,a.push(g.dest)),g.airline in p||(p[g.airline]=n.length,n.push(g.airline)),((f=o[m])[u=g.scope]||(f[u]=[])).push([g.region==="intl"?0:1,l[g.dest],p[g.airline],parseInt(g.flights,10),parseInt(g.seats,10),parseInt(g.pax,10)]))}let s=x.JA?w.ja:x.KO?w.ko:w.en,i=JSON.stringify;return`{"dn":${i([a,a.map(m=>{var g;return(g=s.DESTS[m])!=null?g:null})])},"an":${i([n,n.map(m=>{var g;return(g=s.AIRLINES[m])!=null?g:null})])},"D":{${r.map(([m])=>i(m)+":"+i(o[m])).join(",")}},"xy":[${a.map(m=>w.DEST_XY[m]||"null").join(",")}],"o":{${J.map(m=>i(m)+":"+w.AIRPORT_XY[m]).join(",")}},"P":${i(r)},"min":{${r.map(([m])=>i(m)+":"+i(e[m])).join(",")}}}`}function Vt(t,r){let e={};for(let a of t)a.scope===r&&(e[a.dest]=(e[a.dest]||0)+parseInt(a.pax,10));return e}function Pt(t,{seg:r,airports:e,lf:a,routes:n,ytd:o}){var ut,pt;let l=a.ALL||{},s=(Object.keys(l).length?Object.keys(l):Object.keys(r).filter(c=>c.length===7)).reduce((c,k)=>k>c?k:c),i=parseInt(s.slice(0,4),10),f=parseInt(s.slice(5),10),u=rt(s);function m(c,k,Q){let j=k.in_seats?k.in_pax/k.in_seats*100:0,z=k.out_seats?k.out_pax/k.out_seats*100:0;return`<section class="box hero"><h2>${c}</h2><div class="v">${h(k.pax/k.seats*100)}<small>% ${d("\\u8F09\\u5BA2\\u7387","load factor","\\u642D\\u4E57\\u7387","\\uD0D1\\uC2B9\\uB960")}</small></div>${Q}<dl class="split"><div><dt>${d("\\u822A\\u73ED","Flights","\\u4FBF\\u6570","\\uD3B8\\uC218")}</dt><dd>${M(k.flights)}</dd></div><div><dt>${d("\\u5EA7\\u4F4D","Seats","\\u5EA7\\u5E2D\\u6570","\\uC88C\\uC11D \\uC218")}</dt><dd>${Ct(k.seats)}</dd></div><div><dt>${d("\\u8F09\\u5BA2","Passengers","\\u65C5\\u5BA2\\u6570","\\uC5EC\\uAC1D \\uC218")}</dt><dd>${Ct(k.pax)}</dd></div></dl><p class="note">${d(`\\u5165\\u5883 ${h(j)}%\\u30FB\\u51FA\\u5883 ${h(z)}%\\u3002\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u3002`,`Arrivals ${h(j)}% \\xB7 departures ${h(z)}%. Scheduled international and mainland China flights.`,`\\u5230\\u7740 ${h(j)}%\\u30FB\\u51FA\\u767A ${h(z)}%\\u3002\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3002`,`\\uB3C4\\uCC29 ${h(j)}% \\xB7 \\uCD9C\\uBC1C ${h(z)}%. \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8.`)}</p></section>`}let g=l[s],C=It(n,i-1,"ALL"),I=g?m(d(`${u}\\u30FB\\u822A\\u73ED\\u8F09\\u5BA2\\u7387`,`Load factor, ${u}`,`${u}\\u30FB\\u822A\\u7A7A\\u4FBF\\u306E\\u642D\\u4E57\\u7387`,`${u} \\uD56D\\uACF5\\uD3B8 \\uD0D1\\uC2B9\\uB960`),g,C?`<div class="yoy">${d(`${i-1} \\u5E74\\u5E73\\u5747`,`${i-1} average`,`${i-1}\\u5E74\\u306E\\u5E73\\u5747`,`${i-1}\\uB144 \\uD3C9\\uADE0`)} <b>${h(C)}%</b></div>`:""):"",A=[];for(let c=1;c<=f;c++)A.push(`${i}-${String(c).padStart(2,"0")}`);let O="";if(f>1&&A.every(c=>c in l)){let c={};for(let k of["flights","seats","pax","in_pax","in_seats","out_pax","out_seats"])c[k]=A.reduce((Q,j)=>Q+l[j][k],0);O=m(d(`${i} \\u5E74 1\\uFF5E${f} \\u6708\\u7D2F\\u8A08`,`Year to date (Jan\\u2013${Z[f-1]} ${i})`,`${i}\\u5E741\\uFF5E${f}\\u6708\\u306E\\u7D2F\\u8A08`,`${i}\\uB144 1~${f}\\uC6D4 \\uB204\\uACC4`),c,"")}let S=[],$=[[s,d(`${i} \\u5E74 ${f} \\u6708`,`${Z[f-1]} ${i}`,`${i}\\u5E74${f}\\u6708`,`${i}\\uB144 ${f}\\uC6D4`)]],b=`${i}-ytd`;if(b in n&&(o[b]||0)>1){let c=o[b];$.push([b,d(`\\u4ECA\\u5E74 1\\uFF5E${c} \\u6708`,`Jan\\u2013${Z[c-1]}`,`\\u4ECA\\u5E741\\uFF5E${c}\\u6708`,`\\uC62C\\uD574 1~${c}\\uC6D4`)])}String(i-1)in n&&$.push([String(i-1),d(`${i-1} \\u5168\\u5E74`,`${i-1}`,`${i-1}\\u5E74\\uFF08\\u901A\\u5E74\\uFF09`,`${i-1}\\uB144(\\uC5F0\\uAC04)`)]),$=$.filter(c=>c[0]in n);let y={[s]:1,[b]:(ut=o[b])!=null?ut:1,[String(i-1)]:12},N={};for(let[c]of $)N[c]=30*((pt=y[c])!=null?pt:1);let v=Yt(n,$,N),T=`<tr><th></th><th>${d("\\u822A\\u9EDE","Destination","\\u5C31\\u822A\\u5730","\\uCDE8\\uD56D\\uC9C0")}</th><th class="n">${d("\\u65C5\\u5BA2","Passengers","\\u65C5\\u5BA2\\u6570","\\uC5EC\\uAC1D \\uC218")}</th><th class="n">${d("\\u8F09\\u5BA2\\u7387","Load factor","\\u642D\\u4E57\\u7387","\\uD0D1\\uC2B9\\uB960")}</th><th class="n fl">${d("\\u822A\\u73ED","Flights","\\u4FBF\\u6570","\\uD3B8\\uC218")}</th></tr>`,D=`<tr><th></th><th>${d("\\u822A\\u7A7A\\u516C\\u53F8","Airline","\\u822A\\u7A7A\\u4F1A\\u793E","\\uD56D\\uACF5\\uC0AC")}</th><th class="n">${d("\\u65C5\\u5BA2","Passengers","\\u65C5\\u5BA2\\u6570","\\uC5EC\\uAC1D \\uC218")}</th><th class="n">${d("\\u8F09\\u5BA2\\u7387","Load factor","\\u642D\\u4E57\\u7387","\\uD0D1\\uC2B9\\uB960")}</th><th class="n fl">${d("\\u822A\\u9EDE","Routes","\\u5C31\\u822A\\u5730\\u6570","\\uCDE8\\uD56D\\uC9C0 \\uC218")}</th></tr>`,P=d("\\u5168\\u90E8","All","\\u3059\\u3079\\u3066","\\uC804\\uCCB4");S.push(`<section class="box wide" id="routes"><h2>${d("\\u822A\\u7DDA\\u5730\\u5716\\u8207\\u71B1\\u9580\\u822A\\u9EDE","Route map and top destinations","\\u8DEF\\u7DDA\\u5730\\u56F3\\u3068\\u4EBA\\u6C17\\u306E\\u5C31\\u822A\\u5730","\\uB178\\uC120 \\uC9C0\\uB3C4\\uC640 \\uC778\\uAE30 \\uCDE8\\uD56D\\uC9C0")}</h2>`+F(\'data-st="p" aria-label="\'+d("\\u671F\\u9593","Period","\\u671F\\u9593","\\uAE30\\uAC04")+\'"\',$,$[0][0])+F(\'data-st="s" aria-label="\'+d("\\u6A5F\\u5834","Airport","\\u7A7A\\u6E2F","\\uACF5\\uD56D")+\'"\',J.map(c=>[c,c!=="ALL"?ct(c):P]),"ALL")+F(\'data-wmview aria-label="\'+d("\\u5730\\u5716\\u7BC4\\u570D","Map view","\\u5730\\u56F3\\u306E\\u7BC4\\u56F2","\\uC9C0\\uB3C4 \\uBC94\\uC704")+\'"\',[["asia",d("\\u4E9E\\u6D32","Asia","\\u30A2\\u30B8\\u30A2","\\uC544\\uC2DC\\uC544")],["world",d("\\u5168\\u7403","World","\\u4E16\\u754C","\\uC138\\uACC4")]],"asia")+_t(t,"rt-map",d("\\u53F0\\u7063\\u98DB\\u5F80\\u5404\\u57CE\\u5E02\\u7684\\u822A\\u7DDA\\u5730\\u5716","Map of routes from Taiwan","\\u53F0\\u6E7E\\u304B\\u3089\\u5404\\u90FD\\u5E02\\u3078\\u306E\\u8DEF\\u7DDA\\u5730\\u56F3","\\uB300\\uB9CC\\uBC1C \\uB178\\uC120 \\uC9C0\\uB3C4"))+\'<div class="wmleg"><span>\'+d("\\u7DDA\\u8D8A\\u7C97\\u65C5\\u5BA2\\u8D8A\\u591A\\uFF1B\\u984F\\u8272\\u662F\\u8F09\\u5BA2\\u7387\\uFF1A","Thicker line = more passengers. Colour = load factor:","\\u7DDA\\u304C\\u592A\\u3044\\u307B\\u3069\\u65C5\\u5BA2\\u304C\\u591A\\u304F\\u3001\\u8272\\u306F\\u642D\\u4E57\\u7387\\uFF1A","\\uC120\\uC774 \\uAD75\\uC744\\uC218\\uB85D \\uC5EC\\uAC1D\\uC774 \\uB9CE\\uACE0, \\uC0C9\\uC740 \\uD0D1\\uC2B9\\uB960:")+"</span>"+[["#a9d3cf",d("70% \\u4EE5\\u4E0B","under 70%","70%\\u672A\\u6E80","70% \\uBBF8\\uB9CC")],["#76b7b2","70\\u201380%"],["#4b8e89","80\\u201390%"],["#2b5f5b",d("90% \\u4EE5\\u4E0A","90%+","90%\\u4EE5\\u4E0A","90% \\uC774\\uC0C1")]].map(([c,k])=>`<span><i style="background:${c}"></i>${k}</span>`).join("")+\'</div><div class="wminfo" id="rt-info" aria-live="polite"></div>\'+F(\'data-st="o" aria-label="\'+d("\\u6392\\u5E8F","Sort","\\u4E26\\u3079\\u66FF\\u3048","\\uC815\\uB82C")+\'"\',[["pax",d("\\u65C5\\u5BA2\\u6700\\u591A","Most passengers","\\u65C5\\u5BA2\\u304C\\u591A\\u3044\\u9806","\\uC5EC\\uAC1D \\uB9CE\\uC740 \\uC21C")],["hi",d("\\u6700\\u6EFF","Fullest","\\u642D\\u4E57\\u7387\\u304C\\u9AD8\\u3044\\u9806","\\uD0D1\\uC2B9\\uB960 \\uB192\\uC740 \\uC21C")],["lo",d("\\u6700\\u7A7A","Emptiest","\\u642D\\u4E57\\u7387\\u304C\\u4F4E\\u3044\\u9806","\\uD0D1\\uC2B9\\uB960 \\uB0AE\\uC740 \\uC21C")]],"pax")+`<p class="note" id="rt-note"></p><div class="tables"><div><h3>${d("\\u822A\\u9EDE\\uFF08\\u9EDE\\u4E00\\u4E0B\\u770B\\u5404\\u822A\\u7A7A\\u516C\\u53F8\\uFF09","Destinations (tap for airlines)","\\u5C31\\u822A\\u5730\\uFF08\\u30BF\\u30C3\\u30D7\\u3067\\u822A\\u7A7A\\u4F1A\\u793E\\u5225\\uFF09","\\uCDE8\\uD56D\\uC9C0(\\uD0ED\\uD558\\uBA74 \\uD56D\\uACF5\\uC0AC\\uBCC4)")}</h3><table class="rt">${T}<tbody id="rt-routes"></tbody></table><button type="button" class="more" id="rt-more" hidden></button></div><div><h3>${d("\\u822A\\u7A7A\\u516C\\u53F8","Airlines","\\u822A\\u7A7A\\u4F1A\\u793E","\\uD56D\\uACF5\\uC0AC")}</h3><table class="rt">${D}<tbody id="rt-airlines"></tbody></table></div></div><p class="note">${d("\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\uFF0C\\u542B\\u6240\\u6709\\u6A5F\\u5834\\u9032\\u51FA\\uFF08\\u5165\\u5883\\uFF0B\\u51FA\\u5883\\uFF09\\u3002\\u8F09\\u5BA2\\u7387\\uFF1D\\u8F09\\u5BA2\\u4EBA\\u6578\\xF7\\u5EA7\\u4F4D\\u6578\\u3002","Scheduled international and mainland China flights, arrivals plus departures. Load factor = passengers \\xF7 seats.","\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3001\\u5168\\u7A7A\\u6E2F\\u306E\\u5230\\u7740\\uFF0B\\u51FA\\u767A\\u3002\\u642D\\u4E57\\u7387\\uFF1D\\u65C5\\u5BA2\\u6570\\xF7\\u5EA7\\u5E2D\\u6570\\u3002","\\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8, \\uC804\\uCCB4 \\uACF5\\uD56D\\uC758 \\uB3C4\\uCC29+\\uCD9C\\uBC1C. \\uD0D1\\uC2B9\\uB960 = \\uC5EC\\uAC1D \\uC218 \\xF7 \\uC88C\\uC11D \\uC218.")}</p></section>`);let q=J.filter(c=>a[c]&&Object.keys(a[c]).length);S.push(`<section class="box"><h2>${d("\\u5B9A\\u671F\\u822A\\u73ED\\u8F09\\u5BA2\\u7387","Monthly load factor","\\u5B9A\\u671F\\u4FBF\\u306E\\u642D\\u4E57\\u7387","\\uC815\\uAE30\\uD3B8 \\uD0D1\\uC2B9\\uB960")}</h2>`+F(\'data-swap aria-label="\'+d("\\u6A5F\\u5834","Airport","\\u7A7A\\u6E2F","\\uACF5\\uD56D")+\'"\',q.map(c=>[c,c!=="ALL"?ct(c):P]),"ALL")+`<p class="tip">${d("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u6708\\u6578\\u5B57","Hover or tap the chart to see each month","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u6708\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC6D4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")}</p>`+q.map(c=>Ut(a,n,c)).join("")+`<p class="note">${d("\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u3002","Scheduled international and mainland China flights.","\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3002","\\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8.")}</p></section>`);let G=Object.entries(Vt(n[s]||[],"ALL")).sort((c,k)=>k[1]-c[1]).slice(0,3),_=g?`${h(g.pax/g.seats*100)}%`:"",H,W,K;x.EN?(H=`Taiwan Flight Load Factors by Route and Airline, ${u} | Taiwan Data`,W=`How full were flights to and from Taiwan in ${u}? Scheduled international and mainland China flights were ${_} full. Rankings of the busiest, fullest and emptiest routes (${G.map(([c])=>st(c)).join(", ")}\\u2026) and airlines, by airport, from Civil Aeronautics Administration data.`,K=`<div>Source: Civil Aeronautics Administration (CAA), Ministry of Transportation and Communications, civil aviation statistics (open data). Figures cover scheduled international and mainland China flights. Checked daily; the CAA usually publishes each month\'s figures near the end of the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):x.JA?(H=`\\u53F0\\u6E7E\\u306E\\u822A\\u7A7A\\u4FBF\\u642D\\u4E57\\u7387\\uFF1A${u}\\u306E\\u8DEF\\u7DDA\\u5225\\u30FB\\u822A\\u7A7A\\u4F1A\\u793E\\u5225\\u30E9\\u30F3\\u30AD\\u30F3\\u30B0\\uFF5CTaiwan Data`,W=`\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u306E\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${u}\\u306E\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u5B9A\\u671F\\u4FBF\\u306E\\u642D\\u4E57\\u7387\\u306F ${_}\\u3002\\u4EBA\\u6C17\\u306E\\u5C31\\u822A\\u5730\\uFF08${G.map(([c])=>st(c)).join("\\u3001")}\\u2026\\uFF09\\u3068\\u822A\\u7A7A\\u4F1A\\u793E\\u306E\\u65C5\\u5BA2\\u6570\\u30FB\\u642D\\u4E57\\u7387\\u30E9\\u30F3\\u30AD\\u30F3\\u30B0\\u3092\\u3001\\u7A7A\\u6E2F\\u5225\\u3001\\u642D\\u4E57\\u7387\\u306E\\u9AD8\\u3044\\u9806\\u30FB\\u4F4E\\u3044\\u9806\\u3067\\u3002`,K=`<div>\\u51FA\\u5178\\uFF1A\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u300C\\u6C11\\u822A\\u904B\\u8F38\\u7D71\\u8A08\\u300D\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u3002\\u6570\\u5024\\u306F\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3067\\u3059\\u3002\\u6BCE\\u65E5\\u78BA\\u8A8D\\u3057\\u3066\\u304A\\u308A\\u3001\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u306F\\u901A\\u5E38\\u3001\\u7FCC\\u6708\\u672B\\u306B\\u524D\\u6708\\u5206\\u3092\\u767A\\u8868\\u3057\\u307E\\u3059\\u3002</div>\n    <div>${lt.ja.FOOT}</div>`):x.KO?(H=`\\uB300\\uB9CC \\uD56D\\uACF5\\uD3B8 \\uD0D1\\uC2B9\\uB960: ${u} \\uB178\\uC120\\uBCC4\\xB7\\uD56D\\uACF5\\uC0AC\\uBCC4 \\uC21C\\uC704 | Taiwan Data`,W=`\\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D \\uCD5C\\uC2E0 \\uD1B5\\uACC4: ${u} \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8 \\uD0D1\\uC2B9\\uB960\\uC740 ${_}. \\uC778\\uAE30 \\uCDE8\\uD56D\\uC9C0(${G.map(([c])=>st(c)).join(", ")}\\u2026)\\uC640 \\uD56D\\uACF5\\uC0AC\\uBCC4 \\uC5EC\\uAC1D \\uC218\\xB7\\uD0D1\\uC2B9\\uB960 \\uC21C\\uC704\\uB97C \\uACF5\\uD56D\\uBCC4, \\uD0D1\\uC2B9\\uB960 \\uB192\\uC740 \\uC21C\\xB7\\uB0AE\\uC740 \\uC21C\\uC73C\\uB85C.`,K=`<div>\\uCD9C\\uCC98: \\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D \\u300C\\uBBFC\\uD56D\\uC6B4\\uC218\\uD1B5\\uACC4\\u300D \\uACF5\\uACF5\\uB370\\uC774\\uD130. \\uC218\\uCE58\\uB294 \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8\\uC785\\uB2C8\\uB2E4. \\uB9E4\\uC77C \\uD655\\uC778\\uD558\\uBA70, \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D\\uC740 \\uBCF4\\uD1B5 \\uB2E4\\uC74C \\uB2EC \\uB9D0\\uC5D0 \\uC804\\uC6D4\\uBD84\\uC744 \\uBC1C\\uD45C\\uD569\\uB2C8\\uB2E4.</div>\n    <div>${lt.ko.FOOT}</div>`):(H=`\\u53F0\\u7063\\u822A\\u73ED\\u8F09\\u5BA2\\u7387\\uFF1A${u}\\u5404\\u822A\\u7DDA\\u3001\\u822A\\u7A7A\\u516C\\u53F8\\u6392\\u884C\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA`,W=`\\u6C11\\u822A\\u5C40\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${u}\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u8F09\\u5BA2\\u7387 ${_}\\u3002\\u71B1\\u9580\\u822A\\u9EDE\\uFF08${G.map(([c])=>c).join("\\u3001")}\\u2026\\uFF09\\u8207\\u822A\\u7A7A\\u516C\\u53F8\\u7684\\u65C5\\u5BA2\\u3001\\u8F09\\u5BA2\\u7387\\u6392\\u884C\\uFF0C\\u53EF\\u4F9D\\u6A5F\\u5834\\u3001\\u6700\\u6EFF\\u3001\\u6700\\u7A7A\\u67E5\\u770B\\u3002`,K=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u300C\\u6C11\\u822A\\u904B\\u8F38\\u7D71\\u8A08\\u300D\\u958B\\u653E\\u8CC7\\u6599\\u3002\\u6578\\u5B57\\u70BA\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u3002\\u6BCF\\u5929\\u6AA2\\u67E5\\u4E00\\u6B21\\uFF0C\\u6C11\\u822A\\u5C40\\u901A\\u5E38\\u5728\\u6B21\\u6708\\u6708\\u5E95\\u516C\\u5E03\\u4E0A\\u500B\\u6708\\u6578\\u5B57\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`);let jt=`<div class="wrap">\n  <div class="top">${I}${O}</div>\n  <div class="grid">${S.join("")}</div>\n  <footer>\n    ${K}\n  </footer>\n</div>`;return{title:H,desc:W,url:`${Gt}/${qt[x.LANG]}flights/`,wrap:jt,json:v,last:s}}function Dt(t,r){let e=r.ALL||{},a=Object.keys(e).length?Object.keys(e):Object.keys(t).filter(p=>p.length===7);if(!a.length)return[];let n=a.reduce((p,s)=>s>p?s:p),o=parseInt(n.slice(0,4),10),l=new Set([n,`${o}-ytd`,String(o-1)]);for(let p of J){let s=Object.keys(r[p]||{}).sort().slice(-24);s.length&&l.add(String(parseInt(s[0].slice(0,4),10)-1))}return[...l]}(async function(){try{let t=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?flights\\/$/);if(!t)return;let r={en:"en",jp:"ja",kr:"ko"}[t[1]]||"zh",e=document.getElementById("rt-data"),a=document.querySelector(".wrap");if(!e||!a)return;let n=$=>fetch("/data/"+$,{cache:"no-cache"}).then(b=>b.ok&&!(b.headers.get("content-type")||"").includes("html")?b.text():null).catch(()=>null),o="flights/",[l,p,s,i]=await Promise.all(["segments.csv","airports.csv","loadfactor.csv","routes/ytd.json"].map($=>n(o+$)));if(!l||!s)return;let f={"segments.csv":l,"airports.csv":p,"loadfactor.csv":s,"ytd.json":i,routes:{}},u=dt(f),m=Dt(u.seg,u.lf),g=await Promise.all(m.map($=>n(o+"routes/"+$+".csv")));m.forEach(($,b)=>{g[b]&&(f.routes[$]=g[b])}),Ot(r);let C=dt(f),I=await n("world-map.json");if(!I)return;let A=Pt(Nt(I),C);if(A.json===e.textContent)return;let O=document.createElement("div");O.innerHTML=A.wrap;let S=O.firstElementChild;if(!S)return;a.replaceWith(S),e.textContent=A.json,document.title=A.title;for(let[$,b]of[[\'meta[name="description"]\',A.desc],[\'meta[property="og:description"]\',A.desc],[\'meta[property="og:title"]\',A.title]]){let y=document.querySelector($);y&&y.setAttribute("content",b)}for(let $ of[vt,mt]){let b=document.createElement("script");b.textContent=$.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(b)}}catch(t){console.log("\\u822A\\u73ED\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",t)}})();})();\n';

// build/client_travel.txt
var client_travel_default = '(()=>{var _={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}};var ct={FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},dt={FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}};var _t=["ALL","TPE","KHH","TSA","RMQ"];var Gt=`<script>\n(function () {\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  function L(zh, en, ja, ko) { return EN ? en : JA ? ja : KO ? ko : zh; }\n  function f(x) { return x.toLocaleString("en-US"); }\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  var D = JSON.parse(document.getElementById("tv-data").textContent);\n  function bars(el, cur, prev, names) {\n    var rows = Object.keys(cur).map(function (k) { return [k, cur[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, +el.getAttribute("data-n"));\n    var top = rows.length ? rows[0][1] : 1;\n    el.innerHTML = rows.map(function (r) {\n      var p = prev && prev[r[0]], d = "", c = "";\n      if (p) { var x = (r[1] - p) / p * 100; d = (x > 0 ? "\\u25B2 " : x < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(x).toFixed(1) + "%"; c = x > 0 ? "up" : x < 0 ? "down" : ""; }\n      return \'<li><span class="nm">\' + (names[r[0]] || r[0]) + \'</span><span class="track"><span class="fill" style="width:\' + (r[1] / top * 100).toFixed(1) +\n        \'%"></span></span><span class="val">\' + f(r[1]) + \'<small class="\' + c + \'">\' + d + "</small></span></li>";\n    }).join("");\n  }\n  var sel = document.getElementById("ypick");\n  function show() {\n    var y = sel.value;\n    document.querySelectorAll("[data-set]").forEach(function (el) {\n      var k = el.getAttribute("data-set"); bars(el, D[k][y] || {}, D[k][y - 1], D.names);\n    });\n    document.querySelectorAll(".j-year").forEach(function (el) { el.textContent = y; });\n  }\n  var mp = document.getElementById("mpick");\n  if (mp) mp.addEventListener("change", function () {\n    document.querySelectorAll("[data-mpane]").forEach(function (p) { p.hidden = p.getAttribute("data-mpane") !== mp.value; });\n  });\n  sel.addEventListener("change", function () { show(); setYear(+sel.value); });\n\n  // \\u4E16\\u754C\\u5730\\u5716\\uFF1A\\u5404\\u570B\\u4F9D\\u4EBA\\u6578\\u4E0A\\u8272\\uFF0C\\u5E74\\u4EFD\\u53EF\\u4EE5\\u64AD\\u653E\n  var svg = document.getElementById("tm-map"), ov = svg.querySelector(".ov"), info = document.getElementById("tm-info");\n  var slider = document.getElementById("tm-slider"), playB = document.getElementById("tm-play"), yl = document.getElementById("tm-year");\n  var BINS = [1e6, 3e5, 1e5, 3e4, 1e4, 1];\n  var PAL = { "in": ["#1f3f66", "#2f5b8f", "#4e79a7", "#7fa3c8", "#aec7e0", "#d6e3f0"], out: ["#7a3a07", "#b0560f", "#e0761c", "#f28e2b", "#f7b778", "#fbdcbc"] };  // \\u6DFA\\u8272\\u5730\\u5716\\uFF1A\\u4EBA\\u8D8A\\u591A\\u8D8A\\u6DF1\\uFF1B\\u4F86\\u53F0\\u85CD\\u3001\\u51FA\\u570B\\u6A58\n  var M = { dir: "in", year: +slider.value, sel: null, timer: null };\n  var paths = {}; svg.querySelectorAll(".land .c").forEach(function (p) { paths[p.getAttribute("data-id")] = p; });\n  function color(v) { for (var i = 0; i < BINS.length; i++) if (v >= BINS[i]) return PAL[M.dir][i]; return null; }\n  function pc(now, before) {\n    if (!before) return "";\n    var x = (now - before) / before * 100;\n    return \'<b class="\' + (x > 0 ? "up" : x < 0 ? "down" : "") + \'">\' + (x > 0 ? "\\u25B2 " : x < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(x).toFixed(1) + "%</b>";\n  }\n  function paint() {\n    var cur = D[M.dir][M.year] || {}, u = WM.unit(svg);\n    slider.style.accentColor = "var(--" + M.dir + ")";\n    document.querySelectorAll(".tm-sw").forEach(function (e) { e.style.background = PAL[M.dir][+e.getAttribute("data-i")]; });\n    Object.keys(paths).forEach(function (k) { var p = paths[k]; p.style.fill = ""; p.classList.remove("has", "on"); p.removeAttribute("data-p"); });\n    ov.innerHTML = "";\n    Object.keys(cur).forEach(function (pl) {\n      var c = color(cur[pl]), iso = D.iso[pl], dot = D.dot[pl];\n      if (!c) return;\n      if (iso && paths[iso]) {\n        var p = paths[iso]; p.style.fill = c; p.classList.add("has"); p.setAttribute("data-p", pl);\n        if (pl === M.sel) p.classList.add("on");\n      }\n      if (dot) {\n        var e = WM.el("circle", { cx: dot[0], cy: dot[1], r: 6 * u, fill: c, "class": "tm-dot" + (pl === M.sel ? " on" : ""), "data-p": pl });\n        var t = WM.el("title", {}); t.textContent = (D.names[pl] || pl) + " " + f(cur[pl]); e.appendChild(t);\n        ov.appendChild(e);\n      }\n    });\n    var tot = D.tot[M.year] ? D.tot[M.year][M.dir === "in" ? 0 : 1] : 0;\n    yl.innerHTML = M.year + (tot ? "<small>" + (M.dir === "in" ? L("\\u4F86\\u53F0 ", "Visitors ", "\\u8A2A\\u53F0 ", "\\uBC29\\uBB38 ") : L("\\u51FA\\u570B ", "Trips abroad ", "\\u51FA\\u56FD ", "\\uCD9C\\uAD6D ")) + f(tot) + "</small>" : "");\n    profile();\n  }\n  function spark(pl) {\n    var ys = D.years, W = 500, H = 90, vals = ys.map(function (y) { return (D[M.dir][y] || {})[pl] || 0; });\n    var mx = Math.max.apply(null, vals) || 1, pts = vals.map(function (v, i) { return (i / (ys.length - 1) * W).toFixed(1) + "," + (H - 14 - v / mx * (H - 22)).toFixed(1); });\n    var i = ys.indexOf(M.year), cx = i / (ys.length - 1) * W, cy = H - 14 - vals[i] / mx * (H - 22);\n    return \'<svg viewBox="-6 0 \' + (W + 12) + " " + H + \'"><polyline class="ln \' + M.dir + \'" points="\' + pts.join(" ") + \'"/>\' +\n      \'<circle cx="\' + cx.toFixed(1) + \'" cy="\' + cy.toFixed(1) + \'" r="4" fill="var(--\' + M.dir + \')"/>\' +\n      \'<text class="ax" x="0" y="\' + (H - 1) + \'">\' + ys[0] + \'</text><text class="ax" x="\' + W + \'" y="\' + (H - 1) + \'" text-anchor="end">\' + ys[ys.length - 1] + "</text></svg>";\n  }\n  function profile() {\n    var cur = D[M.dir][M.year] || {};\n    if (!M.sel || !cur[M.sel]) {\n      info.innerHTML = \'<span class="muted">\' + L("\\u9EDE\\u570B\\u5BB6\\u770B\\u5B83\\u6B77\\u5E74\\u7684\\u4EBA\\u6578\\u3002", "Tap a country to see its numbers over the years.", "\\u56FD\\u3092\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u305D\\u306E\\u56FD\\u306E\\u5E74\\u3054\\u3068\\u306E\\u4EBA\\u6570\\u3092\\u8868\\u793A\\u3057\\u307E\\u3059\\u3002", "\\uAD6D\\uAC00\\uB97C \\uD0ED\\uD558\\uBA74 \\uC5F0\\uB3C4\\uBCC4 \\uC778\\uC6D0\\uC744 \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4.") + "</span>";\n      return;\n    }\n    var v = cur[M.sel], prev = (D[M.dir][M.year - 1] || {})[M.sel], pre = (D[M.dir][2019] || {})[M.sel];\n    var rank = Object.keys(cur).filter(function (k) { return cur[k] > v; }).length + 1;\n    var h = "<div><h3>" + (D.names[M.sel] || M.sel) + "</h3><div>" + M.year + L(" \\u5E74", ": ", "\\u5E74 ", "\\uB144 ") + (M.dir === "in" ? L("\\u4F86\\u53F0 ", "visitors to Taiwan ", "\\u8A2A\\u53F0 ", "\\uB300\\uB9CC \\uBC29\\uBB38 ") : L("\\u570B\\u4EBA\\u524D\\u5F80 ", "Taiwanese arrivals ", "\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A ", "\\uB300\\uB9CC\\uC778 \\uBC29\\uBB38 ")) +\n      "<b>" + f(v) + "</b>" + L(" \\u4EBA\\u6B21", "", " \\u4EBA", "\\uBA85") + L("\\u30FB\\u7B2C ", " \\xB7 rank ", "\\u30FB", " \\xB7 ") + rank + L(" \\u540D", "", " \\u4F4D", "\\uC704") + "</div><div class=\'muted\'>" +\n      (prev ? L("\\u6BD4\\u524D\\u4E00\\u5E74 ", "vs previous year ", "\\u524D\\u5E74\\u6BD4 ", "\\uC804\\uB144 \\uB300\\uBE44 ") + pc(v, prev) : "") + (pre && M.year > 2019 ? L("\\u30FB", " \\xB7 ", "\\u30FB", " \\xB7 ") + L("2019 \\u5E74\\u7684 ", "", "2019\\u5E74\\u306E ", "2019\\uB144 \\uB300\\uBE44 ") + "<b>" + (v / pre * 100).toFixed(0) + "%</b>" + L("", " of 2019", "", "") : "") +\n      "</div></div>" + spark(M.sel);\n    info.innerHTML = \'<div class="tm-prof">\' + h + "</div>";\n  }\n  function setYear(y) { M.year = y; slider.value = y; if (+sel.value !== y && sel.querySelector(\'option[value="\' + y + \'"]\')) { sel.value = y; show(); } paint(); }\n  slider.addEventListener("input", function () { stop(); setYear(+slider.value); });\n  function stop() { if (M.timer) { clearInterval(M.timer); M.timer = null; } playB.textContent = L("\\u25B6 \\u64AD\\u653E", "\\u25B6 Play", "\\u25B6 \\u518D\\u751F", "\\u25B6 \\uC7AC\\uC0DD"); }\n  playB.addEventListener("click", function () {\n    if (M.timer) { stop(); return; }\n    if (M.year >= +slider.max) setYear(+slider.min);\n    playB.textContent = L("\\u275A\\u275A \\u66AB\\u505C", "\\u275A\\u275A Pause", "\\u275A\\u275A \\u4E00\\u6642\\u505C\\u6B62", "\\u275A\\u275A \\uC77C\\uC2DC\\uC815\\uC9C0");\n    M.timer = setInterval(function () { if (M.year >= +slider.max) { stop(); return; } setYear(M.year + 1); }, 800);\n  });\n  svg.addEventListener("click", function (ev) {\n    var t = ev.target.closest("[data-p]"); M.sel = t && t.getAttribute("data-p") !== M.sel ? t.getAttribute("data-p") : null; paint();\n  });\n  document.querySelectorAll("[data-tmdir] button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      M.dir = b.getAttribute("data-k"); M.sel = null; paint();\n    });\n  });\n  svg.addEventListener("wmview", paint);\n  WM.init(svg);\n  show();\n})();\n<\\/script>`,zt=`<script>\n// \\u4E16\\u754C\\u5730\\u5716\\u5171\\u7528\\uFF1A\\u4E9E\\u6D32\\uFF0F\\u5168\\u7403\\u5207\\u63DB\\uFF0C\\u4EE5\\u53CA\\u300C\\u4E00\\u500B\\u87A2\\u5E55\\u50CF\\u7D20\\u7B49\\u65BC\\u5E7E\\u500B SVG \\u55AE\\u4F4D\\u300D\\uFF08\\u756B\\u7DDA\\u3001\\u5B57\\u7528\\uFF09\nwindow.WM = {\n  view: function (svg, v) {\n    svg.setAttribute("viewBox", svg.getAttribute("data-" + v));\n    svg.classList.toggle("world", v === "world");\n    svg.dispatchEvent(new Event("wmview"));\n  },\n  unit: function (svg) {\n    var vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();\n    return Math.max(vb.width / (r.width || 1), vb.height / (r.height || 1));\n  },\n  el: function (tag, attrs) {\n    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);\n    for (var k in attrs) e.setAttribute(k, attrs[k]);\n    return e;\n  },\n  init: function (svg) {\n    var box = svg.closest(".box");\n    var start = box.getBoundingClientRect().width >= 700 ? "world" : "asia";\n    box.querySelectorAll("[data-wmview] button").forEach(function (b) {\n      b.setAttribute("aria-pressed", b.getAttribute("data-k") === start);\n      b.addEventListener("click", function () {\n        b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        WM.view(svg, b.getAttribute("data-k"));\n      });\n    });\n    WM.view(svg, start);\n    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(function () { svg.dispatchEvent(new Event("wmview")); }, 150); });\n  }\n};\n<\\/script>`,Yt="158",Ut={asia:"327.8 86.4 177.8 179.0",world:"0 0 1000 386"},Vt={\\u4E0A\\u6D77\\u6D66\\u6771:"[421.7,135.4]",\\u4E0A\\u6D77\\u8679\\u6A4B:"[420.4,135.2]",\\u4E0B\\u5730\\u5CF6:"[430.9,154.8]",\\u4E9E\\u5E87:"[405.7,213.1]",\\u4ED9\\u53F0:"[474.8,113.8]",\\u4F0A\\u65AF\\u5766\\u5821:"[163.2,104.1]",\\u4F11\\u58EB\\u9813:"[818.5,139.0]",\\u4F50\\u8CC0:"[445.3,129.2]",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"[82.1,72.6]",\\u514B\\u62C9\\u514B:"[418.2,184.6]",\\u51FD\\u9928:"[474.5,102.6]",\\u5317\\u4E5D\\u5DDE:"[447.3,127.0]",\\u5317\\u4EAC:"[407.2,107.8]",\\u5357\\u4EAC:"[413.5,133.5]",\\u5409\\u9686\\u5761:"[365.9,223.0]",\\u540D\\u53E4\\u5C4B:"[463.4,123.9]",\\u58A8\\u723E\\u672C:"[485.7,347.7]",\\u591A\\u502B\\u591A:"[862.1,96.7]",\\u5927\\u5206:"[449.3,128.1]",\\u5927\\u90B1:"[440.7,120.7]",\\u5927\\u962A:"[459.0,125.2]",\\u5967\\u514B\\u862D:"[568.9,345.7]",\\u5B89\\u5927\\u7565:"[756.7,126.4]",\\u5BAE\\u5D0E:"[448.5,133.1]",\\u5BBF\\u9727:"[427.7,199.7]",\\u5BCC\\u570B\\u5CF6:"[372.2,200.1]",\\u5BE7\\u6CE2:"[420.7,139.4]",\\u5C0F\\u677E:"[462.3,119.2]",\\u5CA1\\u5C71:"[455.2,124.2]",\\u5CC7\\u91CC\\u5CF6:"[403.3,258.5]",\\u5CF4\\u6E2F:"[383.9,182.0]",\\u5DF4\\u9ECE:"[90.4,80.2]",\\u5E03\\u62C9\\u683C:"[122.9,76.9]",\\u5E03\\u91CC\\u65AF\\u672C:"[508.7,316.0]",\\u5E1B\\u7409:"[457.1,208.7]",\\u5EC8\\u9580:"[411.5,155.7]",\\u5EE3\\u5CF6:"[452.6,125.2]",\\u5EE3\\u5DDE:"[398.1,159.3]",\\u6155\\u5C3C\\u9ED1:"[116.1,82.3]",\\u6210\\u90FD\\u5929\\u5E9C:"[373.4,137.9]",\\u65B0\\u52A0\\u5761:"[372.2,227.3]",\\u65B0\\u6F5F:"[469.8,114.3]",\\u65ED\\u5DDD:"[479.0,96.7]",\\u666E\\u5409:"[356.4,206.5]",\\u66FC\\u8C37\\u5ECA\\u66FC:"[362.8,188.5]",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"[363.2,189.2]",\\u672D\\u5E4C:"[476.9,99.4]",\\u675C\\u62DC:"[237.1,153.5]",\\u676D\\u5DDE:"[417.9,138.2]",\\u6771\\u4EAC\\u6210\\u7530:"[473.3,121.1]",\\u6771\\u4EAC\\u7FBD\\u7530:"[471.6,121.8]",\\u677E\\u5C71:"[451.9,127.1]",\\u69AE\\u5E02:"[376.9,173.6]",\\u6A80\\u9999\\u5C71:"[644.7,165.7]",\\u6AB3\\u57CE:"[361.9,215.1]",\\u6B66\\u6F22:"[400.6,136.5]",\\u6C76\\u840A:"[402.6,216.2]",\\u6C96\\u7E69:"[437.9,150.6]",\\u6CB3\\u5167:"[377.3,166.0]",\\u6CD5\\u862D\\u514B\\u798F:"[107.1,77.0]",\\u6D1B\\u6749\\u78EF:"[754.4,126.7]",\\u6DF1\\u5733:"[399.5,161.6]",\\u6E05\\u5DDE:"[437.5,118.1]",\\u6E05\\u9081:"[358.2,173.5]",\\u6EAB\\u54E5\\u83EF:"[741.2,79.7]",\\u6FB3\\u9580:"[398.9,163.1]",\\u6FDF\\u5DDE:"[434.7,128.1]",\\u718A\\u672C:"[446.8,130.1]",\\u77F3\\u57A3\\u5CF6:"[428.5,156.2]",\\u795E\\u6236:"[458.9,124.6]",\\u798F\\u5CA1:"[445.7,127.8]",\\u798F\\u5CF6:"[473.4,116.6]",\\u798F\\u5DDE:"[415.7,151.4]",\\u79CB\\u7530:"[472.8,109.2]",\\u7C73\\u5B50:"[453.4,121.9]",\\u7C73\\u862D:"[107.6,90.6]",\\u7D10\\u7D04:"[878.4,106.0]",\\u7DAD\\u4E5F\\u7D0D:"[129.4,83.0]",\\u7F85\\u99AC:"[117.4,102.5]",\\u80E1\\u5FD7\\u660E\\u5E02:"[379.6,198.1]",\\u820A\\u91D1\\u5C71:"[743.4,115.4]",\\u829D\\u52A0\\u54E5:"[839.2,101.9]",\\u82B1\\u5377:"[475.4,109.8]",\\u82BD\\u838A\\u91D1\\u862D:"[386.7,194.5]",\\u8328\\u57CE:"[473.4,119.8]",\\u84EE\\u59DC:"[384.4,195.2]",\\u8584\\u8377\\u5CF6:"[427.1,201.9]",\\u897F\\u96C5\\u5716:"[743.6,85.0]",\\u9054\\u62C9\\u65AF:"[813.8,129.9]",\\u912D\\u5DDE:"[399.6,124.9]",\\u91CD\\u6176:"[379.6,139.8]",\\u91D1\\u908A:"[374.6,195.8]",\\u91DC\\u5C71:"[441.5,122.9]","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"[422.1,194.7]",\\u95DC\\u5CF6:"[485.6,189.9]",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"[96.6,70.0]",\\u963F\\u5E03\\u9054\\u6BD4:"[235.1,156.1]",\\u96C5\\u52A0\\u9054:"[379.6,250.4]",\\u96EA\\u68A8:"[503.3,336.2]",\\u9752\\u5CF6:"[416.9,119.3]",\\u9752\\u68EE:"[474.1,105.8]",\\u975C\\u5CA1:"[467.2,124.1]",\\u9996\\u723E\\u4EC1\\u5DDD:"[434.6,115.9]",\\u9996\\u723E\\u91D1\\u6D66:"[435.6,115.6]",\\u9999\\u6E2F:"[399.8,162.6]",\\u99AC\\u5C3C\\u62C9:"[419.5,186.7]",\\u9AD8\\u677E:"[455.6,125.9]",\\u9AD8\\u77E5:"[454.6,127.9]",\\u9CF3\\u51F0\\u57CE:"[772.2,128.3]",\\u9E7F\\u5152\\u5CF6:"[446.4,133.3]",\\u4EF0\\u5149:"[350.4,179.3]",\\u5929\\u6D25:"[409.3,110.7]",\\u700B\\u967D:"[426.3,103.0]",\\u5927\\u9023:"[420.9,111.2]",\\u9577\\u6C99:"[397.8,144.5]",\\u897F\\u5B89:"[385.4,125.2]",\\u6606\\u660E:"[369.3,154.0]",\\u5357\\u660C:"[405.3,142.4]",\\u5408\\u80A5:"[408.3,132.7]",\\u6FDF\\u5357:"[408.9,117.7]",\\u7159\\u53F0:"[419.4,115.2]",\\u6EAB\\u5DDE:"[419.0,145.3]",\\u6CC9\\u5DDE:"[412.8,154.9]",\\u7121\\u932B:"[417.9,134.3]",\\u63DA\\u5DDE:"[415.9,131.0]",\\u5357\\u5BE7:"[383.8,161.7]",\\u8CB4\\u967D:"[380.0,149.6]",\\u6D77\\u53E3:"[390.2,170.0]",\\u4E09\\u4E9E:"[387.3,175.0]",\\u54C8\\u723E\\u6FF1:"[434.0,90.7]",\\u77F3\\u5BB6\\u838A:"[401.9,113.3]",\\u592A\\u539F:"[396.2,115.0]",\\u862D\\u5DDE:"[371.2,118.8]",\\u5E38\\u5DDE:"[416.1,133.0]",\\u90A3\\u9738:"[437.9,150.6]",\\u5BAE\\u53E4\\u5CF6:"[431.4,155.0]",\\u5FB7\\u91CC:"[297.5,143.3]",\\u5B5F\\u8CB7:"[285.8,172.6]",\\u6D77\\u9632:"[379.8,167.2]",\\u66B9\\u7C92:"[371.7,190.1]",\\u585E\\u73ED:"[488.1,184.8]",\\u5BCC\\u5C71:"[464.4,118.4]",\\u6210\\u90FD\\u96D9\\u6D41:"[372.1,137.1]",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"[868.2,111.3]",\\u502B\\u6566:"[82.1,72.6]",\\u66FC\\u8C37:"[363.2,189.2]",\\u80E1\\u5FD7\\u660E:"[379.6,198.1]"},Xt={ALL:"[420.1,154.1]",TPE:"[420.1,154.1]",KHH:"[417.6,161.8]",TSA:"[421.0,154.1]",RMQ:"[418.4,156.6]"},$t={\\u65B0\\u52A0\\u5761:"[371.7,227.3]",\\u9999\\u6E2F:"[400.5,162.6]",\\u6FB3\\u9580:"[398.8,163.0]",\\u6E2F\\u6FB3:"[399.9,162.7]",\\u5E1B\\u7409:"[457.2,208.3]",\\u6C76\\u840A:"[401.9,217.6]"},xt={\\u65E5\\u672C:"392",\\u97D3\\u570B:"410",\\u4E2D\\u570B\\u5927\\u9678:"156",\\u8D8A\\u5357:"704",\\u6CF0\\u570B:"764",\\u99AC\\u4F86\\u897F\\u4E9E:"458",\\u83F2\\u5F8B\\u8CD3:"608",\\u5370\\u5C3C:"360",\\u5370\\u5EA6:"356",\\u5357\\u975E:"710",\\u7F8E\\u570B:"840",\\u52A0\\u62FF\\u5927:"124",\\u58A8\\u897F\\u54E5:"484",\\u963F\\u6839\\u5EF7:"032",\\u5DF4\\u897F:"076",\\u6FB3\\u6D32:"036",\\u7D10\\u897F\\u862D:"554",\\u6BD4\\u5229\\u6642:"056",\\u6CD5\\u570B:"250",\\u5FB7\\u570B:"276",\\u7FA9\\u5927\\u5229:"380",\\u8377\\u862D:"528",\\u82F1\\u570B:"826",\\u897F\\u73ED\\u7259:"724",\\u745E\\u5178:"752",\\u745E\\u58EB:"756",\\u5967\\u5730\\u5229:"040",\\u5E0C\\u81D8:"300",\\u4FC4\\u7F85\\u65AF:"643",\\u6C76\\u840A:"096",\\u67EC\\u57D4\\u5BE8:"116",\\u7DEC\\u7538:"104",\\u963F\\u806F:"784",\\u571F\\u8033\\u5176:"792",\\u65B0\\u52A0\\u5761:"702",\\u9999\\u6E2F:"344",\\u6FB3\\u9580:"446",\\u5E1B\\u7409:"585"},kt={\\u696D\\u52D9:"Business",\\u89C0\\u5149:"Leisure",\\u63A2\\u89AA:"Visiting relatives",\\u6703\\u8B70:"Conferences",\\u6C42\\u5B78:"Study",\\u5C55\\u89BD:"Exhibitions",\\u91AB\\u7642:"Medical",\\u5176\\u4ED6:"Other"},wt={\\u98DB\\u6A5F\\u6843\\u5712:["\\u6843\\u5712\\u6A5F\\u5834","Taoyuan Airport"],\\u98DB\\u6A5F\\u9AD8\\u96C4:["\\u9AD8\\u96C4\\u6A5F\\u5834","Kaohsiung Airport"],\\u98DB\\u6A5F\\u677E\\u5C71:["\\u677E\\u5C71\\u6A5F\\u5834","Songshan Airport"],\\u98DB\\u6A5F\\u81FA\\u4E2D:["\\u53F0\\u4E2D\\u6A5F\\u5834","Taichung Airport"],\\u8F2A\\u8239\\u5C0F\\u8A08:["\\u642D\\u8239","By sea"],\\u98DB\\u6A5F\\u5176\\u4ED6:["\\u5176\\u4ED6\\u6A5F\\u5834","Other airports"]},Zt={"HongKong. Macao":"Hong Kong & Macau","U.K.":"UK",USA:"USA",UAE:"UAE","S. Africa":"South Africa","Russian Federation":"Russia",Macao:"Macau"},Qt={\\u963F\\u62C9\\u4F2F\\u806F\\u5408\\u5927\\u516C\\u570B:"\\u963F\\u806F","\\u9999\\u6E2F.\\u6FB3\\u9580":"\\u6E2F\\u6FB3"},At=["#4e79a7","#f28e2b","#e15759","#76b7b2","#59a14f"],tn={AIRPORTS:{ALL:["\\u5168\\u90E8\\u6A5F\\u5834","All airports"],TPE:["\\u6843\\u5712","Taoyuan"],KHH:["\\u9AD8\\u96C4","Kaohsiung"],TSA:["\\u677E\\u5C71","Taipei Songshan"],RMQ:["\\u53F0\\u4E2D","Taichung"],HUN:["\\u82B1\\u84EE","Hualien"],TTT:["\\u53F0\\u6771","Taitung"],MZG:["\\u6F8E\\u6E56","Penghu"],TNN:["\\u53F0\\u5357","Tainan"],CYI:["\\u5609\\u7FA9","Chiayi"],CMJ:["\\u4E03\\u7F8E","Qimei"],WOT:["\\u671B\\u5B89","Wang-an"],KYD:["\\u862D\\u5DBC","Lanyu"],GNI:["\\u7DA0\\u5CF6","Green Island"],KNH:["\\u91D1\\u9580","Kinmen"],MFK:["\\u99AC\\u7956\\u5317\\u7AFF","Matsu Beigan"],PIF:["\\u5C4F\\u6771","Pingtung"],HSZ:["\\u65B0\\u7AF9","Hsinchu"],LZN:["\\u99AC\\u7956\\u5357\\u7AFF","Matsu Nangan"],HCN:["\\u6046\\u6625","Hengchun"]},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"Shanghai Pudong",\\u4E0A\\u6D77\\u8679\\u6A4B:"Shanghai Hongqiao",\\u4E0B\\u5730\\u5CF6:"Shimojishima",\\u4E9E\\u5E87:"Kota Kinabalu",\\u4ED9\\u53F0:"Sendai",\\u4F0A\\u65AF\\u5766\\u5821:"Istanbul",\\u4F11\\u58EB\\u9813:"Houston",\\u4F50\\u8CC0:"Saga",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"London Heathrow",\\u514B\\u62C9\\u514B:"Clark",\\u51FD\\u9928:"Hakodate",\\u5317\\u4E5D\\u5DDE:"Kitakyushu",\\u5317\\u4EAC:"Beijing",\\u5357\\u4EAC:"Nanjing",\\u5409\\u9686\\u5761:"Kuala Lumpur",\\u540D\\u53E4\\u5C4B:"Nagoya",\\u58A8\\u723E\\u672C:"Melbourne",\\u591A\\u502B\\u591A:"Toronto",\\u5927\\u5206:"Oita",\\u5927\\u90B1:"Daegu",\\u5927\\u962A:"Osaka",\\u5967\\u514B\\u862D:"Auckland",\\u5B89\\u5927\\u7565:"Ontario (California)",\\u5BAE\\u5D0E:"Miyazaki",\\u5BBF\\u9727:"Cebu",\\u5BCC\\u570B\\u5CF6:"Phu Quoc",\\u5BE7\\u6CE2:"Ningbo",\\u5C0F\\u677E:"Komatsu",\\u5CA1\\u5C71:"Okayama",\\u5CC7\\u91CC\\u5CF6:"Bali",\\u5CF4\\u6E2F:"Da Nang",\\u5DF4\\u9ECE:"Paris",\\u5E03\\u62C9\\u683C:"Prague",\\u5E03\\u91CC\\u65AF\\u672C:"Brisbane",\\u5E1B\\u7409:"Palau",\\u5EC8\\u9580:"Xiamen",\\u5EE3\\u5CF6:"Hiroshima",\\u5EE3\\u5DDE:"Guangzhou",\\u6155\\u5C3C\\u9ED1:"Munich",\\u6210\\u90FD\\u5929\\u5E9C:"Chengdu Tianfu",\\u65B0\\u52A0\\u5761:"Singapore",\\u65B0\\u6F5F:"Niigata",\\u65ED\\u5DDD:"Asahikawa",\\u666E\\u5409:"Phuket",\\u66FC\\u8C37\\u5ECA\\u66FC:"Bangkok Don Mueang",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"Bangkok Suvarnabhumi",\\u672D\\u5E4C:"Sapporo",\\u675C\\u62DC:"Dubai",\\u676D\\u5DDE:"Hangzhou",\\u6771\\u4EAC\\u6210\\u7530:"Tokyo Narita",\\u6771\\u4EAC\\u7FBD\\u7530:"Tokyo Haneda",\\u677E\\u5C71:"Matsuyama",\\u69AE\\u5E02:"Vinh",\\u6A80\\u9999\\u5C71:"Honolulu",\\u6AB3\\u57CE:"Penang",\\u6B66\\u6F22:"Wuhan",\\u6C76\\u840A:"Brunei",\\u6C96\\u7E69:"Okinawa",\\u6CB3\\u5167:"Hanoi",\\u6CD5\\u862D\\u514B\\u798F:"Frankfurt",\\u6D1B\\u6749\\u78EF:"Los Angeles",\\u6DF1\\u5733:"Shenzhen",\\u6E05\\u5DDE:"Cheongju",\\u6E05\\u9081:"Chiang Mai",\\u6EAB\\u54E5\\u83EF:"Vancouver",\\u6FB3\\u9580:"Macau",\\u6FDF\\u5DDE:"Jeju",\\u718A\\u672C:"Kumamoto",\\u77F3\\u57A3\\u5CF6:"Ishigaki",\\u795E\\u6236:"Kobe",\\u798F\\u5CA1:"Fukuoka",\\u798F\\u5CF6:"Fukushima",\\u798F\\u5DDE:"Fuzhou",\\u79CB\\u7530:"Akita",\\u7C73\\u5B50:"Yonago",\\u7C73\\u862D:"Milan",\\u7D10\\u7D04:"New York",\\u7DAD\\u4E5F\\u7D0D:"Vienna",\\u7F85\\u99AC:"Rome",\\u80E1\\u5FD7\\u660E\\u5E02:"Ho Chi Minh City",\\u820A\\u91D1\\u5C71:"San Francisco",\\u829D\\u52A0\\u54E5:"Chicago",\\u82B1\\u5377:"Hanamaki",\\u82BD\\u838A\\u91D1\\u862D:"Nha Trang (Cam Ranh)",\\u8328\\u57CE:"Ibaraki",\\u84EE\\u59DC:"Da Lat",\\u8584\\u8377\\u5CF6:"Bohol",\\u897F\\u96C5\\u5716:"Seattle",\\u9054\\u62C9\\u65AF:"Dallas",\\u912D\\u5DDE:"Zhengzhou",\\u91CD\\u6176:"Chongqing",\\u91D1\\u908A:"Phnom Penh",\\u91DC\\u5C71:"Busan","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"Boracay (Caticlan)",\\u95DC\\u5CF6:"Guam",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"Amsterdam",\\u963F\\u5E03\\u9054\\u6BD4:"Abu Dhabi",\\u96C5\\u52A0\\u9054:"Jakarta",\\u96EA\\u68A8:"Sydney",\\u9752\\u5CF6:"Qingdao",\\u9752\\u68EE:"Aomori",\\u975C\\u5CA1:"Shizuoka",\\u9996\\u723E\\u4EC1\\u5DDD:"Seoul Incheon",\\u9996\\u723E\\u91D1\\u6D66:"Seoul Gimpo",\\u9999\\u6E2F:"Hong Kong",\\u99AC\\u5C3C\\u62C9:"Manila",\\u9AD8\\u677E:"Takamatsu",\\u9AD8\\u77E5:"Kochi",\\u9CF3\\u51F0\\u57CE:"Phoenix",\\u9E7F\\u5152\\u5CF6:"Kagoshima",\\u4EF0\\u5149:"Yangon",\\u5929\\u6D25:"Tianjin",\\u700B\\u967D:"Shenyang",\\u5927\\u9023:"Dalian",\\u9577\\u6C99:"Changsha",\\u897F\\u5B89:"Xi\'an",\\u6606\\u660E:"Kunming",\\u5357\\u660C:"Nanchang",\\u5408\\u80A5:"Hefei",\\u6FDF\\u5357:"Jinan",\\u7159\\u53F0:"Yantai",\\u6EAB\\u5DDE:"Wenzhou",\\u6CC9\\u5DDE:"Quanzhou",\\u7121\\u932B:"Wuxi",\\u63DA\\u5DDE:"Yangzhou",\\u5357\\u5BE7:"Nanning",\\u8CB4\\u967D:"Guiyang",\\u6D77\\u53E3:"Haikou",\\u4E09\\u4E9E:"Sanya",\\u54C8\\u723E\\u6FF1:"Harbin",\\u77F3\\u5BB6\\u838A:"Shijiazhuang",\\u592A\\u539F:"Taiyuan",\\u862D\\u5DDE:"Lanzhou",\\u5E38\\u5DDE:"Changzhou",\\u90A3\\u9738:"Naha",\\u5BAE\\u53E4\\u5CF6:"Miyako",\\u5FB7\\u91CC:"Delhi",\\u5B5F\\u8CB7:"Mumbai",\\u80E1\\u5FD7\\u660E:"Ho Chi Minh City",\\u6D77\\u9632:"Hai Phong",\\u91D1\\u862D:"Cam Ranh",\\u66B9\\u7C92:"Siem Reap",\\u66FC\\u8C37:"Bangkok",\\u585E\\u73ED:"Saipan",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"Ontario (California)",\\u502B\\u6566:"London",\\u5BCC\\u5C71:"Toyama",\\u6210\\u90FD\\u96D9\\u6D41:"Chengdu Shuangliu",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"Washington Dulles"},AIRLINES:{\\u4E0A\\u6D77:"Shanghai Airlines",\\u4E2D\\u83EF:"China Airlines",\\u5168\\u4E9E\\u6D32:"AirAsia X",\\u5168\\u65E5\\u7A7A:"ANA",\\u5357\\u65B9:"China Southern",\\u53EF\\u4F9D:"Aero K",\\u53F0\\u7063\\u864E\\u822A:"Tigerair Taiwan",\\u5409\\u7965:"Juneyao Air",\\u56DB\\u5DDD:"Sichuan Airlines",\\u570B\\u6CF0:"Cathay Pacific",\\u570B\\u822A:"Air China",\\u571F\\u8033\\u5176:"Turkish Airlines",\\u5927\\u7063\\u5340:"Greater Bay Airlines",\\u5927\\u97D3:"Korean Air",\\u592A\\u967D\\u5BCC\\u570B:"Sun PhuQuoc Airways",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"Cebu Pacific",\\u5C71\\u6771:"Shandong Airlines",\\u5EC8\\u9580:"Xiamen Airlines",\\u5FB7\\u5A01:"T\'way Air",\\u6377\\u661F\\u65E5\\u672C:"Jetstar Japan",\\u65B0\\u52A0\\u5761:"Singapore Airlines",\\u65E5\\u672C:"Japan Airlines",\\u65E5\\u672C\\u8D8A\\u6D0B:"Japan Transocean Air",\\u6613\\u65AF\\u9054:"Eastar Jet",\\u661F\\u5B87:"STARLUX",\\u661F\\u6085:"StarFlyer",\\u6625\\u79CB:"Spring Airlines",\\u6771\\u65B9:"China Eastern",\\u6A02\\u6843:"Peach",\\u6C76\\u840A\\u7687\\u5BB6:"Royal Brunei",\\u6CF0\\u4E9E\\u6D32:"Thai AirAsia",\\u6CF0\\u570B:"Thai Airways",\\u6CF0\\u7345:"Thai Lion Air","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"T\'way Air",\\u6CF0\\u8D8A\\u6377:"Thai Vietjet",\\u6D77\\u5357:"Hainan Airlines",\\u6DF1\\u5733:"Shenzhen Airlines",\\u6FB3\\u9580:"Air Macau",\\u6FDF\\u5DDE:"Jeju Air",\\u771F\\u822A:"Jin Air",\\u7ACB\\u69AE:"UNI Air",\\u7D10\\u897F\\u862D:"Air New Zealand",\\u806F\\u5408:"United Airlines",\\u8377\\u862D\\u7687\\u5BB6:"KLM",\\u83EF\\u4FE1:"Mandarin Airlines",\\u83F2\\u4E9E\\u6D32:"Philippines AirAsia",\\u83F2\\u5F8B\\u8CD3:"Philippine Airlines",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"Royal Air Philippines",\\u8D8A\\u5357:"Vietnam Airlines",\\u8D8A\\u6377:"Vietjet",\\u8D8A\\u7AF9:"Bamboo Airways",\\u9054\\u7F8E:"Delta",\\u9177\\u822A:"Scoot",\\u91DC\\u5C71:"Air Busan",\\u9577\\u69AE:"EVA Air",\\u9577\\u9F8D:"Loong Air",\\u963F\\u63D0\\u54C8\\u5FB7:"Etihad",\\u963F\\u806F\\u914B:"Emirates",\\u97D3\\u4E9E:"Asiana",\\u9999\\u6E2F:"Hong Kong Airlines",\\u9999\\u6E2F\\u5FEB\\u904B:"HK Express",\\u99AC\\u4E9E\\u6D32:"AirAsia",\\u99AC\\u4F86\\u897F\\u4E9E:"Malaysia Airlines",\\u99AC\\u5370:"Batik Air Malaysia",\\u7DEC\\u7538:"Myanmar Airways",\\u9996\\u723E:"Air Seoul",\\u5370\\u5C3C\\u4E9E\\u6D32:"Indonesia AirAsia",\\u5929\\u6D25:"Tianjin Airlines",\\u5CC7\\u8FEA:"Batik Air",\\u7F8E\\u570B:"American Airlines",\\u52A0\\u62FF\\u5927:"Air Canada",\\u6CD5\\u570B:"Air France",\\u5FB7\\u570B\\u6F22\\u838E:"Lufthansa",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"Scoot",\\u5370\\u5EA6:"Air India",\\u4EE5\\u8272\\u5217:"El Al",\\u5361\\u9054:"Qatar Airways"}},G={AIRPORTS:{ALL:"\\u3059\\u3079\\u3066\\u306E\\u7A7A\\u6E2F",TPE:"\\u6843\\u5712",KHH:"\\u9AD8\\u96C4",TSA:"\\u53F0\\u5317\\u677E\\u5C71",RMQ:"\\u53F0\\u4E2D",HUN:"\\u82B1\\u84EE",TTT:"\\u53F0\\u6771",MZG:"\\u6F8E\\u6E56",TNN:"\\u53F0\\u5357",CYI:"\\u5609\\u7FA9",CMJ:"\\u4E03\\u7F8E",WOT:"\\u671B\\u5B89",KYD:"\\u862D\\u5DBC",GNI:"\\u7DD1\\u5CF6",KNH:"\\u91D1\\u9580",MFK:"\\u99AC\\u7956\\u5317\\u7AFF",PIF:"\\u5C4F\\u6771",HSZ:"\\u65B0\\u7AF9",LZN:"\\u99AC\\u7956\\u5357\\u7AFF",HCN:"\\u6052\\u6625"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\u4E0A\\u6D77\\u6D66\\u6771",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\u4E0A\\u6D77\\u8679\\u6A4B",\\u4E0B\\u5730\\u5CF6:"\\u4E0B\\u5730\\u5CF6",\\u4E9E\\u5E87:"\\u30B3\\u30BF\\u30AD\\u30CA\\u30D0\\u30EB",\\u4ED9\\u53F0:"\\u4ED9\\u53F0",\\u4F0A\\u65AF\\u5766\\u5821:"\\u30A4\\u30B9\\u30BF\\u30F3\\u30D6\\u30FC\\u30EB",\\u4F11\\u58EB\\u9813:"\\u30D2\\u30E5\\u30FC\\u30B9\\u30C8\\u30F3",\\u4F50\\u8CC0:"\\u4F50\\u8CC0",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\u30ED\\u30F3\\u30C9\\u30F3\\u30FB\\u30D2\\u30FC\\u30B9\\u30ED\\u30FC",\\u514B\\u62C9\\u514B:"\\u30AF\\u30E9\\u30FC\\u30AF",\\u51FD\\u9928:"\\u51FD\\u9928",\\u5317\\u4E5D\\u5DDE:"\\u5317\\u4E5D\\u5DDE",\\u5317\\u4EAC:"\\u5317\\u4EAC",\\u5357\\u4EAC:"\\u5357\\u4EAC",\\u5409\\u9686\\u5761:"\\u30AF\\u30A2\\u30E9\\u30EB\\u30F3\\u30D7\\u30FC\\u30EB",\\u540D\\u53E4\\u5C4B:"\\u540D\\u53E4\\u5C4B",\\u58A8\\u723E\\u672C:"\\u30E1\\u30EB\\u30DC\\u30EB\\u30F3",\\u591A\\u502B\\u591A:"\\u30C8\\u30ED\\u30F3\\u30C8",\\u5927\\u5206:"\\u5927\\u5206",\\u5927\\u90B1:"\\u5927\\u90B1",\\u5927\\u962A:"\\u5927\\u962A",\\u5967\\u514B\\u862D:"\\u30AA\\u30FC\\u30AF\\u30E9\\u30F3\\u30C9",\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u5BAE\\u5D0E:"\\u5BAE\\u5D0E",\\u5BBF\\u9727:"\\u30BB\\u30D6",\\u5BCC\\u570B\\u5CF6:"\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF",\\u5BCC\\u5C71:"\\u5BCC\\u5C71",\\u5BE7\\u6CE2:"\\u5BE7\\u6CE2",\\u5C0F\\u677E:"\\u5C0F\\u677E",\\u5CA1\\u5C71:"\\u5CA1\\u5C71",\\u5CC7\\u91CC\\u5CF6:"\\u30D0\\u30EA",\\u5CF4\\u6E2F:"\\u30C0\\u30CA\\u30F3",\\u5DF4\\u9ECE:"\\u30D1\\u30EA",\\u5E03\\u62C9\\u683C:"\\u30D7\\u30E9\\u30CF",\\u5E03\\u91CC\\u65AF\\u672C:"\\u30D6\\u30EA\\u30B9\\u30D9\\u30F3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5EC8\\u9580:"\\u53A6\\u9580",\\u5EE3\\u5CF6:"\\u5E83\\u5CF6",\\u5EE3\\u5DDE:"\\u5E83\\u5DDE",\\u6155\\u5C3C\\u9ED1:"\\u30DF\\u30E5\\u30F3\\u30D8\\u30F3",\\u6210\\u90FD\\u5929\\u5E9C:"\\u6210\\u90FD\\u5929\\u5E9C",\\u6210\\u90FD\\u96D9\\u6D41:"\\u6210\\u90FD\\u53CC\\u6D41",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65B0\\u6F5F:"\\u65B0\\u6F5F",\\u65ED\\u5DDD:"\\u65ED\\u5DDD",\\u666E\\u5409:"\\u30D7\\u30FC\\u30B1\\u30C3\\u30C8",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30C9\\u30F3\\u30E0\\u30A2\\u30F3",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30B9\\u30EF\\u30F3\\u30CA\\u30D7\\u30FC\\u30E0",\\u672D\\u5E4C:"\\u672D\\u5E4C",\\u675C\\u62DC:"\\u30C9\\u30D0\\u30A4",\\u676D\\u5DDE:"\\u676D\\u5DDE",\\u6771\\u4EAC\\u6210\\u7530:"\\u6771\\u4EAC\\u30FB\\u6210\\u7530",\\u6771\\u4EAC\\u7FBD\\u7530:"\\u6771\\u4EAC\\u30FB\\u7FBD\\u7530",\\u677E\\u5C71:"\\u677E\\u5C71\\uFF08\\u611B\\u5A9B\\uFF09",\\u69AE\\u5E02:"\\u30F4\\u30A3\\u30F3",\\u6A80\\u9999\\u5C71:"\\u30DB\\u30CE\\u30EB\\u30EB",\\u6AB3\\u57CE:"\\u30DA\\u30CA\\u30F3",\\u6B66\\u6F22:"\\u6B66\\u6F22",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6C96\\u7E69:"\\u6C96\\u7E04",\\u6CB3\\u5167:"\\u30CF\\u30CE\\u30A4",\\u6CD5\\u862D\\u514B\\u798F:"\\u30D5\\u30E9\\u30F3\\u30AF\\u30D5\\u30EB\\u30C8",\\u6D1B\\u6749\\u78EF:"\\u30ED\\u30B5\\u30F3\\u30BC\\u30EB\\u30B9",\\u6DF1\\u5733:"\\u6DF1\\u5733",\\u6E05\\u5DDE:"\\u6E05\\u5DDE",\\u6E05\\u9081:"\\u30C1\\u30A7\\u30F3\\u30DE\\u30A4",\\u6EAB\\u54E5\\u83EF:"\\u30D0\\u30F3\\u30AF\\u30FC\\u30D0\\u30FC",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u6FDF\\u5DDE:"\\u6E08\\u5DDE",\\u718A\\u672C:"\\u718A\\u672C",\\u77F3\\u57A3\\u5CF6:"\\u77F3\\u57A3\\u5CF6",\\u795E\\u6236:"\\u795E\\u6238",\\u798F\\u5CA1:"\\u798F\\u5CA1",\\u798F\\u5CF6:"\\u798F\\u5CF6",\\u798F\\u5DDE:"\\u798F\\u5DDE",\\u79CB\\u7530:"\\u79CB\\u7530",\\u7C73\\u5B50:"\\u7C73\\u5B50",\\u7C73\\u862D:"\\u30DF\\u30E9\\u30CE",\\u7D10\\u7D04:"\\u30CB\\u30E5\\u30FC\\u30E8\\u30FC\\u30AF",\\u7DAD\\u4E5F\\u7D0D:"\\u30A6\\u30A3\\u30FC\\u30F3",\\u7F85\\u99AC:"\\u30ED\\u30FC\\u30DE",\\u80E1\\u5FD7\\u660E\\u5E02:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u820A\\u91D1\\u5C71:"\\u30B5\\u30F3\\u30D5\\u30E9\\u30F3\\u30B7\\u30B9\\u30B3",\\u829D\\u52A0\\u54E5:"\\u30B7\\u30AB\\u30B4",\\u82B1\\u5377:"\\u82B1\\u5DFB",\\u82BD\\u838A\\u91D1\\u862D:"\\u30CB\\u30E3\\u30C1\\u30E3\\u30F3\\uFF08\\u30AB\\u30E0\\u30E9\\u30F3\\uFF09",\\u8328\\u57CE:"\\u8328\\u57CE",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\u30EF\\u30B7\\u30F3\\u30C8\\u30F3\\u30FB\\u30C0\\u30EC\\u30B9",\\u84EE\\u59DC:"\\u30C0\\u30E9\\u30C3\\u30C8\\uFF08\\u30EA\\u30A8\\u30F3\\u30AF\\u30AA\\u30F3\\uFF09",\\u8584\\u8377\\u5CF6:"\\u30DC\\u30DB\\u30FC\\u30EB",\\u897F\\u96C5\\u5716:"\\u30B7\\u30A2\\u30C8\\u30EB",\\u9054\\u62C9\\u65AF:"\\u30C0\\u30E9\\u30B9",\\u912D\\u5DDE:"\\u912D\\u5DDE",\\u91CD\\u6176:"\\u91CD\\u6176",\\u91D1\\u908A:"\\u30D7\\u30CE\\u30F3\\u30DA\\u30F3",\\u91DC\\u5C71:"\\u91DC\\u5C71","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\u30DC\\u30E9\\u30AB\\u30A4\\uFF08\\u30AB\\u30C6\\u30A3\\u30AF\\u30E9\\u30F3\\uFF09",\\u95DC\\u5CF6:"\\u30B0\\u30A2\\u30E0",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\u30A2\\u30E0\\u30B9\\u30C6\\u30EB\\u30C0\\u30E0",\\u963F\\u5E03\\u9054\\u6BD4:"\\u30A2\\u30D6\\u30C0\\u30D3",\\u96C5\\u52A0\\u9054:"\\u30B8\\u30E3\\u30AB\\u30EB\\u30BF",\\u96EA\\u68A8:"\\u30B7\\u30C9\\u30CB\\u30FC",\\u9752\\u5CF6:"\\u9752\\u5CF6",\\u9752\\u68EE:"\\u9752\\u68EE",\\u975C\\u5CA1:"\\u9759\\u5CA1",\\u9996\\u723E\\u4EC1\\u5DDD:"\\u30BD\\u30A6\\u30EB\\u30FB\\u4EC1\\u5DDD",\\u9996\\u723E\\u91D1\\u6D66:"\\u30BD\\u30A6\\u30EB\\u30FB\\u91D1\\u6D66",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u99AC\\u5C3C\\u62C9:"\\u30DE\\u30CB\\u30E9",\\u9AD8\\u677E:"\\u9AD8\\u677E",\\u9AD8\\u77E5:"\\u9AD8\\u77E5",\\u9CF3\\u51F0\\u57CE:"\\u30D5\\u30A7\\u30CB\\u30C3\\u30AF\\u30B9",\\u9E7F\\u5152\\u5CF6:"\\u9E7F\\u5150\\u5CF6",\\u4EF0\\u5149:"\\u30E4\\u30F3\\u30B4\\u30F3",\\u5929\\u6D25:"\\u5929\\u6D25",\\u700B\\u967D:"\\u700B\\u967D",\\u5927\\u9023:"\\u5927\\u9023",\\u9577\\u6C99:"\\u9577\\u6C99",\\u897F\\u5B89:"\\u897F\\u5B89",\\u6606\\u660E:"\\u6606\\u660E",\\u5357\\u660C:"\\u5357\\u660C",\\u5408\\u80A5:"\\u5408\\u80A5",\\u6FDF\\u5357:"\\u6E08\\u5357",\\u7159\\u53F0:"\\u7159\\u53F0",\\u6EAB\\u5DDE:"\\u6E29\\u5DDE",\\u6CC9\\u5DDE:"\\u6CC9\\u5DDE",\\u7121\\u932B:"\\u7121\\u932B",\\u63DA\\u5DDE:"\\u63DA\\u5DDE",\\u5357\\u5BE7:"\\u5357\\u5BE7",\\u8CB4\\u967D:"\\u8CB4\\u967D",\\u6D77\\u53E3:"\\u6D77\\u53E3",\\u4E09\\u4E9E:"\\u4E09\\u4E9C",\\u54C8\\u723E\\u6FF1:"\\u30CF\\u30EB\\u30D3\\u30F3",\\u77F3\\u5BB6\\u838A:"\\u77F3\\u5BB6\\u8358",\\u592A\\u539F:"\\u592A\\u539F",\\u862D\\u5DDE:"\\u862D\\u5DDE",\\u5E38\\u5DDE:"\\u5E38\\u5DDE",\\u90A3\\u9738:"\\u90A3\\u8987",\\u5BAE\\u53E4\\u5CF6:"\\u5BAE\\u53E4\\u5CF6",\\u5FB7\\u91CC:"\\u30C7\\u30EA\\u30FC",\\u5B5F\\u8CB7:"\\u30E0\\u30F3\\u30D0\\u30A4",\\u80E1\\u5FD7\\u660E:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u6D77\\u9632:"\\u30CF\\u30A4\\u30D5\\u30A9\\u30F3",\\u91D1\\u862D:"\\u30AB\\u30E0\\u30E9\\u30F3",\\u66B9\\u7C92:"\\u30B7\\u30A7\\u30E0\\u30EA\\u30A2\\u30C3\\u30D7",\\u66FC\\u8C37:"\\u30D0\\u30F3\\u30B3\\u30AF",\\u585E\\u73ED:"\\u30B5\\u30A4\\u30D1\\u30F3",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u502B\\u6566:"\\u30ED\\u30F3\\u30C9\\u30F3"},AIRLINES:{\\u4E0A\\u6D77:"\\u4E0A\\u6D77\\u822A\\u7A7A",\\u4E2D\\u83EF:"\\u30C1\\u30E3\\u30A4\\u30CA\\u30A8\\u30A2\\u30E9\\u30A4\\u30F3",\\u5168\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2X",\\u5168\\u65E5\\u7A7A:"\\u5168\\u65E5\\u7A7A\\uFF08ANA\\uFF09",\\u5357\\u65B9:"\\u4E2D\\u56FD\\u5357\\u65B9\\u822A\\u7A7A",\\u53EF\\u4F9D:"\\u30A8\\u30A2\\u30EDK",\\u53F0\\u7063\\u864E\\u822A:"\\u30BF\\u30A4\\u30AC\\u30FC\\u30A8\\u30A2\\u53F0\\u6E7E",\\u5409\\u7965:"\\u5409\\u7965\\u822A\\u7A7A",\\u56DB\\u5DDD:"\\u56DB\\u5DDD\\u822A\\u7A7A",\\u570B\\u6CF0:"\\u30AD\\u30E3\\u30BB\\u30A4\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u570B\\u822A:"\\u4E2D\\u56FD\\u56FD\\u969B\\u822A\\u7A7A",\\u571F\\u8033\\u5176:"\\u30BF\\u30FC\\u30AD\\u30C3\\u30B7\\u30E5 \\u30A8\\u30A2\\u30E9\\u30A4\\u30F3\\u30BA",\\u5927\\u7063\\u5340:"\\u30B0\\u30EC\\u30FC\\u30BF\\u30FC\\u30D9\\u30A4\\u822A\\u7A7A",\\u5927\\u97D3:"\\u5927\\u97D3\\u822A\\u7A7A",\\u592A\\u967D\\u5BCC\\u570B:"\\u30B5\\u30F3\\u30FB\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\u30BB\\u30D6\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5C71\\u6771:"\\u5C71\\u6771\\u822A\\u7A7A",\\u5EC8\\u9580:"\\u53A6\\u9580\\u822A\\u7A7A",\\u5FB7\\u5A01:"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6377\\u661F\\u65E5\\u672C:"\\u30B8\\u30A7\\u30C3\\u30C8\\u30B9\\u30BF\\u30FC\\u30FB\\u30B8\\u30E3\\u30D1\\u30F3",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB\\u822A\\u7A7A",\\u65E5\\u672C:"\\u65E5\\u672C\\u822A\\u7A7A\\uFF08JAL\\uFF09",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\u65E5\\u672C\\u30C8\\u30E9\\u30F3\\u30B9\\u30AA\\u30FC\\u30B7\\u30E3\\u30F3\\u822A\\u7A7A",\\u6613\\u65AF\\u9054:"\\u30A4\\u30FC\\u30B9\\u30BF\\u30FC\\u822A\\u7A7A",\\u661F\\u5B87:"\\u30B9\\u30BF\\u30FC\\u30E9\\u30C3\\u30AF\\u30B9\\u822A\\u7A7A",\\u661F\\u6085:"\\u30B9\\u30BF\\u30FC\\u30D5\\u30E9\\u30A4\\u30E4\\u30FC",\\u6625\\u79CB:"\\u6625\\u79CB\\u822A\\u7A7A",\\u6771\\u65B9:"\\u4E2D\\u56FD\\u6771\\u65B9\\u822A\\u7A7A",\\u6A02\\u6843:"\\u30D4\\u30FC\\u30C1",\\u6C76\\u840A\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30D6\\u30EB\\u30CD\\u30A4\\u822A\\u7A7A",\\u6CF0\\u4E9E\\u6D32:"\\u30BF\\u30A4\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u6CF0\\u570B:"\\u30BF\\u30A4\\u56FD\\u969B\\u822A\\u7A7A",\\u6CF0\\u7345:"\\u30BF\\u30A4\\u30FB\\u30E9\\u30A4\\u30AA\\u30F3\\u30FB\\u30A8\\u30A2","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6CF0\\u8D8A\\u6377:"\\u30BF\\u30A4\\u30FB\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u6D77\\u5357:"\\u6D77\\u5357\\u822A\\u7A7A",\\u6DF1\\u5733:"\\u6DF1\\u5733\\u822A\\u7A7A",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA\\u822A\\u7A7A",\\u6FDF\\u5DDE:"\\u30C1\\u30A7\\u30B8\\u30E5\\u822A\\u7A7A",\\u771F\\u822A:"\\u30B8\\u30F3\\u30A8\\u30A2\\u30FC",\\u7ACB\\u69AE:"\\u30E6\\u30CB\\u30FC\\u822A\\u7A7A",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9\\u822A\\u7A7A",\\u806F\\u5408:"\\u30E6\\u30CA\\u30A4\\u30C6\\u30C3\\u30C9\\u822A\\u7A7A",\\u8377\\u862D\\u7687\\u5BB6:"KLM\\u30AA\\u30E9\\u30F3\\u30C0\\u822A\\u7A7A",\\u83EF\\u4FE1:"\\u30DE\\u30F3\\u30C0\\u30EA\\u30F3\\u822A\\u7A7A",\\u83F2\\u4E9E\\u6D32:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u822A\\u7A7A",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30A8\\u30A2\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0\\u822A\\u7A7A",\\u8D8A\\u6377:"\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u8D8A\\u7AF9:"\\u30D0\\u30F3\\u30D6\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9054\\u7F8E:"\\u30C7\\u30EB\\u30BF\\u822A\\u7A7A",\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u91DC\\u5C71:"\\u30A8\\u30A2\\u30D7\\u30B5\\u30F3",\\u9577\\u69AE:"\\u30A8\\u30D0\\u30FC\\u822A\\u7A7A",\\u9577\\u9F8D:"\\u9577\\u7ADC\\u822A\\u7A7A",\\u963F\\u63D0\\u54C8\\u5FB7:"\\u30A8\\u30C6\\u30A3\\u30CF\\u30C9\\u822A\\u7A7A",\\u963F\\u806F\\u914B:"\\u30A8\\u30DF\\u30EC\\u30FC\\u30C4\\u822A\\u7A7A",\\u97D3\\u4E9E:"\\u30A2\\u30B7\\u30A2\\u30CA\\u822A\\u7A7A",\\u9999\\u6E2F:"\\u9999\\u6E2F\\u822A\\u7A7A",\\u9999\\u6E2F\\u5FEB\\u904B:"\\u9999\\u6E2F\\u30A8\\u30AF\\u30B9\\u30D7\\u30EC\\u30B9",\\u99AC\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2\\u822A\\u7A7A",\\u99AC\\u5370:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2\\u30FB\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9996\\u723E:"\\u30A8\\u30A2\\u30BD\\u30A6\\u30EB",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u5929\\u6D25:"\\u5929\\u6D25\\u822A\\u7A7A",\\u5CC7\\u8FEA:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2",\\u7F8E\\u570B:"\\u30A2\\u30E1\\u30EA\\u30AB\\u30F3\\u822A\\u7A7A",\\u52A0\\u62FF\\u5927:"\\u30A8\\u30A2\\u30FB\\u30AB\\u30CA\\u30C0",\\u6CD5\\u570B:"\\u30A8\\u30FC\\u30EB\\u30D5\\u30E9\\u30F3\\u30B9\\u822A\\u7A7A",\\u5FB7\\u570B\\u6F22\\u838E:"\\u30EB\\u30D5\\u30C8\\u30CF\\u30F3\\u30B6 \\u30C9\\u30A4\\u30C4\\u822A\\u7A7A",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u5370\\u5EA6:"\\u30A8\\u30A2\\u30FB\\u30A4\\u30F3\\u30C7\\u30A3\\u30A2",\\u4EE5\\u8272\\u5217:"\\u30A8\\u30EB\\u30FB\\u30A2\\u30EB\\u822A\\u7A7A",\\u5361\\u9054:"\\u30AB\\u30BF\\u30FC\\u30EB\\u822A\\u7A7A"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\u4E2D\\u56FD\\u5927\\u9678",\\u4E2D\\u6771:"\\u4E2D\\u6771",\\u4FC4\\u7F85\\u65AF:"\\u30ED\\u30B7\\u30A2",\\u52A0\\u62FF\\u5927:"\\u30AB\\u30CA\\u30C0",\\u5357\\u975E:"\\u5357\\u30A2\\u30D5\\u30EA\\u30AB",\\u5370\\u5C3C:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2",\\u5370\\u5EA6:"\\u30A4\\u30F3\\u30C9",\\u571F\\u8033\\u5176:"\\u30C8\\u30EB\\u30B3",\\u58A8\\u897F\\u54E5:"\\u30E1\\u30AD\\u30B7\\u30B3",\\u5967\\u5730\\u5229:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30EA\\u30A2",\\u5DF4\\u897F:"\\u30D6\\u30E9\\u30B8\\u30EB",\\u5E0C\\u81D8:"\\u30AE\\u30EA\\u30B7\\u30E3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5FB7\\u570B:"\\u30C9\\u30A4\\u30C4",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65E5\\u672C:"\\u65E5\\u672C",\\u67EC\\u57D4\\u5BE8:"\\u30AB\\u30F3\\u30DC\\u30B8\\u30A2",\\u6BD4\\u5229\\u6642:"\\u30D9\\u30EB\\u30AE\\u30FC",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6CD5\\u570B:"\\u30D5\\u30E9\\u30F3\\u30B9",\\u6CF0\\u570B:"\\u30BF\\u30A4",\\u6FB3\\u6D32:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30E9\\u30EA\\u30A2",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u745E\\u5178:"\\u30B9\\u30A6\\u30A7\\u30FC\\u30C7\\u30F3",\\u745E\\u58EB:"\\u30B9\\u30A4\\u30B9",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC",\\u7F8E\\u570B:"\\u7C73\\u56FD",\\u7FA9\\u5927\\u5229:"\\u30A4\\u30BF\\u30EA\\u30A2",\\u82F1\\u570B:"\\u82F1\\u56FD",\\u8377\\u862D:"\\u30AA\\u30E9\\u30F3\\u30C0",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u897F\\u73ED\\u7259:"\\u30B9\\u30DA\\u30A4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0",\\u963F\\u806F:"\\u30A2\\u30E9\\u30D6\\u9996\\u9577\\u56FD\\u9023\\u90A6",\\u963F\\u6839\\u5EF7:"\\u30A2\\u30EB\\u30BC\\u30F3\\u30C1\\u30F3",\\u97D3\\u570B:"\\u97D3\\u56FD",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u6E2F\\u6FB3:"\\u9999\\u6E2F\\u30FB\\u30DE\\u30AB\\u30AA",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2"},PURPOSE:{\\u696D\\u52D9:"\\u30D3\\u30B8\\u30CD\\u30B9",\\u89C0\\u5149:"\\u89B3\\u5149",\\u63A2\\u89AA:"\\u89AA\\u65CF\\u8A2A\\u554F",\\u6703\\u8B70:"\\u4F1A\\u8B70",\\u6C42\\u5B78:"\\u7559\\u5B66",\\u5C55\\u89BD:"\\u5C55\\u793A\\u4F1A",\\u91AB\\u7642:"\\u533B\\u7642",\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\u6843\\u5712\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\u9AD8\\u96C4\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u677E\\u5C71:"\\u677E\\u5C71\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\u53F0\\u4E2D\\u7A7A\\u6E2F",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\u8239\\u8236",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6\\u306E\\u7A7A\\u6E2F"}},z={AIRPORTS:{ALL:"\\uC804\\uCCB4 \\uACF5\\uD56D",TPE:"\\uD0C0\\uC624\\uC704\\uC548",KHH:"\\uAC00\\uC624\\uC29D",TSA:"\\uD0C0\\uC774\\uBCA0\\uC774 \\uC479\\uC0B0",RMQ:"\\uD0C0\\uC774\\uC911",HUN:"\\uD654\\uB844",TTT:"\\uD0C0\\uC774\\uB465",MZG:"\\uD391\\uD6C4",TNN:"\\uD0C0\\uC774\\uB09C",CYI:"\\uC790\\uC774",CMJ:"\\uCE58\\uBA54\\uC774",WOT:"\\uC655\\uC548",KYD:"\\uB780\\uC704",GNI:"\\uB93C\\uB2E4\\uC624",KNH:"\\uC9C4\\uBA3C",MFK:"\\uB9C8\\uCB48 \\uBCA0\\uC774\\uAC04",PIF:"\\uD551\\uB465",HSZ:"\\uC2E0\\uC8FC",LZN:"\\uB9C8\\uCB48 \\uB09C\\uAC04",HCN:"\\uD5DD\\uCD98"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\uC0C1\\uD558\\uC774 \\uD478\\uB465",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\uC0C1\\uD558\\uC774 \\uD6D9\\uCC28\\uC624",\\u4E0B\\u5730\\u5CF6:"\\uC2DC\\uBAA8\\uC9C0\\uC2DC\\uB9C8",\\u4E9E\\u5E87:"\\uCF54\\uD0C0\\uD0A4\\uB098\\uBC1C\\uB8E8",\\u4ED9\\u53F0:"\\uC13C\\uB2E4\\uC774",\\u4F0A\\u65AF\\u5766\\u5821:"\\uC774\\uC2A4\\uD0C4\\uBD88",\\u4F11\\u58EB\\u9813:"\\uD734\\uC2A4\\uD134",\\u4F50\\u8CC0:"\\uC0AC\\uAC00",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\uB7F0\\uB358 \\uD788\\uC2A4\\uB85C",\\u514B\\u62C9\\u514B:"\\uD074\\uB77C\\uD06C",\\u51FD\\u9928:"\\uD558\\uCF54\\uB2E4\\uD14C",\\u5317\\u4E5D\\u5DDE:"\\uAE30\\uD0C0\\uD050\\uC288",\\u5317\\u4EAC:"\\uBCA0\\uC774\\uC9D5",\\u5357\\u4EAC:"\\uB09C\\uC9D5",\\u5409\\u9686\\u5761:"\\uCFE0\\uC54C\\uB77C\\uB8F8\\uD478\\uB974",\\u540D\\u53E4\\u5C4B:"\\uB098\\uACE0\\uC57C",\\u58A8\\u723E\\u672C:"\\uBA5C\\uBC84\\uB978",\\u591A\\u502B\\u591A:"\\uD1A0\\uB860\\uD1A0",\\u5927\\u5206:"\\uC624\\uC774\\uD0C0",\\u5927\\u90B1:"\\uB300\\uAD6C",\\u5927\\u962A:"\\uC624\\uC0AC\\uCE74",\\u5967\\u514B\\u862D:"\\uC624\\uD074\\uB79C\\uB4DC",\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u5BAE\\u5D0E:"\\uBBF8\\uC57C\\uC790\\uD0A4",\\u5BBF\\u9727:"\\uC138\\uBD80",\\u5BCC\\u570B\\u5CF6:"\\uD478\\uAFB8\\uC625",\\u5BCC\\u5C71:"\\uB3C4\\uC57C\\uB9C8",\\u5BE7\\u6CE2:"\\uB2DD\\uBCF4",\\u5C0F\\u677E:"\\uACE0\\uB9C8\\uC4F0",\\u5CA1\\u5C71:"\\uC624\\uCE74\\uC57C\\uB9C8",\\u5CC7\\u91CC\\u5CF6:"\\uBC1C\\uB9AC",\\u5CF4\\u6E2F:"\\uB2E4\\uB0AD",\\u5DF4\\u9ECE:"\\uD30C\\uB9AC",\\u5E03\\u62C9\\u683C:"\\uD504\\uB77C\\uD558",\\u5E03\\u91CC\\u65AF\\u672C:"\\uBE0C\\uB9AC\\uC988\\uBC88",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5EC8\\u9580:"\\uC0E4\\uBA3C",\\u5EE3\\u5CF6:"\\uD788\\uB85C\\uC2DC\\uB9C8",\\u5EE3\\u5DDE:"\\uAD11\\uC800\\uC6B0",\\u6155\\u5C3C\\u9ED1:"\\uBB8C\\uD5E8",\\u6210\\u90FD\\u5929\\u5E9C:"\\uCCAD\\uB450 \\uD188\\uD478",\\u6210\\u90FD\\u96D9\\u6D41:"\\uCCAD\\uB450 \\uC1BD\\uB958",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65B0\\u6F5F:"\\uB2C8\\uAC00\\uD0C0",\\u65ED\\u5DDD:"\\uC544\\uC0AC\\uD788\\uCE74\\uC640",\\u666E\\u5409:"\\uD478\\uAEEB",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\uBC29\\uCF55 \\uB3C8\\uBBC0\\uC559",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\uBC29\\uCF55 \\uC218\\uC644\\uB098\\uD488",\\u672D\\u5E4C:"\\uC0BF\\uD3EC\\uB85C",\\u675C\\u62DC:"\\uB450\\uBC14\\uC774",\\u676D\\u5DDE:"\\uD56D\\uC800\\uC6B0",\\u6771\\u4EAC\\u6210\\u7530:"\\uB3C4\\uCFC4 \\uB098\\uB9AC\\uD0C0",\\u6771\\u4EAC\\u7FBD\\u7530:"\\uB3C4\\uCFC4 \\uD558\\uB124\\uB2E4",\\u677E\\u5C71:"\\uB9C8\\uC4F0\\uC57C\\uB9C8(\\uC5D0\\uD788\\uBA54)",\\u69AE\\u5E02:"\\uBE48",\\u6A80\\u9999\\u5C71:"\\uD638\\uB180\\uB8F0\\uB8E8",\\u6AB3\\u57CE:"\\uD398\\uB0AD",\\u6B66\\u6F22:"\\uC6B0\\uD55C",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6C96\\u7E69:"\\uC624\\uD0A4\\uB098\\uC640",\\u6CB3\\u5167:"\\uD558\\uB178\\uC774",\\u6CD5\\u862D\\u514B\\u798F:"\\uD504\\uB791\\uD06C\\uD478\\uB974\\uD2B8",\\u6D1B\\u6749\\u78EF:"\\uB85C\\uC2A4\\uC564\\uC824\\uB808\\uC2A4",\\u6DF1\\u5733:"\\uC120\\uC804",\\u6E05\\u5DDE:"\\uCCAD\\uC8FC",\\u6E05\\u9081:"\\uCE58\\uC559\\uB9C8\\uC774",\\u6EAB\\u54E5\\u83EF:"\\uBC34\\uCFE0\\uBC84",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC",\\u718A\\u672C:"\\uAD6C\\uB9C8\\uBAA8\\uD1A0",\\u77F3\\u57A3\\u5CF6:"\\uC774\\uC2DC\\uAC00\\uD0A4\\uC9C0\\uB9C8",\\u795E\\u6236:"\\uACE0\\uBCA0",\\u798F\\u5CA1:"\\uD6C4\\uCFE0\\uC624\\uCE74",\\u798F\\u5CF6:"\\uD6C4\\uCFE0\\uC2DC\\uB9C8",\\u798F\\u5DDE:"\\uD478\\uC800\\uC6B0",\\u79CB\\u7530:"\\uC544\\uD0A4\\uD0C0",\\u7C73\\u5B50:"\\uC694\\uB098\\uACE0",\\u7C73\\u862D:"\\uBC00\\uB77C\\uB178",\\u7D10\\u7D04:"\\uB274\\uC695",\\u7DAD\\u4E5F\\u7D0D:"\\uBE48(\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544)",\\u7F85\\u99AC:"\\uB85C\\uB9C8",\\u80E1\\u5FD7\\u660E\\u5E02:"\\uD638\\uCC0C\\uBBFC",\\u820A\\u91D1\\u5C71:"\\uC0CC\\uD504\\uB780\\uC2DC\\uC2A4\\uCF54",\\u829D\\u52A0\\u54E5:"\\uC2DC\\uCE74\\uACE0",\\u82B1\\u5377:"\\uD558\\uB098\\uB9C8\\uD0A4",\\u82BD\\u838A\\u91D1\\u862D:"\\uB098\\uD2B8\\uB791(\\uAE5C\\uB780)",\\u8328\\u57CE:"\\uC774\\uBC14\\uB77C\\uD0A4",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\uC6CC\\uC2F1\\uD134 \\uB35C\\uB808\\uC2A4",\\u84EE\\u59DC:"\\uB2EC\\uB78F(\\uB9AC\\uC5D4\\uD06C\\uC5C9)",\\u8584\\u8377\\u5CF6:"\\uBCF4\\uD640",\\u897F\\u96C5\\u5716:"\\uC2DC\\uC560\\uD2C0",\\u9054\\u62C9\\u65AF:"\\uB308\\uB7EC\\uC2A4",\\u912D\\u5DDE:"\\uC815\\uC800\\uC6B0",\\u91CD\\u6176:"\\uCDA9\\uCE6D",\\u91D1\\u908A:"\\uD504\\uB188\\uD39C",\\u91DC\\u5C71:"\\uBD80\\uC0B0","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\uBCF4\\uB77C\\uCE74\\uC774(\\uCE74\\uD2F0\\uD074\\uB780)",\\u95DC\\u5CF6:"\\uAD0C",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\uC554\\uC2A4\\uD14C\\uB974\\uB2F4",\\u963F\\u5E03\\u9054\\u6BD4:"\\uC544\\uBD80\\uB2E4\\uBE44",\\u96C5\\u52A0\\u9054:"\\uC790\\uCE74\\uB974\\uD0C0",\\u96EA\\u68A8:"\\uC2DC\\uB4DC\\uB2C8",\\u9752\\u5CF6:"\\uCE6D\\uB2E4\\uC624",\\u9752\\u68EE:"\\uC544\\uC624\\uBAA8\\uB9AC",\\u975C\\u5CA1:"\\uC2DC\\uC988\\uC624\\uCE74",\\u9996\\u723E\\u4EC1\\u5DDD:"\\uC11C\\uC6B8 \\uC778\\uCC9C",\\u9996\\u723E\\u91D1\\u6D66:"\\uC11C\\uC6B8 \\uAE40\\uD3EC",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u99AC\\u5C3C\\u62C9:"\\uB9C8\\uB2D0\\uB77C",\\u9AD8\\u677E:"\\uB2E4\\uCE74\\uB9C8\\uC4F0",\\u9AD8\\u77E5:"\\uACE0\\uCE58",\\u9CF3\\u51F0\\u57CE:"\\uD53C\\uB2C9\\uC2A4",\\u9E7F\\u5152\\u5CF6:"\\uAC00\\uACE0\\uC2DC\\uB9C8",\\u4EF0\\u5149:"\\uC591\\uACE4",\\u5929\\u6D25:"\\uD188\\uC9C4",\\u700B\\u967D:"\\uC120\\uC591",\\u5927\\u9023:"\\uB2E4\\uB844",\\u9577\\u6C99:"\\uCC3D\\uC0AC",\\u897F\\u5B89:"\\uC2DC\\uC548",\\u6606\\u660E:"\\uCFE4\\uBC0D",\\u5357\\u660C:"\\uB09C\\uCC3D",\\u5408\\u80A5:"\\uD5C8\\uD398\\uC774",\\u6FDF\\u5357:"\\uC9C0\\uB09C",\\u7159\\u53F0:"\\uC60C\\uD0C0\\uC774",\\u6EAB\\u5DDE:"\\uC6D0\\uC800\\uC6B0",\\u6CC9\\u5DDE:"\\uCDE8\\uC548\\uC800\\uC6B0",\\u7121\\u932B:"\\uC6B0\\uC2DC",\\u63DA\\u5DDE:"\\uC591\\uC800\\uC6B0",\\u5357\\u5BE7:"\\uB09C\\uB2DD",\\u8CB4\\u967D:"\\uAD6C\\uC774\\uC591",\\u6D77\\u53E3:"\\uD558\\uC774\\uCEE4\\uC6B0",\\u4E09\\u4E9E:"\\uC2FC\\uC57C",\\u54C8\\u723E\\u6FF1:"\\uD558\\uC5BC\\uBE48",\\u77F3\\u5BB6\\u838A:"\\uC2A4\\uC790\\uC8A1",\\u592A\\u539F:"\\uD0C0\\uC774\\uC704\\uC548",\\u862D\\u5DDE:"\\uB780\\uC800\\uC6B0",\\u5E38\\u5DDE:"\\uCC3D\\uC800\\uC6B0",\\u90A3\\u9738:"\\uB098\\uD558",\\u5BAE\\u53E4\\u5CF6:"\\uBBF8\\uC57C\\uCF54\\uC9C0\\uB9C8",\\u5FB7\\u91CC:"\\uB378\\uB9AC",\\u5B5F\\u8CB7:"\\uBB44\\uBC14\\uC774",\\u80E1\\u5FD7\\u660E:"\\uD638\\uCC0C\\uBBFC",\\u6D77\\u9632:"\\uD558\\uC774\\uD401",\\u91D1\\u862D:"\\uAE5C\\uB780",\\u66B9\\u7C92:"\\uC2DC\\uC5E0\\uB808\\uC544\\uD504",\\u66FC\\u8C37:"\\uBC29\\uCF55",\\u585E\\u73ED:"\\uC0AC\\uC774\\uD310",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u502B\\u6566:"\\uB7F0\\uB358"},AIRLINES:{\\u4E0A\\u6D77:"\\uC0C1\\uD558\\uC774\\uD56D\\uACF5",\\u4E2D\\u83EF:"\\uC911\\uD654\\uD56D\\uACF5",\\u5168\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544 X",\\u5168\\u65E5\\u7A7A:"\\uC804\\uC77C\\uBCF8\\uACF5\\uC218(ANA)",\\u5357\\u65B9:"\\uC911\\uAD6D\\uB0A8\\uBC29\\uD56D\\uACF5",\\u53EF\\u4F9D:"\\uC5D0\\uC5B4\\uB85C\\uCF00\\uC774",\\u53F0\\u7063\\u864E\\u822A:"\\uD0C0\\uC774\\uAC70\\uC5D0\\uC5B4 \\uD0C0\\uC774\\uC644",\\u5409\\u7965:"\\uAE38\\uC0C1\\uD56D\\uACF5",\\u56DB\\u5DDD:"\\uC4F0\\uCD28\\uD56D\\uACF5",\\u570B\\u6CF0:"\\uCE90\\uC138\\uC774\\uD37C\\uC2DC\\uD53D",\\u570B\\u822A:"\\uC911\\uAD6D\\uAD6D\\uC81C\\uD56D\\uACF5",\\u571F\\u8033\\u5176:"\\uD130\\uD0A4\\uD56D\\uACF5",\\u5927\\u7063\\u5340:"\\uADF8\\uB808\\uC774\\uD130\\uBCA0\\uC774\\uD56D\\uACF5",\\u5927\\u97D3:"\\uB300\\uD55C\\uD56D\\uACF5",\\u592A\\u967D\\u5BCC\\u570B:"\\uC120\\uD478\\uAFB8\\uC625\\uD56D\\uACF5",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\uC138\\uBD80\\uD37C\\uC2DC\\uD53D",\\u5C71\\u6771:"\\uC0B0\\uB465\\uD56D\\uACF5",\\u5EC8\\u9580:"\\uC0E4\\uBA3C\\uD56D\\uACF5",\\u5FB7\\u5A01:"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6377\\u661F\\u65E5\\u672C:"\\uC82F\\uC2A4\\uD0C0 \\uC7AC\\uD32C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974\\uD56D\\uACF5",\\u65E5\\u672C:"\\uC77C\\uBCF8\\uD56D\\uACF5(JAL)",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\uC77C\\uBCF8\\uD2B8\\uB79C\\uC2A4\\uC624\\uC158\\uD56D\\uACF5",\\u6613\\u65AF\\u9054:"\\uC774\\uC2A4\\uD0C0\\uD56D\\uACF5",\\u661F\\u5B87:"\\uC2A4\\uD0C0\\uB7ED\\uC2A4\\uD56D\\uACF5",\\u661F\\u6085:"\\uC2A4\\uD0C0\\uD50C\\uB77C\\uC774\\uC5B4",\\u6625\\u79CB:"\\uCD98\\uCD94\\uD56D\\uACF5",\\u6771\\u65B9:"\\uC911\\uAD6D\\uB3D9\\uBC29\\uD56D\\uACF5",\\u6A02\\u6843:"\\uD53C\\uCE58\\uD56D\\uACF5",\\u6C76\\u840A\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uBE0C\\uB8E8\\uB098\\uC774\\uD56D\\uACF5",\\u6CF0\\u4E9E\\u6D32:"\\uD0C0\\uC774 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u6CF0\\u570B:"\\uD0C0\\uC774\\uD56D\\uACF5",\\u6CF0\\u7345:"\\uD0C0\\uC774 \\uB77C\\uC774\\uC628\\uC5D0\\uC5B4","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6CF0\\u8D8A\\u6377:"\\uD0C0\\uC774 \\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u6D77\\u5357:"\\uD558\\uC774\\uB09C\\uD56D\\uACF5",\\u6DF1\\u5733:"\\uC120\\uC804\\uD56D\\uACF5",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624\\uD56D\\uACF5",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC\\uD56D\\uACF5",\\u771F\\u822A:"\\uC9C4\\uC5D0\\uC5B4",\\u7ACB\\u69AE:"\\uC720\\uB2C8\\uD56D\\uACF5",\\u7D10\\u897F\\u862D:"\\uC5D0\\uC5B4\\uB274\\uC9C8\\uB79C\\uB4DC",\\u806F\\u5408:"\\uC720\\uB098\\uC774\\uD2F0\\uB4DC\\uD56D\\uACF5",\\u8377\\u862D\\u7687\\u5BB6:"KLM \\uB124\\uB35C\\uB780\\uB4DC\\uD56D\\uACF5",\\u83EF\\u4FE1:"\\uB9CC\\uB2E4\\uB9B0\\uD56D\\uACF5",\\u83F2\\u4E9E\\u6D32:"\\uD544\\uB9AC\\uD540 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540\\uD56D\\uACF5",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uC5D0\\uC5B4 \\uD544\\uB9AC\\uD540",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8\\uD56D\\uACF5",\\u8D8A\\u6377:"\\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u8D8A\\u7AF9:"\\uBC40\\uBD80\\uD56D\\uACF5",\\u9054\\u7F8E:"\\uB378\\uD0C0\\uD56D\\uACF5",\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u91DC\\u5C71:"\\uC5D0\\uC5B4\\uBD80\\uC0B0",\\u9577\\u69AE:"\\uC5D0\\uBC14\\uD56D\\uACF5",\\u9577\\u9F8D:"\\uCC3D\\uB8FD\\uD56D\\uACF5",\\u963F\\u63D0\\u54C8\\u5FB7:"\\uC5D0\\uD2F0\\uD558\\uB4DC\\uD56D\\uACF5",\\u963F\\u806F\\u914B:"\\uC5D0\\uBBF8\\uB808\\uC774\\uD2B8\\uD56D\\uACF5",\\u97D3\\u4E9E:"\\uC544\\uC2DC\\uC544\\uB098\\uD56D\\uACF5",\\u9999\\u6E2F:"\\uD64D\\uCF69\\uD56D\\uACF5",\\u9999\\u6E2F\\u5FEB\\u904B:"\\uD64D\\uCF69\\uC775\\uC2A4\\uD504\\uB808\\uC2A4",\\u99AC\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544\\uD56D\\uACF5",\\u99AC\\u5370:"\\uBC14\\uD2F1\\uC5D0\\uC5B4 \\uB9D0\\uB808\\uC774\\uC2DC\\uC544",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8\\uAD6D\\uC81C\\uD56D\\uACF5",\\u9996\\u723E:"\\uC5D0\\uC5B4\\uC11C\\uC6B8",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u5929\\u6D25:"\\uD188\\uC9C4\\uD56D\\uACF5",\\u5CC7\\u8FEA:"\\uBC14\\uD2F1\\uC5D0\\uC5B4",\\u7F8E\\u570B:"\\uC544\\uBA54\\uB9AC\\uCE78\\uD56D\\uACF5",\\u52A0\\u62FF\\u5927:"\\uC5D0\\uC5B4\\uCE90\\uB098\\uB2E4",\\u6CD5\\u570B:"\\uC5D0\\uC5B4\\uD504\\uB791\\uC2A4",\\u5FB7\\u570B\\u6F22\\u838E:"\\uB8E8\\uD504\\uD2B8\\uD55C\\uC790",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u5370\\u5EA6:"\\uC5D0\\uC5B4\\uC778\\uB514\\uC544",\\u4EE5\\u8272\\u5217:"\\uC5D8\\uC54C \\uC774\\uC2A4\\uB77C\\uC5D8\\uD56D\\uACF5",\\u5361\\u9054:"\\uCE74\\uD0C0\\uB974\\uD56D\\uACF5"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\uC911\\uAD6D \\uBCF8\\uD1A0",\\u4E2D\\u6771:"\\uC911\\uB3D9",\\u4FC4\\u7F85\\u65AF:"\\uB7EC\\uC2DC\\uC544",\\u52A0\\u62FF\\u5927:"\\uCE90\\uB098\\uB2E4",\\u5357\\u975E:"\\uB0A8\\uC544\\uD504\\uB9AC\\uCE74\\uACF5\\uD654\\uAD6D",\\u5370\\u5C3C:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544",\\u5370\\u5EA6:"\\uC778\\uB3C4",\\u571F\\u8033\\u5176:"\\uD280\\uB974\\uD0A4\\uC608",\\u58A8\\u897F\\u54E5:"\\uBA55\\uC2DC\\uCF54",\\u5967\\u5730\\u5229:"\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544",\\u5DF4\\u897F:"\\uBE0C\\uB77C\\uC9C8",\\u5E0C\\u81D8:"\\uADF8\\uB9AC\\uC2A4",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5FB7\\u570B:"\\uB3C5\\uC77C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65E5\\u672C:"\\uC77C\\uBCF8",\\u67EC\\u57D4\\u5BE8:"\\uCE84\\uBCF4\\uB514\\uC544",\\u6BD4\\u5229\\u6642:"\\uBCA8\\uAE30\\uC5D0",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6CD5\\u570B:"\\uD504\\uB791\\uC2A4",\\u6CF0\\u570B:"\\uD0DC\\uAD6D",\\u6FB3\\u6D32:"\\uD638\\uC8FC",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u745E\\u5178:"\\uC2A4\\uC6E8\\uB374",\\u745E\\u58EB:"\\uC2A4\\uC704\\uC2A4",\\u7D10\\u897F\\u862D:"\\uB274\\uC9C8\\uB79C\\uB4DC",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8",\\u7F8E\\u570B:"\\uBBF8\\uAD6D",\\u7FA9\\u5927\\u5229:"\\uC774\\uD0C8\\uB9AC\\uC544",\\u82F1\\u570B:"\\uC601\\uAD6D",\\u8377\\u862D:"\\uB124\\uB35C\\uB780\\uB4DC",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540",\\u897F\\u73ED\\u7259:"\\uC2A4\\uD398\\uC778",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8",\\u963F\\u806F:"\\uC544\\uB78D\\uC5D0\\uBBF8\\uB9AC\\uD2B8",\\u963F\\u6839\\u5EF7:"\\uC544\\uB974\\uD5E8\\uD2F0\\uB098",\\u97D3\\u570B:"\\uD55C\\uAD6D",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u6E2F\\u6FB3:"\\uD64D\\uCF69\\xB7\\uB9C8\\uCE74\\uC624",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544"},PURPOSE:{\\u696D\\u52D9:"\\uBE44\\uC988\\uB2C8\\uC2A4",\\u89C0\\u5149:"\\uAD00\\uAD11",\\u63A2\\u89AA:"\\uCE5C\\uC9C0 \\uBC29\\uBB38",\\u6703\\u8B70:"\\uD68C\\uC758",\\u6C42\\u5B78:"\\uC720\\uD559",\\u5C55\\u89BD:"\\uC804\\uC2DC\\uD68C",\\u91AB\\u7642:"\\uC758\\uB8CC",\\u5176\\u4ED6:"\\uAE30\\uD0C0"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\uD0C0\\uC624\\uC704\\uC548 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\uAC00\\uC624\\uC29D \\uACF5\\uD56D",\\u98DB\\u6A5F\\u677E\\u5C71:"\\uC479\\uC0B0 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\uD0C0\\uC774\\uC911 \\uACF5\\uD56D",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\uC120\\uBC15",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\uAE30\\uD0C0 \\uACF5\\uD56D"}};var St=t=>t.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function Mt(t,n){let e=Math.abs(t),i=e.toFixed(n),o=e*10**n,s=o-Math.floor(o);if(s<.4999||s>.5001)return i;let d=Math.abs(t).toFixed(Math.min(100,n+30)),l=d.slice(d.indexOf(".")+1+n);if(/^50*$/.test(l)){let r=d.slice(0,d.indexOf(".")+(n?1+n:0));i=Number(r.replace(".","").slice(-1))%2===0?r:Math.abs(t).toFixed(n)}return i}function _n(t,n=6){if(n===6&&t>=1e-4&&t<1e6){let l=String(t);if(!l.includes("e")&&l.replace(".","").replace(/^0+/,"").length<=6)return l;let r=Math.floor(Math.log10(t));10**r>t?r--:10**(r+1)<=t&&r++;let c=Mt(t,5-r);if(c.indexOf(".")<0?c.length<=6:c.indexOf(".")<=6)return c.includes(".")&&(c=c.replace(/0+$/,"").replace(/\\.$/,"")),c}if(t===0)return Object.is(t,-0)?"-0":"0";if(!Number.isFinite(t))return t>0?"inf":t<0?"-inf":"nan";let e=t<0;t=Math.abs(t);let[i,o]=t.toExponential(n-1).split("e"),s=Number(o),d;return s>=-4&&s<n?(d=Mt(t,n-1-s),d.includes(".")&&(d=d.replace(/0+$/,"").replace(/\\.$/,""))):d=(i.includes(".")?i.replace(/0+$/,"").replace(/\\.$/,""):i)+"e"+(s<0?"-":"+")+String(Math.abs(s)).padStart(2,"0"),(e?"-":"")+d}var nn=new Map;function v(t,n){let e=nn.get(n);if(!e){if(e=n.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!e)throw new Error("fmt spec "+n);nn.set(n,e)}let[,i,o,s,d,l]=e,r,c=t<0||Object.is(t,-0);if(l==="f"||l==="%"){let h=l==="%"?t*100:t;if(r=Mt(h,d===void 0?6:Number(d)),c=h>0||h===0&&!Object.is(h,-0)?!1:h<0&&Number(r.replace(/[^1-9]/g,""))!==0?!0:Object.is(h,-0)||h<0,s){let[g,x]=r.split(".");r=St(g)+(x!==void 0?"."+x:"")}l==="%"&&(r+="%")}else if(l==="g"){if(r=_n(Math.abs(t),d===void 0?6:Math.max(1,Number(d))),s){let[h,g]=r.split(".");r=(h.includes("e")?h:St(h))+(g!==void 0?"."+g:"")}}else{if(!Number.isInteger(t))throw new Error("fmt int "+t+" "+n);r=String(Math.abs(t)),s&&(r=St(r))}return c&&(r="-"+r),o&&r.length<Number(o)&&(r=i?c?"-"+r.slice(1).padStart(Number(o)-1,"0"):r.padStart(Number(o),"0"):r.padStart(Number(o))),r}var Gn=/[&<>"\']/,Y=t=>Gn.test(t=String(t))?t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):t;function N(t){if(!t)return[];let n=t.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(i=>i.length);if(!n.length)return[];let e=en(n[0]);return n.slice(1).map(i=>{let o=en(i),s={};return e.forEach((d,l)=>s[d]=o[l]===void 0?"":o[l]),s})}function en(t){if(!t.includes(\'"\'))return t.split(",");let n=[],e="",i=!1;for(let o=0;o<t.length;o++){let s=t[o];i?s===\'"\'?t[o+1]===\'"\'?(e+=\'"\',o++):i=!1:e+=s:s===\'"\'?i=!0:s===","?(n.push(e),e=""):e+=s}return n.push(e),n}var zn={bb:_},{W:at,H:U,L:V,R:ut,T:pt,B:an,MON:Yn,PREFIX:ve}=zn.bb,b={LANG:"zh",EN:!1,JA:!1,KO:!1};function rn(t){Object.assign(b,{LANG:t,EN:t==="en",JA:t==="ja",KO:t==="ko"})}var Un=t=>v(t,",");function sn(t){let n=parseInt(t.slice(0,4),10),e=parseInt(t.slice(5),10);return b.EN?`${Yn[e-1]} ${n}`:b.JA?`${n}\\u5E74${e}\\u6708`:b.KO?`${n}\\uB144 ${e}\\uC6D4`:`${n} \\u5E74 ${e} \\u6708`}function Vn(t,n,e=4,i=!1){i&&(t=0);let s=(n-t||n||1)/e,d=10**(String(Math.trunc(s)).length-1),l=[1,2,2.5,5,10].map(r=>r*d).find(r=>r>=s);return Math.max(Math.abs(t),Math.abs(n))>=1e4&&(l=[1,2,5,10,20,50,100,200,500,1e3,2e3,5e3,1e4].map(r=>r*1e3).find(r=>r>=l)),t=Math.floor(t/l)*l,n=-Math.floor(-n/l)*l,n===t&&(n=t+l),[t,n,l]}function on(t,n=!1){if(t=Math.trunc(t),t<0)return"\\u2212"+on(-t,n);if(n){if(b.EN)return t===0?"0":t>=1e6?`${v(t/1e6,"g")}M`:`${v(t/1e3,"g")}k`;let e=b.JA?"\\u4E07":b.KO?"\\uB9CC":" \\u842C";return t===0?"0":t>=1e6?`${v(t/1e4,"g")}${e}`:`${v(t/1e4,".1f")}${e}`}return Un(t)}function Xn(t,n,e,i){let o="",s=t,d=Math.max(Math.abs(t),Math.abs(n))>=1e4;for(;s<=n+1e-9;)o+=`<line x1="${V}" x2="${at-ut}" y1="${v(i(s),".1f")}" y2="${v(i(s),".1f")}" class="${t<0&&Math.abs(s)<1e-9?"z":"g"}"/><text x="${V-5}" y="${v(i(s)+4,".1f")}" text-anchor="end">${on(s,d)}</text>`,s+=e;return o}function Et(t,n){let e=n.length?Math.max(...n.map(o=>o[0])):0,i="";for(let[o,s,...d]of n){if(d.length){i+=`<text class="xl" x="${v(t(o),".1f")}" y="${U-8}" text-anchor="middle">${s}</text><text class="xs" x="${v(t(o),".1f")}" y="${U-8}" text-anchor="middle">${d[0]}</text>`;continue}i+=`<text x="${v(t(o),".1f")}" y="${U-8}" text-anchor="${o===0&&t(o)-V<12?"start":o===e&&at-ut-t(o)<12?"end":"middle"}">${s}</text>`}return i}function Lt(t,n,e,i,o,s=""){return`<section class="box"><h2>${t}</h2>${n}<p class="tip">${Y(o)}</p><svg class="chart bd" viewBox="0 0 ${at} ${U}" role="img" aria-label="${Y(i)}">${e}</svg>${s}</section>`}function Tt(t,n,e,i,o=!1,s=null,d=!1){let l=n.flatMap(([,f])=>f.filter($=>$!=null)).concat(d?[0]:[]),[r,c,h]=Vn(Math.min(...l),Math.max(...l),4,o),g=Math.max(1,t-1),x=f=>V+(at-V-ut-(s?b.EN?44:34:0))*f/g,w=f=>pt+(U-pt-an)*(c-f)/(c-r),S=Xn(r,c,h,w),M=[];for(let[f,$]of n){let j=[],H="M";$.forEach((E,F)=>{if(E==null){H="M";return}j.push(`${H}${v(x(F),".1f")},${v(w(E),".1f")}`),H="L"}),S+=`<path d="${j.join(" ")}" class="line ${f}"/>`;let A=null;$.forEach((E,F)=>{E!=null&&(A=F)}),A!==null&&["b","d","y0"].includes(f)&&(S+=`<circle cx="${v(x(A),".1f")}" cy="${v(w($[A]),".1f")}" r="4" class="dot ${f}"/>`),s&&A!==null&&f in s&&M.push([w($[A]),x(A),s[f]])}M.sort((f,$)=>f[0]-$[0]||f[1]-$[1]||(f[2]<$[2]?-1:f[2]>$[2]?1:0));for(let f=1;f<M.length;f++)M[f][0]=Math.max(M[f][0],M[f-1][0]+15);S+=M.map(([f,$,j])=>`<text x="${v($+8,".1f")}" y="${v(f+4,".1f")}" class="lab">${j}</text>`).join(""),S+=Et(x,e);let P=t>1?x(1)-x(0):at-V-ut;return S+=i.map((f,$)=>`<rect x="${v(x($)-P/2,".1f")}" y="${pt}" width="${v(P,".1f")}" height="${U-pt-an}" class="hit" tabindex="0" data-tip="${Y(f)}"/>`).join(""),S}var Zn={bb:_,ja:ct,ko:dt},X={SCOPES:_t,TAIWAN:Yt,VIEWS:Ut,DEST_XY:Vt,AIRPORT_XY:Xt,en:tn,ja:G,ko:z},{W:dn,H:ln,L:ft,R:pn,T:ht,B:cn,MON:we,PREFIX:Ae}=Zn.bb;var Se=X.SCOPES,p=(t,n,e,i)=>b.EN?n:b.JA?e:b.KO?i:t,m=t=>v(t,","),I=t=>v(t,".1f");function Ct(t){rn(t)}function un(t){return b.EN?t>=1e6?`${v(t/1e6,".2f")}M`:t>=1e4?`${v(t/1e3,".0f")}k`:m(t):t>=1e4?`${v(t/1e4,",.1f")}${b.JA?"\\u4E07":b.KO?"\\uB9CC":" \\u842C"}`:m(t)}function O(t,n){if(!n)return"";let e=(t-n)/n*100;return`${e>0?"\\u25B2":e<0?"\\u25BC":"\\u25B6"} ${I(Math.abs(e))}%`}function Qn(t){var i,o;let[n,e]=X.en.AIRPORTS[t]||[t,t];return b.EN?e:b.JA?(i=X.ja.AIRPORTS[t])!=null?i:n:b.KO&&(o=X.ko.AIRPORTS[t])!=null?o:n}function hn(t){let n=JSON.parse(t),e=t.indexOf(\'"countries"\'),i=t.indexOf("{",e),o=0,s=i;for(;s<t.length;s++)if(t[s]==="{")o++;else if(t[s]==="}"&&--o===0)break;let d=[],l=/"((?:[^"\\\\]|\\\\.)*)"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"/g,r=t.slice(i+1,s),c;for(;c=l.exec(r);)d.push([JSON.parse(\'"\'+c[1]+\'"\'),JSON.parse(\'"\'+c[2]+\'"\')]);return{width:n.width,height:n.height,list:d}}function fn(t,n,e,i="",o=""){let s="";for(let[l,r]of t.list)s+=`<path data-id="${l}" class="c${l===X.TAIWAN?" tw":""}" d="${r}"/>`;let d=X.VIEWS;return`<div class="wmwrap"><svg class="wm ${i}" id="${n}" viewBox="${d.asia}" data-asia="${d.asia}" data-world="${d.world}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${e}"><rect class="sea" x="-500" y="-500" width="${t.width+1e3}" height="${t.height+1e3}"/><g class="land">${s}</g><g class="ov"></g></svg>${o}</div>`}function gn(t){var d,l,r;let n={};for(let c of N(t["segments.csv"]||"")){let h={};for(let g in c)g!=="period"&&(h[g]=parseInt(c[g],10));n[c.period]=h}let e={};for(let c of N(t["airports.csv"]||""))(e[d=c.period]||(e[d]={}))[c.airport]=parseInt(c.pax,10);let i={};for(let c of N(t["loadfactor.csv"]||"")){if(((l=c.region)!=null?l:"all")!=="all")continue;let h={};for(let g in c)["month","scope","region"].includes(g)||(h[g]=g==="lf"?parseFloat(c[g]):parseInt(c[g],10));(i[r=c.scope]||(i[r]={}))[c.month]=h}let o={};for(let c of Object.keys(t.routes||{}).sort())o[c]=N(t.routes[c]);let s=t["ytd.json"]?JSON.parse(t["ytd.json"]):{};return{seg:n,airports:e,lf:i,routes:o,ytd:s}}function Ot(t,n,e){return`<div class="seg" role="group" ${t}>`+n.map(([i,o])=>`<button type="button" data-k="${i}" aria-pressed="${i===e?"true":"false"}">${o}</button>`).join("")+"</div>"}function te(t,n=4){let e=t/n,i=10**(String(Math.trunc(e)).length-1),o=[1,2,2.5,5,10].map(s=>s*i).find(s=>s>=e);return[0,-Math.floor(-t/o)*o,o]}function ne(t){return t===0?"0":b.EN?t>=1e6?`${v(t/1e6,"g")}M`:`${v(t/1e3,"g")}k`:t>=1e4?`${v(t/1e4,"g")}${b.JA?"\\u4E07":b.KO?"\\uB9CC":" \\u842C"}`:m(t)}function ee(t,n,e,i){let o="",s=t;for(;s<=n+1e-9;)o+=`<line x1="${ft}" x2="${dn-pn}" y1="${I(i(s))}" y2="${I(i(s))}" class="g"/><text x="${ft-5}" y="${I(i(s)+4)}" text-anchor="end">${ne(s)}</text>`,s+=e;return o}function ae(t){let n=t.length-1;return t.map((e,i)=>[i,`${parseInt(e.slice(0,4),10)}/${parseInt(e.slice(5),10)}`,e]).filter(([e,,i])=>e===0||e===n||i.slice(5)==="01"&&2<=e&&e<=n-2).map(([e,i])=>[e,i])}function mn(t,n){let e=n.map(g=>t[g].pax_intl+t[g].pax_cross+t[g].pax_dom),[i,o,s]=te(Math.max(...e)),d=(dn-ft-pn)/n.length,l=Math.max(2,d*.7),r=g=>ft+d*(g+.5),c=g=>ht+(ln-ht-cn)*(o-g)/(o-i),h=ee(i,o,s,c);return n.forEach((g,x)=>{let w=t[g],S=0;for(let[M,P]of[["pax_intl","i"],["pax_cross","c"],["pax_dom","o"]]){let f=c(S),$=c(S+w[M]);h+=`<rect x="${I(r(x)-l/2)}" y="${I($)}" width="${I(l)}" height="${I(Math.max(0,f-$-.6))}" class="bar ${P}"/>`,S+=w[M]}}),h+=Et(r,ae(n)),n.forEach((g,x)=>{let w=t[g],S=sn(g),M=p(`${S}\\uFF1A\\u5171 ${m(e[x])} \\u4EBA\\u6B21\\uFF08\\u570B\\u969B ${m(w.pax_intl)}\\u3001\\u5169\\u5CB8 ${m(w.pax_cross)}\\u3001\\u570B\\u5167 ${m(w.pax_dom)}\\uFF09`,`${S}: ${m(e[x])} passengers (international ${m(w.pax_intl)}, mainland China ${m(w.pax_cross)}, domestic ${m(w.pax_dom)})`,`${S}\\uFF1A\\u8A08 ${m(e[x])} \\u4EBA\\uFF08\\u56FD\\u969B\\u7DDA ${m(w.pax_intl)}\\u3001\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA ${m(w.pax_cross)}\\u3001\\u56FD\\u5185\\u7DDA ${m(w.pax_dom)}\\uFF09`,`${S}: \\uCD1D ${m(e[x])}\\uBA85(\\uAD6D\\uC81C\\uC120 ${m(w.pax_intl)}, \\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 ${m(w.pax_cross)}, \\uAD6D\\uB0B4\\uC120 ${m(w.pax_dom)})`);h+=`<rect x="${I(r(x)-d/2)}" y="${ht}" width="${I(d)}" height="${ln-ht-cn}" class="hit" tabindex="0" data-tip="${Y(M)}"/>`}),h}function vn(t,n){let e=`${parseInt(n.slice(0,4),10)-1}-${n.slice(5)}`,i=t[n]||{},o=t[e]||{},s=Object.entries(i).filter(([r,c])=>r!=="ALL"&&c>0).sort((r,c)=>c[1]-r[1]),d=s.length?s[0][1]:1,l="";for(let[r,c]of s){let h=O(c,o[r]),g=h.startsWith("\\u25B2")?"up":h.startsWith("\\u25BC")?"down":"";l+=`<li><span class="nm">${Qn(r)}</span><span class="track"><span class="fill" style="width:${I(c/d*100)}%"></span></span><span class="val">${m(c)}<small class="${g}">${h}</small></span></li>`}return l}var{MON:Nt,PREFIX:re,W:ie,H:se}=_,oe="https://taiwandata.info",xn=t=>v(t,".1f"),gt=JSON.stringify;function bn(t,n){if(!n)return"";let e=(t-n)/n*100;return`<b class="${e>0?"up":e<0?"down":""}">${e>0?"+":e<0?"-":""}${xn(Math.abs(e))}%</b>`}function le(t){let n=parseInt(t.slice(0,4),10),e=parseInt(t.slice(5),10);return b.EN?`${Nt[e-1]} ${n}`:b.JA?`${n}\\u5E74${e}\\u6708`:b.KO?`${n}\\uB144 ${e}\\uC6D4`:`${n} \\u5E74 ${e} \\u6708`}var It=(t,n)=>`${t}-${String(n).padStart(2,"0")}`;function ce(t,n,e,i){let o=[];for(let l=1;l<=e;l++)o.push(It(n,l));let s={};if(o.every(l=>l in t)){for(let l of i)s[l]=o.reduce((r,c)=>r+t[c][l],0);return s}let d=[];for(let l=e+1;l<=12;l++)d.push(It(n,l));if(String(n)in t&&d.every(l=>l in t)){for(let l of i)s[l]=t[String(n)][l]-d.reduce((r,c)=>r+t[c][l],0);return s}return null}function yn(t){var o,s;let n=/[A-Za-z]/.exec(t);if(!n)return[t,t];let e=t.slice(n.index).trim(),i=t.slice(0,n.index).trim();return[(o=Qt[i])!=null?o:i,(s=Zt[e])!=null?s:e]}var de=t=>!["\\u5408\\u8A08","\\u5C0F\\u8A08","\\u7E3D\\u8A08","\\u672A\\u5217\\u660E","\\u5176\\u4ED6"].some(n=>t.includes(n));function $n(t,n="place"){let e=new Map;for(let i of t){let o=parseInt(i.year,10);e.has(o)||e.set(o,new Map),e.get(o).set(i[n],parseInt(i.count,10))}return e}function kn(t){let n=$n(N(t["inbound.csv"])),e=$n(N(t["outbound.csv"])),i=new Map;for(let d of N(t["totals.csv"]))i.set(parseInt(d.year,10),[parseInt(d.inbound||"0",10),parseInt(d.outbound||"0",10)]);let o=new Map,s=new Map;for(let d of N(t["purpose.csv"]))if(d.place.startsWith("\\u7E3D\\u8A08")){let l=parseInt(d.year,10);o.has(l)||o.set(l,new Map),o.get(l).set(d.purpose,parseInt(d.count,10))}for(let d of N(t["ports.csv"]))if(d.place.startsWith("\\u7E3D\\u8A08")){let l=parseInt(d.year,10);s.has(l)||s.set(l,new Map),s.get(l).set(d.port,parseInt(d.count,10))}return{inbound:n,outbound:e,totals:i,purpose:o,port:s}}function R(t){return t instanceof Map?"{"+[...t].map(([n,e])=>gt(String(n))+":"+R(e)).join(",")+"}":gt(t)}function pe(t,n,e,i){var l;let o=[...t].sort((r,c)=>c[1]-r[1]).slice(0,i),s=o.length?o[0][1]:1,d="";for(let[r,c]of o){let h=n?O(c,n.get(r)):"",g=h.startsWith("\\u25B2")?"up":h.startsWith("\\u25BC")?"down":"";d+=`<li><span class="nm">${(l=e.get(r))!=null?l:r}</span><span class="track"><span class="fill" style="width:${xn(c/s*100)}%"></span></span><span class="val">${m(c)}<small class="${g}">${h}</small></span></li>`}return d}function wn(t,{inbound:n,outbound:e,totals:i,purpose:o,port:s},{seg:d,airports:l}){var Ht,Wt,Kt,Rt,Ft,Bt,Jt;let r=-1/0;for(let[a,[u,y]]of i)u&&y&&a>r&&(r=a);let[c,h]=i.get(r),[g,x]=i.get(r-1)||[0,0],w=i.get(2019),S=(a,u,y,L,C)=>{let B=C&&r>2019?`<div class="yoy">${p("\\u75AB\\u60C5\\u524D 2019 \\u5E74\\u7684","","\\u30B3\\u30ED\\u30CA\\u524D\\u306E2019\\u5E74\\u306E","\\uCF54\\uB85C\\uB098 \\uC774\\uC804 2019\\uB144 \\uB300\\uBE44")} <b>${v(y/C*100,".0f")}%</b>${p(""," of the 2019 (pre-Covid) level","","")}</div>`:"";return`<div><div class="k"><i style="background:var(--${u})"></i>${a}</div><div class="v">${m(y)}<small>${p("\\u4EBA\\u6B21","","\\u4EBA","\\uBA85")}</small></div><div class="yoy">${p("\\u6BD4\\u524D\\u4E00\\u5E74","vs previous year","\\u524D\\u5E74\\u6BD4","\\uC804\\uB144 \\uB300\\uBE44")} <b>${O(y,L)}</b></div>${B}</div>`},M=`<section class="box"><h2>${p(`${r} \\u5E74\\u5168\\u5E74`,`Full year ${r}`,`${r}\\u5E74\\uFF08\\u901A\\u5E74\\uFF09`,`${r}\\uB144(\\uC5F0\\uAC04)`)}</h2><div class="duo">`+S(p("\\u4F86\\u53F0\\u65C5\\u5BA2","Visitors to Taiwan","\\u8A2A\\u53F0\\u5BA2","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D"),"in",c,g,w&&w[0])+S(p("\\u570B\\u4EBA\\u51FA\\u570B","Outbound trips by Taiwanese","\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD","\\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790"),"out",h,x,w&&w[1])+`</div><p class="note">${p("\\u89C0\\u5149\\u7F72\\u6BCF\\u5E74\\u516C\\u5E03\\u4E00\\u6B21\\u5168\\u5E74\\u7D71\\u8A08\\u3002","Published once a year by the Tourism Administration.","\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72\\u304C\\u5E741\\u56DE\\u3001\\u901A\\u5E74\\u306E\\u7D71\\u8A08\\u3092\\u767A\\u8868\\u3057\\u307E\\u3059\\u3002","\\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C\\uAC00 1\\uB144\\uC5D0 \\uD55C \\uBC88 \\uC5F0\\uAC04 \\uD1B5\\uACC4\\uB97C \\uBC1C\\uD45C\\uD569\\uB2C8\\uB2E4.")}</p></section>`,P="",f="",$="",j="",H=Object.keys(d).filter(a=>a.length===7).sort();if(H.length){let a=H[H.length-1],u=parseInt(a.slice(0,4),10),y=parseInt(a.slice(5),10),L=[[p("\\u570B\\u969B","International","\\u56FD\\u969B\\u7DDA","\\uAD6D\\uC81C\\uC120"),"intl","pax_intl"],[p("\\u5169\\u5CB8","Mainland China","\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA","\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120"),"cross","pax_cross"],[p("\\u570B\\u5167","Domestic","\\u56FD\\u5185\\u7DDA","\\uAD6D\\uB0B4\\uC120"),"dom","pax_dom"]],C=["pax",...L.map(k=>k[2])],B=(k,q,vt)=>{let Fn=bn(k.pax,q&&q.pax),Bn=\'<dl class="split">\'+L.map(([Jn,qn,bt])=>`<div><dt><i style="background:var(--${qn})"></i>${Jn}</dt><dd>${un(k[bt])}${q?"<small>"+bn(k[bt],q[bt])+"</small>":""}</dd></div>`).join("")+"</dl>";return`<div class="big">${m(k.pax)}<small>${p("\\u4EBA\\u6B21","","\\u4EBA","\\uBA85")}</small></div><div class="yoy">${vt} ${Fn||p("\\uFF08\\u53BB\\u5E74\\u8CC7\\u6599\\u5C1A\\u672A\\u6536\\u9304\\uFF09","(no data for last year yet)","\\uFF08\\u524D\\u5E74\\u306E\\u30C7\\u30FC\\u30BF\\u306F\\u672A\\u53CE\\u9332\\uFF09","(\\uC804\\uB144 \\uB370\\uC774\\uD130\\uB294 \\uC544\\uC9C1 \\uC5C6\\uC74C)")}</div>${Bn}`},qt=k=>d[`${parseInt(k.slice(0,4),10)-1}-${k.slice(5)}`],ot=H.filter(k=>qt(k));ot.length||(ot=[a]);let Wn=ot.map(k=>`<div data-mpane="${k}"${k===a?"":" hidden"}>${B(d[k],qt(k),p("\\u6BD4\\u53BB\\u5E74\\u540C\\u6708","vs same month last year","\\u524D\\u5E74\\u540C\\u6708\\u6BD4","\\uC804\\uB144 \\uB3D9\\uC6D4 \\uB300\\uBE44"))}</div>`).join(""),Kn=ot.slice().reverse().map(k=>`<option value="${k}"${k===a?" selected":""}>${le(k)}</option>`).join("");P=`<section class="box"><h2><select id="mpick" aria-label="${p("\\u6708\\u4EFD","Month","\\u6708","\\uC6D4")}">${Kn}</select>${p("\\u30FB\\u5168\\u53F0\\u6A5F\\u5834\\u65C5\\u5BA2"," \\xB7 airport passengers in Taiwan","\\u30FB\\u53F0\\u6E7E\\u306E\\u7A7A\\u6E2F\\u306E\\u65C5\\u5BA2\\u6570"," \\xB7 \\uB300\\uB9CC \\uACF5\\uD56D \\uC5EC\\uAC1D \\uC218")}</h2>${Wn}<p class="note">${p("\\u542B\\u5165\\u5883\\u3001\\u51FA\\u5883\\u53CA\\u904E\\u5883\\u65C5\\u5BA2\\uFF1B\\u6C11\\u822A\\u5C40\\u6BCF\\u6708\\u516C\\u5E03\\u3002","Arrivals, departures and transit; published monthly by the Civil Aeronautics Administration.","\\u5230\\u7740\\u30FB\\u51FA\\u767A\\u30FB\\u4E57\\u308A\\u7D99\\u304E\\u306E\\u65C5\\u5BA2\\u3092\\u542B\\u3080\\u3002\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u304C\\u6BCE\\u6708\\u767A\\u8868\\u3002","\\uB3C4\\uCC29\\xB7\\uCD9C\\uBC1C\\xB7\\uD658\\uC2B9 \\uC5EC\\uAC1D \\uD3EC\\uD568. \\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D\\uC774 \\uB9E4\\uC6D4 \\uBC1C\\uD45C.")}</p></section>`;let mt=[];for(let k=1;k<=y;k++)mt.push(It(u,k));let lt=null;if(mt.every(k=>k in d)){lt={};for(let k of C)lt[k]=mt.reduce((q,vt)=>q+d[vt][k],0)}lt&&(j=`<section class="box"><h2>${p(`${u} \\u5E74 1\\uFF5E${y} \\u6708\\u7D2F\\u8A08\\u30FB\\u5168\\u53F0\\u6A5F\\u5834\\u65C5\\u5BA2`,`Year to date (Jan\\u2013${Nt[y-1]} ${u}): airport passengers`,`${u}\\u5E741\\uFF5E${y}\\u6708\\u306E\\u7D2F\\u8A08\\u30FB\\u53F0\\u6E7E\\u306E\\u7A7A\\u6E2F\\u306E\\u65C5\\u5BA2\\u6570`,`${u}\\uB144 1~${y}\\uC6D4 \\uB204\\uACC4 \\xB7 \\uB300\\uB9CC \\uACF5\\uD56D \\uC5EC\\uAC1D \\uC218`)}</h2>`+B(lt,ce(d,u-1,y,C),p("\\u6BD4\\u53BB\\u5E74\\u540C\\u671F","vs same period last year","\\u524D\\u5E74\\u540C\\u671F\\u6BD4","\\uC804\\uB144 \\uB3D9\\uAE30 \\uB300\\uBE44"))+`<p class="note">${p("\\u4ECA\\u5E74\\u5230\\u6700\\u65B0\\u6708\\u4EFD\\u7684\\u5408\\u8A08\\u3002","Total from January to the latest month.","1\\u6708\\u304B\\u3089\\u6700\\u65B0\\u6708\\u307E\\u3067\\u306E\\u5408\\u8A08\\u3002","1\\uC6D4\\uBD80\\uD130 \\uCD5C\\uC2E0 \\uC6D4\\uAE4C\\uC9C0\\uC758 \\uD569\\uACC4.")}</p></section>`),f=`<section class="box"><h2>${p(`\\u5404\\u6A5F\\u5834\\u65C5\\u5BA2\\uFF08${u} \\u5E74 ${y} \\u6708\\uFF09`,`Passengers by airport (${Nt[y-1]} ${u})`,`\\u7A7A\\u6E2F\\u5225\\u306E\\u65C5\\u5BA2\\u6570\\uFF08${u}\\u5E74${y}\\u6708\\uFF09`,`\\uACF5\\uD56D\\uBCC4 \\uC5EC\\uAC1D \\uC218(${u}\\uB144 ${y}\\uC6D4)`)}</h2><p class="note" style="margin:0 0 6px">${p("\\u53F3\\u908A\\u662F\\u6BD4\\u53BB\\u5E74\\u540C\\u6708","Right: change vs. the same month last year","\\u53F3\\u5074\\u306F\\u524D\\u5E74\\u540C\\u6708\\u6BD4","\\uC624\\uB978\\uCABD\\uC740 \\uC804\\uB144 \\uB3D9\\uC6D4 \\uB300\\uBE44")}</p><ul class="hbars in">${vn(l,a)}</ul></section>`;let Rn=H.slice(-24);$=`<section class="box"><h2>${p("\\u6BCF\\u6708\\u6A5F\\u5834\\u65C5\\u5BA2","Airport passengers per month","\\u7A7A\\u6E2F\\u306E\\u6708\\u5225\\u65C5\\u5BA2\\u6570","\\uACF5\\uD56D \\uC6D4\\uBCC4 \\uC5EC\\uAC1D \\uC218")}</h2><p class="legend"><i class="sq" style="background:var(--intl)"></i>${p("\\u570B\\u969B","International","\\u56FD\\u969B\\u7DDA","\\uAD6D\\uC81C\\uC120")}<i class="sq" style="background:var(--cross)"></i>${p("\\u5169\\u5CB8","Mainland China","\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA","\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120")}<i class="sq" style="background:var(--dom)"></i>${p("\\u570B\\u5167","Domestic","\\u56FD\\u5185\\u7DDA","\\uAD6D\\uB0B4\\uC120")}</p><p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u9577\\u689D\\u770B\\u7576\\u6708\\u6578\\u5B57","Hover or tap a bar to see that month","\\u68D2\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u305D\\u306E\\u6708\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uB9C9\\uB300\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uD574\\uB2F9 \\uC6D4\\uC758 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")}</p><svg class="chart bd" viewBox="0 0 ${ie} ${se}" role="img" aria-label="${p("\\u6BCF\\u6708\\u6A5F\\u5834\\u65C5\\u5BA2\\u4EBA\\u6B21","Airport passengers per month","\\u7A7A\\u6E2F\\u306E\\u6708\\u5225\\u65C5\\u5BA2\\u6570","\\uACF5\\uD56D \\uC6D4\\uBCC4 \\uC5EC\\uAC1D \\uC218")}">${mn(d,Rn)}</svg></section>`}let A=[...i.keys()].sort((a,u)=>a-u).filter(a=>a>=1990&&a<=r),E=a=>i.get(a),F=A.map(a=>p(`${a} \\u5E74\\uFF1A\\u4F86\\u53F0 ${m(E(a)[0])}\\u3001\\u51FA\\u570B ${m(E(a)[1])}`,`${a}: ${m(E(a)[0])} visitors, ${m(E(a)[1])} trips abroad`,`${a}\\u5E74\\uFF1A\\u8A2A\\u53F0 ${m(E(a)[0])}\\u3001\\u51FA\\u56FD ${m(E(a)[1])}`,`${a}\\uB144: \\uBC29\\uBB38 ${m(E(a)[0])}, \\uCD9C\\uAD6D ${m(E(a)[1])}`)),An=A.map((a,u)=>[u,String(a),a]).filter(([a,,u])=>u%10===0&&u<A[A.length-1]-4||a===A.length-1).map(([a,u])=>[a,u]),Sn=Lt(p(`\\u6B77\\u5E74\\u4F86\\u53F0\\u8207\\u51FA\\u570B\\u4EBA\\u6B21\\uFF08${A[0]}\\uFF5E${r}\\uFF09`,`Visitors and trips abroad, ${A[0]}\\u2013${r}`,`\\u8A2A\\u53F0\\u5BA2\\u6570\\u3068\\u51FA\\u56FD\\u8005\\u6570\\u306E\\u63A8\\u79FB\\uFF08${A[0]}\\uFF5E${r}\\u5E74\\uFF09`,`\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D\\uACFC \\uCD9C\\uAD6D\\uC790 \\uCD94\\uC774(${A[0]}~${r}\\uB144)`),`<p class="legend"><span class="k b"></span>${p("\\u4F86\\u53F0\\u65C5\\u5BA2","Visitors to Taiwan","\\u8A2A\\u53F0\\u5BA2","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D")}<span class="k d"></span>${p("\\u570B\\u4EBA\\u51FA\\u570B","Outbound trips","\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD","\\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790")}</p>`,Tt(A.length,[["b",A.map(a=>E(a)[0])],["d",A.map(a=>E(a)[1])]],An,F,!0),p("\\u6B77\\u5E74\\u4F86\\u53F0\\u65C5\\u5BA2\\u8207\\u570B\\u4EBA\\u51FA\\u570B\\u4EBA\\u6B21\\u6298\\u7DDA\\u5716","Visitors to Taiwan and trips abroad by year","\\u8A2A\\u53F0\\u5BA2\\u6570\\u3068\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD\\u8005\\u6570\\u306E\\u63A8\\u79FB\\u306E\\u6298\\u308C\\u7DDA\\u30B0\\u30E9\\u30D5","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D\\uACFC \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790 \\uC5F0\\uB3C4\\uBCC4 \\uAEBE\\uC740\\uC120 \\uADF8\\uB798\\uD504"),p("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5E74\\u6578\\u5B57","Hover or tap the chart to see each year","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u5E74\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC5F0\\uB3C4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")).replaceAll(" \\u842C<","\\u842C<"),Mn={China:"Mainland China",Korea:"South Korea"},W=new Map;for(let a of[n,e])for(let[,u]of a)for(let y of u.keys()){let[L,C]=yn(y);W.set(y,b.EN?(Ht=Mn[C])!=null?Ht:C:b.JA?(Wt=G.PLACES[L])!=null?Wt:L:b.KO&&(Kt=z.PLACES[L])!=null?Kt:L)}for(let a in kt)W.set(a,b.EN?kt[a]:b.JA?(Rt=G.PURPOSE[a])!=null?Rt:a:b.KO&&(Ft=z.PURPOSE[a])!=null?Ft:a);for(let a in wt){let[u,y]=wt[a];W.set(a,b.EN?y:b.JA?(Bt=G.PORT[a])!=null?Bt:u:b.KO&&(Jt=z.PORT[a])!=null?Jt:u)}let Pt=a=>{let u=new Map;for(let[y,L]of a)u.set(y,new Map([...L].filter(([C])=>de(C))));return u},K=Pt(n),Z=Pt(e),En=[...K.keys()].filter(a=>Z.has(a)).sort((a,u)=>u-a),Ln=`<div class="yearpick"><label for="ypick">${p("\\u770B\\u54EA\\u4E00\\u5E74\\uFF1A","Year:","\\u5E74\\u3092\\u9078\\u629E\\uFF1A","\\uC5F0\\uB3C4:")}</label><select id="ypick">`+En.map(a=>`<option value="${a}"${a===r?" selected":""}>${a}</option>`).join("")+`</select><span>${p("\\u4E0B\\u9762\\u56DB\\u5F35\\u5716\\u8DDF\\u8457\\u63DB\\uFF1B\\u53F3\\u908A\\u662F\\u6BD4\\u524D\\u4E00\\u5E74","Applies to the four charts below. Right column: change vs. the previous year.","\\u4E0B\\u306E4\\u3064\\u306E\\u30B0\\u30E9\\u30D5\\u304C\\u5207\\u308A\\u66FF\\u308F\\u308A\\u307E\\u3059\\u3002\\u53F3\\u5074\\u306F\\u524D\\u5E74\\u6BD4","\\uC544\\uB798 4\\uAC1C \\uADF8\\uB798\\uD504\\uAC00 \\uBC14\\uB01D\\uB2C8\\uB2E4. \\uC624\\uB978\\uCABD\\uC740 \\uC804\\uB144 \\uB300\\uBE44")}</span></div>`,rt=(a,u,y,L,C,B="")=>`<section class="box"><h2>${a}${p("\\uFF08"," (","\\uFF08"," (")}<span class="j-year">${r}</span>${p("\\uFF09",")","\\uFF09",")")}</h2><ul class="hbars ${L}" data-set="${u}" data-n="${C}">${pe(y.get(r)||new Map,y.get(r-1),W,C)}</ul>`+(B?`<p class="note">${B}</p>`:"")+"</section>",it=[rt(p("\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90","Visitor origins","\\u8A2A\\u53F0\\u5BA2\\u306E\\u5C45\\u4F4F\\u56FD\\u30FB\\u5730\\u57DF","\\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED"),"in",K,"in",15,p("\\u4F9D\\u65C5\\u5BA2\\u5C45\\u4F4F\\u5730\\u3002","By country of residence.","\\u65C5\\u5BA2\\u306E\\u5C45\\u4F4F\\u5730\\u5225\\u3002","\\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC\\uC9C0\\uBCC4.")),rt(p("\\u51FA\\u570B\\u76EE\\u7684\\u5730","Destinations abroad","\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148","\\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0"),"out",Z,"out",15,p("\\u4F9D\\u51FA\\u570B\\u5F8C\\u7B2C\\u4E00\\u7AD9\\u62B5\\u9054\\u7684\\u5730\\u65B9\\u3002","By first destination after leaving Taiwan.","\\u51FA\\u56FD\\u5F8C\\u306B\\u6700\\u521D\\u306B\\u5230\\u7740\\u3057\\u305F\\u56FD\\u30FB\\u5730\\u57DF\\u5225\\u3002","\\uCD9C\\uAD6D \\uD6C4 \\uCC98\\uC74C \\uB3C4\\uCC29\\uD55C \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED\\uBCC4.")),rt(p("\\u4F86\\u53F0\\u76EE\\u7684","Purpose of visit","\\u8A2A\\u53F0\\u76EE\\u7684","\\uBC29\\uBB38 \\uBAA9\\uC801"),"purpose",o,"in",8),rt(p("\\u5165\\u5883\\u5730\\u9EDE","Ports of entry","\\u5165\\u56FD\\u5730\\u70B9","\\uC785\\uAD6D \\uC9C0\\uC810"),"port",s,"in",6)],Q=[...K.get(r)||new Map].sort((a,u)=>u[1]-a[1]).slice(0,5),D=[];for(let a=r-10;a<=r;a++)K.has(a)&&D.push(a);let Tn=Q.map(([a],u)=>[`c${u}`,D.map(y=>{var L;return(L=K.get(y).get(a))!=null?L:null})]);F=D.map(a=>p(`${a} \\u5E74\\uFF1A`,`${a}: `,`${a}\\u5E74\\uFF1A`,`${a}\\uB144: `)+Q.map(([u])=>{var y;return`${W.get(u)} ${m((y=K.get(a).get(u))!=null?y:0)}`}).join(p("\\u3001",", ","\\u3001",", ")));let Cn=At.map((a,u)=>`.bd .line.c${u} { stroke:${a}; }`).join(""),On=\'<p class="legend">\'+Q.map(([a],u)=>`<span class="sw" style="border-color:${At[u]}"></span>${W.get(a)}`).join("")+"</p>";it.push(Lt(p(`\\u524D\\u4E94\\u5927\\u4F86\\u6E90\\u5730\\uFF1A\\u8FD1 ${D.length} \\u5E74`,`Top five source markets, last ${D.length} years`,`\\u8A2A\\u53F0\\u5BA2\\u306E\\u4E0A\\u4F4D5\\u304B\\u56FD\\u30FB\\u5730\\u57DF\\uFF1A\\u76F4\\u8FD1${D.length}\\u5E74`,`\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D \\uC0C1\\uC704 5\\uAC1C \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED: \\uCD5C\\uADFC ${D.length}\\uB144`),On,Tt(D.length,Tn,D.map((a,u)=>[u,String(a)]).filter(([a])=>a%2===0||a===D.length-1),F,!0),p("\\u524D\\u4E94\\u5927\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90\\u5730\\u6B77\\u5E74\\u4EBA\\u6B21","Visitors from the top five markets by year","\\u8A2A\\u53F0\\u5BA2\\u306E\\u4E0A\\u4F4D5\\u304B\\u56FD\\u30FB\\u5730\\u57DF\\u306E\\u63A8\\u79FB","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D \\uC0C1\\uC704 5\\uAC1C \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED \\uCD94\\uC774"),p("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5E74\\u6578\\u5B57","Hover or tap the chart to see each year","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u5E74\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC5F0\\uB3C4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")));let J=[...K.keys()].filter(a=>Z.has(a)).sort((a,u)=>a-u),jt=new Map,Dt=new Map;for(let a of J)for(let u of[...K.get(a).keys(),...Z.get(a).keys()]){let y=yn(u)[0];y in xt&&jt.set(u,xt[y]),y in $t&&Dt.set(u,$t[y])}let Nn=[p("100 \\u842C\\u4EE5\\u4E0A","1M+","100\\u4E07\\u4EE5\\u4E0A","100\\uB9CC \\uC774\\uC0C1"),p("30\\uFF5E100 \\u842C","300k\\u20131M","30\\uFF5E100\\u4E07","30\\uB9CC~100\\uB9CC"),p("10\\uFF5E30 \\u842C","100k\\u2013300k","10\\uFF5E30\\u4E07","10\\uB9CC~30\\uB9CC"),p("3\\uFF5E10 \\u842C","30k\\u2013100k","3\\uFF5E10\\u4E07","3\\uB9CC~10\\uB9CC"),p("1\\uFF5E3 \\u842C","10k\\u201330k","1\\uFF5E3\\u4E07","1\\uB9CC~3\\uB9CC"),p("1 \\u842C\\u4EE5\\u4E0B","under 10k","1\\u4E07\\u672A\\u6E80","1\\uB9CC \\uBBF8\\uB9CC")],In=["#1f3f66","#2f5b8f","#4e79a7","#7fa3c8","#aec7e0","#d6e3f0"],Pn=`<section class="box" id="tmap"><h2>${p("\\u4E16\\u754C\\u5730\\u5716\\uFF1A\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90\\u8207\\u51FA\\u570B\\u76EE\\u7684\\u5730","World map: visitor origins and destinations abroad","\\u4E16\\u754C\\u5730\\u56F3\\uFF1A\\u8A2A\\u53F0\\u5BA2\\u306E\\u5C45\\u4F4F\\u56FD\\u3068\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148","\\uC138\\uACC4 \\uC9C0\\uB3C4: \\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC\\uAD6D\\uACFC \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0")}</h2>`+Ot(\'data-tmdir aria-label="\'+p("\\u65B9\\u5411","Direction","\\u65B9\\u5411","\\uBC29\\uD5A5")+\'"\',[["in",p("\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90","Visitor origins","\\u8A2A\\u53F0\\u5BA2\\u306E\\u5C45\\u4F4F\\u56FD","\\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC\\uAD6D")],["out",p("\\u51FA\\u570B\\u76EE\\u7684\\u5730","Destinations abroad","\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148","\\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0")]],"in")+Ot(\'data-wmview aria-label="\'+p("\\u5730\\u5716\\u7BC4\\u570D","Map view","\\u5730\\u56F3\\u306E\\u7BC4\\u56F2","\\uC9C0\\uB3C4 \\uBC94\\uC704")+\'"\',[["asia",p("\\u4E9E\\u6D32","Asia","\\u30A2\\u30B8\\u30A2","\\uC544\\uC2DC\\uC544")],["world",p("\\u5168\\u7403","World","\\u4E16\\u754C","\\uC138\\uACC4")]],"asia")+fn(t,"tm-map",p("\\u5404\\u570B\\u65C5\\u5BA2\\u4EBA\\u6578\\u4E16\\u754C\\u5730\\u5716","World map of travellers by country","\\u56FD\\u5225\\u65C5\\u5BA2\\u6570\\u306E\\u4E16\\u754C\\u5730\\u56F3","\\uAD6D\\uAC00\\uBCC4 \\uC5EC\\uD589\\uAC1D \\uC218 \\uC138\\uACC4 \\uC9C0\\uB3C4"),"",\'<div class="tm-year" id="tm-year"></div>\')+`<div class="play"><button type="button" id="tm-play">${p("\\u25B6 \\u64AD\\u653E","\\u25B6 Play","\\u25B6 \\u518D\\u751F","\\u25B6 \\uC7AC\\uC0DD")}</button><input type="range" id="tm-slider" min="${J[0]}" max="${J[J.length-1]}" step="1" value="${r}" aria-label="${p("\\u5E74\\u4EFD","Year","\\u5E74","\\uC5F0\\uB3C4")}"></div><div class="wmleg"><span>`+p("\\u4EBA\\u6B21\\uFF1A","Travellers:","\\u4EBA\\u6570\\uFF1A","\\uC778\\uC6D0:")+"</span>"+Nn.map((a,u)=>`<span><i class="tm-sw" data-i="${u}" style="background:${In[u]}"></i>${a}</span>`).join("")+`</div><div class="wminfo" id="tm-info" aria-live="polite"></div><p class="note">${p("\\u89C0\\u5149\\u7F72\\u6BCF\\u5E74\\u7D71\\u8A08\\uFF1A\\u4F86\\u53F0\\u4F9D\\u5C45\\u4F4F\\u5730\\uFF0C\\u51FA\\u570B\\u4F9D\\u7B2C\\u4E00\\u7AD9\\u62B5\\u9054\\u5730\\u3002\\u7070\\u8272\\u662F\\u6C92\\u6709\\u55AE\\u7368\\u7D71\\u8A08\\u7684\\u570B\\u5BB6\\uFF1B\\u9999\\u6E2F\\u3001\\u6FB3\\u9580\\u7B49\\u5C0F\\u5730\\u65B9\\u756B\\u6210\\u5713\\u9EDE\\u3002","Tourism Administration yearly figures: visitors by country of residence, trips abroad by first destination. Grey countries are not counted separately; small places such as Hong Kong and Macau are shown as dots.","\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72\\u306E\\u5E74\\u9593\\u7D71\\u8A08\\uFF1A\\u8A2A\\u53F0\\u5BA2\\u306F\\u5C45\\u4F4F\\u5730\\u5225\\u3001\\u51FA\\u56FD\\u8005\\u306F\\u6700\\u521D\\u306E\\u5230\\u7740\\u5730\\u5225\\u3002\\u7070\\u8272\\u306F\\u500B\\u5225\\u306B\\u96C6\\u8A08\\u3055\\u308C\\u3066\\u3044\\u306A\\u3044\\u56FD\\u3067\\u3059\\u3002\\u9999\\u6E2F\\u30FB\\u30DE\\u30AB\\u30AA\\u306A\\u3069\\u5C0F\\u3055\\u306A\\u5730\\u57DF\\u306F\\u5186\\u3067\\u8868\\u793A\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002","\\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C \\uC5F0\\uAC04 \\uD1B5\\uACC4: \\uBC29\\uBB38\\uAC1D\\uC740 \\uAC70\\uC8FC\\uC9C0\\uBCC4, \\uCD9C\\uAD6D\\uC790\\uB294 \\uCCAB \\uB3C4\\uCC29\\uC9C0\\uBCC4. \\uD68C\\uC0C9\\uC740 \\uB530\\uB85C \\uC9D1\\uACC4\\uB418\\uC9C0 \\uC54A\\uC740 \\uB098\\uB77C\\uC785\\uB2C8\\uB2E4. \\uD64D\\uCF69\\xB7\\uB9C8\\uCE74\\uC624\\uCC98\\uB7FC \\uC791\\uC740 \\uC9C0\\uC5ED\\uC740 \\uC6D0\\uC73C\\uB85C \\uD45C\\uC2DC\\uD588\\uC2B5\\uB2C8\\uB2E4.")}</p></section>`,jn=new Map(J.filter(a=>i.has(a)).map(a=>[a,i.get(a)])),Dn=`{"names":${R(W)},"in":${R(K)},"out":${R(Z)},"purpose":${R(o)},"port":${R(s)},"iso":${R(jt)},"dot":{${[...Dt].map(([a,u])=>gt(a)+":"+u).join(",")}},"years":${gt(J)},"tot":${R(jn)}}`,st=b.EN||b.KO?Q.slice(0,3).map(([a])=>W.get(a)).join(", "):Q.slice(0,3).map(([a])=>W.get(a)).join("\\u3001"),tt,nt,et;b.EN?(tt=`Taiwan Tourism and Travellers ${r}: ${v(c/1e6,".2f")}M Visitors, ${v(h/1e6,".2f")}M Trips Abroad | Taiwan Data`,nt=`Taiwan welcomed ${m(c)} visitors in ${r} (${O(c,g)}) and Taiwanese made ${m(h)} trips abroad (${O(h,x)}). Top markets: ${st}. Visitors by country, purpose and port of entry, destinations of Taiwanese travellers, and trends since ${A[0]}.`,et=`<div>Sources: Tourism Administration, Ministry of Transportation and Communications, tourism statistics open data (yearly); monthly airport passengers from the Civil Aeronautics Administration. Checked daily.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):b.JA?(tt=`\\u53F0\\u6E7E\\u306E\\u65C5\\u5BA2\\u6570\\uFF1A${r}\\u5E74\\u306E\\u8A2A\\u53F0\\u5BA2 ${v(c/1e4,",.0f")}\\u4E07\\u4EBA\\u3001\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD ${v(h/1e4,",.0f")}\\u4E07\\u4EBA\\uFF5CTaiwan Data`,nt=`\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72\\u306E\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${r}\\u5E74\\u306E\\u8A2A\\u53F0\\u5BA2\\u306F ${m(c)}\\u4EBA\\uFF08${O(c,g)}\\uFF09\\u3001\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD\\u8005\\u306F ${m(h)}\\u4EBA\\uFF08${O(h,x)}\\uFF09\\u3002\\u7A7A\\u6E2F\\u5225\\u306E\\u65C5\\u5BA2\\u6570\\u3001\\u4E3B\\u306A\\u5C45\\u4F4F\\u56FD\\u30FB\\u5730\\u57DF\\uFF08${st}\\uFF09\\u3001\\u8A2A\\u53F0\\u76EE\\u7684\\u3001\\u5165\\u56FD\\u5730\\u70B9\\u3001\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148\\u3001${A[0]}\\u5E74\\u4EE5\\u964D\\u306E\\u63A8\\u79FB\\u3002`,et=`<div>\\u51FA\\u5178\\uFF1A\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72 \\u89B3\\u5149\\u7D71\\u8A08\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\uFF08\\u5E74\\u6B21\\uFF09\\u3001\\u7A7A\\u6E2F\\u306E\\u6708\\u5225\\u65C5\\u5BA2\\u6570\\u306F\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u3002\\u6BCE\\u65E5\\u78BA\\u8A8D\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002</div>\n    <div>${ct.FOOT}</div>`):b.KO?(tt=`\\uB300\\uB9CC \\uC5EC\\uAC1D \\uC218: ${r}\\uB144 \\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D ${v(c/1e4,",.0f")}\\uB9CC \\uBA85, \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D ${v(h/1e4,",.0f")}\\uB9CC \\uBA85 | Taiwan Data`,nt=`\\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C \\uCD5C\\uC2E0 \\uD1B5\\uACC4: ${r}\\uB144 \\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D\\uC740 ${m(c)}\\uBA85(${O(c,g)}), \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790\\uB294 ${m(h)}\\uBA85(${O(h,x)}). \\uACF5\\uD56D\\uBCC4 \\uC5EC\\uAC1D \\uC218, \\uC8FC\\uC694 \\uAC70\\uC8FC \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED(${st}), \\uBC29\\uBB38 \\uBAA9\\uC801, \\uC785\\uAD6D \\uC9C0\\uC810, \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0, ${A[0]}\\uB144 \\uC774\\uD6C4 \\uCD94\\uC774.`,et=`<div>\\uCD9C\\uCC98: \\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C \\uAD00\\uAD11\\uD1B5\\uACC4 \\uACF5\\uACF5\\uB370\\uC774\\uD130(\\uC5F0\\uAC04), \\uACF5\\uD56D \\uC6D4\\uBCC4 \\uC5EC\\uAC1D \\uC218\\uB294 \\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D. \\uB9E4\\uC77C \\uD655\\uC778\\uD569\\uB2C8\\uB2E4.</div>\n    <div>${dt.FOOT}</div>`):(tt=`\\u53F0\\u7063\\u65C5\\u5BA2\\u4EBA\\u6B21\\uFF1A${r} \\u5E74\\u4F86\\u53F0 ${v(c/1e4,",.0f")} \\u842C\\u4EBA\\u6B21\\u3001\\u51FA\\u570B ${v(h/1e4,",.0f")} \\u842C\\u4EBA\\u6B21\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA`,nt=`\\u89C0\\u5149\\u7F72\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${r} \\u5E74\\u4F86\\u53F0\\u65C5\\u5BA2 ${m(c)} \\u4EBA\\u6B21\\uFF08${O(c,g)}\\uFF09\\uFF0C\\u570B\\u4EBA\\u51FA\\u570B ${m(h)} \\u4EBA\\u6B21\\uFF08${O(h,x)}\\uFF09\\u3002\\u5404\\u6A5F\\u5834\\u65C5\\u5BA2\\u3001\\u4E3B\\u8981\\u4F86\\u6E90\\u5730${st}\\uFF1B\\u4F86\\u53F0\\u76EE\\u7684\\u3001\\u5165\\u5883\\u6E2F\\u53E3\\u3001\\u570B\\u4EBA\\u51FA\\u570B\\u76EE\\u7684\\u5730\\u8207 ${A[0]} \\u5E74\\u4EE5\\u4F86\\u8DA8\\u52E2\\u3002`,et=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u4EA4\\u901A\\u90E8\\u89C0\\u5149\\u7F72\\u89C0\\u5149\\u7D71\\u8A08\\u958B\\u653E\\u8CC7\\u6599\\uFF08\\u6BCF\\u5E74\\uFF09\\uFF1B\\u6BCF\\u6708\\u6A5F\\u5834\\u65C5\\u5BA2\\u4F86\\u81EA\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u3002\\u6BCF\\u5929\\u6AA2\\u67E5\\u4E00\\u6B21\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`);let Hn=`<div class="wrap">\n  <div class="top">${P}${j}</div>\n  ${Pn}\n  <div class="grid">${M}${f}${$}${Sn}${it[it.length-1]}</div>\n  ${Ln}\n  <div class="grid">${it.slice(0,-1).join("")}</div>\n  <footer>\n    ${et}\n  </footer>\n</div>`;return{title:tt,desc:nt,url:`${oe}/${re[b.LANG]}tourism/`,style:Cn,wrap:Hn,json:Dn}}(async function(){try{let t=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?tourism\\/$/);if(!t)return;let n={en:"en",jp:"ja",kr:"ko"}[t[1]]||"zh",e=document.getElementById("tv-data"),i=document.querySelector(".wrap");if(!e||!i)return;let o=f=>fetch("/data/"+f,{cache:"no-cache"}).then($=>$.ok&&!($.headers.get("content-type")||"").includes("html")?$.text():null).catch(()=>null),s=["segments.csv","airports.csv","loadfactor.csv"],d=["inbound.csv","outbound.csv","totals.csv","purpose.csv","ports.csv"],l=await Promise.all([...s.map(f=>o("flights/"+f)),...d.map(f=>o("travel/"+f))]);if(l.slice(3).some(f=>!f)||!l[0])return;let r={routes:{}},c={};s.forEach((f,$)=>{r[f]=l[$]}),d.forEach((f,$)=>{c[f]=l[3+$]}),Ct(n);let h=await o("world-map.json");if(!h)return;let g=gn(r),x=wn(hn(h),kn(c),g),w=Object.keys(g.seg).filter(f=>f.length===7).sort().pop()||"",S=document.querySelector("#mpick option[selected]");if(x.json===e.textContent&&(!S||S.value===w))return;let M=document.createElement("div");M.innerHTML=x.wrap;let P=M.firstElementChild;if(!P)return;i.replaceWith(P),e.textContent=x.json,document.title=x.title;for(let[f,$]of[[\'meta[name="description"]\',x.desc],[\'meta[property="og:description"]\',x.desc],[\'meta[property="og:title"]\',x.title]]){let j=document.querySelector(f);j&&j.setAttribute("content",$)}for(let f of[zt,Gt]){let $=document.createElement("script");$.textContent=f.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild($)}}catch(t){console.log("\\u65C5\\u5BA2\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",t)}})();})();\n';

// src/index.js
var TYPES2 = { json: "application/json; charset=utf-8", csv: "text/csv; charset=utf-8", js: "text/javascript; charset=utf-8", png: "image/png", ods: "application/vnd.oasis.opendocument.spreadsheet" };
var LIVE = { "data/power/live.js": client_power_default, "data/home/live.js": client_home_default, "data/reservoir/live.js": client_reservoir_default, "data/births/live.js": client_births_default, "data/flights/live.js": client_flights_default, "data/tourism/live.js": client_travel_default };
var PAGES = { "/": "home", "/en/": "home", "/jp/": "home", "/kr/": "home", "/power/": "power", "/en/power/": "power", "/jp/power/": "power", "/kr/power/": "power", "/flights/": "flights", "/en/flights/": "flights", "/jp/flights/": "flights", "/kr/flights/": "flights", "/tourism/": "tourism", "/en/tourism/": "tourism", "/jp/tourism/": "tourism", "/kr/tourism/": "tourism" };
async function read(env, key) {
  const o = await env.SITE.get(key);
  if (o) return o.text();
  const r = await fetch(ORIGIN + "/" + key, { cf: { cacheTtl: 0 } });
  if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) return null;
  return (await r.text()).replace(/^﻿/, "");
}
var src_default = {
  async scheduled(event, env, ctx) {
    const t = new Date(event.scheduledTime);
    const h = t.getUTCHours(), m = t.getUTCMinutes();
    const log = (name) => [(s) => console.log(name, "ok", JSON.stringify(s)), (e) => console.log(name, "\u5931\u6557\uFF08\u6CBF\u7528\u4E0A\u4E00\u6B21\uFF09\uFF1A", String(e))];
    const rd = (k) => read(env, k);
    const cron = event.cron || "";
    if (cron === "* * * * *" && m % 5 !== 0) {
      ctx.waitUntil(renderNext(env, rd).then(...log("\u9810\u5148\u756B\u9801")));
      return;
    }
    if (cron.includes("/5") || cron === "* * * * *") {
      if (m % 10 < 5) ctx.waitUntil(updateFlights(env, rd).then(...log("\u822A\u73ED")));
      else ctx.waitUntil(updateTravel(env).then((s) => s === "\u89C0\u5149\u7F72\uFF1A\u4ECA\u5929\u90FD\u6AA2\u67E5\u904E\u4E86" ? updateFlights(env, rd) : s).then(...log("\u89C0\u5149/\u822A\u73ED")));
      return;
    }
    if (m < 20) ctx.waitUntil(update(env).then(...log("\u6C34\u5EAB")));
    else if (m >= 50) {
      ctx.waitUntil(updateBirths(env, rd).then(...log("\u51FA\u751F\u6B7B\u4EA1")));
      ctx.waitUntil(updateAlert(env, rd, h % 3 === 0).then(...log("\u6C34\u60C5\u71C8\u865F")));
    } else if (m < 35) {
      const part2 = h % 6 === 1 ? "reserve" : "daily";
      ctx.waitUntil(updatePower(env, rd, part2).then(...log("\u96FB\u529B " + part2)));
    } else {
      ctx.waitUntil(updatePower(env, rd, "live").then(...log("\u96FB\u529B\u5373\u6642")));
      if (h === 16) ctx.waitUntil(backup(env).then(...log("\u5099\u4EFD")));
    }
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path.startsWith("/data/")) {
      const key = path.slice(1);
      const ext = key.slice(key.lastIndexOf(".") + 1);
      const head = { "content-type": TYPES2[ext], "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" };
      if (LIVE[key]) return new Response(LIVE[key], { headers: head });
      if (TYPES2[ext] && !key.includes("..")) {
        const r = await fromR2(env, ctx, url.origin, key, head, 300);
        if (r) return r;
      }
    }
    const kind = PAGES[path] || (/^\/(?:(?:en|jp|kr)\/)?reservoir\/\d+\/$/.test(path) ? "reservoir" : /^\/(?:(?:en|jp|kr)\/)?births\/(?:[a-z-]+\/)?$/.test(path) ? "births" : null);
    if (kind && (request.method === "GET" || request.method === "HEAD")) {
      const r = await fromR2(env, ctx, url.origin, pageKey(path.slice(1)), {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-frame-options": "SAMEORIGIN",
        "permissions-policy": "camera=(), microphone=(), geolocation=()"
      }, 60);
      if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r;
    }
    const res = await fetch(request);
    if (kind && (res.headers.get("content-type") || "").includes("text/html")) {
      const tag = '<script src="/data/' + kind + '/live.js" defer><\/script>';
      return new HTMLRewriter().on("body", { element(el) {
        el.append(tag, { html: true });
      } }).transform(res);
    }
    return res;
  }
};
async function fromR2(env, ctx, origin, key, head, ttl) {
  const ck = new Request(origin + "/__r2/" + key);
  const cache = caches.default;
  const hit = await cache.match(ck);
  if (hit) return new Response(hit.body, { headers: { ...head, "last-modified": hit.headers.get("last-modified") || "" } });
  const o = await env.SITE.get(key);
  if (!o) return null;
  const buf = await o.arrayBuffer(), lm = o.uploaded.toUTCString();
  ctx.waitUntil(cache.put(ck, new Response(buf, { headers: { "content-type": head["content-type"] || "application/octet-stream", "cache-control": "public, max-age=" + ttl, "last-modified": lm } })));
  return new Response(buf, { headers: { ...head, "last-modified": lm } });
}
export {
  src_default as default
};
