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
      await new Promise((ok) => setTimeout(ok, 5e3 * (i + 1)));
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
  const area = (info[id] || {})["\u5730\u5340\u5225"] || "";
  for (const [k, n] of [["\u5317", "\u5317\u90E8"], ["\u4E2D", "\u4E2D\u90E8"], ["\u5357", "\u5357\u90E8"], ["\u6771", "\u6771\u90E8"], ["\u6F8E\u6E56", "\u6F8E\u6E56"]]) if (area.includes(k)) return n;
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
    const [dt, d] = daily[id] || [null, {}];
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
      daily_date: dt ? dt.date : null,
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
  let n = 0;
  for (const path of [...BACKUP, "data/power/hourly/" + month + ".csv", "data/history.csv", "data/latest.json"]) {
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
    neg = v < 0 && Number(s.replace(/[^1-9]/g, "")) !== 0 ? true : Object.is(v, -0) || v < 0;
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
function csvCell(v) {
  const s = String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
var writeCSV = (head, rows) => [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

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
      await new Promise((ok) => setTimeout(ok, 3e3 * (i + 1)));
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
  const rows = old ? old.trimEnd().split(/\r?\n/).map(splitCSV) : [["time", ...FUELS]];
  if (!rows.slice(1).some((r) => r[0] === t)) {
    rows.push([t, ...FUELS.map((k) => fmt(tot[k], ".1f"))]);
    const body = rows.slice(1).sort((a, b) => a.join("\0") < b.join("\0") ? -1 : 1);
    await env.SITE.put(key, writeCSV(rows[0], body));
  }
  return { time: t, units: units.length };
}
async function table(name, n) {
  const lines = (await get(name)).split(/\r?\n/).slice(1);
  const out = /* @__PURE__ */ new Map();
  for (const line of lines) {
    if (!line) continue;
    const r = splitCSV(line);
    if (!/^\d{8}$/.test((r[0] || "").trim())) continue;
    out.set(`${r[0].slice(0, 4)}-${r[0].slice(4, 6)}-${r[0].slice(6, 8)}`, r.slice(1, 1 + n).map(num2));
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
async function tables(env, read2, part) {
  const out = {};
  if (part === "daily") {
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
async function updatePower(env, read2, part) {
  return part === "live" ? live(env, read2) : tables(env, read2, part);
}

// build/client_power.txt
var client_power_default = '(()=>{var J={bb:{W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]]},power:{FUELS:[["lng","\\u71C3\\u6C23","Gas (LNG)","LNG\\u706B\\u529B","#f28e2b"],["coal","\\u71C3\\u7164","Coal","\\u77F3\\u70AD\\u706B\\u529B","#9c755f"],["nuclear","\\u6838\\u80FD","Nuclear","\\u539F\\u5B50\\u529B","#b07aa1"],["cogen","\\u6C7D\\u96FB\\u5171\\u751F","Cogeneration","\\u30B3\\u30FC\\u30B8\\u30A7\\u30CD","#bab0ac"],["oil","\\u71C3\\u6CB9","Oil","\\u77F3\\u6CB9\\u706B\\u529B","#e15759"],["solar","\\u592A\\u967D\\u80FD","Solar","\\u592A\\u967D\\u5149","#edc948"],["wind","\\u98A8\\u529B","Wind","\\u98A8\\u529B","#76b7b2"],["hydro","\\u6C34\\u529B","Hydro","\\u6C34\\u529B","#4e79a7"],["other","\\u5176\\u4ED6\\u518D\\u751F\\u80FD\\u6E90","Other renewables","\\u305D\\u306E\\u4ED6\\u518D\\u30A8\\u30CD","#59a14f"],["storage","\\u5132\\u80FD","Storage","\\u84C4\\u96FB\\uFF08\\u63DA\\u6C34\\u30FB\\u96FB\\u6C60\\uFF09","#ff9da7"]],RENEW:["hydro","other","solar","wind"],FUELS_KO:{lng:"\\uAC00\\uC2A4(LNG)",coal:"\\uC11D\\uD0C4",nuclear:"\\uC6D0\\uC790\\uB825",cogen:"\\uC5F4\\uBCD1\\uD569",oil:"\\uC11D\\uC720",solar:"\\uD0DC\\uC591\\uAD11",wind:"\\uD48D\\uB825",hydro:"\\uC218\\uB825",other:"\\uAE30\\uD0C0 \\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0",storage:"\\uC5D0\\uB108\\uC9C0\\uC800\\uC7A5(\\uC591\\uC218\\xB7\\uBC30\\uD130\\uB9AC)"},LIGHTS:[["G","\\u7DA0\\u71C8","\\u4F9B\\u96FB\\u5145\\u88D5","Green","Ample supply","#2e9e5b","\\u7DD1","\\u4F9B\\u7D66\\u306B\\u4F59\\u88D5"],["Y","\\u9EC3\\u71C8","\\u4F9B\\u96FB\\u5403\\u7DCA","Yellow","Tight supply","#e2b600","\\u9EC4","\\u9700\\u7D66\\u3072\\u3063\\u8FEB"],["O","\\u6A58\\u71C8","\\u4F9B\\u96FB\\u8B66\\u6212","Orange","Supply warning","#f08a24","\\u6A59","\\u9700\\u7D66\\u8B66\\u6212"],["R","\\u7D05\\u71C8","\\u9650\\u96FB\\u8B66\\u6212","Red","Rationing warning","#d93c3c","\\u8D64","\\u96FB\\u529B\\u5236\\u9650\\u8B66\\u6212"],["B","\\u9ED1\\u71C8","\\u9650\\u96FB\\u6E96\\u5099","Black","Rationing ready","#222222","\\u9ED2","\\u96FB\\u529B\\u5236\\u9650\\u6E96\\u5099"]],LIGHTS_KO:{G:["\\uCD08\\uB85D","\\uACF5\\uAE09 \\uC5EC\\uC720"],Y:["\\uB178\\uB791","\\uACF5\\uAE09 \\uBE60\\uB4EF"],O:["\\uC8FC\\uD669","\\uACF5\\uAE09 \\uACBD\\uACC4"],R:["\\uBE68\\uAC15","\\uC81C\\uD55C\\uC1A1\\uC804 \\uACBD\\uACC4"],B:["\\uAC80\\uC815","\\uC81C\\uD55C\\uC1A1\\uC804 \\uC900\\uBE44"]},PLANTS_EN:{\\u5927\\u6F6D:"Datan",\\u53F0\\u4E2D:"Taichung",\\u8208\\u9054:"Hsinta",\\u6797\\u53E3:"Linkou",\\u5927\\u6797:"Talin",\\u901A\\u9704:"Tunghsiao",\\u5357\\u90E8:"Nanbu",\\u548C\\u5E73:"Ho-Ping",\\u9EA5\\u5BEE:"Mailiao",\\u5354\\u548C:"Hsieh-ho",\\u6D77\\u6E56:"Haihu",\\u65B0\\u6843:"Hsin-Tao",\\u570B\\u5149:"Kuo Kuang",\\u661F\\u5F70:"Star Energy Changhua",\\u661F\\u5143:"Star Energy Yuan",\\u5609\\u60E0:"Chiahui",\\u8C50\\u5FB7:"Fengde",\\u6C7D\\u96FB\\u5171\\u751F:"Cogeneration plants",\\u6838\\u4E8C:"Kuosheng (gas turbines)",\\u6838\\u4E09:"Maanshan (gas turbines)",\\u6F8E\\u6E56\\u5C16\\u5C71:"Penghu Jianshan",\\u91D1\\u9580\\u5854\\u5C71:"Kinmen Tashan",\\u99AC\\u7956\\u73E0\\u5C71:"Matsu Zhushan",\\u96E2\\u5CF6\\u5176\\u5B83:"Other islands",\\u660E\\u6F6D:"Mingtan",\\u5927\\u89C0\\u4E8C:"Takuan II",\\u5927\\u89C0\\u4E00:"Takuan I",\\u5FB7\\u57FA:"Techi",\\u9752\\u5C71:"Chingshan",\\u8C37\\u95DC:"Kukuan",\\u5929\\u8F2A:"Tienlun",\\u99AC\\u978D:"Ma-an",\\u5353\\u862D:"Zhuolan",\\u842C\\u5927:"Wanta",\\u9245\\u5DE5:"Chukung",\\u7FE1\\u7FE0:"Feitsui",\\u77F3\\u9580:"Shihmen",\\u66FE\\u6587:"Zengwen",\\u96FB\\u6C60:"Batteries",\\u5176\\u5B83\\u8CFC\\u96FB\\u592A\\u967D\\u80FD:"Other solar (purchased)",\\u5176\\u5B83\\u8CFC\\u96FB\\u98A8\\u529B:"Other wind (purchased)",\\u5F70\\u6FF1\\u5149:"Changbin Solar",\\u5357\\u9E7D\\u5149:"Nanyan Solar"},PLANTS_KO:{\\u6C7D\\u96FB\\u5171\\u751F:"\\uC5F4\\uBCD1\\uD569 \\uBC1C\\uC804\\uC18C",\\u5176\\u5B83\\u8CFC\\u96FB\\u592A\\u967D\\u80FD:"\\uAE30\\uD0C0 \\uD0DC\\uC591\\uAD11(\\uAD6C\\uB9E4)",\\u5176\\u5B83\\u8CFC\\u96FB\\u98A8\\u529B:"\\uAE30\\uD0C0 \\uD48D\\uB825(\\uAD6C\\uB9E4)",\\u96FB\\u6C60:"\\uBC30\\uD130\\uB9AC",\\u96E2\\u5CF6\\u5176\\u5B83:"\\uAE30\\uD0C0 \\uC12C \\uC9C0\\uC5ED",\\u6838\\u4E8C:"\\uAD88\\uC131(\\uAC00\\uC2A4\\uD130\\uBE48)",\\u6838\\u4E09:"\\uB9C8\\uC548\\uC0B0(\\uAC00\\uC2A4\\uD130\\uBE48)"},JA_TXT:{" (":"\\uFF08",")":"\\uFF09"," (solar ":"\\uFF08\\u592A\\u967D\\u5149 "," \\xB7 coal ":"\\u30FB\\u77F3\\u70AD "," \\xB7 gas ":"\\u30FBLNG "," \\xB7 renewables ":"\\u30FB\\u518D\\u30A8\\u30CD ",", renewables ":"\\u3001\\u518D\\u30A8\\u30CD ",": ":"\\uFF1A",": operating reserve ":"\\uFF1A\\u4E88\\u5099\\u7387 ",": peak demand ":"\\uFF1A\\u6700\\u5927\\u96FB\\u529B "," (same day last year ":"\\uFF08\\u524D\\u5E74\\u540C\\u65E5 ","1 year":"1\\u5E74","90 days":"90\\u65E5",All:"\\u3059\\u3079\\u3066",h:"\\u6642","Daily operating reserve at peak":"\\u65E5\\u5225\\u306E\\u30D4\\u30FC\\u30AF\\u6642\\u4E88\\u5099\\u7387","Daily peak demand":"\\u65E5\\u5225\\u6700\\u5927\\u96FB\\u529B","Electricity used each month":"\\u6708\\u5225\\u306E\\u96FB\\u529B\\u4F7F\\u7528\\u91CF","Generation mix by hour today":"\\u4ECA\\u65E5\\u306E\\u6642\\u9593\\u5225\\u96FB\\u6E90\\u69CB\\u6210","Homes and businesses":"\\u6C11\\u751F\\u7528\\uFF08\\u5BB6\\u5EAD\\u30FB\\u696D\\u52D9\\uFF09",Industry:"\\u7523\\u696D\\u7528","Hover or tap a bar for each month (TWh)":"\\u68D2\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u6708\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A\\uFF08\\u5358\\u4F4D\\uFF1A\\u5104kWh\\uFF09","Hover or tap a bar for that hour (GW)":"\\u68D2\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u6642\\u9593\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A\\uFF08\\u5358\\u4F4D\\uFF1A\\u4E07kW\\uFF09","Hover or tap the chart to see each day (GW)":"\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u65E5\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A\\uFF08\\u5358\\u4F4D\\uFF1A\\u4E07kW\\uFF09","Hover or tap the chart to see each day":"\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u65E5\\u5225\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","Lights follow Taipower\\u2019s rules: reserve margin 10% or more is green, 6\\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.":"\\u30E9\\u30F3\\u30D7\\u306F\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u57FA\\u6E96\\u306B\\u3088\\u308B\\uFF1A\\u4E88\\u5099\\u738710%\\u4EE5\\u4E0A\\u306F\\u7DD1\\u30016\\uFF5E10%\\u306F\\u9EC4\\u30016%\\u672A\\u6E80\\u306F\\u6A59\\u3001\\u4E88\\u5099\\u529B90\\u4E07kW\\u4EE5\\u4E0B\\u306F\\u8D64\\u300150\\u4E07kW\\u4EE5\\u4E0B\\u306F\\u9ED2\\u3002\\u5358\\u4F4D\\uFF1A\\u4E07kW\\u3002",Load:"\\u7A3C\\u50CD\\u7387","Monthly industrial and residential use":"\\u6708\\u5225\\u306E\\u7523\\u696D\\u7528\\u30FB\\u6C11\\u751F\\u7528\\u96FB\\u529B","Next 7 days (Taipower forecast)":"\\u4ECA\\u5F8C1\\u9031\\u9593\\uFF08\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u898B\\u901A\\u3057\\uFF09","Operating reserve each day":"\\u65E5\\u5225\\u306E\\u4E88\\u5099\\u7387","Output (GW)":"\\u51FA\\u529B\\uFF08\\u4E07kW\\uFF09","Past year":"\\u76F4\\u8FD11\\u5E74","Peak demand each day":"\\u65E5\\u5225\\u306E\\u6700\\u5927\\u96FB\\u529B","Peak demand":"\\u6700\\u5927\\u96FB\\u529B",Period:"\\u671F\\u9593",Plant:"\\u767A\\u96FB\\u6240","Power demand right now":"\\u3044\\u307E\\u306E\\u96FB\\u529B\\u9700\\u8981","Power plants right now":"\\u767A\\u96FB\\u6240\\u5225\\u306E\\u3044\\u307E\\u306E\\u51FA\\u529B","Power supply light":"\\u96FB\\u529B\\u9700\\u7D66\\u30E9\\u30F3\\u30D7","Reserve ":"\\u4E88\\u5099\\u529B ",Reserve:"\\u4E88\\u5099\\u7387","Reserve margin at each day\\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.":"\\u6BCE\\u65E5\\u306E\\u30D4\\u30FC\\u30AF\\u6642\\u306E\\u4E88\\u5099\\u7387\\uFF08\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u5B9F\\u7E3E\\uFF09\\u3002\\u7834\\u7DDA\\u306F\\u9EC4\\uFF0810%\\uFF09\\u3068\\u6A59\\uFF086%\\uFF09\\u306E\\u5883\\u76EE\\u3002","Same day a year earlier":"\\u524D\\u5E74\\u540C\\u65E5","Sum of Taipower daily industrial and residential use; complete months only.":"\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u65E5\\u5225\\u306E\\u7523\\u696D\\u7528\\u30FB\\u6C11\\u751F\\u7528\\u96FB\\u529B\\u91CF\\u306E\\u5408\\u8A08\\u3002\\u30C7\\u30FC\\u30BF\\u304C\\u305D\\u308D\\u3063\\u305F\\u6708\\u306E\\u307F\\u3002","Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.":"\\u5168\\u767A\\u96FB\\u6A5F\\u306E\\u9001\\u96FB\\u7AEF\\u51FA\\u529B\\u306E\\u5408\\u8A08\\u3002\\u53F0\\u6E7E\\u96FB\\u529B\\u306F10\\u5206\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3001\\u3053\\u306E\\u30DA\\u30FC\\u30B8\\u306F1\\u6642\\u9593\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3002\\u6C11\\u9593\\u767A\\u96FB\\u6240\\uFF08IPP\\uFF09\\u306F\\u540C\\u3058\\u71C3\\u6599\\u306B\\u542B\\u3080\\u3002","Today\\u2019s generation, hour by hour":"\\u4ECA\\u65E5\\u306E\\u6642\\u9593\\u5225\\u767A\\u96FB\\u91CF",Type:"\\u7A2E\\u985E","Units at the same plant are combined. Load = output \\xF7 installed capacity.":"\\u540C\\u3058\\u767A\\u96FB\\u6240\\u306E\\u767A\\u96FB\\u6A5F\\u306F\\u5408\\u7B97\\u3002\\u7A3C\\u50CD\\u7387\\uFF1D\\u51FA\\u529B\\xF7\\u8A2D\\u5099\\u5BB9\\u91CF\\u3002","We record the generation mix every hour; the chart appears once today has 3 hours of records.":"\\u5F53\\u30B5\\u30A4\\u30C8\\u306F1\\u6642\\u9593\\u3054\\u3068\\u306B\\u96FB\\u6E90\\u69CB\\u6210\\u3092\\u8A18\\u9332\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002\\u4ECA\\u65E5\\u306E\\u8A18\\u9332\\u304C3\\u6642\\u9593\\u5206\\u305F\\u307E\\u308B\\u3068\\u30B0\\u30E9\\u30D5\\u3092\\u8868\\u793A\\u3057\\u307E\\u3059\\u3002","operating reserve":"\\u4E88\\u5099\\u7387"},KO_TXT:{" (":" (",")":")"," (solar ":" (\\uD0DC\\uC591\\uAD11 "," \\xB7 coal ":" \\xB7 \\uC11D\\uD0C4 "," \\xB7 gas ":" \\xB7 \\uAC00\\uC2A4 "," \\xB7 renewables ":" \\xB7 \\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0 ",", renewables ":", \\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0 ",": ":": ",": operating reserve ":": \\uC6B4\\uC601\\uC608\\uBE44\\uC728 ",": peak demand ":": \\uCD5C\\uB300\\uC804\\uB825 "," (same day last year ":" (\\uC791\\uB144 \\uAC19\\uC740 \\uB0A0 ","1 year":"1\\uB144","90 days":"90\\uC77C",All:"\\uC804\\uCCB4",h:"\\uC2DC","Daily operating reserve at peak":"\\uC77C\\uBCC4 \\uD53C\\uD06C \\uC2DC\\uAC04 \\uC6B4\\uC601\\uC608\\uBE44\\uC728","Daily peak demand":"\\uC77C\\uBCC4 \\uCD5C\\uB300\\uC804\\uB825","Electricity used each month":"\\uC6D4\\uBCC4 \\uC804\\uB825 \\uC0AC\\uC6A9\\uB7C9","Generation mix by hour today":"\\uC624\\uB298 \\uC2DC\\uAC04\\uB300\\uBCC4 \\uC804\\uC6D0 \\uAD6C\\uC131","Homes and businesses":"\\uAC00\\uC815\\xB7\\uC0C1\\uC5C5\\uC6A9",Industry:"\\uC0B0\\uC5C5\\uC6A9","Hover or tap a bar for each month (TWh)":"\\uB9C9\\uB300\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC6D4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4(\\uB2E8\\uC704: \\uC5B5 kWh)","Hover or tap a bar for that hour (GW)":"\\uB9C9\\uB300\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC2DC\\uAC04\\uB300\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4(\\uB2E8\\uC704: \\uB9CC kW)","Hover or tap the chart to see each day (GW)":"\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC77C\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4(\\uB2E8\\uC704: \\uB9CC kW)","Hover or tap the chart to see each day":"\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC77C\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4","Lights follow Taipower\\u2019s rules: reserve margin 10% or more is green, 6\\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.":"\\uC2E0\\uD638\\uB294 \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uAE30\\uC900: \\uC6B4\\uC601\\uC608\\uBE44\\uC728 10% \\uC774\\uC0C1 \\uCD08\\uB85D, 6~10% \\uB178\\uB791, 6% \\uBBF8\\uB9CC \\uC8FC\\uD669, \\uC6B4\\uC601\\uC608\\uBE44\\uB825 90\\uB9CC kW \\uC774\\uD558 \\uBE68\\uAC15, 50\\uB9CC kW \\uC774\\uD558 \\uAC80\\uC815. \\uB2E8\\uC704: \\uB9CC kW.",Load:"\\uAC00\\uB3D9\\uB960","Monthly industrial and residential use":"\\uC6D4\\uBCC4 \\uC0B0\\uC5C5\\uC6A9\\xB7\\uAC00\\uC815\\uC6A9 \\uC804\\uB825","Next 7 days (Taipower forecast)":"\\uD5A5\\uD6C4 1\\uC8FC\\uC77C(\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uC804\\uB9DD)","Operating reserve each day":"\\uC77C\\uBCC4 \\uC6B4\\uC601\\uC608\\uBE44\\uC728","Output (GW)":"\\uCD9C\\uB825(\\uB9CC kW)","Past year":"\\uCD5C\\uADFC 1\\uB144","Peak demand each day":"\\uC77C\\uBCC4 \\uCD5C\\uB300\\uC804\\uB825","Peak demand":"\\uCD5C\\uB300\\uC804\\uB825",Period:"\\uAE30\\uAC04",Plant:"\\uBC1C\\uC804\\uC18C","Power demand right now":"\\uD604\\uC7AC \\uC804\\uB825 \\uC218\\uC694","Power plants right now":"\\uBC1C\\uC804\\uC18C\\uBCC4 \\uD604\\uC7AC \\uCD9C\\uB825","Power supply light":"\\uC804\\uB825 \\uC218\\uAE09 \\uC2E0\\uD638","Reserve ":"\\uC6B4\\uC601\\uC608\\uBE44\\uB825 ",Reserve:"\\uC6B4\\uC601\\uC608\\uBE44\\uC728","Reserve margin at each day\\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.":"\\uB9E4\\uC77C \\uD53C\\uD06C \\uC2DC\\uAC04\\uC758 \\uC6B4\\uC601\\uC608\\uBE44\\uC728(\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uC2E4\\uC801). \\uC810\\uC120\\uC740 \\uB178\\uB791(10%)\\uACFC \\uC8FC\\uD669(6%)\\uC758 \\uACBD\\uACC4\\uC785\\uB2C8\\uB2E4.","Same day a year earlier":"\\uC791\\uB144 \\uAC19\\uC740 \\uB0A0","Sum of Taipower daily industrial and residential use; complete months only.":"\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC\\uC758 \\uC77C\\uBCC4 \\uC0B0\\uC5C5\\uC6A9\\xB7\\uAC00\\uC815\\uC6A9 \\uC804\\uB825\\uB7C9 \\uD569\\uACC4. \\uB370\\uC774\\uD130\\uAC00 \\uBAA8\\uB450 \\uC788\\uB294 \\uB2EC\\uB9CC \\uD45C\\uC2DC\\uD569\\uB2C8\\uB2E4.","Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.":"\\uBAA8\\uB4E0 \\uBC1C\\uC804\\uAE30\\uC758 \\uC1A1\\uC804\\uB2E8 \\uCD9C\\uB825 \\uD569\\uACC4. \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC\\uB294 10\\uBD84\\uB9C8\\uB2E4, \\uC774 \\uD398\\uC774\\uC9C0\\uB294 1\\uC2DC\\uAC04\\uB9C8\\uB2E4 \\uC5C5\\uB370\\uC774\\uD2B8\\uD569\\uB2C8\\uB2E4. \\uBBFC\\uAC04 \\uBC1C\\uC804\\uC18C\\uB294 \\uAC19\\uC740 \\uC5F0\\uB8CC\\uC5D0 \\uD3EC\\uD568\\uD569\\uB2C8\\uB2E4.","Today\\u2019s generation, hour by hour":"\\uC624\\uB298 \\uC2DC\\uAC04\\uB300\\uBCC4 \\uBC1C\\uC804\\uB7C9",Type:"\\uC885\\uB958","Units at the same plant are combined. Load = output \\xF7 installed capacity.":"\\uAC19\\uC740 \\uBC1C\\uC804\\uC18C\\uC758 \\uBC1C\\uC804\\uAE30\\uB294 \\uD569\\uC0B0\\uD588\\uC2B5\\uB2C8\\uB2E4. \\uAC00\\uB3D9\\uB960 = \\uCD9C\\uB825 \\xF7 \\uC124\\uBE44\\uC6A9\\uB7C9.","We record the generation mix every hour; the chart appears once today has 3 hours of records.":"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 1\\uC2DC\\uAC04\\uB9C8\\uB2E4 \\uC804\\uC6D0 \\uAD6C\\uC131\\uC744 \\uAE30\\uB85D\\uD569\\uB2C8\\uB2E4. \\uC624\\uB298 \\uAE30\\uB85D\\uC774 3\\uC2DC\\uAC04 \\uBD84 \\uC313\\uC774\\uBA74 \\uADF8\\uB798\\uD504\\uAC00 \\uB098\\uD0C0\\uB0A9\\uB2C8\\uB2E4.","operating reserve":"\\uC6B4\\uC601\\uC608\\uBE44\\uC728"},CSS:`\n[hidden] { display:none !important; }\n.wrap { max-width:1840px; padding-inline:max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); }\n.top, .grid { display:grid; gap:12px; align-items:start; }\n.top > .box, .grid > .box { margin-top:12px; min-width:0; }\n@media (min-width:860px) { .top, .grid { grid-template-columns:1fr 1fr; column-gap:16px; row-gap:0; } }\n@media (min-width:1360px) { .grid { grid-template-columns:1fr 1fr 1fr; } .grid > .wide { grid-column:span 2; } }\n.hero .v { font-size:clamp(34px,9vw,56px); font-weight:700; line-height:1.1; white-space:nowrap; }\n.hero .v small { font-size:16px; color:var(--muted); font-weight:500; margin-left:4px; }\n.hero .sub { font-size:14px; color:var(--muted); }\n.hero .sub b { font-weight:500; color:var(--fg); }\n.chart.bd { max-height:none; }\n:root { --rsv:#4e79a7; --y0:#4e79a7; --y1:#f28e2b; --ind:#4e79a7; --home:#f28e2b; }  /* \\u5E74\\u4EFD\\uFF1A\\u4ECA\\u5E74\\u85CD\\u3001\\u53BB\\u5E74\\u6A58\\uFF08\\u8DDF\\u51FA\\u751F\\u9801\\u4E00\\u6A23\\uFF09 */\n@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --rsv:#7aa6d6; --y0:#7aa6d6; --y1:#f5a05a; --ind:#7aa6d6; --home:#f5a05a; } }\n:root[data-theme="dark"] { --rsv:#7aa6d6; --y0:#7aa6d6; --y1:#f5a05a; --ind:#7aa6d6; --home:#f5a05a; }\n.bd .line.r { stroke:var(--rsv); stroke-width:2; }\n.bd .line.b { stroke:var(--y0); }\n.bd .line.y1 { stroke:var(--y1); stroke-width:2; }\n.bd .dot.b { fill:var(--y0); }\n.bd .th { stroke-width:1.5; stroke-dasharray:4 4; }\n.bd .thl { font-size:11px; font-weight:500; }\n.bd .hit { fill:transparent; }\n.bd .hit:hover, .bd .hit:focus { fill:var(--fg); fill-opacity:.06; outline:none; }\n.bd .lab { font-size:12px; font-weight:700; fill:var(--fg); }\n.legend { flex-wrap:wrap; }\n.legend .sq { width:12px; height:12px; border-radius:3px; display:inline-block; margin-left:8px; }\n.legend .sq:first-child { margin-left:0; }\n.legend .k.b { border-color:var(--y0); }\n.legend .k.y1 { border-color:var(--y1); }\n.legend .k.r { border-color:var(--rsv); }\n.tip { font-size:13px; color:var(--muted); margin:2px 0 0; min-height:1.6em; }\n.note { font-size:13px; color:var(--muted); margin:8px 0 0; }\n.seg { display:inline-flex; flex-wrap:wrap; border:1px solid var(--line); border-radius:999px; padding:2px; gap:2px; margin:2px 6px 6px 0; }\n.seg button { font:inherit; font-size:14px; border:0; background:none; color:var(--muted); padding:4px 11px; white-space:nowrap; border-radius:999px; cursor:pointer; }\n.seg button[aria-pressed="true"] { background:var(--fg); color:var(--bg); }\n.mix { display:flex; height:22px; border-radius:6px; overflow:hidden; margin:14px 0 10px; }\n.mix span { display:block; height:100%; }\n.hbars { list-style:none; margin:4px 0 0; padding:0; display:grid; gap:6px; }\n.hbars li { display:grid; grid-template-columns:7.5em 1fr auto; align-items:center; gap:8px; font-size:14px; }\nhtml[lang="en"] .hbars li, html[lang="ja"] .hbars li, html[lang="ko"] .hbars li { grid-template-columns:10em 1fr auto; }\n.hbars .nm { display:flex; align-items:center; gap:6px; overflow:hidden; white-space:nowrap; }\n.hbars .nm i { width:10px; height:10px; border-radius:3px; flex:none; }\n.hbars .track { height:14px; background:var(--chip); border-radius:4px; overflow:hidden; }\n.hbars .fill { display:block; height:100%; border-radius:4px; }\n.hbars .val { text-align:right; white-space:nowrap; min-width:7.5em; }\n.hbars .val small { color:var(--muted); margin-left:6px; display:inline-block; min-width:3.6em; text-align:right; }\n.lamp { width:14px; height:14px; border-radius:50%; display:inline-block; flex:none; box-shadow:0 0 0 1px rgba(0,0,0,.08) inset; }\n.lightnow { display:flex; align-items:center; gap:10px; margin-top:6px; }\n.lightnow .lamp { width:28px; height:28px; }\n.lightnow b { font-size:20px; }\n.fc { margin-top:14px; }\n.fc td { white-space:nowrap; }\n.fc th { white-space:normal; vertical-align:bottom; }\n.fc td .lamp { vertical-align:-2px; margin-right:6px; }\n.pl td:nth-child(2) i { width:10px; height:10px; border-radius:3px; display:inline-block; margin-right:6px; vertical-align:0; }\n.pl td.nt { color:var(--muted); font-size:13px; white-space:normal; }\n.pl td, .pl th { white-space:nowrap; }\n.pl td.r { color:var(--muted); width:2.2em; }\n.plwrap { overflow-x:auto; }\n@media (max-width:520px) { .pl .nt, .fc .rs { display:none; } }\ndetails.more summary { margin-top:8px; font-size:14px; font-weight:500; color:var(--fg); }\n`,JS:`<script>\n(function () {\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  document.querySelectorAll("[data-swap]").forEach(function (grp) {\n    var box = grp.closest(".box");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        box.querySelectorAll("[data-pane]").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== b.getAttribute("data-k"); });\n      });\n    });\n  });\n})();\n<\\/script>`,WEEK:"\\u4E00\\u4E8C\\u4E09\\u56DB\\u4E94\\u516D\\u65E5",WEEK_JA:"\\u6708\\u706B\\u6C34\\u6728\\u91D1\\u571F\\u65E5",WEEK_KO:"\\uC6D4\\uD654\\uC218\\uBAA9\\uAE08\\uD1A0\\uC77C",WEEK_EN:["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]},ja:{FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},ko:{FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"}},en:{COUNTIES:{\\u57FA\\u9686\\u5E02:"Keelung",\\u81FA\\u5317\\u5E02:"Taipei",\\u65B0\\u5317\\u5E02:"New Taipei",\\u6843\\u5712\\u5E02:"Taoyuan",\\u65B0\\u7AF9\\u5E02:"Hsinchu City",\\u65B0\\u7AF9\\u7E23:"Hsinchu County",\\u82D7\\u6817\\u7E23:"Miaoli",\\u81FA\\u4E2D\\u5E02:"Taichung",\\u5F70\\u5316\\u7E23:"Changhua",\\u5357\\u6295\\u7E23:"Nantou",\\u96F2\\u6797\\u7E23:"Yunlin",\\u5609\\u7FA9\\u5E02:"Chiayi City",\\u5609\\u7FA9\\u7E23:"Chiayi County",\\u81FA\\u5357\\u5E02:"Tainan",\\u9AD8\\u96C4\\u5E02:"Kaohsiung",\\u5C4F\\u6771\\u7E23:"Pingtung",\\u5B9C\\u862D\\u7E23:"Yilan",\\u82B1\\u84EE\\u7E23:"Hualien",\\u81FA\\u6771\\u7E23:"Taitung",\\u6F8E\\u6E56\\u7E23:"Penghu",\\u91D1\\u9580\\u7E23:"Kinmen",\\u9023\\u6C5F\\u7E23:"Lienchiang (Matsu)"}}};var fe=e=>e.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function ge(e,t){let a=Math.abs(e),n=a.toFixed(t),o=a*10**t,i=o-Math.floor(o);if(i<.4999||i>.5001)return n;let g=Math.abs(e).toFixed(Math.min(100,t+30)),s=g.slice(g.indexOf(".")+1+t);if(/^50*$/.test(s)){let l=g.slice(0,g.indexOf(".")+(t?1+t:0));n=Number(l.replace(".","").slice(-1))%2===0?l:Math.abs(e).toFixed(t)}return n}function Je(e,t=6){if(t===6&&e>=1e-4&&e<1e6){let s=String(e);if(!s.includes("e")&&s.replace(".","").replace(/^0+/,"").length<=6)return s;let l=Math.floor(Math.log10(e));10**l>e?l--:10**(l+1)<=e&&l++;let b=ge(e,5-l);if(b.indexOf(".")<0?b.length<=6:b.indexOf(".")<=6)return b.includes(".")&&(b=b.replace(/0+$/,"").replace(/\\.$/,"")),b}if(e===0)return Object.is(e,-0)?"-0":"0";if(!Number.isFinite(e))return e>0?"inf":e<0?"-inf":"nan";let a=e<0;e=Math.abs(e);let[n,o]=e.toExponential(t-1).split("e"),i=Number(o),g;return i>=-4&&i<t?(g=ge(e,t-1-i),g.includes(".")&&(g=g.replace(/0+$/,"").replace(/\\.$/,""))):g=(n.includes(".")?n.replace(/0+$/,"").replace(/\\.$/,""):n)+"e"+(i<0?"-":"+")+String(Math.abs(i)).padStart(2,"0"),(a?"-":"")+g}var xe=new Map;function r(e,t){let a=xe.get(t);if(!a){if(a=t.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!a)throw new Error("fmt spec "+t);xe.set(t,a)}let[,n,o,i,g,s]=a,l,b=e<0||Object.is(e,-0);if(s==="f"||s==="%"){let y=s==="%"?e*100:e;if(l=ge(y,g===void 0?6:Number(g)),b=y<0&&Number(l.replace(/[^1-9]/g,""))!==0?!0:Object.is(y,-0)||y<0,i){let[x,w]=l.split(".");l=fe(x)+(w!==void 0?"."+w:"")}s==="%"&&(l+="%")}else if(s==="g"){if(l=Je(Math.abs(e),g===void 0?6:Math.max(1,Number(g))),i){let[y,x]=l.split(".");l=(y.includes("e")?y:fe(y))+(x!==void 0?"."+x:"")}}else{if(!Number.isInteger(e))throw new Error("fmt int "+e+" "+t);l=String(Math.abs(e)),i&&(l=fe(l))}return b&&(l="-"+l),o&&l.length<Number(o)&&(l=n?b?"-"+l.slice(1).padStart(Number(o)-1,"0"):l.padStart(Number(o),"0"):l.padStart(Number(o))),l}var O=e=>String(e).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;");function ee(e){if(!e)return[];let t=e.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(n=>n.length);if(!t.length)return[];let a=we(t[0]);return t.slice(1).map(n=>{let o=we(n),i={};return a.forEach((g,s)=>i[g]=o[s]===void 0?"":o[s]),i})}function we(e){if(!e.includes(\'"\'))return e.split(",");let t=[],a="",n=!1;for(let o=0;o<e.length;o++){let i=e[o];n?i===\'"\'?e[o+1]===\'"\'?(a+=\'"\',o++):n=!1:a+=i:i===\'"\'?n=!0:i===","?(t.push(a),a=""):a+=i}return t.push(a),t}var _=class e{constructor(t,a,n){let o=new Date(Date.UTC(t,a-1,n));this.t=o,this.year=o.getUTCFullYear(),this.month=o.getUTCMonth()+1,this.day=o.getUTCDate()}static iso(t){let[a,n,o]=t.slice(0,10).split("-").map(Number),i=new e(a,n,o);if(i.month!==n||i.day!==o)throw new Error("bad date "+t);return i}weekday(){return(this.t.getUTCDay()+6)%7}add(t){return e.fromT(this.t.getTime()+t*864e5)}static fromT(t){let a=new Date(t);return new e(a.getUTCFullYear(),a.getUTCMonth()+1,a.getUTCDate())}key(){return this.t.getTime()}isoformat(){return`${String(this.year).padStart(4,"0")}-${String(this.month).padStart(2,"0")}-${String(this.day).padStart(2,"0")}`}replaceYear(t){let a=new e(t,this.month,this.day);return a.month===this.month?a:null}};function te(e){let t=0,a=0;for(let n of e){let o=t+n;a+=Math.abs(t)>=Math.abs(n)?t-o+n:n-o+t,t=o}return a&&Number.isFinite(a)?t+a:t}var{W:N,H:C,L:S,R:P,T:W,B:F,MON:ne,PREFIX:ve}=J.bb,f={LANG:"zh",EN:!1,JA:!1,KO:!1};function ke(e){Object.assign(f,{LANG:e,EN:e==="en",JA:e==="ja",KO:e==="ko"})}var Fe=e=>r(e,",");function Ee(e){let t=parseInt(e.slice(0,4),10),a=parseInt(e.slice(5),10);return f.EN?`${ne[a-1]} ${t}`:f.JA?`${t}\\u5E74${a}\\u6708`:f.KO?`${t}\\uB144 ${a}\\uC6D4`:`${t} \\u5E74 ${a} \\u6708`}function ae(e,t,a=4,n=!1){n&&(e=0);let i=(t-e||t||1)/a,g=10**(String(Math.trunc(i)).length-1),s=[1,2,2.5,5,10].map(l=>l*g).find(l=>l>=i);return Math.max(Math.abs(e),Math.abs(t))>=1e4&&(s=[1,2,5,10,20,50,100,200,500,1e3,2e3,5e3,1e4].map(l=>l*1e3).find(l=>l>=s)),e=Math.floor(e/s)*s,t=-Math.floor(-t/s)*s,t===e&&(t=e+s),[e,t,s]}function Te(e,t=!1){if(e=Math.trunc(e),e<0)return"\\u2212"+Te(-e,t);if(t){if(f.EN)return e===0?"0":e>=1e6?`${r(e/1e6,"g")}M`:`${r(e/1e3,"g")}k`;let a=f.JA?"\\u4E07":f.KO?"\\uB9CC":" \\u842C";return e===0?"0":e>=1e6?`${r(e/1e4,"g")}${a}`:`${r(e/1e4,".1f")}${a}`}return Fe(e)}function Ie(e,t,a,n){let o="",i=e,g=Math.max(Math.abs(e),Math.abs(t))>=1e4;for(;i<=t+1e-9;)o+=`<line x1="${S}" x2="${N-P}" y1="${r(n(i),".1f")}" y2="${r(n(i),".1f")}" class="${e<0&&Math.abs(i)<1e-9?"z":"g"}"/><text x="${S-5}" y="${r(n(i)+4,".1f")}" text-anchor="end">${Te(i,g)}</text>`,i+=a;return o}function re(e,t){let a=t.length?Math.max(...t.map(o=>o[0])):0,n="";for(let[o,i,...g]of t){if(g.length){n+=`<text class="xl" x="${r(e(o),".1f")}" y="${C-8}" text-anchor="middle">${i}</text><text class="xs" x="${r(e(o),".1f")}" y="${C-8}" text-anchor="middle">${g[0]}</text>`;continue}n+=`<text x="${r(e(o),".1f")}" y="${C-8}" text-anchor="${o===0&&e(o)-S<12?"start":o===a&&N-P-e(o)<12?"end":"middle"}">${i}</text>`}return n}function Se(e,t,a,n,o=!1,i=null,g=!1){let s=t.flatMap(([,u])=>u.filter(m=>m!=null)).concat(g?[0]:[]),[l,b,y]=ae(Math.min(...s),Math.max(...s),4,o),x=Math.max(1,e-1),w=u=>S+(N-S-P-(i?f.EN?44:34:0))*u/x,d=u=>W+(C-W-F)*(b-u)/(b-l),$=Ie(l,b,y,d),v=[];for(let[u,m]of t){let k=[],E="M";m.forEach((A,U)=>{if(A==null){E="M";return}k.push(`${E}${r(w(U),".1f")},${r(d(A),".1f")}`),E="L"}),$+=`<path d="${k.join(" ")}" class="line ${u}"/>`;let L=null;m.forEach((A,U)=>{A!=null&&(L=U)}),L!==null&&["b","d","y0"].includes(u)&&($+=`<circle cx="${r(w(L),".1f")}" cy="${r(d(m[L]),".1f")}" r="4" class="dot ${u}"/>`),i&&L!==null&&u in i&&v.push([d(m[L]),w(L),i[u]])}v.sort((u,m)=>u[0]-m[0]||u[1]-m[1]||(u[2]<m[2]?-1:u[2]>m[2]?1:0));for(let u=1;u<v.length;u++)v[u][0]=Math.max(v[u][0],v[u-1][0]+15);$+=v.map(([u,m,k])=>`<text x="${r(m+8,".1f")}" y="${r(u+4,".1f")}" class="lab">${k}</text>`).join(""),$+=re(w,a);let c=e>1?w(1)-w(0):N-S-P;return $+=n.map((u,m)=>`<rect x="${r(w(m)-c/2,".1f")}" y="${W}" width="${r(c,".1f")}" height="${C-W-F}" class="hit" tabindex="0" data-tip="${O(u)}"/>`).join(""),$}var Oe=J.power,{FUELS:V,FUELS_KO:Ne,LIGHTS:z,LIGHTS_KO:We,PLANTS_EN:de,PLANTS_KO:Re,JA_TXT:De,KO_TXT:ze,CSS:Ue,JS:_e,WEEK:qe,WEEK_JA:Be,WEEK_KO:Ye,WEEK_EN:Xe}=Oe,Ce=new Set(Oe.RENEW),Ve="https://taiwandata.info";function Le(e){ke(e)}function p(e,t,a=null,n=null){return f.JA?a!==null?a:De[t]:f.KO?n!==null?n:ze[t]:f.EN?t:e}function he(e){if(f.KO)return Ne[e]!==void 0?Ne[e]:e;for(let[t,a,n,o]of V)if(t===e)return f.EN?n:f.JA?o:a;return e}var M=(e,t=1)=>f.EN?r(e/1e3,`,.${t}f`):r(e/10,`,.${t}f`),se=()=>p("\\u842C\\u74E9","GW","\\u4E07kW","\\uB9CC kW");function pe(e,t){return t!=null&&t<=50?z[4]:t!=null&&t<=90?z[3]:e>=10?z[0]:e>=6?z[1]:z[2]}var me=e=>`<i class="lamp" style="background:${e[5]}"></i>`;function Ae(e){return f.KO?We[e[0]].join(" \\xB7 "):f.EN?`${e[3]} \\xB7 ${e[4]}`:f.JA?`${e[6]}\\u30FB${e[7]}`:`${e[1]}\\u30FB${e[2]}`}function D(e,t=!0){let a=e.weekday(),n=f.EN?Xe[a]:f.JA?Be[a]:f.KO?Ye[a]:qe[a];return f.KO?t?`${e.month}/${e.day}(${n})`:`${e.year}\\uB144 ${e.month}\\uC6D4 ${e.day}\\uC77C`:f.JA?t?`${e.month}/${e.day}\\uFF08${n}\\uFF09`:`${e.year}\\u5E74${e.month}\\u6708${e.day}\\u65E5`:f.EN?t?`${n} ${ne[e.month-1]} ${e.day}`:`${ne[e.month-1]} ${e.day}, ${e.year}`:t?`${e.month}/${e.day}\\uFF08${n}\\uFF09`:`${e.year} \\u5E74 ${e.month} \\u6708 ${e.day} \\u65E5`}function oe(e){if(e==null)return null;let t=String(e).trim();return t===""||!/^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?$|^[+-]?(inf|nan)$/i.test(t)?null:Number(t)}function Pe(e){let t=JSON.parse(e["latest.json"]),a=ee(e["reserve.csv"]).filter(s=>oe(s.rate)!==null).map(s=>[_.iso(s.date),oe(s.reserve),oe(s.rate)]),n=s=>{let l={};for(let b in s)b!=="date"&&(l[b]=oe(s[b]));return l},o=ee(e["daily.csv"]).map(s=>[_.iso(s.date),n(s)]).filter(([,s])=>s.peak),i=ee(e["forecast.csv"]).map(s=>[_.iso(s.date),n(s)]),g=[];for(let s of e.hourly||[])g=g.concat(ee(s));return[t,a,o,i,g]}function Me(e){e=e.replace(/\\(\u8A3B\\d+\\)/g,"").trim();let t=e.replace(/(\u65B0)?(CC|GT)?#.*$/,"");return t=t.replace(/Gas.*$/,"").trim(),t||e}function Ze(e){let t=new Map;for(let a of e){if(a.fuel==="storage_load")continue;let n=Me(a.name)+"\\0"+a.fuel;t.has(n)||t.set(n,{name:Me(a.name),fuel:a.fuel,mw:0,cap:0,n:0,notes:new Set});let o=t.get(n);o.mw+=a.mw||0,o.cap+=a.cap||0,o.n+=1,a.note&&o.notes.add(a.note)}return[...t.values()].sort((a,n)=>n.mw-a.mw)}function Qe(e,t,a){return`<div class="seg" role="group" ${e}>`+t.map(([n,o])=>`<button type="button" data-k="${n}" aria-pressed="${n===a?"true":"false"}">${o}</button>`).join("")+"</div>"}function et(e){let t=e.map(d=>d[2]),[a,n,o]=ae(0,Math.max(...t,12),4,!0),i=e.length,g=d=>S+(N-S-P)*d/Math.max(1,i-1),s=d=>W+(C-W-F)*(n-d)/(n-a),l="",b=a;for(;b<=n+1e-9;)l+=`<line x1="${S}" x2="${N-P}" y1="${r(s(b),".1f")}" y2="${r(s(b),".1f")}" class="g"/><text x="${S-5}" y="${r(s(b)+4,".1f")}" text-anchor="end">${r(b,"g")}%</text>`,b+=o;for(let[d,$]of[[10,z[1]],[6,z[2]]])l+=`<line x1="${S}" x2="${N-P}" y1="${r(s(d),".1f")}" y2="${r(s(d),".1f")}" class="th" stroke="${$[5]}"/><text x="${N-P-2}" y="${r(s(d)-3,".1f")}" text-anchor="end" class="thl" fill="${$[5]}">${d}%</text>`;l+=\'<path d="\'+e.map(([,,d],$)=>`${$===0?"M":"L"}${r(g($),".1f")},${r(s(d),".1f")}`).join(" ")+\'" class="line r"/>\',e.forEach(([d,$,v],c)=>{let u=pe(v,$);u[0]!=="G"&&(l+=`<circle cx="${r(g(c),".1f")}" cy="${r(s(v),".1f")}" r="3.5" fill="${u[5]}"/>`)});let y=i-1,x=[[0,`${e[0][0].year}/${e[0][0].month}`]];i>1&&x.push([y,`${e[i-1][0].month}/${e[i-1][0].day}`]),i>200&&e.forEach(([d],$)=>{d.month===1&&d.day===1&&30<$&&$<y-30&&x.push([$,String(d.year)])}),x.sort((d,$)=>d[0]-$[0]||(d[1]<$[1]?-1:d[1]>$[1]?1:0)),l+=re(g,x);let w=i>1?g(1)-g(0):N-S-P;return l+=e.map(([d,$,v],c)=>`<rect x="${r(g(c)-w/2,".1f")}" y="${W}" width="${r(Math.max(w,.5),".1f")}" height="${C-W-F}" class="hit" data-tip="${O(D(d,!1))}${p("\\uFF1A\\u5099\\u8F49\\u5BB9\\u91CF\\u7387 ",": operating reserve ")}${r(v,".2f")}%${p("\\uFF08"," (")}${$!==null?M($*10):"\\u2013"} ${se()}${p("\\uFF09",")")}\\u30FB${O(Ae(pe(v,$)))}"/>`).join(""),l}function tt(e){let t=e[e.length-1][0],a=new Map(e.map(([y,x])=>[y.key(),x.peak])),n=[];for(let y=364;y>=0;y--)n.push(t.add(-y));if(n=n.filter(y=>a.has(y.key())),n.length<30)return"";let o=n.map(y=>a.get(y.key())),i=y=>{let x=y.replaceYear(y.year-1);return x&&a.has(x.key())?a.get(x.key()):null},g=n.map(i),s=g.some(y=>y)?[["y1",g],["b",o]]:[["b",o]],l=[[0,`${n[0].year}/${n[0].month}`],[n.length-1,`${n[n.length-1].month}/${n[n.length-1].day}`]],b=n.map((y,x)=>{let w=o[x],d=g[x];return`${D(y,!1)}${p("\\uFF1A\\u5C16\\u5CF0\\u7528\\u96FB ",": peak demand ")}${M(w*10)} ${se()}`+(d?`${p("\\uFF08\\u53BB\\u5E74\\u540C\\u4E00\\u5929 "," (same day last year ")}${M(d*10)}${p("\\uFF09",")")}`:"")});return f.EN&&(s=s.map(([y,x])=>[y,x.map(w=>w?w/100:null)])),Se(n.length,s,l,b)}function nt(e){let t=new Map,a=c=>c&&c>2e3?c/100:c||0;for(let[c,u]of e){let m=`${c.year}-${String(c.month).padStart(2,"0")}`;t.has(m)||t.set(m,[0,0,0]);let k=t.get(m);k[0]+=a(u.industry),k[1]+=a(u.home),k[2]+=1}let n=[...t.keys()].sort().filter(c=>t.get(c)[2]>=28);if(n.length<3)return["",null];let o=n.map(c=>(t.get(c)[0]+t.get(c)[1])/100),[i,g,s]=ae(0,Math.max(...o),4,!0),l=n.length,b=(N-S-P)/l,y=Math.max(2,b-3),x=c=>S+b*(c+.5),w=c=>W+(C-W-F)*(g-c)/(g-i),d="",$=i;for(;$<=g+1e-9;){let c=f.EN?r($/10,"g"):r($,"g");d+=`<line x1="${S}" x2="${N-P}" y1="${r(w($),".1f")}" y2="${r(w($),".1f")}" class="g"/><text x="${S-5}" y="${r(w($)+4,".1f")}" text-anchor="end">${c}</text>`,$+=s}n.forEach((c,u)=>{let m=t.get(c)[0]/100,k=t.get(c)[1]/100,E=x(u)-y/2;d+=`<rect x="${r(E,".1f")}" y="${r(w(m),".1f")}" width="${r(y,".1f")}" height="${r(w(0)-w(m),".1f")}" fill="var(--ind)"/><rect x="${r(E,".1f")}" y="${r(w(m+k),".1f")}" width="${r(y,".1f")}" height="${r(Math.max(0,w(m)-w(m+k)-1),".1f")}" rx="2" fill="var(--home)"/>`});let v=[];return n.forEach((c,u)=>{(u===0||u===l-1||c.slice(5)==="01"&&2<=u&&u<=l-3)&&v.push([u,`${parseInt(c.slice(0,4),10)}/${parseInt(c.slice(5),10)}`])}),d+=re(x,v),d+=n.map((c,u)=>{let[m,k]=t.get(c),E=Ee(c),L=f.EN?`${E}: ${r((m+k)/1e3,".1f")} TWh (industry ${r(m/1e3,".1f")}, homes and businesses ${r(k/1e3,".1f")})`:f.JA?`${E}\\uFF1A${r((m+k)/100,",.1f")} \\u5104kWh\\uFF08\\u7523\\u696D\\u7528 ${r(m/100,",.1f")}\\u3001\\u6C11\\u751F\\u7528 ${r(k/100,",.1f")}\\uFF09`:f.KO?`${E}: ${r((m+k)/100,",.1f")}\\uC5B5 kWh(\\uC0B0\\uC5C5\\uC6A9 ${r(m/100,",.1f")}, \\uAC00\\uC815\\xB7\\uC0C1\\uC5C5\\uC6A9 ${r(k/100,",.1f")})`:`${E}\\uFF1A${r((m+k)/100,",.1f")} \\u5104\\u5EA6\\uFF08\\u5DE5\\u696D ${r(m/100,",.1f")}\\u3001\\u6C11\\u751F ${r(k/100,",.1f")}\\uFF09`;return`<rect x="${r(x(u)-b/2,".1f")}" y="${W}" width="${r(b,".1f")}" height="${C-W-F}" class="hit" tabindex="0" data-tip="`+L+\'"/>\'}).join(""),[d,n[n.length-1]]}function at(e,t){let a=e.filter(c=>(c.time||"").slice(0,10)===t);if(a.length<3)return"";let n=V.map(c=>c[0]),o=a.map(c=>{let u={};for(let m of n)u[m]=Math.max(0,oe(c[m])||0);return u}),i=o.map(c=>te(n.map(u=>c[u]))),[g,s,l]=ae(0,Math.max(...i)/(f.EN?1e3:10),4,!0),b=(N-S-P)/24,y=Math.max(2,b-2),x=c=>S+b*(c+.5),w=c=>W+(C-W-F)*(s-c)/(s-g),d=f.EN?c=>c/1e3:c=>c/10,$="",v=g;for(;v<=s+1e-9;)$+=`<line x1="${S}" x2="${N-P}" y1="${r(w(v),".1f")}" y2="${r(w(v),".1f")}" class="g"/><text x="${S-5}" y="${r(w(v)+4,".1f")}" text-anchor="end">${r(v,",g")}</text>`,v+=l;return a.forEach((c,u)=>{let m=o[u],k=i[u],E=parseInt(c.time.slice(11,13),10),L=0;for(let[I,,,,R]of V){if(m[I]<=0)continue;let ie=w(d(L)),q=w(d(L+m[I]));$+=`<rect x="${r(x(E)-y/2,".1f")}" y="${r(q,".1f")}" width="${r(y,".1f")}" height="${r(Math.max(0,ie-q),".1f")}" fill="${R}"/>`,L+=m[I]}let A=te([...Ce].map(I=>m[I])),U=`${c.time.slice(11,16)}${p("\\uFF1A\\u767C\\u96FB ",": ")}${M(k)} ${se()}${p("\\uFF0C\\u518D\\u751F\\u80FD\\u6E90 ",", renewables ")}${r(A/k*100,".1f")}%`+p("\\uFF08\\u592A\\u967D\\u80FD "," (solar ")+`${r(m.solar/k*100,".1f")}%`+p("\\uFF09",")");$+=`<rect x="${r(x(E)-b/2,".1f")}" y="${W}" width="${r(b,".1f")}" height="${C-W-F}" class="hit" tabindex="0" data-tip="${O(U)}"/>`}),$+=re(x,[[0,"0"],[6,"6"],[12,"12"],[18,"18"],[23,"23"+p(" \\u6642","h")]]),$}function Ge(e,t,a,n,o,i,g,s,l){let b=a.units,y=a.time,x=_.iso(y.slice(0,10)),w=new Map,d=h=>w.has(h)?w.get(h):0;for(let h of b)w.set(h.fuel,d(h.fuel)+(h.mw||0));let $=te([...w].filter(([h])=>h!=="storage_load").map(([,h])=>h)),v=$+d("storage_load"),c=te([...Ce].map(h=>d(h))),u=V.filter(h=>d(h[0])>.5).sort((h,T)=>d(T[0])-d(h[0])),m=y.slice(11,16),k=f.EN?`${ne[x.month-1]} ${x.day}, ${m}`:f.JA?`${x.month}\\u6708${x.day}\\u65E5 ${m}`:f.KO?`${x.month}\\uC6D4 ${x.day}\\uC77C ${m}`:`${x.month} \\u6708 ${x.day} \\u65E5 ${m}`,E=u.map(([h,,,,T])=>`<span style="width:${r(d(h)/$*100,".2f")}%;background:${T}" title="${O(he(h))}"></span>`).join(""),L=u.map(([h,,,,T])=>`<li><span class="nm"><i style="background:${T}"></i>${O(he(h))}</span><span class="track"><span class="fill" style="width:${r(d(h)/d(u[0][0])*100,".1f")}%;background:${T}"></span></span><span class="val">${M(d(h),f.EN?2:1)}<small>${r(d(h)/$*100,".1f")}%</small></span></li>`).join(""),A=-d("storage_load"),U=`<section class="box hero"><h2>${p("\\u73FE\\u5728\\u7528\\u96FB","Power demand right now")}</h2><div class="v">${M(v)}<small>${se()}</small></div><div class="sub">${k}${p("\\u30FB\\u518D\\u751F\\u80FD\\u6E90 "," \\xB7 renewables ")}<b>${r(c/$*100,".1f")}%</b>${p("\\u30FB\\u71C3\\u6C23 "," \\xB7 gas ")}<b>${r(d("lng")/$*100,".1f")}%</b>${p("\\u30FB\\u71C3\\u7164 "," \\xB7 coal ")}<b>${r(d("coal")/$*100,".1f")}%</b></div><div class="mix" aria-hidden="true">${E}</div><ul class="hbars">${L}</ul>`+(A>.5?`<p class="note">${p(`\\u53E6\\u6709 ${M(A)} \\u842C\\u74E9\\u7528\\u4F86\\u66FF\\u5132\\u80FD\\u5145\\u96FB\\uFF08\\u62BD\\u84C4\\u3001\\u96FB\\u6C60\\uFF09\\uFF0C\\u5DF2\\u5F9E\\u7528\\u96FB\\u6263\\u9664\\u3002`,`Another ${M(A,2)} GW is charging storage (pumped hydro, batteries) and is not counted as demand.`,`\\u3053\\u306E\\u307B\\u304B ${M(A)} \\u4E07kW \\u3092\\u84C4\\u96FB\\uFF08\\u63DA\\u6C34\\u30FB\\u96FB\\u6C60\\uFF09\\u306E\\u5145\\u96FB\\u306B\\u4F7F\\u3063\\u3066\\u304A\\u308A\\u3001\\u9700\\u8981\\u304B\\u3089\\u306F\\u9664\\u3044\\u3066\\u3044\\u307E\\u3059\\u3002`,`\\uC774 \\uBC16\\uC5D0 ${M(A)}\\uB9CC kW\\uB294 \\uC5D0\\uB108\\uC9C0\\uC800\\uC7A5(\\uC591\\uC218\\xB7\\uBC30\\uD130\\uB9AC) \\uCDA9\\uC804\\uC5D0 \\uC4F0\\uC774\\uBA70 \\uC218\\uC694\\uC5D0\\uC11C \\uC81C\\uC678\\uD588\\uC2B5\\uB2C8\\uB2E4.`)}</p>`:"")+`<p class="note">${p("\\u5404\\u985E\\u6A5F\\u7D44\\u6DE8\\u767C\\u96FB\\u91CF\\u52A0\\u7E3D\\uFF0C\\u53F0\\u96FB\\u6BCF 10 \\u5206\\u9418\\u66F4\\u65B0\\uFF0C\\u672C\\u7AD9\\u6BCF\\u5C0F\\u6642\\u6293\\u4E00\\u6B21\\u3002\\u6C11\\u71DF\\u96FB\\u5EE0\\u4F75\\u5165\\u540C\\u71C3\\u6599\\u3002","Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.")}</p></section>`,I="";if(n.length){let[h,T,H]=n[n.length-1],G=pe(H,T),X=i.filter(([K,j])=>K.key()>h.key()&&j.rate!==null&&j.rate!==void 0).map(([K,j])=>`<tr><td>${D(K)}</td><td>${me(pe(j.rate,j.reserve===void 0?null:j.reserve))}${r(j.rate,".2f")}%</td><td class="n">${M((j.peak||0)*10,f.EN?1:0)}</td><td class="n rs">${M((j.reserve||0)*10,f.EN?2:0)}</td></tr>`).join("");I=`<section class="box hero"><h2>${p("\\u4F9B\\u96FB\\u71C8\\u865F","Power supply light")}</h2><div class="sub">${p(`${D(h)}\\u5C16\\u5CF0\\u6642\\u6BB5`,`Peak hours, ${D(h)}`,`${D(h)}\\u306E\\u30D4\\u30FC\\u30AF\\u6642`,`${D(h)} \\uD53C\\uD06C \\uC2DC\\uAC04`)}</div><div class="lightnow">${me(G)}<b>${O(Ae(G))}</b></div><div class="v" style="margin-top:6px">${r(H,".2f")}<small>% ${p("\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","operating reserve")}</small></div><div class="sub">${p("\\u5099\\u8F49\\u5BB9\\u91CF ","Reserve ")}<b>${M(T*10)}</b> ${se()}</div>`+(X?`<div class="plwrap"><table class="fc"><thead><tr><th>${p("\\u672A\\u4F86\\u4E00\\u9031\\uFF08\\u53F0\\u96FB\\u9810\\u4F30\\uFF09","Next 7 days (Taipower forecast)")}</th><th>${p("\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","Reserve")}</th><th class="n">${p("\\u5C16\\u5CF0\\u7528\\u96FB","Peak demand")}</th><th class="n rs">${p("\\u5099\\u8F49\\u5BB9\\u91CF","Reserve","\\u4E88\\u5099\\u529B","\\uC6B4\\uC601\\uC608\\uBE44\\uB825")}</th></tr></thead><tbody>${X}</tbody></table></div>`:"")+\'<p class="note">\'+z.map(K=>`${me(K)} ${f.EN?K[3]:f.JA?K[6]:f.KO?We[K[0]][0]:K[1]}`).join("\\u3000")+`</p><p class="note">${p("\\u71C8\\u865F\\u4F9D\\u53F0\\u96FB\\u6A19\\u6E96\\uFF1A\\u5099\\u8F49\\u5BB9\\u91CF\\u7387 10% \\u4EE5\\u4E0A\\u7DA0\\u71C8\\u30016\\uFF5E10% \\u9EC3\\u71C8\\u30016% \\u4EE5\\u4E0B\\u6A58\\u71C8\\uFF1B\\u5099\\u8F49\\u5BB9\\u91CF 90 \\u842C\\u74E9\\u4EE5\\u4E0B\\u7D05\\u71C8\\u300150 \\u842C\\u74E9\\u4EE5\\u4E0B\\u9ED1\\u71C8\\u3002\\u55AE\\u4F4D\\uFF1A\\u842C\\u74E9\\u3002","Lights follow Taipower\\u2019s rules: reserve margin 10% or more is green, 6\\u201310% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.")}</p></section>`}let R=[];if(n.length){let h=[],T="",H=n[n.length-1][0];for(let[G,X,K]of[["90",p("90 \\u5929","90 days"),90],["365",p("1 \\u5E74","1 year"),365],["all",p("\\u5168\\u90E8","All"),99999]]){let j=H.add(-K).key(),Ke=n.filter(je=>je[0].key()>j);h.push([G,X]),T+=`<svg class="chart bd" viewBox="0 0 ${N} ${C}" role="img" data-pane="${G}"${G==="90"?"":" hidden"} aria-label="${O(p("\\u6BCF\\u65E5\\u5C16\\u5CF0\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","Daily operating reserve at peak"))}">${et(Ke)}</svg>`}R.push(`<section class="box"><h2>${p("\\u6BCF\\u5929\\u7684\\u5099\\u8F49\\u5BB9\\u91CF\\u7387","Operating reserve each day")}</h2>`+Qe(\'data-swap aria-label="\'+p("\\u671F\\u9593","Period")+\'"\',h,"90")+`<p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5929\\u6578\\u5B57","Hover or tap the chart to see each day")}</p>${T}<p class="note">${p("\\u6BCF\\u5929\\u7528\\u96FB\\u5C16\\u5CF0\\u6642\\u6BB5\\u7684\\u5099\\u8F49\\u5BB9\\u91CF\\u7387\\uFF08\\u53F0\\u96FB\\u516C\\u5E03\\u7684\\u5BE6\\u7E3E\\uFF09\\u3002\\u865B\\u7DDA\\u662F\\u9EC3\\u71C8\\uFF0810%\\uFF09\\u548C\\u6A58\\u71C8\\uFF086%\\uFF09\\u7684\\u754C\\u7DDA\\u3002","Reserve margin at each day\\u2019s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.")}</p></section>`)}let ie=at(g,y.slice(0,10)),q=V.filter(([h])=>d(h)>.5).map(([h,,,,T])=>`<span class="sq" style="background:${T}"></span>${O(he(h))}`).join("");if(R.push(`<section class="box"><h2>${p("\\u4ECA\\u5929\\u6BCF\\u5C0F\\u6642\\u7684\\u767C\\u96FB","Today\\u2019s generation, hour by hour")}</h2>`+(ie?`<p class="legend">${q}</p><p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u9577\\u689D\\u770B\\u6BCF\\u5C0F\\u6642\\u6578\\u5B57\\uFF08\\u55AE\\u4F4D\\uFF1A\\u842C\\u74E9\\uFF09","Hover or tap a bar for that hour (GW)")}</p><svg class="chart bd" viewBox="0 0 ${N} ${C}" role="img" aria-label="${O(p("\\u4ECA\\u5929\\u6BCF\\u5C0F\\u6642\\u767C\\u96FB\\u7D44\\u6210","Generation mix by hour today"))}">${ie}</svg>`:`<p class="note">${p("\\u672C\\u7AD9\\u5F9E 2026 \\u5E74 10 \\u6708\\u8D77\\u6BCF\\u5C0F\\u6642\\u8A18\\u9304\\u4E00\\u6B21\\u5404\\u985E\\u767C\\u96FB\\u91CF\\uFF0C\\u4ECA\\u5929\\u8A18\\u9304\\u6EFF 3 \\u500B\\u5C0F\\u6642\\u5F8C\\u9019\\u88E1\\u6703\\u51FA\\u73FE\\u5716\\u8868\\u3002","We record the generation mix every hour; the chart appears once today has 3 hours of records.")}</p>`)+"</section>"),o.length){let h=tt(o);if(h){let H=h.includes(\'class="line y1"\');q=`<p class="legend"><span class="k b"></span>${p("\\u6700\\u8FD1\\u4E00\\u5E74","Past year")}`+(H?`<span class="k y1"></span>${p("\\u524D\\u4E00\\u5E74\\u540C\\u4E00\\u5929","Same day a year earlier")}`:"")+"</p>";let G=D(o[o.length-1][0],!1);R.push(`<section class="box"><h2>${p("\\u6BCF\\u5929\\u7684\\u5C16\\u5CF0\\u7528\\u96FB","Peak demand each day")}</h2>${q}<p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5929\\u6578\\u5B57\\uFF08\\u55AE\\u4F4D\\uFF1A\\u842C\\u74E9\\uFF09","Hover or tap the chart to see each day (GW)")}</p><svg class="chart bd" viewBox="0 0 ${N} ${C}" role="img" aria-label="${O(p("\\u6BCF\\u65E5\\u5C16\\u5CF0\\u8CA0\\u8F09","Daily peak demand"))}">${h}</svg><p class="note">${p(`\\u53F0\\u96FB\\u6BCF\\u65E5\\u5C16\\u5CF0\\u8CA0\\u8F09\\uFF0C\\u76EE\\u524D\\u516C\\u5E03\\u5230 ${G}\\u3002`,`Taipower daily peak load, published up to ${G}.`,`\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u65E5\\u5225\\u6700\\u5927\\u96FB\\u529B\\u3002${G}\\u307E\\u3067\\u516C\\u8868\\u6E08\\u307F\\u3002`,`\\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC\\uC758 \\uC77C\\uBCC4 \\uCD5C\\uB300\\uC804\\uB825. ${G}\\uAE4C\\uC9C0 \\uACF5\\uAC1C.`)}</p></section>`)}let[T]=nt(o);T&&R.push(`<section class="box"><h2>${p("\\u6BCF\\u6708\\u7528\\u96FB\\u91CF","Electricity used each month")}</h2><p class="legend"><span class="sq" style="background:var(--ind)"></span>${p("\\u5DE5\\u696D","Industry")}<span class="sq" style="background:var(--home)"></span>${p("\\u6C11\\u751F\\uFF08\\u4F4F\\u5B85\\u3001\\u5546\\u696D\\uFF09","Homes and businesses")}</p><p class="tip">${p("\\u6ED1\\u904E\\u6216\\u9EDE\\u9577\\u689D\\u770B\\u6BCF\\u6708\\u6578\\u5B57\\uFF08\\u55AE\\u4F4D\\uFF1A\\u5104\\u5EA6\\uFF09","Hover or tap a bar for each month (TWh)")}</p><svg class="chart bd" viewBox="0 0 ${N} ${C}" role="img" aria-label="${O(p("\\u6BCF\\u6708\\u5DE5\\u696D\\u8207\\u6C11\\u751F\\u7528\\u96FB","Monthly industrial and residential use"))}">${T}</svg><p class="note">${p("\\u53F0\\u96FB\\u6BCF\\u65E5\\u5DE5\\u696D\\u3001\\u6C11\\u751F\\u7528\\u96FB\\u52A0\\u7E3D\\uFF0C\\u53EA\\u5217\\u8CC7\\u6599\\u5B8C\\u6574\\u7684\\u6708\\u4EFD\\u3002","Sum of Taipower daily industrial and residential use; complete months only.")}</p></section>`)}let $e=Ze(b),ye="";$e.forEach((h,T)=>{let H=V.find(([j])=>j===h.fuel),G=H?H[4]:"#999",X=f.KO?Re[h.name]||(de[h.name]!==void 0?de[h.name]:h.name):f.EN&&de[h.name]!==void 0?de[h.name]:h.name,K=h.cap&&h.mw<=h.cap*1.2?`${r(h.mw/h.cap*100,".0f")}%`:"\\u2013";ye+=`<tr${T>=15?" hidden":""} class="${T>=15?"x":""}"><td class="r">${T+1}</td><td><i style="background:${G}"></i>${O(X)}</td><td>${O(he(h.fuel))}</td><td class="n">${M(h.mw)}</td><td class="n cap">${K}</td><td class="nt">${f.EN||f.JA||f.KO?"":O([...h.notes].sort().join("\\u3001"))}</td></tr>`});let Z=$e.length;R.push(`<section class="box wide"><h2>${p("\\u5404\\u96FB\\u5EE0\\u73FE\\u5728\\u767C\\u96FB","Power plants right now")}</h2><div class="plwrap"><table class="pl"><thead><tr><th></th><th>${p("\\u96FB\\u5EE0","Plant")}</th><th>${p("\\u985E\\u5225","Type")}</th><th class="n">${p("\\u767C\\u96FB\\uFF08\\u842C\\u74E9\\uFF09","Output (GW)")}</th><th class="n cap">${p("\\u51FA\\u529B","Load")}</th><th>${f.EN||f.JA||f.KO?"":"\\u5099\\u8A3B"}</th></tr></thead><tbody>${ye}</tbody></table></div>`+(Z>15?`<button type="button" class="seg-more" onclick="this.parentNode.querySelectorAll(\'tr.x\').forEach(function(r){r.hidden=false});this.remove()" style="margin-top:8px;font:inherit;font-size:14px;border:1px solid var(--line);background:var(--surface);color:var(--fg);border-radius:999px;padding:6px 14px;cursor:pointer">${p(`\\u770B\\u5168\\u90E8 ${Z} \\u5EA7`,`Show all ${Z}`,`\\u5168 ${Z} \\u304B\\u6240\\u3092\\u898B\\u308B`,`\\uC804\\uCCB4 ${Z}\\uACF3 \\uBCF4\\uAE30`)}</button>`:"")+`<p class="note">${p("\\u540C\\u4E00\\u96FB\\u5EE0\\u7684\\u6A5F\\u7D44\\u5408\\u4F75\\u8A08\\u7B97\\uFF1B\\u51FA\\u529B\\uFF1D\\u767C\\u96FB\\xF7\\u88DD\\u7F6E\\u5BB9\\u91CF\\u3002\\u5099\\u8A3B\\u70BA\\u53F0\\u96FB\\u6A19\\u793A\\uFF08\\u6B72\\u4FEE\\u3001\\u6AA2\\u4FEE\\u3001\\u74B0\\u4FDD\\u505C\\u6A5F\\u7B49\\uFF09\\u3002","Units at the same plant are combined. Load = output \\xF7 installed capacity.")}</p></section>`);let ue="power/",be=`${Ve}/${ve[f.LANG]}${ue}`,le=n.length?`${r(n[n.length-1][2],".2f")}%`:"",ce=r(c/$*100,".1f"),B,Y,Q;return f.EN?(B="Taiwan Electricity Today: Live Power Demand, Operating Reserve and Energy Mix | Taiwan Data",Y=`Taiwan\'s power demand right now (${M(v)} GW), the official supply light and operating reserve (${le} yesterday), Taipower\'s 7-day forecast, and the live mix of gas, coal, solar, wind and hydro (renewables ${ce}%). Updated hourly.`,Q=`<div>Source: Taiwan Power Company (Taipower) open data: live generation by unit, daily operating reserve, daily supply and demand, and the 7-day forecast. This page refreshes hourly.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):f.JA?(B="\\u53F0\\u6E7E\\u306E\\u96FB\\u529B\\u9700\\u7D66\\uFF1A\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u306E\\u96FB\\u529B\\u9700\\u8981\\u30FB\\u4E88\\u5099\\u7387\\u30FB\\u96FB\\u6E90\\u69CB\\u6210\\uFF5CTaiwan Data",Y=`\\u53F0\\u6E7E\\u306E\\u3044\\u307E\\u306E\\u96FB\\u529B\\u9700\\u8981 ${M(v)} \\u4E07kW\\u3001\\u53F0\\u6E7E\\u96FB\\u529B\\u306E\\u9700\\u7D66\\u30E9\\u30F3\\u30D7\\u3068\\u6628\\u65E5\\u306E\\u4E88\\u5099\\u7387\\uFF08${le}\\uFF09\\u3001\\u4ECA\\u5F8C1\\u9031\\u9593\\u306E\\u898B\\u901A\\u3057\\u3001LNG\\u30FB\\u77F3\\u70AD\\u30FB\\u592A\\u967D\\u5149\\u30FB\\u98A8\\u529B\\u30FB\\u6C34\\u529B\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u96FB\\u6E90\\u69CB\\u6210\\uFF08\\u518D\\u30A8\\u30CD ${ce}%\\uFF09\\u3068\\u767A\\u96FB\\u6240\\u5225\\u306E\\u51FA\\u529B\\u30021\\u6642\\u9593\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3002`,Q=`<div>\\u51FA\\u5178\\uFF1A\\u53F0\\u6E7E\\u96FB\\u529B\\u516C\\u53F8\\uFF08\\u53F0\\u6E7E\\u96FB\\u529B\\uFF09\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\uFF08\\u767A\\u96FB\\u6A5F\\u5225\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u51FA\\u529B\\u3001\\u65E5\\u5225\\u4E88\\u5099\\u7387\\u3001\\u904E\\u53BB\\u306E\\u96FB\\u529B\\u9700\\u7D66\\u3001\\u4ECA\\u5F8C1\\u9031\\u9593\\u306E\\u9700\\u7D66\\u898B\\u901A\\u3057\\uFF09\\u3002\\u3053\\u306E\\u30DA\\u30FC\\u30B8\\u306F1\\u6642\\u9593\\u3054\\u3068\\u306B\\u66F4\\u65B0\\u3057\\u307E\\u3059\\u3002</div>\n    <div>${J.ja.FOOT}</div>`):f.KO?(B="\\uB300\\uB9CC \\uC804\\uB825 \\uC218\\uAE09: \\uC2E4\\uC2DC\\uAC04 \\uC804\\uB825 \\uC218\\uC694, \\uC6B4\\uC601\\uC608\\uBE44\\uC728, \\uC804\\uC6D0 \\uAD6C\\uC131 | Taiwan Data",Y=`\\uB300\\uB9CC\\uC758 \\uD604\\uC7AC \\uC804\\uB825 \\uC218\\uC694 ${M(v)}\\uB9CC kW, \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC \\uC218\\uAE09 \\uC2E0\\uD638\\uC640 \\uC5B4\\uC81C \\uC6B4\\uC601\\uC608\\uBE44\\uC728(${le}), \\uD5A5\\uD6C4 1\\uC8FC\\uC77C \\uC804\\uB9DD, \\uAC00\\uC2A4\\xB7\\uC11D\\uD0C4\\xB7\\uD0DC\\uC591\\uAD11\\xB7\\uD48D\\uB825\\xB7\\uC218\\uB825\\uC758 \\uC2E4\\uC2DC\\uAC04 \\uC804\\uC6D0 \\uAD6C\\uC131(\\uC7AC\\uC0DD\\uC5D0\\uB108\\uC9C0 ${ce}%)\\uACFC \\uBC1C\\uC804\\uC18C\\uBCC4 \\uCD9C\\uB825. \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8.`,Q=`<div>\\uCD9C\\uCC98: \\uB300\\uB9CC\\uC804\\uB825\\uACF5\\uC0AC(\\u53F0\\u7063\\u96FB\\u529B\\u516C\\u53F8) \\uACF5\\uACF5\\uB370\\uC774\\uD130(\\uBC1C\\uC804\\uAE30\\uBCC4 \\uC2E4\\uC2DC\\uAC04 \\uCD9C\\uB825, \\uC77C\\uBCC4 \\uC6B4\\uC601\\uC608\\uBE44\\uC728, \\uACFC\\uAC70 \\uC804\\uB825 \\uC218\\uAE09, \\uD5A5\\uD6C4 1\\uC8FC\\uC77C \\uC218\\uAE09 \\uC804\\uB9DD). \\uC774 \\uD398\\uC774\\uC9C0\\uB294 \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8\\uB429\\uB2C8\\uB2E4.</div>\n    <div>${J.ko.FOOT}</div>`):(B="\\u4ECA\\u65E5\\u96FB\\u529B\\uFF1A\\u53F0\\u7063\\u5373\\u6642\\u7528\\u96FB\\u3001\\u5099\\u8F49\\u5BB9\\u91CF\\u7387\\u3001\\u4F9B\\u96FB\\u71C8\\u865F\\u3001\\u767C\\u96FB\\u4F86\\u6E90\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA",Y=`\\u53F0\\u7063\\u73FE\\u5728\\u7528\\u96FB ${M(v)} \\u842C\\u74E9\\uFF0C\\u6628\\u5929\\u5C16\\u5CF0\\u5099\\u8F49\\u5BB9\\u91CF\\u7387 ${le}\\u3002\\u53F0\\u96FB\\u4F9B\\u96FB\\u71C8\\u865F\\u3001\\u672A\\u4F86\\u4E00\\u9031\\u9810\\u4F30\\u3001\\u71C3\\u6C23\\u3001\\u71C3\\u7164\\u3001\\u592A\\u967D\\u80FD\\u3001\\u98A8\\u529B\\u3001\\u6C34\\u529B\\u5373\\u6642\\u767C\\u96FB\\u4F54\\u6BD4\\uFF08\\u518D\\u751F\\u80FD\\u6E90 ${ce}%\\uFF09\\u8207\\u5404\\u96FB\\u5EE0\\u767C\\u96FB\\uFF0C\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\u3002`,Q=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u53F0\\u7063\\u96FB\\u529B\\u516C\\u53F8\\u958B\\u653E\\u8CC7\\u6599\\uFF08\\u5404\\u6A5F\\u7D44\\u5373\\u6642\\u767C\\u96FB\\u91CF\\u3001\\u6BCF\\u65E5\\u5099\\u8F49\\u5BB9\\u91CF\\u7387\\u3001\\u904E\\u53BB\\u96FB\\u529B\\u4F9B\\u9700\\u8CC7\\u8A0A\\u3001\\u672A\\u4F86\\u4E00\\u9031\\u96FB\\u529B\\u4F9B\\u9700\\u9810\\u6E2C\\uFF09\\u3002\\u672C\\u9801\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`),{html:`${e(B,Y,be,"og.png",f.LANG,"/"+ue)}\n<body>\n<style>${Ue}</style>\n${t(f.LANG,"/"+ue)}\n<div class="wrap">\n  <div class="top">${U}${I}</div>\n  <div class="grid">${R.join("")}</div>\n  <footer>\n    ${Q}\n  </footer>\n</div>\n${_e}\n</body>\n</html>\n`,title:B,desc:Y,url:be}}(async function(){try{let e=location.pathname.split("/")[1],t={en:"en",jp:"ja",kr:"ko"}[e]||"zh",a="/data/power/",n=k=>fetch(a+k,{cache:"no-cache"}).then(E=>E.ok?E.text():null),o=await n("latest.json");if(!o)return;let i=JSON.parse(o).time.slice(0,7),[g,s,l,b]=await Promise.all(["reserve.csv","daily.csv","forecast.csv","hourly/"+i+".csv"].map(n));if(!g||!s)return;Le(t);let y={"latest.json":o,"reserve.csv":g,"daily.csv":s,"forecast.csv":l||`date\n`,hourly:b?[b]:[]},{html:x,desc:w}=Ge(()=>"",()=>"",...Pe(y),null,null),d=x.indexOf(\'<div class="wrap">\'),$=x.indexOf(`\n`+J.power.JS),v=document.querySelector(".wrap");if(d<0||$<0||!v)return;let c=document.createElement("div");c.innerHTML=x.slice(d,$);let u=c.firstElementChild;if(!u)return;v.replaceWith(u);for(let k of[\'meta[name="description"]\',\'meta[property="og:description"]\']){let E=document.querySelector(k);E&&E.setAttribute("content",w)}let m=document.createElement("script");m.textContent=J.power.JS.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(m)}catch(e){console.log("\\u96FB\\u529B\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",e)}})();})();\n';

// src/index.js
var TYPES2 = { json: "application/json; charset=utf-8", csv: "text/csv; charset=utf-8", js: "text/javascript; charset=utf-8" };
var LIVE = { "data/power/live.js": client_power_default };
var POWER_PAGES = /* @__PURE__ */ new Set(["/power/", "/en/power/", "/jp/power/", "/kr/power/"]);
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
    if (m < 20) ctx.waitUntil(update(env).then(...log("\u6C34\u5EAB")));
    else if (m < 35) {
      const part = h % 6 === 1 ? "reserve" : "daily";
      ctx.waitUntil(updatePower(env, rd, part).then(...log("\u96FB\u529B " + part)));
    } else {
      ctx.waitUntil(updatePower(env, rd, "live").then(...log("\u96FB\u529B\u5373\u6642")));
      if (h === 16) ctx.waitUntil(backup(env).then(...log("\u5099\u4EFD")));
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path.startsWith("/data/")) {
      const key = path.slice(1);
      const ext = key.slice(key.lastIndexOf(".") + 1);
      const head = { "content-type": TYPES2[ext], "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" };
      if (LIVE[key]) return new Response(LIVE[key], { headers: head });
      if (TYPES2[ext] && !key.includes("..")) {
        const o = await env.SITE.get(key);
        if (o) return new Response(o.body, { headers: { ...head, "last-modified": o.uploaded.toUTCString() } });
      }
    }
    const res = await fetch(request);
    if (POWER_PAGES.has(path) && (res.headers.get("content-type") || "").includes("text/html")) {
      return new HTMLRewriter().on("body", { element(el) {
        el.append('<script src="/data/power/live.js" defer><\/script>', { html: true });
      } }).transform(res);
    }
    return res;
  }
};
export {
  src_default as default
};
