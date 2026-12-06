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
      const t = (await r.text()).replace(/^\uFEFF/, "");
      if (t.startsWith("<")) throw new Error(/Request Rejected/.test(t) ? "\u6C34\u5229\u7F72\u62D2\u7D55\u9023\u7DDA\uFF08Request Rejected\uFF0C\u7DE8\u865F " + ((/support ID is: (\d+)/.exec(t) || [])[1] || "?") + "\uFF09" : "\u6C34\u5229\u7F72\u56DE\u50B3\u7DB2\u9801\u800C\u4E0D\u662F\u8CC7\u6599");
      return JSON.parse(t);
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
  const iso2 = date + "T" + z(p[3]) + ":" + z(p[4]) + ":" + z(p[5]) + "+08:00";
  const ms = Date.parse(iso2);
  return Number.isNaN(ms) ? null : { ms, iso: iso2, date };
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
    const name3 = String(d.reservoirname || (info[id] || {})["\u6C34\u5EAB\u540D\u7A31"] || "").trim();
    return {
      id,
      name: name3 || null,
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
var parseInfo = (infoTxt) => {
  const info = {};
  for (const r of JSON.parse(infoTxt.replace(/^\uFEFF/, ""))) info[String(r["\u6C34\u5EAB\u4EE3\u78BC"]).trim()] = r;
  return info;
};
async function update(env) {
  const [dailyP, hourlyP, infoTxt, history] = await Promise.all([
    getJSON(DAILY_URL),
    getJSON(HOURLY_URL),
    readText(env, "data/reservoir_info.json", "/data/reservoir_info.json"),
    readText(env, "data/history.csv", "/data/history.csv")
  ]);
  const res = build(asRows(dailyP) || [], asRows(hourlyP) || [], parseInfo(infoTxt));
  if (!res.length) throw new Error("\u6C92\u6709\u6293\u5230\u4EFB\u4F55\u6C34\u5EAB\u8CC7\u6599");
  return save(env, res, history, infoTxt);
}
async function save(env, res, history, infoTxt, extraHistory, inHistory) {
  const now = twNow();
  if (extraHistory) history = extraHistory(history);
  addEstimates(res, history, now.date);
  const doc = JSON.stringify({ generated_at: now.iso, count: res.length, reservoirs: res }, null, 1);
  const body = history.trimEnd();
  const cut = body.indexOf("\n" + now.date + ",");
  const keep = [cut < 0 ? body : body.slice(0, cut)];
  const cell = (v) => v === null || v === void 0 ? "" : String(v);
  for (const r of [...res].sort((a, b) => a.id < b.id ? -1 : 1)) {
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
    env.SITE.put(MISSING_KEY, JSON.stringify(missingDays(hist, now.date)))
  ]);
  return { generated_at: now.iso, count: res.length, with_percent: res.filter((r) => r.percent !== null).length };
}
var MISSING_KEY = "state/wra/missing.json";
var DAY = 864e5;
function missingDays(history, today) {
  const t0 = Date.parse(today + "T00:00:00Z");
  const first2 = new Date(t0 - 31 * DAY).toISOString().slice(0, 10);
  const count = {};
  let end = history.length;
  while (end > 0) {
    const st = history.lastIndexOf("\n", end - 2) + 1;
    const d = history.slice(st, st + 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      if (d < first2) break;
      count[d] = (count[d] || 0) + 1;
    }
    if (st === 0) break;
    end = st;
  }
  const out = [];
  for (let t = t0 - 31 * DAY; t < t0; t += DAY) {
    const d = new Date(t).toISOString().slice(0, 10);
    if ((count[d] || 0) < 5) out.push(d);
  }
  return out;
}
function addBackfill(history, rows3) {
  if (!rows3.length) return history;
  const min = rows3.reduce((m, r) => r.date < m ? r.date : m, "9999");
  let cut = history.length;
  for (; ; ) {
    const st = history.lastIndexOf("\n", cut - 2) + 1;
    if (st <= 0) break;
    if (history.slice(st, st + 10) < min) break;
    cut = st;
  }
  const head2 = history.slice(0, cut), tail = history.slice(cut).split("\n").filter(Boolean);
  const have = new Set(tail.map((l) => l.slice(0, 16)));
  for (const r of rows3) {
    if (have.has(r.date + "," + r.id)) continue;
    const cap = r.capacity || Math.round(r.storage / r.rate * 10) / 10;
    const pct3 = r.capacity ? round2(r.storage / r.capacity * 100) : round2(r.rate * 100);
    tail.push([r.date, r.id, r.name, round2(r.storage), cap, pct3, r.level === null ? "" : r.level, "", "", "", ""].join(","));
    have.add(r.date + "," + r.id);
  }
  tail.sort((a, b) => a.slice(0, 16) < b.slice(0, 16) ? -1 : a.slice(0, 16) > b.slice(0, 16) ? 1 : 0);
  return head2 + tail.join("\n") + "\n";
}
var BACKUP = [
  "data/births/monthly.csv",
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
  let n4 = 0;
  for (const path of [...BACKUP, "data/history.csv", "data/latest.json"]) {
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

// src/births_fill.js
var FILL_MONTH = "2022-03";
var FILL = [
  "2022-03,\u5357\u6295\u7E23,109,100,280,212,482841",
  "2022-03,\u5609\u7FA9\u5E02,53,53,135,104,263821",
  "2022-03,\u5609\u7FA9\u7E23,111,118,324,233,491507",
  "2022-03,\u57FA\u9686\u5E02,73,58,175,144,362239",
  "2022-03,\u5B9C\u862D\u7E23,113,106,202,190,449435",
  "2022-03,\u5C4F\u6771\u7E23,169,178,521,318,801914",
  "2022-03,\u5F70\u5316\u7E23,514,430,680,503,1250631",
  "2022-03,\u65B0\u5317\u5E02,1010,908,1484,1102,3989880",
  "2022-03,\u65B0\u7AF9\u5E02,164,135,173,113,451689",
  "2022-03,\u65B0\u7AF9\u7E23,186,186,233,179,575746",
  "2022-03,\u6843\u5712\u5E02,833,799,894,541,2266913",
  "2022-03,\u6F8E\u6E56\u7E23,30,35,57,40,106174",
  "2022-03,\u81FA\u4E2D\u5E02,903,803,1056,751,2806385",
  "2022-03,\u81FA\u5317\u5E02,704,626,991,844,2490445",
  "2022-03,\u81FA\u5357\u5E02,458,403,946,644,1855449",
  "2022-03,\u81FA\u6771\u7E23,61,80,134,92,213032",
  "2022-03,\u82B1\u84EE\u7E23,96,106,203,120,320405",
  "2022-03,\u82D7\u6817\u7E23,116,106,319,205,536585",
  "2022-03,\u9023\u6C5F\u7E23,6,3,4,2,13711",
  "2022-03,\u91D1\u9580\u7E23,39,40,54,34,140740",
  "2022-03,\u96F2\u6797\u7E23,170,138,449,332,667667",
  "2022-03,\u9AD8\u96C4\u5E02,754,705,1310,912,2731782"
];
function fill(csv) {
  const nl = csv.includes("\r\n") ? "\r\n" : "\n";
  if (csv.includes(nl + FILL_MONTH + ",")) return csv;
  const at = csv.indexOf(nl + "2022-04,");
  if (at < 0) return csv;
  return csv.slice(0, at) + nl + FILL.join(nl) + csv.slice(at);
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
  const tw3 = new Date(Date.now() + 8 * 36e5);
  const today = tw3.toISOString().slice(0, 10);
  let st = null;
  const so = await env.SITE.get(STATE);
  if (so) st = await so.json();
  if (!st) {
    let csv2 = await read2(KEY);
    if (!csv2) throw new Error("\u8B80\u4E0D\u5230 monthly.csv");
    const fixed3 = fill(csv2);
    if (fixed3 !== csv2) {
      await env.SITE.put(KEY, fixed3);
      return "\u88DC\u4E0A 2022-03\uFF08\u5B98\u65B9\u5E74\u5831\u63A8\u7B97\uFF09";
    }
    const last = csv2.trimEnd().split(/\r?\n/).pop().slice(0, 7);
    let y = Number(last.slice(0, 4)), m = Number(last.slice(5, 7)) + 1;
    if (m === 13) {
      y++;
      m = 1;
    }
    if (y * 100 + m > tw3.getUTCFullYear() * 100 + tw3.getUTCMonth() + 1) return "\u5DF2\u662F\u6700\u65B0\uFF1A" + last;
    st = { y, m, page: 1, pages: 1, agg: {}, tried: "" };
  }
  if (st.page === 1 && st.tried === today) return `${st.y}-${st.m} \u4ECA\u5929\u5DF2\u8A66\u904E\uFF0C\u660E\u5929\u518D\u8A66`;
  const ym = `${st.y - 1911}${String(st.m).padStart(2, "0")}`;
  const r = await fetch(`${API}/${tableFor(st.y, st.m)}/${ym}?PAGE=${st.page}`, { headers: { "user-agent": "taiwandata.info" }, cf: { cacheTtl: 0 } });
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
  const csv = fill(await read2(KEY));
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
    const L5 = rows3[yy];
    if (ctype === 6) return [L5[xx * 4], L5[xx * 4 + 1], L5[xx * 4 + 2], L5[xx * 4 + 3]];
    if (ctype === 2) return [L5[xx * 3], L5[xx * 3 + 1], L5[xx * 3 + 2], 255];
    const k = L5[xx];
    return [plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2], trns && k < trns.length ? trns[k] : 255];
  };
  return [w, h, px];
}
function hue(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn, rc = (mx - r) / d, gc = (mx - g) / d, bc2 = (mx - b) / d;
  let h = r === mx ? bc2 - gc : g === mx ? 2 + rc - bc2 : 4 + gc - rc;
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
  for (const [name3, [x, y]] of Object.entries(COUNTY_SEEDS)) {
    const votes = {};
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const [r, g, b, a] = px(y + dy, x + dx);
      if (a >= 128 && Math.min(r, g, b) < 100 && Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
      const k = lightOf(r, g, b, a);
      votes[k] = (votes[k] || 0) + 1;
    }
    let best = null;
    for (const k in votes) if (best === null || votes[k] > votes[best]) best = k;
    out[name3] = best;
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
  const page5 = await r.text();
  const m = /src="([^"]*EarlyWarningMap_[^"]+)"/.exec(page5);
  const d = /現行水情燈號發布日期[\s\S]*?(\d{2,3})年(\d{1,2})月(\d{1,2})日/.exec(page5);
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
function table(lens, n4) {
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
    const L5 = lens[s];
    if (!L5) continue;
    let c = next[L5]++, r = 0;
    for (let k = 0; k < L5; k++) {
      r = r << 1 | c & 1;
      c >>= 1;
    }
    for (let j2 = r; j2 < size; j2 += 1 << L5) t[j2] = s << 4 | L5;
  }
  return { t, m, mask: size - 1 };
}
var FIXED;
function fixed() {
  if (!FIXED) {
    const l = new Uint8Array(288);
    for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
    const d = new Uint8Array(30).fill(5);
    FIXED = [table(l, 288), table(d, 30)];
  }
  return FIXED;
}
function inflateSome(src, pos, win, budget) {
  let ip = 0, bb2 = 0, bc2 = 0;
  const need = (n4) => {
    while (bc2 < n4) {
      bb2 |= (ip < src.length ? src[ip] : 0) << bc2;
      ip++;
      bc2 += 8;
    }
  };
  const bits = (n4) => {
    need(n4);
    const v = bb2 & (1 << n4) - 1;
    bb2 >>>= n4;
    bc2 -= n4;
    return v;
  };
  const sym = (h) => {
    need(h.m);
    const e = h.t[bb2 & h.mask];
    const L5 = e & 15;
    if (!L5) throw new Error("inflate: \u58DE\u6389\u7684\u8CC7\u6599");
    bb2 >>>= L5;
    bc2 -= L5;
    return e >> 4;
  };
  const seek = (b) => {
    ip = b >>> 3;
    bb2 = 0;
    bc2 = 0;
    if (b & 7) bits(b & 7);
  };
  const at = () => ip * 8 - bc2;
  const header2 = () => {
    const last = bits(1), type = bits(2);
    if (type === 0) {
      bb2 >>>= bc2 & 7;
      bc2 -= bc2 & 7;
      ip -= bc2 >> 3;
      bb2 = 0;
      bc2 = 0;
      const left = src[ip] | src[ip + 1] << 8;
      ip += 4;
      return { last, type, left };
    }
    if (type === 1) {
      const [lt, dt2] = fixed();
      return { last, type, lt, dt: dt2 };
    }
    if (type !== 2) throw new Error("inflate: \u4E0D\u8A8D\u8B58\u7684\u5340\u584A");
    const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4;
    const cl = new Uint8Array(19);
    for (let i = 0; i < hc; i++) cl[CLORD[i]] = bits(3);
    const ct = table(cl, 19);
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
    return { last, type, lt: table(lens.subarray(0, hl), hl), dt: table(lens.subarray(hl), hd) };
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
function zipEntry(buf, name3) {
  const u = new Uint8Array(buf), dv = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 101010256) e--;
  if (e < 0) throw new Error("zip: \u627E\u4E0D\u5230\u76EE\u9304");
  let p = dv.getUint32(e + 16, true);
  const n4 = dv.getUint16(e + 10, true), td = new TextDecoder();
  for (let i = 0; i < n4; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    if (td.decode(u.subarray(p + 46, p + 46 + nl)) === name3) {
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      return { method, start, csize, usize };
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error("zip: \u6C92\u6709 " + name3);
}

// src/ods_rows.js
var ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
var unent = (s) => s.indexOf("&") < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
var attr = (a, name3) => {
  const m = a.match(new RegExp("(?:^|\\s)" + name3 + '\\s*=\\s*"([^"]*)"'));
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
    const close = m[1] === "/", name3 = m[2], self = m[4] === "/";
    if (close) {
      depth--;
      if (depth === 0 && cur) {
        push(row, cur);
        cur = null;
      }
      continue;
    }
    if (depth === 0) {
      if (name3 === "table:table-cell" || name3 === "table:covered-table-cell") {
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

// src/py.js
var group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
function fixed2(x, d) {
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
    let out2 = fixed2(x, 5 - e);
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
    out = fixed2(x, p - 1 - exp);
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
    s = fixed2(v, prec === void 0 ? 6 : Number(prec));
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
  const s = fixed2(x, d);
  const v = Number((x < 0 ? "-" : "") + s);
  return d === 0 ? v : v;
}
function readCSV(text) {
  if (!text) return [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return [];
  const head2 = splitCSV(lines[0]);
  return lines.slice(1).map((l) => {
    const c = splitCSV(l);
    const o = {};
    head2.forEach((h, i) => o[h] = c[i] === void 0 ? "" : c[i]);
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
var writeCSV = (head2, rows3) => [head2, ...rows3].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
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
function num2(x) {
  if (INT.test(x)) return +x;
  if (x === "") return null;
  const s = pystrip(String(x).replace(/,/g, ""));
  if (/^[+-]?(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?$/.test(s)) return parseFloat(s.replace(/_/g, ""));
  if (/^[+-]?(?:inf|infinity)$/i.test(s)) return s[0] === "-" ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(s)) return NaN;
  return null;
}
var it = (x) => {
  const v = num2(x);
  return v !== null ? pyround(v) : 0;
};
var clean = (s) => (s || "").replace(/[\s　]+/g, "");
var ROC = (y) => parseInt(y, 10) + 1911;
var p2 = (m) => String(parseInt(m, 10)).padStart(2, "0");
var first = (sheets) => sheets.values().next().value || [];
function periodRows(rows3) {
  const out = [];
  let year = null;
  for (const r of rows3) {
    if (!r.length || !r[0]) continue;
    const lab = clean(r[0]);
    let m = lab.match(/^(\d{2,3})年$/);
    if (m) {
      year = ROC(m[1]);
      if (r.length > 2 && num2(r[1]) !== null) out.push([String(year), r]);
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
  const head2 = rows3.find((r) => r.length && r.some((c) => c.includes("\u81FA\u7063\u6843\u5712\u570B\u969B\u6A5F\u5834")));
  const cols = [];
  head2.forEach((c, i) => {
    const name3 = clean(c).replace(/^\d+\./, "");
    if (name3 === "\u7E3D\u8A08") cols.push(["ALL", i]);
    else if (name3 in AIRPORTS) cols.push([AIRPORTS[name3], i]);
  });
  if (!rows3.some((r) => r.includes("\u5408\u8A08"))) throw new Error("\u88683 \u683C\u5F0F\u8B8A\u4E86\uFF08\u627E\u4E0D\u5230\u300C\u5408\u8A08\u300D\uFF09");
  const out = [];
  for (const [period, r] of periodRows(rows3)) {
    for (const [code, i] of cols) {
      const flights2 = i < r.length ? it(r[i]) : 0, pax = i + 1 < r.length ? it(r[i + 1]) : 0;
      const nxt = Math.min(...cols.map(([, k]) => k).filter((k) => k > i), head2.length);
      const cargo = nxt - 1 < r.length ? num2(r[nxt - 1]) : null;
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
    const m = clean(c).match(/中華民國(\d{2,3})年/);
    if (m) return ROC(m[1]);
  }
  return null;
}
function parseLoadfactor(sheets) {
  const out = [];
  for (const [name3, scope] of LF_SHEETS) {
    const rows3 = sheets.get(name3);
    if (!rows3 || !rows3.length) continue;
    const y = rocYear(rows3);
    let block = -1;
    for (const r of rows3) {
      if (r.length && clean(r[0]) === "\u6708\u5225") {
        block++;
        continue;
      }
      const m = (r.length ? clean(r[0]) : "").match(/^(\d{1,2})月$/);
      if (!m || r.length < 13 || num2(r[1]) === null || !(block >= 0 && block <= 2)) continue;
      const lf = num2(r[4]);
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
    const a = clean(r[0]), b = clean(r[1]), c = clean(r[2]);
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
    const s = clean(c);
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
  for (const [name3, rows3] of sheets) {
    const m = name3.match(/^(\d+)(-\d)?(_\d)?$/);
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
  const a = clean(r[0]), b = clean(r[1]), c = clean(r[2]);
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
      const parse3 = seen[kind] !== version || !(st.done || []).includes(kind);
      if (parse3 || rawVer !== version) queue.push({ kind, version, url, parse: parse3, downloaded: rawVer === version });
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
    const head2 = ROUTE_FIELDS.join(",") + "\r\n";
    for (const [p, ls] of periods) puts.push([`data/flights/routes/${p}.csv`, head2 + ls.join("\r\n") + "\r\n", "text/csv; charset=utf-8"]);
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
  const head2 = r[0].map(pyStrip);
  const out = [], ks = cols.map((c) => [c, head2.indexOf(c)]).filter(([, k]) => k >= 0);
  for (const row of part(r, i, n4)) {
    if (row.length < head2.length || !isDigit(pyStrip(row[0]))) continue;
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
var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var T = {
  zh: { pt: " \u500B\u767E\u5206\u9EDE", vs_ly: "\u6BD4\u53BB\u5E74\u540C\u671F", updated: "\u8CC7\u6599\u66F4\u65B0" },
  en: { pt: " pts", vs_ly: "vs. a year ago", updated: "Updated" },
  ja: { pt: "\u30DD\u30A4\u30F3\u30C8", vs_ly: "\u524D\u5E74\u540C\u671F\u6BD4", updated: "\u30C7\u30FC\u30BF\u66F4\u65B0" },
  ko: { pt: "%p", vs_ly: "\uC804\uB144 \uB3D9\uAE30 \uB300\uBE44", updated: "\uB370\uC774\uD130 \uC5C5\uB370\uC774\uD2B8" }
};
function dt(lang, iso2) {
  const mo = Number(iso2.slice(5, 7)), d = Number(iso2.slice(8, 10)), hm = iso2.slice(11, 16);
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
function chip(val, label, unit = "%", digits = 1) {
  if (val === null || val === void 0) return "";
  const [cls, arrow] = val > 0.05 ? ["up", "\u25B2"] : val < -0.05 ? ["down", "\u25BC"] : ["flat", "\u25B6"];
  return `<span class="chg"><b class="chip ${cls}">${arrow} ${fmt(Math.abs(val), `.${digits}f`)}${unit}</b>${esc(label)}</span>`;
}
function recent(text, n4) {
  text = text.replace(/^\uFEFF/, "");
  const nl = text.indexOf("\n"), head2 = splitCSV(text.slice(0, nl).replace(/\r$/, ""));
  const iD = head2.indexOf("date"), iI = head2.indexOf("id"), iP = head2.indexOf("percent"), iC = head2.indexOf("capacity");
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
function rows2(lang, r, p) {
  const t = T[lang];
  return {
    reservoir: { num: `${fmt(r.pct, ".1f")}<small>%</small>`, chg: chip(r.last_year !== null ? r.pct - r.last_year : null, t.vs_ly, t.pt), chart: lineChart(r.spark), when: dt(lang, r.when) },
    updated: r.generated_at ? `${t.updated} ${esc(dt(lang, r.generated_at))}` : null
  };
}
var TH = {
  zh: { count: (n4) => `${fmt(n4, ",d")}<small>\u4EF6</small>`, vs: "\u6BD4\u53BB\u5E74\u540C\u5B63", when: (q) => `${q.slice(0, 4)} \u5E74\u7B2C ${q.slice(-1)} \u5B63` },
  en: { count: (n4) => fmt(n4, ",d"), vs: "vs. a year ago", when: (q) => `Q${q.slice(-1)} ${q.slice(0, 4)}` },
  ja: { count: (n4) => `${fmt(n4, ",d")}<small>\u4EF6</small>`, vs: "\u524D\u5E74\u540C\u671F\u6BD4", when: (q) => `${q.slice(0, 4)}\u5E74\u7B2C${q.slice(-1)}\u56DB\u534A\u671F` },
  ko: { count: (n4) => `${fmt(n4, ",d")}<small>\uAC74</small>`, vs: "\uC804\uB144 \uB3D9\uAE30 \uB300\uBE44", when: (q) => `${q.slice(0, 4)}\uB144 ${q.slice(-1)}\uBD84\uAE30` }
};
function barChart(vals, w = 140, h = 44) {
  if (!vals.length) return "";
  const hi = Math.max(...vals) || 1, n4 = vals.length, gap = n4 > 16 ? 2 : 3, bw = (w - gap * (n4 - 1)) / n4;
  const out = vals.map((v, i) => {
    const bh = Math.max(1.5, (h - 4) * v / hi);
    return `<rect class="${i === n4 - 1 ? "last" : "b"}" x="${fmt(i * (bw + gap), ".1f")}" y="${fmt(h - bh, ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(bh, ".1f")}" rx="1"/>`;
  });
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${out.join("")}</svg>`;
}
function barLabels(labels) {
  const gap = labels.length > 16 ? 2 : 3;
  return `<span class="ql" style="column-gap:${fmt(gap / 140 * 100, ".3f")}%">` + labels.map((x) => `<span><i>${esc(x.slice(0, 5))}</i>${esc(x.slice(5))}</span>`).join("") + "</span>";
}
function housingRow(lang, D2) {
  const tx = D2.tx["\u5168\u570B"], qs = D2.txSeasons, t = TH[lang];
  const n4 = tx.A.map((a, i) => a + tx.B[i]);
  const [y, q] = qs[qs.length - 1].split(" Q"), ago = `${+y - 1} Q${q}`, j2 = qs.indexOf(ago);
  const last = n4[n4.length - 1];
  return { num: t.count(last), chg: chip(j2 >= 0 ? (last / n4[j2] - 1) * 100 : null, t.vs), chart: barChart(n4), labels: barLabels(qs), when: t.when(qs[qs.length - 1]) };
}

// src/consts_res.json
var consts_res_default = { ISLAND_COUNTY: { \u6F8E\u6E56: "\u6F8E\u6E56\u7E23", \u91D1\u9580: "\u91D1\u9580\u7E23", \u99AC\u7956: "\u9023\u6C5F\u7E23" }, TANK: [[80, "#0b4a8f"], [60, "#1f7ad6"], [40, "#5aaee8"], [-1, "#8a55dd"]], LIGHTS: { N: ["\u85CD\u71C8", "\u6C34\u60C5\u6B63\u5E38", "#2f6fd6"], G: ["\u7DA0\u71C8", "\u6C34\u60C5\u63D0\u9192", "#2e9d4f"], Y: ["\u9EC3\u71C8", "\u6E1B\u58D3\u4F9B\u6C34", "#e2b000"], O: ["\u6A59\u71C8", "\u6E1B\u91CF\u4F9B\u6C34", "#ef7d1a"], R: ["\u7D05\u71C8", "\u5206\u5340\u4F9B\u6C34", "#d93a2f"] }, INFO_FIELDS: [["\u9109\u93AE\u5E02\u5340\u540D\u7A31", "\u4F4D\u7F6E"], ["\u6CB3\u5DDD\u540D\u7A31", "\u6CB3\u5DDD"], ["\u6A5F\u95DC\u540D\u7A31", "\u7BA1\u7406\u6A5F\u95DC"], ["\u578B\u5F0F", "\u58E9\u578B"], ["\u58E9\u5830\u9AD8", "\u58E9\u9AD8\uFF08\u516C\u5C3A\uFF09"], ["\u529F\u80FD", "\u7528\u9014"]], CHART_MIN_DAYS: 7, FOOT: { zh: "\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002", en: "An independent site, not affiliated with the government. All figures come from government open data.", ja: "\u672C\u30B5\u30A4\u30C8\u306F\u500B\u4EBA\u304C\u904B\u55B6\u3059\u308B\u975E\u516C\u5F0F\u30B5\u30A4\u30C8\u3067\u3001\u653F\u5E9C\u3068\u306F\u95A2\u4FC2\u3042\u308A\u307E\u305B\u3093\u3002\u6570\u5024\u306F\u3059\u3079\u3066\u653F\u5E9C\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u306B\u3088\u308B\u3082\u306E\u3067\u3059\u3002", ko: "\uC774 \uC0AC\uC774\uD2B8\uB294 \uAC1C\uC778\uC774 \uC6B4\uC601\uD558\uB294 \uBE44\uACF5\uC2DD \uC0AC\uC774\uD2B8\uB85C, \uC815\uBD80\uC640 \uAD00\uACC4\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4. \uBAA8\uB4E0 \uC218\uCE58\uB294 \uC815\uBD80 \uACF5\uACF5\uB370\uC774\uD130\uC5D0\uC11C \uAC00\uC838\uC654\uC2B5\uB2C8\uB2E4." }, MON: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], en: { RESERVOIRS: { "10201": "Shihmen Reservoir", "10203": "Xishi Reservoir", "10204": "Xinshan Reservoir", "10205": "Feitsui Reservoir", "10206": "Ronghua Dam", "10211": "Qingtan Weir", "10212": "Zhitan Dam", "10401": "Baoshan Reservoir", "10405": "Second Baoshan Reservoir", "10501": "Yongheshan Reservoir", "10503": "Dapu Reservoir", "10601": "Mingde Reservoir", "10802": "Luodong Weir", "20101": "Liyutan Reservoir", "20201": "Deji Reservoir", "20202": "Shigang Dam", "20405": "Shilin Weir", "20501": "Wushe Reservoir", "20502": "Sun Moon Lake Reservoir", "20503": "Jiji Weir", "20507": "Wujie Dam", "20508": "Minghu Lower Reservoir", "20509": "Hushan Reservoir", "30301": "Renyitan Reservoir", "30302": "Lantan Reservoir", "30306": "Neipuzi Reservoir", "30401": "Baihe Reservoir", "30403": "Deyuanpi Reservoir", "30501": "Wushantou Reservoir", "30502": "Zengwen Reservoir", "30503": "Nanhua Reservoir", "30504": "Jingmian Reservoir", "30601": "Hutoupi Reservoir", "30602": "Yanshuipi Reservoir", "30802": "Agongdian Reservoir", "30803": "Fengshan Reservoir", "31002": "Jiaxian Weir", "31201": "Mudan Reservoir", "31301": "Chenggong Reservoir", "50102": "Xingren Reservoir", "50103": "Dongwei Reservoir", "50104": "Chikan Underground Reservoir", "50105": "Xi'an Reservoir", "50106": "Qimei Reservoir", "50108": "Xiaochi Reservoir", "50109": "Wugou Pond", "50201": "Taihu Reservoir", "50202": "Tianpu Reservoir", "50203": "Yangminghu Reservoir", "50204": "Shanxi Reservoir", "50205": "Ronghu Reservoir", "50206": "Qingtian Reservoir", "50207": "Jinsha Reservoir", "50208": "Lianhu Reservoir", "50209": "Linghu Reservoir", "50210": "Xihu Reservoir", "50212": "Jinhu Reservoir", "50213": "Qionglin Reservoir", "50214": "Lanhu Reservoir", "50301": "Shengli Reservoir", "50302": "Qiuguishan Reservoir", "50303": "Zhuluo Dam", "50304": "Chushuiwo Upper Dam", "50305": "Chushuiwo Reservoir", "50306": "Jinsha Reservoir (Matsu)", "50307": "Jinsha No. 1 Reservoir", "50308": "Banli Reservoir", "50309": "Dongyong Reservoir", "50310": "Houwo Reservoir" }, REGIONS: { \u5168\u90E8: "All", \u5317\u90E8: "North", \u4E2D\u90E8: "Central", \u5357\u90E8: "South", \u6771\u90E8: "East", \u96E2\u5CF6: "Islands", \u6F8E\u6E56: "Penghu", \u91D1\u9580: "Kinmen", \u99AC\u7956: "Matsu" }, COUNTIES: { \u57FA\u9686\u5E02: "Keelung", \u81FA\u5317\u5E02: "Taipei", \u65B0\u5317\u5E02: "New Taipei", \u6843\u5712\u5E02: "Taoyuan", \u65B0\u7AF9\u5E02: "Hsinchu City", \u65B0\u7AF9\u7E23: "Hsinchu County", \u82D7\u6817\u7E23: "Miaoli", \u81FA\u4E2D\u5E02: "Taichung", \u5F70\u5316\u7E23: "Changhua", \u5357\u6295\u7E23: "Nantou", \u96F2\u6797\u7E23: "Yunlin", \u5609\u7FA9\u5E02: "Chiayi City", \u5609\u7FA9\u7E23: "Chiayi County", \u81FA\u5357\u5E02: "Tainan", \u9AD8\u96C4\u5E02: "Kaohsiung", \u5C4F\u6771\u7E23: "Pingtung", \u5B9C\u862D\u7E23: "Yilan", \u82B1\u84EE\u7E23: "Hualien", \u81FA\u6771\u7E23: "Taitung", \u6F8E\u6E56\u7E23: "Penghu", \u91D1\u9580\u7E23: "Kinmen", \u9023\u6C5F\u7E23: "Lienchiang (Matsu)" }, LIGHTS: { N: ["Blue", "Normal", "Normal water supply"], G: ["Green", "Advisory", "Advisory: tighter water allocation"], Y: ["Yellow", "Low pressure", "Reduced pressure at off-peak hours"], O: ["Orange", "Cutbacks", "Reduced supply to large users, pools, car washes"], R: ["Red", "Rationing", "Rotating supply cuts by district, or fixed-point supply"] }, DAM_TYPES: { \u571F\u77F3\u58E9: "Earth and rockfill", \u6EFE\u58D3\u5F0F\u571F\u77F3\u58E9: "Rolled earth and rockfill", \u6EFE\u58D3\u571F\u77F3\u58E9: "Rolled earth and rockfill", \u571F\u58E9: "Earthfill", \u6EFE\u58D3\u5F0F\u571F\u58E9: "Rolled earthfill", \u4E2D\u592E\u5FC3\u5C64\u5206\u571F\u58E9: "Zoned earthfill (central core)", \u6DF7\u51DD\u571F\u5FC3\u7246\u571F\u58E9: "Earthfill with concrete core", \u6DF7\u51DD\u571F\u91CD\u529B\u58E9: "Concrete gravity", \u6DF7\u51DD\u571F\u62F1\u58E9: "Concrete arch", \u6DF7\u51DD\u571F\u53CC\u66F2\u7DDA\u62F1\u58E9: "Concrete double-curvature arch", \u62F1\u5F62\u91CD\u529B\u5F0F\u6DF7\u51DD\u571F\u58E9: "Concrete arch-gravity", \u6DF7\u51DD\u571F\u5830: "Concrete weir", \u6DF7\u51DD\u571F\u58E9\u53CA\u5806\u77F3\u58E9: "Concrete and rockfill" }, PURPOSES: { \u516C\u5171\u7D66\u6C34: "Public water supply", \u704C\u6E89: "Irrigation", \u89C0\u5149: "Tourism", \u767C\u96FB: "Hydropower", \u9632\u6D2A: "Flood control", \u5DE5\u696D\u7528\u6C34: "Industrial water" } }, ja: { RESERVOIRS: { "10201": "\u77F3\u9580\u30C0\u30E0", "10203": "\u897F\u52E2\u30C0\u30E0", "10204": "\u65B0\u5C71\u30C0\u30E0", "10205": "\u7FE1\u7FE0\u30C0\u30E0", "10206": "\u6804\u83EF\u30C0\u30E0", "10211": "\u9752\u6F6D\u5830", "10212": "\u76F4\u6F6D\u30C0\u30E0", "10401": "\u5B9D\u5C71\u30C0\u30E0", "10405": "\u5B9D\u5C71\u7B2C\u4E8C\u30C0\u30E0", "10501": "\u6C38\u548C\u5C71\u30C0\u30E0", "10503": "\u5927\u57D4\u30C0\u30E0", "10601": "\u660E\u5FB3\u30C0\u30E0", "10802": "\u7F85\u6771\u5830", "20101": "\u9BC9\u9B5A\u6F6D\u30C0\u30E0", "20201": "\u5FB3\u57FA\u30C0\u30E0", "20202": "\u77F3\u5CA1\u30C0\u30E0", "20405": "\u58EB\u6797\u5830", "20501": "\u9727\u793E\u30C0\u30E0", "20502": "\u65E5\u6708\u6F6D\u30C0\u30E0", "20503": "\u96C6\u96C6\u5830", "20507": "\u6B66\u754C\u30C0\u30E0", "20508": "\u660E\u6E56\u4E0B\u6C60\u30C0\u30E0", "20509": "\u6E56\u5C71\u30C0\u30E0", "30301": "\u4EC1\u7FA9\u6F6D\u30C0\u30E0", "30302": "\u862D\u6F6D\u30C0\u30E0", "30306": "\u5185\u57D4\u5B50\u30C0\u30E0", "30401": "\u767D\u6CB3\u30C0\u30E0", "30403": "\u5FB3\u5143\u57E4\u30C0\u30E0", "30501": "\u70CF\u5C71\u982D\u30C0\u30E0", "30502": "\u66FD\u6587\u30C0\u30E0", "30503": "\u5357\u5316\u30C0\u30E0", "30504": "\u93E1\u9762\u30C0\u30E0", "30601": "\u864E\u982D\u57E4\u30C0\u30E0", "30602": "\u5869\u6C34\u57E4\u30C0\u30E0", "30802": "\u963F\u516C\u5E97\u30C0\u30E0", "30803": "\u9CF3\u5C71\u30C0\u30E0", "31002": "\u7532\u4ED9\u5830", "31201": "\u7261\u4E39\u30C0\u30E0", "31301": "\u6210\u529F\u30C0\u30E0", "50102": "\u8208\u4EC1\u30C0\u30E0", "50103": "\u6771\u885B\u30C0\u30E0", "50104": "\u8D64\u5D01\u5730\u4E0B\u30C0\u30E0", "50105": "\u897F\u5B89\u30C0\u30E0", "50106": "\u4E03\u7F8E\u30C0\u30E0", "50108": "\u5C0F\u6C60\u30C0\u30E0", "50109": "\u70CF\u6E9D\u8CAF\u6C34\u6C60", "50201": "\u592A\u6E56\u30C0\u30E0", "50202": "\u7530\u57D4\u30C0\u30E0", "50203": "\u967D\u660E\u6E56\u30C0\u30E0", "50204": "\u5C71\u897F\u30C0\u30E0", "50205": "\u6804\u6E56\u30C0\u30E0", "50206": "\u64CE\u5929\u30C0\u30E0", "50207": "\u91D1\u6C99\u30C0\u30E0", "50208": "\u84EE\u6E56\u30C0\u30E0", "50209": "\u83F1\u6E56\u30C0\u30E0", "50210": "\u897F\u6E56\u30C0\u30E0", "50212": "\u91D1\u6E56\u30C0\u30E0", "50213": "\u74CA\u6797\u30C0\u30E0", "50214": "\u862D\u6E56", "50301": "\u52DD\u5229\u30C0\u30E0", "50302": "\u79CB\u6842\u5C71\u30C0\u30E0", "50303": "\u73E0\u87BA\u30C0\u30E0", "50304": "\u5132\u6C34\u6C83\u4E0A\u30C0\u30E0", "50305": "\u5132\u6C34\u6C83\u30C0\u30E0", "50306": "\u6D25\u6C99\u30C0\u30E0", "50307": "\u6D25\u6C99\u4E00\u53F7\u30C0\u30E0", "50308": "\u5742\u91CC\u30C0\u30E0", "50309": "\u6771\u6E67\u30C0\u30E0", "50310": "\u540E\u6C83\u30C0\u30E0" }, REGIONS: { \u5168\u90E8: "\u3059\u3079\u3066", \u5317\u90E8: "\u5317\u90E8", \u4E2D\u90E8: "\u4E2D\u90E8", \u5357\u90E8: "\u5357\u90E8", \u6771\u90E8: "\u6771\u90E8", \u96E2\u5CF6: "\u96E2\u5CF6", \u6F8E\u6E56: "\u6F8E\u6E56", \u91D1\u9580: "\u91D1\u9580", \u99AC\u7956: "\u99AC\u7956" }, COUNTIES: { \u57FA\u9686\u5E02: "\u57FA\u9686\u5E02", \u81FA\u5317\u5E02: "\u53F0\u5317\u5E02", \u65B0\u5317\u5E02: "\u65B0\u5317\u5E02", \u6843\u5712\u5E02: "\u6843\u5712\u5E02", \u65B0\u7AF9\u5E02: "\u65B0\u7AF9\u5E02", \u65B0\u7AF9\u7E23: "\u65B0\u7AF9\u770C", \u82D7\u6817\u7E23: "\u82D7\u6817\u770C", \u81FA\u4E2D\u5E02: "\u53F0\u4E2D\u5E02", \u5F70\u5316\u7E23: "\u5F70\u5316\u770C", \u5357\u6295\u7E23: "\u5357\u6295\u770C", \u96F2\u6797\u7E23: "\u96F2\u6797\u770C", \u5609\u7FA9\u5E02: "\u5609\u7FA9\u5E02", \u5609\u7FA9\u7E23: "\u5609\u7FA9\u770C", \u81FA\u5357\u5E02: "\u53F0\u5357\u5E02", \u9AD8\u96C4\u5E02: "\u9AD8\u96C4\u5E02", \u5C4F\u6771\u7E23: "\u5C4F\u6771\u770C", \u5B9C\u862D\u7E23: "\u5B9C\u862D\u770C", \u82B1\u84EE\u7E23: "\u82B1\u84EE\u770C", \u81FA\u6771\u7E23: "\u53F0\u6771\u770C", \u6F8E\u6E56\u7E23: "\u6F8E\u6E56\u770C", \u91D1\u9580\u7E23: "\u91D1\u9580\u770C", \u9023\u6C5F\u7E23: "\u9023\u6C5F\u770C" }, LIGHTS: { N: ["\u9752\u4FE1\u53F7", "\u6C34\u60C5\u6B63\u5E38", "\u6C34\u60C5\u6B63\u5E38"], G: ["\u7DD1\u4FE1\u53F7", "\u6C34\u60C5\u6CE8\u610F", "\u6C34\u60C5\u6CE8\u610F\uFF1A\u6C34\u6E90\u306E\u878D\u901A\u30FB\u8ABF\u6574\u3092\u5F37\u5316"], Y: ["\u9EC4\u4FE1\u53F7", "\u6E1B\u5727\u7D66\u6C34", "\u6E1B\u5727\u7D66\u6C34\uFF1A\u4F7F\u7528\u306E\u5C11\u306A\u3044\u6642\u9593\u5E2F\u306B\u6C34\u5727\u3092\u4E0B\u3052\u308B"], O: ["\u30AA\u30EC\u30F3\u30B8\u4FE1\u53F7", "\u6E1B\u91CF\u7D66\u6C34", "\u6E1B\u91CF\u7D66\u6C34\uFF1A\u5927\u53E3\u5229\u7528\u8005\u30FB\u30D7\u30FC\u30EB\u30FB\u6D17\u8ECA\u306A\u3069\u3078\u306E\u7D66\u6C34\u3092\u524A\u6E1B"], R: ["\u8D64\u4FE1\u53F7", "\u533A\u57DF\u5225\u7D66\u6C34", "\u533A\u57DF\u5225\u30FB\u5B9A\u70B9\u7D66\u6C34\uFF1A\u5730\u533A\u3054\u3068\u306E\u8F2A\u756A\u65AD\u6C34\u3001\u307E\u305F\u306F\u7D66\u6C34\u6240\u3067\u306E\u7D66\u6C34"] }, DAM_TYPES: { \u571F\u77F3\u58E9: "\u30D5\u30A3\u30EB\u30C0\u30E0\uFF08\u571F\u30FB\u5CA9\uFF09", \u6EFE\u58D3\u5F0F\u571F\u77F3\u58E9: "\u8EE2\u5727\u5F0F\u30D5\u30A3\u30EB\u30C0\u30E0", \u6EFE\u58D3\u571F\u77F3\u58E9: "\u8EE2\u5727\u5F0F\u30D5\u30A3\u30EB\u30C0\u30E0", \u571F\u58E9: "\u30A2\u30FC\u30B9\u30C0\u30E0", \u6EFE\u58D3\u5F0F\u571F\u58E9: "\u8EE2\u5727\u5F0F\u30A2\u30FC\u30B9\u30C0\u30E0", \u4E2D\u592E\u5FC3\u5C64\u5206\u571F\u58E9: "\u4E2D\u592E\u30B3\u30A2\u578B\u30BE\u30FC\u30F3\u30A2\u30FC\u30B9\u30C0\u30E0", \u6DF7\u51DD\u571F\u5FC3\u7246\u571F\u58E9: "\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30B3\u30A2\u578B\u30A2\u30FC\u30B9\u30C0\u30E0", \u6DF7\u51DD\u571F\u91CD\u529B\u58E9: "\u91CD\u529B\u5F0F\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0", \u6DF7\u51DD\u571F\u62F1\u58E9: "\u30A2\u30FC\u30C1\u5F0F\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0", \u6DF7\u51DD\u571F\u53CC\u66F2\u7DDA\u62F1\u58E9: "\u30C9\u30FC\u30E0\u578B\u30A2\u30FC\u30C1\u5F0F\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0", \u62F1\u5F62\u91CD\u529B\u5F0F\u6DF7\u51DD\u571F\u58E9: "\u91CD\u529B\u5F0F\u30A2\u30FC\u30C1\u30C0\u30E0", \u6DF7\u51DD\u571F\u5830: "\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u5830", \u6DF7\u51DD\u571F\u58E9\u53CA\u5806\u77F3\u58E9: "\u30B3\u30F3\u30AF\u30EA\u30FC\u30C8\u30C0\u30E0\u30FB\u30ED\u30C3\u30AF\u30D5\u30A3\u30EB\u30C0\u30E0" }, PURPOSES: { \u516C\u5171\u7D66\u6C34: "\u4E0A\u6C34\u9053\u7528\u6C34", \u704C\u6E89: "\u304B\u3093\u304C\u3044\u7528\u6C34", \u89C0\u5149: "\u89B3\u5149", \u767C\u96FB: "\u767A\u96FB", \u9632\u6D2A: "\u6D2A\u6C34\u8ABF\u7BC0", \u5DE5\u696D\u7528\u6C34: "\u5DE5\u696D\u7528\u6C34" } }, ko: { RESERVOIRS: { "10201": "\uC2A4\uBA3C \uC800\uC218\uC9C0", "10203": "\uC2DC\uC2A4 \uC800\uC218\uC9C0", "10204": "\uC2E0\uC0B0 \uC800\uC218\uC9C0", "10205": "\uD398\uC774\uCD94\uC774 \uC800\uC218\uC9C0", "10206": "\uB8FD\uD654 \uB310", "10211": "\uCE6D\uD0C4 \uBCF4", "10212": "\uC988\uD0C4 \uB310", "10401": "\uBC14\uC624\uC0B0 \uC800\uC218\uC9C0", "10405": "\uC81C2\uBC14\uC624\uC0B0 \uC800\uC218\uC9C0", "10501": "\uC735\uD5C8\uC0B0 \uC800\uC218\uC9C0", "10503": "\uB2E4\uD478 \uC800\uC218\uC9C0", "10601": "\uBC0D\uB354 \uC800\uC218\uC9C0", "10802": "\uB904\uB465 \uBCF4", "20101": "\uB9AC\uC704\uD0C4 \uC800\uC218\uC9C0", "20201": "\uB354\uC9C0 \uC800\uC218\uC9C0", "20202": "\uC2A4\uAC15 \uB310", "20405": "\uC2A4\uB9B0 \uBCF4", "20501": "\uC6B0\uC11C \uC800\uC218\uC9C0", "20502": "\uB974\uC6E8\uD0C4 \uC800\uC218\uC9C0", "20503": "\uC9C0\uC9C0 \uBCF4", "20507": "\uC6B0\uC81C \uB310", "20508": "\uBC0D\uD6C4 \uD558\uBD80 \uC800\uC218\uC9C0", "20509": "\uD6C4\uC0B0 \uC800\uC218\uC9C0", "30301": "\uB7F0\uC774\uD0C4 \uC800\uC218\uC9C0", "30302": "\uB780\uD0C4 \uC800\uC218\uC9C0", "30306": "\uB124\uC774\uD478\uCBD4 \uC800\uC218\uC9C0", "30401": "\uBC14\uC774\uD5C8 \uC800\uC218\uC9C0", "30403": "\uB354\uC704\uC548\uD53C \uC800\uC218\uC9C0", "30501": "\uC6B0\uC0B0\uD130\uC6B0 \uC800\uC218\uC9C0", "30502": "\uCA61\uC6D0 \uC800\uC218\uC9C0", "30503": "\uB09C\uD654 \uC800\uC218\uC9C0", "30504": "\uC9D5\uBA90 \uC800\uC218\uC9C0", "30601": "\uD6C4\uD130\uC6B0\uD53C \uC800\uC218\uC9C0", "30602": "\uC60C\uC218\uC774\uD53C \uC800\uC218\uC9C0", "30802": "\uC544\uAD81\uB3AC \uC800\uC218\uC9C0", "30803": "\uD391\uC0B0 \uC800\uC218\uC9C0", "31002": "\uC790\uC174 \uBCF4", "31201": "\uBB34\uB2E8 \uC800\uC218\uC9C0", "31301": "\uCCAD\uAD81 \uC800\uC218\uC9C0", "50102": "\uC2F1\uB7F0 \uC800\uC218\uC9C0", "50103": "\uB465\uC6E8\uC774 \uC800\uC218\uC9C0", "50104": "\uCE20\uCE78 \uC9C0\uD558 \uB310", "50105": "\uC2DC\uC548 \uC800\uC218\uC9C0", "50106": "\uCE58\uBA54\uC774 \uC800\uC218\uC9C0", "50108": "\uC0E4\uC624\uCE20 \uC800\uC218\uC9C0", "50109": "\uC6B0\uAC70\uC6B0 \uC800\uC218\uC9C0", "50201": "\uD0C0\uC774\uD6C4 \uC800\uC218\uC9C0", "50202": "\uD188\uD478 \uC800\uC218\uC9C0", "50203": "\uC591\uBC0D\uD6C4 \uC800\uC218\uC9C0", "50204": "\uC0B0\uC2DC \uC800\uC218\uC9C0", "50205": "\uB8FD\uD6C4 \uC800\uC218\uC9C0", "50206": "\uCE6D\uD188 \uC800\uC218\uC9C0", "50207": "\uC9C4\uC0AC \uC800\uC218\uC9C0", "50208": "\uB844\uD6C4 \uC800\uC218\uC9C0", "50209": "\uB9C1\uD6C4 \uC800\uC218\uC9C0", "50210": "\uC2DC\uD6C4 \uC800\uC218\uC9C0", "50212": "\uC9C4\uD6C4 \uC800\uC218\uC9C0", "50213": "\uCDA9\uB9B0 \uC800\uC218\uC9C0", "50214": "\uB780\uD6C4", "50301": "\uC131\uB9AC \uC800\uC218\uC9C0", "50302": "\uCD94\uAD6C\uC774\uC0B0 \uC800\uC218\uC9C0", "50303": "\uC8FC\uB904 \uC800\uC218\uC9C0", "50304": "\uCD94\uC218\uC774\uC6CC \uC0C1\uBD80 \uC800\uC218\uC9C0", "50305": "\uCD94\uC218\uC774\uC6CC \uC800\uC218\uC9C0", "50306": "\uC9C4\uC0AC(\u6D25\u6C99) \uC800\uC218\uC9C0", "50307": "\uC9C4\uC0AC 1\uD638 \uC800\uC218\uC9C0", "50308": "\uBC18\uB9AC \uC800\uC218\uC9C0", "50309": "\uB465\uC735 \uC800\uC218\uC9C0", "50310": "\uD5C8\uC6B0\uC6CC \uC800\uC218\uC9C0" }, REGIONS: { \u5168\u90E8: "\uC804\uCCB4", \u5317\u90E8: "\uBD81\uBD80", \u4E2D\u90E8: "\uC911\uBD80", \u5357\u90E8: "\uB0A8\uBD80", \u6771\u90E8: "\uB3D9\uBD80", \u96E2\u5CF6: "\uC12C \uC9C0\uC5ED", \u6F8E\u6E56: "\uD391\uD6C4", \u91D1\u9580: "\uC9C4\uBA3C", \u99AC\u7956: "\uB9C8\uCB48" }, COUNTIES: { \u57FA\u9686\u5E02: "\uC9C0\uB8FD\uC2DC", \u81FA\u5317\u5E02: "\uD0C0\uC774\uBCA0\uC774\uC2DC", \u65B0\u5317\u5E02: "\uC2E0\uBCA0\uC774\uC2DC", \u6843\u5712\u5E02: "\uD0C0\uC624\uC704\uC548\uC2DC", \u65B0\u7AF9\u5E02: "\uC2E0\uC8FC\uC2DC", \u65B0\u7AF9\u7E23: "\uC2E0\uC8FC\uD604", \u82D7\u6817\u7E23: "\uBA00\uC624\uB9AC\uD604", \u81FA\u4E2D\u5E02: "\uD0C0\uC774\uC911\uC2DC", \u5F70\u5316\u7E23: "\uC7A5\uD654\uD604", \u5357\u6295\u7E23: "\uB09C\uD130\uC6B0\uD604", \u96F2\u6797\u7E23: "\uC708\uB9B0\uD604", \u5609\u7FA9\u5E02: "\uC790\uC774\uC2DC", \u5609\u7FA9\u7E23: "\uC790\uC774\uD604", \u81FA\u5357\u5E02: "\uD0C0\uC774\uB09C\uC2DC", \u9AD8\u96C4\u5E02: "\uAC00\uC624\uC29D\uC2DC", \u5C4F\u6771\u7E23: "\uD551\uB465\uD604", \u5B9C\u862D\u7E23: "\uC774\uB780\uD604", \u82B1\u84EE\u7E23: "\uD654\uB844\uD604", \u81FA\u6771\u7E23: "\uD0C0\uC774\uB465\uD604", \u6F8E\u6E56\u7E23: "\uD391\uD6C4\uD604", \u91D1\u9580\u7E23: "\uC9C4\uBA3C\uD604", \u9023\u6C5F\u7E23: "\uB844\uC7A5\uD604(\uB9C8\uCB48)" }, LIGHTS: { N: ["\uD30C\uB780\uBD88", "\uC815\uC0C1", "\uBB3C \uC218\uAE09 \uC815\uC0C1"], G: ["\uCD08\uB85D\uBD88", "\uC8FC\uC758", "\uBB3C \uC218\uAE09 \uC8FC\uC758: \uC218\uC6D0 \uC870\uC815 \uAC15\uD654"], Y: ["\uB178\uB780\uBD88", "\uAC10\uC555 \uAE09\uC218", "\uAC10\uC555 \uAE09\uC218: \uC0AC\uC6A9\uB7C9\uC774 \uC801\uC740 \uC2DC\uAC04\uB300\uC5D0 \uC218\uC555\uC744 \uB0AE\uCDA4"], O: ["\uC8FC\uD669\uBD88", "\uAC10\uB7C9 \uAE09\uC218", "\uAC10\uB7C9 \uAE09\uC218: \uB300\uB7C9 \uC0AC\uC6A9\uC790\xB7\uC218\uC601\uC7A5\xB7\uC138\uCC28\uC7A5 \uB4F1\uC758 \uAE09\uC218\uB97C \uC904\uC784"], R: ["\uBE68\uAC04\uBD88", "\uAD6C\uC5ED\uBCC4 \uAE09\uC218", "\uAD6C\uC5ED\uBCC4\xB7\uC9C0\uC815 \uC7A5\uC18C \uAE09\uC218: \uC9C0\uC5ED\uBCC4\uB85C \uB3CC\uC544\uAC00\uBA70 \uB2E8\uC218\uD558\uAC70\uB098 \uAE09\uC218\uC18C\uC5D0\uC11C \uAE09\uC218"] }, DAM_TYPES: { \u571F\u77F3\u58E9: "\uD544\uB310(\uD759\xB7\uC554\uC11D)", \u6EFE\u58D3\u5F0F\u571F\u77F3\u58E9: "\uB2E4\uC9D0\uC2DD \uD544\uB310", \u6EFE\u58D3\u571F\u77F3\u58E9: "\uB2E4\uC9D0\uC2DD \uD544\uB310", \u571F\u58E9: "\uD759\uB310", \u6EFE\u58D3\u5F0F\u571F\u58E9: "\uB2E4\uC9D0\uC2DD \uD759\uB310", \u4E2D\u592E\u5FC3\u5C64\u5206\u571F\u58E9: "\uC911\uC2EC \uCF54\uC5B4\uD615 \uC874 \uD759\uB310", \u6DF7\u51DD\u571F\u5FC3\u7246\u571F\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uC2EC\uBCBD \uD759\uB310", \u6DF7\u51DD\u571F\u91CD\u529B\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uC911\uB825\uC2DD \uB310", \u6DF7\u51DD\u571F\u62F1\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uC544\uCE58\uB310", \u6DF7\u51DD\u571F\u53CC\u66F2\u7DDA\u62F1\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uB3D4\uD615 \uC544\uCE58\uB310", \u62F1\u5F62\u91CD\u529B\u5F0F\u6DF7\u51DD\u571F\u58E9: "\uC911\uB825\uC2DD \uC544\uCE58\uB310", \u6DF7\u51DD\u571F\u5830: "\uCF58\uD06C\uB9AC\uD2B8 \uBCF4", \u6DF7\u51DD\u571F\u58E9\u53CA\u5806\u77F3\u58E9: "\uCF58\uD06C\uB9AC\uD2B8 \uB310\xB7\uC11D\uAD34\uB310" }, PURPOSES: { \u516C\u5171\u7D66\u6C34: "\uC0DD\uD65C\uC6A9\uC218", \u704C\u6E89: "\uB18D\uC5C5\uC6A9\uC218", \u89C0\u5149: "\uAD00\uAD11", \u767C\u96FB: "\uBC1C\uC804", \u9632\u6D2A: "\uD64D\uC218 \uC870\uC808", \u5DE5\u696D\u7528\u6C34: "\uACF5\uC5C5\uC6A9\uC218" } } };

// src/reservoir_page.js
var { ISLAND_COUNTY, TANK, LIGHTS, INFO_FIELDS, CHART_MIN_DAYS, FOOT, MON: MON2 } = consts_res_default;
var isNum = (x) => typeof x === "number";
var fmt2 = (n4, d = 0) => n4 === null || n4 === void 0 ? "\u2013" : fmt(n4, `,.${d}f`);
var vol = (n4) => fmt2(n4, n4 !== null && n4 !== void 0 && n4 < 100 ? 1 : 0);
function volM(n4) {
  if (n4 === null || n4 === void 0) return "\u2013";
  const v = n4 / 100;
  return fmt2(v, v < 10 ? 2 : 1);
}
var enTime = (iso2) => iso2 ? `${MON2[Number(iso2.slice(5, 7)) - 1]} ${Number(iso2.slice(8, 10))}, ${iso2.slice(11, 16)}` : "";
var enDate = (d) => d ? `${MON2[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : "";
var twTime = (iso2) => iso2 ? `${Number(iso2.slice(5, 7))}/${Number(iso2.slice(8, 10))} ${iso2.slice(11, 16)}` : "";
var ok = (r) => isNum(r.percent) && r.percent >= 0 && !r.suspect;
var L = (lang, zh, en3, ja3, ko3) => lang === "en" ? en3 : lang === "ja" ? ja3 : lang === "ko" ? ko3 : zh;
var pstr = (v) => String(v);
var truthy = (v) => v !== null && v !== void 0 && v !== "" && v !== 0 && v !== false;
function countyOf(r, info) {
  if (ISLAND_COUNTY[r.region] !== void 0) return ISLAND_COUNTY[r.region];
  const loc = (info || {})["\u9109\u93AE\u5E02\u5340\u540D\u7A31"] || "";
  const c = [...loc].slice(0, 3).join("").replace(/巿/g, "\u5E02").replace(/台/g, "\u81FA");
  return c.endsWith("\u5E02") || c.endsWith("\u7E23") ? c : null;
}
var T2 = (lang) => consts_res_default[lang];
var trName = (lang, x) => lang === "zh" ? x.name : T2(lang).RESERVOIRS[String(x.id)] !== void 0 ? T2(lang).RESERVOIRS[String(x.id)] : x.name;
var purposes = (lang, zh) => String(zh || "").replace(/,/g, "\u3001").split("\u3001").filter((p) => p.trim()).map((p) => T2(lang).PURPOSES[p.trim()] !== void 0 ? T2(lang).PURPOSES[p.trim()] : p.trim()).join(lang === "ja" ? "\u3001" : ", ");
function load(latestText, historyText, infoText) {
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
  const legend = hasLast ? `<p class="legend"><span class="k now"></span>${L(lang, "\u4ECA\u5E74", "This year", "\u4ECA\u5E74", "\uC62C\uD574")}<span class="k ly"></span>${L(lang, "\u53BB\u5E74\u540C\u671F", "Same day last year", "\u524D\u5E74\u540C\u65E5", "\uC791\uB144 \uAC19\uC740 \uB0A0")}</p>` : "";
  const n4 = days.length;
  const title = L(lang, `\u904E\u53BB ${n4} \u5929\u84C4\u6C34\u7387`, `Storage over the last ${n4} days`, `\u904E\u53BB${n4}\u65E5\u9593\u306E\u8CAF\u6C34\u7387`, `\uCD5C\uADFC ${n4}\uC77C \uC800\uC218\uC728`);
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
  let table2, summary, h2;
  const n4 = rows3.length;
  if (en3) {
    table2 = `<table><tr><th>Date</th><th class="n">Storage %</th><th class="n">Storage</th><th class="n">Inflow</th></tr>${body}</table><p class="lead">Storage and inflow in million m\xB3</p>`;
    summary = "Daily figures";
    h2 = `Storage over the last ${n4} days`;
  } else if (lang === "ja") {
    table2 = `<table><tr><th>\u65E5\u4ED8</th><th class="n">\u8CAF\u6C34\u7387</th><th class="n">\u8CAF\u6C34\u91CF</th><th class="n">\u6D41\u5165\u91CF</th></tr>${body}</table><p class="lead">\u8CAF\u6C34\u91CF\u30FB\u6D41\u5165\u91CF\u306E\u5358\u4F4D\uFF1A\u4E07m\xB3\uFF08\u7D041\u4E07\u30C8\u30F3\uFF09</p>`;
    summary = "\u65E5\u5225\u306E\u6570\u5024\u3092\u898B\u308B";
    h2 = `\u76F4\u8FD1${n4}\u65E5\u9593\u306E\u8CAF\u6C34\u7387`;
  } else if (lang === "ko") {
    table2 = `<table><tr><th>\uB0A0\uC9DC</th><th class="n">\uC800\uC218\uC728</th><th class="n">\uC800\uC218\uB7C9</th><th class="n">\uC720\uC785\uB7C9</th></tr>${body}</table><p class="lead">\uC800\uC218\uB7C9\xB7\uC720\uC785\uB7C9 \uB2E8\uC704: \uB9CC m\xB3(\uC57D 1\uB9CC \uD1A4)</p>`;
    summary = "\uC77C\uBCC4 \uC218\uCE58 \uBCF4\uAE30";
    h2 = `\uCD5C\uADFC ${n4}\uC77C \uC800\uC218\uC728`;
  } else {
    table2 = `<table><tr><th>\u65E5\u671F</th><th class="n">\u84C4\u6C34\u7387</th><th class="n">\u84C4\u6C34\u91CF</th><th class="n">\u9032\u6C34\u91CF</th></tr>${body}</table><p class="lead">\u84C4\u6C34\u91CF\u3001\u9032\u6C34\u91CF\u55AE\u4F4D\uFF1A\u842C\u7ACB\u65B9\u516C\u5C3A\uFF08\u7D04\u842C\u5678\uFF09</p>`;
    summary = "\u770B\u6BCF\u65E5\u6578\u5B57";
    h2 = `\u6700\u8FD1 ${n4} \u5929\u84C4\u6C34\u7387`;
  }
  if (n4 >= CHART_MIN_DAYS) return `<section class="box"><details><summary>${summary}</summary>${table2}</details></section>`;
  return `<section class="box"><h2>${h2}</h2>${table2}</section>`;
}
var STATS = [
  ["water_level", "\u6C34\u4F4D", "Water level", "\u6C34\u4F4D", "\uC218\uC704", "\u516C\u5C3A", "m", "m", "m", 2, false],
  ["full_level", "\u6EFF\u6C34\u4F4D", "Full level", "\u6E80\u6C34\u4F4D", "\uB9CC\uC218\uC704", "\u516C\u5C3A", "m", "m", "m", 1, false],
  ["inflow_daily", "\u6628\u65E5\u9032\u6C34\u91CF", "Inflow yesterday", "\u524D\u65E5\u306E\u6D41\u5165\u91CF", "\uC5B4\uC81C \uC720\uC785\uB7C9", "\u842C\u5678", "million m\xB3", "\u4E07m\xB3", "\uB9CC m\xB3", 1, true],
  ["outflow_daily", "\u6628\u65E5\u53D6\u7528\u91CF", "Drawn yesterday", "\u524D\u65E5\u306E\u53D6\u6C34\u91CF", "\uC5B4\uC81C \uCDE8\uC218\uB7C9", "\u842C\u5678", "million m\xB3", "\u4E07m\xB3", "\uB9CC m\xB3", 1, true],
  ["rainfall_daily", "\u6628\u65E5\u96C6\u6C34\u5340\u96E8\u91CF", "Catchment rain yesterday", "\u524D\u65E5\u306E\u6D41\u57DF\u96E8\u91CF", "\uC5B4\uC81C \uC720\uC5ED \uAC15\uC6B0\uB7C9", "\u6BEB\u7C73", "mm", "mm", "mm", 1, false],
  ["inflow_cms", "\u76EE\u524D\u9032\u6C34", "Inflow now", "\u73FE\u5728\u306E\u6D41\u5165\u91CF", "\uD604\uC7AC \uC720\uC785\uB7C9", "\u7ACB\u65B9\u516C\u5C3A/\u79D2", "m\xB3/s", "m\xB3/s", "m\xB3/s", 1, false]
];
function page(r, info, hist, alert, peers, updated, lang) {
  const en3 = lang === "en", ja3 = lang === "ja", ko3 = lang === "ko";
  const rid = r.id;
  const name3 = trName(lang, r);
  const region = lang === "zh" ? r.region : T2(lang).REGIONS[r.region] !== void 0 ? T2(lang).REGIONS[r.region] : r.region;
  const when = en3 ? enTime(r.observed_at) || enDate(r.daily_date) : twTime(r.observed_at) || (r.daily_date || "").slice(5).replace(/-/g, "/");
  let title, desc, big, tank;
  if (ok(r)) {
    const p = r.percent, ps = fmt(p, ".1f");
    if (en3) {
      title = `${name3} Water Level, Storage & % Full | Taiwan Data`;
      desc = `Live water level, effective storage and percent full for ${name3}, Taiwan, with the recent storage trend. Updated hourly from Water Resources Agency open data.`;
    } else if (ja3) {
      title = `${name3}\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u6C34\u4F4D\u30FB\u8CAF\u6C34\u91CF\u30FB\u8CAF\u6C34\u7387\uFF5CTaiwan Data`;
      desc = `\u53F0\u6E7E\u30FB${name3}\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u6C34\u4F4D\u3001\u6709\u52B9\u8CAF\u6C34\u91CF\u3001\u8CAF\u6C34\u7387\u3068\u6700\u8FD1\u306E\u8CAF\u6C34\u7387\u306E\u63A8\u79FB\u3002\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u304B\u3089\u6BCE\u6642\u66F4\u65B0\u3002`;
    } else if (ko3) {
      title = `${name3} \uC2E4\uC2DC\uAC04 \uC218\uC704\xB7\uC800\uC218\uB7C9\xB7\uC800\uC218\uC728 | Taiwan Data`;
      desc = `\uB300\uB9CC ${name3}\uC758 \uC2E4\uC2DC\uAC04 \uC218\uC704, \uC720\uD6A8\uC800\uC218\uB7C9, \uC800\uC218\uC728\uACFC \uCD5C\uADFC \uC800\uC218\uC728 \uCD94\uC774. \uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C \uACF5\uACF5\uB370\uC774\uD130\uB85C \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8.`;
    } else {
      title = `${name3}\u5373\u6642\u6C34\u4F4D\u3001\u84C4\u6C34\u91CF\u8207\u84C4\u6C34\u7387\uFF5CTaiwan Data`;
      desc = `${name3}\u7684\u5373\u6642\u6C34\u4F4D\u3001\u6709\u6548\u84C4\u6C34\u91CF\u8207\u84C4\u6C34\u7387\uFF0C\u4EE5\u53CA\u8FD1\u671F\u84C4\u6C34\u7387\u8B8A\u5316\u3002\u6BCF\u5C0F\u6642\u66F4\u65B0\uFF0C\u8CC7\u6599\u4F86\u81EA\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72\u3002`;
    }
    const today = (r.observed_at || "").slice(0, 10);
    const prev = hist.filter((x) => x.percent && x.date < today);
    let change = "";
    if (prev.length) {
      const d = pyround(p - Number(prev[prev.length - 1].percent), 1);
      const [cls, arrow] = d > 0 ? ["up", "\u25B2"] : d < 0 ? ["down", "\u25BC"] : ["flat", "\u25B6"];
      change = `<span class="delta">${L(lang, "\u6BD4\u6628\u5929", "vs yesterday", "\u524D\u65E5\u6BD4", "\uC804\uC77C \uB300\uBE44")} <b class="${cls}">${arrow} ${fmt(Math.abs(d), ".1f")}%</b></span>`;
    }
    const lvl = Math.max(0, Math.min(100, p));
    const wc = (TANK.find(([m]) => p >= m) || TANK[TANK.length - 1])[1];
    tank = `<div class="tank${p >= 58 ? " deep" : ""}" style="--p:${fmt(lvl, ".1f")}%;--wc:${wc}"><div class="pct">${ps}<small>%</small></div>${change}</div>`;
    big = en3 ? `<div class="lead">Effective storage ${volM(r.storage)} / ${volM(r.capacity)} million m\xB3</div>` : ja3 ? `<div class="lead">\u6709\u52B9\u8CAF\u6C34\u91CF ${vol(r.storage)} / ${vol(r.capacity)} \u4E07m\xB3</div>` : ko3 ? `<div class="lead">\uC720\uD6A8\uC800\uC218\uB7C9 ${vol(r.storage)} / ${vol(r.capacity)}\uB9CC m\xB3</div>` : `<div class="lead">\u6709\u6548\u84C4\u6C34\u91CF ${vol(r.storage)} / ${vol(r.capacity)} \u842C\u7ACB\u65B9\u516C\u5C3A</div>`;
  } else {
    let msg;
    if (en3) {
      title = `${name3} Live Conditions | Taiwan Data`;
      desc = `Water level, inflow and facts for ${name3}, Taiwan. Updated hourly from Water Resources Agency open data.`;
      msg = r.suspect ? "The official figure looks wrong, so storage % is hidden for now" : "The Water Resources Agency doesn't publish a storage % for this reservoir";
    } else if (ja3) {
      title = `${name3}\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u6C34\u60C5\uFF5CTaiwan Data`;
      desc = `\u53F0\u6E7E\u30FB${name3}\u306E\u6C34\u4F4D\u3001\u6D41\u5165\u91CF\u3001\u57FA\u672C\u30C7\u30FC\u30BF\u3002\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72\u306E\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u304B\u3089\u6BCE\u6642\u66F4\u65B0\u3002`;
      msg = r.suspect ? "\u516C\u5F0F\u5024\u306B\u8AA4\u308A\u306E\u53EF\u80FD\u6027\u304C\u3042\u308B\u305F\u3081\u3001\u8CAF\u6C34\u7387\u3092\u4E00\u6642\u7684\u306B\u8868\u793A\u3057\u3066\u3044\u307E\u305B\u3093" : "\u6C34\u5229\u7F72\u306F\u3053\u306E\u30C0\u30E0\u306E\u8CAF\u6C34\u7387\u3092\u516C\u8868\u3057\u3066\u3044\u307E\u305B\u3093";
    } else if (ko3) {
      title = `${name3} \uC2E4\uC2DC\uAC04 \uC218\uBB38 \uD604\uD669 | Taiwan Data`;
      desc = `\uB300\uB9CC ${name3}\uC758 \uC218\uC704, \uC720\uC785\uB7C9, \uAE30\uBCF8 \uC815\uBCF4. \uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C \uACF5\uACF5\uB370\uC774\uD130\uB85C \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8.`;
      msg = r.suspect ? "\uACF5\uC2DD \uC218\uCE58\uC5D0 \uC624\uB958 \uAC00\uB2A5\uC131\uC774 \uC788\uC5B4 \uC800\uC218\uC728\uC744 \uC7A0\uC2DC \uD45C\uC2DC\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4" : "\uC218\uB9AC\uC11C\uB294 \uC774 \uC800\uC218\uC9C0\uC758 \uC800\uC218\uC728\uC744 \uACF5\uAC1C\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4";
    } else {
      title = `${name3}\u5373\u6642\u6C34\u60C5\uFF5CTaiwan Data`;
      desc = `${name3}\u7684\u6C34\u4F4D\u3001\u9032\u51FA\u6C34\u91CF\u8207\u57FA\u672C\u8CC7\u6599\uFF0C\u6BCF\u5C0F\u6642\u66F4\u65B0\uFF0C\u8CC7\u6599\u4F86\u81EA\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72\u3002`;
      msg = r.suspect ? "\u5B98\u65B9\u6578\u5B57\u7591\u4F3C\u6709\u8AA4\uFF0C\u66AB\u4E0D\u986F\u793A\u84C4\u6C34\u7387" : "\u6C34\u5229\u7F72\u76EE\u524D\u6C92\u6709\u63D0\u4F9B\u9019\u5EA7\u6C34\u5EAB\u7684\u84C4\u6C34\u7387";
    }
    big = `<div class="pct none">${msg}</div>`;
    tank = "";
  }
  const stats = [];
  for (const [key, label, labelEn, labelJa, labelKo, unit, unitEn, unitJa, unitKo, d, mm] of STATS) {
    if (r[key] !== null && r[key] !== void 0) {
      const v = en3 && mm ? fmt2(r[key] / 100, 2) : fmt2(r[key], d);
      stats.push(`<div><dt>${L(lang, label, labelEn, labelJa, labelKo)}</dt><dd>${v}<small>${L(lang, unit, unitEn, unitJa, unitKo)}</small></dd></div>`);
    }
  }
  const county = countyOf(r, info);
  let light = "";
  const ak = alert && county && alert.counties ? alert.counties[county] : void 0;
  if (ak !== void 0 && LIGHTS[ak]) {
    let [nm, lbl, c] = LIGHTS[ak];
    const pub = alert.published || "";
    if (en3) {
      [nm, lbl] = T2("en").LIGHTS[ak];
      const cn = T2("en").COUNTIES[county] !== void 0 ? T2("en").COUNTIES[county] : county;
      light = `<section class="box"><h2>${esc(cn)} water alert</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl} (${nm} light)</b>  <span class="lead">Water Resources Agency, ${esc(enDate(pub))}</span></span></div></section>`;
    } else if (ja3) {
      [nm, lbl] = T2("ja").LIGHTS[ak];
      const cn = T2("ja").COUNTIES[county] !== void 0 ? T2("ja").COUNTIES[county] : county;
      light = `<section class="box"><h2>${esc(cn)}\u306E\u6C34\u60C5\u4FE1\u53F7</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}\uFF08${nm}\uFF09</b>\u3000<span class="lead">\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72 ${esc(pub)} \u767A\u8868</span></span></div></section>`;
    } else if (ko3) {
      [nm, lbl] = T2("ko").LIGHTS[ak];
      const cn = T2("ko").COUNTIES[county] !== void 0 ? T2("ko").COUNTIES[county] : county;
      light = `<section class="box"><h2>${esc(cn)} \uBB3C \uC218\uAE09 \uC2E0\uD638</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}(${nm})</b>  <span class="lead">\uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C ${esc(pub)} \uBC1C\uD45C</span></span></div></section>`;
    } else light = `<section class="box"><h2>${esc(county)}\u6C34\u60C5\u71C8\u865F</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}\uFF08${nm}\uFF09</b>\u3000<span class="lead">\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72 ${esc(pub)} \u516C\u544A</span></span></div></section>`;
  }
  const sv = (k) => (info && truthy(info[k]) ? pstr(info[k]) : "").trim();
  let facts = "";
  if (en3 || ja3 || ko3) {
    const t = T2(lang);
    let rows3 = "";
    if (county) rows3 += `<tr><th>${L(lang, "", "Location", "\u6240\u5728\u5730", "\uC704\uCE58")}</th><td>${esc(t.COUNTIES[county] !== void 0 ? t.COUNTIES[county] : county)}</td></tr>`;
    if (info && t.DAM_TYPES[sv("\u578B\u5F0F")] !== void 0) rows3 += `<tr><th>${L(lang, "", "Dam type", "\u578B\u5F0F", "\uD615\uC2DD")}</th><td>${esc(t.DAM_TYPES[sv("\u578B\u5F0F")])}</td></tr>`;
    if (info && !["", "\u2026"].includes(sv("\u58E9\u5830\u9AD8"))) rows3 += `<tr><th>${L(lang, "", "Dam height", "\u5824\u9AD8", "\uB310 \uB192\uC774")}</th><td>${esc(sv("\u58E9\u5830\u9AD8"))} m</td></tr>`;
    const purpose = truthy((info || {})["\u529F\u80FD"]) ? info["\u529F\u80FD"] : r.purpose;
    if (truthy(purpose)) rows3 += `<tr><th>${L(lang, "", "Purpose", "\u76EE\u7684", "\uC6A9\uB3C4")}</th><td>${esc(purposes(lang, purpose))}</td></tr>`;
    if (rows3) facts = `<section class="box"><h2>${L(lang, "", `About ${esc(name3)}`, `${esc(name3)}\u306E\u57FA\u672C\u30C7\u30FC\u30BF`, `${esc(name3)} \uAE30\uBCF8 \uC815\uBCF4`)}</h2><table>${rows3}</table></section>`;
  } else if (info && Object.keys(info).length) {
    let rows3 = INFO_FIELDS.filter(([k]) => !["", "\u2026"].includes(sv(k))).map(([k, lbl]) => `<tr><th>${lbl}</th><td>${esc(sv(k))}</td></tr>`).join("");
    if (truthy(r.purpose) && !("\u529F\u80FD" in info)) rows3 += `<tr><th>\u7528\u9014</th><td>${esc(r.purpose)}</td></tr>`;
    facts = `<section class="box"><h2>${esc(name3)}\u57FA\u672C\u8CC7\u6599</h2><table>${rows3}</table></section>`;
  } else if (truthy(r.purpose)) {
    facts = `<section class="box"><h2>${esc(name3)}\u57FA\u672C\u8CC7\u6599</h2><table><tr><th>\u7528\u9014</th><td>${esc(r.purpose)}</td></tr></table></section>`;
  }
  let others = peers.filter((x) => x.id !== rid).map((x) => `<li><a href="../${x.id}/">${esc(trName(lang, x))}</a>` + (ok(x) ? `<span>${fmt(x.percent, ".1f")}%</span>` : "") + "</li>").join("");
  if (others) {
    const h = L(lang, `${esc(region)}\u5176\u4ED6\u6C34\u5EAB`, `Other reservoirs in ${esc(region)}`, `${esc(region)}\u306E\u305D\u306E\u4ED6\u306E\u30C0\u30E0`, `${esc(region)}\uC758 \uB2E4\uB978 \uC800\uC218\uC9C0`);
    others = `<section class="box"><h2>${h}</h2><ul class="links">${others}</ul></section>`;
  }
  let top, cta, foot;
  if (en3) {
    top = `<nav class="crumb"><a href="../">Taiwan reservoirs</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name3)}</h1>
  <p class="lead">${esc(region)} \xB7 observed ${esc(when)} \xB7 updated ${esc(updated)}</p>`;
    cta = "See all reservoirs on the map";
    foot = `<div>Source: Water Resources Agency (WRA), Ministry of Economic Affairs, open data (hourly reservoir conditions, daily operations, reservoir facts); updated hourly. Storage % = effective storage \xF7 effective capacity. 1 million m\xB3 = 1 billion litres.</div>
    <div>${FOOT[lang]}</div>`;
  } else if (ja3) {
    top = `<nav class="crumb"><a href="../../">Taiwan Data \u53F0\u6E7E\u30C7\u30FC\u30BF</a> \u203A <a href="../">\u53F0\u6E7E\u306E\u30C0\u30E0\u8CAF\u6C34\u7387</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name3)}\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u8CAF\u6C34\u7387</h1>
  <p class="lead">${esc(region)}\u30FB${esc(when)} \u89B3\u6E2C\u30FB\u66F4\u65B0 ${esc(updated)}</p>`;
    cta = "\u53F0\u6E7E\u5168\u4F53\u306E\u30C0\u30E0\u5730\u56F3\u3092\u898B\u308B";
    foot = `<div>\u51FA\u5178\uFF1A\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\uFF08\u30C0\u30E0\u6C34\u60C5\u30C7\u30FC\u30BF\u3001\u30C0\u30E0\u65E5\u5831\u3001\u30C0\u30E0\u57FA\u672C\u30C7\u30FC\u30BF\uFF09\u3001\u6BCE\u6642\u66F4\u65B0\u3002\u8CAF\u6C34\u7387\uFF1D\u6709\u52B9\u8CAF\u6C34\u91CF \xF7 \u6709\u52B9\u8CAF\u6C34\u5BB9\u91CF\u30021\u4E07m\xB3\u306F\u7D041\u4E07\u30C8\u30F3\u306E\u6C34\u3067\u3059\u3002</div>
    <div>${FOOT[lang]}</div>`;
  } else if (ko3) {
    top = `<nav class="crumb"><a href="../../">Taiwan Data \uB300\uB9CC \uB370\uC774\uD130</a> \u203A <a href="../">\uB300\uB9CC \uC800\uC218\uC9C0 \uC800\uC218\uC728</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name3)} \uC2E4\uC2DC\uAC04 \uC800\uC218\uC728</h1>
  <p class="lead">${esc(region)} \xB7 ${esc(when)} \uAD00\uCE21 \xB7 \uC5C5\uB370\uC774\uD2B8 ${esc(updated)}</p>`;
    cta = "\uB300\uB9CC \uC804\uCCB4 \uC800\uC218\uC9C0 \uC9C0\uB3C4 \uBCF4\uAE30";
    foot = `<div>\uCD9C\uCC98: \uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C \uACF5\uACF5\uB370\uC774\uD130(\uC800\uC218\uC9C0 \uC218\uBB38 \uB370\uC774\uD130, \uC800\uC218\uC9C0 \uC77C\uC77C \uC6B4\uC601 \uD604\uD669, \uC800\uC218\uC9C0 \uAE30\uBCF8 \uB370\uC774\uD130), \uB9E4\uC2DC\uAC04 \uC5C5\uB370\uC774\uD2B8. \uC800\uC218\uC728 = \uC720\uD6A8\uC800\uC218\uB7C9 \xF7 \uC720\uD6A8\uC800\uC218\uC6A9\uB7C9. 1\uB9CC m\xB3\uB294 \uBB3C \uC57D 1\uB9CC \uD1A4\uC785\uB2C8\uB2E4.</div>
    <div>${FOOT[lang]}</div>`;
  } else {
    top = `<nav class="crumb"><a href="../../">Taiwan Data \u53F0\u7063\u6578\u64DA</a> \u203A <a href="../">\u53F0\u7063\u6C34\u5EAB\u6C34\u60C5</a> \u203A ${esc(region)}</nav>
  <h1>${esc(name3)}\u5373\u6642\u84C4\u6C34\u7387</h1>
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

// src/charts.js
var C = { bb };
var { W: W2, H, L: L2, R, T: T3, B, MON: MON3, PREFIX } = C.bb;
var S = { LANG: "zh", EN: false, JA: false, KO: false };
function setLang(lang) {
  Object.assign(S, { LANG: lang, EN: lang === "en", JA: lang === "ja", KO: lang === "ko" });
}
var n2 = (x) => fmt(x, ",");
function ymLabel(ym) {
  const y = parseInt(ym.slice(0, 4), 10), m = parseInt(ym.slice(5), 10);
  return S.EN ? `${MON3[m - 1]} ${y}` : S.JA ? `${y}\u5E74${m}\u6708` : S.KO ? `${y}\uB144 ${m}\uC6D4` : `${y} \u5E74 ${m} \u6708`;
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
    out += `<line x1="${L2}" x2="${W2 - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="${lo < 0 && Math.abs(g) < 1e-9 ? "z" : "g"}"/><text x="${L2 - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${short(g, wan2)}</text>`;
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
    out += `<text x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="${i === 0 && X(i) - L2 < 12 ? "start" : i === k && W2 - R - X(i) < 12 ? "end" : "middle"}">${t}</text>`;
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
  const X = (i) => L2 + (W2 - L2 - R - (endLabels ? S.EN ? 44 : 34 : 0)) * i / k;
  const Y = (v) => T3 + (H - T3 - B) * (hi - v) / (hi - lo);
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
  const cw = nX > 1 ? X(1) - X(0) : W2 - L2 - R;
  svg += tips.map((t, i) => `<rect x="${fmt(X(i) - cw / 2, ".1f")}" y="${T3}" width="${fmt(cw, ".1f")}" height="${H - T3 - B}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`).join("");
  return svg;
}

// src/births_page.js
var C2 = { bb, ja, ko, en };
var { MON: MON4, PREFIX: PREFIX2, COUNTIES, ISLANDS, REGIONS, REGIONS_EN, REGIONS_KO } = C2.bb;
var SLUG = Object.fromEntries(COUNTIES);
var SITE = "https://taiwandata.info";
var SRC_URL = "https://www.ris.gov.tw/app/portal/346";
var tr = (zh, en3, ja3, ko3) => S.EN ? en3 : S.JA ? ja3 : S.KO ? ko3 : zh;
function cname(c) {
  if (S.JA) return c === "\u5168\u53F0" ? "\u53F0\u6E7E\u5168\u4F53" : C2.ja.COUNTIES[c] ?? c;
  if (S.KO) return c === "\u5168\u53F0" ? "\uB300\uB9CC \uC804\uCCB4" : C2.ko.COUNTIES[c] ?? c;
  if (!S.EN) return c;
  return c === "\u5168\u53F0" ? "All Taiwan" : c === "\u9023\u6C5F\u7E23" ? "Matsu" : C2.en.COUNTIES[c] ?? c;
}
var births = (a) => a[0] + a[1];
var deaths = (a) => a[2] + a[3];
function load2(text) {
  const lines = text.split("\n");
  const cut = (L5) => L5.charCodeAt(L5.length - 1) === 13 ? L5.slice(0, -1) : L5;
  const head2 = splitCSV(cut(lines[0]).replace(/^\uFEFF/, ""));
  const ix = (k) => head2.indexOf(k);
  const iM = ix("month"), iC = ix("county"), iP = ix("population");
  const iv = ["births_m", "births_f", "deaths_m", "deaths_f"].map(ix);
  const data = {}, pop = {}, cn = /* @__PURE__ */ new Map();
  let seen = false;
  const add = (L5) => {
    const r = L5.indexOf('"') < 0 ? L5.split(",") : splitCSV(L5);
    let c = cn.get(r[iC]);
    if (c === void 0) {
      c = r[iC].replace(/台/g, "\u81FA");
      cn.set(r[iC], c);
    }
    const mo = r[iM];
    const v = iv.map((i) => parseInt(r[i], 10));
    for (const key of [c, "\u5168\u53F0"]) {
      const dd = data[key] ||= {};
      const a = dd[mo] ||= [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) a[i] += v[i];
    }
    if (iP >= 0 && r[iP]) (pop[c] ||= {})[mo] = parseInt(r[iP], 10);
  };
  for (let li = 1; li < lines.length; li++) {
    const L5 = cut(lines[li]);
    if (!L5) continue;
    if (!seen && L5.startsWith(FILL_MONTH + ",")) seen = true;
    add(L5);
  }
  if (!seen && data["\u5168\u53F0"] && data["\u5168\u53F0"]["2022-04"]) for (const L5 of FILL) add(L5);
  return { data, pop };
}
function bx(D2, G) {
  var EN = G.lang === "en", JA = G.lang === "ja", KO = G.lang === "ko";
  var MON8 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };
  function tr3(z, e, j2, k) {
    return EN ? e : JA ? j2 : KO ? k : z;
  }
  function f(x) {
    return String(Math.round(Math.abs(x))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function sg(v) {
    return v === 0 ? "0" : (v < 0 ? "\u2212" : "+") + f(v);
  }
  function r1(x) {
    return Math.round(x * 10) / 10;
  }
  function f13(x) {
    return (x < 0 ? "\u2212" : "") + Math.abs(x).toFixed(1);
  }
  function s1(x) {
    return x === 0 ? "0.0" : (x < 0 ? "\u2212" : "+") + Math.abs(x).toFixed(1);
  }
  function pc(v, p) {
    if (!p) return "";
    var r = r1((v - p) / p * 100);
    return (r > 0 ? "+" : r < 0 ? "\u2212" : "") + Math.abs(r).toFixed(1) + "%";
  }
  function ppl(x) {
    return x + tr3(" \u4EBA", "", "\u4EBA", "\uBA85");
  }
  function ml(ym) {
    var y = +ym.slice(0, 4), m = +ym.slice(5);
    return tr3(y + " \u5E74 " + m + " \u6708", MON8[m - 1] + " " + y, y + "\u5E74" + m + "\u6708", y + "\uB144 " + m + "\uC6D4");
  }
  function span(y, m) {
    return m > 1 ? tr3(y + " \u5E74 1\u2013" + m + " \u6708", "Jan\u2013" + MON8[m - 1] + " " + y, y + "\u5E741\u2013" + m + "\u6708", y + "\uB144 1\u2013" + m + "\uC6D4") : tr3(y + " \u5E74 1 \u6708", "Jan " + y, y + "\u5E741\u6708", y + "\uB144 1\uC6D4");
  }
  function B3(a) {
    return a[0] + a[1];
  }
  function Dd(a) {
    return a[2] + a[3];
  }
  function esc3(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function niCmp(v, p, per) {
    if (p === null || p === void 0) return "";
    var d = Math.abs(v) - Math.abs(p), more = d > 0;
    if (v < 0 && p < 0) {
      if (d === 0) return tr3("\u81EA\u7136\u6E1B\u5C11\u548C\u53BB\u5E74\u4E00\u6A23", "Same decline as a year ago", "\u81EA\u7136\u6E1B\u306F\u524D\u5E74\u3068\u540C\u3058", "\uC790\uC5F0 \uAC10\uC18C \uC804\uB144\uACFC \uAC19\uC74C");
      return more ? tr3("\u81EA\u7136\u6E1B\u5C11\u8F03\u53BB\u5E74\u591A " + f(d) + " \u4EBA", "Decline up " + f(d) + " YoY", "\u81EA\u7136\u6E1B\u306F\u524D\u5E74\u3088\u308A" + f(d) + "\u4EBA\u591A\u3044", "\uC790\uC5F0 \uAC10\uC18C \uC804\uB144\uBCF4\uB2E4 " + f(d) + "\uBA85 \uB9CE\uC74C") : tr3("\u81EA\u7136\u6E1B\u5C11\u8F03\u53BB\u5E74\u5C11 " + f(d) + " \u4EBA", "Decline down " + f(d) + " YoY", "\u81EA\u7136\u6E1B\u306F\u524D\u5E74\u3088\u308A" + f(d) + "\u4EBA\u5C11\u306A\u3044", "\uC790\uC5F0 \uAC10\uC18C \uC804\uB144\uBCF4\uB2E4 " + f(d) + "\uBA85 \uC801\uC74C");
    }
    if (v > 0 && p > 0) {
      if (d === 0) return tr3("\u81EA\u7136\u589E\u52A0\u548C\u53BB\u5E74\u4E00\u6A23", "Same growth as a year ago", "\u81EA\u7136\u5897\u306F\u524D\u5E74\u3068\u540C\u3058", "\uC790\uC5F0 \uC99D\uAC00 \uC804\uB144\uACFC \uAC19\uC74C");
      return more ? tr3("\u81EA\u7136\u589E\u52A0\u8F03\u53BB\u5E74\u591A " + f(d) + " \u4EBA", "Growth up " + f(d) + " YoY", "\u81EA\u7136\u5897\u306F\u524D\u5E74\u3088\u308A" + f(d) + "\u4EBA\u591A\u3044", "\uC790\uC5F0 \uC99D\uAC00 \uC804\uB144\uBCF4\uB2E4 " + f(d) + "\uBA85 \uB9CE\uC74C") : tr3("\u81EA\u7136\u589E\u52A0\u8F03\u53BB\u5E74\u5C11 " + f(d) + " \u4EBA", "Growth down " + f(d) + " YoY", "\u81EA\u7136\u5897\u306F\u524D\u5E74\u3088\u308A" + f(d) + "\u4EBA\u5C11\u306A\u3044", "\uC790\uC5F0 \uC99D\uAC00 \uC804\uB144\uBCF4\uB2E4 " + f(d) + "\uBA85 \uC801\uC74C");
    }
    return per === "m" ? tr3("\u8F03\u53BB\u5E74\u540C\u6708 " + sg(v - p) + " \u4EBA", "YoY " + sg(v - p), "\u524D\u5E74\u540C\u6708\u6BD4 " + sg(v - p) + "\u4EBA", "\uC804\uB144\uB3D9\uC6D4\uBE44 " + sg(v - p) + "\uBA85") : tr3("\u8F03\u53BB\u5E74\u540C\u671F " + sg(v - p) + " \u4EBA", "YoY " + sg(v - p), "\u524D\u5E74\u540C\u671F\u6BD4 " + sg(v - p) + "\u4EBA", "\uC804\uB144\uB3D9\uAE30\uBE44 " + sg(v - p) + "\uBA85");
  }
  var LB = { b: tr3("\u51FA\u751F\u4EBA\u6578", "Births", "\u51FA\u751F\u6570", "\uCD9C\uC0DD\uC544 \uC218"), d: tr3("\u6B7B\u4EA1\u4EBA\u6578", "Deaths", "\u6B7B\u4EA1\u6570", "\uC0AC\uB9DD\uC790 \uC218"), g: tr3("\u81EA\u7136\u589E\u6E1B", "Natural change", "\u81EA\u7136\u5897\u6E1B", "\uC790\uC5F0 \uC99D\uAC10") };
  var SH = { b: tr3("\u51FA\u751F", "Births", "\u51FA\u751F", "\uCD9C\uC0DD"), d: tr3("\u6B7B\u4EA1", "Deaths", "\u6B7B\u4EA1", "\uC0AC\uB9DD"), g: LB.g };
  var YOYM = tr3("\u8F03\u53BB\u5E74\u540C\u6708", "YoY", "\u524D\u5E74\u540C\u6708\u6BD4", "\uC804\uB144\uB3D9\uC6D4\uBE44"), YOYY = tr3("\u8F03\u53BB\u5E74\u540C\u671F", "YoY", "\u524D\u5E74\u540C\u671F\u6BD4", "\uC804\uB144\uB3D9\uAE30\uBE44");
  var UNIT = EN ? "" : "<small>" + tr3("\u4EBA", "", "\u4EBA", "\uBA85") + "</small>";
  function kpi(i) {
    var a = D2.t[i], p = i >= 12 ? D2.t[i - 12] : null;
    if (!a) return '<p class="kno">' + tr3("\u9019\u500B\u6708\u6C92\u6709\u8CC7\u6599", "No data for this month", "\u3053\u306E\u6708\u306E\u30C7\u30FC\u30BF\u306F\u3042\u308A\u307E\u305B\u3093", "\uC774 \uB2EC\uC758 \uB370\uC774\uD130\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4") + "</p>";
    function col(k, v2, pv2, sex) {
      var y = pv2 ? pc(v2, pv2) : "";
      return '<div class="kc kc-' + k + '"><div class="kl"><i class="dot ' + k + '"></i>' + LB[k] + '</div><div class="kv">' + f(v2) + UNIT + '</div><div class="kr">' + (y ? '<span class="kq">' + YOYM + "</span> <span>" + y + "</span>" : "&nbsp;") + '</div><div class="ks"><span>' + tr3("\u7537 ", "Male ", "\u7537 ", "\uB0A8 ") + ppl(f(sex[0])) + "</span><span>" + tr3("\u5973 ", "Female ", "\u5973 ", "\uC5EC ") + ppl(f(sex[1])) + "</span></div></div>";
    }
    var v = B3(a) - Dd(a), pv = p ? B3(p) - Dd(p) : null;
    return col("b", B3(a), p && B3(p), [a[0], a[1]]) + col("d", Dd(a), p && Dd(p), [a[2], a[3]]) + '<div class="kc kc-g"><div class="kl"><i class="dot g"></i>' + LB.g + '</div><div class="kv">' + sg(v) + UNIT + '</div><div class="kr">' + (pv !== null ? niCmp(v, pv, "m") : "&nbsp;") + '</div><div class="ks"><span>' + (pv !== null ? tr3("\u53BB\u5E74\u540C\u6708 ", "A year ago ", "\u524D\u5E74\u540C\u6708 ", "\uC804\uB144 \uB3D9\uC6D4 ") + ppl(sg(pv)) : "&nbsp;") + "</span></div></div>";
  }
  function ytd(i) {
    var ym = D2.m[i], y = +ym.slice(0, 4), m = +ym.slice(5);
    function sum2(yy) {
      var t = [0, 0, 0, 0], n4 = 0;
      for (var k = 1; k <= m; k++) {
        var j2 = D2.m.indexOf(yy + "-" + (k < 10 ? "0" : "") + k), a = j2 >= 0 ? D2.t[j2] : null;
        if (a) {
          for (var q = 0; q < 4; q++) t[q] += a[q];
          n4++;
        }
      }
      return n4 === m ? t : null;
    }
    var c = sum2(y), l = sum2(y - 1);
    var h = '<h2 class="yt"><span>' + tr3("\u4ECA\u5E74\u7D2F\u8A08", "Year to date", "\u4ECA\u5E74\u306E\u7D2F\u8A08", "\uC62C\uD574 \uB204\uACC4") + '</span><span class="yp">' + tr3("\uFF5C", " | ", "\uFF5C", " | ") + span(y, m) + "</span></h2>";
    if (!c) return '<div class="yw">' + h + '<p class="kno">' + tr3("\u6C92\u6709\u8CC7\u6599", "No data", "\u30C7\u30FC\u30BF\u306A\u3057", "\uB370\uC774\uD130 \uC5C6\uC74C") + "</p></div>";
    function item(k, v, cmp) {
      return '<div class="yi yi-' + k + '"><div class="yl"><i class="dot ' + k + '"></i>' + SH[k] + " <b>" + (k === "g" ? sg(v) : f(v)) + "</b>" + UNIT + '</div><div class="yr">' + (cmp || "&nbsp;") + "</div></div>";
    }
    var g = B3(c) - Dd(c), pg = l ? B3(l) - Dd(l) : null;
    return '<div class="yw">' + h + '<div class="yis">' + item("b", B3(c), l ? YOYY + " " + pc(B3(c), B3(l)) : "") + item("d", Dd(c), l ? YOYY + " " + pc(Dd(c), Dd(l)) : "") + item("g", g, l ? niCmp(g, pg, "y") : "") + "</div></div>";
  }
  function periods() {
    var L5 = D2.m.length - 1, last = D2.m[L5], y = +last.slice(0, 4), m = +last.slice(5), out = [];
    var j0 = D2.m.indexOf(y + "-01");
    out.push({ v: "ytd", i0: j0 >= 0 ? j0 : 0, i1: L5, lab: span(y, m), sub: tr3("\u4ECA\u5E74\u7D2F\u8A08", "year to date", "\u4ECA\u5E74\u306E\u7D2F\u8A08", "\uC62C\uD574 \uB204\uACC4") });
    for (var yy = y - 1; yy >= y - 3; yy--) {
      var a = D2.m.indexOf(yy + "-01"), b = D2.m.indexOf(yy + "-12");
      if (a >= 0 && b >= 0) out.push({ v: String(yy), i0: a, i1: b, lab: tr3(yy + " \u5E74", String(yy), yy + "\u5E74", yy + "\uB144"), sub: tr3(yy + " \u5E74", "in " + yy, yy + "\u5E74", yy + "\uB144") });
    }
    return out;
  }
  function under(x) {
    if (!(x > 0)) return 0;
    var p = 1;
    while (p * 10 <= x) p *= 10;
    while (p > x) p /= 10;
    var m = x / p;
    return (m >= 5 ? 5 : m >= 2.5 ? 2.5 : m >= 2 ? 2 : 1) * p;
  }
  function county(st) {
    var P = periods(), per = P[0];
    for (var q = 0; q < P.length; q++) if (P[q].v === st.per) per = P[q];
    var rate = st.mode === "r", k = st.met, rows3 = [];
    for (var ci = 0; ci < G.order.length; ci++) {
      var c = G.order[ci], arr = D2.c[c] || [], t = [0, 0, 0, 0], ok2 = true;
      for (var i = per.i0; i <= per.i1; i++) {
        var a = arr[i];
        if (!a) {
          ok2 = false;
          break;
        }
        for (var j2 = 0; j2 < 4; j2++) t[j2] += a[j2];
      }
      var pop = D2.p[c] && D2.p[c][per.i1];
      if (!ok2 || rate && !pop) {
        rows3.push({ c, v: null });
        continue;
      }
      var vals = { b: B3(t), d: Dd(t), g: B3(t) - Dd(t) };
      if (rate) for (var kk in vals) vals[kk] = r1(vals[kk] / pop * 1e3);
      rows3.push({ c, b: vals.b, d: vals.d, g: vals.g, v: vals[k] });
    }
    var have = rows3.filter(function(r) {
      return r.v !== null;
    });
    have.sort(function(p, q2) {
      return q2.v - p.v;
    });
    var vs = have.map(function(r) {
      return r.v;
    });
    var mx = Math.max.apply(null, vs), mn = Math.min.apply(null, vs);
    var num5 = function(v, kk2) {
      return rate ? kk2 === "g" ? s1(v) : f13(v) : kk2 === "g" ? sg(v) : f(v);
    };
    var lv = function(x) {
      return rate ? f13(x) : (x < 0 ? "\u2212" : "") + f(x);
    };
    var colorOf, leg = [];
    if (k === "g") {
      var neg = Math.min(mn, rate ? -0.5 : -1);
      var stp = Math.max(rate ? 0.5 : 1, under(-neg / 3));
      var eps = rate ? 0.1 : 1;
      colorOf = function(v) {
        return v >= 0 ? RAMP.p : RAMP.d[Math.min(3, Math.floor(-v / stp + 1e-9))];
      };
      if (mx >= 0) leg.push([RAMP.p, tr3("0 \u4EE5\u4E0A", "0 or more", "0\u4EE5\u4E0A", "0 \uC774\uC0C1")]);
      for (var b0 = 0; b0 < 4; b0++) leg.push([RAMP.d[b0], b0 === 3 ? "\u2264 " + lv(-3 * stp) : lv(-(b0 === 0 ? eps : b0 * stp)) + " \u2013 " + lv(-((b0 + 1) * stp - eps))]);
    } else {
      var lo, stp2, eps2 = rate ? 0.1 : 1;
      if (rate) {
        lo = Math.floor(mn * 2) / 2;
        stp2 = Math.max(0.5, under((mx - lo) / 4));
      } else {
        lo = 0;
        stp2 = Math.max(1, under(mx / 4));
      }
      var ramp = RAMP[k];
      colorOf = function(v) {
        return ramp[Math.max(0, Math.min(4, Math.floor((v - lo) / stp2 + 1e-9)))];
      };
      for (var b1 = 4; b1 >= 0; b1--) {
        var e0 = lo + b1 * stp2, e1 = lo + (b1 + 1) * stp2;
        leg.push([ramp[b1], b1 === 4 ? "\u2265 " + lv(e0) : b1 === 0 ? "< " + lv(e1) : lv(e0) + " \u2013 " + lv(e1 - eps2)]);
      }
    }
    var top = Math.max.apply(null, vs.map(Math.abs)) || 1, fills = {};
    have.forEach(function(r) {
      fills[r.c] = colorOf(r.v);
    });
    var th = function(kk2) {
      var t2 = rate ? SH[kk2] : LB[kk2];
      if (kk2 === "g" && G.lang === "en") t2 = '<span class="nf">' + t2 + '</span><span class="ns">Nat. change</span>';
      return '<th class="n' + (kk2 === k ? " on" : "") + '">' + t2 + "</th>";
    };
    var body = have.concat(rows3.filter(function(r) {
      return r.v === null;
    })).map(function(r) {
      var me = r.c === G.me ? ' class="me"' : "";
      var sn = G.short && G.short[r.c];
      var nm = '<td><a href="' + G.urls[r.c] + '">' + (sn ? '<span class="nf">' + esc3(G.names[r.c]) + '</span><span class="ns">' + esc3(sn) + "</span>" : esc3(G.names[r.c])) + "</a></td>";
      if (r.v === null) return "<tr" + me + ' data-c="' + r.c + '">' + nm + '<td class="n" colspan="3">' + tr3("\u6C92\u6709\u8CC7\u6599", "No data", "\u30C7\u30FC\u30BF\u306A\u3057", "\uB370\uC774\uD130 \uC5C6\uC74C") + "</td></tr>";
      return "<tr" + me + ' data-c="' + r.c + '">' + nm + ["b", "d", "g"].map(function(kk2) {
        var cls = "n" + (kk2 === k ? " on" : "") + (r[kk2] < 0 ? " neg" : "");
        var bar = kk2 === k ? '<span class="cb"><i class="' + kk2 + '" style="width:' + (Math.abs(r[kk2]) / top * 100).toFixed(1) + '%"></i></span>' : "";
        return '<td class="' + cls + '">' + bar + "<span>" + num5(r[kk2], kk2) + "</span></td>";
      }).join("") + "</tr>";
    }).join("");
    var sub = EN ? LB[k] + (rate ? " per 1,000" : "") + ", " + per.sub : JA ? per.sub + "\u30FB" + (rate ? "\u5343\u4EBA\u3042\u305F\u308A" : "") + LB[k] : KO ? per.sub + " \xB7 " + (rate ? "1,000\uBA85\uB2F9 " : "") + LB[k] : per.sub + (rate ? "\u6BCF\u5343\u4EBA" : "") + LB[k] + "\u6BD4\u8F03";
    var unit = rate ? tr3("\u6BCF\u5343\u4EBA", "Per 1,000 people", "\u4EBA\u53E3\u5343\u4EBA\u3042\u305F\u308A", "\uC778\uAD6C 1,000\uBA85\uB2F9") : tr3("\u4EBA", "People", "\u4EBA", "\uBA85");
    return {
      sub,
      fills,
      legend: '<b class="lu">' + unit + "</b>" + leg.map(function(x) {
        return '<span><i style="background:' + x[0] + '"></i>' + x[1] + "</span>";
      }).join(""),
      table: "<thead><tr><th>" + tr3("\u7E23\u5E02", "County", "\u770C\u30FB\u5E02", "\uC2DC\xB7\uD604") + "</th>" + th("b") + th("d") + th("g") + "</tr></thead><tbody>" + body + "</tbody>"
    };
  }
  function ink(h) {
    var n4 = parseInt(h.slice(1), 16), y = 0.299 * (n4 >> 16) + 0.587 * (n4 >> 8 & 255) + 0.114 * (n4 & 255);
    return y > 150 ? "#1d2125" : "#ffffff";
  }
  return { kpi, ytd, county, periods, ml, ink };
}
function nice(lo, hi, n4) {
  const raw = (hi - lo) / n4 || 1;
  const mg = 10 ** Math.floor(Math.log10(raw));
  const st = [1, 2, 2.5, 5, 10].map((s) => s * mg).find((v) => v >= raw - 1e-9);
  return [Math.floor(lo / st) * st, Math.ceil(hi / st) * st, st];
}
var pct = (x) => (Math.round(x * 100) / 100).toString();
var fN = (x) => {
  const s = String(Math.round(Math.abs(x)));
  if (s.length < 4) return s;
  let o = "";
  for (let i = 0; i < s.length; i++) {
    if (i && (s.length - i) % 3 === 0) o += ",";
    o += s[i];
  }
  return o;
};
var sgN = (v) => v === 0 ? "0" : (v < 0 ? "\u2212" : "+") + fN(v);
var ymL = (ym) => {
  const y = +ym.slice(0, 4), m = +ym.slice(5);
  return tr(`${y} \u5E74 ${m} \u6708`, `${MON4[m - 1]} ${y}`, `${y}\u5E74${m}\u6708`, `${y}\uB144 ${m}\uC6D4`);
};
function frame2({ n: n4, lo, hi, ticks, xl, tips, svg, over = "", cls = "", aria, unit = "" }) {
  const Y = (v) => (hi - v) / (hi - lo) * 100;
  const X = (i) => (i + 0.5) / n4 * 100;
  const grid = ticks.map((g) => `<line x1="0" x2="1000" y1="${pct(Y(g) * 10)}" y2="${pct(Y(g) * 10)}" class="${g === 0 && lo < 0 ? "z" : "g"}" vector-effect="non-scaling-stroke"/>`).join("");
  const yl = ticks.map((g) => `<span style="top:${pct(Y(g))}%">${g < 0 ? "\u2212" + fN(g) : fN(g)}</span>`).join("");
  const em = (sub, sub2) => sub2 === void 0 || sub === sub2 ? sub ? `<em>${sub}</em>` : "" : (sub ? `<em class="y1">${sub}</em>` : "") + (sub2 ? `<em class="y2">${sub2}</em>` : "");
  const xs = xl.map(([i, wide2, nar, sub, c, sub2]) => `<span${c ? ` class="${c}"` : ""} style="left:${pct(X(i))}%"><b class="xw">${wide2}</b><b class="xn">${nar}${em(sub, sub2)}</b></span>`).join("");
  const w = 100 / n4;
  const hits = tips.map((t, i) => t ? `<b class="hit" tabindex="0" style="left:${pct(i * w)}%;width:${pct(w)}%" data-tip="${esc(t)}"></b>` : "").join("");
  const two = xl.some((x) => x[3]) ? " x2" : "";
  return `<div class="fc ${cls}${two}"><div class="fy" aria-hidden="true">${unit ? `<em class="fu">${unit}</em>` : ""}${yl}</div><div class="fp"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="${esc(aria)}">${grid}${svg}</svg>${over}${hits}<div class="ftip" hidden></div></div><div class="fx" aria-hidden="true">${xs}</div></div>`;
}
function linePath(vals, n4, Y) {
  const X = (i) => (i + 0.5) / n4 * 1e3;
  let d = "", pen = "M";
  vals.forEach((v, i) => {
    if (v === null || v === void 0) {
      pen = "M";
      return;
    }
    d += `${pen}${pct(X(i))},${pct(Y(v) * 10)} `;
    pen = "L";
  });
  return d.trim();
}
function trendView(months, d, mode) {
  const n4 = months.length;
  const b = months.map((mm) => d[mm] ? births(d[mm]) : null), dd = months.map((mm) => d[mm] ? deaths(d[mm]) : null);
  const ni = b.map((x, i) => x === null || dd[i] === null ? null : x - dd[i]);
  const vals = [...b, ...dd].filter((v) => v !== null);
  let [lo, hi, st] = nice(Math.min(...vals), Math.max(...vals), 5);
  const top = Math.max(b[n4 - 1] ?? 0, dd[n4 - 1] ?? 0);
  if ((hi - top) / (hi - lo) < 0.15) hi += st;
  if (lo < 0) lo = 0;
  const Y = (v) => (hi - v) / (hi - lo) * 100;
  const X = (i) => (i + 0.5) / n4 * 100;
  const ticks = [];
  for (let g = lo; g <= hi + 1e-9; g += st) ticks.push(Math.round(g));
  const xl = [];
  months.forEach((mm, i) => {
    const y = +mm.slice(0, 4), m = +mm.slice(5);
    if (mode === "12") {
      const keep = (months.length - 1 - i) % 2 === 0;
      const prevKept = keep && months.slice(0, i).filter((_, j2) => (months.length - 1 - j2) % 2 === 0).pop();
      const y2 = keep && (!prevKept || +prevKept.slice(0, 4) !== y) ? String(y) : "";
      xl.push([i, `${y}/${String(m).padStart(2, "0")}`, S.EN ? MON4[m - 1][0] : String(m), i === 0 || m === 1 ? String(y) : "", keep ? "" : "t", y2]);
    } else if (m === 1) xl.push([i, String(y), String(y), "", mode === "all" && y % 2 ? "odd" : ""]);
  });
  const tips = months.map((mm, i) => b[i] === null ? "" : tr(
    `${ymL(mm)}\uFF1A\u51FA\u751F ${fN(b[i])}\u3001\u6B7B\u4EA1 ${fN(dd[i])}\u3001\u81EA\u7136\u589E\u6E1B ${sgN(ni[i])}`,
    `${ymL(mm)}: ${fN(b[i])} births, ${fN(dd[i])} deaths, natural change ${sgN(ni[i])}`,
    `${ymL(mm)}\uFF1A\u51FA\u751F ${fN(b[i])}\u3001\u6B7B\u4EA1 ${fN(dd[i])}\u3001\u81EA\u7136\u5897\u6E1B ${sgN(ni[i])}`,
    `${ymL(mm)}: \uCD9C\uC0DD ${fN(b[i])}, \uC0AC\uB9DD ${fN(dd[i])}, \uC790\uC5F0 \uC99D\uAC10 ${sgN(ni[i])}`
  ));
  const last = n4 - 1;
  const dots = mode === "12" ? (cls, s) => s.map((v, i) => v === null ? "" : `<i class="pt ${cls}" style="left:${pct(X(i))}%;top:${pct(Y(v))}%"></i>`).join("") : (cls, s) => s[last] === null ? "" : `<i class="pt ${cls}" style="left:${pct(X(last))}%;top:${pct(Y(s[last]))}%"></i>`;
  let yd = Y(dd[last]), yb = Y(b[last]);
  if (Math.abs(yd - yb) < 13) {
    if (yd <= yb) yb = yd + 13;
    else yd = yb + 13;
  }
  const endLab = (cls, y, txt) => `<span class="end ${cls}" style="top:${pct(y)}%;right:${pct(Math.max(0, 100 - X(last) - 0.6))}%">${txt}</span>`;
  const over = dots("d", dd) + dots("b", b) + endLab("d", yd, `${tr("\u6B7B\u4EA1", "Deaths", "\u6B7B\u4EA1", "\uC0AC\uB9DD")} ${fN(dd[last])}`) + endLab("b", yb, `${tr("\u51FA\u751F", "Births", "\u51FA\u751F", "\uCD9C\uC0DD")} ${fN(b[last])}`);
  const svg = `<path d="${linePath(dd, n4, Y)}" class="ln d" vector-effect="non-scaling-stroke"/><path d="${linePath(b, n4, Y)}" class="ln b" vector-effect="non-scaling-stroke"/>`;
  const aria = tr("\u6BCF\u6708\u51FA\u751F\u3001\u6B7B\u4EA1\u4EBA\u6578\u6298\u7DDA\u5716", "Monthly births and deaths, line chart", "\u6708\u5225\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\u306E\u6298\u308C\u7DDA\u30B0\u30E9\u30D5", "\uC6D4\uBCC4 \uCD9C\uC0DD\xB7\uC0AC\uB9DD \uAEBE\uC740\uC120 \uADF8\uB798\uD504");
  const line = frame2({ n: n4, lo, hi, ticks, xl, tips, svg, over, cls: "fl", aria, unit: tr("\u4EBA", "", "\u4EBA", "\uBA85") });
  const nv = ni.filter((v) => v !== null);
  let [lo2, hi2, st2] = nice(Math.min(0, ...nv), Math.max(0, ...nv), 3);
  const lastV = ni[last];
  if (lastV < 0 && (lastV - lo2) / (hi2 - lo2) < 0.24) lo2 -= st2;
  if (lastV > 0 && (hi2 - lastV) / (hi2 - lo2) < 0.24) hi2 += st2;
  const Y2 = (v) => (hi2 - v) / (hi2 - lo2) * 100;
  const t2 = [];
  for (let g = lo2; g <= hi2 + 1e-9; g += st2) t2.push(Math.round(g));
  const bw = 1e3 / n4 * (mode === "12" ? 0.62 : 0.7);
  const bars = ni.map((v, i) => v === null ? "" : `<rect x="${pct((i + 0.5) / n4 * 1e3 - bw / 2)}" y="${pct(Math.min(Y2(0), Y2(v)) * 10)}" width="${pct(bw)}" height="${pct(Math.max(0.5, Math.abs(Y2(v) - Y2(0)) * 10))}" class="bar${i === last ? " now" : ""}"/>`).join("");
  const lx = X(last), ly = Y2(lastV);
  const vlab = `<span class="blab ${lastV < 0 ? "down" : "up"}${lx > 90 ? " r" : ""}" style="top:${pct(ly)}%;${lx > 90 ? "right:0" : `left:${pct(lx)}%`}">${sgN(lastV)}</span>`;
  const bar = frame2({ n: n4, lo: lo2, hi: hi2, ticks: t2, xl, tips, svg: bars, over: vlab, cls: "fb", aria: tr("\u6BCF\u6708\u81EA\u7136\u589E\u6E1B\u9577\u689D\u5716", "Monthly natural change, bar chart", "\u6708\u5225\u81EA\u7136\u5897\u6E1B\u306E\u68D2\u30B0\u30E9\u30D5", "\uC6D4\uBCC4 \uC790\uC5F0 \uC99D\uAC10 \uB9C9\uB300\uADF8\uB798\uD504") });
  return `${line}<p class="nl">${tr("\u81EA\u7136\u589E\u6E1B\uFF08\u4EBA\uFF09", "Natural change", "\u81EA\u7136\u5897\u6E1B\uFF08\u4EBA\uFF09", "\uC790\uC5F0 \uC99D\uAC10(\uBA85)")}</p>${bar}`;
}
function yearsChart(d, y, key, title) {
  const fn = key === "b" ? births : key === "d" ? deaths : (a) => births(a) - deaths(a);
  const k2 = (yy, m) => `${yy}-${String(m).padStart(2, "0")}`;
  const yrs = [y, y - 1, y - 2].filter((yy) => [...Array(12)].some((_, i) => d[k2(yy, i + 1)]));
  const ser = yrs.map((yy) => [...Array(12)].map((_, i) => d[k2(yy, i + 1)] ? fn(d[k2(yy, i + 1)]) : null));
  const vals = ser.flat().filter((v) => v !== null);
  const [lo, hi, st] = nice(Math.min(...vals), Math.max(...vals), 4);
  const Y = (v) => (hi - v) / (hi - lo) * 100, X = (i) => (i + 0.5) / 12 * 100;
  const ticks = [];
  for (let g = lo; g <= hi + 1e-9; g += st) ticks.push(Math.round(g));
  const cs = ["y0", "y1", "y2"];
  const svg = ser.map((s, k) => `<path d="${linePath(s, 12, Y)}" class="ln ${cs[k]}" vector-effect="non-scaling-stroke"/>`).reverse().join("");
  const over = ser.map((s, k) => s.map((v, i) => v === null ? "" : `<i class="pt ${cs[k]}" style="left:${pct(X(i))}%;top:${pct(Y(v))}%"></i>`).join("")).reverse().join("");
  const xl = [...Array(12)].map((_, i) => [i, tr(`${i + 1}\u6708`, MON4[i], `${i + 1}\u6708`, `${i + 1}\uC6D4`), S.EN ? MON4[i][0] : String(i + 1), "", i % 2 ? "t" : ""]);
  const word = { b: tr("\u51FA\u751F", "births", "\u51FA\u751F", "\uCD9C\uC0DD"), d: tr("\u6B7B\u4EA1", "deaths", "\u6B7B\u4EA1", "\uC0AC\uB9DD"), g: tr("\u81EA\u7136\u589E\u6E1B", "natural change", "\u81EA\u7136\u5897\u6E1B", "\uC790\uC5F0 \uC99D\uAC10") }[key];
  const fm = key === "g" ? sgN : fN;
  const tips = [...Array(12)].map((_, i) => {
    const parts = yrs.map((yy, k) => ser[k][i] === null ? "" : `${yy}${tr(" \u5E74 ", ": ", "\u5E74 ", "\uB144: ")}${fm(ser[k][i])}`).filter((x) => x);
    return parts.length ? tr(`${i + 1} \u6708${word}\uFF1A`, `${MON4[i]} ${word}: `, `${i + 1}\u6708\u306E${word}\uFF1A`, `${i + 1}\uC6D4 ${word}: `) + parts.join(tr("\u3001", ", ", "\u3001", ", ")) : "";
  });
  const legend = `<p class="lg">${yrs.map((yy, k) => `<span><i class="lk ${cs[k]}"></i>${yy}${tr(" \u5E74", "", "\u5E74", "\uB144")}</span>`).join("")}</p>`;
  const aria = tr(`${title.replace(/<[^>]+>/g, "")}\u6298\u7DDA\u5716`, `${title.replace(/<[^>]+>/g, "")} (line chart)`, `${title.replace(/<[^>]+>/g, "")}\u306E\u6298\u308C\u7DDA\u30B0\u30E9\u30D5`, `${title.replace(/<[^>]+>/g, "")} \uAEBE\uC740\uC120 \uADF8\uB798\uD504`);
  const col = { b: "var(--birth-ln)", d: "var(--death)", g: "var(--ni)" }[key];
  return `<section class="box yc yc-${key}" style="--c0:${col}"><h2>${title}</h2>${legend}${frame2({ n: 12, lo, hi, ticks, xl, tips, svg, over, cls: "fy3", aria })}</section>`;
}
function pageBody(name3, data, pop, shapes, prefix) {
  const d = data[name3];
  const months = Object.keys(d).sort();
  const last = months[months.length - 1];
  const y = +last.slice(0, 4), m = +last.slice(5);
  const J = pageJSON(data, pop, name3, prefix);
  const A = bx(J, J.g);
  const L5 = J.m.length - 1;
  const opt = (c, url) => `<option value="${url}"${c === name3 ? " selected" : ""}>${esc(cname(c))}</option>`;
  const cpick = `<span class="sel"><select id="cpick" aria-label="${tr("\u9078\u7E23\u5E02", "Choose county", "\u770C\u30FB\u5E02\u3092\u9078\u629E", "\uC2DC\xB7\uD604 \uC120\uD0DD")}">${opt("\u5168\u53F0", prefix || "./")}` + REGIONS.map(([r, cs]) => `<optgroup label="${tr(r, REGIONS_EN[r], r, REGIONS_KO[r])}">${cs.map((c) => opt(c, `${prefix}${SLUG[c]}/`)).join("")}</optgroup>`).join("") + "</select></span>";
  const mopts = J.m.slice(-36).reverse().map((mm) => `<option value="${mm}"${mm === last ? " selected" : ""}>${A.ml(mm)}</option>`).join("");
  const mpick = `<span class="sel"><select id="mpick" aria-label="${tr("\u9078\u6708\u4EFD", "Choose month", "\u6708\u3092\u9078\u629E", "\uC6D4 \uC120\uD0DD")}">${mopts}</select></span>`;
  const bar = `<div class="bxbar"><div class="sels">${cpick}${mpick}</div><div class="meta"><span>${tr("\u7D71\u8A08\u4F9D\u6236\u7C4D\u767B\u8A18\u6708\u4EFD", "By month of registration", "\u6238\u7C4D\u767B\u9332\u6708\u3067\u96C6\u8A08", "\uD638\uC801 \uB4F1\uB85D \uC6D4 \uAE30\uC900")}</span><a href="${SRC_URL}" target="_blank" rel="noopener">${tr("\u8CC7\u6599\u4F86\u6E90\u8207\u53E3\u5F91", "Source and definitions", "\u51FA\u5178\u3068\u5B9A\u7FA9", "\uCD9C\uCC98\uC640 \uAE30\uC900")}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></div></div>`;
  const kpi = `<h2 class="kh">${tr("\u7576\u6708\u6982\u6CC1", "This month", "\u5F53\u6708\u306E\u6982\u6CC1", "\uC774\uB2EC\uC758 \uD604\uD669")}<span id="kmon">${A.ml(last)}</span></h2><section class="box kpi"><div class="kcols" id="kcols">${A.kpi(L5)}</div></section>`;
  const ytd = `<section class="box ytd" id="ybox">${A.ytd(L5)}</section>`;
  const gap = births(d[last]) - deaths(d[last]);
  const lead = gap < 0 ? tr(`${m} \u6708\u6B7B\u4EA1\u6BD4\u51FA\u751F\u591A ${fN(-gap)} \u4EBA`, `${MON4[m - 1]}: ${fN(-gap)} more deaths than births`, `${m}\u6708\u306F\u6B7B\u4EA1\u304C\u51FA\u751F\u3088\u308A${fN(-gap)}\u4EBA\u591A\u3044`, `${m}\uC6D4 \uC0AC\uB9DD\uC774 \uCD9C\uC0DD\uBCF4\uB2E4 ${fN(-gap)}\uBA85 \uB9CE\uC74C`) : gap > 0 ? tr(`${m} \u6708\u51FA\u751F\u6BD4\u6B7B\u4EA1\u591A ${fN(gap)} \u4EBA`, `${MON4[m - 1]}: ${fN(gap)} more births than deaths`, `${m}\u6708\u306F\u51FA\u751F\u304C\u6B7B\u4EA1\u3088\u308A${fN(gap)}\u4EBA\u591A\u3044`, `${m}\uC6D4 \uCD9C\uC0DD\uC774 \uC0AC\uB9DD\uBCF4\uB2E4 ${fN(gap)}\uBA85 \uB9CE\uC74C`) : tr(`${m} \u6708\u51FA\u751F\u548C\u6B7B\u4EA1\u4E00\u6A23\u591A`, `${MON4[m - 1]}: births equal deaths`, `${m}\u6708\u306F\u51FA\u751F\u3068\u6B7B\u4EA1\u304C\u540C\u6570`, `${m}\uC6D4 \uCD9C\uC0DD\uACFC \uC0AC\uB9DD\uC774 \uAC19\uC74C`);
  const views = [
    ["12", tr("\u8FD112\u500B\u6708", "12 months", "\u76F4\u8FD112\u304B\u6708", "\uCD5C\uADFC 12\uAC1C\uC6D4"), months.slice(-12)],
    ["5", tr("\u8FD1 5 \u5E74", "5 years", "\u76F4\u8FD15\u5E74", "\uCD5C\uADFC 5\uB144"), months.slice(-60)],
    ["all", tr("\u6B77\u5E74", "All years", "\u5168\u671F\u9593", "\uC804\uCCB4"), months]
  ];
  const seg = `<div class="seg" role="group" aria-label="${tr("\u671F\u9593", "Period", "\u671F\u9593", "\uAE30\uAC04")}">${views.map(([k, lab], i) => `<button type="button" data-v="${k}" aria-pressed="${i === 0}">${lab}</button>`).join("")}</div>`;
  const trend = `<section class="box trend" id="trend"><div class="th"><div><h2>${tr("\u51FA\u751F\u8207\u6B7B\u4EA1\u8DA8\u52E2", "Births and deaths", "\u51FA\u751F\u3068\u6B7B\u4EA1\u306E\u63A8\u79FB", "\uCD9C\uC0DD\uACFC \uC0AC\uB9DD \uCD94\uC774")}</h2><p class="lead">${lead}</p></div>${seg}</div><p class="lg"><span><i class="lk b"></i>${tr("\u51FA\u751F\u4EBA\u6578", "Births", "\u51FA\u751F\u6570", "\uCD9C\uC0DD\uC544 \uC218")}</span><span><i class="lk d"></i>${tr("\u6B7B\u4EA1\u4EBA\u6578", "Deaths", "\u6B7B\u4EA1\u6570", "\uC0AC\uB9DD\uC790 \uC218")}</span></p>` + views.map(([k, , ms], i) => `<div class="tv" data-v="${k}"${i ? " hidden" : ""}>${trendView(ms, d, k)}</div>`).join("") + "</section>";
  const sep = tr("\uFF5C", " | ", "\uFF5C", " | ");
  const three = tr("\u8FD1\u4E09\u5E74\u6BD4\u8F03", "last three years", "\u76F4\u8FD13\u5E74\u306E\u6BD4\u8F03", "\uCD5C\uADFC 3\uB144 \uBE44\uAD50");
  const t2 = (a) => `<span class="h2m">${a}</span><span class="sep">${sep}</span><span class="h2s">${three}</span>`;
  const yb = yearsChart(d, y, "b", t2(tr("\u6BCF\u6708\u51FA\u751F\u4EBA\u6578", "Monthly births", "\u6708\u5225\u51FA\u751F\u6570", "\uC6D4\uBCC4 \uCD9C\uC0DD\uC544 \uC218")));
  const yd = yearsChart(d, y, "d", t2(tr("\u6BCF\u6708\u6B7B\u4EA1\u4EBA\u6578", "Monthly deaths", "\u6708\u5225\u6B7B\u4EA1\u6570", "\uC6D4\uBCC4 \uC0AC\uB9DD\uC790 \uC218")));
  const yg = yearsChart(d, y, "g", t2(tr("\u6BCF\u6708\u81EA\u7136\u589E\u6E1B", "Monthly natural change", "\u6708\u5225\u81EA\u7136\u5897\u6E1B", "\uC6D4\uBCC4 \uC790\uC5F0 \uC99D\uAC10")));
  const yrs = /* @__PURE__ */ new Map();
  for (const mm of months) {
    const a = d[mm];
    if (!a) continue;
    const k = mm.slice(0, 4), t = yrs.get(k) || [0, 0, 0, 0];
    t[0] += births(a);
    t[1] += deaths(a);
    t[2]++;
    t[3] = +mm.slice(5);
    yrs.set(k, t);
  }
  const part2 = (yy, t) => tr(`1\uFF5E${t[3]} \u6708`, `Jan\u2013${MON4[t[3] - 1]}`, `1\uFF5E${t[3]}\u6708`, `1~${t[3]}\uC6D4`);
  const py = [...yrs].find(([, t]) => t[2] < 12);
  const alead = py ? `<p class="lead">${tr(`${py[0]} \u5E74\u70BA ${part2(...py)}\u7D2F\u8A08`, `${py[0]} covers ${part2(...py)}`, `${py[0]}\u5E74\u306F${part2(...py)}\u306E\u7D2F\u8A08`, `${py[0]}\uB144\uC740 ${part2(...py)} \uB204\uACC4`)}</p>` : "";
  const atop = Math.max(1, ...[...yrs.values()].flatMap((t) => [t[0], t[1]]));
  const abar = (v, k) => `<td class="n bar"><span class="cb"><i class="${k}" style="width:${(v / atop * 100).toFixed(1)}%"></i></span><span>${fN(v)}</span></td>`;
  const arows = [...yrs].sort((p, q) => p[0] < q[0] ? 1 : -1).map(([yy, t]) => `<tr><td>${tr(yy + " \u5E74", yy, yy + "\u5E74", yy + "\uB144")}${t[2] < 12 ? `<small class="pm">${part2(yy, t)}</small>` : ""}</td>${abar(t[0], "b")}${abar(t[1], "d")}<td class="n">${sgN(t[0] - t[1])}</td></tr>`).join("");
  const ng = S.EN ? '<span class="nf">Natural change</span><span class="ns">Nat. change</span>' : tr("\u81EA\u7136\u589E\u6E1B", "", "\u81EA\u7136\u5897\u6E1B", "\uC790\uC5F0 \uC99D\uAC10");
  const ann = `<section class="box ann" id="ann"><h2>${tr("\u6B77\u5E74\u51FA\u751F\u8207\u6B7B\u4EA1\u4EBA\u6578", "Births and deaths by year", "\u5E74\u5225\u306E\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570", "\uC5F0\uB3C4\uBCC4 \uCD9C\uC0DD\xB7\uC0AC\uB9DD\uC790 \uC218")}</h2>${alead}<div class="ctw"><table class="ct at"><thead><tr><th>${tr("\u5E74\u4EFD", "Year", "\u5E74", "\uC5F0\uB3C4")}</th><th class="n">${tr("\u51FA\u751F\u4EBA\u6578", "Births", "\u51FA\u751F\u6570", "\uCD9C\uC0DD\uC544 \uC218")}</th><th class="n">${tr("\u6B7B\u4EA1\u4EBA\u6578", "Deaths", "\u6B7B\u4EA1\u6570", "\uC0AC\uB9DD\uC790 \uC218")}</th><th class="n">${ng}</th></tr></thead><tbody>${arows}</tbody></table></div></section>`;
  const cv = A.county({ per: "ytd", met: "b", mode: "r" });
  const paths = Object.entries(shapes.counties).filter(([c]) => SLUG[c]).map(([c, p]) => `<path d="${p}" data-c="${c}" data-n="${esc(cname(c))}" data-u="${prefix}${SLUG[c]}/" tabindex="0"${c === name3 ? ' class="me"' : ""} style="fill:${cv.fills[c] || "var(--chip)"}"/>`).join("");
  const isl = ISLANDS.map(([c, yy]) => {
    const fl = cv.fills[c];
    return `<rect x="24" y="${yy}" width="170" height="90" rx="12" class="isl${c === name3 ? " me" : ""}" data-c="${c}" data-n="${esc(cname(c))}" data-u="${prefix}${SLUG[c]}/" tabindex="0" style="fill:${fl || "var(--chip)"}"/><text x="109" y="${yy + 53}" text-anchor="middle" style="fill:${fl ? A.ink(fl) : "var(--fg)"}">${tr(c.slice(0, 2), cname(c), c.slice(0, 2), C2.ko.ISLAND_SHORT[c])}</text>`;
  }).join("");
  const popt = A.periods().map((p, i) => `<option value="${p.v}"${i ? "" : " selected"}>${p.lab}</option>`).join("");
  const mets = [["b", tr("\u51FA\u751F\u4EBA\u6578", "Births", "\u51FA\u751F\u6570", "\uCD9C\uC0DD\uC544 \uC218")], ["d", tr("\u6B7B\u4EA1\u4EBA\u6578", "Deaths", "\u6B7B\u4EA1\u6570", "\uC0AC\uB9DD\uC790 \uC218")], ["g", tr("\u81EA\u7136\u589E\u6E1B", "Natural change", "\u81EA\u7136\u5897\u6E1B", "\uC790\uC5F0 \uC99D\uAC10")]];
  const cbox = `<section class="box cbox" id="cbox"><div class="ch"><div><h2>${tr("\u5404\u7E23\u5E02\u6BD4\u8F03", "By county", "\u770C\u30FB\u5E02\u5225\u306E\u6BD4\u8F03", "\uC2DC\xB7\uD604\uBCC4 \uBE44\uAD50")}</h2><p class="lead" id="csub">${cv.sub}</p></div><div class="cctl"><label class="per"><span>${tr("\u671F\u9593\uFF1A", "Period:", "\u671F\u9593\uFF1A", "\uAE30\uAC04:")}</span><span class="sel"><select id="cper">${popt}</select></span></label><span class="sel"><select id="cmet" aria-label="${tr("\u9805\u76EE", "Measure", "\u9805\u76EE", "\uD56D\uBAA9")}">${mets.map(([k, l]) => `<option value="${k}"${k === "b" ? " selected" : ""}>${l}</option>`).join("")}</select></span><div class="seg" id="cmode" role="group" aria-label="${tr("\u55AE\u4F4D", "Unit", "\u5358\u4F4D", "\uB2E8\uC704")}"><button type="button" data-v="n" aria-pressed="false">${tr("\u4EBA\u6578", "Count", "\u4EBA\u6570", "\uC778\uC6D0")}</button><button type="button" data-v="r" aria-pressed="true">${tr("\u6BCF\u5343\u4EBA\u6BD4\u7387", "Per 1,000", "\u5343\u4EBA\u3042\u305F\u308A", "1,000\uBA85\uB2F9")}</button></div></div></div><div class="cb2"><div class="cmap"><svg class="tmap" viewBox="0 0 ${shapes.width} ${shapes.height}" role="img" aria-label="${tr("\u5404\u7E23\u5E02\u5730\u5716", "Map by county", "\u770C\u30FB\u5E02\u5225\u306E\u5730\u56F3", "\uC2DC\xB7\uD604\uBCC4 \uC9C0\uB3C4")}">${paths}${isl}</svg><div class="mleg" id="mleg">${cv.legend}</div></div><div class="ctw"><table class="ct" id="ctab">${cv.table}</table></div></div></section>`;
  return { last, y, m, html: `${bar}${kpi}${ytd}${trend}<div class="two">${yb}${yd}</div>${yg}${ann}${cbox}`, json: JSON.stringify(J) };
}
function pageJSON(data, pop, name3, prefix) {
  const months = Object.keys(data["\u5168\u53F0"]).sort().slice(-60);
  const pack = (dd) => months.map((mm) => dd[mm] === void 0 ? null : dd[mm]);
  const c = {}, p = {}, names = {}, urls = {}, short3 = {};
  for (const [k, slug] of COUNTIES) {
    c[k] = pack(data[k] || {});
    p[k] = months.map((mm) => pop[k] && pop[k][mm] !== void 0 ? pop[k][mm] : null);
    names[k] = cname(k);
    urls[k] = `${prefix}${slug}/`;
    if (/ County$/.test(names[k])) short3[k] = names[k].replace(/ County$/, " Co.");
  }
  return { m: months, t: pack(data[name3]), c, p, g: { lang: S.LANG, me: name3, order: COUNTIES.map(([k]) => k), names, urls, short: short3 } };
}
function page2(shapes, data, pop, name3, slug) {
  const prefix = slug ? "../" : "";
  const { last, y, m, html, json: json2 } = pageBody(name3, data, pop, shapes, prefix);
  const a = data[name3][last];
  const ys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].slice(0, m).map((i) => data[name3][`${y}-${String(i).padStart(2, "0")}`]);
  const cy = m > 1 && ys.every((x) => x) ? [0, 1, 2, 3].map((j2) => ys.reduce((s, r) => s + r[j2], 0)) : null;
  const path = `births/${slug ? slug + "/" : ""}`;
  const url = `${SITE}/${PREFIX2[S.LANG]}${path}`;
  const L_ = ymL(last);
  let title, desc, foot, where2;
  if (S.EN) {
    where2 = name3 === "\u5168\u53F0" ? "Taiwan" : `${cname(name3)}, Taiwan`;
    title = `${where2} Births and Deaths | Yearly and Monthly Statistics`;
    desc = `Taiwan vital statistics from the Ministry of the Interior: ${where2} recorded ${fN(births(a))} births and ${fN(deaths(a))} deaths in ${L_}.` + (cy ? ` Jan\u2013${MON4[m - 1]} ${y}: ${fN(births(cy))} births, ${fN(deaths(cy))} deaths.` : "") + " Natural change (births minus deaths), comparison with the past two years, and a county map.";
    foot = "<div>Department of Household Registration, Ministry of the Interior | Natural change = births \u2212 deaths, not counting migration. Per 1,000 = people in the period \xF7 population at the end of the period \xD7 1,000.</div>\n    <div>Source: Department of Household Registration, Ministry of the Interior, open data (monthly births and deaths by village, added up here by county and for all of Taiwan; March 2022, missing from the village data, is the official 2022 annual total minus the other 11 months). Figures are by month of registration, not the month of birth or death. Checked daily; usually published early in the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    where2 = name3 === "\u5168\u53F0" ? "\u53F0\u6E7E" : `\u53F0\u6E7E\u30FB${cname(name3)}`;
    title = `${where2}\u306E\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\uFF5C\u5E74\u6B21\u7D71\u8A08\u3068\u6700\u65B0\u6708\u5831`;
    desc = `\u5185\u653F\u90E8\u6238\u653F\u53F8\u306E\u6700\u65B0\u7D71\u8A08\uFF1A${L_}\u306E${where2}\u306E\u51FA\u751F\u6570\u306F ${fN(births(a))}\u4EBA\u3001\u6B7B\u4EA1\u6570\u306F ${fN(deaths(a))}\u4EBA\u3002` + (cy ? `${y}\u5E741\uFF5E${m}\u6708\u306E\u7D2F\u8A08\u306F\u51FA\u751F ${fN(births(cy))}\u4EBA\u3001\u6B7B\u4EA1 ${fN(deaths(cy))}\u4EBA\u3002` : "") + "\u81EA\u7136\u5897\u6E1B\uFF08\u51FA\u751F\uFF0D\u6B7B\u4EA1\uFF09\u3001\u904E\u53BB2\u5E74\u3068\u306E\u6BD4\u8F03\u3001\u770C\u30FB\u5E02\u5225\u306E\u5730\u56F3\u3002";
    foot = `<div>\u5185\u653F\u90E8\u6238\u653F\u53F8\uFF5C\u81EA\u7136\u5897\u6E1B\uFF1D\u51FA\u751F\uFF0D\u6B7B\u4EA1\u3001\u4EBA\u53E3\u79FB\u52D5\u306F\u542B\u307F\u307E\u305B\u3093\u3002\u5343\u4EBA\u3042\u305F\u308A\uFF1D\u671F\u9593\u5185\u306E\u4EBA\u6570 \xF7 \u671F\u672B\u4EBA\u53E3 \xD7 1,000\u3002</div>
    <div>\u51FA\u5178\uFF1A\u5185\u653F\u90E8\u6238\u653F\u53F8\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u300C\u52D5\u614B\u8CC7\u6599\u7D71\u8A08\u8868\u300D\uFF08\u6751\u91CC\u5225\u306E\u6BCE\u6708\u306E\u51FA\u751F\u6570\u30FB\u6B7B\u4EA1\u6570\u3092\u3001\u672C\u30B5\u30A4\u30C8\u3067\u770C\u30FB\u5E02\u5225\u3068\u53F0\u6E7E\u5168\u4F53\u306B\u96C6\u8A08\u3002\u6751\u91CC\u5225\u30C7\u30FC\u30BF\u306B\u306A\u30442022\u5E743\u6708\u306F\u3001\u6238\u653F\u53F8\u306E2022\u5E74\u5E74\u9593\u7D71\u8A08\u304B\u3089\u4ED6\u306E11\u304B\u6708\u3092\u5F15\u3044\u305F\u5024\uFF09\u3002\u6570\u5024\u306F\u6238\u7C4D\u767B\u9332\u306E\u6708\u306B\u3088\u308B\u3082\u306E\u3067\u3001\u5B9F\u969B\u306B\u51FA\u751F\u30FB\u6B7B\u4EA1\u3057\u305F\u6708\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002\u6BCE\u65E5\u78BA\u8A8D\u3057\u3066\u304A\u308A\u3001\u901A\u5E38\u306F\u7FCC\u6708\u4E0A\u65EC\u306B\u524D\u6708\u5206\u304C\u767A\u8868\u3055\u308C\u307E\u3059\u3002</div>
    <div>${C2.ja.FOOT}</div>`;
  } else if (S.KO) {
    where2 = name3 === "\u5168\u53F0" ? "\uB300\uB9CC" : `\uB300\uB9CC ${cname(name3)}`;
    title = `${where2} \uCD9C\uC0DD\xB7\uC0AC\uB9DD\uC790 \uC218 | \uC5F0\uB3C4\uBCC4 \uD1B5\uACC4\uC640 \uCD5C\uC2E0 \uC6D4\uAC04 \uD1B5\uACC4`;
    desc = `\uB0B4\uC815\uBD80 \uD638\uC815\uC0AC \uCD5C\uC2E0 \uD1B5\uACC4: ${L_} ${where2}\uC758 \uCD9C\uC0DD\uC544 \uC218\uB294 ${fN(births(a))}\uBA85, \uC0AC\uB9DD\uC790 \uC218\uB294 ${fN(deaths(a))}\uBA85.` + (cy ? ` ${y}\uB144 1~${m}\uC6D4 \uB204\uACC4\uB294 \uCD9C\uC0DD ${fN(births(cy))}\uBA85, \uC0AC\uB9DD ${fN(deaths(cy))}\uBA85.` : "") + " \uC790\uC5F0 \uC99D\uAC10(\uCD9C\uC0DD\u2212\uC0AC\uB9DD), \uCD5C\uADFC 2\uB144\uACFC\uC758 \uBE44\uAD50, \uC2DC\xB7\uD604\uBCC4 \uC9C0\uB3C4.";
    foot = `<div>\uB0B4\uC815\uBD80 \uD638\uC815\uC0AC | \uC790\uC5F0 \uC99D\uAC10 = \uCD9C\uC0DD \u2212 \uC0AC\uB9DD, \uC778\uAD6C \uC774\uB3D9\uC740 \uD3EC\uD568\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4. 1,000\uBA85\uB2F9 = \uAE30\uAC04 \uB0B4 \uC778\uC6D0 \xF7 \uAE30\uAC04 \uB9D0 \uC778\uAD6C \xD7 1,000.</div>
    <div>\uCD9C\uCC98: \uB0B4\uC815\uBD80 \uD638\uC815\uC0AC \uACF5\uACF5\uB370\uC774\uD130 \u300C\uB3D9\uD0DC\uC790\uB8CC\uD1B5\uACC4\uD45C\u300D(\uCD0C\uB9AC\uBCC4 \uC6D4\uAC04 \uCD9C\uC0DD\xB7\uC0AC\uB9DD\uC790 \uC218\uB97C \uC774 \uC0AC\uC774\uD2B8\uC5D0\uC11C \uC2DC\xB7\uD604\uBCC4\uACFC \uB300\uB9CC \uC804\uCCB4\uB85C \uD569\uC0B0. \uCD0C\uB9AC\uBCC4 \uC790\uB8CC\uC5D0 \uC5C6\uB294 2022\uB144 3\uC6D4\uC740 \uD638\uC815\uC0AC 2022\uB144 \uC5F0\uAC04 \uD1B5\uACC4\uC5D0\uC11C \uB098\uBA38\uC9C0 11\uAC1C\uC6D4\uC744 \uBE80 \uAC12). \uC218\uCE58\uB294 \uD638\uC801 \uB4F1\uB85D \uC6D4 \uAE30\uC900\uC774\uBA70 \uC2E4\uC81C \uCD9C\uC0DD\xB7\uC0AC\uB9DD \uC6D4\uC774 \uC544\uB2D9\uB2C8\uB2E4. \uB9E4\uC77C \uD655\uC778\uD558\uBA70, \uBCF4\uD1B5 \uB2E4\uC74C \uB2EC \uCD08\uC5D0 \uC804\uC6D4\uBD84\uC774 \uBC1C\uD45C\uB429\uB2C8\uB2E4.</div>
    <div>${C2.ko.FOOT}</div>`;
  } else {
    where2 = name3 === "\u5168\u53F0" ? "\u53F0\u7063" : name3;
    title = `${where2}\u51FA\u751F\u8207\u6B7B\u4EA1\u4EBA\u6578\uFF5C\u6B77\u5E74\u7D71\u8A08\u8207\u6700\u65B0\u6708\u5831`;
    desc = `\u5167\u653F\u90E8\u6236\u653F\u53F8\u6700\u65B0\u7D71\u8A08\uFF1A${L_}${name3 === "\u5168\u53F0" ? "\u5168\u53F0" : name3}\u51FA\u751F ${fN(births(a))} \u4EBA\u3001\u6B7B\u4EA1 ${fN(deaths(a))} \u4EBA\u3002` + (cy ? `${y} \u5E74 1\uFF5E${m} \u6708\u7D2F\u8A08\u51FA\u751F ${fN(births(cy))} \u4EBA\u3001\u6B7B\u4EA1 ${fN(deaths(cy))} \u4EBA\u3002` : "") + "\u81EA\u7136\u589E\u6E1B\uFF08\u51FA\u751F\u6E1B\u6B7B\u4EA1\uFF09\u3001\u8DDF\u524D\u5169\u5E74\u6BD4\u8F03\u3001\u5404\u7E23\u5E02\u5730\u5716\u3002";
    foot = "<div>\u5167\u653F\u90E8\u6236\u653F\u53F8\uFF5C\u81EA\u7136\u589E\u6E1B\uFF1D\u51FA\u751F\uFF0D\u6B7B\u4EA1\uFF0C\u4E0D\u542B\u4EBA\u53E3\u9077\u79FB\uFF1B\u6BCF\u5343\u4EBA\u6BD4\u7387\uFF1D\u671F\u9593\u5167\u4EBA\u6578 \xF7 \u671F\u672B\u4EBA\u53E3 \xD7 1,000\u3002</div>\n    <div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u5167\u653F\u90E8\u6236\u653F\u53F8\u958B\u653E\u8CC7\u6599\u300C\u52D5\u614B\u8CC7\u6599\u7D71\u8A08\u8868\u300D\uFF08\u5404\u6751\u91CC\u6BCF\u6708\u51FA\u751F\u3001\u6B7B\u4EA1\u6578\uFF0C\u672C\u7AD9\u52A0\u7E3D\u6210\u7E23\u5E02\u8207\u5168\u53F0\uFF1B\u6751\u91CC\u8CC7\u6599\u7F3A\u7684 2022 \u5E74 3 \u6708\uFF0C\u7528\u6236\u653F\u53F8 2022 \u5E74\u5168\u5E74\u7D71\u8A08\u6E1B\u53BB\u5176\u4ED6 11 \u500B\u6708\uFF09\u3002\u6578\u5B57\u4F9D\u6236\u7C4D\u767B\u8A18\u6708\u4EFD\u8A08\u7B97\uFF0C\u4E0D\u662F\u5BE6\u969B\u51FA\u751F\u6216\u6B7B\u4EA1\u7684\u6708\u4EFD\uFF1B\u6BCF\u5929\u6AA2\u67E5\u4E00\u6B21\uFF0C\u901A\u5E38\u6BCF\u6708\u4E0A\u65EC\u516C\u5E03\u4E0A\u500B\u6708\u3002</div>\n    <div>\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002</div>";
  }
  const wrap = `<div class="wrap">
  ${html}
  <footer id="src">
    ${foot}
  </footer>
</div>`;
  return { title, desc, url, wrap, json: json2 };
}
var SLUGS = SLUG;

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
var SITE2 = "https://taiwandata.info";
var SCOPES2 = F.SCOPES;
var tr2 = (zh, en3, ja3, ko3) => S.EN ? en3 : S.JA ? ja3 : S.KO ? ko3 : zh;
var n3 = (x) => fmt(x, ",");
var f1 = (x) => fmt(x, ".1f");
function setLang2(lang) {
  setLang(lang);
}
function wan(x) {
  if (S.EN) return x >= 1e6 ? `${fmt(x / 1e6, ".2f")}M` : x >= 1e4 ? `${fmt(x / 1e3, ".0f")}k` : n3(x);
  return x >= 1e4 ? `${fmt(x / 1e4, ",.1f")}${S.JA ? "\u4E07" : S.KO ? "\uB9CC" : " \u842C"}` : n3(x);
}
function pct2(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  return `${d > 0 ? "\u25B2" : d < 0 ? "\u25BC" : "\u25B6"} ${f1(Math.abs(d))}%`;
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
function load3(files) {
  const seg = {};
  for (const r of readCSV(files["segments.csv"] || "")) {
    const o = {};
    for (const k in r) if (k !== "period") o[k] = parseInt(r[k], 10);
    seg[r.period] = o;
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
  return { seg, airports, lf, routes, ytd };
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
function frame3(lo, hi, step2, Y) {
  let out = "", g = lo;
  while (g <= hi + 1e-9) {
    out += `<line x1="${L3}" x2="${W3 - R2}" y1="${f1(Y(g))}" y2="${f1(Y(g))}" class="g"/><text x="${L3 - 5}" y="${f1(Y(g) + 4)}" text-anchor="end">${axis(g)}</text>`;
    g += step2;
  }
  return out;
}
function monthTicks(months) {
  const k = months.length - 1;
  return months.map((mm, i) => [i, `${parseInt(mm.slice(0, 4), 10)}/${parseInt(mm.slice(5), 10)}`, mm]).filter(([i, , mm]) => i === 0 || i === k || mm.slice(5) === "01" && 2 <= i && i <= k - 2).map(([i, t]) => [i, t]);
}
function paxBars(seg, months) {
  const tot = months.map((m) => seg[m].pax_intl + seg[m].pax_cross + seg[m].pax_dom);
  const [lo, hi, step2] = scale(Math.max(...tot));
  const slot = (W3 - L3 - R2) / months.length;
  const bw = Math.max(2, slot * 0.7);
  const X = (i) => L3 + slot * (i + 0.5);
  const Y = (v) => T4 + (H2 - T4 - B2) * (hi - v) / (hi - lo);
  let svg = frame3(lo, hi, step2, Y);
  months.forEach((m, i) => {
    const s = seg[m];
    let y = 0;
    for (const [key, cls] of [["pax_intl", "i"], ["pax_cross", "c"], ["pax_dom", "o"]]) {
      const y1 = Y(y), y2 = Y(y + s[key]);
      svg += `<rect x="${f1(X(i) - bw / 2)}" y="${f1(y2)}" width="${f1(bw)}" height="${f1(Math.max(0, y1 - y2 - 0.6))}" class="bar ${cls}"/>`;
      y += s[key];
    }
  });
  svg += xlabels(X, monthTicks(months));
  months.forEach((m, i) => {
    const s = seg[m], ym = ymLabel(m);
    const t = tr2(
      `${ym}\uFF1A\u5171 ${n3(tot[i])} \u4EBA\u6B21\uFF08\u570B\u969B ${n3(s.pax_intl)}\u3001\u5169\u5CB8 ${n3(s.pax_cross)}\u3001\u570B\u5167 ${n3(s.pax_dom)}\uFF09`,
      `${ym}: ${n3(tot[i])} passengers (international ${n3(s.pax_intl)}, mainland China ${n3(s.pax_cross)}, domestic ${n3(s.pax_dom)})`,
      `${ym}\uFF1A\u8A08 ${n3(tot[i])} \u4EBA\uFF08\u56FD\u969B\u7DDA ${n3(s.pax_intl)}\u3001\u4E2D\u56FD\u5927\u9678\u7DDA ${n3(s.pax_cross)}\u3001\u56FD\u5185\u7DDA ${n3(s.pax_dom)}\uFF09`,
      `${ym}: \uCD1D ${n3(tot[i])}\uBA85(\uAD6D\uC81C\uC120 ${n3(s.pax_intl)}, \uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 ${n3(s.pax_cross)}, \uAD6D\uB0B4\uC120 ${n3(s.pax_dom)})`
    );
    svg += `<rect x="${f1(X(i) - slot / 2)}" y="${T4}" width="${f1(slot)}" height="${H2 - T4 - B2}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`;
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
  for (let g = lo; g < hi + 1; g += hi - lo <= 25 ? 5 : 10) svg += `<line x1="${L3}" x2="${W3 - R2}" y1="${f1(Y(g))}" y2="${f1(Y(g))}" class="g"/><text x="${L3 - 5}" y="${f1(Y(g) + 4)}" text-anchor="end">${g}%</text>`;
  for (const [cls, s] of series) svg += `<path d="${s.map((v, i) => (i === 0 ? "M" : "L") + `${f1(X(i))},${f1(Y(v))}`).join(" ")}" class="line ${cls}"/>`;
  const lastV = series[0][1][series[0][1].length - 1], li = months.length - 1;
  svg += `<circle cx="${f1(X(li))}" cy="${f1(Y(lastV))}" r="4" class="dot b"/>`;
  svg += `<text x="${f1(X(li) + 8)}" y="${f1(Y(lastV) + 4)}" class="lab">${f1(lastV)}%</text>`;
  const labels = months.length <= 12 ? months.map((m, i) => {
    const mo = parseInt(m.slice(5), 10);
    return [i, tr2(`${mo}\u6708`, MON5[mo - 1], `${mo}\u6708`, `${mo}\uC6D4`)];
  }) : monthTicks(months);
  svg += xlabels(X, labels);
  const cw = months.length > 1 ? X(1) - X(0) : W3 - L3 - R2;
  months.forEach((m, i) => {
    const x = d[m], ym = ymLabel(m);
    const inLf = x.in_seats ? x.in_pax / x.in_seats * 100 : 0, outLf = x.out_seats ? x.out_pax / x.out_seats * 100 : 0;
    const t = tr2(
      `${ym}\uFF1A\u8F09\u5BA2\u7387 ${f1(x.lf)}%\uFF08\u5165\u5883 ${f1(inLf)}%\u3001\u51FA\u5883 ${f1(outLf)}%\uFF09\uFF0C${n3(x.flights)} \u500B\u822A\u73ED\u3001${n3(x.pax)} \u4EBA\u6B21`,
      `${ym}: load factor ${f1(x.lf)}% (arrivals ${f1(inLf)}%, departures ${f1(outLf)}%), ${n3(x.flights)} flights, ${n3(x.pax)} passengers`,
      `${ym}\uFF1A\u642D\u4E57\u7387 ${f1(x.lf)}%\uFF08\u5230\u7740 ${f1(inLf)}%\u3001\u51FA\u767A ${f1(outLf)}%\uFF09\u3001${n3(x.flights)} \u4FBF\u3001${n3(x.pax)} \u4EBA`,
      `${ym}: \uD0D1\uC2B9\uB960 ${f1(x.lf)}%(\uB3C4\uCC29 ${f1(inLf)}%, \uCD9C\uBC1C ${f1(outLf)}%), ${n3(x.flights)}\uD3B8, ${n3(x.pax)}\uBA85`
    );
    svg += `<rect x="${f1(X(i) - cw / 2)}" y="${T4}" width="${f1(cw)}" height="${H2 - T4 - B2}" class="hit" tabindex="0" data-tip="${esc(t)}"/>`;
  });
  const py = parseInt(months[0].slice(0, 4), 10) - 1;
  const legend = `<p class="legend"><span class="k b"></span>${tr2("\u6BCF\u6708\u8F09\u5BA2\u7387", "Monthly load factor", "\u6708\u5225\u642D\u4E57\u7387", "\uC6D4\uBCC4 \uD0D1\uC2B9\uB960")}` + (avg ? `<span class="k d"></span>${tr2(`${py} \u5E74\u5168\u5E74\u5E73\u5747 ${f1(avg)}%`, `${py} average ${f1(avg)}%`, `${py}\u5E74\u306E\u5E74\u9593\u5E73\u5747 ${f1(avg)}%`, `${py}\uB144 \uC5F0\uD3C9\uADE0 ${f1(avg)}%`)}` : "") + "</p>";
  const a = ap(scope);
  return `<div data-pane="${scope}"${scope === "ALL" ? "" : " hidden"}>${legend}<svg class="chart bd" viewBox="0 0 ${W3} ${H2}" role="img" aria-label="${esc(tr2(`${a}\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u6BCF\u6708\u8F09\u5BA2\u7387`, `Monthly load factor, ${a}`, `${a}\u306E\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u5B9A\u671F\u4FBF\u306E\u6708\u5225\u642D\u4E57\u7387`, `${a} \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8 \uC6D4\uBCC4 \uD0D1\uC2B9\uB960`))}">${svg}</svg></div>`;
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
    out += `<li><span class="nm">${ap(c)}</span><span class="track"><span class="fill" style="width:${f1(v / top * 100)}%"></span></span><span class="val">${n3(v)}<small class="${cls}">${d}</small></span></li>`;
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
function page3(world, { seg, airports, lf, routes, ytd: ytdThrough }) {
  const lfa = lf.ALL || {};
  const cands = Object.keys(lfa).length ? Object.keys(lfa) : Object.keys(seg).filter((p) => p.length === 7);
  const last = cands.reduce((a, b) => b > a ? b : a);
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const ym = ymLabel(last);
  function stat(title2, x, sub) {
    const inLf = x.in_seats ? x.in_pax / x.in_seats * 100 : 0, outLf = x.out_seats ? x.out_pax / x.out_seats * 100 : 0;
    return `<section class="box hero"><h2>${title2}</h2><div class="v">${f1(x.pax / x.seats * 100)}<small>% ${tr2("\u8F09\u5BA2\u7387", "load factor", "\u642D\u4E57\u7387", "\uD0D1\uC2B9\uB960")}</small></div>${sub}<dl class="split"><div><dt>${tr2("\u822A\u73ED", "Flights", "\u4FBF\u6570", "\uD3B8\uC218")}</dt><dd>${n3(x.flights)}</dd></div><div><dt>${tr2("\u5EA7\u4F4D", "Seats", "\u5EA7\u5E2D\u6570", "\uC88C\uC11D \uC218")}</dt><dd>${wan(x.seats)}</dd></div><div><dt>${tr2("\u8F09\u5BA2", "Passengers", "\u65C5\u5BA2\u6570", "\uC5EC\uAC1D \uC218")}</dt><dd>${wan(x.pax)}</dd></div></dl><p class="note">${tr2(`\u5165\u5883 ${f1(inLf)}%\u30FB\u51FA\u5883 ${f1(outLf)}%\u3002\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u3002`, `Arrivals ${f1(inLf)}% \xB7 departures ${f1(outLf)}%. Scheduled international and mainland China flights.`, `\u5230\u7740 ${f1(inLf)}%\u30FB\u51FA\u767A ${f1(outLf)}%\u3002\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3002`, `\uB3C4\uCC29 ${f1(inLf)}% \xB7 \uCD9C\uBC1C ${f1(outLf)}%. \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8.`)}</p></section>`;
  }
  const cur = lfa[last];
  const avg = yearLf(routes, y - 1, "ALL");
  const hero = cur ? stat(
    tr2(`${ym}\u30FB\u822A\u73ED\u8F09\u5BA2\u7387`, `Load factor, ${ym}`, `${ym}\u30FB\u822A\u7A7A\u4FBF\u306E\u642D\u4E57\u7387`, `${ym} \uD56D\uACF5\uD3B8 \uD0D1\uC2B9\uB960`),
    cur,
    avg ? `<div class="yoy">${tr2(`${y - 1} \u5E74\u5E73\u5747`, `${y - 1} average`, `${y - 1}\u5E74\u306E\u5E73\u5747`, `${y - 1}\uB144 \uD3C9\uADE0`)} <b>${f1(avg)}%</b></div>` : ""
  ) : "";
  const ytdM = [];
  for (let i = 1; i <= m; i++) ytdM.push(`${y}-${String(i).padStart(2, "0")}`);
  let ytdBox = "";
  if (m > 1 && ytdM.every((mm) => mm in lfa)) {
    const agg = {};
    for (const k of ["flights", "seats", "pax", "in_pax", "in_seats", "out_pax", "out_seats"]) agg[k] = ytdM.reduce((s, mm) => s + lfa[mm][k], 0);
    ytdBox = stat(tr2(`${y} \u5E74 1\uFF5E${m} \u6708\u7D2F\u8A08`, `Year to date (Jan\u2013${MON5[m - 1]} ${y})`, `${y}\u5E741\uFF5E${m}\u6708\u306E\u7D2F\u8A08`, `${y}\uB144 1~${m}\uC6D4 \uB204\uACC4`), agg, "");
  }
  const blocks = [];
  let periods = [[last, tr2(`${y} \u5E74 ${m} \u6708`, `${MON5[m - 1]} ${y}`, `${y}\u5E74${m}\u6708`, `${y}\uB144 ${m}\uC6D4`)]];
  const yk = `${y}-ytd`;
  if (yk in routes && (ytdThrough[yk] || 0) > 1) {
    const t = ytdThrough[yk];
    periods.push([yk, tr2(`\u4ECA\u5E74 1\uFF5E${t} \u6708`, `Jan\u2013${MON5[t - 1]}`, `\u4ECA\u5E741\uFF5E${t}\u6708`, `\uC62C\uD574 1~${t}\uC6D4`)]);
  }
  if (String(y - 1) in routes) periods.push([String(y - 1), tr2(`${y - 1} \u5168\u5E74`, `${y - 1}`, `${y - 1}\u5E74\uFF08\u901A\u5E74\uFF09`, `${y - 1}\uB144(\uC5F0\uAC04)`)]);
  periods = periods.filter((p) => p[0] in routes);
  const monthsIn = { [last]: 1, [yk]: ytdThrough[yk] ?? 1, [String(y - 1)]: 12 };
  const minv = {};
  for (const [k] of periods) minv[k] = 30 * (monthsIn[k] ?? 1);
  const json2 = routeData(routes, periods, minv);
  const th = `<tr><th></th><th>${tr2("\u822A\u9EDE", "Destination", "\u5C31\u822A\u5730", "\uCDE8\uD56D\uC9C0")}</th><th class="n">${tr2("\u65C5\u5BA2", "Passengers", "\u65C5\u5BA2\u6570", "\uC5EC\uAC1D \uC218")}</th><th class="n">${tr2("\u8F09\u5BA2\u7387", "Load factor", "\u642D\u4E57\u7387", "\uD0D1\uC2B9\uB960")}</th><th class="n fl">${tr2("\u822A\u73ED", "Flights", "\u4FBF\u6570", "\uD3B8\uC218")}</th></tr>`;
  const tha = `<tr><th></th><th>${tr2("\u822A\u7A7A\u516C\u53F8", "Airline", "\u822A\u7A7A\u4F1A\u793E", "\uD56D\uACF5\uC0AC")}</th><th class="n">${tr2("\u65C5\u5BA2", "Passengers", "\u65C5\u5BA2\u6570", "\uC5EC\uAC1D \uC218")}</th><th class="n">${tr2("\u8F09\u5BA2\u7387", "Load factor", "\u642D\u4E57\u7387", "\uD0D1\uC2B9\uB960")}</th><th class="n fl">${tr2("\u822A\u9EDE", "Routes", "\u5C31\u822A\u5730\u6570", "\uCDE8\uD56D\uC9C0 \uC218")}</th></tr>`;
  const all = tr2("\u5168\u90E8", "All", "\u3059\u3079\u3066", "\uC804\uCCB4");
  blocks.push(
    `<section class="box wide" id="routes"><h2>${tr2("\u822A\u7DDA\u5730\u5716\u8207\u71B1\u9580\u822A\u9EDE", "Route map and top destinations", "\u8DEF\u7DDA\u5730\u56F3\u3068\u4EBA\u6C17\u306E\u5C31\u822A\u5730", "\uB178\uC120 \uC9C0\uB3C4\uC640 \uC778\uAE30 \uCDE8\uD56D\uC9C0")}</h2>` + segButtons('data-st="p" aria-label="' + tr2("\u671F\u9593", "Period", "\u671F\u9593", "\uAE30\uAC04") + '"', periods, periods[0][0]) + segButtons('data-st="s" aria-label="' + tr2("\u6A5F\u5834", "Airport", "\u7A7A\u6E2F", "\uACF5\uD56D") + '"', SCOPES2.map((c) => [c, c !== "ALL" ? ap(c) : all]), "ALL") + segButtons('data-wmview aria-label="' + tr2("\u5730\u5716\u7BC4\u570D", "Map view", "\u5730\u56F3\u306E\u7BC4\u56F2", "\uC9C0\uB3C4 \uBC94\uC704") + '"', [["asia", tr2("\u4E9E\u6D32", "Asia", "\u30A2\u30B8\u30A2", "\uC544\uC2DC\uC544")], ["world", tr2("\u5168\u7403", "World", "\u4E16\u754C", "\uC138\uACC4")]], "asia") + worldSvg(world, "rt-map", tr2("\u53F0\u7063\u98DB\u5F80\u5404\u57CE\u5E02\u7684\u822A\u7DDA\u5730\u5716", "Map of routes from Taiwan", "\u53F0\u6E7E\u304B\u3089\u5404\u90FD\u5E02\u3078\u306E\u8DEF\u7DDA\u5730\u56F3", "\uB300\uB9CC\uBC1C \uB178\uC120 \uC9C0\uB3C4")) + '<div class="wmleg"><span>' + tr2("\u7DDA\u8D8A\u7C97\u65C5\u5BA2\u8D8A\u591A\uFF1B\u984F\u8272\u662F\u8F09\u5BA2\u7387\uFF1A", "Thicker line = more passengers. Colour = load factor:", "\u7DDA\u304C\u592A\u3044\u307B\u3069\u65C5\u5BA2\u304C\u591A\u304F\u3001\u8272\u306F\u642D\u4E57\u7387\uFF1A", "\uC120\uC774 \uAD75\uC744\uC218\uB85D \uC5EC\uAC1D\uC774 \uB9CE\uACE0, \uC0C9\uC740 \uD0D1\uC2B9\uB960:") + "</span>" + [["#a9d3cf", tr2("70% \u4EE5\u4E0B", "under 70%", "70%\u672A\u6E80", "70% \uBBF8\uB9CC")], ["#76b7b2", "70\u201380%"], ["#4b8e89", "80\u201390%"], ["#2b5f5b", tr2("90% \u4EE5\u4E0A", "90%+", "90%\u4EE5\u4E0A", "90% \uC774\uC0C1")]].map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("") + '</div><div class="wminfo" id="rt-info" aria-live="polite"></div>' + segButtons(
      'data-st="o" aria-label="' + tr2("\u6392\u5E8F", "Sort", "\u4E26\u3079\u66FF\u3048", "\uC815\uB82C") + '"',
      [["pax", tr2("\u65C5\u5BA2\u6700\u591A", "Most passengers", "\u65C5\u5BA2\u304C\u591A\u3044\u9806", "\uC5EC\uAC1D \uB9CE\uC740 \uC21C")], ["hi", tr2("\u6700\u6EFF", "Fullest", "\u642D\u4E57\u7387\u304C\u9AD8\u3044\u9806", "\uD0D1\uC2B9\uB960 \uB192\uC740 \uC21C")], ["lo", tr2("\u6700\u7A7A", "Emptiest", "\u642D\u4E57\u7387\u304C\u4F4E\u3044\u9806", "\uD0D1\uC2B9\uB960 \uB0AE\uC740 \uC21C")]],
      "pax"
    ) + `<p class="note" id="rt-note"></p><div class="tables"><div><h3>${tr2("\u822A\u9EDE\uFF08\u9EDE\u4E00\u4E0B\u770B\u5404\u822A\u7A7A\u516C\u53F8\uFF09", "Destinations (tap for airlines)", "\u5C31\u822A\u5730\uFF08\u30BF\u30C3\u30D7\u3067\u822A\u7A7A\u4F1A\u793E\u5225\uFF09", "\uCDE8\uD56D\uC9C0(\uD0ED\uD558\uBA74 \uD56D\uACF5\uC0AC\uBCC4)")}</h3><table class="rt">${th}<tbody id="rt-routes"></tbody></table><button type="button" class="more" id="rt-more" hidden></button></div><div><h3>${tr2("\u822A\u7A7A\u516C\u53F8", "Airlines", "\u822A\u7A7A\u4F1A\u793E", "\uD56D\uACF5\uC0AC")}</h3><table class="rt">${tha}<tbody id="rt-airlines"></tbody></table></div></div><p class="note">${tr2("\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\uFF0C\u542B\u6240\u6709\u6A5F\u5834\u9032\u51FA\uFF08\u5165\u5883\uFF0B\u51FA\u5883\uFF09\u3002\u8F09\u5BA2\u7387\uFF1D\u8F09\u5BA2\u4EBA\u6578\xF7\u5EA7\u4F4D\u6578\u3002", "Scheduled international and mainland China flights, arrivals plus departures. Load factor = passengers \xF7 seats.", "\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3001\u5168\u7A7A\u6E2F\u306E\u5230\u7740\uFF0B\u51FA\u767A\u3002\u642D\u4E57\u7387\uFF1D\u65C5\u5BA2\u6570\xF7\u5EA7\u5E2D\u6570\u3002", "\uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8, \uC804\uCCB4 \uACF5\uD56D\uC758 \uB3C4\uCC29+\uCD9C\uBC1C. \uD0D1\uC2B9\uB960 = \uC5EC\uAC1D \uC218 \xF7 \uC88C\uC11D \uC218.")}</p></section>`
  );
  const scopes = SCOPES2.filter((c) => lf[c] && Object.keys(lf[c]).length);
  blocks.push(
    `<section class="box"><h2>${tr2("\u5B9A\u671F\u822A\u73ED\u8F09\u5BA2\u7387", "Monthly load factor", "\u5B9A\u671F\u4FBF\u306E\u642D\u4E57\u7387", "\uC815\uAE30\uD3B8 \uD0D1\uC2B9\uB960")}</h2>` + segButtons('data-swap aria-label="' + tr2("\u6A5F\u5834", "Airport", "\u7A7A\u6E2F", "\uACF5\uD56D") + '"', scopes.map((c) => [c, c !== "ALL" ? ap(c) : all]), "ALL") + `<p class="tip">${tr2("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u6708\u6578\u5B57", "Hover or tap the chart to see each month", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u6708\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC6D4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")}</p>` + scopes.map((c) => lfChart(lf, routes, c)).join("") + `<p class="note">${tr2("\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u3002", "Scheduled international and mainland China flights.", "\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3002", "\uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8.")}</p></section>`
  );
  const topDest = Object.entries(defaultdictSum(routes[last] || [], "ALL")).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const lfTxt = cur ? `${f1(cur.pax / cur.seats * 100)}%` : "";
  let title, desc, foot;
  if (S.EN) {
    title = `Taiwan Flight Load Factors by Route and Airline, ${ym} | Taiwan Data`;
    desc = `How full were flights to and from Taiwan in ${ym}? Scheduled international and mainland China flights were ${lfTxt} full. Rankings of the busiest, fullest and emptiest routes (${topDest.map(([d]) => dest(d)).join(", ")}\u2026) and airlines, by airport, from Civil Aeronautics Administration data.`;
    foot = "<div>Source: Civil Aeronautics Administration (CAA), Ministry of Transportation and Communications, civil aviation statistics (open data). Figures cover scheduled international and mainland China flights. Checked daily; the CAA usually publishes each month's figures near the end of the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = `\u53F0\u6E7E\u306E\u822A\u7A7A\u4FBF\u642D\u4E57\u7387\uFF1A${ym}\u306E\u8DEF\u7DDA\u5225\u30FB\u822A\u7A7A\u4F1A\u793E\u5225\u30E9\u30F3\u30AD\u30F3\u30B0\uFF5CTaiwan Data`;
    desc = `\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u306E\u6700\u65B0\u7D71\u8A08\uFF1A${ym}\u306E\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u5B9A\u671F\u4FBF\u306E\u642D\u4E57\u7387\u306F ${lfTxt}\u3002\u4EBA\u6C17\u306E\u5C31\u822A\u5730\uFF08${topDest.map(([d]) => dest(d)).join("\u3001")}\u2026\uFF09\u3068\u822A\u7A7A\u4F1A\u793E\u306E\u65C5\u5BA2\u6570\u30FB\u642D\u4E57\u7387\u30E9\u30F3\u30AD\u30F3\u30B0\u3092\u3001\u7A7A\u6E2F\u5225\u3001\u642D\u4E57\u7387\u306E\u9AD8\u3044\u9806\u30FB\u4F4E\u3044\u9806\u3067\u3002`;
    foot = `<div>\u51FA\u5178\uFF1A\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u300C\u6C11\u822A\u904B\u8F38\u7D71\u8A08\u300D\u30AA\u30FC\u30D7\u30F3\u30C7\u30FC\u30BF\u3002\u6570\u5024\u306F\u56FD\u969B\u7DDA\u30FB\u4E2D\u56FD\u5927\u9678\u7DDA\u306E\u5B9A\u671F\u4FBF\u3067\u3059\u3002\u6BCE\u65E5\u78BA\u8A8D\u3057\u3066\u304A\u308A\u3001\u6C11\u7528\u822A\u7A7A\u5C40\u306F\u901A\u5E38\u3001\u7FCC\u6708\u672B\u306B\u524D\u6708\u5206\u3092\u767A\u8868\u3057\u307E\u3059\u3002</div>
    <div>${C3.ja.FOOT}</div>`;
  } else if (S.KO) {
    title = `\uB300\uB9CC \uD56D\uACF5\uD3B8 \uD0D1\uC2B9\uB960: ${ym} \uB178\uC120\uBCC4\xB7\uD56D\uACF5\uC0AC\uBCC4 \uC21C\uC704 | Taiwan Data`;
    desc = `\uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D \uCD5C\uC2E0 \uD1B5\uACC4: ${ym} \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8 \uD0D1\uC2B9\uB960\uC740 ${lfTxt}. \uC778\uAE30 \uCDE8\uD56D\uC9C0(${topDest.map(([d]) => dest(d)).join(", ")}\u2026)\uC640 \uD56D\uACF5\uC0AC\uBCC4 \uC5EC\uAC1D \uC218\xB7\uD0D1\uC2B9\uB960 \uC21C\uC704\uB97C \uACF5\uD56D\uBCC4, \uD0D1\uC2B9\uB960 \uB192\uC740 \uC21C\xB7\uB0AE\uC740 \uC21C\uC73C\uB85C.`;
    foot = `<div>\uCD9C\uCC98: \uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D \u300C\uBBFC\uD56D\uC6B4\uC218\uD1B5\uACC4\u300D \uACF5\uACF5\uB370\uC774\uD130. \uC218\uCE58\uB294 \uAD6D\uC81C\uC120\xB7\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120 \uC815\uAE30\uD3B8\uC785\uB2C8\uB2E4. \uB9E4\uC77C \uD655\uC778\uD558\uBA70, \uBBFC\uC6A9\uD56D\uACF5\uAD6D\uC740 \uBCF4\uD1B5 \uB2E4\uC74C \uB2EC \uB9D0\uC5D0 \uC804\uC6D4\uBD84\uC744 \uBC1C\uD45C\uD569\uB2C8\uB2E4.</div>
    <div>${C3.ko.FOOT}</div>`;
  } else {
    title = `\u53F0\u7063\u822A\u73ED\u8F09\u5BA2\u7387\uFF1A${ym}\u5404\u822A\u7DDA\u3001\u822A\u7A7A\u516C\u53F8\u6392\u884C\uFF5CTaiwan Data \u53F0\u7063\u6578\u64DA`;
    desc = `\u6C11\u822A\u5C40\u6700\u65B0\u7D71\u8A08\uFF1A${ym}\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u8F09\u5BA2\u7387 ${lfTxt}\u3002\u71B1\u9580\u822A\u9EDE\uFF08${topDest.map(([d]) => d).join("\u3001")}\u2026\uFF09\u8207\u822A\u7A7A\u516C\u53F8\u7684\u65C5\u5BA2\u3001\u8F09\u5BA2\u7387\u6392\u884C\uFF0C\u53EF\u4F9D\u6A5F\u5834\u3001\u6700\u6EFF\u3001\u6700\u7A7A\u67E5\u770B\u3002`;
    foot = "<div>\u8CC7\u6599\u4F86\u6E90\uFF1A\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40\u300C\u6C11\u822A\u904B\u8F38\u7D71\u8A08\u300D\u958B\u653E\u8CC7\u6599\u3002\u6578\u5B57\u70BA\u570B\u969B\u53CA\u5169\u5CB8\u5B9A\u671F\u822A\u73ED\u3002\u6BCF\u5929\u6AA2\u67E5\u4E00\u6B21\uFF0C\u6C11\u822A\u5C40\u901A\u5E38\u5728\u6B21\u6708\u6708\u5E95\u516C\u5E03\u4E0A\u500B\u6708\u6578\u5B57\u3002</div>\n    <div>\u672C\u7AD9\u70BA\u500B\u4EBA\u7D93\u71DF\uFF0C\u975E\u653F\u5E9C\u7DB2\u7AD9\uFF1B\u6240\u6709\u6578\u64DA\u7686\u4F86\u81EA\u653F\u5E9C\u958B\u653E\u8CC7\u6599\u3002</div>";
  }
  const wrap = `<div class="wrap">
  <div class="top">${hero}${ytdBox}</div>
  <div class="grid">${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url: `${SITE2}/${PREFIX3[S.LANG]}flights/`, wrap, json: json2, last };
}
function routeKeys(seg, lf) {
  const lfa = lf.ALL || {};
  const cands = Object.keys(lfa).length ? Object.keys(lfa) : Object.keys(seg).filter((p) => p.length === 7);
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
var SITE3 = "https://taiwandata.info";
var f12 = (x) => fmt(x, ".1f");
var j = JSON.stringify;
function sgn(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  const cls = d > 0 ? "up" : d < 0 ? "down" : "";
  return `<b class="${cls}">${d > 0 ? "+" : d < 0 ? "-" : ""}${f12(Math.abs(d))}%</b>`;
}
function ymFull(p) {
  const y = parseInt(p.slice(0, 4), 10), m = parseInt(p.slice(5), 10);
  return S.EN ? `${MON6[m - 1]} ${y}` : S.JA ? `${y}\u5E74${m}\u6708` : S.KO ? `${y}\uB144 ${m}\uC6D4` : `${y} \u5E74 ${m} \u6708`;
}
var mk = (y, i) => `${y}-${String(i).padStart(2, "0")}`;
function ytdPrev(seg, y, m, keys) {
  const mm = [];
  for (let i = 1; i <= m; i++) mm.push(mk(y, i));
  const o = {};
  if (mm.every((k) => k in seg)) {
    for (const k of keys) o[k] = mm.reduce((s, x) => s + seg[x][k], 0);
    return o;
  }
  const rest = [];
  for (let i = m + 1; i <= 12; i++) rest.push(mk(y, i));
  if (String(y) in seg && rest.every((k) => k in seg)) {
    for (const k of keys) o[k] = seg[String(y)][k] - rest.reduce((s, x) => s + seg[x][k], 0);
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
function load4(files) {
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
    out += `<li><span class="nm">${names.get(k) ?? k}</span><span class="track"><span class="fill" style="width:${f12(v / top * 100)}%"></span></span><span class="val">${n3(v)}<small class="${cls}">${d}</small></span></li>`;
  }
  return out;
}
function page4(world, { inbound, outbound, totals, purpose, port }, { seg, airports }) {
  let y = -Infinity;
  for (const [yy, [i, o]] of totals) if (i && o && yy > y) y = yy;
  const [ti, to] = totals.get(y);
  const [pi, po] = totals.get(y - 1) || [0, 0];
  const pre = totals.get(2019);
  const one2 = (label, cls, v, before, preV) => {
    const rec = preV && y > 2019 ? `<div class="yoy">${tr2("\u75AB\u60C5\u524D 2019 \u5E74\u7684", "", "\u30B3\u30ED\u30CA\u524D\u306E2019\u5E74\u306E", "\uCF54\uB85C\uB098 \uC774\uC804 2019\uB144 \uB300\uBE44")} <b>${fmt(v / preV * 100, ".0f")}%</b>${tr2("", " of the 2019 (pre-Covid) level", "", "")}</div>` : "";
    return `<div><div class="k"><i style="background:var(--${cls})"></i>${label}</div><div class="v">${n3(v)}<small>${tr2("\u4EBA\u6B21", "", "\u4EBA", "\uBA85")}</small></div><div class="yoy">${tr2("\u6BD4\u524D\u4E00\u5E74", "vs previous year", "\u524D\u5E74\u6BD4", "\uC804\uB144 \uB300\uBE44")} <b>${pct2(v, before)}</b></div>${rec}</div>`;
  };
  const hero = `<section class="box"><h2>${tr2(`${y} \u5E74\u5168\u5E74`, `Full year ${y}`, `${y}\u5E74\uFF08\u901A\u5E74\uFF09`, `${y}\uB144(\uC5F0\uAC04)`)}</h2><div class="duo">` + one2(tr2("\u4F86\u53F0\u65C5\u5BA2", "Visitors to Taiwan", "\u8A2A\u53F0\u5BA2", "\uB300\uB9CC \uBC29\uBB38\uAC1D"), "in", ti, pi, pre && pre[0]) + one2(tr2("\u570B\u4EBA\u51FA\u570B", "Outbound trips by Taiwanese", "\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD", "\uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790"), "out", to, po, pre && pre[1]) + `</div><p class="note">${tr2("\u89C0\u5149\u7F72\u6BCF\u5E74\u516C\u5E03\u4E00\u6B21\u5168\u5E74\u7D71\u8A08\u3002", "Published once a year by the Tourism Administration.", "\u4EA4\u901A\u90E8\u89B3\u5149\u7F72\u304C\u5E741\u56DE\u3001\u901A\u5E74\u306E\u7D71\u8A08\u3092\u767A\u8868\u3057\u307E\u3059\u3002", "\uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C\uAC00 1\uB144\uC5D0 \uD55C \uBC88 \uC5F0\uAC04 \uD1B5\uACC4\uB97C \uBC1C\uD45C\uD569\uB2C8\uB2E4.")}</p></section>`;
  let latest = "", airBox = "", barsBox = "", ytdBox = "";
  const months = Object.keys(seg).filter((p) => p.length === 7).sort();
  if (months.length) {
    const last = months[months.length - 1];
    const ly = parseInt(last.slice(0, 4), 10), lm = parseInt(last.slice(5), 10);
    const items = [
      [tr2("\u570B\u969B", "International", "\u56FD\u969B\u7DDA", "\uAD6D\uC81C\uC120"), "intl", "pax_intl"],
      [tr2("\u5169\u5CB8", "Mainland China", "\u4E2D\u56FD\u5927\u9678\u7DDA", "\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120"), "cross", "pax_cross"],
      [tr2("\u570B\u5167", "Domestic", "\u56FD\u5185\u7DDA", "\uAD6D\uB0B4\uC120"), "dom", "pax_dom"]
    ];
    const keys = ["pax", ...items.map((x) => x[2])];
    const block = (x, prev, vs) => {
      const d = sgn(x.pax, prev && prev.pax);
      const split = '<dl class="split">' + items.map(([k, c, f]) => `<div><dt><i style="background:var(--${c})"></i>${k}</dt><dd>${wan(x[f])}${prev ? "<small>" + sgn(x[f], prev[f]) + "</small>" : ""}</dd></div>`).join("") + "</dl>";
      return `<div class="big">${n3(x.pax)}<small>${tr2("\u4EBA\u6B21", "", "\u4EBA", "\uBA85")}</small></div><div class="yoy">${vs} ${d || tr2("\uFF08\u53BB\u5E74\u8CC7\u6599\u5C1A\u672A\u6536\u9304\uFF09", "(no data for last year yet)", "\uFF08\u524D\u5E74\u306E\u30C7\u30FC\u30BF\u306F\u672A\u53CE\u9332\uFF09", "(\uC804\uB144 \uB370\uC774\uD130\uB294 \uC544\uC9C1 \uC5C6\uC74C)")}</div>${split}`;
    };
    const prevMonth = (p) => seg[`${parseInt(p.slice(0, 4), 10) - 1}-${p.slice(5)}`];
    let pickM = months.filter((p) => prevMonth(p));
    if (!pickM.length) pickM = [last];
    const panes = pickM.map((p) => `<div data-mpane="${p}"${p === last ? "" : " hidden"}>${block(seg[p], prevMonth(p), tr2("\u6BD4\u53BB\u5E74\u540C\u6708", "vs same month last year", "\u524D\u5E74\u540C\u6708\u6BD4", "\uC804\uB144 \uB3D9\uC6D4 \uB300\uBE44"))}</div>`).join("");
    const opts = pickM.slice().reverse().map((p) => `<option value="${p}"${p === last ? " selected" : ""}>${ymFull(p)}</option>`).join("");
    latest = `<section class="box"><h2><select id="mpick" aria-label="${tr2("\u6708\u4EFD", "Month", "\u6708", "\uC6D4")}">${opts}</select>${tr2("\u30FB\u5168\u53F0\u6A5F\u5834\u65C5\u5BA2", " \xB7 airport passengers in Taiwan", "\u30FB\u53F0\u6E7E\u306E\u7A7A\u6E2F\u306E\u65C5\u5BA2\u6570", " \xB7 \uB300\uB9CC \uACF5\uD56D \uC5EC\uAC1D \uC218")}</h2>${panes}<p class="note">${tr2("\u542B\u5165\u5883\u3001\u51FA\u5883\u53CA\u904E\u5883\u65C5\u5BA2\uFF1B\u6C11\u822A\u5C40\u6BCF\u6708\u516C\u5E03\u3002", "Arrivals, departures and transit; published monthly by the Civil Aeronautics Administration.", "\u5230\u7740\u30FB\u51FA\u767A\u30FB\u4E57\u308A\u7D99\u304E\u306E\u65C5\u5BA2\u3092\u542B\u3080\u3002\u6C11\u7528\u822A\u7A7A\u5C40\u304C\u6BCE\u6708\u767A\u8868\u3002", "\uB3C4\uCC29\xB7\uCD9C\uBC1C\xB7\uD658\uC2B9 \uC5EC\uAC1D \uD3EC\uD568. \uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D\uC774 \uB9E4\uC6D4 \uBC1C\uD45C.")}</p></section>`;
    const ym = [];
    for (let i = 1; i <= lm; i++) ym.push(mk(ly, i));
    let ytd = null;
    if (ym.every((k) => k in seg)) {
      ytd = {};
      for (const k of keys) ytd[k] = ym.reduce((s, x) => s + seg[x][k], 0);
    }
    if (ytd) {
      ytdBox = `<section class="box"><h2>${tr2(`${ly} \u5E74 1\uFF5E${lm} \u6708\u7D2F\u8A08\u30FB\u5168\u53F0\u6A5F\u5834\u65C5\u5BA2`, `Year to date (Jan\u2013${MON6[lm - 1]} ${ly}): airport passengers`, `${ly}\u5E741\uFF5E${lm}\u6708\u306E\u7D2F\u8A08\u30FB\u53F0\u6E7E\u306E\u7A7A\u6E2F\u306E\u65C5\u5BA2\u6570`, `${ly}\uB144 1~${lm}\uC6D4 \uB204\uACC4 \xB7 \uB300\uB9CC \uACF5\uD56D \uC5EC\uAC1D \uC218`)}</h2>` + block(ytd, ytdPrev(seg, ly - 1, lm, keys), tr2("\u6BD4\u53BB\u5E74\u540C\u671F", "vs same period last year", "\u524D\u5E74\u540C\u671F\u6BD4", "\uC804\uB144 \uB3D9\uAE30 \uB300\uBE44")) + `<p class="note">${tr2("\u4ECA\u5E74\u5230\u6700\u65B0\u6708\u4EFD\u7684\u5408\u8A08\u3002", "Total from January to the latest month.", "1\u6708\u304B\u3089\u6700\u65B0\u6708\u307E\u3067\u306E\u5408\u8A08\u3002", "1\uC6D4\uBD80\uD130 \uCD5C\uC2E0 \uC6D4\uAE4C\uC9C0\uC758 \uD569\uACC4.")}</p></section>`;
    }
    airBox = `<section class="box"><h2>${tr2(`\u5404\u6A5F\u5834\u65C5\u5BA2\uFF08${ly} \u5E74 ${lm} \u6708\uFF09`, `Passengers by airport (${MON6[lm - 1]} ${ly})`, `\u7A7A\u6E2F\u5225\u306E\u65C5\u5BA2\u6570\uFF08${ly}\u5E74${lm}\u6708\uFF09`, `\uACF5\uD56D\uBCC4 \uC5EC\uAC1D \uC218(${ly}\uB144 ${lm}\uC6D4)`)}</h2><p class="note" style="margin:0 0 6px">${tr2("\u53F3\u908A\u662F\u6BD4\u53BB\u5E74\u540C\u6708", "Right: change vs. the same month last year", "\u53F3\u5074\u306F\u524D\u5E74\u540C\u6708\u6BD4", "\uC624\uB978\uCABD\uC740 \uC804\uB144 \uB3D9\uC6D4 \uB300\uBE44")}</p><ul class="hbars in">${airportList(airports, last)}</ul></section>`;
    const recent2 = months.slice(-24);
    barsBox = `<section class="box"><h2>${tr2("\u6BCF\u6708\u6A5F\u5834\u65C5\u5BA2", "Airport passengers per month", "\u7A7A\u6E2F\u306E\u6708\u5225\u65C5\u5BA2\u6570", "\uACF5\uD56D \uC6D4\uBCC4 \uC5EC\uAC1D \uC218")}</h2><p class="legend"><i class="sq" style="background:var(--intl)"></i>${tr2("\u570B\u969B", "International", "\u56FD\u969B\u7DDA", "\uAD6D\uC81C\uC120")}<i class="sq" style="background:var(--cross)"></i>${tr2("\u5169\u5CB8", "Mainland China", "\u4E2D\u56FD\u5927\u9678\u7DDA", "\uC911\uAD6D \uBCF8\uD1A0 \uB178\uC120")}<i class="sq" style="background:var(--dom)"></i>${tr2("\u570B\u5167", "Domestic", "\u56FD\u5185\u7DDA", "\uAD6D\uB0B4\uC120")}</p><p class="tip">${tr2("\u6ED1\u904E\u6216\u9EDE\u9577\u689D\u770B\u7576\u6708\u6578\u5B57", "Hover or tap a bar to see that month", "\u68D2\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u305D\u306E\u6708\u306E\u6570\u5024\u3092\u8868\u793A", "\uB9C9\uB300\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uD574\uB2F9 \uC6D4\uC758 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")}</p><svg class="chart bd" viewBox="0 0 ${W4} ${H3}" role="img" aria-label="${tr2("\u6BCF\u6708\u6A5F\u5834\u65C5\u5BA2\u4EBA\u6B21", "Airport passengers per month", "\u7A7A\u6E2F\u306E\u6708\u5225\u65C5\u5BA2\u6570", "\uACF5\uD56D \uC6D4\uBCC4 \uC5EC\uAC1D \uC218")}">${paxBars(seg, recent2)}</svg></section>`;
  }
  const yrs = [...totals.keys()].sort((a, b) => a - b).filter((yy) => yy >= 1990 && yy <= y);
  const T5 = (yy) => totals.get(yy);
  let tips = yrs.map((yy) => tr2(`${yy} \u5E74\uFF1A\u4F86\u53F0 ${n3(T5(yy)[0])}\u3001\u51FA\u570B ${n3(T5(yy)[1])}`, `${yy}: ${n3(T5(yy)[0])} visitors, ${n3(T5(yy)[1])} trips abroad`, `${yy}\u5E74\uFF1A\u8A2A\u53F0 ${n3(T5(yy)[0])}\u3001\u51FA\u56FD ${n3(T5(yy)[1])}`, `${yy}\uB144: \uBC29\uBB38 ${n3(T5(yy)[0])}, \uCD9C\uAD6D ${n3(T5(yy)[1])}`));
  const labels = yrs.map((yy, i) => [i, String(yy), yy]).filter(([i, , yy]) => yy % 10 === 0 && yy < yrs[yrs.length - 1] - 4 || i === yrs.length - 1).map(([i, t]) => [i, t]);
  const trend = box(
    tr2(`\u6B77\u5E74\u4F86\u53F0\u8207\u51FA\u570B\u4EBA\u6B21\uFF08${yrs[0]}\uFF5E${y}\uFF09`, `Visitors and trips abroad, ${yrs[0]}\u2013${y}`, `\u8A2A\u53F0\u5BA2\u6570\u3068\u51FA\u56FD\u8005\u6570\u306E\u63A8\u79FB\uFF08${yrs[0]}\uFF5E${y}\u5E74\uFF09`, `\uB300\uB9CC \uBC29\uBB38\uAC1D\uACFC \uCD9C\uAD6D\uC790 \uCD94\uC774(${yrs[0]}~${y}\uB144)`),
    `<p class="legend"><span class="k b"></span>${tr2("\u4F86\u53F0\u65C5\u5BA2", "Visitors to Taiwan", "\u8A2A\u53F0\u5BA2", "\uB300\uB9CC \uBC29\uBB38\uAC1D")}<span class="k d"></span>${tr2("\u570B\u4EBA\u51FA\u570B", "Outbound trips", "\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD", "\uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790")}</p>`,
    linesChart(yrs.length, [["b", yrs.map((yy) => T5(yy)[0])], ["d", yrs.map((yy) => T5(yy)[1])]], labels, tips, true),
    tr2("\u6B77\u5E74\u4F86\u53F0\u65C5\u5BA2\u8207\u570B\u4EBA\u51FA\u570B\u4EBA\u6B21\u6298\u7DDA\u5716", "Visitors to Taiwan and trips abroad by year", "\u8A2A\u53F0\u5BA2\u6570\u3068\u53F0\u6E7E\u4EBA\u306E\u51FA\u56FD\u8005\u6570\u306E\u63A8\u79FB\u306E\u6298\u308C\u7DDA\u30B0\u30E9\u30D5", "\uB300\uB9CC \uBC29\uBB38\uAC1D\uACFC \uB300\uB9CC\uC778 \uCD9C\uAD6D\uC790 \uC5F0\uB3C4\uBCC4 \uAEBE\uC740\uC120 \uADF8\uB798\uD504"),
    tr2("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u5E74\u6578\u5B57", "Hover or tap the chart to see each year", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u5E74\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC5F0\uB3C4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")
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
  const pick = `<div class="yearpick"><label for="ypick">${tr2("\u770B\u54EA\u4E00\u5E74\uFF1A", "Year:", "\u5E74\u3092\u9078\u629E\uFF1A", "\uC5F0\uB3C4:")}</label><select id="ypick">` + years.map((yy) => `<option value="${yy}"${yy === y ? " selected" : ""}>${yy}</option>`).join("") + `</select><span>${tr2("\u4E0B\u9762\u56DB\u5F35\u5716\u8DDF\u8457\u63DB\uFF1B\u53F3\u908A\u662F\u6BD4\u524D\u4E00\u5E74", "Applies to the four charts below. Right column: change vs. the previous year.", "\u4E0B\u306E4\u3064\u306E\u30B0\u30E9\u30D5\u304C\u5207\u308A\u66FF\u308F\u308A\u307E\u3059\u3002\u53F3\u5074\u306F\u524D\u5E74\u6BD4", "\uC544\uB798 4\uAC1C \uADF8\uB798\uD504\uAC00 \uBC14\uB01D\uB2C8\uB2E4. \uC624\uB978\uCABD\uC740 \uC804\uB144 \uB300\uBE44")}</span></div>`;
  const hbox = (title2, key, d, cls, limit, note = "") => `<section class="box"><h2>${title2}${tr2("\uFF08", " (", "\uFF08", " (")}<span class="j-year">${y}</span>${tr2("\uFF09", ")", "\uFF09", ")")}</h2><ul class="hbars ${cls}" data-set="${key}" data-n="${limit}">${barsHtml(d.get(y) || /* @__PURE__ */ new Map(), d.get(y - 1), names, limit)}</ul>` + (note ? `<p class="note">${note}</p>` : "") + "</section>";
  const blocks = [
    hbox(tr2("\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90", "Visitor origins", "\u8A2A\u53F0\u5BA2\u306E\u5C45\u4F4F\u56FD\u30FB\u5730\u57DF", "\uBC29\uBB38\uAC1D \uAC70\uC8FC \uAD6D\uAC00\xB7\uC9C0\uC5ED"), "in", ib, "in", 15, tr2("\u4F9D\u65C5\u5BA2\u5C45\u4F4F\u5730\u3002", "By country of residence.", "\u65C5\u5BA2\u306E\u5C45\u4F4F\u5730\u5225\u3002", "\uBC29\uBB38\uAC1D \uAC70\uC8FC\uC9C0\uBCC4.")),
    hbox(tr2("\u51FA\u570B\u76EE\u7684\u5730", "Destinations abroad", "\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148", "\uB300\uB9CC\uC778 \uCD9C\uAD6D \uBAA9\uC801\uC9C0"), "out", ob, "out", 15, tr2("\u4F9D\u51FA\u570B\u5F8C\u7B2C\u4E00\u7AD9\u62B5\u9054\u7684\u5730\u65B9\u3002", "By first destination after leaving Taiwan.", "\u51FA\u56FD\u5F8C\u306B\u6700\u521D\u306B\u5230\u7740\u3057\u305F\u56FD\u30FB\u5730\u57DF\u5225\u3002", "\uCD9C\uAD6D \uD6C4 \uCC98\uC74C \uB3C4\uCC29\uD55C \uAD6D\uAC00\xB7\uC9C0\uC5ED\uBCC4.")),
    hbox(tr2("\u4F86\u53F0\u76EE\u7684", "Purpose of visit", "\u8A2A\u53F0\u76EE\u7684", "\uBC29\uBB38 \uBAA9\uC801"), "purpose", purpose, "in", 8),
    hbox(tr2("\u5165\u5883\u5730\u9EDE", "Ports of entry", "\u5165\u56FD\u5730\u70B9", "\uC785\uAD6D \uC9C0\uC810"), "port", port, "in", 6)
  ];
  const top = [...ib.get(y) || /* @__PURE__ */ new Map()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const ys = [];
  for (let yy = y - 10; yy <= y; yy++) if (ib.has(yy)) ys.push(yy);
  const series = top.map(([p], i) => [`c${i}`, ys.map((yy) => ib.get(yy).get(p) ?? null)]);
  tips = ys.map((yy) => tr2(`${yy} \u5E74\uFF1A`, `${yy}: `, `${yy}\u5E74\uFF1A`, `${yy}\uB144: `) + top.map(([p]) => `${names.get(p)} ${n3(ib.get(yy).get(p) ?? 0)}`).join(tr2("\u3001", ", ", "\u3001", ", ")));
  const style = TOP5.map((c, i) => `.bd .line.c${i} { stroke:${c}; }`).join("");
  const legend = '<p class="legend">' + top.map(([p], i) => `<span class="sw" style="border-color:${TOP5[i]}"></span>${names.get(p)}`).join("") + "</p>";
  blocks.push(box(
    tr2(`\u524D\u4E94\u5927\u4F86\u6E90\u5730\uFF1A\u8FD1 ${ys.length} \u5E74`, `Top five source markets, last ${ys.length} years`, `\u8A2A\u53F0\u5BA2\u306E\u4E0A\u4F4D5\u304B\u56FD\u30FB\u5730\u57DF\uFF1A\u76F4\u8FD1${ys.length}\u5E74`, `\uB300\uB9CC \uBC29\uBB38\uAC1D \uC0C1\uC704 5\uAC1C \uAD6D\uAC00\xB7\uC9C0\uC5ED: \uCD5C\uADFC ${ys.length}\uB144`),
    legend,
    linesChart(ys.length, series, ys.map((yy, i) => [i, String(yy)]).filter(([i]) => i % 2 === 0 || i === ys.length - 1), tips, true),
    tr2("\u524D\u4E94\u5927\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90\u5730\u6B77\u5E74\u4EBA\u6B21", "Visitors from the top five markets by year", "\u8A2A\u53F0\u5BA2\u306E\u4E0A\u4F4D5\u304B\u56FD\u30FB\u5730\u57DF\u306E\u63A8\u79FB", "\uB300\uB9CC \uBC29\uBB38\uAC1D \uC0C1\uC704 5\uAC1C \uAD6D\uAC00\xB7\uC9C0\uC5ED \uCD94\uC774"),
    tr2("\u6ED1\u904E\u6216\u9EDE\u5716\u770B\u6BCF\u5E74\u6578\u5B57", "Hover or tap the chart to see each year", "\u30B0\u30E9\u30D5\u306B\u30AB\u30FC\u30BD\u30EB\u3092\u5408\u308F\u305B\u308B\u304B\u30BF\u30C3\u30D7\u3059\u308B\u3068\u3001\u5404\u5E74\u306E\u6570\u5024\u3092\u8868\u793A", "\uADF8\uB798\uD504\uC5D0 \uB9C8\uC6B0\uC2A4\uB97C \uC62C\uB9AC\uAC70\uB098 \uD0ED\uD558\uBA74 \uC5F0\uB3C4\uBCC4 \uC218\uCE58\uB97C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4")
  ));
  const yearsAll = [...ib.keys()].filter((yy) => ob.has(yy)).sort((a, b) => a - b);
  const iso2 = /* @__PURE__ */ new Map(), dot = /* @__PURE__ */ new Map();
  for (const yy of yearsAll) for (const p of [...ib.get(yy).keys(), ...ob.get(yy).keys()]) {
    const zh = splitName(p)[0];
    if (zh in PLACE_ISO) iso2.set(p, PLACE_ISO[zh]);
    if (zh in SMALL_XY) dot.set(p, SMALL_XY[zh]);
  }
  const bins = [
    tr2("100 \u842C\u4EE5\u4E0A", "1M+", "100\u4E07\u4EE5\u4E0A", "100\uB9CC \uC774\uC0C1"),
    tr2("30\uFF5E100 \u842C", "300k\u20131M", "30\uFF5E100\u4E07", "30\uB9CC~100\uB9CC"),
    tr2("10\uFF5E30 \u842C", "100k\u2013300k", "10\uFF5E30\u4E07", "10\uB9CC~30\uB9CC"),
    tr2("3\uFF5E10 \u842C", "30k\u2013100k", "3\uFF5E10\u4E07", "3\uB9CC~10\uB9CC"),
    tr2("1\uFF5E3 \u842C", "10k\u201330k", "1\uFF5E3\u4E07", "1\uB9CC~3\uB9CC"),
    tr2("1 \u842C\u4EE5\u4E0B", "under 10k", "1\u4E07\u672A\u6E80", "1\uB9CC \uBBF8\uB9CC")
  ];
  const palIn = ["#1f3f66", "#2f5b8f", "#4e79a7", "#7fa3c8", "#aec7e0", "#d6e3f0"];
  const tmap = `<section class="box" id="tmap"><h2>${tr2("\u4E16\u754C\u5730\u5716\uFF1A\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90\u8207\u51FA\u570B\u76EE\u7684\u5730", "World map: visitor origins and destinations abroad", "\u4E16\u754C\u5730\u56F3\uFF1A\u8A2A\u53F0\u5BA2\u306E\u5C45\u4F4F\u56FD\u3068\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148", "\uC138\uACC4 \uC9C0\uB3C4: \uB300\uB9CC \uBC29\uBB38\uAC1D \uAC70\uC8FC\uAD6D\uACFC \uB300\uB9CC\uC778 \uCD9C\uAD6D \uBAA9\uC801\uC9C0")}</h2>` + segButtons('data-tmdir aria-label="' + tr2("\u65B9\u5411", "Direction", "\u65B9\u5411", "\uBC29\uD5A5") + '"', [["in", tr2("\u4F86\u53F0\u65C5\u5BA2\u4F86\u6E90", "Visitor origins", "\u8A2A\u53F0\u5BA2\u306E\u5C45\u4F4F\u56FD", "\uBC29\uBB38\uAC1D \uAC70\uC8FC\uAD6D")], ["out", tr2("\u51FA\u570B\u76EE\u7684\u5730", "Destinations abroad", "\u53F0\u6E7E\u304B\u3089\u306E\u6E21\u822A\u5148", "\uCD9C\uAD6D \uBAA9\uC801\uC9C0")]], "in") + segButtons('data-wmview aria-label="' + tr2("\u5730\u5716\u7BC4\u570D", "Map view", "\u5730\u56F3\u306E\u7BC4\u56F2", "\uC9C0\uB3C4 \uBC94\uC704") + '"', [["asia", tr2("\u4E9E\u6D32", "Asia", "\u30A2\u30B8\u30A2", "\uC544\uC2DC\uC544")], ["world", tr2("\u5168\u7403", "World", "\u4E16\u754C", "\uC138\uACC4")]], "asia") + worldSvg(world, "tm-map", tr2("\u5404\u570B\u65C5\u5BA2\u4EBA\u6578\u4E16\u754C\u5730\u5716", "World map of travellers by country", "\u56FD\u5225\u65C5\u5BA2\u6570\u306E\u4E16\u754C\u5730\u56F3", "\uAD6D\uAC00\uBCC4 \uC5EC\uD589\uAC1D \uC218 \uC138\uACC4 \uC9C0\uB3C4"), "", '<div class="tm-year" id="tm-year"></div>') + `<div class="play"><button type="button" id="tm-play">${tr2("\u25B6 \u64AD\u653E", "\u25B6 Play", "\u25B6 \u518D\u751F", "\u25B6 \uC7AC\uC0DD")}</button><input type="range" id="tm-slider" min="${yearsAll[0]}" max="${yearsAll[yearsAll.length - 1]}" step="1" value="${y}" aria-label="${tr2("\u5E74\u4EFD", "Year", "\u5E74", "\uC5F0\uB3C4")}"></div><div class="wmleg"><span>` + tr2("\u4EBA\u6B21\uFF1A", "Travellers:", "\u4EBA\u6570\uFF1A", "\uC778\uC6D0:") + "</span>" + bins.map((t, i) => `<span><i class="tm-sw" data-i="${i}" style="background:${palIn[i]}"></i>${t}</span>`).join("") + `</div><div class="wminfo" id="tm-info" aria-live="polite"></div><p class="note">${tr2("\u89C0\u5149\u7F72\u6BCF\u5E74\u7D71\u8A08\uFF1A\u4F86\u53F0\u4F9D\u5C45\u4F4F\u5730\uFF0C\u51FA\u570B\u4F9D\u7B2C\u4E00\u7AD9\u62B5\u9054\u5730\u3002\u7070\u8272\u662F\u6C92\u6709\u55AE\u7368\u7D71\u8A08\u7684\u570B\u5BB6\uFF1B\u9999\u6E2F\u3001\u6FB3\u9580\u7B49\u5C0F\u5730\u65B9\u756B\u6210\u5713\u9EDE\u3002", "Tourism Administration yearly figures: visitors by country of residence, trips abroad by first destination. Grey countries are not counted separately; small places such as Hong Kong and Macau are shown as dots.", "\u4EA4\u901A\u90E8\u89B3\u5149\u7F72\u306E\u5E74\u9593\u7D71\u8A08\uFF1A\u8A2A\u53F0\u5BA2\u306F\u5C45\u4F4F\u5730\u5225\u3001\u51FA\u56FD\u8005\u306F\u6700\u521D\u306E\u5230\u7740\u5730\u5225\u3002\u7070\u8272\u306F\u500B\u5225\u306B\u96C6\u8A08\u3055\u308C\u3066\u3044\u306A\u3044\u56FD\u3067\u3059\u3002\u9999\u6E2F\u30FB\u30DE\u30AB\u30AA\u306A\u3069\u5C0F\u3055\u306A\u5730\u57DF\u306F\u5186\u3067\u8868\u793A\u3057\u3066\u3044\u307E\u3059\u3002", "\uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C \uC5F0\uAC04 \uD1B5\uACC4: \uBC29\uBB38\uAC1D\uC740 \uAC70\uC8FC\uC9C0\uBCC4, \uCD9C\uAD6D\uC790\uB294 \uCCAB \uB3C4\uCC29\uC9C0\uBCC4. \uD68C\uC0C9\uC740 \uB530\uB85C \uC9D1\uACC4\uB418\uC9C0 \uC54A\uC740 \uB098\uB77C\uC785\uB2C8\uB2E4. \uD64D\uCF69\xB7\uB9C8\uCE74\uC624\uCC98\uB7FC \uC791\uC740 \uC9C0\uC5ED\uC740 \uC6D0\uC73C\uB85C \uD45C\uC2DC\uD588\uC2B5\uB2C8\uB2E4.")}</p></section>`;
  const tot = new Map(yearsAll.filter((yy) => totals.has(yy)).map((yy) => [yy, totals.get(yy)]));
  const json2 = `{"names":${pj(names)},"in":${pj(ib)},"out":${pj(ob)},"purpose":${pj(purpose)},"port":${pj(port)},"iso":${pj(iso2)},"dot":{${[...dot].map(([k, v]) => j(k) + ":" + v).join(",")}},"years":${j(yearsAll)},"tot":${pj(tot)}}`;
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
  return { title, desc, url: `${SITE3}/${PREFIX4[S.LANG]}tourism/`, style, wrap, json: json2 };
}

// src/prerender.js
var LANGS = [["zh", ""], ["en", "en/"], ["ja", "jp/"], ["ko", "kr/"]];
var STATE4 = "state/render.json";
var BATCH = 12;
var pageKey = (path) => "pages/" + path + "index.html";
var shellKey = (path) => "shell/" + path + (path === "" || path.endsWith("/") ? "index.html" : "");
var SHELL_VER = "shell/_version";
async function shell(path, env) {
  const o = env && await env.SITE.get(shellKey(path));
  if (o) return new Response(o.body, { headers: { "content-type": "text/html; charset=utf-8" } });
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
async function save2(env, path, res) {
  const html = (await res.text()).replace(/<script src="\/data\/[a-z]+\/live\.js" defer><\/script>/g, "");
  if (html.length < 2e3 || !html.includes("</html>")) throw new Error("\u756B\u51FA\u4F86\u7684\u9801\u9762\u4E0D\u5B8C\u6574 " + path);
  await env.SITE.put(pageKey(path), html, { httpMetadata: { contentType: "text/html; charset=utf-8" } });
}
function reader(env, read2) {
  const memo2 = /* @__PURE__ */ new Map(), ver = /* @__PURE__ */ new Map();
  return {
    text: (k) => {
      if (!memo2.has(k)) memo2.set(k, read2(k));
      return memo2.get(k);
    },
    // 資料版本：R2 檔案的 etag；R2 沒有（還在用 Pages 的舊檔）就是 "p"
    ver: (k) => {
      if (!ver.has(k)) ver.set(k, env.SITE.head(k).then((o) => o ? o.etag : "p"));
      return ver.get(k);
    }
  };
}
var RES_SRC = ["data/latest.json", "data/history.csv", "data/reservoir_info.json", "data/alert.json"];
var HOUSING_SRC = ["state/housing/out/data.json", "state/housing/live"];
var FL_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", "data/flights/loadfactor.csv", "data/flights/routes/ytd.json", "data/flights/source.json"];
var TV_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", ...["inbound", "outbound", "totals", "purpose", "ports"].map((f) => `data/travel/${f}.csv`)];
async function jobs(R3) {
  const out = [];
  for (const [lang, pre] of LANGS) out.push({ key: "home:" + lang, paths: [pre], src: [...RES_SRC.slice(0, 2), ...HOUSING_SRC], run: (env) => home(env, R3, lang, pre) });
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
  for (const j2 of out) j2.src = [...j2.src, SHELL_VER];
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
  const [lat, hist] = await Promise.all(["data/latest.json", "data/history.csv"].map(R3.text));
  const r = lat && hist ? reservoirData(lat, hist) : null;
  if (!r) throw new Error("\u9996\u9801\u8CC7\u6599\u4E0D\u9F4A");
  const o = rows2(lang, r, null);
  const rw = new HTMLRewriter();
  for (const [k, href] of [["reservoir", "reservoir/"]]) {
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
  if (await env.SITE.head("state/housing/live")) {
    const hd = await env.SITE.get("state/housing/out/data.json");
    const x = hd ? housingRow(lang, await hd.json()) : null, row = 'a.row[href="housing/"] ';
    if (x) rw.on(row + ".fig .num", { element(e) {
      e.setInnerContent(x.num, H4);
    } }).on(row + ".fig .chg", { element(e) {
      e.remove();
    } }).on(row + ".fig", { element(e) {
      if (x.chg) e.append(x.chg, H4);
    } }).on(row + ".viz svg.chart", { element(e) {
      e.replace(x.chart, H4);
    } }).on(row + ".viz span.ql", { element(e) {
      e.replace(x.labels, H4);
    } }).on(row + ".when", { element(e) {
      e.setInnerContent(x.when);
    } });
  }
  await save2(env, pre, rw.transform(await shell(pre, env)));
}
async function reservoirs(env, R3, lang, pre, ids) {
  const [lat, hist, info, al] = await Promise.all(RES_SRC.map(R3.text));
  const d = load(lat, hist, info);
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
    const o = page(r, d.info[id], h, alert, ctx.byRegion[r.region], ctx.updated, lang);
    const path = `${pre}reservoir/${id}/`;
    const rw = new HTMLRewriter().on("div.wrap", { element(e) {
      e.setInnerContent(o.body, H4);
    } });
    await save2(env, path, swap(rw, { title: o.title, desc: o.desc, wrap: null }, null).transform(await shell(path, env)));
  }
}
function histRows(head2, ls, id) {
  const out = [];
  for (const row of readCSV([head2, ...ls].join("\n"))) {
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
  const name3 = slug ? Object.keys(SLUGS).find((c) => SLUGS[c] === slug) : "\u5168\u53F0";
  const { data, pop } = load2(csv);
  if (!data[name3]) return;
  const shapes = JSON.parse(await R3.text("reservoir/taiwan-map.json"));
  setLang(lang);
  const o = page2(shapes, data, pop, name3, slug);
  const path = `${pre}births/${slug ? slug + "/" : ""}`;
  await save2(env, path, swap(new HTMLRewriter(), o, "bd-data").transform(await shell(path, env)));
}
async function flightFiles(R3, withRoutes) {
  const [segments, airports, loadfactor, ytd] = await Promise.all(["segments.csv", "airports.csv", "loadfactor.csv", "routes/ytd.json"].map((f) => R3.text("data/flights/" + f)));
  const files = { "segments.csv": segments, "airports.csv": airports, "loadfactor.csv": loadfactor, "ytd.json": ytd, routes: {} };
  if (withRoutes) {
    const d0 = load3(files);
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
  setLang2(lang);
  const o = page3(parseWorld(await R3.text("data/world-map.json")), load3(files));
  const path = pre + "flights/";
  await save2(env, path, swap(new HTMLRewriter(), o, "rt-data").transform(await shell(path, env)));
}
async function tourism(env, R3, lang, pre) {
  const ff = await flightFiles(R3, false);
  const tf = {};
  for (const f of ["inbound", "outbound", "totals", "purpose", "ports"]) tf[f + ".csv"] = await R3.text(`data/travel/${f}.csv`);
  setLang2(lang);
  const o = page4(parseWorld(await R3.text("data/world-map.json")), load4(tf), load3(ff));
  const path = pre + "tourism/";
  await save2(env, path, swap(new HTMLRewriter(), o, "tv-data").transform(await shell(path, env)));
}

// src/housing_probe.js
var TARGETS = [
  ["plvr", "https://plvr.land.moi.gov.tw/DownloadSeason?season=115S3&fileName=c_lvr_land_b.csv"],
  // 基隆預售屋，最小的檔
  ["pip", "https://pip.moi.gov.tw/Publicize/Info/E3030"],
  ["mof", "https://www.mof.gov.tw/"],
  ["mofsvc", "https://service.mof.gov.tw/robots.txt"],
  ["plvrzip", "https://plvr.land.moi.gov.tw/Download?type=zip&PayType=saleremark&fileName=lvr_buildcasecsv.zip"],
  // 預售屋建案備查（只讀前 8 KB）
  // 不動產資訊平台擋掉時的官方替代來源：內政統計查詢網（建物登記逐月）、中央銀行（房貸、建築貸款餘額）
  ["statis", "https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=c0510302&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldlst=11&codspc0=0,2,3,2,6,1,9,1,12,1,15,16,&codspc1=0,14,&ym=11501&ymt=11502"],
  ["cbc", "https://www.cbc.gov.tw/tw/cp-526-1078-7BD41-1.html"]
];
var KEY2 = "data/status/housing_probe.json";
async function one(url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(2e4), redirect: "manual" });
    let bytes = 0, head2 = "";
    if (r.body) {
      const rd = r.body.getReader();
      const dec = new TextDecoder();
      while (bytes < 8192) {
        const { done, value } = await rd.read();
        if (done) break;
        if (bytes < 200) head2 += dec.decode(value.slice(0, 200 - bytes), { stream: true });
        bytes += value.byteLength;
      }
      rd.cancel().catch(() => {
      });
    }
    return { status: r.status, ms: Date.now() - t0, ct: (r.headers.get("content-type") || "").slice(0, 60), bytes, head: head2.replace(/\s+/g, " ").slice(0, 120) };
  } catch (e) {
    return { error: String(e).slice(0, 120), ms: Date.now() - t0 };
  }
}
async function where() {
  try {
    const t = await (await fetch("https://www.cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(5e3) })).text();
    const g = (k) => (new RegExp("^" + k + "=(.*)$", "m").exec(t) || [])[1] || "?";
    return { colo: g("colo"), loc: g("loc") };
  } catch {
    return { colo: "?", loc: "?" };
  }
}
async function housingProbe(env, via) {
  const [w, ...res] = await Promise.all([where(), ...TARGETS.map(([, u]) => one(u))]);
  const run2 = { t: (/* @__PURE__ */ new Date()).toISOString(), via, ...w, r: Object.fromEntries(TARGETS.map(([k], i) => [k, res[i]])) };
  const o = await env.SITE.get(KEY2);
  const st = o ? await o.json() : { runs: [] };
  st.runs = [run2, ...st.runs || []].slice(0, 72);
  await env.SITE.put(KEY2, JSON.stringify(st), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
  return run2;
}

// src/housing_grab.js
var HOUSING_HOSTS = /* @__PURE__ */ new Set([
  "plvr.land.moi.gov.tw",
  // 內政部實價登錄
  "statis.moi.gov.tw",
  // 內政統計查詢網
  "opdadm.moi.gov.tw",
  // 內政部開放資料下載
  "www.mof.gov.tw",
  // 財政部新聞稿
  "service.mof.gov.tw",
  // 財政部新聞稿附件
  "www.cbc.gov.tw",
  // 中央銀行
  "pip.moi.gov.tw"
  // 內政部不動產資訊平台（目前擋外部主機）
]);
var RAW = "raw/housing/";
async function grab(env, url, key, maxBytes = 4e7) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOUSING_HOSTS.has(u.hostname)) throw new Error("\u4E0D\u5728\u5141\u8A31\u7684\u7DB2\u7AD9\u6E05\u55AE\uFF1A" + u.hostname);
  if (!/^[a-z0-9_.\/-]+$/i.test(key) || key.includes("..")) throw new Error("bad key");
  const t0 = Date.now();
  let r, at = url;
  for (let hop = 0; ; hop++) {
    r = await fetch(at, { signal: AbortSignal.timeout(9e4), redirect: "manual" });
    const loc = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (!loc) break;
    const nx = new URL(loc, at);
    if (hop >= 3 || nx.protocol !== "https:" || !HOUSING_HOSTS.has(nx.hostname)) throw new Error("\u8F49\u5740\u5230\u4E0D\u5141\u8A31\u7684\u5730\u65B9\uFF1A" + nx.hostname);
    await r.body?.cancel();
    at = nx.href;
  }
  const ct = r.headers.get("content-type") || "";
  const buf = await r.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new Error("\u6A94\u6848\u592A\u5927\uFF1A" + buf.byteLength);
  const head2 = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(300, buf.byteLength)));
  const rejected = /Request Rejected/.test(head2);
  const obj2 = r.ok && !rejected ? await env.SITE.put(RAW + key, buf, { customMetadata: { url, ct, at: (/* @__PURE__ */ new Date()).toISOString() } }) : null;
  return { key, status: r.status, ok: r.ok && !rejected, rejected, ct: ct.slice(0, 60), bytes: buf.byteLength, ms: Date.now() - t0, etag: obj2 ? obj2.etag : void 0, head: rejected || !r.ok ? head2.slice(0, 200) : void 0 };
}

// src/housing_plvr.js
var CO = { a: "\u81FA\u5317\u5E02", b: "\u81FA\u4E2D\u5E02", c: "\u57FA\u9686\u5E02", d: "\u81FA\u5357\u5E02", e: "\u9AD8\u96C4\u5E02", f: "\u65B0\u5317\u5E02", g: "\u5B9C\u862D\u7E23", h: "\u6843\u5712\u5E02", i: "\u5609\u7FA9\u5E02", j: "\u65B0\u7AF9\u7E23", k: "\u82D7\u6817\u7E23", m: "\u5357\u6295\u7E23", n: "\u5F70\u5316\u7E23", o: "\u65B0\u7AF9\u5E02", p: "\u96F2\u6797\u7E23", q: "\u5609\u7FA9\u7E23", t: "\u5C4F\u6771\u7E23", u: "\u82B1\u84EE\u7E23", v: "\u81FA\u6771\u7E23", w: "\u91D1\u9580\u7E23", x: "\u6F8E\u6E56\u7E23", z: "\u9023\u6C5F\u7E23" };
var EXCL = /親友|員工|特殊關係|瑕疵|急買急賣|債權|二親等|共有人|政府機關|法拍|含增建|頂樓加蓋/;
var RES = /住宅|華廈|公寓|透天|套房/;
var COLS = { tg: "\u4EA4\u6613\u6A19\u7684", ty: "\u5EFA\u7269\u578B\u614B", use: "\u4E3B\u8981\u7528\u9014", area: "\u5EFA\u7269\u79FB\u8F49\u7E3D\u9762\u7A4D\u5E73\u65B9\u516C\u5C3A", tp: "\u7E3D\u50F9\u5143", pa: "\u8ECA\u4F4D\u79FB\u8F49\u7E3D\u9762\u7A4D\u5E73\u65B9\u516C\u5C3A", pp: "\u8ECA\u4F4D\u7E3D\u50F9\u5143", note: "\u5099\u8A3B", cx: "\u89E3\u7D04\u60C5\u5F62" };
function newPart() {
  return { line: 0, I: null, n: 0, sum: 0, h: {}, cancel: 0 };
}
function cells2(line) {
  if (!line.includes('"')) return line.split(",");
  const out = [];
  let f = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(f);
      f = "";
    } else f += c;
  }
  out.push(f);
  return out;
}
function feed(P, text, kind) {
  const lines = text.split("\n");
  for (let raw of lines) {
    const ln = P.line++;
    if (raw.endsWith("\r")) raw = raw.slice(0, -1);
    if (ln === 0) {
      const h = cells2(raw);
      P.I = Object.fromEntries(Object.entries(COLS).map(([k, v]) => [k, h.indexOf(v)]));
      continue;
    }
    if (ln === 1) continue;
    if (raw.length < 9 || !raw.includes("\u5EFA\u7269")) continue;
    const r = cells2(raw);
    if (r.length < 10) continue;
    const I = P.I;
    if (!/建物/.test(r[I.tg] || "")) continue;
    if (!/住/.test(r[I.use] || "") && !RES.test(r[I.ty] || "")) continue;
    if (kind === "b" && I.cx >= 0 && (r[I.cx] || "").trim()) P.cancel++;
    if (EXCL.test(r[I.note] || "")) continue;
    const area = (+r[I.area] || 0) - (+r[I.pa] || 0), price = (+r[I.tp] || 0) - (+r[I.pp] || 0);
    P.n++;
    P.sum += +r[I.tp] || 0;
    if (area > 5 && price > 0) {
      const u = price / (area / 3.30579) / 1e4;
      if (u > 1 && u < 400) {
        const k = Math.round(u * 100);
        P.h[k] = (P.h[k] || 0) + 1;
      }
    }
  }
}
function flatHist(h) {
  const ks = Object.keys(h).map(Number).sort((x, y) => x - y), out = [];
  for (const k of ks) out.push(k, h[k]);
  return out;
}
function median(hists) {
  const cnt = new Uint32Array(40001);
  let tot = 0;
  for (const h of hists) {
    if (Array.isArray(h)) for (let i = 0; i < h.length; i += 2) {
      cnt[h[i]] += h[i + 1];
      tot += h[i + 1];
    }
    else for (const k in h) {
      const c = h[k];
      cnt[+k] += c;
      tot += c;
    }
  }
  if (!tot) return null;
  const m = tot >> 1, want = tot % 2 ? [m] : [m - 1, m], got = [];
  let s = 0;
  for (let k = 0; k < cnt.length && got.length < want.length; k++) {
    if (!cnt[k]) continue;
    s += cnt[k];
    while (got.length < want.length && want[got.length] < s) got.push(k / 100);
  }
  const v = got.length === 1 ? got[0] : (got[0] + got[1]) / 2;
  return +v.toFixed(1);
}

// src/housing_bc.js
function zipList(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 101010256) e--;
  if (e < 0) throw new Error("zip: \u627E\u4E0D\u5230\u76EE\u9304");
  let p = dv.getUint32(e + 16, true);
  const n4 = dv.getUint16(e + 10, true), td = new TextDecoder(), out = [];
  for (let i = 0; i < n4; i++) {
    if (dv.getUint32(p, true) !== 33639248) throw new Error("zip: \u76EE\u9304\u683C\u5F0F\u4E0D\u5C0D");
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name3 = td.decode(u.subarray(p + 46, p + 46 + nl));
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    out.push({ name: name3, method, start, csize, usize });
    p += 46 + nl + xl + cl;
  }
  return out;
}
async function unzipText(buf, e) {
  const src = new Uint8Array(buf, e.start, e.csize);
  if (e.method === 0) return new TextDecoder().decode(src);
  if (e.method !== 8) throw new Error("zip: \u4E0D\u652F\u63F4\u7684\u58D3\u7E2E\u65B9\u5F0F " + e.method);
  const ds = new Blob([src]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(ds).text();
}
function bcCount(text) {
  const out = {}, seen = /* @__PURE__ */ new Set();
  const lines = text.split("\n");
  for (let i = 2; i < lines.length; i++) {
    let line = lines[i];
    if (line.endsWith("\r")) line = line.slice(0, -1);
    if (!line) continue;
    const r = line.split(",");
    if (r.length < 6) continue;
    const id = r[r.length - 1] || line;
    if (seen.has(id)) continue;
    seen.add(id);
    let d = null;
    for (let j2 = 5; j2 < r.length; j2++) if (/^1\d{6}$/.test(r[j2])) {
      d = r[j2];
      break;
    }
    if (!d) continue;
    const ym = +d.slice(0, 3) + 1911 + "-" + d.slice(3, 5);
    out[ym] = (out[ym] || 0) + (parseInt(r[4], 10) || 0);
  }
  return out;
}
var bcEntries = (list) => list.filter((e) => /^[a-z]_lvr_buildcase\.csv$/.test(e.name) && CO[e.name[0]]);
var addM = (ym, k) => {
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1));
  return d.toISOString().slice(0, 7);
};
function bcBuild(byCounty, counties) {
  let last = null;
  for (const m of Object.values(byCounty)) for (const ym in m) if (!last || ym > last) last = ym;
  if (!last) throw new Error("\u9810\u552E\u5099\u67E5\uFF1A\u6C92\u6709\u4EFB\u4F55\u6708\u4EFD");
  const bcTo = addM(last, -1), bcFrom = addM(bcTo, -5), first2 = addM(bcFrom, -12);
  const months = [];
  for (let ym = first2; ym <= last; ym = addM(ym, 1)) months.push(ym);
  const bcM = {}, nat = months.map(() => 0);
  for (const c of counties) {
    const m = byCounty[c] || {};
    bcM[c] = months.map((ym, i) => {
      const v = m[ym] || 0;
      nat[i] += v;
      return v;
    });
  }
  bcM["\u5168\u570B"] = nat;
  return { bcMonths: months, bcM, bcFrom, bcTo };
}

// src/housing_statis.js
var REG = { "4.1.1": ["\u6240\u6709\u6B0A\u7B2C\u4E00\u6B21\u767B\u8A18"], "4.1.3": ["\u8CB7\u8CE3"], "4.1.7": ["\u7E7C\u627F"], "4.1.9": ["\u8D08\u8207", "\u592B\u59BB\u8D08\u8207"] };
var ITEM = Object.fromEntries(Object.entries(REG).flatMap(([k, v]) => v.map((x) => [x, k])));
function statisURL(q) {
  const y = +q.slice(0, 4) - 1911, m1 = (+q.slice(-1) - 1) * 3 + 1;
  const ym = (m) => y + String(m).padStart(2, "0");
  return "https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=c0510302&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldlst=11&codspc0=0,2,3,2,6,1,9,1,12,1,15,16,&codspc1=0,14,&ym=" + ym(m1) + "&ymt=" + ym(m1 + 2);
}
function statisParse(text) {
  const months = /* @__PURE__ */ new Set(), v = {};
  for (const line of text.replace(/^﻿/, "").split("\n")) {
    const m = /^"(\d+)年\s*(\d+)月\/\s*([^/]+?)\/\s*([^"]+?)",([^,]*)/.exec(line);
    if (!m) continue;
    const k = ITEM[m[4]];
    months.add(+m[1] + 1911 + "-" + m[2].padStart(2, "0"));
    if (!k) continue;
    const c = m[3] === "\u5340\u57DF\u5225\u7E3D\u8A08" ? "\u5168\u570B" : m[3];
    const n4 = m[5].trim() === "-" ? 0 : +m[5];
    if (!Number.isFinite(n4)) throw new Error("\u5167\u653F\u7D71\u8A08\uFF1A\u6578\u5B57\u770B\u4E0D\u61C2 " + line.slice(0, 80));
    const o = v[c] ||= { "4.1.1": 0, "4.1.3": 0, "4.1.7": 0, "4.1.9": 0 };
    o[k] += n4;
  }
  return { months, v };
}

// src/housing_mof.js
var MOF_LIST = "https://www.mof.gov.tw/multiplehtml/384fb3077bb349ea973e7fc6f13b6974?categoryCode=STAT";
function mofList(html) {
  const out = [];
  const re = /href="(\/singlehtml\/384fb3077bb349ea973e7fc6f13b6974\?cntId=[0-9a-f]+)"[^>]*title='(\d+)年(\d+)月(?:全國)?賦稅收入初步統計'/g;
  for (let m; m = re.exec(html); ) out.push({ ym: +m[2] + 1911 + "-" + m[3].padStart(2, "0"), url: "https://www.mof.gov.tw" + m[1] });
  return out.sort((a, b) => a.ym < b.ym ? 1 : -1);
}
function mofRelease(html, ym) {
  const r = String(+ym.slice(0, 4) - 1911) + ym.slice(5);
  const find = (id) => {
    const m = new RegExp('href="(https://service\\.mof\\.gov\\.tw/public/Data/statistic/news/[^"/]+/' + id + "_" + r + '\\.ods)\\s*"').exec(html);
    if (!m) throw new Error("\u8CA1\u653F\u90E8\uFF1A\u65B0\u805E\u7A3F\u9801\u627E\u4E0D\u5230 " + id + "_" + r + ".ods");
    return m[1];
  };
  return { hl: find("61201"), deed: find("6820") };
}
async function odsRows(buf) {
  const e = zipEntry(buf, "content.xml");
  const src = new Uint8Array(buf, e.start, e.csize);
  let txt;
  if (e.method === 0) txt = new TextDecoder().decode(src);
  else txt = await new Response(new Blob([src]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  return scan(txt).items.filter((x) => Array.isArray(x));
}
var name = (s) => s.replace(/[\s　]/g, "");
var num3 = (s) => s === void 0 || s === "" || !Number.isFinite(+s) ? null : +s;
function hlParse(rows3, counties) {
  const hr = rows3.find((r) => r.some((x) => name(x) === "\u500B\u4EBA"));
  if (!hr) throw new Error("\u8CA1\u653F\u90E8 61201\uFF1A\u627E\u4E0D\u5230\u300C\u500B\u4EBA\u300D\u6B04");
  const p = hr.findIndex((x) => name(x) === "\u500B\u4EBA");
  const out = {};
  for (const r of rows3) {
    const c = name(r[0] || ""), v = num3(r[p]), d = num3(r[p + 1]), rate = num3(r[p + 2]);
    if (v === null) continue;
    if (c === "\u7E3D\u8A08") out["\u5168\u570B"] = [v / 1e5, d === null ? null : (v - d) / 1e5];
    else if (counties.includes(c)) {
      const m = Math.round(v / 1e3);
      out[c] = [m / 100, m && rate !== null ? m / (1 + rate / 100) / 100 : null];
    }
  }
  if (!out["\u5168\u570B"] || Object.keys(out).length < counties.length + 1) throw new Error("\u8CA1\u653F\u90E8 61201\uFF1A\u7E23\u5E02\u4E0D\u9F4A\uFF08" + Object.keys(out).length + "\uFF09");
  return out;
}
function deedParse(rows3) {
  for (const r of rows3) if (name(r[0] || "") === "\u5951\u7A05") {
    const v = num3(r[2]), d = num3(r[3]);
    if (v === null || d === null) break;
    return [v / 100, (v - d) / 100];
  }
  throw new Error("\u8CA1\u653F\u90E8 6820\uFF1A\u627E\u4E0D\u5230\u5951\u7A05");
}

// src/housing_permit.js
var PERMIT = { "2.4.1": "c0850101", "2.3.2": "c0850401", "2.4.3": "c0850201" };
var PING = 3.30579;
var CBC_URL = "https://www.cbc.gov.tw/public/data/OpenData/%E7%B6%93%E7%A0%94%E8%99%95/EF99M01.csv";
var roc = (y, m) => y - 1911 + String(m).padStart(2, "0");
function permitURL(k, now) {
  const d = new Date(now + 8 * 36e5);
  let y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) - 10;
  while (q < 0) {
    q += 4;
    y--;
  }
  return "https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=" + PERMIT[k] + "&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldspc=0,36,&codspc0=0,2,3,2,6,1,9,1,12,1,15,18,&ym=" + roc(y, q * 3 + 1) + "&ymt=" + roc(d.getUTCFullYear(), d.getUTCMonth() + 1);
}
function cells3(line) {
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      const j2 = line.indexOf('"', i + 1);
      out.push(line.slice(i + 1, j2));
      i = j2 + 2;
    } else {
      let j2 = line.indexOf(",", i);
      if (j2 < 0) j2 = line.length;
      out.push(line.slice(i, j2));
      i = j2 + 1;
    }
  }
  return out;
}
function permitParse(text) {
  const lines = text.replace(/^﻿/, "").split("\n");
  const h = cells3(lines[0].trim());
  const ai = h.findIndex((x) => /^總樓(地)?板面積/.test(x));
  const col = h.findIndex((x, i) => i > ai && x === "\u4F4F\u5BBF\u985E(H\u985E)/\u4F4F\u5B85");
  if (ai < 0 || col < 0) throw new Error("\u5167\u653F\u7D71\u8A08\u5EFA\u7167\uFF1A\u627E\u4E0D\u5230\u4F4F\u5B85\u6A13\u5730\u677F\u9762\u7A4D\u6B04");
  const q = {}, mo = {};
  for (const line of lines.slice(1)) {
    const m = /^"(\d+)年 (\d+)月\/ ([^"]+)"/.exec(line);
    if (!m) continue;
    const r = cells3(line.trim());
    const y = +m[1] + 1911, n4 = +m[2], lb = y + " Q" + (Math.floor((n4 - 1) / 3) + 1);
    const c = m[3].trim() === "\u5340\u57DF\u5225\u7E3D\u8A08" ? "\u5168\u570B" : m[3].trim();
    const v = r[col] === "-" || r[col] === "" ? 0 : +r[col];
    if (!Number.isFinite(v)) throw new Error("\u5167\u653F\u7D71\u8A08\u5EFA\u7167\uFF1A\u6578\u5B57\u770B\u4E0D\u61C2 " + line.slice(0, 60));
    const o = q[lb] ||= {};
    o[c] = (o[c] || 0) + v;
    if (c === "\u5168\u570B") (mo[lb] ||= /* @__PURE__ */ new Set()).add(n4);
  }
  return { q, n: Object.fromEntries(Object.entries(mo).map(([k, s]) => [k, s.size])) };
}
function cbcParse(text) {
  const lines = text.replace(/^﻿/, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const h = lines[0].split(",").map((x) => x.replace(/"/g, ""));
  const a = h.indexOf("\u6D88\u8CBB\u8005\u8CB8\u6B3E-\u8CFC\u7F6E\u4F4F\u5B85\u8CB8\u6B3E-\u539F\u59CB\u503C"), b = h.indexOf("\u5EFA\u7BC9\u8CB8\u6B3E-\u539F\u59CB\u503C");
  if (a < 0 || b < 0) throw new Error("\u592E\u884C\uFF1A\u627E\u4E0D\u5230\u8CFC\u7F6E\u4F4F\u5B85\u8CB8\u6B3E\u6216\u5EFA\u7BC9\u8CB8\u6B3E\u6B04");
  const out = {};
  for (const l of lines.slice(1)) {
    const r = l.split(",").map((x2) => x2.replace(/"/g, ""));
    const m = /^(\d{4})M(\d{2})$/.exec(r[0]);
    if (!m || r[a] === "-" || r[b] === "-") continue;
    const x = +r[a], y = +r[b];
    if (Number.isFinite(x) && Number.isFinite(y)) out[m[1] + "-" + m[2]] = [x, y];
  }
  return out;
}
function permitAssemble(D2, P, C4, cs) {
  if (P && Object.keys(PERMIT).every((k) => P[k])) {
    const full = (k) => Object.keys(P[k].q).filter((q) => P[k].n[q] === 3);
    const qs = full("2.4.1").filter((q) => full("2.3.2").includes(q) && full("2.4.3").includes(q)).sort().slice(-9);
    if (qs.length === 9) {
      D2.pip = { ...D2.pip };
      for (const k of Object.keys(PERMIT)) D2.pip[k] = Object.fromEntries(["\u5168\u570B", ...cs].map((c) => [c, qs.map((q) => Math.round((P[k].q[q][c] || 0) / PING))]));
      D2.pipQ = qs;
    }
  }
  if (C4) {
    const ms = Object.keys(C4).filter((ym) => /-(03|06|09|12)$/.test(ym)).sort().slice(-9);
    if (ms.length === 9) {
      D2.pip = { ...D2.pip };
      D2.pip["5.2.2"] = { "\u5168\u570B": ms.map((ym) => C4[ym][0]) };
      D2.pip["5.1.2"] = { "\u5168\u570B": ms.map((ym) => C4[ym][1]) };
      D2.loanQ = ms.map((ym) => ym.slice(0, 4) + " Q" + +ym.slice(5) / 3);
      D2.loanYM = ms[8];
    }
  }
  delete D2.inv;
  delete D2.invQ;
  return D2;
}

// src/housing_update.js
var S2 = "state/housing/";
var JOB = S2 + "job.json";
var LIVE = S2 + "live";
var STATUS = "data/status/housing.json";
var CH = 196608;
var BC_BUDGET = 45e4;
var LANGS2 = ["", "en/", "jp/", "kr/"];
var KINDS = ["a", "b"];
var CODES = Object.keys(CO);
var tw = (now) => new Date(now + 8 * 36e5);
var seasonLabel = (s) => +s.slice(0, 3) + 1911 + " Q" + s.slice(-1);
var prevSeason = (s) => {
  const y = +s.slice(0, 3), q = +s.slice(-1);
  return q > 1 ? y + "S" + (q - 1) : y - 1 + "S4";
};
function seasonsFor(now, n4 = 5) {
  const d = tw(now);
  let y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) + 1;
  q--;
  if (!q) {
    q = 4;
    y--;
  }
  const ready = new Date(Date.UTC(q === 4 ? y + 1 : y, q === 4 ? 0 : q * 3, 11));
  let s = y - 1911 + "S" + q;
  if (d < ready) s = prevSeason(s);
  const out = [s];
  while (out.length < n4) out.unshift(prevSeason(out[0]));
  return out;
}
function cycleOf(now) {
  const d = tw(now);
  if (d.getUTCHours() < 8) d.setUTCDate(d.getUTCDate() - 1);
  const day = d.getUTCDate();
  const start = [22, 21, 12, 11, 2, 1].find((x) => x <= day);
  return { id: d.toISOString().slice(0, 8) + String(start).padStart(2, "0"), full: start === 1 };
}
var qLabel = (y, q) => y + " Q" + q;
var qPrev = (lb) => {
  let y = +lb.slice(0, 4), q = +lb.slice(-1) - 1;
  if (!q) {
    q = 4;
    y--;
  }
  return qLabel(y, q);
};
var qNext = (lb) => {
  let y = +lb.slice(0, 4), q = +lb.slice(-1) + 1;
  if (q > 4) {
    q = 1;
    y++;
  }
  return qLabel(y, q);
};
var getJSON2 = async (env, k) => {
  const o = await env.SITE.get(k);
  return o ? o.json() : null;
};
var putJSON2 = (env, k, v, pub) => env.SITE.put(k, JSON.stringify(v), pub ? { httpMetadata: { contentType: "application/json; charset=utf-8" } } : void 0);
var rawKey = (s, c, k) => `plvr/${s}/${c}_${k}.csv`;
var partKey = (s, c, k) => S2 + `p/${s}/${c}_${k}.json`;
var sumKey = (s, k) => S2 + `s/${s}_${k}.json`;
async function getText(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOUSING_HOSTS.has(u.hostname)) throw new Error("\u4E0D\u5728\u5141\u8A31\u7684\u7DB2\u7AD9\u6E05\u55AE\uFF1A" + u.hostname);
  const r = await fetch(url, { signal: AbortSignal.timeout(6e4), redirect: "manual" });
  const t = await r.text();
  if (!r.ok) throw new Error(`${u.hostname} HTTP ${r.status}`);
  if (/Request Rejected/.test(t.slice(0, 500))) throw new Error(u.hostname + " \u64CB\u6389\u4E86");
  return t;
}
async function getBuf(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOUSING_HOSTS.has(u.hostname)) throw new Error("\u4E0D\u5728\u5141\u8A31\u7684\u7DB2\u7AD9\u6E05\u55AE\uFF1A" + u.hostname);
  const r = await fetch(url, { signal: AbortSignal.timeout(6e4), redirect: "manual" });
  const b = await r.arrayBuffer();
  if (!r.ok) throw new Error(`${u.hostname} HTTP ${r.status}`);
  return b;
}
async function template(env, L5) {
  const o = await env.SITE.get(S2 + "tpl/" + L5 + "index.html") || await env.SITE.get("shell/" + L5 + "housing/index.html");
  return o ? o.text() : null;
}
var D_LINE = /^const D=(.*);\s*$/m;
function baseD(html) {
  const m = D_LINE.exec(html || "");
  if (!m) throw new Error("\u623F\u5E02\u9801\u6A21\u677F\u88E1\u627E\u4E0D\u5230 const D=");
  return JSON.parse(m[1]);
}
function plan(st, now, prevSeasons) {
  const c = cycleOf(now), seasons = seasonsFor(now);
  const changed = !prevSeasons || seasons.join() !== prevSeasons.join();
  const full = c.full || changed || !st.cycle;
  const latest = seasons[seasons.length - 1];
  const todo = [];
  for (const k of KINDS) for (const cc of CODES) todo.push({ t: "dl", s: latest, c: cc, k });
  todo.push({ t: "sum", s: latest, k: "a" }, { t: "sum", s: latest, k: "b" });
  todo.push({ t: "mof" }, { t: "reg" }, ...Object.keys(PERMIT).map((k) => ({ t: "perm", k })), { t: "cbc" });
  if (full || !st.bcEtag) todo.push({ t: "bc" });
  todo.push({ t: "build" });
  for (const s of seasons.slice(0, -1)) {
    for (const k of full ? KINDS : ["b"]) for (const cc of CODES) todo.push({ t: "dl", s, c: cc, k });
    for (const k of full ? KINDS : ["b"]) todo.push({ t: "sum", s, k });
  }
  todo.push({ t: "build" }, { t: "clean" });
  return { cycle: c.id, seasons, todo };
}
async function housingStep(env, now = Date.now()) {
  const st = await getJSON2(env, JOB) || { todo: [], err: [] };
  if (st.busy && now - st.busy < 1e5) return "\u623F\u5E02\uFF1A\u4E0A\u4E00\u6B65\u9084\u5728\u505A";
  if (!st.todo.length) {
    const c = cycleOf(now);
    if (c.id === st.cycle) return await idle(env, st, now) || "\u623F\u5E02\uFF1A\u9019\u4E00\u8F2A\u505A\u5B8C\u4E86\uFF08" + st.cycle + "\uFF09";
    Object.assign(st, plan(st, now, st.seasons));
  }
  let nj = 1;
  while (nj < 3 && st.todo[0].t === "dl" && st.todo[nj] && st.todo[nj].t === "dl") nj++;
  if (st.todo[0].t !== "dl") nj = 1;
  for (const t of st.todo.slice(0, nj)) t.run = (t.run || 0) + 1;
  const dead = st.todo.slice(0, nj).filter((t) => t.run > 3);
  if (dead.length) {
    st.todo = st.todo.filter((t) => !dead.includes(t));
    st.err = [...dead.map((t) => ({ at: new Date(now).toISOString(), m: name2(t) + "\uFF1A\u4E00\u76F4\u4E2D\u65B7\uFF0C\u653E\u68C4" })), ...st.err || []].slice(0, 20);
    await putJSON2(env, JOB, st);
    return "\u623F\u5E02\uFF1A\u653E\u68C4 " + dead.map(name2).join("\u3001");
  }
  st.busy = now;
  await putJSON2(env, JOB, st);
  const jobs2 = st.todo.splice(0, nj);
  const msgs = [];
  for (const t of jobs2) {
    try {
      const r = await run(env, st, t);
      msgs.push(r.msg);
      delete t.run;
      if (r.again) st.todo.unshift(t);
      if (r.next) st.todo.unshift(...r.next);
    } catch (e) {
      delete t.run;
      t.tries = (t.tries || 0) + 1;
      const m = name2(t) + "\uFF1A" + String(e).slice(0, 160);
      msgs.push("\u5931\u6557 " + m);
      if (t.tries < 4) st.todo.push(t);
      else st.err = [{ at: new Date(now).toISOString(), m }, ...st.err || []].slice(0, 20);
    }
  }
  delete st.busy;
  await putJSON2(env, JOB, st);
  if (!st.todo.length) await status(env, st);
  return "\u623F\u5E02\uFF1A" + msgs.join("\uFF1B") + `\uFF08\u5269 ${st.todo.length} \u6B65\uFF09`;
}
var name2 = (t) => [t.t, t.s, t.c, t.k, t.q, t.ym, t.kind].filter(Boolean).join(" ");
async function run(env, st, t) {
  switch (t.t) {
    case "dl":
      return dl(env, t);
    case "parse":
      return parse2(env, t);
    case "sum":
      return sum(env, t);
    case "bc":
      return bc(env, st);
    case "bcp":
      return bcp(env, st, t);
    case "reg":
      return reg(env, st);
    case "regq":
      return regq(env, t);
    case "mof":
      return mof(env);
    case "mofr":
      return mofr(env, t);
    case "ods":
      return ods(env, t);
    case "perm":
      return perm(env, t);
    case "cbc":
      return cbc(env);
    case "build":
      return build2(env, st);
    case "render":
      return render(env, t);
    case "clean":
      return clean2(env, st);
  }
  throw new Error("\u4E0D\u8A8D\u5F97\u7684\u5DE5\u4F5C " + t.t);
}
async function dl(env, t) {
  const url = `https://plvr.land.moi.gov.tw/DownloadSeason?season=${t.s}&fileName=${t.c}_lvr_land_${t.k}.csv`;
  const g = await grab(env, url, rawKey(t.s, t.c, t.k), 3e7);
  if (!g.ok) throw new Error(`\u5BE6\u50F9\u767B\u9304 HTTP ${g.status}${g.rejected ? "\uFF08\u64CB\u6389\uFF09" : ""}`);
  if (/html/i.test(g.ct) && g.bytes > 2e3) throw new Error("\u5BE6\u50F9\u767B\u9304\u56DE\u4E86\u7DB2\u9801\u4E0D\u662F CSV\uFF08" + g.bytes + " bytes\uFF09");
  const ph = await env.SITE.head(partKey(t.s, t.c, t.k));
  if (ph && ph.customMetadata && ph.customMetadata.etag === g.etag && ph.customMetadata.done === "1")
    return { msg: `${t.s}${t.c}${t.k} \u6C92\u8B8A` };
  return { msg: `${t.s}${t.c}${t.k} \u65B0\u6A94 ${g.bytes}`, next: [{ t: "parse", s: t.s, c: t.c, k: t.k }] };
}
async function parse2(env, t) {
  const rk = RAW + rawKey(t.s, t.c, t.k), pk = partKey(t.s, t.c, t.k);
  const [rh, po] = await Promise.all([env.SITE.head(rk), env.SITE.get(pk)]);
  if (!rh) throw new Error("\u539F\u6A94\u4E0D\u898B\u4E86");
  let P = po ? await po.json() : null;
  if (!P || P.etag !== rh.etag || P.done) P = { ...newPart(), etag: rh.etag, pos: 0, size: rh.size };
  const len = Math.min(CH, P.size - P.pos);
  const o = await env.SITE.get(rk, { range: { offset: P.pos, length: len } });
  if (!o || o.etag !== P.etag) return { msg: "\u539F\u6A94\u525B\u63DB\u65B0\uFF0C\u91CD\u7B97", again: true };
  const u8 = new Uint8Array(await o.arrayBuffer());
  const last = P.pos + u8.length >= P.size;
  let end = u8.length;
  if (!last) {
    end = u8.lastIndexOf(10) + 1;
    if (end <= 0) throw new Error("\u4E00\u5217\u8D85\u904E 192 KB");
  }
  const text = new TextDecoder().decode(u8.subarray(0, end));
  feed(P, last ? text : text.slice(0, -1), t.k);
  P.pos += end;
  if (last) {
    P.done = true;
    P.u = median([P.h]);
    P.hs = flatHist(P.h);
    delete P.h;
  }
  await env.SITE.put(pk, JSON.stringify(P), { customMetadata: { etag: P.etag, done: P.done ? "1" : "0" } });
  return { msg: `${t.s}${t.c}${t.k} ${Math.round(P.pos / P.size * 100)}%`, again: !last };
}
async function sum(env, t) {
  const parts = await Promise.all(CODES.map((c) => getJSON2(env, partKey(t.s, c, t.k))));
  const miss = CODES.filter((c, i) => !parts[i] || !parts[i].done);
  if (miss.length) throw new Error("\u9084\u6C92\u7B97\u5B8C\uFF1A" + miss.join(""));
  const out = { s: t.s, k: t.k, c: {}, nat: null };
  let n4 = 0, total = 0, cancel = 0;
  CODES.forEach((c, i) => {
    const P = parts[i];
    out.c[CO[c]] = { n: P.n, u: P.u, sum: P.sum, cancel: P.cancel };
    n4 += P.n;
    total += P.sum;
    cancel += P.cancel;
  });
  out.nat = { n: n4, u: median(parts.map((P) => P.hs)), sum: total, cancel };
  const old = await getJSON2(env, sumKey(t.s, t.k));
  if (old) {
    if (n4 < old.nat.n * 0.7) throw new Error(`\u4EF6\u6578 ${n4} \u6BD4\u4E0A\u6B21 ${old.nat.n} \u5C11\u592A\u591A\uFF0C\u4E0D\u63A1\u7528`);
    const zero = Object.keys(out.c).filter((c) => old.c[c] && old.c[c].n >= 30 && out.c[c].n === 0);
    if (zero.length) throw new Error("\u9019\u4E9B\u7E23\u5E02\u8B8A\u6210 0\uFF0C\u4E0D\u63A1\u7528\uFF1A" + zero.join("\u3001"));
  }
  if (t.k === "a" && n4 < 1e3) throw new Error(`\u5168\u570B\u6210\u5C4B\u53EA\u6709 ${n4} \u4EF6\uFF0C\u4E0D\u50CF\u5B8C\u6574\u7684\u4E00\u5B63`);
  await putJSON2(env, sumKey(t.s, t.k), out);
  return { msg: `${t.s}${t.k} \u5408\u8A08 ${n4} \u4EF6\u3001\u4E2D\u4F4D\u6578 ${out.nat.u}` };
}
async function bc(env, st) {
  const g = await grab(env, "https://plvr.land.moi.gov.tw/Download?type=zip&PayType=saleremark&fileName=lvr_buildcasecsv.zip", "bc/lvr_buildcasecsv.zip", 3e7);
  if (!g.ok) throw new Error(`\u9810\u552E\u5EFA\u6848 ZIP HTTP ${g.status}`);
  if (g.etag === st.bcEtag && await env.SITE.head(S2 + "bc.json")) return { msg: "\u9810\u552E\u5EFA\u6848 ZIP \u6C92\u8B8A" };
  await putJSON2(env, S2 + "bc_work.json", { etag: g.etag, by: {} });
  return { msg: "\u9810\u552E\u5EFA\u6848 ZIP \u65B0\u6A94 " + g.bytes, next: [{ t: "bcp", i: 0 }] };
}
async function bcp(env, st, t) {
  const [zo, w] = await Promise.all([env.SITE.get(RAW + "bc/lvr_buildcasecsv.zip"), getJSON2(env, S2 + "bc_work.json")]);
  if (!zo || !w || zo.etag !== w.etag) throw new Error("ZIP \u63DB\u4E86\uFF0C\u91CD\u4F86");
  const buf = await zo.arrayBuffer();
  const list = bcEntries(zipList(buf));
  if (list.length < 20) throw new Error("ZIP \u88E1\u7E23\u5E02\u4E0D\u9F4A\uFF08" + list.length + "\uFF09");
  let i = t.i, used = 0;
  while (i < list.length && (used === 0 || used + list[i].usize <= BC_BUDGET)) {
    w.by[CO[list[i].name[0]]] = bcCount(await unzipText(buf, list[i]));
    used += list[i].usize;
    i++;
  }
  if (i < list.length) {
    await putJSON2(env, S2 + "bc_work.json", w);
    t.i = i;
    return { msg: `\u9810\u552E\u5EFA\u6848 ${i}/${list.length}`, again: true };
  }
  const base = baseD(await template(env, ""));
  const r = bcBuild(w.by, base.counties);
  const nat = r.bcM["\u5168\u570B"], bt = r.bcMonths.indexOf(r.bcTo);
  if (!(nat[bt] > 0)) throw new Error("\u9810\u552E\u5EFA\u6848\uFF1A\u6700\u8FD1\u4E00\u500B\u6708\u5168\u570B\u662F 0\uFF0C\u4E0D\u63A1\u7528");
  await putJSON2(env, S2 + "bc.json", r);
  await env.SITE.delete(S2 + "bc_work.json");
  st.bcEtag = w.etag;
  return { msg: `\u9810\u552E\u5EFA\u6848 ${r.bcFrom}\uFF5E${r.bcTo}` };
}
async function reg(env) {
  const R3 = await getJSON2(env, S2 + "reg.json") || {};
  const done = Object.keys(R3).filter((q) => R3[q].full).sort();
  const next = [];
  if (!done.length) {
    const d = /* @__PURE__ */ new Date();
    let lb = qLabel(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) + 1);
    for (let i = 0; i < 11; i++) {
      next.push({ t: "regq", q: lb });
      lb = qPrev(lb);
    }
  } else {
    const last = done[done.length - 1];
    for (const q of [qPrev(last), last, qNext(last)]) next.push({ t: "regq", q });
    let lb = last;
    for (let i = 0; i < 9; i++, lb = qPrev(lb)) if (!R3[lb] || !R3[lb].full) next.push({ t: "regq", q: lb });
  }
  return { msg: "\u5167\u653F\u7D71\u8A08\uFF1A\u67E5 " + next.length + " \u5B63", next };
}
async function regq(env, t) {
  const p = statisParse(await getText(statisURL(t.q)));
  const R3 = await getJSON2(env, S2 + "reg.json") || {};
  if (!p.months.size) return { msg: `\u5167\u653F\u7D71\u8A08 ${t.q} \u9084\u6C92\u6709\u8CC7\u6599` };
  const full = p.months.size === 3;
  if (full && !(p.v["\u5168\u570B"] && p.v["\u5168\u570B"]["4.1.3"] > 1e3)) throw new Error(`\u5167\u653F\u7D71\u8A08 ${t.q}\uFF1A\u5168\u570B\u8CB7\u8CE3\u68DF\u6578\u4E0D\u5408\u7406\uFF0C\u4E0D\u63A1\u7528`);
  if (full && Object.keys(p.v).length < 23) throw new Error(`\u5167\u653F\u7D71\u8A08 ${t.q}\uFF1A\u7E23\u5E02\u4E0D\u9F4A\uFF08${Object.keys(p.v).length}\uFF09`);
  R3[t.q] = { full, v: p.v };
  await putJSON2(env, S2 + "reg.json", R3);
  return { msg: `\u5167\u653F\u7D71\u8A08 ${t.q}${full ? "" : "\uFF08\u9084\u4E0D\u5B8C\u6574\uFF09"}` };
}
async function mof(env) {
  const list = mofList(await getText(MOF_LIST));
  if (!list.length) throw new Error("\u8CA1\u653F\u90E8\u5217\u8868\u9801\u627E\u4E0D\u5230\u8CE6\u7A05\u6536\u5165\u521D\u6B65\u7D71\u8A08");
  const T5 = await getJSON2(env, S2 + "tax.json") || { months: {} };
  const next = list.slice(0, 2).filter((x) => !(T5.months[x.ym] && T5.months[x.ym].hl && T5.months[x.ym].deed)).map((x) => ({ t: "mofr", ym: x.ym, url: x.url }));
  return { msg: "\u8CA1\u653F\u90E8\u6700\u65B0 " + list[0].ym + (next.length ? "\uFF0C\u8981\u6293 " + next.map((x) => x.ym).join("\u3001") : "\uFF0C\u5DF2\u7D93\u6709\u4E86"), next };
}
async function mofr(env, t) {
  const u = mofRelease(await getText(t.url), t.ym);
  return { msg: "\u8CA1\u653F\u90E8 " + t.ym + " \u9644\u4EF6", next: [{ t: "ods", ym: t.ym, kind: "hl", url: u.hl }, { t: "ods", ym: t.ym, kind: "deed", url: u.deed }] };
}
async function ods(env, t) {
  const rows3 = await odsRows(await getBuf(t.url));
  const base = baseD(await template(env, ""));
  const v = t.kind === "hl" ? hlParse(rows3, base.counties) : deedParse(rows3);
  const T5 = await getJSON2(env, S2 + "tax.json") || { months: {} };
  (T5.months[t.ym] ||= {})[t.kind] = v;
  await putJSON2(env, S2 + "tax.json", T5);
  return { msg: `\u8CA1\u653F\u90E8 ${t.ym} ${t.kind === "hl" ? "\u623F\u5730\u5408\u4E00" : "\u5951\u7A05"}` };
}
async function perm(env, t) {
  const p = permitParse(await getText(permitURL(t.k, Date.now())));
  const full = Object.keys(p.q).filter((q) => p.n[q] === 3).sort();
  if (full.length < 9) throw new Error(`\u5167\u653F\u7D71\u8A08 ${t.k}\uFF1A\u5B8C\u6574\u7684\u5B63\u53EA\u6709 ${full.length} \u5B63\uFF0C\u4E0D\u63A1\u7528`);
  for (const q of full) {
    if (!(p.q[q]["\u5168\u570B"] > 1e5)) throw new Error(`\u5167\u653F\u7D71\u8A08 ${t.k} ${q}\uFF1A\u5168\u570B\u4F4F\u5B85\u9762\u7A4D\u4E0D\u5408\u7406\uFF0C\u4E0D\u63A1\u7528`);
    if (Object.keys(p.q[q]).length < 23) throw new Error(`\u5167\u653F\u7D71\u8A08 ${t.k} ${q}\uFF1A\u7E23\u5E02\u4E0D\u9F4A\uFF08${Object.keys(p.q[q]).length}\uFF09`);
  }
  const P = await getJSON2(env, S2 + "permit.json") || {};
  P[t.k] = p;
  await putJSON2(env, S2 + "permit.json", P);
  return { msg: `\u5167\u653F\u7D71\u8A08 ${t.k} \u5230 ${full[full.length - 1]}` };
}
async function cbc(env) {
  const C4 = cbcParse(await getText(CBC_URL));
  const ms = Object.keys(C4).sort(), last = ms[ms.length - 1];
  if (!last || !(C4[last][0] > 5e6 && C4[last][1] > 1e6)) throw new Error("\u592E\u884C\uFF1A\u6700\u65B0\u6708\u4EFD\u7684\u623F\u8CB8\u6216\u5EFA\u7BC9\u8CB8\u6B3E\u4E0D\u5408\u7406\uFF0C\u4E0D\u63A1\u7528");
  const prev = await getJSON2(env, S2 + "cbc.json");
  if (prev && prev[last] && Math.abs(C4[last][0] / prev[last][0] - 1) > 0.1) throw new Error(`\u592E\u884C ${last}\uFF1A\u623F\u8CB8\u548C\u4E0A\u4E00\u7248\u5DEE\u592A\u591A\uFF0C\u4E0D\u63A1\u7528`);
  await putJSON2(env, S2 + "cbc.json", C4);
  return { msg: "\u592E\u884C\u623F\u8CB8\u5230 " + last };
}
function seedTax(T5, base, html) {
  const m = /id="asof-tax">(\d{4})\D+(\d{1,2})\D/.exec(html || "");
  if (!m || !base.taxM || !base.hl) return;
  let y = +m[1], mo = +m[2];
  for (let i = base.taxM.length - 1; i >= 0; i--) {
    const ym = y + "-" + String(mo).padStart(2, "0");
    if (+base.taxM[i].replace(/\D/g, "") !== mo) return;
    if (!T5.months[ym]) T5.months[ym] = { hl: Object.fromEntries(Object.entries(base.hl).map(([c, a]) => [c, a[i]])), deed: base.deed[i], seed: true };
    if (--mo === 0) {
      mo = 12;
      y--;
    }
  }
}
function assemble(base, sums, seasons, bcR, R3, T5, P, C4) {
  const D2 = { ...base };
  delete D2.dist;
  delete D2.bcNat;
  delete D2.bc;
  const cs = base.counties;
  D2.txSeasons = seasons.map(seasonLabel);
  D2.tx = {};
  D2.cancel = {};
  for (const c of [...cs, "\u5168\u570B"]) {
    const g = (s, k) => (c === "\u5168\u570B" ? sums[s][k].nat : sums[s][k].c[c]) || { n: 0, u: null, sum: 0, cancel: 0 };
    const o = { A: [], Au: [], B: [], Bu: [] };
    if (c === "\u5168\u570B") {
      o.Atot = [];
      o.Btot = [];
    }
    for (const s of seasons) {
      const a = g(s, "a"), b = g(s, "b");
      o.A.push(a.n);
      o.Au.push(a.u);
      o.B.push(b.n);
      o.Bu.push(b.u);
      if (c === "\u5168\u570B") {
        o.Atot.push(Math.round(a.sum / 1e8));
        o.Btot.push(Math.round(b.sum / 1e8));
      }
    }
    D2.tx[c] = o;
    D2.cancel[c] = seasons.map((s) => g(s, "b").cancel);
  }
  if (bcR) Object.assign(D2, bcR);
  const qs = Object.keys(R3 || {}).filter((q) => R3[q].full).sort().slice(-9);
  if (qs.length === 9) {
    D2.pip = { ...base.pip };
    for (const k of Object.keys(REG)) D2.pip[k] = Object.fromEntries(["\u5168\u570B", ...cs].map((c) => [c, qs.map((q) => R3[q].v[c] ? R3[q].v[c][k] : 0)]));
    D2.regQ = qs;
  }
  const ms = Object.keys(T5 && T5.months || {}).filter((ym) => T5.months[ym].hl && T5.months[ym].deed).sort().slice(-7);
  if (ms.length === 7) {
    D2.taxM = ms.map((ym) => +ym.slice(5) + "\u6708");
    D2.hl = Object.fromEntries(Object.keys(T5.months[ms[6]].hl).map((c) => [c, ms.map((ym) => T5.months[ym].hl[c] || [0, null])]));
    D2.deed = ms.map((ym) => T5.months[ym].deed);
    D2.taxYM = ms[6];
  }
  return permitAssemble(D2, P, C4, cs);
}
async function build2(env, st) {
  const html = await template(env, "");
  const base = baseD(html);
  const all = [...st.seasons];
  const sums = {};
  await Promise.all(all.flatMap((s) => KINDS.map(async (k) => {
    (sums[s] ||= {})[k] = await getJSON2(env, sumKey(s, k));
  })));
  let ok2 = all.filter((s) => sums[s].a && sums[s].b);
  if (ok2.length < 5) {
    const p = prevSeason(all[0]);
    const [a, b] = await Promise.all(KINDS.map((k) => getJSON2(env, sumKey(p, k))));
    if (a && b) {
      sums[p] = { a, b };
      ok2 = [p, ...ok2];
    }
  }
  if (ok2.length < 5) throw new Error("\u80FD\u7528\u7684\u5B63\u5225\u4E0D\u5230 5 \u5B63\uFF1A" + ok2.join(","));
  const seasons = ok2.slice(-5);
  const T5 = await getJSON2(env, S2 + "tax.json") || { months: {} };
  seedTax(T5, base, html);
  await putJSON2(env, S2 + "tax.json", T5);
  const [bcR, R3, P, C4] = await Promise.all(["bc.json", "reg.json", "permit.json", "cbc.json"].map((k) => getJSON2(env, S2 + k)));
  const D2 = assemble(base, sums, seasons, bcR, R3, T5, P, C4);
  const prev = await getJSON2(env, S2 + "out/data.json");
  if (prev && prev.tx && prev.txSeasons) for (const [i, lb] of D2.txSeasons.entries()) {
    const j2 = prev.txSeasons.indexOf(lb);
    if (j2 >= 0 && D2.tx["\u5168\u570B"].A[i] < prev.tx["\u5168\u570B"].A[j2] * 0.7) throw new Error(`${lb} \u5168\u570B\u4EF6\u6578 ${D2.tx["\u5168\u570B"].A[i]} \u6BD4\u4E0A\u4E00\u7248 ${prev.tx["\u5168\u570B"].A[j2]} \u5C11\u592A\u591A\uFF0C\u4E0D\u63A1\u7528`);
  }
  await putJSON2(env, S2 + "out/data.json", D2);
  st.built = (/* @__PURE__ */ new Date()).toISOString();
  return { msg: "data.json \u7D44\u597D\uFF08" + D2.txSeasons.join("\u3001") + "\uFF09", next: [{ t: "render" }] };
}
var MON7 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var ASOF = {
  "": { tx: (q) => q + " \u7533\u5831", ym: (y, m) => `${y} \u5E74 ${m} \u6708` },
  "en/": { tx: (q) => q + " filings", ym: (y, m) => `${MON7[m - 1]} ${y}` },
  "jp/": { tx: (q) => q + " \u7533\u544A\u5206", ym: (y, m) => `${y}\u5E74${m}\u6708` },
  "kr/": { tx: (q) => q + " \uC2E0\uACE0\uBD84", ym: (y, m) => `${y}\uB144 ${m}\uC6D4` }
};
var esc2 = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
function describe(D2, L5) {
  const t = D2.tx["\u5168\u570B"], q = D2.txSeasons[D2.txSeasons.length - 1];
  const a = t.A[t.A.length - 1], b = t.B[t.B.length - 1], n4 = a + b;
  const u = (t.Au[t.Au.length - 1] * a + t.Bu[t.Bu.length - 1] * b) / n4, u1 = fmt(u, ".1f"), comma = (x) => fmt(x, ",d");
  if (L5 === "en/") return `Latest official figures on Taiwan's housing market: ${comma(n4)} home sales across Taiwan in ${q}, median price NT$${fmt(u * 1e4, ",.0f")} per ping. Existing and presale prices, presale filings and cancellations, building permits, mortgages and housing taxes, by city and county.`;
  if (L5 === "jp/") return `\u53F0\u6E7E\u306E\u4F4F\u5B85\u5E02\u5834\u306E\u6700\u65B0\u516C\u5F0F\u7D71\u8A08\uFF1A${q} \u306E\u5168\u56FD\u4F4F\u5B85\u53D6\u5F15 ${comma(n4)} \u4EF6\u3001\u4FA1\u683C\u306E\u4E2D\u592E\u5024\u306F1\u576A ${u1} \u4E07\u53F0\u6E7E\u30C9\u30EB\u3002\u65E2\u5B58\u4F4F\u5B85\u3068\u30D7\u30EC\u30BB\u30FC\u30EB\u306E\u4FA1\u683C\u3001\u30D7\u30EC\u30BB\u30FC\u30EB\u5C4A\u51FA\u3068\u89E3\u7D04\u3001\u5EFA\u7BC9\u8A31\u53EF\u3001\u4F4F\u5B85\u30ED\u30FC\u30F3\u3001\u4F4F\u5B85\u95A2\u9023\u7A0E\u53CE\u3092\u770C\u5E02\u5225\u306B\u8868\u793A\u3002`;
  if (L5 === "kr/") return `\uB300\uB9CC \uC8FC\uD0DD\uC2DC\uC7A5 \uCD5C\uC2E0 \uACF5\uC2DD \uD1B5\uACC4: ${q} \uC804\uAD6D \uC8FC\uD0DD \uAC70\uB798 ${comma(n4)}\uAC74, \uD3C9\uB2F9 \uAC00\uACA9 \uC911\uC559\uAC12 ${u1}\uB9CC NT$. \uAE30\uC874 \uC8FC\uD0DD\uACFC \uBD84\uC591 \uAC00\uACA9, \uBD84\uC591 \uC2E0\uACE0\uC640 \uD574\uC57D, \uAC74\uCD95 \uD5C8\uAC00, \uC8FC\uD0DD\uB2F4\uBCF4\uB300\uCD9C, \uC8FC\uD0DD \uAD00\uB828 \uC138\uC218\uB97C \uC2DC\xB7\uD604\uBCC4\uB85C \uBCFC \uC218 \uC788\uC2B5\uB2C8\uB2E4.`;
  return `\u53F0\u7063\u623F\u5E02\u6700\u65B0\u5B98\u65B9\u6578\u5B57\uFF1A${q} \u5168\u570B\u4F4F\u5B85\u4EA4\u6613 ${comma(n4)} \u4EF6\uFF0C\u55AE\u50F9\u4E2D\u4F4D\u6578\u6BCF\u576A ${u1} \u842C\u5143\u3002\u6210\u5C4B\u8207\u9810\u552E\u5C4B\u55AE\u50F9\u3001\u9810\u552E\u5099\u67E5\u8207\u89E3\u7D04\u3001\u5EFA\u7167\u958B\u5DE5\u4F7F\u7167\u3001\u623F\u8CB8\u8207\u623F\u5C4B\u7A05\u6536\uFF0C\u5404\u7E23\u5E02\u90FD\u80FD\u5207\u63DB\u3002`;
}
function renderPage(html, D2, L5) {
  const f = ASOF[L5], ym = (s) => f.ym(+s.slice(0, 4), +s.slice(5, 7));
  const { taxYM, loanYM, ...pub } = D2;
  if (!D_LINE.test(html)) throw new Error("\u6A21\u677F\u88E1\u627E\u4E0D\u5230 const D=");
  let out = html.replace(D_LINE, () => "const D=" + JSON.stringify(pub).replace(/</g, "\\u003c") + ";");
  const cell = (id, text) => {
    out = out.replace(new RegExp(`(<td id="asof-${id}">)[^<]*(</td>)`), (m, a, b) => a + text + b);
  };
  cell("tx", f.tx(D2.txSeasons[D2.txSeasons.length - 1]));
  if (D2.bcMonths) cell("bc", ym(D2.bcMonths[D2.bcMonths.length - 1]));
  if (D2.regQ) cell("reg", D2.regQ[D2.regQ.length - 1]);
  if (taxYM) cell("tax", ym(taxYM));
  if (D2.pipQ) cell("permit", D2.pipQ[D2.pipQ.length - 1]);
  if (loanYM) cell("loan", ym(loanYM));
  const desc = esc2(describe(D2, L5));
  out = out.replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*(")/g, (m, a, b) => a + desc + b);
  return out;
}
async function render(env) {
  const D2 = await getJSON2(env, S2 + "out/data.json");
  const live = !!await env.SITE.head(LIVE);
  const done = [];
  for (const L5 of LANGS2) {
    const html = await template(env, L5);
    if (!html) continue;
    const page5 = renderPage(html, D2, L5);
    const puts = [env.SITE.put(S2 + "out/" + L5 + "index.html", page5, { httpMetadata: { contentType: "text/html; charset=utf-8" } })];
    if (live) puts.push(env.SITE.put("pages/" + L5 + "housing/index.html", page5, { httpMetadata: { contentType: "text/html; charset=utf-8" } }));
    await Promise.all(puts);
    done.push(L5 || "zh/");
  }
  return { msg: "\u623F\u5E02\u9801\u756B\u597D " + done.join(" ") + (live ? "\uFF08\u5DF2\u4E0A\u7DDA\uFF09" : "\uFF08\u9084\u6C92\u4E0A\u7DDA\uFF0C\u53EA\u5B58\u5728 state/housing/out/\uFF09") };
}
async function clean2(env, st) {
  let n4 = 0;
  for (const pre of [RAW + "plvr/", S2 + "p/"]) {
    const l = await env.SITE.list({ prefix: pre, delimiter: "/" });
    for (const p of l.delimitedPrefixes || []) {
      const s = p.slice(pre.length, -1);
      if (st.seasons.includes(s) || s === prevSeason(st.seasons[0])) continue;
      const objs = await env.SITE.list({ prefix: p, limit: 1e3 });
      if (objs.objects.length) {
        await env.SITE.delete(objs.objects.map((o) => o.key));
        n4 += objs.objects.length;
      }
    }
  }
  return { msg: "\u6E05\u6389\u820A\u5B63\u6A94\u6848 " + n4 + " \u500B" };
}
async function idle(env, st, now) {
  if (tw(now).getUTCMinutes() % 10 >= 2 || !await env.SITE.head(LIVE) || !await env.SITE.head(S2 + "out/data.json")) return null;
  for (const L5 of LANGS2) {
    const [pg, a, b] = await Promise.all([env.SITE.head("pages/" + L5 + "housing/index.html"), env.SITE.head(S2 + "tpl/" + L5 + "index.html"), env.SITE.head("shell/" + L5 + "housing/index.html")]);
    const src = a || b;
    if (src && (!pg || src.uploaded > pg.uploaded)) {
      const r = await render(env);
      return "\u623F\u5E02\uFF1A\u6A21\u677F\u63DB\u65B0\uFF0C" + r.msg;
    }
  }
  return null;
}
async function status(env, st) {
  const D2 = await getJSON2(env, S2 + "out/data.json");
  await putJSON2(env, STATUS, {
    cycle: st.cycle,
    built: st.built || null,
    seasons: D2 ? D2.txSeasons : null,
    bc: D2 && D2.bcMonths ? D2.bcMonths[D2.bcMonths.length - 1] : null,
    reg: D2 && D2.regQ ? D2.regQ[D2.regQ.length - 1] : null,
    tax: D2 ? D2.taxYM || null : null,
    permit: D2 && D2.pipQ ? D2.pipQ[D2.pipQ.length - 1] : null,
    loan: D2 ? D2.loanYM || null : null,
    errors: (st.err || []).slice(0, 5).map((e) => e.at + " " + e.m)
  }, true);
}
var LIVE_KEY = LIVE;

// build/client_home.txt
var client_home_default = '(()=>{var $=e=>e.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function y(e,n){let s=Math.abs(e),r=s.toFixed(n),a=s*10**n,i=a-Math.floor(a);if(i<.4999||i>.5001)return r;let c=Math.abs(e).toFixed(Math.min(100,n+30)),p=c.slice(c.indexOf(".")+1+n);if(/^50*$/.test(p)){let t=c.slice(0,c.indexOf(".")+(n?1+n:0));r=Number(t.replace(".","").slice(-1))%2===0?t:Math.abs(e).toFixed(n)}return r}function T(e,n=6){if(n===6&&e>=1e-4&&e<1e6){let p=String(e);if(!p.includes("e")&&p.replace(".","").replace(/^0+/,"").length<=6)return p;let t=Math.floor(Math.log10(e));10**t>e?t--:10**(t+1)<=e&&t++;let o=y(e,5-t);if(o.indexOf(".")<0?o.length<=6:o.indexOf(".")<=6)return o.includes(".")&&(o=o.replace(/0+$/,"").replace(/\\.$/,"")),o}if(e===0)return Object.is(e,-0)?"-0":"0";if(!Number.isFinite(e))return e>0?"inf":e<0?"-inf":"nan";let s=e<0;e=Math.abs(e);let[r,a]=e.toExponential(n-1).split("e"),i=Number(a),c;return i>=-4&&i<n?(c=y(e,n-1-i),c.includes(".")&&(c=c.replace(/0+$/,"").replace(/\\.$/,""))):c=(r.includes(".")?r.replace(/0+$/,"").replace(/\\.$/,""):r)+"e"+(i<0?"-":"+")+String(Math.abs(i)).padStart(2,"0"),(s?"-":"")+c}var v=new Map;function d(e,n){let s=v.get(n);if(!s){if(s=n.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!s)throw new Error("fmt spec "+n);v.set(n,s)}let[,r,a,i,c,p]=s,t,o=e<0||Object.is(e,-0);if(p==="f"||p==="%"){let l=p==="%"?e*100:e;if(t=y(l,c===void 0?6:Number(c)),o=l>0||l===0&&!Object.is(l,-0)?!1:l<0&&Number(t.replace(/[^1-9]/g,""))!==0?!0:Object.is(l,-0)||l<0,i){let[u,f]=t.split(".");t=$(u)+(f!==void 0?"."+f:"")}p==="%"&&(t+="%")}else if(p==="g"){if(t=T(Math.abs(e),c===void 0?6:Math.max(1,Number(c))),i){let[l,u]=t.split(".");t=(l.includes("e")?l:$(l))+(u!==void 0?"."+u:"")}}else{if(!Number.isInteger(e))throw new Error("fmt int "+e+" "+n);t=String(Math.abs(e)),i&&(t=$(t))}return o&&(t="-"+t),a&&t.length<Number(a)&&(t=r?o?"-"+t.slice(1).padStart(Number(a)-1,"0"):t.padStart(Number(a),"0"):t.padStart(Number(a))),t}var x=/[&<>"\']/,b=e=>x.test(e=String(e))?e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):e;function N(e){if(!e)return[];let n=e.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(r=>r.length);if(!n.length)return[];let s=m(n[0]);return n.slice(1).map(r=>{let a=m(r),i={};return s.forEach((c,p)=>i[c]=a[p]===void 0?"":a[p]),i})}function m(e){if(!e.includes(\'"\'))return e.split(",");let n=[],s="",r=!1;for(let a=0;a<e.length;a++){let i=e[a];r?i===\'"\'?e[a+1]===\'"\'?(s+=\'"\',a++):r=!1:s+=i:i===\'"\'?r=!0:i===","?(n.push(s),s=""):s+=i}return n.push(s),n}function g(e){let n=0,s=0;for(let r of e){let a=n+r;s+=Math.abs(n)>=Math.abs(r)?n-a+r:r-a+n,n=a}return s&&Number.isFinite(s)?n+s:n}var w=new Set(["10201","10205","10401","10405","10501","10601","20101","20201","20202","20501","20502","20503","20509","30301","30401","30501","30502","30503","30802","30901","31201"]),k=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],F={zh:{pt:" \\u500B\\u767E\\u5206\\u9EDE",vs_ly:"\\u6BD4\\u53BB\\u5E74\\u540C\\u671F",updated:"\\u8CC7\\u6599\\u66F4\\u65B0"},en:{pt:" pts",vs_ly:"vs. a year ago",updated:"Updated"},ja:{pt:"\\u30DD\\u30A4\\u30F3\\u30C8",vs_ly:"\\u524D\\u5E74\\u540C\\u671F\\u6BD4",updated:"\\u30C7\\u30FC\\u30BF\\u66F4\\u65B0"},ko:{pt:"%p",vs_ly:"\\uC804\\uB144 \\uB3D9\\uAE30 \\uB300\\uBE44",updated:"\\uB370\\uC774\\uD130 \\uC5C5\\uB370\\uC774\\uD2B8"}};function _(e,n){let s=Number(n.slice(5,7)),r=Number(n.slice(8,10)),a=n.slice(11,16);return e==="en"?`${k[s-1]} ${r}, ${a}`:`${s}/${r} ${a}`}function E(e,n=140,s=44){if(e.length<2)return"";let r=Math.min(...e),i=Math.max(...e)-r||1,c=e.map((l,u)=>[3+u*(n-9)/(e.length-1),5+(s-12)*(1-(l-r)/i)]),p=c.map(([l,u])=>`${d(l,".1f")},${d(u,".1f")}`).join(" "),[t,o]=c[c.length-1];return`<svg class="chart" viewBox="0 0 ${n} ${s}" preserveAspectRatio="none" aria-hidden="true"><path class="base" d="M0 ${s-.5}H${n}"/><polygon class="area" points="3,${s-1} ${p} ${d(t,".1f")},${s-1}"/><polyline class="ln" points="${p}"/><path class="pt" d="M${d(t,".1f")} ${d(o,".1f")}h0"/></svg>`}function q(e,n,s="%",r=1){if(e==null)return"";let[a,i]=e>.05?["up","\\u25B2"]:e<-.05?["down","\\u25BC"]:["flat","\\u25B6"];return`<span class="chg"><b class="chip ${a}">${i} ${d(Math.abs(e),`.${r}f`)}${s}</b>${b(n)}</span>`}function D(e,n){e=e.replace(/^\\uFEFF/,"");let s=e.indexOf(`\n`),r=m(e.slice(0,s).replace(/\\r$/,"")),a=r.indexOf("date"),i=r.indexOf("id"),c=r.indexOf("percent"),p=r.indexOf("capacity"),t=new Set,o=e.length,l=s+1;for(;o>s+1;){let u=e.lastIndexOf(`\n`,o-1),f=e.slice(u+1,o).replace(/\\r$/,"");if(f){let h=m(f);if(w.has(h[i])&&h[c]&&h[p]&&Number(h[c])>=0&&!t.has(h[a])){if(t.size===n){l=o+1;break}t.add(h[a])}}o=u}return e.slice(0,s+1)+e.slice(l)}function C(e,n){let s=JSON.parse(e),r=s.reservoirs.filter(t=>w.has(t.id)&&t.percent!==null&&t.percent!==void 0&&t.percent>=0&&!t.suspect&&t.capacity).map(t=>({...t,percent:Math.min(t.percent,100),last_year_percent:t.last_year_percent===null||t.last_year_percent===void 0?null:Math.min(t.last_year_percent,100)})),a=g(r.map(t=>t.capacity)),i=r.filter(t=>t.last_year_percent!==null),c=new Map;for(let t of N(D(n,30)))if(w.has(t.id)&&t.percent&&t.capacity&&Number(t.percent)>=0){c.has(t.date)||c.set(t.date,[0,0]);let o=c.get(t.date);o[0]+=Math.min(Number(t.percent),100)*Number(t.capacity),o[1]+=Number(t.capacity)}let p=[...c.keys()].sort().slice(-30);return{pct:g(r.map(t=>t.percent*t.capacity))/a,last_year:i.length?g(i.map(t=>t.last_year_percent*t.capacity))/g(i.map(t=>t.capacity)):null,when:r.map(t=>t.observed_at).reduce((t,o)=>o>t?o:t),spark:p.map(t=>c.get(t)[0]/c.get(t)[1]),generated_at:s.generated_at}}function O(e,n,s){let r=F[e];return{reservoir:{num:`${d(n.pct,".1f")}<small>%</small>`,chg:q(n.last_year!==null?n.pct-n.last_year:null,r.vs_ly,r.pt),chart:E(n.spark),when:_(e,n.when)},updated:n.generated_at?`${r.updated} ${b(_(e,n.generated_at))}`:null}}(async function(){try{let e=location.pathname.split("/")[1],n={en:"en",jp:"ja",kr:"ko"}[e]||"zh",s=o=>fetch("/data/"+o,{cache:"no-cache"}).then(l=>l.ok?l.text():null).catch(()=>null),[r,a]=await Promise.all(["latest.json","history.csv"].map(s)),i=r&&a?C(r,a):null,c=O(n,i||{pct:0,last_year:null,when:"",spark:[]},null);i&&((o,l)=>{let u=document.querySelector(\'a.row[href="reservoir/"]\');if(!u)return;let f=u.querySelector(".fig"),h=u.querySelector(".viz"),j=u.querySelector(".when");f.querySelector(".num").innerHTML=l.num;let M=f.querySelector(".chg");M&&M.remove(),l.chg&&f.insertAdjacentHTML("beforeend",l.chg);let S=h.querySelector("svg.chart");S&&S.remove(),h.insertAdjacentHTML("afterbegin",l.chart),j.textContent=l.when})("reservoir",c.reservoir);let t=document.querySelector(".hero .meta span:nth-child(2)");i&&c.updated&&t&&(t.innerHTML=c.updated)}catch(e){console.log("\\u9996\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",e)}})();})();\n';

// build/client_reservoir.txt
var client_reservoir_default = '(()=>{var z={ISLAND_COUNTY:{\\u6F8E\\u6E56:"\\u6F8E\\u6E56\\u7E23",\\u91D1\\u9580:"\\u91D1\\u9580\\u7E23",\\u99AC\\u7956:"\\u9023\\u6C5F\\u7E23"},TANK:[[80,"#0b4a8f"],[60,"#1f7ad6"],[40,"#5aaee8"],[-1,"#8a55dd"]],LIGHTS:{N:["\\u85CD\\u71C8","\\u6C34\\u60C5\\u6B63\\u5E38","#2f6fd6"],G:["\\u7DA0\\u71C8","\\u6C34\\u60C5\\u63D0\\u9192","#2e9d4f"],Y:["\\u9EC3\\u71C8","\\u6E1B\\u58D3\\u4F9B\\u6C34","#e2b000"],O:["\\u6A59\\u71C8","\\u6E1B\\u91CF\\u4F9B\\u6C34","#ef7d1a"],R:["\\u7D05\\u71C8","\\u5206\\u5340\\u4F9B\\u6C34","#d93a2f"]},INFO_FIELDS:[["\\u9109\\u93AE\\u5E02\\u5340\\u540D\\u7A31","\\u4F4D\\u7F6E"],["\\u6CB3\\u5DDD\\u540D\\u7A31","\\u6CB3\\u5DDD"],["\\u6A5F\\u95DC\\u540D\\u7A31","\\u7BA1\\u7406\\u6A5F\\u95DC"],["\\u578B\\u5F0F","\\u58E9\\u578B"],["\\u58E9\\u5830\\u9AD8","\\u58E9\\u9AD8\\uFF08\\u516C\\u5C3A\\uFF09"],["\\u529F\\u80FD","\\u7528\\u9014"]],CHART_MIN_DAYS:7,FOOT:{zh:"\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002",en:"An independent site, not affiliated with the government. All figures come from government open data.",ja:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",ko:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4."},MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],en:{RESERVOIRS:{"10201":"Shihmen Reservoir","10203":"Xishi Reservoir","10204":"Xinshan Reservoir","10205":"Feitsui Reservoir","10206":"Ronghua Dam","10211":"Qingtan Weir","10212":"Zhitan Dam","10401":"Baoshan Reservoir","10405":"Second Baoshan Reservoir","10501":"Yongheshan Reservoir","10503":"Dapu Reservoir","10601":"Mingde Reservoir","10802":"Luodong Weir","20101":"Liyutan Reservoir","20201":"Deji Reservoir","20202":"Shigang Dam","20405":"Shilin Weir","20501":"Wushe Reservoir","20502":"Sun Moon Lake Reservoir","20503":"Jiji Weir","20507":"Wujie Dam","20508":"Minghu Lower Reservoir","20509":"Hushan Reservoir","30301":"Renyitan Reservoir","30302":"Lantan Reservoir","30306":"Neipuzi Reservoir","30401":"Baihe Reservoir","30403":"Deyuanpi Reservoir","30501":"Wushantou Reservoir","30502":"Zengwen Reservoir","30503":"Nanhua Reservoir","30504":"Jingmian Reservoir","30601":"Hutoupi Reservoir","30602":"Yanshuipi Reservoir","30802":"Agongdian Reservoir","30803":"Fengshan Reservoir","31002":"Jiaxian Weir","31201":"Mudan Reservoir","31301":"Chenggong Reservoir","50102":"Xingren Reservoir","50103":"Dongwei Reservoir","50104":"Chikan Underground Reservoir","50105":"Xi\'an Reservoir","50106":"Qimei Reservoir","50108":"Xiaochi Reservoir","50109":"Wugou Pond","50201":"Taihu Reservoir","50202":"Tianpu Reservoir","50203":"Yangminghu Reservoir","50204":"Shanxi Reservoir","50205":"Ronghu Reservoir","50206":"Qingtian Reservoir","50207":"Jinsha Reservoir","50208":"Lianhu Reservoir","50209":"Linghu Reservoir","50210":"Xihu Reservoir","50212":"Jinhu Reservoir","50213":"Qionglin Reservoir","50214":"Lanhu Reservoir","50301":"Shengli Reservoir","50302":"Qiuguishan Reservoir","50303":"Zhuluo Dam","50304":"Chushuiwo Upper Dam","50305":"Chushuiwo Reservoir","50306":"Jinsha Reservoir (Matsu)","50307":"Jinsha No. 1 Reservoir","50308":"Banli Reservoir","50309":"Dongyong Reservoir","50310":"Houwo Reservoir"},REGIONS:{\\u5168\\u90E8:"All",\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South",\\u6771\\u90E8:"East",\\u96E2\\u5CF6:"Islands",\\u6F8E\\u6E56:"Penghu",\\u91D1\\u9580:"Kinmen",\\u99AC\\u7956:"Matsu"},COUNTIES:{\\u57FA\\u9686\\u5E02:"Keelung",\\u81FA\\u5317\\u5E02:"Taipei",\\u65B0\\u5317\\u5E02:"New Taipei",\\u6843\\u5712\\u5E02:"Taoyuan",\\u65B0\\u7AF9\\u5E02:"Hsinchu City",\\u65B0\\u7AF9\\u7E23:"Hsinchu County",\\u82D7\\u6817\\u7E23:"Miaoli",\\u81FA\\u4E2D\\u5E02:"Taichung",\\u5F70\\u5316\\u7E23:"Changhua",\\u5357\\u6295\\u7E23:"Nantou",\\u96F2\\u6797\\u7E23:"Yunlin",\\u5609\\u7FA9\\u5E02:"Chiayi City",\\u5609\\u7FA9\\u7E23:"Chiayi County",\\u81FA\\u5357\\u5E02:"Tainan",\\u9AD8\\u96C4\\u5E02:"Kaohsiung",\\u5C4F\\u6771\\u7E23:"Pingtung",\\u5B9C\\u862D\\u7E23:"Yilan",\\u82B1\\u84EE\\u7E23:"Hualien",\\u81FA\\u6771\\u7E23:"Taitung",\\u6F8E\\u6E56\\u7E23:"Penghu",\\u91D1\\u9580\\u7E23:"Kinmen",\\u9023\\u6C5F\\u7E23:"Lienchiang (Matsu)"},LIGHTS:{N:["Blue","Normal","Normal water supply"],G:["Green","Advisory","Advisory: tighter water allocation"],Y:["Yellow","Low pressure","Reduced pressure at off-peak hours"],O:["Orange","Cutbacks","Reduced supply to large users, pools, car washes"],R:["Red","Rationing","Rotating supply cuts by district, or fixed-point supply"]},DAM_TYPES:{\\u571F\\u77F3\\u58E9:"Earth and rockfill",\\u6EFE\\u58D3\\u5F0F\\u571F\\u77F3\\u58E9:"Rolled earth and rockfill",\\u6EFE\\u58D3\\u571F\\u77F3\\u58E9:"Rolled earth and rockfill",\\u571F\\u58E9:"Earthfill",\\u6EFE\\u58D3\\u5F0F\\u571F\\u58E9:"Rolled earthfill",\\u4E2D\\u592E\\u5FC3\\u5C64\\u5206\\u571F\\u58E9:"Zoned earthfill (central core)",\\u6DF7\\u51DD\\u571F\\u5FC3\\u7246\\u571F\\u58E9:"Earthfill with concrete core",\\u6DF7\\u51DD\\u571F\\u91CD\\u529B\\u58E9:"Concrete gravity",\\u6DF7\\u51DD\\u571F\\u62F1\\u58E9:"Concrete arch",\\u6DF7\\u51DD\\u571F\\u53CC\\u66F2\\u7DDA\\u62F1\\u58E9:"Concrete double-curvature arch",\\u62F1\\u5F62\\u91CD\\u529B\\u5F0F\\u6DF7\\u51DD\\u571F\\u58E9:"Concrete arch-gravity",\\u6DF7\\u51DD\\u571F\\u5830:"Concrete weir",\\u6DF7\\u51DD\\u571F\\u58E9\\u53CA\\u5806\\u77F3\\u58E9:"Concrete and rockfill"},PURPOSES:{\\u516C\\u5171\\u7D66\\u6C34:"Public water supply",\\u704C\\u6E89:"Irrigation",\\u89C0\\u5149:"Tourism",\\u767C\\u96FB:"Hydropower",\\u9632\\u6D2A:"Flood control",\\u5DE5\\u696D\\u7528\\u6C34:"Industrial water"}},ja:{RESERVOIRS:{"10201":"\\u77F3\\u9580\\u30C0\\u30E0","10203":"\\u897F\\u52E2\\u30C0\\u30E0","10204":"\\u65B0\\u5C71\\u30C0\\u30E0","10205":"\\u7FE1\\u7FE0\\u30C0\\u30E0","10206":"\\u6804\\u83EF\\u30C0\\u30E0","10211":"\\u9752\\u6F6D\\u5830","10212":"\\u76F4\\u6F6D\\u30C0\\u30E0","10401":"\\u5B9D\\u5C71\\u30C0\\u30E0","10405":"\\u5B9D\\u5C71\\u7B2C\\u4E8C\\u30C0\\u30E0","10501":"\\u6C38\\u548C\\u5C71\\u30C0\\u30E0","10503":"\\u5927\\u57D4\\u30C0\\u30E0","10601":"\\u660E\\u5FB3\\u30C0\\u30E0","10802":"\\u7F85\\u6771\\u5830","20101":"\\u9BC9\\u9B5A\\u6F6D\\u30C0\\u30E0","20201":"\\u5FB3\\u57FA\\u30C0\\u30E0","20202":"\\u77F3\\u5CA1\\u30C0\\u30E0","20405":"\\u58EB\\u6797\\u5830","20501":"\\u9727\\u793E\\u30C0\\u30E0","20502":"\\u65E5\\u6708\\u6F6D\\u30C0\\u30E0","20503":"\\u96C6\\u96C6\\u5830","20507":"\\u6B66\\u754C\\u30C0\\u30E0","20508":"\\u660E\\u6E56\\u4E0B\\u6C60\\u30C0\\u30E0","20509":"\\u6E56\\u5C71\\u30C0\\u30E0","30301":"\\u4EC1\\u7FA9\\u6F6D\\u30C0\\u30E0","30302":"\\u862D\\u6F6D\\u30C0\\u30E0","30306":"\\u5185\\u57D4\\u5B50\\u30C0\\u30E0","30401":"\\u767D\\u6CB3\\u30C0\\u30E0","30403":"\\u5FB3\\u5143\\u57E4\\u30C0\\u30E0","30501":"\\u70CF\\u5C71\\u982D\\u30C0\\u30E0","30502":"\\u66FD\\u6587\\u30C0\\u30E0","30503":"\\u5357\\u5316\\u30C0\\u30E0","30504":"\\u93E1\\u9762\\u30C0\\u30E0","30601":"\\u864E\\u982D\\u57E4\\u30C0\\u30E0","30602":"\\u5869\\u6C34\\u57E4\\u30C0\\u30E0","30802":"\\u963F\\u516C\\u5E97\\u30C0\\u30E0","30803":"\\u9CF3\\u5C71\\u30C0\\u30E0","31002":"\\u7532\\u4ED9\\u5830","31201":"\\u7261\\u4E39\\u30C0\\u30E0","31301":"\\u6210\\u529F\\u30C0\\u30E0","50102":"\\u8208\\u4EC1\\u30C0\\u30E0","50103":"\\u6771\\u885B\\u30C0\\u30E0","50104":"\\u8D64\\u5D01\\u5730\\u4E0B\\u30C0\\u30E0","50105":"\\u897F\\u5B89\\u30C0\\u30E0","50106":"\\u4E03\\u7F8E\\u30C0\\u30E0","50108":"\\u5C0F\\u6C60\\u30C0\\u30E0","50109":"\\u70CF\\u6E9D\\u8CAF\\u6C34\\u6C60","50201":"\\u592A\\u6E56\\u30C0\\u30E0","50202":"\\u7530\\u57D4\\u30C0\\u30E0","50203":"\\u967D\\u660E\\u6E56\\u30C0\\u30E0","50204":"\\u5C71\\u897F\\u30C0\\u30E0","50205":"\\u6804\\u6E56\\u30C0\\u30E0","50206":"\\u64CE\\u5929\\u30C0\\u30E0","50207":"\\u91D1\\u6C99\\u30C0\\u30E0","50208":"\\u84EE\\u6E56\\u30C0\\u30E0","50209":"\\u83F1\\u6E56\\u30C0\\u30E0","50210":"\\u897F\\u6E56\\u30C0\\u30E0","50212":"\\u91D1\\u6E56\\u30C0\\u30E0","50213":"\\u74CA\\u6797\\u30C0\\u30E0","50214":"\\u862D\\u6E56","50301":"\\u52DD\\u5229\\u30C0\\u30E0","50302":"\\u79CB\\u6842\\u5C71\\u30C0\\u30E0","50303":"\\u73E0\\u87BA\\u30C0\\u30E0","50304":"\\u5132\\u6C34\\u6C83\\u4E0A\\u30C0\\u30E0","50305":"\\u5132\\u6C34\\u6C83\\u30C0\\u30E0","50306":"\\u6D25\\u6C99\\u30C0\\u30E0","50307":"\\u6D25\\u6C99\\u4E00\\u53F7\\u30C0\\u30E0","50308":"\\u5742\\u91CC\\u30C0\\u30E0","50309":"\\u6771\\u6E67\\u30C0\\u30E0","50310":"\\u540E\\u6C83\\u30C0\\u30E0"},REGIONS:{\\u5168\\u90E8:"\\u3059\\u3079\\u3066",\\u5317\\u90E8:"\\u5317\\u90E8",\\u4E2D\\u90E8:"\\u4E2D\\u90E8",\\u5357\\u90E8:"\\u5357\\u90E8",\\u6771\\u90E8:"\\u6771\\u90E8",\\u96E2\\u5CF6:"\\u96E2\\u5CF6",\\u6F8E\\u6E56:"\\u6F8E\\u6E56",\\u91D1\\u9580:"\\u91D1\\u9580",\\u99AC\\u7956:"\\u99AC\\u7956"},COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"},LIGHTS:{N:["\\u9752\\u4FE1\\u53F7","\\u6C34\\u60C5\\u6B63\\u5E38","\\u6C34\\u60C5\\u6B63\\u5E38"],G:["\\u7DD1\\u4FE1\\u53F7","\\u6C34\\u60C5\\u6CE8\\u610F","\\u6C34\\u60C5\\u6CE8\\u610F\\uFF1A\\u6C34\\u6E90\\u306E\\u878D\\u901A\\u30FB\\u8ABF\\u6574\\u3092\\u5F37\\u5316"],Y:["\\u9EC4\\u4FE1\\u53F7","\\u6E1B\\u5727\\u7D66\\u6C34","\\u6E1B\\u5727\\u7D66\\u6C34\\uFF1A\\u4F7F\\u7528\\u306E\\u5C11\\u306A\\u3044\\u6642\\u9593\\u5E2F\\u306B\\u6C34\\u5727\\u3092\\u4E0B\\u3052\\u308B"],O:["\\u30AA\\u30EC\\u30F3\\u30B8\\u4FE1\\u53F7","\\u6E1B\\u91CF\\u7D66\\u6C34","\\u6E1B\\u91CF\\u7D66\\u6C34\\uFF1A\\u5927\\u53E3\\u5229\\u7528\\u8005\\u30FB\\u30D7\\u30FC\\u30EB\\u30FB\\u6D17\\u8ECA\\u306A\\u3069\\u3078\\u306E\\u7D66\\u6C34\\u3092\\u524A\\u6E1B"],R:["\\u8D64\\u4FE1\\u53F7","\\u533A\\u57DF\\u5225\\u7D66\\u6C34","\\u533A\\u57DF\\u5225\\u30FB\\u5B9A\\u70B9\\u7D66\\u6C34\\uFF1A\\u5730\\u533A\\u3054\\u3068\\u306E\\u8F2A\\u756A\\u65AD\\u6C34\\u3001\\u307E\\u305F\\u306F\\u7D66\\u6C34\\u6240\\u3067\\u306E\\u7D66\\u6C34"]},DAM_TYPES:{\\u571F\\u77F3\\u58E9:"\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0\\uFF08\\u571F\\u30FB\\u5CA9\\uFF09",\\u6EFE\\u58D3\\u5F0F\\u571F\\u77F3\\u58E9:"\\u8EE2\\u5727\\u5F0F\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0",\\u6EFE\\u58D3\\u571F\\u77F3\\u58E9:"\\u8EE2\\u5727\\u5F0F\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0",\\u571F\\u58E9:"\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u6EFE\\u58D3\\u5F0F\\u571F\\u58E9:"\\u8EE2\\u5727\\u5F0F\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u4E2D\\u592E\\u5FC3\\u5C64\\u5206\\u571F\\u58E9:"\\u4E2D\\u592E\\u30B3\\u30A2\\u578B\\u30BE\\u30FC\\u30F3\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u5FC3\\u7246\\u571F\\u58E9:"\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30B3\\u30A2\\u578B\\u30A2\\u30FC\\u30B9\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u91CD\\u529B\\u58E9:"\\u91CD\\u529B\\u5F0F\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u62F1\\u58E9:"\\u30A2\\u30FC\\u30C1\\u5F0F\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u53CC\\u66F2\\u7DDA\\u62F1\\u58E9:"\\u30C9\\u30FC\\u30E0\\u578B\\u30A2\\u30FC\\u30C1\\u5F0F\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0",\\u62F1\\u5F62\\u91CD\\u529B\\u5F0F\\u6DF7\\u51DD\\u571F\\u58E9:"\\u91CD\\u529B\\u5F0F\\u30A2\\u30FC\\u30C1\\u30C0\\u30E0",\\u6DF7\\u51DD\\u571F\\u5830:"\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u5830",\\u6DF7\\u51DD\\u571F\\u58E9\\u53CA\\u5806\\u77F3\\u58E9:"\\u30B3\\u30F3\\u30AF\\u30EA\\u30FC\\u30C8\\u30C0\\u30E0\\u30FB\\u30ED\\u30C3\\u30AF\\u30D5\\u30A3\\u30EB\\u30C0\\u30E0"},PURPOSES:{\\u516C\\u5171\\u7D66\\u6C34:"\\u4E0A\\u6C34\\u9053\\u7528\\u6C34",\\u704C\\u6E89:"\\u304B\\u3093\\u304C\\u3044\\u7528\\u6C34",\\u89C0\\u5149:"\\u89B3\\u5149",\\u767C\\u96FB:"\\u767A\\u96FB",\\u9632\\u6D2A:"\\u6D2A\\u6C34\\u8ABF\\u7BC0",\\u5DE5\\u696D\\u7528\\u6C34:"\\u5DE5\\u696D\\u7528\\u6C34"}},ko:{RESERVOIRS:{"10201":"\\uC2A4\\uBA3C \\uC800\\uC218\\uC9C0","10203":"\\uC2DC\\uC2A4 \\uC800\\uC218\\uC9C0","10204":"\\uC2E0\\uC0B0 \\uC800\\uC218\\uC9C0","10205":"\\uD398\\uC774\\uCD94\\uC774 \\uC800\\uC218\\uC9C0","10206":"\\uB8FD\\uD654 \\uB310","10211":"\\uCE6D\\uD0C4 \\uBCF4","10212":"\\uC988\\uD0C4 \\uB310","10401":"\\uBC14\\uC624\\uC0B0 \\uC800\\uC218\\uC9C0","10405":"\\uC81C2\\uBC14\\uC624\\uC0B0 \\uC800\\uC218\\uC9C0","10501":"\\uC735\\uD5C8\\uC0B0 \\uC800\\uC218\\uC9C0","10503":"\\uB2E4\\uD478 \\uC800\\uC218\\uC9C0","10601":"\\uBC0D\\uB354 \\uC800\\uC218\\uC9C0","10802":"\\uB904\\uB465 \\uBCF4","20101":"\\uB9AC\\uC704\\uD0C4 \\uC800\\uC218\\uC9C0","20201":"\\uB354\\uC9C0 \\uC800\\uC218\\uC9C0","20202":"\\uC2A4\\uAC15 \\uB310","20405":"\\uC2A4\\uB9B0 \\uBCF4","20501":"\\uC6B0\\uC11C \\uC800\\uC218\\uC9C0","20502":"\\uB974\\uC6E8\\uD0C4 \\uC800\\uC218\\uC9C0","20503":"\\uC9C0\\uC9C0 \\uBCF4","20507":"\\uC6B0\\uC81C \\uB310","20508":"\\uBC0D\\uD6C4 \\uD558\\uBD80 \\uC800\\uC218\\uC9C0","20509":"\\uD6C4\\uC0B0 \\uC800\\uC218\\uC9C0","30301":"\\uB7F0\\uC774\\uD0C4 \\uC800\\uC218\\uC9C0","30302":"\\uB780\\uD0C4 \\uC800\\uC218\\uC9C0","30306":"\\uB124\\uC774\\uD478\\uCBD4 \\uC800\\uC218\\uC9C0","30401":"\\uBC14\\uC774\\uD5C8 \\uC800\\uC218\\uC9C0","30403":"\\uB354\\uC704\\uC548\\uD53C \\uC800\\uC218\\uC9C0","30501":"\\uC6B0\\uC0B0\\uD130\\uC6B0 \\uC800\\uC218\\uC9C0","30502":"\\uCA61\\uC6D0 \\uC800\\uC218\\uC9C0","30503":"\\uB09C\\uD654 \\uC800\\uC218\\uC9C0","30504":"\\uC9D5\\uBA90 \\uC800\\uC218\\uC9C0","30601":"\\uD6C4\\uD130\\uC6B0\\uD53C \\uC800\\uC218\\uC9C0","30602":"\\uC60C\\uC218\\uC774\\uD53C \\uC800\\uC218\\uC9C0","30802":"\\uC544\\uAD81\\uB3AC \\uC800\\uC218\\uC9C0","30803":"\\uD391\\uC0B0 \\uC800\\uC218\\uC9C0","31002":"\\uC790\\uC174 \\uBCF4","31201":"\\uBB34\\uB2E8 \\uC800\\uC218\\uC9C0","31301":"\\uCCAD\\uAD81 \\uC800\\uC218\\uC9C0","50102":"\\uC2F1\\uB7F0 \\uC800\\uC218\\uC9C0","50103":"\\uB465\\uC6E8\\uC774 \\uC800\\uC218\\uC9C0","50104":"\\uCE20\\uCE78 \\uC9C0\\uD558 \\uB310","50105":"\\uC2DC\\uC548 \\uC800\\uC218\\uC9C0","50106":"\\uCE58\\uBA54\\uC774 \\uC800\\uC218\\uC9C0","50108":"\\uC0E4\\uC624\\uCE20 \\uC800\\uC218\\uC9C0","50109":"\\uC6B0\\uAC70\\uC6B0 \\uC800\\uC218\\uC9C0","50201":"\\uD0C0\\uC774\\uD6C4 \\uC800\\uC218\\uC9C0","50202":"\\uD188\\uD478 \\uC800\\uC218\\uC9C0","50203":"\\uC591\\uBC0D\\uD6C4 \\uC800\\uC218\\uC9C0","50204":"\\uC0B0\\uC2DC \\uC800\\uC218\\uC9C0","50205":"\\uB8FD\\uD6C4 \\uC800\\uC218\\uC9C0","50206":"\\uCE6D\\uD188 \\uC800\\uC218\\uC9C0","50207":"\\uC9C4\\uC0AC \\uC800\\uC218\\uC9C0","50208":"\\uB844\\uD6C4 \\uC800\\uC218\\uC9C0","50209":"\\uB9C1\\uD6C4 \\uC800\\uC218\\uC9C0","50210":"\\uC2DC\\uD6C4 \\uC800\\uC218\\uC9C0","50212":"\\uC9C4\\uD6C4 \\uC800\\uC218\\uC9C0","50213":"\\uCDA9\\uB9B0 \\uC800\\uC218\\uC9C0","50214":"\\uB780\\uD6C4","50301":"\\uC131\\uB9AC \\uC800\\uC218\\uC9C0","50302":"\\uCD94\\uAD6C\\uC774\\uC0B0 \\uC800\\uC218\\uC9C0","50303":"\\uC8FC\\uB904 \\uC800\\uC218\\uC9C0","50304":"\\uCD94\\uC218\\uC774\\uC6CC \\uC0C1\\uBD80 \\uC800\\uC218\\uC9C0","50305":"\\uCD94\\uC218\\uC774\\uC6CC \\uC800\\uC218\\uC9C0","50306":"\\uC9C4\\uC0AC(\\u6D25\\u6C99) \\uC800\\uC218\\uC9C0","50307":"\\uC9C4\\uC0AC 1\\uD638 \\uC800\\uC218\\uC9C0","50308":"\\uBC18\\uB9AC \\uC800\\uC218\\uC9C0","50309":"\\uB465\\uC735 \\uC800\\uC218\\uC9C0","50310":"\\uD5C8\\uC6B0\\uC6CC \\uC800\\uC218\\uC9C0"},REGIONS:{\\u5168\\u90E8:"\\uC804\\uCCB4",\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80",\\u6771\\u90E8:"\\uB3D9\\uBD80",\\u96E2\\u5CF6:"\\uC12C \\uC9C0\\uC5ED",\\u6F8E\\u6E56:"\\uD391\\uD6C4",\\u91D1\\u9580:"\\uC9C4\\uBA3C",\\u99AC\\u7956:"\\uB9C8\\uCB48"},COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},LIGHTS:{N:["\\uD30C\\uB780\\uBD88","\\uC815\\uC0C1","\\uBB3C \\uC218\\uAE09 \\uC815\\uC0C1"],G:["\\uCD08\\uB85D\\uBD88","\\uC8FC\\uC758","\\uBB3C \\uC218\\uAE09 \\uC8FC\\uC758: \\uC218\\uC6D0 \\uC870\\uC815 \\uAC15\\uD654"],Y:["\\uB178\\uB780\\uBD88","\\uAC10\\uC555 \\uAE09\\uC218","\\uAC10\\uC555 \\uAE09\\uC218: \\uC0AC\\uC6A9\\uB7C9\\uC774 \\uC801\\uC740 \\uC2DC\\uAC04\\uB300\\uC5D0 \\uC218\\uC555\\uC744 \\uB0AE\\uCDA4"],O:["\\uC8FC\\uD669\\uBD88","\\uAC10\\uB7C9 \\uAE09\\uC218","\\uAC10\\uB7C9 \\uAE09\\uC218: \\uB300\\uB7C9 \\uC0AC\\uC6A9\\uC790\\xB7\\uC218\\uC601\\uC7A5\\xB7\\uC138\\uCC28\\uC7A5 \\uB4F1\\uC758 \\uAE09\\uC218\\uB97C \\uC904\\uC784"],R:["\\uBE68\\uAC04\\uBD88","\\uAD6C\\uC5ED\\uBCC4 \\uAE09\\uC218","\\uAD6C\\uC5ED\\uBCC4\\xB7\\uC9C0\\uC815 \\uC7A5\\uC18C \\uAE09\\uC218: \\uC9C0\\uC5ED\\uBCC4\\uB85C \\uB3CC\\uC544\\uAC00\\uBA70 \\uB2E8\\uC218\\uD558\\uAC70\\uB098 \\uAE09\\uC218\\uC18C\\uC5D0\\uC11C \\uAE09\\uC218"]},DAM_TYPES:{\\u571F\\u77F3\\u58E9:"\\uD544\\uB310(\\uD759\\xB7\\uC554\\uC11D)",\\u6EFE\\u58D3\\u5F0F\\u571F\\u77F3\\u58E9:"\\uB2E4\\uC9D0\\uC2DD \\uD544\\uB310",\\u6EFE\\u58D3\\u571F\\u77F3\\u58E9:"\\uB2E4\\uC9D0\\uC2DD \\uD544\\uB310",\\u571F\\u58E9:"\\uD759\\uB310",\\u6EFE\\u58D3\\u5F0F\\u571F\\u58E9:"\\uB2E4\\uC9D0\\uC2DD \\uD759\\uB310",\\u4E2D\\u592E\\u5FC3\\u5C64\\u5206\\u571F\\u58E9:"\\uC911\\uC2EC \\uCF54\\uC5B4\\uD615 \\uC874 \\uD759\\uB310",\\u6DF7\\u51DD\\u571F\\u5FC3\\u7246\\u571F\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uC2EC\\uBCBD \\uD759\\uB310",\\u6DF7\\u51DD\\u571F\\u91CD\\u529B\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uC911\\uB825\\uC2DD \\uB310",\\u6DF7\\u51DD\\u571F\\u62F1\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uC544\\uCE58\\uB310",\\u6DF7\\u51DD\\u571F\\u53CC\\u66F2\\u7DDA\\u62F1\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uB3D4\\uD615 \\uC544\\uCE58\\uB310",\\u62F1\\u5F62\\u91CD\\u529B\\u5F0F\\u6DF7\\u51DD\\u571F\\u58E9:"\\uC911\\uB825\\uC2DD \\uC544\\uCE58\\uB310",\\u6DF7\\u51DD\\u571F\\u5830:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uBCF4",\\u6DF7\\u51DD\\u571F\\u58E9\\u53CA\\u5806\\u77F3\\u58E9:"\\uCF58\\uD06C\\uB9AC\\uD2B8 \\uB310\\xB7\\uC11D\\uAD34\\uB310"},PURPOSES:{\\u516C\\u5171\\u7D66\\u6C34:"\\uC0DD\\uD65C\\uC6A9\\uC218",\\u704C\\u6E89:"\\uB18D\\uC5C5\\uC6A9\\uC218",\\u89C0\\u5149:"\\uAD00\\uAD11",\\u767C\\u96FB:"\\uBC1C\\uC804",\\u9632\\u6D2A:"\\uD64D\\uC218 \\uC870\\uC808",\\u5DE5\\u696D\\u7528\\u6C34:"\\uACF5\\uC5C5\\uC6A9\\uC218"}}};var Q=e=>e.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function G(e,t){let a=Math.abs(e),r=a.toFixed(t),l=a*10**t,n=l-Math.floor(l);if(n<.4999||n>.5001)return r;let s=Math.abs(e).toFixed(Math.min(100,t+30)),h=s.slice(s.indexOf(".")+1+t);if(/^50*$/.test(h)){let i=s.slice(0,s.indexOf(".")+(t?1+t:0));r=Number(i.replace(".","").slice(-1))%2===0?i:Math.abs(e).toFixed(t)}return r}function be(e,t=6){if(t===6&&e>=1e-4&&e<1e6){let h=String(e);if(!h.includes("e")&&h.replace(".","").replace(/^0+/,"").length<=6)return h;let i=Math.floor(Math.log10(e));10**i>e?i--:10**(i+1)<=e&&i++;let p=G(e,5-i);if(p.indexOf(".")<0?p.length<=6:p.indexOf(".")<=6)return p.includes(".")&&(p=p.replace(/0+$/,"").replace(/\\.$/,"")),p}if(e===0)return Object.is(e,-0)?"-0":"0";if(!Number.isFinite(e))return e>0?"inf":e<0?"-inf":"nan";let a=e<0;e=Math.abs(e);let[r,l]=e.toExponential(t-1).split("e"),n=Number(l),s;return n>=-4&&n<t?(s=G(e,t-1-n),s.includes(".")&&(s=s.replace(/0+$/,"").replace(/\\.$/,""))):s=(r.includes(".")?r.replace(/0+$/,"").replace(/\\.$/,""):r)+"e"+(n<0?"-":"+")+String(Math.abs(n)).padStart(2,"0"),(a?"-":"")+s}var ne=new Map;function N(e,t){let a=ne.get(t);if(!a){if(a=t.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!a)throw new Error("fmt spec "+t);ne.set(t,a)}let[,r,l,n,s,h]=a,i,p=e<0||Object.is(e,-0);if(h==="f"||h==="%"){let f=h==="%"?e*100:e;if(i=G(f,s===void 0?6:Number(s)),p=f>0||f===0&&!Object.is(f,-0)?!1:f<0&&Number(i.replace(/[^1-9]/g,""))!==0?!0:Object.is(f,-0)||f<0,n){let[d,$]=i.split(".");i=Q(d)+($!==void 0?"."+$:"")}h==="%"&&(i+="%")}else if(h==="g"){if(i=be(Math.abs(e),s===void 0?6:Math.max(1,Number(s))),n){let[f,d]=i.split(".");i=(f.includes("e")?f:Q(f))+(d!==void 0?"."+d:"")}}else{if(!Number.isInteger(e))throw new Error("fmt int "+e+" "+t);i=String(Math.abs(e)),n&&(i=Q(i))}return p&&(i="-"+i),l&&i.length<Number(l)&&(i=r?p?"-"+i.slice(1).padStart(Number(l)-1,"0"):i.padStart(Number(l),"0"):i.padStart(Number(l))),i}var Se=/[&<>"\']/,c=e=>Se.test(e=String(e))?e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):e;function ae(e,t=0){let a=G(e,t),r=+((e<0?"-":"")+a);return r}function ie(e){if(!e)return[];let t=e.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(r=>r.length);if(!t.length)return[];let a=se(t[0]);return t.slice(1).map(r=>{let l=se(r),n={};return a.forEach((s,h)=>n[s]=l[h]===void 0?"":l[h]),n})}function se(e){if(!e.includes(\'"\'))return e.split(",");let t=[],a="",r=!1;for(let l=0;l<e.length;l++){let n=e[l];r?n===\'"\'?e[l+1]===\'"\'?(a+=\'"\',l++):r=!1:a+=n:n===\'"\'?r=!0:n===","?(t.push(a),a=""):a+=n}return t.push(a),t}var J=class e{constructor(t,a,r){let l=new Date(Date.UTC(t,a-1,r));this.t=l,this.year=l.getUTCFullYear(),this.month=l.getUTCMonth()+1,this.day=l.getUTCDate()}static iso(t){let[a,r,l]=t.slice(0,10).split("-").map(Number),n=new e(a,r,l);if(n.month!==r||n.day!==l)throw new Error("bad date "+t);return n}weekday(){return(this.t.getUTCDay()+6)%7}add(t){return e.fromT(this.t.getTime()+t*864e5)}static fromT(t){let a=new Date(t);return new e(a.getUTCFullYear(),a.getUTCMonth()+1,a.getUTCDate())}key(){return this.t.getTime()}isoformat(){return`${String(this.year).padStart(4,"0")}-${String(this.month).padStart(2,"0")}-${String(this.day).padStart(2,"0")}`}replaceYear(t){let a=new e(t,this.month,this.day);return a.month===this.month?a:null}};var{ISLAND_COUNTY:re,TANK:q,LIGHTS:oe,INFO_FIELDS:Re,CHART_MIN_DAYS:Z,FOOT:V,MON:ue}=z,ee=e=>typeof e=="number",P=(e,t=0)=>e==null?"\\u2013":N(e,`,.${t}f`),A=e=>P(e,e!=null&&e<100?1:0);function te(e){if(e==null)return"\\u2013";let t=e/100;return P(t,t<10?2:1)}var de=e=>e?`${ue[Number(e.slice(5,7))-1]} ${Number(e.slice(8,10))}, ${e.slice(11,16)}`:"",B=e=>e?`${ue[Number(e.slice(5,7))-1]} ${Number(e.slice(8,10))}`:"",he=e=>e?`${Number(e.slice(5,7))}/${Number(e.slice(8,10))} ${e.slice(11,16)}`:"",le=e=>ee(e.percent)&&e.percent>=0&&!e.suspect,M=(e,t,a,r,l)=>e==="en"?a:e==="ja"?r:e==="ko"?l:t,Ne=e=>String(e),H=e=>e!=null&&e!==""&&e!==0&&e!==!1;function we(e,t){if(re[e.region]!==void 0)return re[e.region];let r=[...(t||{}).\\u9109\\u93AE\\u5E02\\u5340\\u540D\\u7A31||""].slice(0,3).join("").replace(/\u5DFF/g,"\\u5E02").replace(/\u53F0/g,"\\u81FA");return r.endsWith("\\u5E02")||r.endsWith("\\u7E23")?r:null}var R=e=>z[e],ce=(e,t)=>e==="zh"?t.name:R(e).RESERVOIRS[String(t.id)]!==void 0?R(e).RESERVOIRS[String(t.id)]:t.name,Te=(e,t)=>String(t||"").replace(/,/g,"\\u3001").split("\\u3001").filter(a=>a.trim()).map(a=>R(e).PURPOSES[a.trim()]!==void 0?R(e).PURPOSES[a.trim()]:a.trim()).join(e==="ja"?"\\u3001":", ");function fe(e,t,a){let r=JSON.parse(e);for(let n of r.reservoirs)ee(n.percent)&&!n.suspect&&(n.percent=Math.min(n.percent,100)),ee(n.last_year_percent)&&(n.last_year_percent=Math.min(n.last_year_percent,100));let l={};if(a)for(let n of JSON.parse(a.replace(/^\uFEFF/,"")))l[String(n.\\u6C34\\u5EAB\\u4EE3\\u78BC)]=n;return{latest:r,info:l,history:t}}function pe(e,t){let a=[],r=e.split(`\n`),l=","+t+",",n=[r[0],...r.filter(s=>s.slice(10,11+l.length-1)===l)].join(`\n`);for(let s of ie(n)){if(s.id!==t)continue;let h=s.percent||"0",i=Number(h.trim());h.trim()===""||Number.isNaN(i)||i<0||i>105?s.percent="":i>100&&(s.percent="100"),a.push(s)}return a}function Me(e,t){let a=t==="en",r=e.filter(o=>o.percent);if(e=r.slice(-30),e.length<Z)return"";let l=new Map(r.map(o=>[o.date,Number(o.percent)])),n=e.map(o=>J.iso(o.date)),s=e.map(o=>Number(o.percent)),h=n.map(o=>{let y=o.replaceYear(o.year-1)||o.add(-365);return l.has(y.isoformat())?l.get(y.isoformat()):null}),i=h.filter(o=>o!==null).length>=Z,p=s.concat(i?h.filter(o=>o!==null):[]),f=Math.min(...p),d=Math.max(...p);f=Math.max(0,Math.floor(Math.trunc(f)/10)*10),d=Math.min(110,-Math.floor(-Math.trunc(d+.999)/10)*10),d-f<20&&(f=Math.max(0,d-20),d=f+20);let $=420,O=220,v=46,b=12,E=12,_=26,W=n[0],g=Math.max(1,Math.round((n[n.length-1].key()-W.key())/864e5)),C=o=>v+($-v-b)*Math.round((o.key()-W.key())/864e5)/g,w=o=>E+(O-E-_)*(d-o)/(d-f),D=o=>{let y=[],L="M";return n.forEach((F,T)=>{let Y=o[T];if(Y===null){L="M";return}y.push(`${L}${N(C(F),".1f")},${N(w(Y),".1f")}`),L="L"}),y.join(" ")},U=d-f<=40?10:20,I="";for(let o=f;o<d+1;o+=U)I+=`<line x1="${v}" x2="${$-b}" y1="${N(w(o),".1f")}" y2="${N(w(o),".1f")}" class="g"/><text x="${v-5}" y="${N(w(o)+4,".1f")}" text-anchor="end">${o}%</text>`;let k=[...new Set([0,Math.floor(n.length/2),n.length-1])].sort((o,y)=>o-y).map(o=>`<text x="${N(C(n[o]),".1f")}" y="${O-8}" text-anchor="${o===0?"start":o===n.length-1?"end":"middle"}">${a?B(n[o].isoformat()):`${n[o].month}/${n[o].day}`}</text>`).join(""),j=i?`<path d="${D(h)}" class="ly"/>`:"",K=`<circle cx="${N(C(n[n.length-1]),".1f")}" cy="${N(w(s[s.length-1]),".1f")}" r="4" class="dot"/>`,u=i?`<p class="legend"><span class="k now"></span>${M(t,"\\u4ECA\\u5E74","This year","\\u4ECA\\u5E74","\\uC62C\\uD574")}<span class="k ly"></span>${M(t,"\\u53BB\\u5E74\\u540C\\u671F","Same day last year","\\u524D\\u5E74\\u540C\\u65E5","\\uC791\\uB144 \\uAC19\\uC740 \\uB0A0")}</p>`:"",m=n.length,S=M(t,`\\u904E\\u53BB ${m} \\u5929\\u84C4\\u6C34\\u7387`,`Storage over the last ${m} days`,`\\u904E\\u53BB${m}\\u65E5\\u9593\\u306E\\u8CAF\\u6C34\\u7387`,`\\uCD5C\\uADFC ${m}\\uC77C \\uC800\\uC218\\uC728`);return`<section class="box"><h2>${S}</h2>${u}<svg class="chart" viewBox="0 0 ${$} ${O}" role="img" aria-label="${S}">${I}${j}<path d="${D(s)}" class="line"/>${K}${k}</svg></section>`}var Oe=(e,t)=>t?B(e):`${Number(e.slice(5,7))}/${Number(e.slice(8,10))}`;function Ee(e,t){let a=t==="en";if(e=e.filter(f=>f.percent).slice(-30),e.length<2)return"";let r=a?te:A,l=a?f=>P(f/100,2):f=>P(f,1),n=[...e].reverse().map(f=>`<tr><td>${Oe(f.date,a)}</td><td class="n">${N(Number(f.percent),".1f")}%</td><td class="n">${f.storage?r(Number(f.storage)):"\\u2013"}</td><td class="n">${f.inflow_daily?l(Number(f.inflow_daily)):"\\u2013"}</td></tr>`).join(""),s,h,i,p=e.length;return a?(s=`<table><tr><th>Date</th><th class="n">Storage %</th><th class="n">Storage</th><th class="n">Inflow</th></tr>${n}</table><p class="lead">Storage and inflow in million m\\xB3</p>`,h="Daily figures",i=`Storage over the last ${p} days`):t==="ja"?(s=`<table><tr><th>\\u65E5\\u4ED8</th><th class="n">\\u8CAF\\u6C34\\u7387</th><th class="n">\\u8CAF\\u6C34\\u91CF</th><th class="n">\\u6D41\\u5165\\u91CF</th></tr>${n}</table><p class="lead">\\u8CAF\\u6C34\\u91CF\\u30FB\\u6D41\\u5165\\u91CF\\u306E\\u5358\\u4F4D\\uFF1A\\u4E07m\\xB3\\uFF08\\u7D041\\u4E07\\u30C8\\u30F3\\uFF09</p>`,h="\\u65E5\\u5225\\u306E\\u6570\\u5024\\u3092\\u898B\\u308B",i=`\\u76F4\\u8FD1${p}\\u65E5\\u9593\\u306E\\u8CAF\\u6C34\\u7387`):t==="ko"?(s=`<table><tr><th>\\uB0A0\\uC9DC</th><th class="n">\\uC800\\uC218\\uC728</th><th class="n">\\uC800\\uC218\\uB7C9</th><th class="n">\\uC720\\uC785\\uB7C9</th></tr>${n}</table><p class="lead">\\uC800\\uC218\\uB7C9\\xB7\\uC720\\uC785\\uB7C9 \\uB2E8\\uC704: \\uB9CC m\\xB3(\\uC57D 1\\uB9CC \\uD1A4)</p>`,h="\\uC77C\\uBCC4 \\uC218\\uCE58 \\uBCF4\\uAE30",i=`\\uCD5C\\uADFC ${p}\\uC77C \\uC800\\uC218\\uC728`):(s=`<table><tr><th>\\u65E5\\u671F</th><th class="n">\\u84C4\\u6C34\\u7387</th><th class="n">\\u84C4\\u6C34\\u91CF</th><th class="n">\\u9032\\u6C34\\u91CF</th></tr>${n}</table><p class="lead">\\u84C4\\u6C34\\u91CF\\u3001\\u9032\\u6C34\\u91CF\\u55AE\\u4F4D\\uFF1A\\u842C\\u7ACB\\u65B9\\u516C\\u5C3A\\uFF08\\u7D04\\u842C\\u5678\\uFF09</p>`,h="\\u770B\\u6BCF\\u65E5\\u6578\\u5B57",i=`\\u6700\\u8FD1 ${p} \\u5929\\u84C4\\u6C34\\u7387`),p>=Z?`<section class="box"><details><summary>${h}</summary>${s}</details></section>`:`<section class="box"><h2>${i}</h2>${s}</section>`}var Ce=[["water_level","\\u6C34\\u4F4D","Water level","\\u6C34\\u4F4D","\\uC218\\uC704","\\u516C\\u5C3A","m","m","m",2,!1],["full_level","\\u6EFF\\u6C34\\u4F4D","Full level","\\u6E80\\u6C34\\u4F4D","\\uB9CC\\uC218\\uC704","\\u516C\\u5C3A","m","m","m",1,!1],["inflow_daily","\\u6628\\u65E5\\u9032\\u6C34\\u91CF","Inflow yesterday","\\u524D\\u65E5\\u306E\\u6D41\\u5165\\u91CF","\\uC5B4\\uC81C \\uC720\\uC785\\uB7C9","\\u842C\\u5678","million m\\xB3","\\u4E07m\\xB3","\\uB9CC m\\xB3",1,!0],["outflow_daily","\\u6628\\u65E5\\u53D6\\u7528\\u91CF","Drawn yesterday","\\u524D\\u65E5\\u306E\\u53D6\\u6C34\\u91CF","\\uC5B4\\uC81C \\uCDE8\\uC218\\uB7C9","\\u842C\\u5678","million m\\xB3","\\u4E07m\\xB3","\\uB9CC m\\xB3",1,!0],["rainfall_daily","\\u6628\\u65E5\\u96C6\\u6C34\\u5340\\u96E8\\u91CF","Catchment rain yesterday","\\u524D\\u65E5\\u306E\\u6D41\\u57DF\\u96E8\\u91CF","\\uC5B4\\uC81C \\uC720\\uC5ED \\uAC15\\uC6B0\\uB7C9","\\u6BEB\\u7C73","mm","mm","mm",1,!1],["inflow_cms","\\u76EE\\u524D\\u9032\\u6C34","Inflow now","\\u73FE\\u5728\\u306E\\u6D41\\u5165\\u91CF","\\uD604\\uC7AC \\uC720\\uC785\\uB7C9","\\u7ACB\\u65B9\\u516C\\u5C3A/\\u79D2","m\\xB3/s","m\\xB3/s","m\\xB3/s",1,!1]];function me(e,t,a,r,l,n,s){let h=s==="en",i=s==="ja",p=s==="ko",f=e.id,d=ce(s,e),$=s==="zh"?e.region:R(s).REGIONS[e.region]!==void 0?R(s).REGIONS[e.region]:e.region,O=h?de(e.observed_at)||B(e.daily_date):he(e.observed_at)||(e.daily_date||"").slice(5).replace(/-/g,"/"),v,b,E,_;if(le(e)){let u=e.percent,m=N(u,".1f");h?(v=`${d} Water Level, Storage & % Full | Taiwan Data`,b=`Live water level, effective storage and percent full for ${d}, Taiwan, with the recent storage trend. Updated hourly from Water Resources Agency open data.`):i?(v=`${d}\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u6C34\\u4F4D\\u30FB\\u8CAF\\u6C34\\u91CF\\u30FB\\u8CAF\\u6C34\\u7387\\uFF5CTaiwan Data`,b=`\\u53F0\\u6E7E\\u30FB${d}\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u6C34\\u4F4D\\u3001\\u6709\\u52B9\\u8CAF\\u6C34\\u91CF\\u3001\\u8CAF\\u6C34\\u7387\\u3068\\u6700\\u8FD1\\u306E\\u8CAF\\u6C34\\u7387\\u306E\\u63A8\\u79FB\\u3002\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u304B\\u3089\\u6BCE\\u6642\\u66F4\\u65B0\\u3002`):p?(v=`${d} \\uC2E4\\uC2DC\\uAC04 \\uC218\\uC704\\xB7\\uC800\\uC218\\uB7C9\\xB7\\uC800\\uC218\\uC728 | Taiwan Data`,b=`\\uB300\\uB9CC ${d}\\uC758 \\uC2E4\\uC2DC\\uAC04 \\uC218\\uC704, \\uC720\\uD6A8\\uC800\\uC218\\uB7C9, \\uC800\\uC218\\uC728\\uACFC \\uCD5C\\uADFC \\uC800\\uC218\\uC728 \\uCD94\\uC774. \\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uB85C \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8.`):(v=`${d}\\u5373\\u6642\\u6C34\\u4F4D\\u3001\\u84C4\\u6C34\\u91CF\\u8207\\u84C4\\u6C34\\u7387\\uFF5CTaiwan Data`,b=`${d}\\u7684\\u5373\\u6642\\u6C34\\u4F4D\\u3001\\u6709\\u6548\\u84C4\\u6C34\\u91CF\\u8207\\u84C4\\u6C34\\u7387\\uFF0C\\u4EE5\\u53CA\\u8FD1\\u671F\\u84C4\\u6C34\\u7387\\u8B8A\\u5316\\u3002\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\uFF0C\\u8CC7\\u6599\\u4F86\\u81EA\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72\\u3002`);let S=(e.observed_at||"").slice(0,10),o=a.filter(T=>T.percent&&T.date<S),y="";if(o.length){let T=ae(u-Number(o[o.length-1].percent),1),[Y,X]=T>0?["up","\\u25B2"]:T<0?["down","\\u25BC"]:["flat","\\u25B6"];y=`<span class="delta">${M(s,"\\u6BD4\\u6628\\u5929","vs yesterday","\\u524D\\u65E5\\u6BD4","\\uC804\\uC77C \\uB300\\uBE44")} <b class="${Y}">${X} ${N(Math.abs(T),".1f")}%</b></span>`}let L=Math.max(0,Math.min(100,u)),F=(q.find(([T])=>u>=T)||q[q.length-1])[1];_=`<div class="tank${u>=58?" deep":""}" style="--p:${N(L,".1f")}%;--wc:${F}"><div class="pct">${m}<small>%</small></div>${y}</div>`,E=h?`<div class="lead">Effective storage ${te(e.storage)} / ${te(e.capacity)} million m\\xB3</div>`:i?`<div class="lead">\\u6709\\u52B9\\u8CAF\\u6C34\\u91CF ${A(e.storage)} / ${A(e.capacity)} \\u4E07m\\xB3</div>`:p?`<div class="lead">\\uC720\\uD6A8\\uC800\\uC218\\uB7C9 ${A(e.storage)} / ${A(e.capacity)}\\uB9CC m\\xB3</div>`:`<div class="lead">\\u6709\\u6548\\u84C4\\u6C34\\u91CF ${A(e.storage)} / ${A(e.capacity)} \\u842C\\u7ACB\\u65B9\\u516C\\u5C3A</div>`}else{let u;h?(v=`${d} Live Conditions | Taiwan Data`,b=`Water level, inflow and facts for ${d}, Taiwan. Updated hourly from Water Resources Agency open data.`,u=e.suspect?"The official figure looks wrong, so storage % is hidden for now":"The Water Resources Agency doesn\'t publish a storage % for this reservoir"):i?(v=`${d}\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u6C34\\u60C5\\uFF5CTaiwan Data`,b=`\\u53F0\\u6E7E\\u30FB${d}\\u306E\\u6C34\\u4F4D\\u3001\\u6D41\\u5165\\u91CF\\u3001\\u57FA\\u672C\\u30C7\\u30FC\\u30BF\\u3002\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u304B\\u3089\\u6BCE\\u6642\\u66F4\\u65B0\\u3002`,u=e.suspect?"\\u516C\\u5F0F\\u5024\\u306B\\u8AA4\\u308A\\u306E\\u53EF\\u80FD\\u6027\\u304C\\u3042\\u308B\\u305F\\u3081\\u3001\\u8CAF\\u6C34\\u7387\\u3092\\u4E00\\u6642\\u7684\\u306B\\u8868\\u793A\\u3057\\u3066\\u3044\\u307E\\u305B\\u3093":"\\u6C34\\u5229\\u7F72\\u306F\\u3053\\u306E\\u30C0\\u30E0\\u306E\\u8CAF\\u6C34\\u7387\\u3092\\u516C\\u8868\\u3057\\u3066\\u3044\\u307E\\u305B\\u3093"):p?(v=`${d} \\uC2E4\\uC2DC\\uAC04 \\uC218\\uBB38 \\uD604\\uD669 | Taiwan Data`,b=`\\uB300\\uB9CC ${d}\\uC758 \\uC218\\uC704, \\uC720\\uC785\\uB7C9, \\uAE30\\uBCF8 \\uC815\\uBCF4. \\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uB85C \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8.`,u=e.suspect?"\\uACF5\\uC2DD \\uC218\\uCE58\\uC5D0 \\uC624\\uB958 \\uAC00\\uB2A5\\uC131\\uC774 \\uC788\\uC5B4 \\uC800\\uC218\\uC728\\uC744 \\uC7A0\\uC2DC \\uD45C\\uC2DC\\uD558\\uC9C0 \\uC54A\\uC2B5\\uB2C8\\uB2E4":"\\uC218\\uB9AC\\uC11C\\uB294 \\uC774 \\uC800\\uC218\\uC9C0\\uC758 \\uC800\\uC218\\uC728\\uC744 \\uACF5\\uAC1C\\uD558\\uC9C0 \\uC54A\\uC2B5\\uB2C8\\uB2E4"):(v=`${d}\\u5373\\u6642\\u6C34\\u60C5\\uFF5CTaiwan Data`,b=`${d}\\u7684\\u6C34\\u4F4D\\u3001\\u9032\\u51FA\\u6C34\\u91CF\\u8207\\u57FA\\u672C\\u8CC7\\u6599\\uFF0C\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\uFF0C\\u8CC7\\u6599\\u4F86\\u81EA\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72\\u3002`,u=e.suspect?"\\u5B98\\u65B9\\u6578\\u5B57\\u7591\\u4F3C\\u6709\\u8AA4\\uFF0C\\u66AB\\u4E0D\\u986F\\u793A\\u84C4\\u6C34\\u7387":"\\u6C34\\u5229\\u7F72\\u76EE\\u524D\\u6C92\\u6709\\u63D0\\u4F9B\\u9019\\u5EA7\\u6C34\\u5EAB\\u7684\\u84C4\\u6C34\\u7387"),E=`<div class="pct none">${u}</div>`,_=""}let W=[];for(let[u,m,S,o,y,L,F,T,Y,X,ve]of Ce)if(e[u]!==null&&e[u]!==void 0){let ge=h&&ve?P(e[u]/100,2):P(e[u],X);W.push(`<div><dt>${M(s,m,S,o,y)}</dt><dd>${ge}<small>${M(s,L,F,T,Y)}</small></dd></div>`)}let g=we(e,t),C="",w=r&&g&&r.counties?r.counties[g]:void 0;if(w!==void 0&&oe[w]){let[u,m,S]=oe[w],o=r.published||"";if(h){[u,m]=R("en").LIGHTS[w];let y=R("en").COUNTIES[g]!==void 0?R("en").COUNTIES[g]:g;C=`<section class="box"><h2>${c(y)} water alert</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${m} (${u} light)</b>  <span class="lead">Water Resources Agency, ${c(B(o))}</span></span></div></section>`}else if(i){[u,m]=R("ja").LIGHTS[w];let y=R("ja").COUNTIES[g]!==void 0?R("ja").COUNTIES[g]:g;C=`<section class="box"><h2>${c(y)}\\u306E\\u6C34\\u60C5\\u4FE1\\u53F7</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${m}\\uFF08${u}\\uFF09</b>\\u3000<span class="lead">\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72 ${c(o)} \\u767A\\u8868</span></span></div></section>`}else if(p){[u,m]=R("ko").LIGHTS[w];let y=R("ko").COUNTIES[g]!==void 0?R("ko").COUNTIES[g]:g;C=`<section class="box"><h2>${c(y)} \\uBB3C \\uC218\\uAE09 \\uC2E0\\uD638</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${m}(${u})</b>  <span class="lead">\\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C ${c(o)} \\uBC1C\\uD45C</span></span></div></section>`}else C=`<section class="box"><h2>${c(g)}\\u6C34\\u60C5\\u71C8\\u865F</h2><div class="light"><i class="lamp" style="background:${S}"></i><span><b>${m}\\uFF08${u}\\uFF09</b>\\u3000<span class="lead">\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72 ${c(o)} \\u516C\\u544A</span></span></div></section>`}let D=u=>(t&&H(t[u])?Ne(t[u]):"").trim(),U="";if(h||i||p){let u=R(s),m="";g&&(m+=`<tr><th>${M(s,"","Location","\\u6240\\u5728\\u5730","\\uC704\\uCE58")}</th><td>${c(u.COUNTIES[g]!==void 0?u.COUNTIES[g]:g)}</td></tr>`),t&&u.DAM_TYPES[D("\\u578B\\u5F0F")]!==void 0&&(m+=`<tr><th>${M(s,"","Dam type","\\u578B\\u5F0F","\\uD615\\uC2DD")}</th><td>${c(u.DAM_TYPES[D("\\u578B\\u5F0F")])}</td></tr>`),t&&!["","\\u2026"].includes(D("\\u58E9\\u5830\\u9AD8"))&&(m+=`<tr><th>${M(s,"","Dam height","\\u5824\\u9AD8","\\uB310 \\uB192\\uC774")}</th><td>${c(D("\\u58E9\\u5830\\u9AD8"))} m</td></tr>`);let S=H((t||{}).\\u529F\\u80FD)?t.\\u529F\\u80FD:e.purpose;H(S)&&(m+=`<tr><th>${M(s,"","Purpose","\\u76EE\\u7684","\\uC6A9\\uB3C4")}</th><td>${c(Te(s,S))}</td></tr>`),m&&(U=`<section class="box"><h2>${M(s,"",`About ${c(d)}`,`${c(d)}\\u306E\\u57FA\\u672C\\u30C7\\u30FC\\u30BF`,`${c(d)} \\uAE30\\uBCF8 \\uC815\\uBCF4`)}</h2><table>${m}</table></section>`)}else if(t&&Object.keys(t).length){let u=Re.filter(([m])=>!["","\\u2026"].includes(D(m))).map(([m,S])=>`<tr><th>${S}</th><td>${c(D(m))}</td></tr>`).join("");H(e.purpose)&&!("\\u529F\\u80FD"in t)&&(u+=`<tr><th>\\u7528\\u9014</th><td>${c(e.purpose)}</td></tr>`),U=`<section class="box"><h2>${c(d)}\\u57FA\\u672C\\u8CC7\\u6599</h2><table>${u}</table></section>`}else H(e.purpose)&&(U=`<section class="box"><h2>${c(d)}\\u57FA\\u672C\\u8CC7\\u6599</h2><table><tr><th>\\u7528\\u9014</th><td>${c(e.purpose)}</td></tr></table></section>`);let I=l.filter(u=>u.id!==f).map(u=>`<li><a href="../${u.id}/">${c(ce(s,u))}</a>`+(le(u)?`<span>${N(u.percent,".1f")}%</span>`:"")+"</li>").join("");I&&(I=`<section class="box"><h2>${M(s,`${c($)}\\u5176\\u4ED6\\u6C34\\u5EAB`,`Other reservoirs in ${c($)}`,`${c($)}\\u306E\\u305D\\u306E\\u4ED6\\u306E\\u30C0\\u30E0`,`${c($)}\\uC758 \\uB2E4\\uB978 \\uC800\\uC218\\uC9C0`)}</h2><ul class="links">${I}</ul></section>`);let x,k,j;h?(x=`<nav class="crumb"><a href="../">Taiwan reservoirs</a> \\u203A ${c($)}</nav>\n  <h1>${c(d)}</h1>\n  <p class="lead">${c($)} \\xB7 observed ${c(O)} \\xB7 updated ${c(n)}</p>`,k="See all reservoirs on the map",j=`<div>Source: Water Resources Agency (WRA), Ministry of Economic Affairs, open data (hourly reservoir conditions, daily operations, reservoir facts); updated hourly. Storage % = effective storage \\xF7 effective capacity. 1 million m\\xB3 = 1 billion litres.</div>\n    <div>${V[s]}</div>`):i?(x=`<nav class="crumb"><a href="../../">Taiwan Data \\u53F0\\u6E7E\\u30C7\\u30FC\\u30BF</a> \\u203A <a href="../">\\u53F0\\u6E7E\\u306E\\u30C0\\u30E0\\u8CAF\\u6C34\\u7387</a> \\u203A ${c($)}</nav>\n  <h1>${c(d)}\\u306E\\u30EA\\u30A2\\u30EB\\u30BF\\u30A4\\u30E0\\u8CAF\\u6C34\\u7387</h1>\n  <p class="lead">${c($)}\\u30FB${c(O)} \\u89B3\\u6E2C\\u30FB\\u66F4\\u65B0 ${c(n)}</p>`,k="\\u53F0\\u6E7E\\u5168\\u4F53\\u306E\\u30C0\\u30E0\\u5730\\u56F3\\u3092\\u898B\\u308B",j=`<div>\\u51FA\\u5178\\uFF1A\\u7D4C\\u6E08\\u90E8\\u6C34\\u5229\\u7F72\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\uFF08\\u30C0\\u30E0\\u6C34\\u60C5\\u30C7\\u30FC\\u30BF\\u3001\\u30C0\\u30E0\\u65E5\\u5831\\u3001\\u30C0\\u30E0\\u57FA\\u672C\\u30C7\\u30FC\\u30BF\\uFF09\\u3001\\u6BCE\\u6642\\u66F4\\u65B0\\u3002\\u8CAF\\u6C34\\u7387\\uFF1D\\u6709\\u52B9\\u8CAF\\u6C34\\u91CF \\xF7 \\u6709\\u52B9\\u8CAF\\u6C34\\u5BB9\\u91CF\\u30021\\u4E07m\\xB3\\u306F\\u7D041\\u4E07\\u30C8\\u30F3\\u306E\\u6C34\\u3067\\u3059\\u3002</div>\n    <div>${V[s]}</div>`):p?(x=`<nav class="crumb"><a href="../../">Taiwan Data \\uB300\\uB9CC \\uB370\\uC774\\uD130</a> \\u203A <a href="../">\\uB300\\uB9CC \\uC800\\uC218\\uC9C0 \\uC800\\uC218\\uC728</a> \\u203A ${c($)}</nav>\n  <h1>${c(d)} \\uC2E4\\uC2DC\\uAC04 \\uC800\\uC218\\uC728</h1>\n  <p class="lead">${c($)} \\xB7 ${c(O)} \\uAD00\\uCE21 \\xB7 \\uC5C5\\uB370\\uC774\\uD2B8 ${c(n)}</p>`,k="\\uB300\\uB9CC \\uC804\\uCCB4 \\uC800\\uC218\\uC9C0 \\uC9C0\\uB3C4 \\uBCF4\\uAE30",j=`<div>\\uCD9C\\uCC98: \\uACBD\\uC81C\\uBD80 \\uC218\\uB9AC\\uC11C \\uACF5\\uACF5\\uB370\\uC774\\uD130(\\uC800\\uC218\\uC9C0 \\uC218\\uBB38 \\uB370\\uC774\\uD130, \\uC800\\uC218\\uC9C0 \\uC77C\\uC77C \\uC6B4\\uC601 \\uD604\\uD669, \\uC800\\uC218\\uC9C0 \\uAE30\\uBCF8 \\uB370\\uC774\\uD130), \\uB9E4\\uC2DC\\uAC04 \\uC5C5\\uB370\\uC774\\uD2B8. \\uC800\\uC218\\uC728 = \\uC720\\uD6A8\\uC800\\uC218\\uB7C9 \\xF7 \\uC720\\uD6A8\\uC800\\uC218\\uC6A9\\uB7C9. 1\\uB9CC m\\xB3\\uB294 \\uBB3C \\uC57D 1\\uB9CC \\uD1A4\\uC785\\uB2C8\\uB2E4.</div>\n    <div>${V[s]}</div>`):(x=`<nav class="crumb"><a href="../../">Taiwan Data \\u53F0\\u7063\\u6578\\u64DA</a> \\u203A <a href="../">\\u53F0\\u7063\\u6C34\\u5EAB\\u6C34\\u60C5</a> \\u203A ${c($)}</nav>\n  <h1>${c(d)}\\u5373\\u6642\\u84C4\\u6C34\\u7387</h1>\n  <p class="lead">${c($)}\\u30FB${c(O)} \\u89C0\\u6E2C\\u30FB\\u8CC7\\u6599\\u66F4\\u65B0 ${c(n)}</p>`,k="\\u770B\\u5168\\u53F0\\u6C34\\u5EAB\\u5730\\u5716",j=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u7D93\\u6FDF\\u90E8\\u6C34\\u5229\\u7F72\\u958B\\u653E\\u8CC7\\u6599\\uFF08\\u6C34\\u5EAB\\u6C34\\u60C5\\u8CC7\\u6599\\u3001\\u6C34\\u5EAB\\u6BCF\\u65E5\\u71DF\\u904B\\u72C0\\u6CC1\\u3001\\u6C34\\u5EAB\\u57FA\\u672C\\u8CC7\\u6599\\uFF09\\uFF0C\\u6BCF\\u5C0F\\u6642\\u66F4\\u65B0\\u3002\\u84C4\\u6C34\\u7387\\uFF1D\\u6709\\u6548\\u84C4\\u6C34\\u91CF \\xF7 \\u6709\\u6548\\u5BB9\\u91CF\\uFF0C1 \\u842C\\u7ACB\\u65B9\\u516C\\u5C3A\\u7D04\\u7B49\\u65BC 1 \\u842C\\u5678\\u6C34\\u3002</div>\n    <div>${V[s]}</div>`);let K=`\n  ${x}\n  <section class="box hero${_?" has-tank":""}">\n    <div class="info">\n      <div class="big">${E}</div>\n      <dl class="stats">${W.join("")}</dl>\n      <a class="cta" href="../">${k}</a>\n    </div>\n    ${_}\n  </section>\n  ${C}\n  ${Me(a,s)}\n  ${Ee(a,s)}\n  ${U}\n  ${I}\n  <footer>\n    ${j}\n  </footer>\n`;return{title:v,desc:b,body:K}}function $e(e,t){let a=e.reservoirs.filter(n=>n.name),r={};for(let n of[...a].sort((s,h)=>-(s.capacity||0)+(h.capacity||0)))(r[n.region]=r[n.region]||[]).push(n);let l=e.generated_at;return{byRegion:r,updated:t==="en"?de(l):he(l)}}(async function(){try{let e=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?reservoir\\/(\\d+)\\/$/);if(!e)return;let t={en:"en",jp:"ja",kr:"ko"}[e[1]]||"zh",a=e[2],r=v=>fetch("/data/"+v,{cache:"no-cache"}).then(b=>b.ok?b.text():null).catch(()=>null),[l,n,s,h]=await Promise.all(["latest.json","history.csv","reservoir_info.json","alert.json"].map(r));if(!l||!n)return;let i=fe(l,n,s),p=i.latest.reservoirs.find(v=>v.id===a&&v.name);if(!p)return;let f=null;try{f=h?JSON.parse(h):null}catch(v){f=null}let d=$e(i.latest,t),$=me(p,i.info[a],pe(n,a),f,d.byRegion[p.region],d.updated,t),O=document.querySelector(".wrap");if(!O)return;O.innerHTML=$.body,document.title=$.title;for(let[v,b]of[[\'meta[name="description"]\',$.desc],[\'meta[property="og:description"]\',$.desc],[\'meta[property="og:title"]\',$.title]]){let E=document.querySelector(v);E&&E.setAttribute("content",b)}}catch(e){console.log("\\u6C34\\u5EAB\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",e)}})();})();\n';

// build/client_births.txt
var client_births_default = '(()=>{var Pt="2022-03",Rt=["2022-03,\\u5357\\u6295\\u7E23,109,100,280,212,482841","2022-03,\\u5609\\u7FA9\\u5E02,53,53,135,104,263821","2022-03,\\u5609\\u7FA9\\u7E23,111,118,324,233,491507","2022-03,\\u57FA\\u9686\\u5E02,73,58,175,144,362239","2022-03,\\u5B9C\\u862D\\u7E23,113,106,202,190,449435","2022-03,\\u5C4F\\u6771\\u7E23,169,178,521,318,801914","2022-03,\\u5F70\\u5316\\u7E23,514,430,680,503,1250631","2022-03,\\u65B0\\u5317\\u5E02,1010,908,1484,1102,3989880","2022-03,\\u65B0\\u7AF9\\u5E02,164,135,173,113,451689","2022-03,\\u65B0\\u7AF9\\u7E23,186,186,233,179,575746","2022-03,\\u6843\\u5712\\u5E02,833,799,894,541,2266913","2022-03,\\u6F8E\\u6E56\\u7E23,30,35,57,40,106174","2022-03,\\u81FA\\u4E2D\\u5E02,903,803,1056,751,2806385","2022-03,\\u81FA\\u5317\\u5E02,704,626,991,844,2490445","2022-03,\\u81FA\\u5357\\u5E02,458,403,946,644,1855449","2022-03,\\u81FA\\u6771\\u7E23,61,80,134,92,213032","2022-03,\\u82B1\\u84EE\\u7E23,96,106,203,120,320405","2022-03,\\u82D7\\u6817\\u7E23,116,106,319,205,536585","2022-03,\\u9023\\u6C5F\\u7E23,6,3,4,2,13711","2022-03,\\u91D1\\u9580\\u7E23,39,40,54,34,140740","2022-03,\\u96F2\\u6797\\u7E23,170,138,449,332,667667","2022-03,\\u9AD8\\u96C4\\u5E02,754,705,1310,912,2731782"];var yt={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}},Ut={FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},Kt={FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}},Ht={COUNTIES:{\\u57FA\\u9686\\u5E02:"Keelung",\\u81FA\\u5317\\u5E02:"Taipei",\\u65B0\\u5317\\u5E02:"New Taipei",\\u6843\\u5712\\u5E02:"Taoyuan",\\u65B0\\u7AF9\\u5E02:"Hsinchu City",\\u65B0\\u7AF9\\u7E23:"Hsinchu County",\\u82D7\\u6817\\u7E23:"Miaoli",\\u81FA\\u4E2D\\u5E02:"Taichung",\\u5F70\\u5316\\u7E23:"Changhua",\\u5357\\u6295\\u7E23:"Nantou",\\u96F2\\u6797\\u7E23:"Yunlin",\\u5609\\u7FA9\\u5E02:"Chiayi City",\\u5609\\u7FA9\\u7E23:"Chiayi County",\\u81FA\\u5357\\u5E02:"Tainan",\\u9AD8\\u96C4\\u5E02:"Kaohsiung",\\u5C4F\\u6771\\u7E23:"Pingtung",\\u5B9C\\u862D\\u7E23:"Yilan",\\u82B1\\u84EE\\u7E23:"Hualien",\\u81FA\\u6771\\u7E23:"Taitung",\\u6F8E\\u6E56\\u7E23:"Penghu",\\u91D1\\u9580\\u7E23:"Kinmen",\\u9023\\u6C5F\\u7E23:"Lienchiang (Matsu)"}};var pn=/[&<>"\']/,pt=t=>pn.test(t=String(t))?t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):t;function St(t){if(!t.includes(\'"\'))return t.split(",");let o=[],c="",r=!1;for(let u=0;u<t.length;u++){let d=t[u];r?d===\'"\'?t[u+1]===\'"\'?(c+=\'"\',u++):r=!1:c+=d:d===\'"\'?r=!0:d===","?(o.push(c),c=""):c+=d}return o.push(c),o}var dn={bb:yt},{W:Nn,H:On,L:An,R:Ln,T:Cn,B:jn,MON:zn,PREFIX:In}=dn.bb,_={LANG:"zh",EN:!1,JA:!1,KO:!1};function Nt(t){Object.assign(_,{LANG:t,EN:t==="en",JA:t==="ja",KO:t==="ko"})}var ft={bb:yt,ja:Ut,ko:Kt,en:Ht},{MON:it,PREFIX:fn,COUNTIES:At,ISLANDS:un,REGIONS:hn,REGIONS_EN:gn,REGIONS_KO:mn}=ft.bb,gt=Object.fromEntries(At),xn="https://taiwandata.info",bn="https://www.ris.gov.tw/app/portal/346",p=(t,o,c,r)=>_.EN?o:_.JA?c:_.KO?r:t;function rt(t){var o,c,r;return _.JA?t==="\\u5168\\u53F0"?"\\u53F0\\u6E7E\\u5168\\u4F53":(o=ft.ja.COUNTIES[t])!=null?o:t:_.KO?t==="\\u5168\\u53F0"?"\\uB300\\uB9CC \\uC804\\uCCB4":(c=ft.ko.COUNTIES[t])!=null?c:t:_.EN?t==="\\u5168\\u53F0"?"All Taiwan":t==="\\u9023\\u6C5F\\u7E23"?"Matsu":(r=ft.en.COUNTIES[t])!=null?r:t:t}var Q=t=>t[0]+t[1],Z=t=>t[2]+t[3];function _t(t){let o=t.split(`\n`),c=y=>y.charCodeAt(y.length-1)===13?y.slice(0,-1):y,r=St(c(o[0]).replace(/^\\uFEFF/,"")),u=y=>r.indexOf(y),d=u("month"),m=u("county"),i=u("population"),l=["births_m","births_f","deaths_m","deaths_f"].map(u),f={},N={},g=new Map,C=!1,E=y=>{let j=y.indexOf(\'"\')<0?y.split(","):St(y),D=g.get(j[m]);D===void 0&&(D=j[m].replace(/\u53F0/g,"\\u81FA"),g.set(j[m],D));let w=j[d],T=l.map(z=>parseInt(j[z],10));for(let z of[D,"\\u5168\\u53F0"]){let s=f[z]||(f[z]={}),B=s[w]||(s[w]=[0,0,0,0]);for(let P=0;P<4;P++)B[P]+=T[P]}i>=0&&j[i]&&((N[D]||(N[D]={}))[w]=parseInt(j[i],10))};for(let y=1;y<o.length;y++){let j=c(o[y]);j&&(!C&&j.startsWith(Pt+",")&&(C=!0),E(j))}if(!C&&f.\\u5168\\u53F0&&f.\\u5168\\u53F0["2022-04"])for(let y of Rt)E(y);return{data:f,pop:N}}function Gt(t,o){var c=o.lang==="en",r=o.lang==="ja",u=o.lang==="ko",d=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],m={b:["#f1ce63","#f28e2b","#e15759","#b4343a","#901221"],d:["#b8d9d6","#76b7b2","#499894","#4e79a7","#335b85"],p:"#e15759"};function i(n,a,x,k){return c?a:r?x:u?k:n}function l(n){return String(Math.round(Math.abs(n))).replace(/\\B(?=(\\d{3})+(?!\\d))/g,",")}function f(n){return n===0?"0":(n<0?"\\u2212":"+")+l(n)}function N(n){return Math.round(n*10)/10}function g(n){return(n<0?"\\u2212":"")+Math.abs(n).toFixed(1)}function C(n){return n===0?"0.0":(n<0?"\\u2212":"+")+Math.abs(n).toFixed(1)}function E(n,a){if(!a)return"";var x=N((n-a)/a*100);return(x>0?"+":x<0?"\\u2212":"")+Math.abs(x).toFixed(1)+"%"}function y(n){return n+i(" \\u4EBA","","\\u4EBA","\\uBA85")}function j(n){var a=+n.slice(0,4),x=+n.slice(5);return i(a+" \\u5E74 "+x+" \\u6708",d[x-1]+" "+a,a+"\\u5E74"+x+"\\u6708",a+"\\uB144 "+x+"\\uC6D4")}function D(n,a){return a>1?i(n+" \\u5E74 1\\u2013"+a+" \\u6708","Jan\\u2013"+d[a-1]+" "+n,n+"\\u5E741\\u2013"+a+"\\u6708",n+"\\uB144 1\\u2013"+a+"\\uC6D4"):i(n+" \\u5E74 1 \\u6708","Jan "+n,n+"\\u5E741\\u6708",n+"\\uB144 1\\uC6D4")}function w(n){return n[0]+n[1]}function T(n){return n[2]+n[3]}function z(n){return String(n).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function s(n,a,x){if(a==null)return"";var k=Math.abs(n)-Math.abs(a),A=k>0;return n<0&&a<0?k===0?i("\\u81EA\\u7136\\u6E1B\\u5C11\\u548C\\u53BB\\u5E74\\u4E00\\u6A23","Same decline as a year ago","\\u81EA\\u7136\\u6E1B\\u306F\\u524D\\u5E74\\u3068\\u540C\\u3058","\\uC790\\uC5F0 \\uAC10\\uC18C \\uC804\\uB144\\uACFC \\uAC19\\uC74C"):A?i("\\u81EA\\u7136\\u6E1B\\u5C11\\u8F03\\u53BB\\u5E74\\u591A "+l(k)+" \\u4EBA","Decline up "+l(k)+" YoY","\\u81EA\\u7136\\u6E1B\\u306F\\u524D\\u5E74\\u3088\\u308A"+l(k)+"\\u4EBA\\u591A\\u3044","\\uC790\\uC5F0 \\uAC10\\uC18C \\uC804\\uB144\\uBCF4\\uB2E4 "+l(k)+"\\uBA85 \\uB9CE\\uC74C"):i("\\u81EA\\u7136\\u6E1B\\u5C11\\u8F03\\u53BB\\u5E74\\u5C11 "+l(k)+" \\u4EBA","Decline down "+l(k)+" YoY","\\u81EA\\u7136\\u6E1B\\u306F\\u524D\\u5E74\\u3088\\u308A"+l(k)+"\\u4EBA\\u5C11\\u306A\\u3044","\\uC790\\uC5F0 \\uAC10\\uC18C \\uC804\\uB144\\uBCF4\\uB2E4 "+l(k)+"\\uBA85 \\uC801\\uC74C"):n>0&&a>0?k===0?i("\\u81EA\\u7136\\u589E\\u52A0\\u548C\\u53BB\\u5E74\\u4E00\\u6A23","Same growth as a year ago","\\u81EA\\u7136\\u5897\\u306F\\u524D\\u5E74\\u3068\\u540C\\u3058","\\uC790\\uC5F0 \\uC99D\\uAC00 \\uC804\\uB144\\uACFC \\uAC19\\uC74C"):A?i("\\u81EA\\u7136\\u589E\\u52A0\\u8F03\\u53BB\\u5E74\\u591A "+l(k)+" \\u4EBA","Growth up "+l(k)+" YoY","\\u81EA\\u7136\\u5897\\u306F\\u524D\\u5E74\\u3088\\u308A"+l(k)+"\\u4EBA\\u591A\\u3044","\\uC790\\uC5F0 \\uC99D\\uAC00 \\uC804\\uB144\\uBCF4\\uB2E4 "+l(k)+"\\uBA85 \\uB9CE\\uC74C"):i("\\u81EA\\u7136\\u589E\\u52A0\\u8F03\\u53BB\\u5E74\\u5C11 "+l(k)+" \\u4EBA","Growth down "+l(k)+" YoY","\\u81EA\\u7136\\u5897\\u306F\\u524D\\u5E74\\u3088\\u308A"+l(k)+"\\u4EBA\\u5C11\\u306A\\u3044","\\uC790\\uC5F0 \\uC99D\\uAC00 \\uC804\\uB144\\uBCF4\\uB2E4 "+l(k)+"\\uBA85 \\uC801\\uC74C"):x==="m"?i("\\u8F03\\u53BB\\u5E74\\u540C\\u6708 "+f(n-a)+" \\u4EBA","YoY "+f(n-a),"\\u524D\\u5E74\\u540C\\u6708\\u6BD4 "+f(n-a)+"\\u4EBA","\\uC804\\uB144\\uB3D9\\uC6D4\\uBE44 "+f(n-a)+"\\uBA85"):i("\\u8F03\\u53BB\\u5E74\\u540C\\u671F "+f(n-a)+" \\u4EBA","YoY "+f(n-a),"\\u524D\\u5E74\\u540C\\u671F\\u6BD4 "+f(n-a)+"\\u4EBA","\\uC804\\uB144\\uB3D9\\uAE30\\uBE44 "+f(n-a)+"\\uBA85")}var B={b:i("\\u51FA\\u751F\\u4EBA\\u6578","Births","\\u51FA\\u751F\\u6570","\\uCD9C\\uC0DD\\uC544 \\uC218"),d:i("\\u6B7B\\u4EA1\\u4EBA\\u6578","Deaths","\\u6B7B\\u4EA1\\u6570","\\uC0AC\\uB9DD\\uC790 \\uC218"),g:i("\\u81EA\\u7136\\u589E\\u6E1B","Natural change","\\u81EA\\u7136\\u5897\\u6E1B","\\uC790\\uC5F0 \\uC99D\\uAC10")},P={b:i("\\u51FA\\u751F","Births","\\u51FA\\u751F","\\uCD9C\\uC0DD"),d:i("\\u6B7B\\u4EA1","Deaths","\\u6B7B\\u4EA1","\\uC0AC\\uB9DD"),g:B.g},nt=i("\\u8F03\\u53BB\\u5E74\\u540C\\u6708","YoY","\\u524D\\u5E74\\u540C\\u6708\\u6BD4","\\uC804\\uB144\\uB3D9\\uC6D4\\uBE44"),V=i("\\u8F03\\u53BB\\u5E74\\u540C\\u671F","YoY","\\u524D\\u5E74\\u540C\\u671F\\u6BD4","\\uC804\\uB144\\uB3D9\\uAE30\\uBE44"),S=c?"":"<small>"+i("\\u4EBA","","\\u4EBA","\\uBA85")+"</small>";function L(n){var a=t.t[n],x=n>=12?t.t[n-12]:null;if(!a)return\'<p class="kno">\'+i("\\u9019\\u500B\\u6708\\u6C92\\u6709\\u8CC7\\u6599","No data for this month","\\u3053\\u306E\\u6708\\u306E\\u30C7\\u30FC\\u30BF\\u306F\\u3042\\u308A\\u307E\\u305B\\u3093","\\uC774 \\uB2EC\\uC758 \\uB370\\uC774\\uD130\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4")+"</p>";function k(O,H,F,h){var b=F?E(H,F):"";return\'<div class="kc kc-\'+O+\'"><div class="kl"><i class="dot \'+O+\'"></i>\'+B[O]+\'</div><div class="kv">\'+l(H)+S+\'</div><div class="kr">\'+(b?\'<span class="kq">\'+nt+"</span> <span>"+b+"</span>":"&nbsp;")+\'</div><div class="ks"><span>\'+i("\\u7537 ","Male ","\\u7537 ","\\uB0A8 ")+y(l(h[0]))+"</span><span>"+i("\\u5973 ","Female ","\\u5973 ","\\uC5EC ")+y(l(h[1]))+"</span></div></div>"}var A=w(a)-T(a),I=x?w(x)-T(x):null;return k("b",w(a),x&&w(x),[a[0],a[1]])+k("d",T(a),x&&T(x),[a[2],a[3]])+\'<div class="kc kc-g"><div class="kl"><i class="dot g"></i>\'+B.g+\'</div><div class="kv">\'+f(A)+S+\'</div><div class="kr">\'+(I!==null?s(A,I,"m"):"&nbsp;")+\'</div><div class="ks"><span>\'+(I!==null?i("\\u53BB\\u5E74\\u540C\\u6708 ","A year ago ","\\u524D\\u5E74\\u540C\\u6708 ","\\uC804\\uB144 \\uB3D9\\uC6D4 ")+y(f(I)):"&nbsp;")+"</span></div></div>"}function Y(n){var a=t.m[n],x=+a.slice(0,4),k=+a.slice(5);function A(q){for(var K=[0,0,0,0],X=0,e=1;e<=k;e++){var v=t.m.indexOf(q+"-"+(e<10?"0":"")+e),J=v>=0?t.t[v]:null;if(J){for(var G=0;G<4;G++)K[G]+=J[G];X++}}return X===k?K:null}var I=A(x),O=A(x-1),H=\'<h2 class="yt"><span>\'+i("\\u4ECA\\u5E74\\u7D2F\\u8A08","Year to date","\\u4ECA\\u5E74\\u306E\\u7D2F\\u8A08","\\uC62C\\uD574 \\uB204\\uACC4")+\'</span><span class="yp">\'+i("\\uFF5C"," | ","\\uFF5C"," | ")+D(x,k)+"</span></h2>";if(!I)return\'<div class="yw">\'+H+\'<p class="kno">\'+i("\\u6C92\\u6709\\u8CC7\\u6599","No data","\\u30C7\\u30FC\\u30BF\\u306A\\u3057","\\uB370\\uC774\\uD130 \\uC5C6\\uC74C")+"</p></div>";function F(q,K,X){return\'<div class="yi yi-\'+q+\'"><div class="yl"><i class="dot \'+q+\'"></i>\'+P[q]+" <b>"+(q==="g"?f(K):l(K))+"</b>"+S+\'</div><div class="yr">\'+(X||"&nbsp;")+"</div></div>"}var h=w(I)-T(I),b=O?w(O)-T(O):null;return\'<div class="yw">\'+H+\'<div class="yis">\'+F("b",w(I),O?V+" "+E(w(I),w(O)):"")+F("d",T(I),O?V+" "+E(T(I),T(O)):"")+F("g",h,O?s(h,b,"y"):"")+"</div></div>"}function U(){var n=t.m.length-1,a=t.m[n],x=+a.slice(0,4),k=+a.slice(5),A=[],I=t.m.indexOf(x+"-01");A.push({v:"ytd",i0:I>=0?I:0,i1:n,lab:D(x,k),sub:i("\\u4ECA\\u5E74\\u7D2F\\u8A08","year to date","\\u4ECA\\u5E74\\u306E\\u7D2F\\u8A08","\\uC62C\\uD574 \\uB204\\uACC4")});for(var O=x-1;O>=x-3;O--){var H=t.m.indexOf(O+"-01"),F=t.m.indexOf(O+"-12");H>=0&&F>=0&&A.push({v:String(O),i0:H,i1:F,lab:i(O+" \\u5E74",String(O),O+"\\u5E74",O+"\\uB144"),sub:i(O+" \\u5E74","in "+O,O+"\\u5E74",O+"\\uB144")})}return A}function tt(n){if(!(n>0))return 0;for(var a=1;a*10<=n;)a*=10;for(;a>n;)a/=10;var x=n/a;return(x>=5?5:x>=2.5?2.5:x>=2?2:1)*a}function et(n){for(var a=U(),x=a[0],k=0;k<a.length;k++)a[k].v===n.per&&(x=a[k]);for(var A=n.mode==="r",I=n.met,O=[],H=0;H<o.order.length;H++){for(var F=o.order[H],h=t.c[F]||[],b=[0,0,0,0],q=!0,K=x.i0;K<=x.i1;K++){var X=h[K];if(!X){q=!1;break}for(var e=0;e<4;e++)b[e]+=X[e]}var v=t.p[F]&&t.p[F][x.i1];if(!q||A&&!v){O.push({c:F,v:null});continue}var J={b:w(b),d:T(b),g:w(b)-T(b)};if(A)for(var G in J)J[G]=N(J[G]/v*1e3);O.push({c:F,b:J.b,d:J.d,g:J.g,v:J[I]})}var xt=O.filter(function($){return $.v!==null});xt.sort(function($,at){return at.v-$.v});var wt=xt.map(function($){return $.v}),kt=Math.max.apply(null,wt),It=Math.min.apply(null,wt),tn=function($,at){return A?at==="g"?C($):g($):at==="g"?f($):l($)},ot=function($){return A?g($):($<0?"\\u2212":"")+l($)},Mt,bt=[];if(I==="g"){var nn=Math.min(It,A?-.5:-1),vt=Math.max(A?.5:1,tt(-nn/3)),Tt=A?.1:1;Mt=function($){return $>=0?m.p:m.d[Math.min(3,Math.floor(-$/vt+1e-9))]},kt>=0&&bt.push([m.p,i("0 \\u4EE5\\u4E0A","0 or more","0\\u4EE5\\u4E0A","0 \\uC774\\uC0C1")]);for(var st=0;st<4;st++)bt.push([m.d[st],st===3?"\\u2264 "+ot(-3*vt):ot(-(st===0?Tt:st*vt))+" \\u2013 "+ot(-((st+1)*vt-Tt))])}else{var ut,ht,en=A?.1:1;A?(ut=Math.floor(It*2)/2,ht=Math.max(.5,tt((kt-ut)/4))):(ut=0,ht=Math.max(1,tt(kt/4)));var Bt=m[I];Mt=function($){return Bt[Math.max(0,Math.min(4,Math.floor(($-ut)/ht+1e-9)))]};for(var ct=4;ct>=0;ct--){var Dt=ut+ct*ht,Jt=ut+(ct+1)*ht;bt.push([Bt[ct],ct===4?"\\u2265 "+ot(Dt):ct===0?"< "+ot(Jt):ot(Dt)+" \\u2013 "+ot(Jt-en)])}}var an=Math.max.apply(null,wt.map(Math.abs))||1,Yt={};xt.forEach(function($){Yt[$.c]=Mt($.v)});var Et=function($){var at=A?P[$]:B[$];return $==="g"&&o.lang==="en"&&(at=\'<span class="nf">\'+at+\'</span><span class="ns">Nat. change</span>\'),\'<th class="n\'+($===I?" on":"")+\'">\'+at+"</th>"},rn=xt.concat(O.filter(function($){return $.v===null})).map(function($){var at=$.c===o.me?\' class="me"\':"",Ft=o.short&&o.short[$.c],qt=\'<td><a href="\'+o.urls[$.c]+\'">\'+(Ft?\'<span class="nf">\'+z(o.names[$.c])+\'</span><span class="ns">\'+z(Ft)+"</span>":z(o.names[$.c]))+"</a></td>";return $.v===null?"<tr"+at+\' data-c="\'+$.c+\'">\'+qt+\'<td class="n" colspan="3">\'+i("\\u6C92\\u6709\\u8CC7\\u6599","No data","\\u30C7\\u30FC\\u30BF\\u306A\\u3057","\\uB370\\uC774\\uD130 \\uC5C6\\uC74C")+"</td></tr>":"<tr"+at+\' data-c="\'+$.c+\'">\'+qt+["b","d","g"].map(function(lt){var cn="n"+(lt===I?" on":"")+($[lt]<0?" neg":""),ln=lt===I?\'<span class="cb"><i class="\'+lt+\'" style="width:\'+(Math.abs($[lt])/an*100).toFixed(1)+\'%"></i></span>\':"";return\'<td class="\'+cn+\'">\'+ln+"<span>"+tn($[lt],lt)+"</span></td>"}).join("")+"</tr>"}).join(""),on=c?B[I]+(A?" per 1,000":"")+", "+x.sub:r?x.sub+"\\u30FB"+(A?"\\u5343\\u4EBA\\u3042\\u305F\\u308A":"")+B[I]:u?x.sub+" \\xB7 "+(A?"1,000\\uBA85\\uB2F9 ":"")+B[I]:x.sub+(A?"\\u6BCF\\u5343\\u4EBA":"")+B[I]+"\\u6BD4\\u8F03",sn=A?i("\\u6BCF\\u5343\\u4EBA","Per 1,000 people","\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A","\\uC778\\uAD6C 1,000\\uBA85\\uB2F9"):i("\\u4EBA","People","\\u4EBA","\\uBA85");return{sub:on,fills:Yt,legend:\'<b class="lu">\'+sn+"</b>"+bt.map(function($){return\'<span><i style="background:\'+$[0]+\'"></i>\'+$[1]+"</span>"}).join(""),table:"<thead><tr><th>"+i("\\u7E23\\u5E02","County","\\u770C\\u30FB\\u5E02","\\uC2DC\\xB7\\uD604")+"</th>"+Et("b")+Et("d")+Et("g")+"</tr></thead><tbody>"+rn+"</tbody>"}}function W(n){var a=parseInt(n.slice(1),16),x=.299*(a>>16)+.587*(a>>8&255)+.114*(a&255);return x>150?"#1d2125":"#ffffff"}return{kpi:L,ytd:Y,county:et,periods:U,ml:j,ink:W}}function Lt(t,o,c){let r=(o-t)/c||1,u=10**Math.floor(Math.log10(r)),d=[1,2,2.5,5,10].map(m=>m*u).find(m=>m>=r-1e-9);return[Math.floor(t/d)*d,Math.ceil(o/d)*d,d]}var R=t=>(Math.round(t*100)/100).toString(),M=t=>{let o=String(Math.round(Math.abs(t)));if(o.length<4)return o;let c="";for(let r=0;r<o.length;r++)r&&(o.length-r)%3===0&&(c+=","),c+=o[r];return c},dt=t=>t===0?"0":(t<0?"\\u2212":"+")+M(t),mt=t=>{let o=+t.slice(0,4),c=+t.slice(5);return p(`${o} \\u5E74 ${c} \\u6708`,`${it[c-1]} ${o}`,`${o}\\u5E74${c}\\u6708`,`${o}\\uB144 ${c}\\uC6D4`)};function Ct({n:t,lo:o,hi:c,ticks:r,xl:u,tips:d,svg:m,over:i="",cls:l="",aria:f,unit:N=""}){let g=s=>(c-s)/(c-o)*100,C=s=>(s+.5)/t*100,E=r.map(s=>`<line x1="0" x2="1000" y1="${R(g(s)*10)}" y2="${R(g(s)*10)}" class="${s===0&&o<0?"z":"g"}" vector-effect="non-scaling-stroke"/>`).join(""),y=r.map(s=>`<span style="top:${R(g(s))}%">${s<0?"\\u2212"+M(s):M(s)}</span>`).join(""),j=(s,B)=>B===void 0||s===B?s?`<em>${s}</em>`:"":(s?`<em class="y1">${s}</em>`:"")+(B?`<em class="y2">${B}</em>`:""),D=u.map(([s,B,P,nt,V,S])=>`<span${V?` class="${V}"`:""} style="left:${R(C(s))}%"><b class="xw">${B}</b><b class="xn">${P}${j(nt,S)}</b></span>`).join(""),w=100/t,T=d.map((s,B)=>s?`<b class="hit" tabindex="0" style="left:${R(B*w)}%;width:${R(w)}%" data-tip="${pt(s)}"></b>`:"").join(""),z=u.some(s=>s[3])?" x2":"";return`<div class="fc ${l}${z}"><div class="fy" aria-hidden="true">${N?`<em class="fu">${N}</em>`:""}${y}</div><div class="fp"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="${pt(f)}">${E}${m}</svg>${i}${T}<div class="ftip" hidden></div></div><div class="fx" aria-hidden="true">${D}</div></div>`}function jt(t,o,c){let r=m=>(m+.5)/o*1e3,u="",d="M";return t.forEach((m,i)=>{if(m==null){d="M";return}u+=`${d}${R(r(i))},${R(c(m)*10)} `,d="L"}),u.trim()}function vn(t,o,c){var H,F;let r=t.length,u=t.map(h=>o[h]?Q(o[h]):null),d=t.map(h=>o[h]?Z(o[h]):null),m=u.map((h,b)=>h===null||d[b]===null?null:h-d[b]),i=[...u,...d].filter(h=>h!==null),[l,f,N]=Lt(Math.min(...i),Math.max(...i),5),g=Math.max((H=u[r-1])!=null?H:0,(F=d[r-1])!=null?F:0);(f-g)/(f-l)<.15&&(f+=N),l<0&&(l=0);let C=h=>(f-h)/(f-l)*100,E=h=>(h+.5)/r*100,y=[];for(let h=l;h<=f+1e-9;h+=N)y.push(Math.round(h));let j=[];t.forEach((h,b)=>{let q=+h.slice(0,4),K=+h.slice(5);if(c==="12"){let X=(t.length-1-b)%2===0,e=X&&t.slice(0,b).filter((J,G)=>(t.length-1-G)%2===0).pop(),v=X&&(!e||+e.slice(0,4)!==q)?String(q):"";j.push([b,`${q}/${String(K).padStart(2,"0")}`,_.EN?it[K-1][0]:String(K),b===0||K===1?String(q):"",X?"":"t",v])}else K===1&&j.push([b,String(q),String(q),"",c==="all"&&q%2?"odd":""])});let D=t.map((h,b)=>u[b]===null?"":p(`${mt(h)}\\uFF1A\\u51FA\\u751F ${M(u[b])}\\u3001\\u6B7B\\u4EA1 ${M(d[b])}\\u3001\\u81EA\\u7136\\u589E\\u6E1B ${dt(m[b])}`,`${mt(h)}: ${M(u[b])} births, ${M(d[b])} deaths, natural change ${dt(m[b])}`,`${mt(h)}\\uFF1A\\u51FA\\u751F ${M(u[b])}\\u3001\\u6B7B\\u4EA1 ${M(d[b])}\\u3001\\u81EA\\u7136\\u5897\\u6E1B ${dt(m[b])}`,`${mt(h)}: \\uCD9C\\uC0DD ${M(u[b])}, \\uC0AC\\uB9DD ${M(d[b])}, \\uC790\\uC5F0 \\uC99D\\uAC10 ${dt(m[b])}`)),w=r-1,T=c==="12"?(h,b)=>b.map((q,K)=>q===null?"":`<i class="pt ${h}" style="left:${R(E(K))}%;top:${R(C(q))}%"></i>`).join(""):(h,b)=>b[w]===null?"":`<i class="pt ${h}" style="left:${R(E(w))}%;top:${R(C(b[w]))}%"></i>`,z=C(d[w]),s=C(u[w]);Math.abs(z-s)<13&&(z<=s?s=z+13:z=s+13);let B=(h,b,q)=>`<span class="end ${h}" style="top:${R(b)}%;right:${R(Math.max(0,100-E(w)-.6))}%">${q}</span>`,P=T("d",d)+T("b",u)+B("d",z,`${p("\\u6B7B\\u4EA1","Deaths","\\u6B7B\\u4EA1","\\uC0AC\\uB9DD")} ${M(d[w])}`)+B("b",s,`${p("\\u51FA\\u751F","Births","\\u51FA\\u751F","\\uCD9C\\uC0DD")} ${M(u[w])}`),nt=`<path d="${jt(d,r,C)}" class="ln d" vector-effect="non-scaling-stroke"/><path d="${jt(u,r,C)}" class="ln b" vector-effect="non-scaling-stroke"/>`,V=p("\\u6BCF\\u6708\\u51FA\\u751F\\u3001\\u6B7B\\u4EA1\\u4EBA\\u6578\\u6298\\u7DDA\\u5716","Monthly births and deaths, line chart","\\u6708\\u5225\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\u306E\\u6298\\u308C\\u7DDA\\u30B0\\u30E9\\u30D5","\\uC6D4\\uBCC4 \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD \\uAEBE\\uC740\\uC120 \\uADF8\\uB798\\uD504"),S=Ct({n:r,lo:l,hi:f,ticks:y,xl:j,tips:D,svg:nt,over:P,cls:"fl",aria:V,unit:p("\\u4EBA","","\\u4EBA","\\uBA85")}),L=m.filter(h=>h!==null),[Y,U,tt]=Lt(Math.min(0,...L),Math.max(0,...L),3),et=m[w];et<0&&(et-Y)/(U-Y)<.24&&(Y-=tt),et>0&&(U-et)/(U-Y)<.24&&(U+=tt);let W=h=>(U-h)/(U-Y)*100,n=[];for(let h=Y;h<=U+1e-9;h+=tt)n.push(Math.round(h));let a=1e3/r*(c==="12"?.62:.7),x=m.map((h,b)=>h===null?"":`<rect x="${R((b+.5)/r*1e3-a/2)}" y="${R(Math.min(W(0),W(h))*10)}" width="${R(a)}" height="${R(Math.max(.5,Math.abs(W(h)-W(0))*10))}" class="bar${b===w?" now":""}"/>`).join(""),k=E(w),A=W(et),I=`<span class="blab ${et<0?"down":"up"}${k>90?" r":""}" style="top:${R(A)}%;${k>90?"right:0":`left:${R(k)}%`}">${dt(et)}</span>`,O=Ct({n:r,lo:Y,hi:U,ticks:n,xl:j,tips:D,svg:x,over:I,cls:"fb",aria:p("\\u6BCF\\u6708\\u81EA\\u7136\\u589E\\u6E1B\\u9577\\u689D\\u5716","Monthly natural change, bar chart","\\u6708\\u5225\\u81EA\\u7136\\u5897\\u6E1B\\u306E\\u68D2\\u30B0\\u30E9\\u30D5","\\uC6D4\\uBCC4 \\uC790\\uC5F0 \\uC99D\\uAC10 \\uB9C9\\uB300\\uADF8\\uB798\\uD504")});return`${S}<p class="nl">${p("\\u81EA\\u7136\\u589E\\u6E1B\\uFF08\\u4EBA\\uFF09","Natural change","\\u81EA\\u7136\\u5897\\u6E1B\\uFF08\\u4EBA\\uFF09","\\uC790\\uC5F0 \\uC99D\\uAC10(\\uBA85)")}</p>${O}`}function Ot(t,o,c,r){let u=c==="b"?Q:c==="d"?Z:S=>Q(S)-Z(S),d=(S,L)=>`${S}-${String(L).padStart(2,"0")}`,m=[o,o-1,o-2].filter(S=>[...Array(12)].some((L,Y)=>t[d(S,Y+1)])),i=m.map(S=>[...Array(12)].map((L,Y)=>t[d(S,Y+1)]?u(t[d(S,Y+1)]):null)),l=i.flat().filter(S=>S!==null),[f,N,g]=Lt(Math.min(...l),Math.max(...l),4),C=S=>(N-S)/(N-f)*100,E=S=>(S+.5)/12*100,y=[];for(let S=f;S<=N+1e-9;S+=g)y.push(Math.round(S));let j=["y0","y1","y2"],D=i.map((S,L)=>`<path d="${jt(S,12,C)}" class="ln ${j[L]}" vector-effect="non-scaling-stroke"/>`).reverse().join(""),w=i.map((S,L)=>S.map((Y,U)=>Y===null?"":`<i class="pt ${j[L]}" style="left:${R(E(U))}%;top:${R(C(Y))}%"></i>`).join("")).reverse().join(""),T=[...Array(12)].map((S,L)=>[L,p(`${L+1}\\u6708`,it[L],`${L+1}\\u6708`,`${L+1}\\uC6D4`),_.EN?it[L][0]:String(L+1),"",L%2?"t":""]),z={b:p("\\u51FA\\u751F","births","\\u51FA\\u751F","\\uCD9C\\uC0DD"),d:p("\\u6B7B\\u4EA1","deaths","\\u6B7B\\u4EA1","\\uC0AC\\uB9DD"),g:p("\\u81EA\\u7136\\u589E\\u6E1B","natural change","\\u81EA\\u7136\\u5897\\u6E1B","\\uC790\\uC5F0 \\uC99D\\uAC10")}[c],s=c==="g"?dt:M,B=[...Array(12)].map((S,L)=>{let Y=m.map((U,tt)=>i[tt][L]===null?"":`${U}${p(" \\u5E74 ",": ","\\u5E74 ","\\uB144: ")}${s(i[tt][L])}`).filter(U=>U);return Y.length?p(`${L+1} \\u6708${z}\\uFF1A`,`${it[L]} ${z}: `,`${L+1}\\u6708\\u306E${z}\\uFF1A`,`${L+1}\\uC6D4 ${z}: `)+Y.join(p("\\u3001",", ","\\u3001",", ")):""}),P=`<p class="lg">${m.map((S,L)=>`<span><i class="lk ${j[L]}"></i>${S}${p(" \\u5E74","","\\u5E74","\\uB144")}</span>`).join("")}</p>`,nt=p(`${r.replace(/<[^>]+>/g,"")}\\u6298\\u7DDA\\u5716`,`${r.replace(/<[^>]+>/g,"")} (line chart)`,`${r.replace(/<[^>]+>/g,"")}\\u306E\\u6298\\u308C\\u7DDA\\u30B0\\u30E9\\u30D5`,`${r.replace(/<[^>]+>/g,"")} \\uAEBE\\uC740\\uC120 \\uADF8\\uB798\\uD504`),V={b:"var(--birth-ln)",d:"var(--death)",g:"var(--ni)"}[c];return`<section class="box yc yc-${c}" style="--c0:${V}"><h2>${r}</h2>${P}${Ct({n:12,lo:f,hi:N,ticks:y,xl:T,tips:B,svg:D,over:w,cls:"fy3",aria:nt})}</section>`}function $n(t,o,c,r,u){let d=o[t],m=Object.keys(d).sort(),i=m[m.length-1],l=+i.slice(0,4),f=+i.slice(5),N=Vt(o,c,t,u),g=Gt(N,N.g),C=N.m.length-1,E=(e,v)=>`<option value="${v}"${e===t?" selected":""}>${pt(rt(e))}</option>`,y=`<span class="sel"><select id="cpick" aria-label="${p("\\u9078\\u7E23\\u5E02","Choose county","\\u770C\\u30FB\\u5E02\\u3092\\u9078\\u629E","\\uC2DC\\xB7\\uD604 \\uC120\\uD0DD")}">${E("\\u5168\\u53F0",u||"./")}`+hn.map(([e,v])=>`<optgroup label="${p(e,gn[e],e,mn[e])}">${v.map(J=>E(J,`${u}${gt[J]}/`)).join("")}</optgroup>`).join("")+"</select></span>",j=N.m.slice(-36).reverse().map(e=>`<option value="${e}"${e===i?" selected":""}>${g.ml(e)}</option>`).join(""),D=`<span class="sel"><select id="mpick" aria-label="${p("\\u9078\\u6708\\u4EFD","Choose month","\\u6708\\u3092\\u9078\\u629E","\\uC6D4 \\uC120\\uD0DD")}">${j}</select></span>`,w=`<div class="bxbar"><div class="sels">${y}${D}</div><div class="meta"><span>${p("\\u7D71\\u8A08\\u4F9D\\u6236\\u7C4D\\u767B\\u8A18\\u6708\\u4EFD","By month of registration","\\u6238\\u7C4D\\u767B\\u9332\\u6708\\u3067\\u96C6\\u8A08","\\uD638\\uC801 \\uB4F1\\uB85D \\uC6D4 \\uAE30\\uC900")}</span><a href="${bn}" target="_blank" rel="noopener">${p("\\u8CC7\\u6599\\u4F86\\u6E90\\u8207\\u53E3\\u5F91","Source and definitions","\\u51FA\\u5178\\u3068\\u5B9A\\u7FA9","\\uCD9C\\uCC98\\uC640 \\uAE30\\uC900")}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></div></div>`,T=`<h2 class="kh">${p("\\u7576\\u6708\\u6982\\u6CC1","This month","\\u5F53\\u6708\\u306E\\u6982\\u6CC1","\\uC774\\uB2EC\\uC758 \\uD604\\uD669")}<span id="kmon">${g.ml(i)}</span></h2><section class="box kpi"><div class="kcols" id="kcols">${g.kpi(C)}</div></section>`,z=`<section class="box ytd" id="ybox">${g.ytd(C)}</section>`,s=Q(d[i])-Z(d[i]),B=s<0?p(`${f} \\u6708\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A ${M(-s)} \\u4EBA`,`${it[f-1]}: ${M(-s)} more deaths than births`,`${f}\\u6708\\u306F\\u6B7B\\u4EA1\\u304C\\u51FA\\u751F\\u3088\\u308A${M(-s)}\\u4EBA\\u591A\\u3044`,`${f}\\uC6D4 \\uC0AC\\uB9DD\\uC774 \\uCD9C\\uC0DD\\uBCF4\\uB2E4 ${M(-s)}\\uBA85 \\uB9CE\\uC74C`):s>0?p(`${f} \\u6708\\u51FA\\u751F\\u6BD4\\u6B7B\\u4EA1\\u591A ${M(s)} \\u4EBA`,`${it[f-1]}: ${M(s)} more births than deaths`,`${f}\\u6708\\u306F\\u51FA\\u751F\\u304C\\u6B7B\\u4EA1\\u3088\\u308A${M(s)}\\u4EBA\\u591A\\u3044`,`${f}\\uC6D4 \\uCD9C\\uC0DD\\uC774 \\uC0AC\\uB9DD\\uBCF4\\uB2E4 ${M(s)}\\uBA85 \\uB9CE\\uC74C`):p(`${f} \\u6708\\u51FA\\u751F\\u548C\\u6B7B\\u4EA1\\u4E00\\u6A23\\u591A`,`${it[f-1]}: births equal deaths`,`${f}\\u6708\\u306F\\u51FA\\u751F\\u3068\\u6B7B\\u4EA1\\u304C\\u540C\\u6570`,`${f}\\uC6D4 \\uCD9C\\uC0DD\\uACFC \\uC0AC\\uB9DD\\uC774 \\uAC19\\uC74C`),P=[["12",p("\\u8FD112\\u500B\\u6708","12 months","\\u76F4\\u8FD112\\u304B\\u6708","\\uCD5C\\uADFC 12\\uAC1C\\uC6D4"),m.slice(-12)],["5",p("\\u8FD1 5 \\u5E74","5 years","\\u76F4\\u8FD15\\u5E74","\\uCD5C\\uADFC 5\\uB144"),m.slice(-60)],["all",p("\\u6B77\\u5E74","All years","\\u5168\\u671F\\u9593","\\uC804\\uCCB4"),m]],nt=`<div class="seg" role="group" aria-label="${p("\\u671F\\u9593","Period","\\u671F\\u9593","\\uAE30\\uAC04")}">${P.map(([e,v],J)=>`<button type="button" data-v="${e}" aria-pressed="${J===0}">${v}</button>`).join("")}</div>`,V=`<section class="box trend" id="trend"><div class="th"><div><h2>${p("\\u51FA\\u751F\\u8207\\u6B7B\\u4EA1\\u8DA8\\u52E2","Births and deaths","\\u51FA\\u751F\\u3068\\u6B7B\\u4EA1\\u306E\\u63A8\\u79FB","\\uCD9C\\uC0DD\\uACFC \\uC0AC\\uB9DD \\uCD94\\uC774")}</h2><p class="lead">${B}</p></div>${nt}</div><p class="lg"><span><i class="lk b"></i>${p("\\u51FA\\u751F\\u4EBA\\u6578","Births","\\u51FA\\u751F\\u6570","\\uCD9C\\uC0DD\\uC544 \\uC218")}</span><span><i class="lk d"></i>${p("\\u6B7B\\u4EA1\\u4EBA\\u6578","Deaths","\\u6B7B\\u4EA1\\u6570","\\uC0AC\\uB9DD\\uC790 \\uC218")}</span></p>`+P.map(([e,,v],J)=>`<div class="tv" data-v="${e}"${J?" hidden":""}>${vn(v,d,e)}</div>`).join("")+"</section>",S=p("\\uFF5C"," | ","\\uFF5C"," | "),L=p("\\u8FD1\\u4E09\\u5E74\\u6BD4\\u8F03","last three years","\\u76F4\\u8FD13\\u5E74\\u306E\\u6BD4\\u8F03","\\uCD5C\\uADFC 3\\uB144 \\uBE44\\uAD50"),Y=e=>`<span class="h2m">${e}</span><span class="sep">${S}</span><span class="h2s">${L}</span>`,U=Ot(d,l,"b",Y(p("\\u6BCF\\u6708\\u51FA\\u751F\\u4EBA\\u6578","Monthly births","\\u6708\\u5225\\u51FA\\u751F\\u6570","\\uC6D4\\uBCC4 \\uCD9C\\uC0DD\\uC544 \\uC218"))),tt=Ot(d,l,"d",Y(p("\\u6BCF\\u6708\\u6B7B\\u4EA1\\u4EBA\\u6578","Monthly deaths","\\u6708\\u5225\\u6B7B\\u4EA1\\u6570","\\uC6D4\\uBCC4 \\uC0AC\\uB9DD\\uC790 \\uC218"))),et=Ot(d,l,"g",Y(p("\\u6BCF\\u6708\\u81EA\\u7136\\u589E\\u6E1B","Monthly natural change","\\u6708\\u5225\\u81EA\\u7136\\u5897\\u6E1B","\\uC6D4\\uBCC4 \\uC790\\uC5F0 \\uC99D\\uAC10"))),W=new Map;for(let e of m){let v=d[e];if(!v)continue;let J=e.slice(0,4),G=W.get(J)||[0,0,0,0];G[0]+=Q(v),G[1]+=Z(v),G[2]++,G[3]=+e.slice(5),W.set(J,G)}let n=(e,v)=>p(`1\\uFF5E${v[3]} \\u6708`,`Jan\\u2013${it[v[3]-1]}`,`1\\uFF5E${v[3]}\\u6708`,`1~${v[3]}\\uC6D4`),a=[...W].find(([,e])=>e[2]<12),x=a?`<p class="lead">${p(`${a[0]} \\u5E74\\u70BA ${n(...a)}\\u7D2F\\u8A08`,`${a[0]} covers ${n(...a)}`,`${a[0]}\\u5E74\\u306F${n(...a)}\\u306E\\u7D2F\\u8A08`,`${a[0]}\\uB144\\uC740 ${n(...a)} \\uB204\\uACC4`)}</p>`:"",k=Math.max(1,...[...W.values()].flatMap(e=>[e[0],e[1]])),A=(e,v)=>`<td class="n bar"><span class="cb"><i class="${v}" style="width:${(e/k*100).toFixed(1)}%"></i></span><span>${M(e)}</span></td>`,I=[...W].sort((e,v)=>e[0]<v[0]?1:-1).map(([e,v])=>`<tr><td>${p(e+" \\u5E74",e,e+"\\u5E74",e+"\\uB144")}${v[2]<12?`<small class="pm">${n(e,v)}</small>`:""}</td>${A(v[0],"b")}${A(v[1],"d")}<td class="n">${dt(v[0]-v[1])}</td></tr>`).join(""),O=_.EN?\'<span class="nf">Natural change</span><span class="ns">Nat. change</span>\':p("\\u81EA\\u7136\\u589E\\u6E1B","","\\u81EA\\u7136\\u5897\\u6E1B","\\uC790\\uC5F0 \\uC99D\\uAC10"),H=`<section class="box ann" id="ann"><h2>${p("\\u6B77\\u5E74\\u51FA\\u751F\\u8207\\u6B7B\\u4EA1\\u4EBA\\u6578","Births and deaths by year","\\u5E74\\u5225\\u306E\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570","\\uC5F0\\uB3C4\\uBCC4 \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD\\uC790 \\uC218")}</h2>${x}<div class="ctw"><table class="ct at"><thead><tr><th>${p("\\u5E74\\u4EFD","Year","\\u5E74","\\uC5F0\\uB3C4")}</th><th class="n">${p("\\u51FA\\u751F\\u4EBA\\u6578","Births","\\u51FA\\u751F\\u6570","\\uCD9C\\uC0DD\\uC544 \\uC218")}</th><th class="n">${p("\\u6B7B\\u4EA1\\u4EBA\\u6578","Deaths","\\u6B7B\\u4EA1\\u6570","\\uC0AC\\uB9DD\\uC790 \\uC218")}</th><th class="n">${O}</th></tr></thead><tbody>${I}</tbody></table></div></section>`,F=g.county({per:"ytd",met:"b",mode:"r"}),h=Object.entries(r.counties).filter(([e])=>gt[e]).map(([e,v])=>`<path d="${v}" data-c="${e}" data-n="${pt(rt(e))}" data-u="${u}${gt[e]}/" tabindex="0"${e===t?\' class="me"\':""} style="fill:${F.fills[e]||"var(--chip)"}"/>`).join(""),b=un.map(([e,v])=>{let J=F.fills[e];return`<rect x="24" y="${v}" width="170" height="90" rx="12" class="isl${e===t?" me":""}" data-c="${e}" data-n="${pt(rt(e))}" data-u="${u}${gt[e]}/" tabindex="0" style="fill:${J||"var(--chip)"}"/><text x="109" y="${v+53}" text-anchor="middle" style="fill:${J?g.ink(J):"var(--fg)"}">${p(e.slice(0,2),rt(e),e.slice(0,2),ft.ko.ISLAND_SHORT[e])}</text>`}).join(""),q=g.periods().map((e,v)=>`<option value="${e.v}"${v?"":" selected"}>${e.lab}</option>`).join(""),K=[["b",p("\\u51FA\\u751F\\u4EBA\\u6578","Births","\\u51FA\\u751F\\u6570","\\uCD9C\\uC0DD\\uC544 \\uC218")],["d",p("\\u6B7B\\u4EA1\\u4EBA\\u6578","Deaths","\\u6B7B\\u4EA1\\u6570","\\uC0AC\\uB9DD\\uC790 \\uC218")],["g",p("\\u81EA\\u7136\\u589E\\u6E1B","Natural change","\\u81EA\\u7136\\u5897\\u6E1B","\\uC790\\uC5F0 \\uC99D\\uAC10")]],X=`<section class="box cbox" id="cbox"><div class="ch"><div><h2>${p("\\u5404\\u7E23\\u5E02\\u6BD4\\u8F03","By county","\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u6BD4\\u8F03","\\uC2DC\\xB7\\uD604\\uBCC4 \\uBE44\\uAD50")}</h2><p class="lead" id="csub">${F.sub}</p></div><div class="cctl"><label class="per"><span>${p("\\u671F\\u9593\\uFF1A","Period:","\\u671F\\u9593\\uFF1A","\\uAE30\\uAC04:")}</span><span class="sel"><select id="cper">${q}</select></span></label><span class="sel"><select id="cmet" aria-label="${p("\\u9805\\u76EE","Measure","\\u9805\\u76EE","\\uD56D\\uBAA9")}">${K.map(([e,v])=>`<option value="${e}"${e==="b"?" selected":""}>${v}</option>`).join("")}</select></span><div class="seg" id="cmode" role="group" aria-label="${p("\\u55AE\\u4F4D","Unit","\\u5358\\u4F4D","\\uB2E8\\uC704")}"><button type="button" data-v="n" aria-pressed="false">${p("\\u4EBA\\u6578","Count","\\u4EBA\\u6570","\\uC778\\uC6D0")}</button><button type="button" data-v="r" aria-pressed="true">${p("\\u6BCF\\u5343\\u4EBA\\u6BD4\\u7387","Per 1,000","\\u5343\\u4EBA\\u3042\\u305F\\u308A","1,000\\uBA85\\uB2F9")}</button></div></div></div><div class="cb2"><div class="cmap"><svg class="tmap" viewBox="0 0 ${r.width} ${r.height}" role="img" aria-label="${p("\\u5404\\u7E23\\u5E02\\u5730\\u5716","Map by county","\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u5730\\u56F3","\\uC2DC\\xB7\\uD604\\uBCC4 \\uC9C0\\uB3C4")}">${h}${b}</svg><div class="mleg" id="mleg">${F.legend}</div></div><div class="ctw"><table class="ct" id="ctab">${F.table}</table></div></div></section>`;return{last:i,y:l,m:f,html:`${w}${T}${z}${V}<div class="two">${U}${tt}</div>${et}${H}${X}`,json:JSON.stringify(N)}}function Vt(t,o,c,r){let u=Object.keys(t.\\u5168\\u53F0).sort().slice(-60),d=g=>u.map(C=>g[C]===void 0?null:g[C]),m={},i={},l={},f={},N={};for(let[g,C]of At)m[g]=d(t[g]||{}),i[g]=u.map(E=>o[g]&&o[g][E]!==void 0?o[g][E]:null),l[g]=rt(g),f[g]=`${r}${C}/`,/ County$/.test(l[g])&&(N[g]=l[g].replace(/ County$/," Co."));return{m:u,t:d(t[c]),c:m,p:i,g:{lang:_.LANG,me:c,order:At.map(([g])=>g),names:l,urls:f,short:N}}}function Wt(t,o,c,r){return JSON.stringify(Vt(t,o,c,r?"../":""))}function Xt(t,o,c,r,u){let d=u?"../":"",{last:m,y:i,m:l,html:f,json:N}=$n(r,o,c,t,d),g=o[r][m],C=[1,2,3,4,5,6,7,8,9,10,11,12].slice(0,l).map(P=>o[r][`${i}-${String(P).padStart(2,"0")}`]),E=l>1&&C.every(P=>P)?[0,1,2,3].map(P=>C.reduce((nt,V)=>nt+V[P],0)):null,y=`births/${u?u+"/":""}`,j=`${xn}/${fn[_.LANG]}${y}`,D=mt(m),w,T,z,s;_.EN?(s=r==="\\u5168\\u53F0"?"Taiwan":`${rt(r)}, Taiwan`,w=`${s} Births and Deaths | Yearly and Monthly Statistics`,T=`Taiwan vital statistics from the Ministry of the Interior: ${s} recorded ${M(Q(g))} births and ${M(Z(g))} deaths in ${D}.`+(E?` Jan\\u2013${it[l-1]} ${i}: ${M(Q(E))} births, ${M(Z(E))} deaths.`:"")+" Natural change (births minus deaths), comparison with the past two years, and a county map.",z=`<div>Department of Household Registration, Ministry of the Interior | Natural change = births \\u2212 deaths, not counting migration. Per 1,000 = people in the period \\xF7 population at the end of the period \\xD7 1,000.</div>\n    <div>Source: Department of Household Registration, Ministry of the Interior, open data (monthly births and deaths by village, added up here by county and for all of Taiwan; March 2022, missing from the village data, is the official 2022 annual total minus the other 11 months). Figures are by month of registration, not the month of birth or death. Checked daily; usually published early in the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):_.JA?(s=r==="\\u5168\\u53F0"?"\\u53F0\\u6E7E":`\\u53F0\\u6E7E\\u30FB${rt(r)}`,w=`${s}\\u306E\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\uFF5C\\u5E74\\u6B21\\u7D71\\u8A08\\u3068\\u6700\\u65B0\\u6708\\u5831`,T=`\\u5185\\u653F\\u90E8\\u6238\\u653F\\u53F8\\u306E\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${D}\\u306E${s}\\u306E\\u51FA\\u751F\\u6570\\u306F ${M(Q(g))}\\u4EBA\\u3001\\u6B7B\\u4EA1\\u6570\\u306F ${M(Z(g))}\\u4EBA\\u3002`+(E?`${i}\\u5E741\\uFF5E${l}\\u6708\\u306E\\u7D2F\\u8A08\\u306F\\u51FA\\u751F ${M(Q(E))}\\u4EBA\\u3001\\u6B7B\\u4EA1 ${M(Z(E))}\\u4EBA\\u3002`:"")+"\\u81EA\\u7136\\u5897\\u6E1B\\uFF08\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1\\uFF09\\u3001\\u904E\\u53BB2\\u5E74\\u3068\\u306E\\u6BD4\\u8F03\\u3001\\u770C\\u30FB\\u5E02\\u5225\\u306E\\u5730\\u56F3\\u3002",z=`<div>\\u5185\\u653F\\u90E8\\u6238\\u653F\\u53F8\\uFF5C\\u81EA\\u7136\\u5897\\u6E1B\\uFF1D\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1\\u3001\\u4EBA\\u53E3\\u79FB\\u52D5\\u306F\\u542B\\u307F\\u307E\\u305B\\u3093\\u3002\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF1D\\u671F\\u9593\\u5185\\u306E\\u4EBA\\u6570 \\xF7 \\u671F\\u672B\\u4EBA\\u53E3 \\xD7 1,000\\u3002</div>\n    <div>\\u51FA\\u5178\\uFF1A\\u5185\\u653F\\u90E8\\u6238\\u653F\\u53F8\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u300C\\u52D5\\u614B\\u8CC7\\u6599\\u7D71\\u8A08\\u8868\\u300D\\uFF08\\u6751\\u91CC\\u5225\\u306E\\u6BCE\\u6708\\u306E\\u51FA\\u751F\\u6570\\u30FB\\u6B7B\\u4EA1\\u6570\\u3092\\u3001\\u672C\\u30B5\\u30A4\\u30C8\\u3067\\u770C\\u30FB\\u5E02\\u5225\\u3068\\u53F0\\u6E7E\\u5168\\u4F53\\u306B\\u96C6\\u8A08\\u3002\\u6751\\u91CC\\u5225\\u30C7\\u30FC\\u30BF\\u306B\\u306A\\u30442022\\u5E743\\u6708\\u306F\\u3001\\u6238\\u653F\\u53F8\\u306E2022\\u5E74\\u5E74\\u9593\\u7D71\\u8A08\\u304B\\u3089\\u4ED6\\u306E11\\u304B\\u6708\\u3092\\u5F15\\u3044\\u305F\\u5024\\uFF09\\u3002\\u6570\\u5024\\u306F\\u6238\\u7C4D\\u767B\\u9332\\u306E\\u6708\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3001\\u5B9F\\u969B\\u306B\\u51FA\\u751F\\u30FB\\u6B7B\\u4EA1\\u3057\\u305F\\u6708\\u3067\\u306F\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6BCE\\u65E5\\u78BA\\u8A8D\\u3057\\u3066\\u304A\\u308A\\u3001\\u901A\\u5E38\\u306F\\u7FCC\\u6708\\u4E0A\\u65EC\\u306B\\u524D\\u6708\\u5206\\u304C\\u767A\\u8868\\u3055\\u308C\\u307E\\u3059\\u3002</div>\n    <div>${ft.ja.FOOT}</div>`):_.KO?(s=r==="\\u5168\\u53F0"?"\\uB300\\uB9CC":`\\uB300\\uB9CC ${rt(r)}`,w=`${s} \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD\\uC790 \\uC218 | \\uC5F0\\uB3C4\\uBCC4 \\uD1B5\\uACC4\\uC640 \\uCD5C\\uC2E0 \\uC6D4\\uAC04 \\uD1B5\\uACC4`,T=`\\uB0B4\\uC815\\uBD80 \\uD638\\uC815\\uC0AC \\uCD5C\\uC2E0 \\uD1B5\\uACC4: ${D} ${s}\\uC758 \\uCD9C\\uC0DD\\uC544 \\uC218\\uB294 ${M(Q(g))}\\uBA85, \\uC0AC\\uB9DD\\uC790 \\uC218\\uB294 ${M(Z(g))}\\uBA85.`+(E?` ${i}\\uB144 1~${l}\\uC6D4 \\uB204\\uACC4\\uB294 \\uCD9C\\uC0DD ${M(Q(E))}\\uBA85, \\uC0AC\\uB9DD ${M(Z(E))}\\uBA85.`:"")+" \\uC790\\uC5F0 \\uC99D\\uAC10(\\uCD9C\\uC0DD\\u2212\\uC0AC\\uB9DD), \\uCD5C\\uADFC 2\\uB144\\uACFC\\uC758 \\uBE44\\uAD50, \\uC2DC\\xB7\\uD604\\uBCC4 \\uC9C0\\uB3C4.",z=`<div>\\uB0B4\\uC815\\uBD80 \\uD638\\uC815\\uC0AC | \\uC790\\uC5F0 \\uC99D\\uAC10 = \\uCD9C\\uC0DD \\u2212 \\uC0AC\\uB9DD, \\uC778\\uAD6C \\uC774\\uB3D9\\uC740 \\uD3EC\\uD568\\uD558\\uC9C0 \\uC54A\\uC2B5\\uB2C8\\uB2E4. 1,000\\uBA85\\uB2F9 = \\uAE30\\uAC04 \\uB0B4 \\uC778\\uC6D0 \\xF7 \\uAE30\\uAC04 \\uB9D0 \\uC778\\uAD6C \\xD7 1,000.</div>\n    <div>\\uCD9C\\uCC98: \\uB0B4\\uC815\\uBD80 \\uD638\\uC815\\uC0AC \\uACF5\\uACF5\\uB370\\uC774\\uD130 \\u300C\\uB3D9\\uD0DC\\uC790\\uB8CC\\uD1B5\\uACC4\\uD45C\\u300D(\\uCD0C\\uB9AC\\uBCC4 \\uC6D4\\uAC04 \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD\\uC790 \\uC218\\uB97C \\uC774 \\uC0AC\\uC774\\uD2B8\\uC5D0\\uC11C \\uC2DC\\xB7\\uD604\\uBCC4\\uACFC \\uB300\\uB9CC \\uC804\\uCCB4\\uB85C \\uD569\\uC0B0. \\uCD0C\\uB9AC\\uBCC4 \\uC790\\uB8CC\\uC5D0 \\uC5C6\\uB294 2022\\uB144 3\\uC6D4\\uC740 \\uD638\\uC815\\uC0AC 2022\\uB144 \\uC5F0\\uAC04 \\uD1B5\\uACC4\\uC5D0\\uC11C \\uB098\\uBA38\\uC9C0 11\\uAC1C\\uC6D4\\uC744 \\uBE80 \\uAC12). \\uC218\\uCE58\\uB294 \\uD638\\uC801 \\uB4F1\\uB85D \\uC6D4 \\uAE30\\uC900\\uC774\\uBA70 \\uC2E4\\uC81C \\uCD9C\\uC0DD\\xB7\\uC0AC\\uB9DD \\uC6D4\\uC774 \\uC544\\uB2D9\\uB2C8\\uB2E4. \\uB9E4\\uC77C \\uD655\\uC778\\uD558\\uBA70, \\uBCF4\\uD1B5 \\uB2E4\\uC74C \\uB2EC \\uCD08\\uC5D0 \\uC804\\uC6D4\\uBD84\\uC774 \\uBC1C\\uD45C\\uB429\\uB2C8\\uB2E4.</div>\n    <div>${ft.ko.FOOT}</div>`):(s=r==="\\u5168\\u53F0"?"\\u53F0\\u7063":r,w=`${s}\\u51FA\\u751F\\u8207\\u6B7B\\u4EA1\\u4EBA\\u6578\\uFF5C\\u6B77\\u5E74\\u7D71\\u8A08\\u8207\\u6700\\u65B0\\u6708\\u5831`,T=`\\u5167\\u653F\\u90E8\\u6236\\u653F\\u53F8\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${D}${r==="\\u5168\\u53F0"?"\\u5168\\u53F0":r}\\u51FA\\u751F ${M(Q(g))} \\u4EBA\\u3001\\u6B7B\\u4EA1 ${M(Z(g))} \\u4EBA\\u3002`+(E?`${i} \\u5E74 1\\uFF5E${l} \\u6708\\u7D2F\\u8A08\\u51FA\\u751F ${M(Q(E))} \\u4EBA\\u3001\\u6B7B\\u4EA1 ${M(Z(E))} \\u4EBA\\u3002`:"")+"\\u81EA\\u7136\\u589E\\u6E1B\\uFF08\\u51FA\\u751F\\u6E1B\\u6B7B\\u4EA1\\uFF09\\u3001\\u8DDF\\u524D\\u5169\\u5E74\\u6BD4\\u8F03\\u3001\\u5404\\u7E23\\u5E02\\u5730\\u5716\\u3002",z=`<div>\\u5167\\u653F\\u90E8\\u6236\\u653F\\u53F8\\uFF5C\\u81EA\\u7136\\u589E\\u6E1B\\uFF1D\\u51FA\\u751F\\uFF0D\\u6B7B\\u4EA1\\uFF0C\\u4E0D\\u542B\\u4EBA\\u53E3\\u9077\\u79FB\\uFF1B\\u6BCF\\u5343\\u4EBA\\u6BD4\\u7387\\uFF1D\\u671F\\u9593\\u5167\\u4EBA\\u6578 \\xF7 \\u671F\\u672B\\u4EBA\\u53E3 \\xD7 1,000\\u3002</div>\n    <div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u5167\\u653F\\u90E8\\u6236\\u653F\\u53F8\\u958B\\u653E\\u8CC7\\u6599\\u300C\\u52D5\\u614B\\u8CC7\\u6599\\u7D71\\u8A08\\u8868\\u300D\\uFF08\\u5404\\u6751\\u91CC\\u6BCF\\u6708\\u51FA\\u751F\\u3001\\u6B7B\\u4EA1\\u6578\\uFF0C\\u672C\\u7AD9\\u52A0\\u7E3D\\u6210\\u7E23\\u5E02\\u8207\\u5168\\u53F0\\uFF1B\\u6751\\u91CC\\u8CC7\\u6599\\u7F3A\\u7684 2022 \\u5E74 3 \\u6708\\uFF0C\\u7528\\u6236\\u653F\\u53F8 2022 \\u5E74\\u5168\\u5E74\\u7D71\\u8A08\\u6E1B\\u53BB\\u5176\\u4ED6 11 \\u500B\\u6708\\uFF09\\u3002\\u6578\\u5B57\\u4F9D\\u6236\\u7C4D\\u767B\\u8A18\\u6708\\u4EFD\\u8A08\\u7B97\\uFF0C\\u4E0D\\u662F\\u5BE6\\u969B\\u51FA\\u751F\\u6216\\u6B7B\\u4EA1\\u7684\\u6708\\u4EFD\\uFF1B\\u6BCF\\u5929\\u6AA2\\u67E5\\u4E00\\u6B21\\uFF0C\\u901A\\u5E38\\u6BCF\\u6708\\u4E0A\\u65EC\\u516C\\u5E03\\u4E0A\\u500B\\u6708\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`);let B=`<div class="wrap">\n  ${f}\n  <footer id="src">\n    ${z}\n  </footer>\n</div>`;return{title:w,desc:T,url:j,wrap:B,json:N}}var zt=gt,Qt=Gt;var Zt=`<script>\n(function () {\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var A = (`+Qt.toString()+`)(D, D.g);\n  var cp = document.getElementById("cpick");\n  if (cp) cp.addEventListener("change", function () { location.href = cp.value; });\n  // \\u63DB\\u6708\\u4EFD\\uFF1A\\u7576\\u6708\\u6982\\u6CC1\\u3001\\u4ECA\\u5E74\\u7D2F\\u8A08\\u8DDF\\u8457\\u63DB\n  var mp = document.getElementById("mpick");\n  if (mp) mp.addEventListener("change", function () {\n    var i = D.m.indexOf(mp.value); if (i < 0) return;\n    document.getElementById("kmon").textContent = A.ml(D.m[i]);\n    document.getElementById("kcols").innerHTML = A.kpi(i);\n    document.getElementById("ybox").innerHTML = A.ytd(i);\n  });\n  // \\u5207\\u63DB\\u6309\\u9215\n  function seg(box, fn) {\n    if (!box) return;\n    var bs = box.querySelectorAll("button");\n    bs.forEach(function (b) { b.addEventListener("click", function () { bs.forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); fn(b.getAttribute("data-v")); }); });\n  }\n  seg(document.querySelector("#trend .seg"), function (v) {\n    document.querySelectorAll("#trend .tv").forEach(function (t) { t.hidden = t.getAttribute("data-v") !== v; });\n  });\n  // \\u5716\\u4E0A\\u6ED1\\u904E\\u6216\\u9EDE\\uFF1A\\u8DF3\\u51FA\\u90A3\\u4E00\\u500B\\u6708\\u7684\\u6578\\u5B57\n  document.querySelectorAll(".fp").forEach(function (fp) {\n    var tip = fp.querySelector(".ftip"), cur = null;\n    if (!tip) return;\n    function hide() { tip.hidden = true; if (cur) cur.classList.remove("on"); cur = null; }\n    function show(h) {\n      if (cur) cur.classList.remove("on");\n      cur = h; h.classList.add("on");\n      tip.textContent = h.getAttribute("data-tip"); tip.hidden = false;\n      var w = fp.clientWidth, tw = tip.offsetWidth, x = h.offsetLeft + h.offsetWidth / 2 - tw / 2;\n      tip.style.left = Math.max(0, Math.min(w - tw, x)) + "px";\n    }\n    fp.querySelectorAll(".hit").forEach(function (h) {\n      h.addEventListener("mouseenter", function () { show(h); });\n      h.addEventListener("focus", function () { show(h); });\n      h.addEventListener("click", function (ev) { ev.stopPropagation(); if (cur === h) hide(); else show(h); });\n    });\n    fp.addEventListener("mouseleave", hide);\n    document.addEventListener("click", function (ev) { if (!fp.contains(ev.target)) hide(); });\n  });\n  // \\u5404\\u7E23\\u5E02\\u6BD4\\u8F03\n  var st = { per: "ytd", met: "b", mode: "r" };\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tab = document.getElementById("ctab");\n  if (!tab) return;\n  function draw() {\n    var o = A.county(st);\n    document.getElementById("csub").textContent = o.sub;\n    document.getElementById("mleg").innerHTML = o.legend;\n    tab.innerHTML = o.table;\n    shapes.forEach(function (s) {\n      var c = o.fills[s.getAttribute("data-c")] || "";\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? A.ink(c) : "";\n    });\n  }\n  var per = document.getElementById("cper"), met = document.getElementById("cmet");\n  if (per) per.addEventListener("change", function () { st.per = per.value; draw(); });\n  if (met) met.addEventListener("change", function () { st.met = met.value; draw(); });\n  seg(document.getElementById("cmode"), function (v) { st.mode = v; draw(); });\n  // \\u5730\\u5716\\u548C\\u8868\\u683C\\u5C0D\\u7167\\uFF1A\\u6ED1\\u904E\\u7E23\\u5E02\\uFF0C\\u8868\\u683C\\u90A3\\u4E00\\u5217\\u4EAE\\u8D77\\u4F86\\uFF1B\\u9EDE\\u7E23\\u5E02\\u9032\\u5165\\u8A72\\u7E23\\u5E02\\u7684\\u9801\\u9762\n  function mark(c, on) {\n    var tr = tab.querySelector(\'tr[data-c="\' + c + \'"]\'); if (tr) tr.classList.toggle("on", on);\n    shapes.forEach(function (s) { if (s.getAttribute("data-c") === c) s.classList.toggle("on", on); });\n  }\n  shapes.forEach(function (s) {\n    var c = s.getAttribute("data-c");\n    s.addEventListener("mouseenter", function () { mark(c, true); });\n    s.addEventListener("mouseleave", function () { mark(c, false); });\n    s.addEventListener("click", function () { location.href = s.getAttribute("data-u"); });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n  });\n  tab.addEventListener("mouseover", function (ev) { var tr = ev.target.closest("tr[data-c]"); if (tr) mark(tr.getAttribute("data-c"), true); });\n  tab.addEventListener("mouseout", function (ev) { var tr = ev.target.closest("tr[data-c]"); if (tr) mark(tr.getAttribute("data-c"), false); });\n})();\n<\\/script>`;(async function(){try{let t=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?births\\/(?:([a-z-]+)\\/)?$/);if(!t)return;let o={en:"en",jp:"ja",kr:"ko"}[t[1]]||"zh",c=t[2]||"",r=c?Object.keys(zt).find(y=>zt[y]===c):"\\u5168\\u53F0";if(!r)return;let u=document.getElementById("bd-data"),d=document.querySelector(".wrap");if(!u||!d)return;let m=await fetch("/data/births/monthly.csv",{cache:"no-cache"}).then(y=>y.ok?y.text():null).catch(()=>null);if(!m)return;let{data:i,pop:l}=_t(m);if(!i[r]||(Nt(o),Wt(i,l,r,c)===u.textContent))return;let f=await fetch("/reservoir/taiwan-map.json").then(y=>y.ok?y.json():null).catch(()=>null);if(!f)return;let N=Xt(f,i,l,r,c),g=document.createElement("div");g.innerHTML=N.wrap;let C=g.firstElementChild;if(!C)return;d.replaceWith(C),u.textContent=N.json,document.title=N.title;for(let[y,j]of[[\'meta[name="description"]\',N.desc],[\'meta[property="og:description"]\',N.desc],[\'meta[property="og:title"]\',N.title]]){let D=document.querySelector(y);D&&D.setAttribute("content",j)}let E=document.createElement("script");E.textContent=Zt.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(E)}catch(t){console.log("\\u51FA\\u751F\\u6B7B\\u4EA1\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",t)}})();})();\n';

// build/client_flights.txt
var client_flights_default = '(()=>{var Y={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}},ft={FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},ht={FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}};var gt=["ALL","TPE","KHH","TSA","RMQ"],mt=`<script>\n(function () {\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  function L(zh, en, ja, ko) { return EN ? en : JA ? ja : KO ? ko : zh; }\n  function f(x) { return x.toLocaleString("en-US"); }\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u6578\\u5B57\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  // \\u8F09\\u5BA2\\u7387\\u5716\\uFF1A\\u63DB\\u6A5F\\u5834\n  document.querySelectorAll("[data-swap]").forEach(function (grp) {\n    var box = grp.closest(".box");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        box.querySelectorAll("[data-pane]").forEach(function (p) { p.hidden = p.getAttribute("data-pane") !== b.getAttribute("data-k"); });\n      });\n    });\n  });\n\n  // \\u822A\\u9EDE\\u3001\\u822A\\u7A7A\\u516C\\u53F8\\u6392\\u884C\n  var D = JSON.parse(document.getElementById("rt-data").textContent);\n  var st = { p: D.P[0][0], s: "ALL", o: "pax", all: false };\n  var rbody = document.getElementById("rt-routes"), abody = document.getElementById("rt-airlines");\n  var more = document.getElementById("rt-more"), note = document.getElementById("rt-note");\n  function nm(list, i) { return (EN || JA || KO ? list[1][i] : null) || list[0][i]; }\n  function lfCell(p, s) {\n    var v = s ? p / s * 100 : 0;\n    return \'<td class="n lfc">\' + v.toFixed(1) + \'%<i><b style="width:\' + Math.min(100, v).toFixed(0) + \'%"></b></i></td>\';\n  }\n  function agg(rows, key) {\n    var m = {};\n    rows.forEach(function (r) {\n      var k = r[key], a = m[k] || (m[k] = { k: k, reg: r[0], f: 0, s: 0, p: 0, sub: [] });\n      a.f += r[3]; a.s += r[4]; a.p += r[5]; a.sub.push(r);\n    });\n    return Object.keys(m).map(function (k) { return m[k]; });\n  }\n  function sort(list) {\n    var min = D.min[st.p] || 0;\n    if (st.o === "pax") return list.sort(function (a, b) { return b.p - a.p; });\n    var ok = list.filter(function (a) { return a.f >= min; });\n    return ok.sort(function (a, b) { return st.o === "hi" ? b.p / b.s - a.p / a.s : a.p / a.s - b.p / b.s; });\n  }\n  function render() {\n    var rows = (D.D[st.p] || {})[st.s] || [];\n    var routes = sort(agg(rows, 1)), lines = sort(agg(rows, 2));\n    var lim = st.all ? 1e9 : 20, h = "";\n    routes.slice(0, lim).forEach(function (a, i) {\n      h += \'<tr class="main" data-i="\' + i + \'"><td class="r">\' + (i + 1) + "</td><td>" + nm(D.dn, a.k) +\n        (a.reg === 1 ? \'<span class="tag">\' + L("\\u5169\\u5CB8", "Mainland China", "\\u4E2D\\u56FD\\u5927\\u9678", "\\uC911\\uAD6D \\uBCF8\\uD1A0") + "</span>" : "") + \'</td><td class="n">\' + f(a.p) +\n        "</td>" + lfCell(a.p, a.s) + \'<td class="n fl">\' + f(a.f) + "</td></tr>";\n      a.sub.sort(function (x, y) { return y[5] - x[5]; }).forEach(function (r) {\n        h += \'<tr class="sub" data-of="\' + i + \'" hidden><td></td><td>\' + nm(D.an, r[2]) + \'</td><td class="n">\' + f(r[5]) + "</td>" +\n          lfCell(r[5], r[4]) + \'<td class="n fl">\' + f(r[3]) + "</td></tr>";\n      });\n    });\n    rbody.innerHTML = h;\n    more.hidden = routes.length <= 20;\n    more.textContent = st.all ? L("\\u53EA\\u770B\\u524D 20 \\u540D", "Show top 20", "\\u4E0A\\u4F4D20\\u4F4D\\u3060\\u3051\\u8868\\u793A", "\\uC0C1\\uC704 20\\uAC1C\\uB9CC \\uBCF4\\uAE30") : L("\\u770B\\u5168\\u90E8 " + routes.length + " \\u500B\\u822A\\u9EDE", "Show all " + routes.length + " destinations", "\\u5168" + routes.length + "\\u5C31\\u822A\\u5730\\u3092\\u8868\\u793A", "\\uC804\\uCCB4 \\uCDE8\\uD56D\\uC9C0 " + routes.length + "\\uACF3 \\uBCF4\\uAE30");\n    h = "";\n    lines.slice(0, st.all ? 1e9 : 20).forEach(function (a, i) {\n      var d = {}; a.sub.forEach(function (r) { d[r[1]] = 1; });\n      h += \'<tr><td class="r">\' + (i + 1) + "</td><td>" + nm(D.an, a.k) + \'</td><td class="n">\' + f(a.p) + "</td>" + lfCell(a.p, a.s) +\n        \'<td class="n fl">\' + Object.keys(d).length + "</td></tr>";\n    });\n    abody.innerHTML = h;\n    drawMap();\n    note.textContent = st.o === "pax" ? "" : L("\\u53EA\\u5217\\u9019\\u6BB5\\u671F\\u9593\\u81F3\\u5C11 " + f(D.min[st.p]) + " \\u500B\\u822A\\u73ED\\u7684\\u822A\\u9EDE\\u548C\\u822A\\u7A7A\\u516C\\u53F8\\u3002",\n      "Only routes and airlines with at least " + f(D.min[st.p]) + " flights in this period.",\n      "\\u3053\\u306E\\u671F\\u9593\\u306B " + f(D.min[st.p]) + " \\u4FBF\\u4EE5\\u4E0A\\u3042\\u308B\\u5C31\\u822A\\u5730\\u30FB\\u822A\\u7A7A\\u4F1A\\u793E\\u3060\\u3051\\u3092\\u8868\\u793A\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002",\n      "\\uC774 \\uAE30\\uAC04\\uC5D0 " + f(D.min[st.p]) + "\\uD3B8 \\uC774\\uC0C1 \\uC6B4\\uD56D\\uD55C \\uCDE8\\uD56D\\uC9C0\\uC640 \\uD56D\\uACF5\\uC0AC\\uB9CC \\uD45C\\uC2DC\\uD569\\uB2C8\\uB2E4.");\n  }\n  // \\u822A\\u7DDA\\u5730\\u5716\\uFF1A\\u7DDA\\u8D8A\\u7C97\\u65C5\\u5BA2\\u8D8A\\u591A\\uFF0C\\u984F\\u8272\\u662F\\u8F09\\u5BA2\\u7387\\uFF08\\u6DFA\\u8272\\u5730\\u5716\\uFF0C\\u8D8A\\u6EFF\\u8D8A\\u6DF1\\uFF09\\uFF1B\\u9EDE\\u57CE\\u5E02\\u770B\\u5404\\u822A\\u7A7A\\u516C\\u53F8\n  var svg = document.getElementById("rt-map"), ov = svg.querySelector(".ov"), info = document.getElementById("rt-info");\n  var LFC = [[90, "#2b5f5b"], [80, "#4b8e89"], [70, "#76b7b2"], [0, "#a9d3cf"]], sel = null, cur = [];\n  function lfColor(v) { for (var i = 0; i < LFC.length; i++) if (v >= LFC[i][0]) return LFC[i][1]; }\n  function showInfo(a) {\n    if (!a) {\n      var tp = 0; cur.forEach(function (x) { tp += x.p; });\n      info.innerHTML = \'<span class="muted">\' + L("\\u5171 " + cur.length + " \\u500B\\u822A\\u9EDE\\u3001\\u65C5\\u5BA2 " + f(tp) + " \\u4EBA\\u6B21\\u3002\\u9EDE\\u5730\\u5716\\u4E0A\\u7684\\u57CE\\u5E02\\u770B\\u5404\\u822A\\u7A7A\\u516C\\u53F8\\u3002",\n        cur.length + " destinations, " + f(tp) + " passengers. Tap a city to see its airlines.",\n        "\\u5C31\\u822A\\u5730 " + cur.length + " \\u304B\\u6240\\u3001\\u65C5\\u5BA2 " + f(tp) + " \\u4EBA\\u3002\\u5730\\u56F3\\u4E0A\\u306E\\u90FD\\u5E02\\u3092\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u822A\\u7A7A\\u4F1A\\u793E\\u5225\\u306B\\u8868\\u793A\\u3057\\u307E\\u3059\\u3002",\n        "\\uCDE8\\uD56D\\uC9C0 " + cur.length + "\\uACF3, \\uC5EC\\uAC1D " + f(tp) + "\\uBA85. \\uC9C0\\uB3C4\\uC758 \\uB3C4\\uC2DC\\uB97C \\uD0ED\\uD558\\uBA74 \\uD56D\\uACF5\\uC0AC\\uBCC4\\uB85C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4.") + "</span>";\n      return;\n    }\n    var h = "<h3>" + nm(D.dn, a.k) + "</h3><div>" + L("\\u65C5\\u5BA2 ", "Passengers ", "\\u65C5\\u5BA2 ", "\\uC5EC\\uAC1D ") + f(a.p) + L("\\u30FB\\u8F09\\u5BA2\\u7387 ", " \\xB7 load factor ", "\\u30FB\\u642D\\u4E57\\u7387 ", " \\xB7 \\uD0D1\\uC2B9\\uB960 ") +\n      (a.p / a.s * 100).toFixed(1) + "%" + L("\\u30FB\\u822A\\u73ED ", " \\xB7 flights ", "\\u30FB\\u4FBF\\u6570 ", " \\xB7 \\uD3B8\\uC218 ") + f(a.f) + "</div>";\n    var top = a.sub.slice().sort(function (x, y) { return y[5] - x[5]; }), mx = top[0][5] || 1;\n    h += \'<ul class="hbars">\' + top.slice(0, 8).map(function (r) {\n      return \'<li><span class="nm">\' + nm(D.an, r[2]) + \'</span><span class="track"><span class="fill" style="width:\' + (r[5] / mx * 100).toFixed(1) +\n        \'%;background:\' + lfColor(r[5] / r[4] * 100) + \'"></span></span><span class="val">\' + f(r[5]) + "<small>" + (r[5] / r[4] * 100).toFixed(1) + "%</small></span></li>";\n    }).join("") + "</ul>";\n    info.innerHTML = h;\n  }\n  function pick(k) {\n    sel = sel === k ? null : k;\n    ov.classList.toggle("dim", sel !== null);\n    ov.querySelectorAll("[data-k]").forEach(function (e) { e.classList.toggle("on", +e.getAttribute("data-k") === sel); });\n    showInfo(cur.filter(function (a) { return a.k === sel; })[0]);\n  }\n  function drawMap() {\n    var rows = (D.D[st.p] || {})[st.s] || [], u = WM.unit(svg), o = D.o[st.s], vb = svg.viewBox.baseVal;\n    cur = agg(rows, 1).filter(function (a) { return D.xy[a.k]; }).sort(function (a, b) { return a.p - b.p; });\n    if (!cur.some(function (a) { return a.k === sel; })) sel = null;\n    var mx = cur.length ? cur[cur.length - 1].p : 1;\n    ov.innerHTML = ""; ov.classList.toggle("dim", sel !== null);\n    var arcs = WM.el("g", {}), dots = WM.el("g", {}), labs = WM.el("g", {});\n    cur.forEach(function (a) {\n      var d = D.xy[a.k], dx = d[0] - o[0], dy = d[1] - o[1], len = Math.sqrt(dx * dx + dy * dy) || 1;\n      var bend = len * 0.22, nx = -dy / len, ny = dx / len;\n      if (ny > 0) { nx = -nx; ny = -ny; }   // \\u5F27\\u7DDA\\u5F80\\u5317\\u5F4E\n      var cx = (o[0] + d[0]) / 2 + nx * bend, cy = (o[1] + d[1]) / 2 + ny * bend;\n      var w = Math.max(1, Math.sqrt(a.p / mx) * 9), c = lfColor(a.p / a.s * 100), on = a.k === sel ? " on" : "";\n      var g = WM.el("g", { "class": "rt-arc" + on, "data-k": a.k });\n      var path = "M" + o[0] + "," + o[1] + "Q" + cx.toFixed(1) + "," + cy.toFixed(1) + " " + d[0] + "," + d[1];\n      g.appendChild(WM.el("path", { d: path, stroke: c, "stroke-width": w, "class": "ln" }));\n      g.appendChild(WM.el("path", { d: path, "class": "hit" }));\n      arcs.appendChild(g);\n      var dot = WM.el("g", { "class": "rt-dot" + on, "data-k": a.k });\n      dot.appendChild(WM.el("path", { d: "M" + d[0] + "," + d[1] + "h0", stroke: c, "stroke-width": Math.max(5, w + 3), "class": "pt" }));\n      dot.appendChild(WM.el("circle", { cx: d[0], cy: d[1], r: 11 * u, "class": "tap" }));\n      var t = WM.el("title", {}); t.textContent = nm(D.dn, a.k) + " " + f(a.p); dot.appendChild(t);\n      dots.appendChild(dot);\n    });\n    // \\u57CE\\u5E02\\u540D\\uFF1A\\u65C5\\u5BA2\\u591A\\u7684\\u5148\\u653E\\uFF0C\\u4E92\\u76F8\\u91CD\\u758A\\u6216\\u8D85\\u51FA\\u756B\\u9762\\u5C31\\u4E0D\\u653E\n    var fs = 12 * u, placed = [], x0 = vb.x, x1 = vb.x + vb.width, y0 = vb.y, y1 = vb.y + vb.height;\n    var r = svg.getBoundingClientRect();\n    x0 = vb.x + (vb.width - r.width * u) / 2; x1 = x0 + r.width * u; y0 = vb.y + (vb.height - r.height * u) / 2; y1 = y0 + r.height * u;\n    cur.slice().reverse().slice(0, 40).forEach(function (a) {\n      var d = D.xy[a.k], s = nm(D.dn, a.k), w = s.length * fs * (EN ? 0.56 : 1), bx = d[0] + 5 * u, by = d[1] - fs * 0.5;\n      var b = [bx, by - fs * 0.5, bx + w, by + fs * 0.6];\n      if (b[0] < x0 || b[2] > x1 || b[1] < y0 || b[3] > y1) return;\n      if (placed.some(function (q) { return b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]; })) return;\n      placed.push(b);\n      var t = WM.el("text", { x: bx, y: by + fs * 0.35, "font-size": fs, "style": "stroke-width:" + 3 * u });\n      t.textContent = s; labs.appendChild(t);\n    });\n    ov.appendChild(arcs); ov.appendChild(dots); ov.appendChild(labs);\n    showInfo(cur.filter(function (a) { return a.k === sel; })[0]);\n  }\n  ov.addEventListener("click", function (ev) { var g = ev.target.closest("[data-k]"); if (g) pick(+g.getAttribute("data-k")); });\n  svg.addEventListener("wmview", drawMap);\n  rbody.addEventListener("click", function (ev) {\n    var tr = ev.target.closest("tr.main"); if (!tr) return;\n    var open = !tr.classList.contains("open"); tr.classList.toggle("open", open);\n    rbody.querySelectorAll(\'tr.sub[data-of="\' + tr.getAttribute("data-i") + \'"]\').forEach(function (s) { s.hidden = !open; });\n  });\n  more.addEventListener("click", function () { st.all = !st.all; render(); });\n  document.querySelectorAll("[data-st]").forEach(function (grp) {\n    var key = grp.getAttribute("data-st");\n    grp.querySelectorAll("button").forEach(function (b) {\n      b.addEventListener("click", function () {\n        grp.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        st[key] = b.getAttribute("data-k"); st.all = false; render();\n      });\n    });\n  });\n  WM.init(svg);\n  render();\n})();\n<\\/script>`;var vt=`<script>\n// \\u4E16\\u754C\\u5730\\u5716\\u5171\\u7528\\uFF1A\\u4E9E\\u6D32\\uFF0F\\u5168\\u7403\\u5207\\u63DB\\uFF0C\\u4EE5\\u53CA\\u300C\\u4E00\\u500B\\u87A2\\u5E55\\u50CF\\u7D20\\u7B49\\u65BC\\u5E7E\\u500B SVG \\u55AE\\u4F4D\\u300D\\uFF08\\u756B\\u7DDA\\u3001\\u5B57\\u7528\\uFF09\nwindow.WM = {\n  view: function (svg, v) {\n    svg.setAttribute("viewBox", svg.getAttribute("data-" + v));\n    svg.classList.toggle("world", v === "world");\n    svg.dispatchEvent(new Event("wmview"));\n  },\n  unit: function (svg) {\n    var vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();\n    return Math.max(vb.width / (r.width || 1), vb.height / (r.height || 1));\n  },\n  el: function (tag, attrs) {\n    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);\n    for (var k in attrs) e.setAttribute(k, attrs[k]);\n    return e;\n  },\n  init: function (svg) {\n    var box = svg.closest(".box");\n    var start = box.getBoundingClientRect().width >= 700 ? "world" : "asia";\n    box.querySelectorAll("[data-wmview] button").forEach(function (b) {\n      b.setAttribute("aria-pressed", b.getAttribute("data-k") === start);\n      b.addEventListener("click", function () {\n        b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        WM.view(svg, b.getAttribute("data-k"));\n      });\n    });\n    WM.view(svg, start);\n    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(function () { svg.dispatchEvent(new Event("wmview")); }, 150); });\n  }\n};\n<\\/script>`,yt="158",bt={asia:"327.8 86.4 177.8 179.0",world:"0 0 1000 386"},$t={\\u4E0A\\u6D77\\u6D66\\u6771:"[421.7,135.4]",\\u4E0A\\u6D77\\u8679\\u6A4B:"[420.4,135.2]",\\u4E0B\\u5730\\u5CF6:"[430.9,154.8]",\\u4E9E\\u5E87:"[405.7,213.1]",\\u4ED9\\u53F0:"[474.8,113.8]",\\u4F0A\\u65AF\\u5766\\u5821:"[163.2,104.1]",\\u4F11\\u58EB\\u9813:"[818.5,139.0]",\\u4F50\\u8CC0:"[445.3,129.2]",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"[82.1,72.6]",\\u514B\\u62C9\\u514B:"[418.2,184.6]",\\u51FD\\u9928:"[474.5,102.6]",\\u5317\\u4E5D\\u5DDE:"[447.3,127.0]",\\u5317\\u4EAC:"[407.2,107.8]",\\u5357\\u4EAC:"[413.5,133.5]",\\u5409\\u9686\\u5761:"[365.9,223.0]",\\u540D\\u53E4\\u5C4B:"[463.4,123.9]",\\u58A8\\u723E\\u672C:"[485.7,347.7]",\\u591A\\u502B\\u591A:"[862.1,96.7]",\\u5927\\u5206:"[449.3,128.1]",\\u5927\\u90B1:"[440.7,120.7]",\\u5927\\u962A:"[459.0,125.2]",\\u5967\\u514B\\u862D:"[568.9,345.7]",\\u5B89\\u5927\\u7565:"[756.7,126.4]",\\u5BAE\\u5D0E:"[448.5,133.1]",\\u5BBF\\u9727:"[427.7,199.7]",\\u5BCC\\u570B\\u5CF6:"[372.2,200.1]",\\u5BE7\\u6CE2:"[420.7,139.4]",\\u5C0F\\u677E:"[462.3,119.2]",\\u5CA1\\u5C71:"[455.2,124.2]",\\u5CC7\\u91CC\\u5CF6:"[403.3,258.5]",\\u5CF4\\u6E2F:"[383.9,182.0]",\\u5DF4\\u9ECE:"[90.4,80.2]",\\u5E03\\u62C9\\u683C:"[122.9,76.9]",\\u5E03\\u91CC\\u65AF\\u672C:"[508.7,316.0]",\\u5E1B\\u7409:"[457.1,208.7]",\\u5EC8\\u9580:"[411.5,155.7]",\\u5EE3\\u5CF6:"[452.6,125.2]",\\u5EE3\\u5DDE:"[398.1,159.3]",\\u6155\\u5C3C\\u9ED1:"[116.1,82.3]",\\u6210\\u90FD\\u5929\\u5E9C:"[373.4,137.9]",\\u65B0\\u52A0\\u5761:"[372.2,227.3]",\\u65B0\\u6F5F:"[469.8,114.3]",\\u65ED\\u5DDD:"[479.0,96.7]",\\u666E\\u5409:"[356.4,206.5]",\\u66FC\\u8C37\\u5ECA\\u66FC:"[362.8,188.5]",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"[363.2,189.2]",\\u672D\\u5E4C:"[476.9,99.4]",\\u675C\\u62DC:"[237.1,153.5]",\\u676D\\u5DDE:"[417.9,138.2]",\\u6771\\u4EAC\\u6210\\u7530:"[473.3,121.1]",\\u6771\\u4EAC\\u7FBD\\u7530:"[471.6,121.8]",\\u677E\\u5C71:"[451.9,127.1]",\\u69AE\\u5E02:"[376.9,173.6]",\\u6A80\\u9999\\u5C71:"[644.7,165.7]",\\u6AB3\\u57CE:"[361.9,215.1]",\\u6B66\\u6F22:"[400.6,136.5]",\\u6C76\\u840A:"[402.6,216.2]",\\u6C96\\u7E69:"[437.9,150.6]",\\u6CB3\\u5167:"[377.3,166.0]",\\u6CD5\\u862D\\u514B\\u798F:"[107.1,77.0]",\\u6D1B\\u6749\\u78EF:"[754.4,126.7]",\\u6DF1\\u5733:"[399.5,161.6]",\\u6E05\\u5DDE:"[437.5,118.1]",\\u6E05\\u9081:"[358.2,173.5]",\\u6EAB\\u54E5\\u83EF:"[741.2,79.7]",\\u6FB3\\u9580:"[398.9,163.1]",\\u6FDF\\u5DDE:"[434.7,128.1]",\\u718A\\u672C:"[446.8,130.1]",\\u77F3\\u57A3\\u5CF6:"[428.5,156.2]",\\u795E\\u6236:"[458.9,124.6]",\\u798F\\u5CA1:"[445.7,127.8]",\\u798F\\u5CF6:"[473.4,116.6]",\\u798F\\u5DDE:"[415.7,151.4]",\\u79CB\\u7530:"[472.8,109.2]",\\u7C73\\u5B50:"[453.4,121.9]",\\u7C73\\u862D:"[107.6,90.6]",\\u7D10\\u7D04:"[878.4,106.0]",\\u7DAD\\u4E5F\\u7D0D:"[129.4,83.0]",\\u7F85\\u99AC:"[117.4,102.5]",\\u80E1\\u5FD7\\u660E\\u5E02:"[379.6,198.1]",\\u820A\\u91D1\\u5C71:"[743.4,115.4]",\\u829D\\u52A0\\u54E5:"[839.2,101.9]",\\u82B1\\u5377:"[475.4,109.8]",\\u82BD\\u838A\\u91D1\\u862D:"[386.7,194.5]",\\u8328\\u57CE:"[473.4,119.8]",\\u84EE\\u59DC:"[384.4,195.2]",\\u8584\\u8377\\u5CF6:"[427.1,201.9]",\\u897F\\u96C5\\u5716:"[743.6,85.0]",\\u9054\\u62C9\\u65AF:"[813.8,129.9]",\\u912D\\u5DDE:"[399.6,124.9]",\\u91CD\\u6176:"[379.6,139.8]",\\u91D1\\u908A:"[374.6,195.8]",\\u91DC\\u5C71:"[441.5,122.9]","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"[422.1,194.7]",\\u95DC\\u5CF6:"[485.6,189.9]",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"[96.6,70.0]",\\u963F\\u5E03\\u9054\\u6BD4:"[235.1,156.1]",\\u96C5\\u52A0\\u9054:"[379.6,250.4]",\\u96EA\\u68A8:"[503.3,336.2]",\\u9752\\u5CF6:"[416.9,119.3]",\\u9752\\u68EE:"[474.1,105.8]",\\u975C\\u5CA1:"[467.2,124.1]",\\u9996\\u723E\\u4EC1\\u5DDD:"[434.6,115.9]",\\u9996\\u723E\\u91D1\\u6D66:"[435.6,115.6]",\\u9999\\u6E2F:"[399.8,162.6]",\\u99AC\\u5C3C\\u62C9:"[419.5,186.7]",\\u9AD8\\u677E:"[455.6,125.9]",\\u9AD8\\u77E5:"[454.6,127.9]",\\u9CF3\\u51F0\\u57CE:"[772.2,128.3]",\\u9E7F\\u5152\\u5CF6:"[446.4,133.3]",\\u4EF0\\u5149:"[350.4,179.3]",\\u5929\\u6D25:"[409.3,110.7]",\\u700B\\u967D:"[426.3,103.0]",\\u5927\\u9023:"[420.9,111.2]",\\u9577\\u6C99:"[397.8,144.5]",\\u897F\\u5B89:"[385.4,125.2]",\\u6606\\u660E:"[369.3,154.0]",\\u5357\\u660C:"[405.3,142.4]",\\u5408\\u80A5:"[408.3,132.7]",\\u6FDF\\u5357:"[408.9,117.7]",\\u7159\\u53F0:"[419.4,115.2]",\\u6EAB\\u5DDE:"[419.0,145.3]",\\u6CC9\\u5DDE:"[412.8,154.9]",\\u7121\\u932B:"[417.9,134.3]",\\u63DA\\u5DDE:"[415.9,131.0]",\\u5357\\u5BE7:"[383.8,161.7]",\\u8CB4\\u967D:"[380.0,149.6]",\\u6D77\\u53E3:"[390.2,170.0]",\\u4E09\\u4E9E:"[387.3,175.0]",\\u54C8\\u723E\\u6FF1:"[434.0,90.7]",\\u77F3\\u5BB6\\u838A:"[401.9,113.3]",\\u592A\\u539F:"[396.2,115.0]",\\u862D\\u5DDE:"[371.2,118.8]",\\u5E38\\u5DDE:"[416.1,133.0]",\\u90A3\\u9738:"[437.9,150.6]",\\u5BAE\\u53E4\\u5CF6:"[431.4,155.0]",\\u5FB7\\u91CC:"[297.5,143.3]",\\u5B5F\\u8CB7:"[285.8,172.6]",\\u6D77\\u9632:"[379.8,167.2]",\\u66B9\\u7C92:"[371.7,190.1]",\\u585E\\u73ED:"[488.1,184.8]",\\u5BCC\\u5C71:"[464.4,118.4]",\\u6210\\u90FD\\u96D9\\u6D41:"[372.1,137.1]",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"[868.2,111.3]",\\u502B\\u6566:"[82.1,72.6]",\\u66FC\\u8C37:"[363.2,189.2]",\\u80E1\\u5FD7\\u660E:"[379.6,198.1]"},xt={ALL:"[420.1,154.1]",TPE:"[420.1,154.1]",KHH:"[417.6,161.8]",TSA:"[421.0,154.1]",RMQ:"[418.4,156.6]"};var At={AIRPORTS:{ALL:["\\u5168\\u90E8\\u6A5F\\u5834","All airports"],TPE:["\\u6843\\u5712","Taoyuan"],KHH:["\\u9AD8\\u96C4","Kaohsiung"],TSA:["\\u677E\\u5C71","Taipei Songshan"],RMQ:["\\u53F0\\u4E2D","Taichung"],HUN:["\\u82B1\\u84EE","Hualien"],TTT:["\\u53F0\\u6771","Taitung"],MZG:["\\u6F8E\\u6E56","Penghu"],TNN:["\\u53F0\\u5357","Tainan"],CYI:["\\u5609\\u7FA9","Chiayi"],CMJ:["\\u4E03\\u7F8E","Qimei"],WOT:["\\u671B\\u5B89","Wang-an"],KYD:["\\u862D\\u5DBC","Lanyu"],GNI:["\\u7DA0\\u5CF6","Green Island"],KNH:["\\u91D1\\u9580","Kinmen"],MFK:["\\u99AC\\u7956\\u5317\\u7AFF","Matsu Beigan"],PIF:["\\u5C4F\\u6771","Pingtung"],HSZ:["\\u65B0\\u7AF9","Hsinchu"],LZN:["\\u99AC\\u7956\\u5357\\u7AFF","Matsu Nangan"],HCN:["\\u6046\\u6625","Hengchun"]},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"Shanghai Pudong",\\u4E0A\\u6D77\\u8679\\u6A4B:"Shanghai Hongqiao",\\u4E0B\\u5730\\u5CF6:"Shimojishima",\\u4E9E\\u5E87:"Kota Kinabalu",\\u4ED9\\u53F0:"Sendai",\\u4F0A\\u65AF\\u5766\\u5821:"Istanbul",\\u4F11\\u58EB\\u9813:"Houston",\\u4F50\\u8CC0:"Saga",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"London Heathrow",\\u514B\\u62C9\\u514B:"Clark",\\u51FD\\u9928:"Hakodate",\\u5317\\u4E5D\\u5DDE:"Kitakyushu",\\u5317\\u4EAC:"Beijing",\\u5357\\u4EAC:"Nanjing",\\u5409\\u9686\\u5761:"Kuala Lumpur",\\u540D\\u53E4\\u5C4B:"Nagoya",\\u58A8\\u723E\\u672C:"Melbourne",\\u591A\\u502B\\u591A:"Toronto",\\u5927\\u5206:"Oita",\\u5927\\u90B1:"Daegu",\\u5927\\u962A:"Osaka",\\u5967\\u514B\\u862D:"Auckland",\\u5B89\\u5927\\u7565:"Ontario (California)",\\u5BAE\\u5D0E:"Miyazaki",\\u5BBF\\u9727:"Cebu",\\u5BCC\\u570B\\u5CF6:"Phu Quoc",\\u5BE7\\u6CE2:"Ningbo",\\u5C0F\\u677E:"Komatsu",\\u5CA1\\u5C71:"Okayama",\\u5CC7\\u91CC\\u5CF6:"Bali",\\u5CF4\\u6E2F:"Da Nang",\\u5DF4\\u9ECE:"Paris",\\u5E03\\u62C9\\u683C:"Prague",\\u5E03\\u91CC\\u65AF\\u672C:"Brisbane",\\u5E1B\\u7409:"Palau",\\u5EC8\\u9580:"Xiamen",\\u5EE3\\u5CF6:"Hiroshima",\\u5EE3\\u5DDE:"Guangzhou",\\u6155\\u5C3C\\u9ED1:"Munich",\\u6210\\u90FD\\u5929\\u5E9C:"Chengdu Tianfu",\\u65B0\\u52A0\\u5761:"Singapore",\\u65B0\\u6F5F:"Niigata",\\u65ED\\u5DDD:"Asahikawa",\\u666E\\u5409:"Phuket",\\u66FC\\u8C37\\u5ECA\\u66FC:"Bangkok Don Mueang",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"Bangkok Suvarnabhumi",\\u672D\\u5E4C:"Sapporo",\\u675C\\u62DC:"Dubai",\\u676D\\u5DDE:"Hangzhou",\\u6771\\u4EAC\\u6210\\u7530:"Tokyo Narita",\\u6771\\u4EAC\\u7FBD\\u7530:"Tokyo Haneda",\\u677E\\u5C71:"Matsuyama",\\u69AE\\u5E02:"Vinh",\\u6A80\\u9999\\u5C71:"Honolulu",\\u6AB3\\u57CE:"Penang",\\u6B66\\u6F22:"Wuhan",\\u6C76\\u840A:"Brunei",\\u6C96\\u7E69:"Okinawa",\\u6CB3\\u5167:"Hanoi",\\u6CD5\\u862D\\u514B\\u798F:"Frankfurt",\\u6D1B\\u6749\\u78EF:"Los Angeles",\\u6DF1\\u5733:"Shenzhen",\\u6E05\\u5DDE:"Cheongju",\\u6E05\\u9081:"Chiang Mai",\\u6EAB\\u54E5\\u83EF:"Vancouver",\\u6FB3\\u9580:"Macau",\\u6FDF\\u5DDE:"Jeju",\\u718A\\u672C:"Kumamoto",\\u77F3\\u57A3\\u5CF6:"Ishigaki",\\u795E\\u6236:"Kobe",\\u798F\\u5CA1:"Fukuoka",\\u798F\\u5CF6:"Fukushima",\\u798F\\u5DDE:"Fuzhou",\\u79CB\\u7530:"Akita",\\u7C73\\u5B50:"Yonago",\\u7C73\\u862D:"Milan",\\u7D10\\u7D04:"New York",\\u7DAD\\u4E5F\\u7D0D:"Vienna",\\u7F85\\u99AC:"Rome",\\u80E1\\u5FD7\\u660E\\u5E02:"Ho Chi Minh City",\\u820A\\u91D1\\u5C71:"San Francisco",\\u829D\\u52A0\\u54E5:"Chicago",\\u82B1\\u5377:"Hanamaki",\\u82BD\\u838A\\u91D1\\u862D:"Nha Trang (Cam Ranh)",\\u8328\\u57CE:"Ibaraki",\\u84EE\\u59DC:"Da Lat",\\u8584\\u8377\\u5CF6:"Bohol",\\u897F\\u96C5\\u5716:"Seattle",\\u9054\\u62C9\\u65AF:"Dallas",\\u912D\\u5DDE:"Zhengzhou",\\u91CD\\u6176:"Chongqing",\\u91D1\\u908A:"Phnom Penh",\\u91DC\\u5C71:"Busan","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"Boracay (Caticlan)",\\u95DC\\u5CF6:"Guam",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"Amsterdam",\\u963F\\u5E03\\u9054\\u6BD4:"Abu Dhabi",\\u96C5\\u52A0\\u9054:"Jakarta",\\u96EA\\u68A8:"Sydney",\\u9752\\u5CF6:"Qingdao",\\u9752\\u68EE:"Aomori",\\u975C\\u5CA1:"Shizuoka",\\u9996\\u723E\\u4EC1\\u5DDD:"Seoul Incheon",\\u9996\\u723E\\u91D1\\u6D66:"Seoul Gimpo",\\u9999\\u6E2F:"Hong Kong",\\u99AC\\u5C3C\\u62C9:"Manila",\\u9AD8\\u677E:"Takamatsu",\\u9AD8\\u77E5:"Kochi",\\u9CF3\\u51F0\\u57CE:"Phoenix",\\u9E7F\\u5152\\u5CF6:"Kagoshima",\\u4EF0\\u5149:"Yangon",\\u5929\\u6D25:"Tianjin",\\u700B\\u967D:"Shenyang",\\u5927\\u9023:"Dalian",\\u9577\\u6C99:"Changsha",\\u897F\\u5B89:"Xi\'an",\\u6606\\u660E:"Kunming",\\u5357\\u660C:"Nanchang",\\u5408\\u80A5:"Hefei",\\u6FDF\\u5357:"Jinan",\\u7159\\u53F0:"Yantai",\\u6EAB\\u5DDE:"Wenzhou",\\u6CC9\\u5DDE:"Quanzhou",\\u7121\\u932B:"Wuxi",\\u63DA\\u5DDE:"Yangzhou",\\u5357\\u5BE7:"Nanning",\\u8CB4\\u967D:"Guiyang",\\u6D77\\u53E3:"Haikou",\\u4E09\\u4E9E:"Sanya",\\u54C8\\u723E\\u6FF1:"Harbin",\\u77F3\\u5BB6\\u838A:"Shijiazhuang",\\u592A\\u539F:"Taiyuan",\\u862D\\u5DDE:"Lanzhou",\\u5E38\\u5DDE:"Changzhou",\\u90A3\\u9738:"Naha",\\u5BAE\\u53E4\\u5CF6:"Miyako",\\u5FB7\\u91CC:"Delhi",\\u5B5F\\u8CB7:"Mumbai",\\u80E1\\u5FD7\\u660E:"Ho Chi Minh City",\\u6D77\\u9632:"Hai Phong",\\u91D1\\u862D:"Cam Ranh",\\u66B9\\u7C92:"Siem Reap",\\u66FC\\u8C37:"Bangkok",\\u585E\\u73ED:"Saipan",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"Ontario (California)",\\u502B\\u6566:"London",\\u5BCC\\u5C71:"Toyama",\\u6210\\u90FD\\u96D9\\u6D41:"Chengdu Shuangliu",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"Washington Dulles"},AIRLINES:{\\u4E0A\\u6D77:"Shanghai Airlines",\\u4E2D\\u83EF:"China Airlines",\\u5168\\u4E9E\\u6D32:"AirAsia X",\\u5168\\u65E5\\u7A7A:"ANA",\\u5357\\u65B9:"China Southern",\\u53EF\\u4F9D:"Aero K",\\u53F0\\u7063\\u864E\\u822A:"Tigerair Taiwan",\\u5409\\u7965:"Juneyao Air",\\u56DB\\u5DDD:"Sichuan Airlines",\\u570B\\u6CF0:"Cathay Pacific",\\u570B\\u822A:"Air China",\\u571F\\u8033\\u5176:"Turkish Airlines",\\u5927\\u7063\\u5340:"Greater Bay Airlines",\\u5927\\u97D3:"Korean Air",\\u592A\\u967D\\u5BCC\\u570B:"Sun PhuQuoc Airways",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"Cebu Pacific",\\u5C71\\u6771:"Shandong Airlines",\\u5EC8\\u9580:"Xiamen Airlines",\\u5FB7\\u5A01:"T\'way Air",\\u6377\\u661F\\u65E5\\u672C:"Jetstar Japan",\\u65B0\\u52A0\\u5761:"Singapore Airlines",\\u65E5\\u672C:"Japan Airlines",\\u65E5\\u672C\\u8D8A\\u6D0B:"Japan Transocean Air",\\u6613\\u65AF\\u9054:"Eastar Jet",\\u661F\\u5B87:"STARLUX",\\u661F\\u6085:"StarFlyer",\\u6625\\u79CB:"Spring Airlines",\\u6771\\u65B9:"China Eastern",\\u6A02\\u6843:"Peach",\\u6C76\\u840A\\u7687\\u5BB6:"Royal Brunei",\\u6CF0\\u4E9E\\u6D32:"Thai AirAsia",\\u6CF0\\u570B:"Thai Airways",\\u6CF0\\u7345:"Thai Lion Air","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"T\'way Air",\\u6CF0\\u8D8A\\u6377:"Thai Vietjet",\\u6D77\\u5357:"Hainan Airlines",\\u6DF1\\u5733:"Shenzhen Airlines",\\u6FB3\\u9580:"Air Macau",\\u6FDF\\u5DDE:"Jeju Air",\\u771F\\u822A:"Jin Air",\\u7ACB\\u69AE:"UNI Air",\\u7D10\\u897F\\u862D:"Air New Zealand",\\u806F\\u5408:"United Airlines",\\u8377\\u862D\\u7687\\u5BB6:"KLM",\\u83EF\\u4FE1:"Mandarin Airlines",\\u83F2\\u4E9E\\u6D32:"Philippines AirAsia",\\u83F2\\u5F8B\\u8CD3:"Philippine Airlines",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"Royal Air Philippines",\\u8D8A\\u5357:"Vietnam Airlines",\\u8D8A\\u6377:"Vietjet",\\u8D8A\\u7AF9:"Bamboo Airways",\\u9054\\u7F8E:"Delta",\\u9177\\u822A:"Scoot",\\u91DC\\u5C71:"Air Busan",\\u9577\\u69AE:"EVA Air",\\u9577\\u9F8D:"Loong Air",\\u963F\\u63D0\\u54C8\\u5FB7:"Etihad",\\u963F\\u806F\\u914B:"Emirates",\\u97D3\\u4E9E:"Asiana",\\u9999\\u6E2F:"Hong Kong Airlines",\\u9999\\u6E2F\\u5FEB\\u904B:"HK Express",\\u99AC\\u4E9E\\u6D32:"AirAsia",\\u99AC\\u4F86\\u897F\\u4E9E:"Malaysia Airlines",\\u99AC\\u5370:"Batik Air Malaysia",\\u7DEC\\u7538:"Myanmar Airways",\\u9996\\u723E:"Air Seoul",\\u5370\\u5C3C\\u4E9E\\u6D32:"Indonesia AirAsia",\\u5929\\u6D25:"Tianjin Airlines",\\u5CC7\\u8FEA:"Batik Air",\\u7F8E\\u570B:"American Airlines",\\u52A0\\u62FF\\u5927:"Air Canada",\\u6CD5\\u570B:"Air France",\\u5FB7\\u570B\\u6F22\\u838E:"Lufthansa",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"Scoot",\\u5370\\u5EA6:"Air India",\\u4EE5\\u8272\\u5217:"El Al",\\u5361\\u9054:"Qatar Airways"}},Mt={AIRPORTS:{ALL:"\\u3059\\u3079\\u3066\\u306E\\u7A7A\\u6E2F",TPE:"\\u6843\\u5712",KHH:"\\u9AD8\\u96C4",TSA:"\\u53F0\\u5317\\u677E\\u5C71",RMQ:"\\u53F0\\u4E2D",HUN:"\\u82B1\\u84EE",TTT:"\\u53F0\\u6771",MZG:"\\u6F8E\\u6E56",TNN:"\\u53F0\\u5357",CYI:"\\u5609\\u7FA9",CMJ:"\\u4E03\\u7F8E",WOT:"\\u671B\\u5B89",KYD:"\\u862D\\u5DBC",GNI:"\\u7DD1\\u5CF6",KNH:"\\u91D1\\u9580",MFK:"\\u99AC\\u7956\\u5317\\u7AFF",PIF:"\\u5C4F\\u6771",HSZ:"\\u65B0\\u7AF9",LZN:"\\u99AC\\u7956\\u5357\\u7AFF",HCN:"\\u6052\\u6625"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\u4E0A\\u6D77\\u6D66\\u6771",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\u4E0A\\u6D77\\u8679\\u6A4B",\\u4E0B\\u5730\\u5CF6:"\\u4E0B\\u5730\\u5CF6",\\u4E9E\\u5E87:"\\u30B3\\u30BF\\u30AD\\u30CA\\u30D0\\u30EB",\\u4ED9\\u53F0:"\\u4ED9\\u53F0",\\u4F0A\\u65AF\\u5766\\u5821:"\\u30A4\\u30B9\\u30BF\\u30F3\\u30D6\\u30FC\\u30EB",\\u4F11\\u58EB\\u9813:"\\u30D2\\u30E5\\u30FC\\u30B9\\u30C8\\u30F3",\\u4F50\\u8CC0:"\\u4F50\\u8CC0",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\u30ED\\u30F3\\u30C9\\u30F3\\u30FB\\u30D2\\u30FC\\u30B9\\u30ED\\u30FC",\\u514B\\u62C9\\u514B:"\\u30AF\\u30E9\\u30FC\\u30AF",\\u51FD\\u9928:"\\u51FD\\u9928",\\u5317\\u4E5D\\u5DDE:"\\u5317\\u4E5D\\u5DDE",\\u5317\\u4EAC:"\\u5317\\u4EAC",\\u5357\\u4EAC:"\\u5357\\u4EAC",\\u5409\\u9686\\u5761:"\\u30AF\\u30A2\\u30E9\\u30EB\\u30F3\\u30D7\\u30FC\\u30EB",\\u540D\\u53E4\\u5C4B:"\\u540D\\u53E4\\u5C4B",\\u58A8\\u723E\\u672C:"\\u30E1\\u30EB\\u30DC\\u30EB\\u30F3",\\u591A\\u502B\\u591A:"\\u30C8\\u30ED\\u30F3\\u30C8",\\u5927\\u5206:"\\u5927\\u5206",\\u5927\\u90B1:"\\u5927\\u90B1",\\u5927\\u962A:"\\u5927\\u962A",\\u5967\\u514B\\u862D:"\\u30AA\\u30FC\\u30AF\\u30E9\\u30F3\\u30C9",\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u5BAE\\u5D0E:"\\u5BAE\\u5D0E",\\u5BBF\\u9727:"\\u30BB\\u30D6",\\u5BCC\\u570B\\u5CF6:"\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF",\\u5BCC\\u5C71:"\\u5BCC\\u5C71",\\u5BE7\\u6CE2:"\\u5BE7\\u6CE2",\\u5C0F\\u677E:"\\u5C0F\\u677E",\\u5CA1\\u5C71:"\\u5CA1\\u5C71",\\u5CC7\\u91CC\\u5CF6:"\\u30D0\\u30EA",\\u5CF4\\u6E2F:"\\u30C0\\u30CA\\u30F3",\\u5DF4\\u9ECE:"\\u30D1\\u30EA",\\u5E03\\u62C9\\u683C:"\\u30D7\\u30E9\\u30CF",\\u5E03\\u91CC\\u65AF\\u672C:"\\u30D6\\u30EA\\u30B9\\u30D9\\u30F3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5EC8\\u9580:"\\u53A6\\u9580",\\u5EE3\\u5CF6:"\\u5E83\\u5CF6",\\u5EE3\\u5DDE:"\\u5E83\\u5DDE",\\u6155\\u5C3C\\u9ED1:"\\u30DF\\u30E5\\u30F3\\u30D8\\u30F3",\\u6210\\u90FD\\u5929\\u5E9C:"\\u6210\\u90FD\\u5929\\u5E9C",\\u6210\\u90FD\\u96D9\\u6D41:"\\u6210\\u90FD\\u53CC\\u6D41",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65B0\\u6F5F:"\\u65B0\\u6F5F",\\u65ED\\u5DDD:"\\u65ED\\u5DDD",\\u666E\\u5409:"\\u30D7\\u30FC\\u30B1\\u30C3\\u30C8",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30C9\\u30F3\\u30E0\\u30A2\\u30F3",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30B9\\u30EF\\u30F3\\u30CA\\u30D7\\u30FC\\u30E0",\\u672D\\u5E4C:"\\u672D\\u5E4C",\\u675C\\u62DC:"\\u30C9\\u30D0\\u30A4",\\u676D\\u5DDE:"\\u676D\\u5DDE",\\u6771\\u4EAC\\u6210\\u7530:"\\u6771\\u4EAC\\u30FB\\u6210\\u7530",\\u6771\\u4EAC\\u7FBD\\u7530:"\\u6771\\u4EAC\\u30FB\\u7FBD\\u7530",\\u677E\\u5C71:"\\u677E\\u5C71\\uFF08\\u611B\\u5A9B\\uFF09",\\u69AE\\u5E02:"\\u30F4\\u30A3\\u30F3",\\u6A80\\u9999\\u5C71:"\\u30DB\\u30CE\\u30EB\\u30EB",\\u6AB3\\u57CE:"\\u30DA\\u30CA\\u30F3",\\u6B66\\u6F22:"\\u6B66\\u6F22",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6C96\\u7E69:"\\u6C96\\u7E04",\\u6CB3\\u5167:"\\u30CF\\u30CE\\u30A4",\\u6CD5\\u862D\\u514B\\u798F:"\\u30D5\\u30E9\\u30F3\\u30AF\\u30D5\\u30EB\\u30C8",\\u6D1B\\u6749\\u78EF:"\\u30ED\\u30B5\\u30F3\\u30BC\\u30EB\\u30B9",\\u6DF1\\u5733:"\\u6DF1\\u5733",\\u6E05\\u5DDE:"\\u6E05\\u5DDE",\\u6E05\\u9081:"\\u30C1\\u30A7\\u30F3\\u30DE\\u30A4",\\u6EAB\\u54E5\\u83EF:"\\u30D0\\u30F3\\u30AF\\u30FC\\u30D0\\u30FC",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u6FDF\\u5DDE:"\\u6E08\\u5DDE",\\u718A\\u672C:"\\u718A\\u672C",\\u77F3\\u57A3\\u5CF6:"\\u77F3\\u57A3\\u5CF6",\\u795E\\u6236:"\\u795E\\u6238",\\u798F\\u5CA1:"\\u798F\\u5CA1",\\u798F\\u5CF6:"\\u798F\\u5CF6",\\u798F\\u5DDE:"\\u798F\\u5DDE",\\u79CB\\u7530:"\\u79CB\\u7530",\\u7C73\\u5B50:"\\u7C73\\u5B50",\\u7C73\\u862D:"\\u30DF\\u30E9\\u30CE",\\u7D10\\u7D04:"\\u30CB\\u30E5\\u30FC\\u30E8\\u30FC\\u30AF",\\u7DAD\\u4E5F\\u7D0D:"\\u30A6\\u30A3\\u30FC\\u30F3",\\u7F85\\u99AC:"\\u30ED\\u30FC\\u30DE",\\u80E1\\u5FD7\\u660E\\u5E02:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u820A\\u91D1\\u5C71:"\\u30B5\\u30F3\\u30D5\\u30E9\\u30F3\\u30B7\\u30B9\\u30B3",\\u829D\\u52A0\\u54E5:"\\u30B7\\u30AB\\u30B4",\\u82B1\\u5377:"\\u82B1\\u5DFB",\\u82BD\\u838A\\u91D1\\u862D:"\\u30CB\\u30E3\\u30C1\\u30E3\\u30F3\\uFF08\\u30AB\\u30E0\\u30E9\\u30F3\\uFF09",\\u8328\\u57CE:"\\u8328\\u57CE",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\u30EF\\u30B7\\u30F3\\u30C8\\u30F3\\u30FB\\u30C0\\u30EC\\u30B9",\\u84EE\\u59DC:"\\u30C0\\u30E9\\u30C3\\u30C8\\uFF08\\u30EA\\u30A8\\u30F3\\u30AF\\u30AA\\u30F3\\uFF09",\\u8584\\u8377\\u5CF6:"\\u30DC\\u30DB\\u30FC\\u30EB",\\u897F\\u96C5\\u5716:"\\u30B7\\u30A2\\u30C8\\u30EB",\\u9054\\u62C9\\u65AF:"\\u30C0\\u30E9\\u30B9",\\u912D\\u5DDE:"\\u912D\\u5DDE",\\u91CD\\u6176:"\\u91CD\\u6176",\\u91D1\\u908A:"\\u30D7\\u30CE\\u30F3\\u30DA\\u30F3",\\u91DC\\u5C71:"\\u91DC\\u5C71","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\u30DC\\u30E9\\u30AB\\u30A4\\uFF08\\u30AB\\u30C6\\u30A3\\u30AF\\u30E9\\u30F3\\uFF09",\\u95DC\\u5CF6:"\\u30B0\\u30A2\\u30E0",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\u30A2\\u30E0\\u30B9\\u30C6\\u30EB\\u30C0\\u30E0",\\u963F\\u5E03\\u9054\\u6BD4:"\\u30A2\\u30D6\\u30C0\\u30D3",\\u96C5\\u52A0\\u9054:"\\u30B8\\u30E3\\u30AB\\u30EB\\u30BF",\\u96EA\\u68A8:"\\u30B7\\u30C9\\u30CB\\u30FC",\\u9752\\u5CF6:"\\u9752\\u5CF6",\\u9752\\u68EE:"\\u9752\\u68EE",\\u975C\\u5CA1:"\\u9759\\u5CA1",\\u9996\\u723E\\u4EC1\\u5DDD:"\\u30BD\\u30A6\\u30EB\\u30FB\\u4EC1\\u5DDD",\\u9996\\u723E\\u91D1\\u6D66:"\\u30BD\\u30A6\\u30EB\\u30FB\\u91D1\\u6D66",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u99AC\\u5C3C\\u62C9:"\\u30DE\\u30CB\\u30E9",\\u9AD8\\u677E:"\\u9AD8\\u677E",\\u9AD8\\u77E5:"\\u9AD8\\u77E5",\\u9CF3\\u51F0\\u57CE:"\\u30D5\\u30A7\\u30CB\\u30C3\\u30AF\\u30B9",\\u9E7F\\u5152\\u5CF6:"\\u9E7F\\u5150\\u5CF6",\\u4EF0\\u5149:"\\u30E4\\u30F3\\u30B4\\u30F3",\\u5929\\u6D25:"\\u5929\\u6D25",\\u700B\\u967D:"\\u700B\\u967D",\\u5927\\u9023:"\\u5927\\u9023",\\u9577\\u6C99:"\\u9577\\u6C99",\\u897F\\u5B89:"\\u897F\\u5B89",\\u6606\\u660E:"\\u6606\\u660E",\\u5357\\u660C:"\\u5357\\u660C",\\u5408\\u80A5:"\\u5408\\u80A5",\\u6FDF\\u5357:"\\u6E08\\u5357",\\u7159\\u53F0:"\\u7159\\u53F0",\\u6EAB\\u5DDE:"\\u6E29\\u5DDE",\\u6CC9\\u5DDE:"\\u6CC9\\u5DDE",\\u7121\\u932B:"\\u7121\\u932B",\\u63DA\\u5DDE:"\\u63DA\\u5DDE",\\u5357\\u5BE7:"\\u5357\\u5BE7",\\u8CB4\\u967D:"\\u8CB4\\u967D",\\u6D77\\u53E3:"\\u6D77\\u53E3",\\u4E09\\u4E9E:"\\u4E09\\u4E9C",\\u54C8\\u723E\\u6FF1:"\\u30CF\\u30EB\\u30D3\\u30F3",\\u77F3\\u5BB6\\u838A:"\\u77F3\\u5BB6\\u8358",\\u592A\\u539F:"\\u592A\\u539F",\\u862D\\u5DDE:"\\u862D\\u5DDE",\\u5E38\\u5DDE:"\\u5E38\\u5DDE",\\u90A3\\u9738:"\\u90A3\\u8987",\\u5BAE\\u53E4\\u5CF6:"\\u5BAE\\u53E4\\u5CF6",\\u5FB7\\u91CC:"\\u30C7\\u30EA\\u30FC",\\u5B5F\\u8CB7:"\\u30E0\\u30F3\\u30D0\\u30A4",\\u80E1\\u5FD7\\u660E:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u6D77\\u9632:"\\u30CF\\u30A4\\u30D5\\u30A9\\u30F3",\\u91D1\\u862D:"\\u30AB\\u30E0\\u30E9\\u30F3",\\u66B9\\u7C92:"\\u30B7\\u30A7\\u30E0\\u30EA\\u30A2\\u30C3\\u30D7",\\u66FC\\u8C37:"\\u30D0\\u30F3\\u30B3\\u30AF",\\u585E\\u73ED:"\\u30B5\\u30A4\\u30D1\\u30F3",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u502B\\u6566:"\\u30ED\\u30F3\\u30C9\\u30F3"},AIRLINES:{\\u4E0A\\u6D77:"\\u4E0A\\u6D77\\u822A\\u7A7A",\\u4E2D\\u83EF:"\\u30C1\\u30E3\\u30A4\\u30CA\\u30A8\\u30A2\\u30E9\\u30A4\\u30F3",\\u5168\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2X",\\u5168\\u65E5\\u7A7A:"\\u5168\\u65E5\\u7A7A\\uFF08ANA\\uFF09",\\u5357\\u65B9:"\\u4E2D\\u56FD\\u5357\\u65B9\\u822A\\u7A7A",\\u53EF\\u4F9D:"\\u30A8\\u30A2\\u30EDK",\\u53F0\\u7063\\u864E\\u822A:"\\u30BF\\u30A4\\u30AC\\u30FC\\u30A8\\u30A2\\u53F0\\u6E7E",\\u5409\\u7965:"\\u5409\\u7965\\u822A\\u7A7A",\\u56DB\\u5DDD:"\\u56DB\\u5DDD\\u822A\\u7A7A",\\u570B\\u6CF0:"\\u30AD\\u30E3\\u30BB\\u30A4\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u570B\\u822A:"\\u4E2D\\u56FD\\u56FD\\u969B\\u822A\\u7A7A",\\u571F\\u8033\\u5176:"\\u30BF\\u30FC\\u30AD\\u30C3\\u30B7\\u30E5 \\u30A8\\u30A2\\u30E9\\u30A4\\u30F3\\u30BA",\\u5927\\u7063\\u5340:"\\u30B0\\u30EC\\u30FC\\u30BF\\u30FC\\u30D9\\u30A4\\u822A\\u7A7A",\\u5927\\u97D3:"\\u5927\\u97D3\\u822A\\u7A7A",\\u592A\\u967D\\u5BCC\\u570B:"\\u30B5\\u30F3\\u30FB\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\u30BB\\u30D6\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5C71\\u6771:"\\u5C71\\u6771\\u822A\\u7A7A",\\u5EC8\\u9580:"\\u53A6\\u9580\\u822A\\u7A7A",\\u5FB7\\u5A01:"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6377\\u661F\\u65E5\\u672C:"\\u30B8\\u30A7\\u30C3\\u30C8\\u30B9\\u30BF\\u30FC\\u30FB\\u30B8\\u30E3\\u30D1\\u30F3",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB\\u822A\\u7A7A",\\u65E5\\u672C:"\\u65E5\\u672C\\u822A\\u7A7A\\uFF08JAL\\uFF09",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\u65E5\\u672C\\u30C8\\u30E9\\u30F3\\u30B9\\u30AA\\u30FC\\u30B7\\u30E3\\u30F3\\u822A\\u7A7A",\\u6613\\u65AF\\u9054:"\\u30A4\\u30FC\\u30B9\\u30BF\\u30FC\\u822A\\u7A7A",\\u661F\\u5B87:"\\u30B9\\u30BF\\u30FC\\u30E9\\u30C3\\u30AF\\u30B9\\u822A\\u7A7A",\\u661F\\u6085:"\\u30B9\\u30BF\\u30FC\\u30D5\\u30E9\\u30A4\\u30E4\\u30FC",\\u6625\\u79CB:"\\u6625\\u79CB\\u822A\\u7A7A",\\u6771\\u65B9:"\\u4E2D\\u56FD\\u6771\\u65B9\\u822A\\u7A7A",\\u6A02\\u6843:"\\u30D4\\u30FC\\u30C1",\\u6C76\\u840A\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30D6\\u30EB\\u30CD\\u30A4\\u822A\\u7A7A",\\u6CF0\\u4E9E\\u6D32:"\\u30BF\\u30A4\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u6CF0\\u570B:"\\u30BF\\u30A4\\u56FD\\u969B\\u822A\\u7A7A",\\u6CF0\\u7345:"\\u30BF\\u30A4\\u30FB\\u30E9\\u30A4\\u30AA\\u30F3\\u30FB\\u30A8\\u30A2","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6CF0\\u8D8A\\u6377:"\\u30BF\\u30A4\\u30FB\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u6D77\\u5357:"\\u6D77\\u5357\\u822A\\u7A7A",\\u6DF1\\u5733:"\\u6DF1\\u5733\\u822A\\u7A7A",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA\\u822A\\u7A7A",\\u6FDF\\u5DDE:"\\u30C1\\u30A7\\u30B8\\u30E5\\u822A\\u7A7A",\\u771F\\u822A:"\\u30B8\\u30F3\\u30A8\\u30A2\\u30FC",\\u7ACB\\u69AE:"\\u30E6\\u30CB\\u30FC\\u822A\\u7A7A",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9\\u822A\\u7A7A",\\u806F\\u5408:"\\u30E6\\u30CA\\u30A4\\u30C6\\u30C3\\u30C9\\u822A\\u7A7A",\\u8377\\u862D\\u7687\\u5BB6:"KLM\\u30AA\\u30E9\\u30F3\\u30C0\\u822A\\u7A7A",\\u83EF\\u4FE1:"\\u30DE\\u30F3\\u30C0\\u30EA\\u30F3\\u822A\\u7A7A",\\u83F2\\u4E9E\\u6D32:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u822A\\u7A7A",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30A8\\u30A2\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0\\u822A\\u7A7A",\\u8D8A\\u6377:"\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u8D8A\\u7AF9:"\\u30D0\\u30F3\\u30D6\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9054\\u7F8E:"\\u30C7\\u30EB\\u30BF\\u822A\\u7A7A",\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u91DC\\u5C71:"\\u30A8\\u30A2\\u30D7\\u30B5\\u30F3",\\u9577\\u69AE:"\\u30A8\\u30D0\\u30FC\\u822A\\u7A7A",\\u9577\\u9F8D:"\\u9577\\u7ADC\\u822A\\u7A7A",\\u963F\\u63D0\\u54C8\\u5FB7:"\\u30A8\\u30C6\\u30A3\\u30CF\\u30C9\\u822A\\u7A7A",\\u963F\\u806F\\u914B:"\\u30A8\\u30DF\\u30EC\\u30FC\\u30C4\\u822A\\u7A7A",\\u97D3\\u4E9E:"\\u30A2\\u30B7\\u30A2\\u30CA\\u822A\\u7A7A",\\u9999\\u6E2F:"\\u9999\\u6E2F\\u822A\\u7A7A",\\u9999\\u6E2F\\u5FEB\\u904B:"\\u9999\\u6E2F\\u30A8\\u30AF\\u30B9\\u30D7\\u30EC\\u30B9",\\u99AC\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2\\u822A\\u7A7A",\\u99AC\\u5370:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2\\u30FB\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9996\\u723E:"\\u30A8\\u30A2\\u30BD\\u30A6\\u30EB",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u5929\\u6D25:"\\u5929\\u6D25\\u822A\\u7A7A",\\u5CC7\\u8FEA:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2",\\u7F8E\\u570B:"\\u30A2\\u30E1\\u30EA\\u30AB\\u30F3\\u822A\\u7A7A",\\u52A0\\u62FF\\u5927:"\\u30A8\\u30A2\\u30FB\\u30AB\\u30CA\\u30C0",\\u6CD5\\u570B:"\\u30A8\\u30FC\\u30EB\\u30D5\\u30E9\\u30F3\\u30B9\\u822A\\u7A7A",\\u5FB7\\u570B\\u6F22\\u838E:"\\u30EB\\u30D5\\u30C8\\u30CF\\u30F3\\u30B6 \\u30C9\\u30A4\\u30C4\\u822A\\u7A7A",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u5370\\u5EA6:"\\u30A8\\u30A2\\u30FB\\u30A4\\u30F3\\u30C7\\u30A3\\u30A2",\\u4EE5\\u8272\\u5217:"\\u30A8\\u30EB\\u30FB\\u30A2\\u30EB\\u822A\\u7A7A",\\u5361\\u9054:"\\u30AB\\u30BF\\u30FC\\u30EB\\u822A\\u7A7A"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\u4E2D\\u56FD\\u5927\\u9678",\\u4E2D\\u6771:"\\u4E2D\\u6771",\\u4FC4\\u7F85\\u65AF:"\\u30ED\\u30B7\\u30A2",\\u52A0\\u62FF\\u5927:"\\u30AB\\u30CA\\u30C0",\\u5357\\u975E:"\\u5357\\u30A2\\u30D5\\u30EA\\u30AB",\\u5370\\u5C3C:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2",\\u5370\\u5EA6:"\\u30A4\\u30F3\\u30C9",\\u571F\\u8033\\u5176:"\\u30C8\\u30EB\\u30B3",\\u58A8\\u897F\\u54E5:"\\u30E1\\u30AD\\u30B7\\u30B3",\\u5967\\u5730\\u5229:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30EA\\u30A2",\\u5DF4\\u897F:"\\u30D6\\u30E9\\u30B8\\u30EB",\\u5E0C\\u81D8:"\\u30AE\\u30EA\\u30B7\\u30E3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5FB7\\u570B:"\\u30C9\\u30A4\\u30C4",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65E5\\u672C:"\\u65E5\\u672C",\\u67EC\\u57D4\\u5BE8:"\\u30AB\\u30F3\\u30DC\\u30B8\\u30A2",\\u6BD4\\u5229\\u6642:"\\u30D9\\u30EB\\u30AE\\u30FC",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6CD5\\u570B:"\\u30D5\\u30E9\\u30F3\\u30B9",\\u6CF0\\u570B:"\\u30BF\\u30A4",\\u6FB3\\u6D32:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30E9\\u30EA\\u30A2",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u745E\\u5178:"\\u30B9\\u30A6\\u30A7\\u30FC\\u30C7\\u30F3",\\u745E\\u58EB:"\\u30B9\\u30A4\\u30B9",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC",\\u7F8E\\u570B:"\\u7C73\\u56FD",\\u7FA9\\u5927\\u5229:"\\u30A4\\u30BF\\u30EA\\u30A2",\\u82F1\\u570B:"\\u82F1\\u56FD",\\u8377\\u862D:"\\u30AA\\u30E9\\u30F3\\u30C0",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u897F\\u73ED\\u7259:"\\u30B9\\u30DA\\u30A4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0",\\u963F\\u806F:"\\u30A2\\u30E9\\u30D6\\u9996\\u9577\\u56FD\\u9023\\u90A6",\\u963F\\u6839\\u5EF7:"\\u30A2\\u30EB\\u30BC\\u30F3\\u30C1\\u30F3",\\u97D3\\u570B:"\\u97D3\\u56FD",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u6E2F\\u6FB3:"\\u9999\\u6E2F\\u30FB\\u30DE\\u30AB\\u30AA",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2"},PURPOSE:{\\u696D\\u52D9:"\\u30D3\\u30B8\\u30CD\\u30B9",\\u89C0\\u5149:"\\u89B3\\u5149",\\u63A2\\u89AA:"\\u89AA\\u65CF\\u8A2A\\u554F",\\u6703\\u8B70:"\\u4F1A\\u8B70",\\u6C42\\u5B78:"\\u7559\\u5B66",\\u5C55\\u89BD:"\\u5C55\\u793A\\u4F1A",\\u91AB\\u7642:"\\u533B\\u7642",\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\u6843\\u5712\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\u9AD8\\u96C4\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u677E\\u5C71:"\\u677E\\u5C71\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\u53F0\\u4E2D\\u7A7A\\u6E2F",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\u8239\\u8236",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6\\u306E\\u7A7A\\u6E2F"}},kt={AIRPORTS:{ALL:"\\uC804\\uCCB4 \\uACF5\\uD56D",TPE:"\\uD0C0\\uC624\\uC704\\uC548",KHH:"\\uAC00\\uC624\\uC29D",TSA:"\\uD0C0\\uC774\\uBCA0\\uC774 \\uC479\\uC0B0",RMQ:"\\uD0C0\\uC774\\uC911",HUN:"\\uD654\\uB844",TTT:"\\uD0C0\\uC774\\uB465",MZG:"\\uD391\\uD6C4",TNN:"\\uD0C0\\uC774\\uB09C",CYI:"\\uC790\\uC774",CMJ:"\\uCE58\\uBA54\\uC774",WOT:"\\uC655\\uC548",KYD:"\\uB780\\uC704",GNI:"\\uB93C\\uB2E4\\uC624",KNH:"\\uC9C4\\uBA3C",MFK:"\\uB9C8\\uCB48 \\uBCA0\\uC774\\uAC04",PIF:"\\uD551\\uB465",HSZ:"\\uC2E0\\uC8FC",LZN:"\\uB9C8\\uCB48 \\uB09C\\uAC04",HCN:"\\uD5DD\\uCD98"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\uC0C1\\uD558\\uC774 \\uD478\\uB465",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\uC0C1\\uD558\\uC774 \\uD6D9\\uCC28\\uC624",\\u4E0B\\u5730\\u5CF6:"\\uC2DC\\uBAA8\\uC9C0\\uC2DC\\uB9C8",\\u4E9E\\u5E87:"\\uCF54\\uD0C0\\uD0A4\\uB098\\uBC1C\\uB8E8",\\u4ED9\\u53F0:"\\uC13C\\uB2E4\\uC774",\\u4F0A\\u65AF\\u5766\\u5821:"\\uC774\\uC2A4\\uD0C4\\uBD88",\\u4F11\\u58EB\\u9813:"\\uD734\\uC2A4\\uD134",\\u4F50\\u8CC0:"\\uC0AC\\uAC00",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\uB7F0\\uB358 \\uD788\\uC2A4\\uB85C",\\u514B\\u62C9\\u514B:"\\uD074\\uB77C\\uD06C",\\u51FD\\u9928:"\\uD558\\uCF54\\uB2E4\\uD14C",\\u5317\\u4E5D\\u5DDE:"\\uAE30\\uD0C0\\uD050\\uC288",\\u5317\\u4EAC:"\\uBCA0\\uC774\\uC9D5",\\u5357\\u4EAC:"\\uB09C\\uC9D5",\\u5409\\u9686\\u5761:"\\uCFE0\\uC54C\\uB77C\\uB8F8\\uD478\\uB974",\\u540D\\u53E4\\u5C4B:"\\uB098\\uACE0\\uC57C",\\u58A8\\u723E\\u672C:"\\uBA5C\\uBC84\\uB978",\\u591A\\u502B\\u591A:"\\uD1A0\\uB860\\uD1A0",\\u5927\\u5206:"\\uC624\\uC774\\uD0C0",\\u5927\\u90B1:"\\uB300\\uAD6C",\\u5927\\u962A:"\\uC624\\uC0AC\\uCE74",\\u5967\\u514B\\u862D:"\\uC624\\uD074\\uB79C\\uB4DC",\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u5BAE\\u5D0E:"\\uBBF8\\uC57C\\uC790\\uD0A4",\\u5BBF\\u9727:"\\uC138\\uBD80",\\u5BCC\\u570B\\u5CF6:"\\uD478\\uAFB8\\uC625",\\u5BCC\\u5C71:"\\uB3C4\\uC57C\\uB9C8",\\u5BE7\\u6CE2:"\\uB2DD\\uBCF4",\\u5C0F\\u677E:"\\uACE0\\uB9C8\\uC4F0",\\u5CA1\\u5C71:"\\uC624\\uCE74\\uC57C\\uB9C8",\\u5CC7\\u91CC\\u5CF6:"\\uBC1C\\uB9AC",\\u5CF4\\u6E2F:"\\uB2E4\\uB0AD",\\u5DF4\\u9ECE:"\\uD30C\\uB9AC",\\u5E03\\u62C9\\u683C:"\\uD504\\uB77C\\uD558",\\u5E03\\u91CC\\u65AF\\u672C:"\\uBE0C\\uB9AC\\uC988\\uBC88",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5EC8\\u9580:"\\uC0E4\\uBA3C",\\u5EE3\\u5CF6:"\\uD788\\uB85C\\uC2DC\\uB9C8",\\u5EE3\\u5DDE:"\\uAD11\\uC800\\uC6B0",\\u6155\\u5C3C\\u9ED1:"\\uBB8C\\uD5E8",\\u6210\\u90FD\\u5929\\u5E9C:"\\uCCAD\\uB450 \\uD188\\uD478",\\u6210\\u90FD\\u96D9\\u6D41:"\\uCCAD\\uB450 \\uC1BD\\uB958",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65B0\\u6F5F:"\\uB2C8\\uAC00\\uD0C0",\\u65ED\\u5DDD:"\\uC544\\uC0AC\\uD788\\uCE74\\uC640",\\u666E\\u5409:"\\uD478\\uAEEB",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\uBC29\\uCF55 \\uB3C8\\uBBC0\\uC559",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\uBC29\\uCF55 \\uC218\\uC644\\uB098\\uD488",\\u672D\\u5E4C:"\\uC0BF\\uD3EC\\uB85C",\\u675C\\u62DC:"\\uB450\\uBC14\\uC774",\\u676D\\u5DDE:"\\uD56D\\uC800\\uC6B0",\\u6771\\u4EAC\\u6210\\u7530:"\\uB3C4\\uCFC4 \\uB098\\uB9AC\\uD0C0",\\u6771\\u4EAC\\u7FBD\\u7530:"\\uB3C4\\uCFC4 \\uD558\\uB124\\uB2E4",\\u677E\\u5C71:"\\uB9C8\\uC4F0\\uC57C\\uB9C8(\\uC5D0\\uD788\\uBA54)",\\u69AE\\u5E02:"\\uBE48",\\u6A80\\u9999\\u5C71:"\\uD638\\uB180\\uB8F0\\uB8E8",\\u6AB3\\u57CE:"\\uD398\\uB0AD",\\u6B66\\u6F22:"\\uC6B0\\uD55C",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6C96\\u7E69:"\\uC624\\uD0A4\\uB098\\uC640",\\u6CB3\\u5167:"\\uD558\\uB178\\uC774",\\u6CD5\\u862D\\u514B\\u798F:"\\uD504\\uB791\\uD06C\\uD478\\uB974\\uD2B8",\\u6D1B\\u6749\\u78EF:"\\uB85C\\uC2A4\\uC564\\uC824\\uB808\\uC2A4",\\u6DF1\\u5733:"\\uC120\\uC804",\\u6E05\\u5DDE:"\\uCCAD\\uC8FC",\\u6E05\\u9081:"\\uCE58\\uC559\\uB9C8\\uC774",\\u6EAB\\u54E5\\u83EF:"\\uBC34\\uCFE0\\uBC84",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC",\\u718A\\u672C:"\\uAD6C\\uB9C8\\uBAA8\\uD1A0",\\u77F3\\u57A3\\u5CF6:"\\uC774\\uC2DC\\uAC00\\uD0A4\\uC9C0\\uB9C8",\\u795E\\u6236:"\\uACE0\\uBCA0",\\u798F\\u5CA1:"\\uD6C4\\uCFE0\\uC624\\uCE74",\\u798F\\u5CF6:"\\uD6C4\\uCFE0\\uC2DC\\uB9C8",\\u798F\\u5DDE:"\\uD478\\uC800\\uC6B0",\\u79CB\\u7530:"\\uC544\\uD0A4\\uD0C0",\\u7C73\\u5B50:"\\uC694\\uB098\\uACE0",\\u7C73\\u862D:"\\uBC00\\uB77C\\uB178",\\u7D10\\u7D04:"\\uB274\\uC695",\\u7DAD\\u4E5F\\u7D0D:"\\uBE48(\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544)",\\u7F85\\u99AC:"\\uB85C\\uB9C8",\\u80E1\\u5FD7\\u660E\\u5E02:"\\uD638\\uCC0C\\uBBFC",\\u820A\\u91D1\\u5C71:"\\uC0CC\\uD504\\uB780\\uC2DC\\uC2A4\\uCF54",\\u829D\\u52A0\\u54E5:"\\uC2DC\\uCE74\\uACE0",\\u82B1\\u5377:"\\uD558\\uB098\\uB9C8\\uD0A4",\\u82BD\\u838A\\u91D1\\u862D:"\\uB098\\uD2B8\\uB791(\\uAE5C\\uB780)",\\u8328\\u57CE:"\\uC774\\uBC14\\uB77C\\uD0A4",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\uC6CC\\uC2F1\\uD134 \\uB35C\\uB808\\uC2A4",\\u84EE\\u59DC:"\\uB2EC\\uB78F(\\uB9AC\\uC5D4\\uD06C\\uC5C9)",\\u8584\\u8377\\u5CF6:"\\uBCF4\\uD640",\\u897F\\u96C5\\u5716:"\\uC2DC\\uC560\\uD2C0",\\u9054\\u62C9\\u65AF:"\\uB308\\uB7EC\\uC2A4",\\u912D\\u5DDE:"\\uC815\\uC800\\uC6B0",\\u91CD\\u6176:"\\uCDA9\\uCE6D",\\u91D1\\u908A:"\\uD504\\uB188\\uD39C",\\u91DC\\u5C71:"\\uBD80\\uC0B0","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\uBCF4\\uB77C\\uCE74\\uC774(\\uCE74\\uD2F0\\uD074\\uB780)",\\u95DC\\u5CF6:"\\uAD0C",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\uC554\\uC2A4\\uD14C\\uB974\\uB2F4",\\u963F\\u5E03\\u9054\\u6BD4:"\\uC544\\uBD80\\uB2E4\\uBE44",\\u96C5\\u52A0\\u9054:"\\uC790\\uCE74\\uB974\\uD0C0",\\u96EA\\u68A8:"\\uC2DC\\uB4DC\\uB2C8",\\u9752\\u5CF6:"\\uCE6D\\uB2E4\\uC624",\\u9752\\u68EE:"\\uC544\\uC624\\uBAA8\\uB9AC",\\u975C\\u5CA1:"\\uC2DC\\uC988\\uC624\\uCE74",\\u9996\\u723E\\u4EC1\\u5DDD:"\\uC11C\\uC6B8 \\uC778\\uCC9C",\\u9996\\u723E\\u91D1\\u6D66:"\\uC11C\\uC6B8 \\uAE40\\uD3EC",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u99AC\\u5C3C\\u62C9:"\\uB9C8\\uB2D0\\uB77C",\\u9AD8\\u677E:"\\uB2E4\\uCE74\\uB9C8\\uC4F0",\\u9AD8\\u77E5:"\\uACE0\\uCE58",\\u9CF3\\u51F0\\u57CE:"\\uD53C\\uB2C9\\uC2A4",\\u9E7F\\u5152\\u5CF6:"\\uAC00\\uACE0\\uC2DC\\uB9C8",\\u4EF0\\u5149:"\\uC591\\uACE4",\\u5929\\u6D25:"\\uD188\\uC9C4",\\u700B\\u967D:"\\uC120\\uC591",\\u5927\\u9023:"\\uB2E4\\uB844",\\u9577\\u6C99:"\\uCC3D\\uC0AC",\\u897F\\u5B89:"\\uC2DC\\uC548",\\u6606\\u660E:"\\uCFE4\\uBC0D",\\u5357\\u660C:"\\uB09C\\uCC3D",\\u5408\\u80A5:"\\uD5C8\\uD398\\uC774",\\u6FDF\\u5357:"\\uC9C0\\uB09C",\\u7159\\u53F0:"\\uC60C\\uD0C0\\uC774",\\u6EAB\\u5DDE:"\\uC6D0\\uC800\\uC6B0",\\u6CC9\\u5DDE:"\\uCDE8\\uC548\\uC800\\uC6B0",\\u7121\\u932B:"\\uC6B0\\uC2DC",\\u63DA\\u5DDE:"\\uC591\\uC800\\uC6B0",\\u5357\\u5BE7:"\\uB09C\\uB2DD",\\u8CB4\\u967D:"\\uAD6C\\uC774\\uC591",\\u6D77\\u53E3:"\\uD558\\uC774\\uCEE4\\uC6B0",\\u4E09\\u4E9E:"\\uC2FC\\uC57C",\\u54C8\\u723E\\u6FF1:"\\uD558\\uC5BC\\uBE48",\\u77F3\\u5BB6\\u838A:"\\uC2A4\\uC790\\uC8A1",\\u592A\\u539F:"\\uD0C0\\uC774\\uC704\\uC548",\\u862D\\u5DDE:"\\uB780\\uC800\\uC6B0",\\u5E38\\u5DDE:"\\uCC3D\\uC800\\uC6B0",\\u90A3\\u9738:"\\uB098\\uD558",\\u5BAE\\u53E4\\u5CF6:"\\uBBF8\\uC57C\\uCF54\\uC9C0\\uB9C8",\\u5FB7\\u91CC:"\\uB378\\uB9AC",\\u5B5F\\u8CB7:"\\uBB44\\uBC14\\uC774",\\u80E1\\u5FD7\\u660E:"\\uD638\\uCC0C\\uBBFC",\\u6D77\\u9632:"\\uD558\\uC774\\uD401",\\u91D1\\u862D:"\\uAE5C\\uB780",\\u66B9\\u7C92:"\\uC2DC\\uC5E0\\uB808\\uC544\\uD504",\\u66FC\\u8C37:"\\uBC29\\uCF55",\\u585E\\u73ED:"\\uC0AC\\uC774\\uD310",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u502B\\u6566:"\\uB7F0\\uB358"},AIRLINES:{\\u4E0A\\u6D77:"\\uC0C1\\uD558\\uC774\\uD56D\\uACF5",\\u4E2D\\u83EF:"\\uC911\\uD654\\uD56D\\uACF5",\\u5168\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544 X",\\u5168\\u65E5\\u7A7A:"\\uC804\\uC77C\\uBCF8\\uACF5\\uC218(ANA)",\\u5357\\u65B9:"\\uC911\\uAD6D\\uB0A8\\uBC29\\uD56D\\uACF5",\\u53EF\\u4F9D:"\\uC5D0\\uC5B4\\uB85C\\uCF00\\uC774",\\u53F0\\u7063\\u864E\\u822A:"\\uD0C0\\uC774\\uAC70\\uC5D0\\uC5B4 \\uD0C0\\uC774\\uC644",\\u5409\\u7965:"\\uAE38\\uC0C1\\uD56D\\uACF5",\\u56DB\\u5DDD:"\\uC4F0\\uCD28\\uD56D\\uACF5",\\u570B\\u6CF0:"\\uCE90\\uC138\\uC774\\uD37C\\uC2DC\\uD53D",\\u570B\\u822A:"\\uC911\\uAD6D\\uAD6D\\uC81C\\uD56D\\uACF5",\\u571F\\u8033\\u5176:"\\uD130\\uD0A4\\uD56D\\uACF5",\\u5927\\u7063\\u5340:"\\uADF8\\uB808\\uC774\\uD130\\uBCA0\\uC774\\uD56D\\uACF5",\\u5927\\u97D3:"\\uB300\\uD55C\\uD56D\\uACF5",\\u592A\\u967D\\u5BCC\\u570B:"\\uC120\\uD478\\uAFB8\\uC625\\uD56D\\uACF5",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\uC138\\uBD80\\uD37C\\uC2DC\\uD53D",\\u5C71\\u6771:"\\uC0B0\\uB465\\uD56D\\uACF5",\\u5EC8\\u9580:"\\uC0E4\\uBA3C\\uD56D\\uACF5",\\u5FB7\\u5A01:"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6377\\u661F\\u65E5\\u672C:"\\uC82F\\uC2A4\\uD0C0 \\uC7AC\\uD32C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974\\uD56D\\uACF5",\\u65E5\\u672C:"\\uC77C\\uBCF8\\uD56D\\uACF5(JAL)",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\uC77C\\uBCF8\\uD2B8\\uB79C\\uC2A4\\uC624\\uC158\\uD56D\\uACF5",\\u6613\\u65AF\\u9054:"\\uC774\\uC2A4\\uD0C0\\uD56D\\uACF5",\\u661F\\u5B87:"\\uC2A4\\uD0C0\\uB7ED\\uC2A4\\uD56D\\uACF5",\\u661F\\u6085:"\\uC2A4\\uD0C0\\uD50C\\uB77C\\uC774\\uC5B4",\\u6625\\u79CB:"\\uCD98\\uCD94\\uD56D\\uACF5",\\u6771\\u65B9:"\\uC911\\uAD6D\\uB3D9\\uBC29\\uD56D\\uACF5",\\u6A02\\u6843:"\\uD53C\\uCE58\\uD56D\\uACF5",\\u6C76\\u840A\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uBE0C\\uB8E8\\uB098\\uC774\\uD56D\\uACF5",\\u6CF0\\u4E9E\\u6D32:"\\uD0C0\\uC774 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u6CF0\\u570B:"\\uD0C0\\uC774\\uD56D\\uACF5",\\u6CF0\\u7345:"\\uD0C0\\uC774 \\uB77C\\uC774\\uC628\\uC5D0\\uC5B4","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6CF0\\u8D8A\\u6377:"\\uD0C0\\uC774 \\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u6D77\\u5357:"\\uD558\\uC774\\uB09C\\uD56D\\uACF5",\\u6DF1\\u5733:"\\uC120\\uC804\\uD56D\\uACF5",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624\\uD56D\\uACF5",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC\\uD56D\\uACF5",\\u771F\\u822A:"\\uC9C4\\uC5D0\\uC5B4",\\u7ACB\\u69AE:"\\uC720\\uB2C8\\uD56D\\uACF5",\\u7D10\\u897F\\u862D:"\\uC5D0\\uC5B4\\uB274\\uC9C8\\uB79C\\uB4DC",\\u806F\\u5408:"\\uC720\\uB098\\uC774\\uD2F0\\uB4DC\\uD56D\\uACF5",\\u8377\\u862D\\u7687\\u5BB6:"KLM \\uB124\\uB35C\\uB780\\uB4DC\\uD56D\\uACF5",\\u83EF\\u4FE1:"\\uB9CC\\uB2E4\\uB9B0\\uD56D\\uACF5",\\u83F2\\u4E9E\\u6D32:"\\uD544\\uB9AC\\uD540 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540\\uD56D\\uACF5",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uC5D0\\uC5B4 \\uD544\\uB9AC\\uD540",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8\\uD56D\\uACF5",\\u8D8A\\u6377:"\\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u8D8A\\u7AF9:"\\uBC40\\uBD80\\uD56D\\uACF5",\\u9054\\u7F8E:"\\uB378\\uD0C0\\uD56D\\uACF5",\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u91DC\\u5C71:"\\uC5D0\\uC5B4\\uBD80\\uC0B0",\\u9577\\u69AE:"\\uC5D0\\uBC14\\uD56D\\uACF5",\\u9577\\u9F8D:"\\uCC3D\\uB8FD\\uD56D\\uACF5",\\u963F\\u63D0\\u54C8\\u5FB7:"\\uC5D0\\uD2F0\\uD558\\uB4DC\\uD56D\\uACF5",\\u963F\\u806F\\u914B:"\\uC5D0\\uBBF8\\uB808\\uC774\\uD2B8\\uD56D\\uACF5",\\u97D3\\u4E9E:"\\uC544\\uC2DC\\uC544\\uB098\\uD56D\\uACF5",\\u9999\\u6E2F:"\\uD64D\\uCF69\\uD56D\\uACF5",\\u9999\\u6E2F\\u5FEB\\u904B:"\\uD64D\\uCF69\\uC775\\uC2A4\\uD504\\uB808\\uC2A4",\\u99AC\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544\\uD56D\\uACF5",\\u99AC\\u5370:"\\uBC14\\uD2F1\\uC5D0\\uC5B4 \\uB9D0\\uB808\\uC774\\uC2DC\\uC544",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8\\uAD6D\\uC81C\\uD56D\\uACF5",\\u9996\\u723E:"\\uC5D0\\uC5B4\\uC11C\\uC6B8",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u5929\\u6D25:"\\uD188\\uC9C4\\uD56D\\uACF5",\\u5CC7\\u8FEA:"\\uBC14\\uD2F1\\uC5D0\\uC5B4",\\u7F8E\\u570B:"\\uC544\\uBA54\\uB9AC\\uCE78\\uD56D\\uACF5",\\u52A0\\u62FF\\u5927:"\\uC5D0\\uC5B4\\uCE90\\uB098\\uB2E4",\\u6CD5\\u570B:"\\uC5D0\\uC5B4\\uD504\\uB791\\uC2A4",\\u5FB7\\u570B\\u6F22\\u838E:"\\uB8E8\\uD504\\uD2B8\\uD55C\\uC790",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u5370\\u5EA6:"\\uC5D0\\uC5B4\\uC778\\uB514\\uC544",\\u4EE5\\u8272\\u5217:"\\uC5D8\\uC54C \\uC774\\uC2A4\\uB77C\\uC5D8\\uD56D\\uACF5",\\u5361\\u9054:"\\uCE74\\uD0C0\\uB974\\uD56D\\uACF5"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\uC911\\uAD6D \\uBCF8\\uD1A0",\\u4E2D\\u6771:"\\uC911\\uB3D9",\\u4FC4\\u7F85\\u65AF:"\\uB7EC\\uC2DC\\uC544",\\u52A0\\u62FF\\u5927:"\\uCE90\\uB098\\uB2E4",\\u5357\\u975E:"\\uB0A8\\uC544\\uD504\\uB9AC\\uCE74\\uACF5\\uD654\\uAD6D",\\u5370\\u5C3C:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544",\\u5370\\u5EA6:"\\uC778\\uB3C4",\\u571F\\u8033\\u5176:"\\uD280\\uB974\\uD0A4\\uC608",\\u58A8\\u897F\\u54E5:"\\uBA55\\uC2DC\\uCF54",\\u5967\\u5730\\u5229:"\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544",\\u5DF4\\u897F:"\\uBE0C\\uB77C\\uC9C8",\\u5E0C\\u81D8:"\\uADF8\\uB9AC\\uC2A4",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5FB7\\u570B:"\\uB3C5\\uC77C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65E5\\u672C:"\\uC77C\\uBCF8",\\u67EC\\u57D4\\u5BE8:"\\uCE84\\uBCF4\\uB514\\uC544",\\u6BD4\\u5229\\u6642:"\\uBCA8\\uAE30\\uC5D0",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6CD5\\u570B:"\\uD504\\uB791\\uC2A4",\\u6CF0\\u570B:"\\uD0DC\\uAD6D",\\u6FB3\\u6D32:"\\uD638\\uC8FC",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u745E\\u5178:"\\uC2A4\\uC6E8\\uB374",\\u745E\\u58EB:"\\uC2A4\\uC704\\uC2A4",\\u7D10\\u897F\\u862D:"\\uB274\\uC9C8\\uB79C\\uB4DC",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8",\\u7F8E\\u570B:"\\uBBF8\\uAD6D",\\u7FA9\\u5927\\u5229:"\\uC774\\uD0C8\\uB9AC\\uC544",\\u82F1\\u570B:"\\uC601\\uAD6D",\\u8377\\u862D:"\\uB124\\uB35C\\uB780\\uB4DC",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540",\\u897F\\u73ED\\u7259:"\\uC2A4\\uD398\\uC778",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8",\\u963F\\u806F:"\\uC544\\uB78D\\uC5D0\\uBBF8\\uB9AC\\uD2B8",\\u963F\\u6839\\u5EF7:"\\uC544\\uB974\\uD5E8\\uD2F0\\uB098",\\u97D3\\u570B:"\\uD55C\\uAD6D",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u6E2F\\u6FB3:"\\uD64D\\uCF69\\xB7\\uB9C8\\uCE74\\uC624",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544"},PURPOSE:{\\u696D\\u52D9:"\\uBE44\\uC988\\uB2C8\\uC2A4",\\u89C0\\u5149:"\\uAD00\\uAD11",\\u63A2\\u89AA:"\\uCE5C\\uC9C0 \\uBC29\\uBB38",\\u6703\\u8B70:"\\uD68C\\uC758",\\u6C42\\u5B78:"\\uC720\\uD559",\\u5C55\\u89BD:"\\uC804\\uC2DC\\uD68C",\\u91AB\\u7642:"\\uC758\\uB8CC",\\u5176\\u4ED6:"\\uAE30\\uD0C0"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\uD0C0\\uC624\\uC704\\uC548 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\uAC00\\uC624\\uC29D \\uACF5\\uD56D",\\u98DB\\u6A5F\\u677E\\u5C71:"\\uC479\\uC0B0 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\uD0C0\\uC774\\uC911 \\uACF5\\uD56D",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\uC120\\uBC15",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\uAE30\\uD0C0 \\uACF5\\uD56D"}};var nt=t=>t.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function et(t,r){let e=Math.abs(t),a=e.toFixed(r),n=e*10**r,s=n-Math.floor(n);if(s<.4999||s>.5001)return a;let l=Math.abs(t).toFixed(Math.min(100,r+30)),p=l.slice(l.indexOf(".")+1+r);if(/^50*$/.test(p)){let o=l.slice(0,l.indexOf(".")+(r?1+r:0));a=Number(o.replace(".","").slice(-1))%2===0?o:Math.abs(t).toFixed(r)}return a}function Ht(t,r=6){if(r===6&&t>=1e-4&&t<1e6){let p=String(t);if(!p.includes("e")&&p.replace(".","").replace(/^0+/,"").length<=6)return p;let o=Math.floor(Math.log10(t));10**o>t?o--:10**(o+1)<=t&&o++;let i=et(t,5-o);if(i.indexOf(".")<0?i.length<=6:i.indexOf(".")<=6)return i.includes(".")&&(i=i.replace(/0+$/,"").replace(/\\.$/,"")),i}if(t===0)return Object.is(t,-0)?"-0":"0";if(!Number.isFinite(t))return t>0?"inf":t<0?"-inf":"nan";let e=t<0;t=Math.abs(t);let[a,n]=t.toExponential(r-1).split("e"),s=Number(n),l;return s>=-4&&s<r?(l=et(t,r-1-s),l.includes(".")&&(l=l.replace(/0+$/,"").replace(/\\.$/,""))):l=(a.includes(".")?a.replace(/0+$/,"").replace(/\\.$/,""):a)+"e"+(s<0?"-":"+")+String(Math.abs(s)).padStart(2,"0"),(e?"-":"")+l}var St=new Map;function w(t,r){let e=St.get(r);if(!e){if(e=r.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!e)throw new Error("fmt spec "+r);St.set(r,e)}let[,a,n,s,l,p]=e,o,i=t<0||Object.is(t,-0);if(p==="f"||p==="%"){let h=p==="%"?t*100:t;if(o=et(h,l===void 0?6:Number(l)),i=h>0||h===0&&!Object.is(h,-0)?!1:h<0&&Number(o.replace(/[^1-9]/g,""))!==0?!0:Object.is(h,-0)||h<0,s){let[d,m]=o.split(".");o=nt(d)+(m!==void 0?"."+m:"")}p==="%"&&(o+="%")}else if(p==="g"){if(o=Ht(Math.abs(t),l===void 0?6:Math.max(1,Number(l))),s){let[h,d]=o.split(".");o=(h.includes("e")?h:nt(h))+(d!==void 0?"."+d:"")}}else{if(!Number.isInteger(t))throw new Error("fmt int "+t+" "+r);o=String(Math.abs(t)),s&&(o=nt(o))}return i&&(o="-"+o),n&&o.length<Number(n)&&(o=a?i?"-"+o.slice(1).padStart(Number(n)-1,"0"):o.padStart(Number(n),"0"):o.padStart(Number(n))),o}var Bt=/[&<>"\']/,z=t=>Bt.test(t=String(t))?t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):t;function F(t){if(!t)return[];let r=t.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(a=>a.length);if(!r.length)return[];let e=Et(r[0]);return r.slice(1).map(a=>{let n=Et(a),s={};return e.forEach((l,p)=>s[l]=n[p]===void 0?"":n[p]),s})}function Et(t){if(!t.includes(\'"\'))return t.split(",");let r=[],e="",a=!1;for(let n=0;n<t.length;n++){let s=t[n];a?s===\'"\'?t[n+1]===\'"\'?(e+=\'"\',n++):a=!1:e+=s:s===\'"\'?a=!0:s===","?(r.push(e),e=""):e+=s}return r.push(e),r}var Kt={bb:Y},{W:Ft,H:at,L:Rt,R:Jt,T:en,B:an,MON:qt,PREFIX:rn}=Kt.bb,$={LANG:"zh",EN:!1,JA:!1,KO:!1};function Lt(t){Object.assign($,{LANG:t,EN:t==="en",JA:t==="ja",KO:t==="ko"})}function rt(t){let r=parseInt(t.slice(0,4),10),e=parseInt(t.slice(5),10);return $.EN?`${qt[e-1]} ${r}`:$.JA?`${r}\\u5E74${e}\\u6708`:$.KO?`${r}\\uB144 ${e}\\uC6D4`:`${r} \\u5E74 ${e} \\u6708`}function wt(t,r){let e=r.length?Math.max(...r.map(n=>n[0])):0,a="";for(let[n,s,...l]of r){if(l.length){a+=`<text class="xl" x="${w(t(n),".1f")}" y="${at-8}" text-anchor="middle">${s}</text><text class="xs" x="${w(t(n),".1f")}" y="${at-8}" text-anchor="middle">${l[0]}</text>`;continue}a+=`<text x="${w(t(n),".1f")}" y="${at-8}" text-anchor="${n===0&&t(n)-Rt<12?"start":n===e&&Ft-Jt-t(n)<12?"end":"middle"}">${s}</text>`}return a}var lt={bb:Y,ja:ft,ko:ht},M={SCOPES:gt,TAIWAN:yt,VIEWS:bt,DEST_XY:$t,AIRPORT_XY:xt,en:At,ja:Mt,ko:kt},{W:V,H:it,L:R,R:st,T:X,B:Ct,MON:Q,PREFIX:Wt}=lt.bb,_t="https://taiwandata.info",q=M.SCOPES,u=(t,r,e,a)=>$.EN?r:$.JA?e:$.KO?a:t,E=t=>w(t,","),f=t=>w(t,".1f");function Ot(t){Lt(t)}function Tt(t){return $.EN?t>=1e6?`${w(t/1e6,".2f")}M`:t>=1e4?`${w(t/1e3,".0f")}k`:E(t):t>=1e4?`${w(t/1e4,",.1f")}${$.JA?"\\u4E07":$.KO?"\\uB9CC":" \\u842C"}`:E(t)}function ct(t){var a,n;let[r,e]=M.en.AIRPORTS[t]||[t,t];return $.EN?e:$.JA?(a=M.ja.AIRPORTS[t])!=null?a:r:$.KO&&(n=M.ko.AIRPORTS[t])!=null?n:r}var ot=t=>{var r,e,a;return $.EN?(r=M.en.DESTS[t])!=null?r:t:$.JA?(e=M.ja.DESTS[t])!=null?e:t:$.KO&&(a=M.ko.DESTS[t])!=null?a:t};function Nt(t){let r=JSON.parse(t),e=t.indexOf(\'"countries"\'),a=t.indexOf("{",e),n=0,s=a;for(;s<t.length;s++)if(t[s]==="{")n++;else if(t[s]==="}"&&--n===0)break;let l=[],p=/"((?:[^"\\\\]|\\\\.)*)"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"/g,o=t.slice(a+1,s),i;for(;i=p.exec(o);)l.push([JSON.parse(\'"\'+i[1]+\'"\'),JSON.parse(\'"\'+i[2]+\'"\')]);return{width:r.width,height:r.height,list:l}}function Gt(t,r,e,a="",n=""){let s="";for(let[p,o]of t.list)s+=`<path data-id="${p}" class="c${p===M.TAIWAN?" tw":""}" d="${o}"/>`;let l=M.VIEWS;return`<div class="wmwrap"><svg class="wm ${a}" id="${r}" viewBox="${l.asia}" data-asia="${l.asia}" data-world="${l.world}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${e}"><rect class="sea" x="-500" y="-500" width="${t.width+1e3}" height="${t.height+1e3}"/><g class="land">${s}</g><g class="ov"></g></svg>${n}</div>`}function ut(t){var l,p,o;let r={};for(let i of F(t["segments.csv"]||"")){let h={};for(let d in i)d!=="period"&&(h[d]=parseInt(i[d],10));r[i.period]=h}let e={};for(let i of F(t["airports.csv"]||""))(e[l=i.period]||(e[l]={}))[i.airport]=parseInt(i.pax,10);let a={};for(let i of F(t["loadfactor.csv"]||"")){if(((p=i.region)!=null?p:"all")!=="all")continue;let h={};for(let d in i)["month","scope","region"].includes(d)||(h[d]=d==="lf"?parseFloat(i[d]):parseInt(i[d],10));(a[o=i.scope]||(a[o]={}))[i.month]=h}let n={};for(let i of Object.keys(t.routes||{}).sort())n[i]=F(t.routes[i]);let s=t["ytd.json"]?JSON.parse(t["ytd.json"]):{};return{seg:r,airports:e,lf:a,routes:n,ytd:s}}function J(t,r,e){return`<div class="seg" role="group" ${t}>`+r.map(([a,n])=>`<button type="button" data-k="${a}" aria-pressed="${a===e?"true":"false"}">${n}</button>`).join("")+"</div>"}function Ut(t){let r=t.length-1;return t.map((e,a)=>[a,`${parseInt(e.slice(0,4),10)}/${parseInt(e.slice(5),10)}`,e]).filter(([e,,a])=>e===0||e===r||a.slice(5)==="01"&&2<=e&&e<=r-2).map(([e,a])=>[e,a])}function It(t,r,e){let a=(t[String(r)]||[]).filter(l=>l.scope===e),n=0,s=0;for(let l of a)n+=parseInt(l.seats,10),s+=parseInt(l.pax,10);return n?s/n*100:null}function Yt(t,r,e){let a=t[e]||{},n=Object.keys(a).sort().slice(-24);if(!n.length)return"";let s=It(r,parseInt(n[0].slice(0,4),10)-1,e),l=[["b",n.map(y=>a[y].lf)]];s&&l.push(["d",n.map(()=>s)]);let p=l.flatMap(([,y])=>y),o=Math.min(60,Math.trunc(Math.floor(Math.min(...p)/5)*5)),i=Math.max(95,Math.ceil(Math.trunc(Math.max(...p))/5)*5),h=Math.max(1,n.length-1),d=y=>R+(V-R-st-40)*y/h,m=y=>X+(it-X-Ct)*(i-y)/(i-o),g="";for(let y=o;y<i+1;y+=i-o<=25?5:10)g+=`<line x1="${R}" x2="${V-st}" y1="${f(m(y))}" y2="${f(m(y))}" class="g"/><text x="${R-5}" y="${f(m(y)+4)}" text-anchor="end">${y}%</text>`;for(let[y,N]of l)g+=`<path d="${N.map((v,C)=>(C===0?"M":"L")+`${f(d(C))},${f(m(v))}`).join(" ")}" class="line ${y}"/>`;let T=l[0][1][l[0][1].length-1],I=n.length-1;g+=`<circle cx="${f(d(I))}" cy="${f(m(T))}" r="4" class="dot b"/>`,g+=`<text x="${f(d(I)+8)}" y="${f(m(T)+4)}" class="lab">${f(T)}%</text>`;let k=n.length<=12?n.map((y,N)=>{let v=parseInt(y.slice(5),10);return[N,u(`${v}\\u6708`,Q[v-1],`${v}\\u6708`,`${v}\\uC6D4`)]}):Ut(n);g+=wt(d,k);let O=n.length>1?d(1)-d(0):V-R-st;n.forEach((y,N)=>{let v=a[y],C=rt(y),D=v.in_seats?v.in_pax/v.in_seats*100:0,j=v.out_seats?v.out_pax/v.out_seats*100:0,W=u(`${C}\\uFF1A\\u8F09\\u5BA2\\u7387 ${f(v.lf)}%\\uFF08\\u5165\\u5883 ${f(D)}%\\u3001\\u51FA\\u5883 ${f(j)}%\\uFF09\\uFF0C${E(v.flights)} \\u500B\\u822A\\u73ED\\u3001${E(v.pax)} \\u4EBA\\u6B21`,`${C}: load factor ${f(v.lf)}% (arrivals ${f(D)}%, departures ${f(j)}%), ${E(v.flights)} flights, ${E(v.pax)} passengers`,`${C}\\uFF1A\\u642D\\u4E57\\u7387 ${f(v.lf)}%\\uFF08\\u5230\\u7740 ${f(D)}%\\u3001\\u51FA\\u767A ${f(j)}%\\uFF09\\u3001${E(v.flights)} \\u4FBF\\u3001${E(v.pax)} \\u4EBA`,`${C}: \\uD0D1\\uC2B9\\uB960 ${f(v.lf)}%(\\uB3C4\\uCC29 ${f(D)}%, \\uCD9C\\uBC1C ${f(j)}%), ${E(v.flights)}\\uD3B8, ${E(v.pax)}\\uBA85`);g+=`<rect x="${f(d(N)-O/2)}" y="${X}" width="${f(O)}" height="${it-X-Ct}" class="hit" tabindex="0" data-tip="${z(W)}"/>`});let S=parseInt(n[0].slice(0,4),10)-1,x=`<p class="legend"><span class="k b"></span>${u("\\u6BCF\\u6708\\u8F09\\u5BA2\\u7387","Monthly load factor","\\u6708\\u5225\\u642D\\u4E57\\u7387","\\uC6D4\\uBCC4 \\uD0D1\\uC2B9\\uB960")}`+(s?`<span class="k d"></span>${u(`${S} \\u5E74\\u5168\\u5E74\\u5E73\\u5747 ${f(s)}%`,`${S} average ${f(s)}%`,`${S}\\u5E74\\u306E\\u5E74\\u9593\\u5E73\\u5747 ${f(s)}%`,`${S}\\uB144 \\uC5F0\\uD3C9\\uADE0 ${f(s)}%`)}`:"")+"</p>",b=ct(e);return`<div data-pane="${e}"${e==="ALL"?"":" hidden"}>${x}<svg class="chart bd" viewBox="0 0 ${V} ${it}" role="img" aria-label="${z(u(`${b}\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u6BCF\\u6708\\u8F09\\u5BA2\\u7387`,`Monthly load factor, ${b}`,`${b}\\u306E\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u5B9A\\u671F\\u4FBF\\u306E\\u6708\\u5225\\u642D\\u4E57\\u7387`,`${b} \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8 \\uC6D4\\uBCC4 \\uD0D1\\uC2B9\\uB960`))}">${g}</svg></div>`}function zt(t,r,e){var h,d;let a=[],n=[],s={},l={},p={};for(let[m]of r){s[m]={};for(let g of t[m]||[])q.includes(g.scope)&&(g.dest in l||(l[g.dest]=a.length,a.push(g.dest)),g.airline in p||(p[g.airline]=n.length,n.push(g.airline)),((h=s[m])[d=g.scope]||(h[d]=[])).push([g.region==="intl"?0:1,l[g.dest],p[g.airline],parseInt(g.flights,10),parseInt(g.seats,10),parseInt(g.pax,10)]))}let o=$.JA?M.ja:$.KO?M.ko:M.en,i=JSON.stringify;return`{"dn":${i([a,a.map(m=>{var g;return(g=o.DESTS[m])!=null?g:null})])},"an":${i([n,n.map(m=>{var g;return(g=o.AIRLINES[m])!=null?g:null})])},"D":{${r.map(([m])=>i(m)+":"+i(s[m])).join(",")}},"xy":[${a.map(m=>M.DEST_XY[m]||"null").join(",")}],"o":{${q.map(m=>i(m)+":"+M.AIRPORT_XY[m]).join(",")}},"P":${i(r)},"min":{${r.map(([m])=>i(m)+":"+i(e[m])).join(",")}}}`}function Vt(t,r){let e={};for(let a of t)a.scope===r&&(e[a.dest]=(e[a.dest]||0)+parseInt(a.pax,10));return e}function jt(t,{seg:r,airports:e,lf:a,routes:n,ytd:s}){var dt,pt;let l=a.ALL||{},o=(Object.keys(l).length?Object.keys(l):Object.keys(r).filter(c=>c.length===7)).reduce((c,A)=>A>c?A:c),i=parseInt(o.slice(0,4),10),h=parseInt(o.slice(5),10),d=rt(o);function m(c,A,Z){let P=A.in_seats?A.in_pax/A.in_seats*100:0,U=A.out_seats?A.out_pax/A.out_seats*100:0;return`<section class="box hero"><h2>${c}</h2><div class="v">${f(A.pax/A.seats*100)}<small>% ${u("\\u8F09\\u5BA2\\u7387","load factor","\\u642D\\u4E57\\u7387","\\uD0D1\\uC2B9\\uB960")}</small></div>${Z}<dl class="split"><div><dt>${u("\\u822A\\u73ED","Flights","\\u4FBF\\u6570","\\uD3B8\\uC218")}</dt><dd>${E(A.flights)}</dd></div><div><dt>${u("\\u5EA7\\u4F4D","Seats","\\u5EA7\\u5E2D\\u6570","\\uC88C\\uC11D \\uC218")}</dt><dd>${Tt(A.seats)}</dd></div><div><dt>${u("\\u8F09\\u5BA2","Passengers","\\u65C5\\u5BA2\\u6570","\\uC5EC\\uAC1D \\uC218")}</dt><dd>${Tt(A.pax)}</dd></div></dl><p class="note">${u(`\\u5165\\u5883 ${f(P)}%\\u30FB\\u51FA\\u5883 ${f(U)}%\\u3002\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u3002`,`Arrivals ${f(P)}% \\xB7 departures ${f(U)}%. Scheduled international and mainland China flights.`,`\\u5230\\u7740 ${f(P)}%\\u30FB\\u51FA\\u767A ${f(U)}%\\u3002\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3002`,`\\uB3C4\\uCC29 ${f(P)}% \\xB7 \\uCD9C\\uBC1C ${f(U)}%. \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8.`)}</p></section>`}let g=l[o],T=It(n,i-1,"ALL"),I=g?m(u(`${d}\\u30FB\\u822A\\u73ED\\u8F09\\u5BA2\\u7387`,`Load factor, ${d}`,`${d}\\u30FB\\u822A\\u7A7A\\u4FBF\\u306E\\u642D\\u4E57\\u7387`,`${d} \\uD56D\\uACF5\\uD3B8 \\uD0D1\\uC2B9\\uB960`),g,T?`<div class="yoy">${u(`${i-1} \\u5E74\\u5E73\\u5747`,`${i-1} average`,`${i-1}\\u5E74\\u306E\\u5E73\\u5747`,`${i-1}\\uB144 \\uD3C9\\uADE0`)} <b>${f(T)}%</b></div>`:""):"",k=[];for(let c=1;c<=h;c++)k.push(`${i}-${String(c).padStart(2,"0")}`);let O="";if(h>1&&k.every(c=>c in l)){let c={};for(let A of["flights","seats","pax","in_pax","in_seats","out_pax","out_seats"])c[A]=k.reduce((Z,P)=>Z+l[P][A],0);O=m(u(`${i} \\u5E74 1\\uFF5E${h} \\u6708\\u7D2F\\u8A08`,`Year to date (Jan\\u2013${Q[h-1]} ${i})`,`${i}\\u5E741\\uFF5E${h}\\u6708\\u306E\\u7D2F\\u8A08`,`${i}\\uB144 1~${h}\\uC6D4 \\uB204\\uACC4`),c,"")}let S=[],x=[[o,u(`${i} \\u5E74 ${h} \\u6708`,`${Q[h-1]} ${i}`,`${i}\\u5E74${h}\\u6708`,`${i}\\uB144 ${h}\\uC6D4`)]],b=`${i}-ytd`;if(b in n&&(s[b]||0)>1){let c=s[b];x.push([b,u(`\\u4ECA\\u5E74 1\\uFF5E${c} \\u6708`,`Jan\\u2013${Q[c-1]}`,`\\u4ECA\\u5E741\\uFF5E${c}\\u6708`,`\\uC62C\\uD574 1~${c}\\uC6D4`)])}String(i-1)in n&&x.push([String(i-1),u(`${i-1} \\u5168\\u5E74`,`${i-1}`,`${i-1}\\u5E74\\uFF08\\u901A\\u5E74\\uFF09`,`${i-1}\\uB144(\\uC5F0\\uAC04)`)]),x=x.filter(c=>c[0]in n);let y={[o]:1,[b]:(dt=s[b])!=null?dt:1,[String(i-1)]:12},N={};for(let[c]of x)N[c]=30*((pt=y[c])!=null?pt:1);let v=zt(n,x,N),C=`<tr><th></th><th>${u("\\u822A\\u9EDE","Destination","\\u5C31\\u822A\\u5730","\\uCDE8\\uD56D\\uC9C0")}</th><th class="n">${u("\\u65C5\\u5BA2","Passengers","\\u65C5\\u5BA2\\u6570","\\uC5EC\\uAC1D \\uC218")}</th><th class="n">${u("\\u8F09\\u5BA2\\u7387","Load factor","\\u642D\\u4E57\\u7387","\\uD0D1\\uC2B9\\uB960")}</th><th class="n fl">${u("\\u822A\\u73ED","Flights","\\u4FBF\\u6570","\\uD3B8\\uC218")}</th></tr>`,D=`<tr><th></th><th>${u("\\u822A\\u7A7A\\u516C\\u53F8","Airline","\\u822A\\u7A7A\\u4F1A\\u793E","\\uD56D\\uACF5\\uC0AC")}</th><th class="n">${u("\\u65C5\\u5BA2","Passengers","\\u65C5\\u5BA2\\u6570","\\uC5EC\\uAC1D \\uC218")}</th><th class="n">${u("\\u8F09\\u5BA2\\u7387","Load factor","\\u642D\\u4E57\\u7387","\\uD0D1\\uC2B9\\uB960")}</th><th class="n fl">${u("\\u822A\\u9EDE","Routes","\\u5C31\\u822A\\u5730\\u6570","\\uCDE8\\uD56D\\uC9C0 \\uC218")}</th></tr>`,j=u("\\u5168\\u90E8","All","\\u3059\\u3079\\u3066","\\uC804\\uCCB4");S.push(`<section class="box wide" id="routes"><h2>${u("\\u822A\\u7DDA\\u5730\\u5716\\u8207\\u71B1\\u9580\\u822A\\u9EDE","Route map and top destinations","\\u8DEF\\u7DDA\\u5730\\u56F3\\u3068\\u4EBA\\u6C17\\u306E\\u5C31\\u822A\\u5730","\\uB178\\uC120 \\uC9C0\\uB3C4\\uC640 \\uC778\\uAE30 \\uCDE8\\uD56D\\uC9C0")}</h2>`+J(\'data-st="p" aria-label="\'+u("\\u671F\\u9593","Period","\\u671F\\u9593","\\uAE30\\uAC04")+\'"\',x,x[0][0])+J(\'data-st="s" aria-label="\'+u("\\u6A5F\\u5834","Airport","\\u7A7A\\u6E2F","\\uACF5\\uD56D")+\'"\',q.map(c=>[c,c!=="ALL"?ct(c):j]),"ALL")+J(\'data-wmview aria-label="\'+u("\\u5730\\u5716\\u7BC4\\u570D","Map view","\\u5730\\u56F3\\u306E\\u7BC4\\u56F2","\\uC9C0\\uB3C4 \\uBC94\\uC704")+\'"\',[["asia",u("\\u4E9E\\u6D32","Asia","\\u30A2\\u30B8\\u30A2","\\uC544\\uC2DC\\uC544")],["world",u("\\u5168\\u7403","World","\\u4E16\\u754C","\\uC138\\uACC4")]],"asia")+Gt(t,"rt-map",u("\\u53F0\\u7063\\u98DB\\u5F80\\u5404\\u57CE\\u5E02\\u7684\\u822A\\u7DDA\\u5730\\u5716","Map of routes from Taiwan","\\u53F0\\u6E7E\\u304B\\u3089\\u5404\\u90FD\\u5E02\\u3078\\u306E\\u8DEF\\u7DDA\\u5730\\u56F3","\\uB300\\uB9CC\\uBC1C \\uB178\\uC120 \\uC9C0\\uB3C4"))+\'<div class="wmleg"><span>\'+u("\\u7DDA\\u8D8A\\u7C97\\u65C5\\u5BA2\\u8D8A\\u591A\\uFF1B\\u984F\\u8272\\u662F\\u8F09\\u5BA2\\u7387\\uFF1A","Thicker line = more passengers. Colour = load factor:","\\u7DDA\\u304C\\u592A\\u3044\\u307B\\u3069\\u65C5\\u5BA2\\u304C\\u591A\\u304F\\u3001\\u8272\\u306F\\u642D\\u4E57\\u7387\\uFF1A","\\uC120\\uC774 \\uAD75\\uC744\\uC218\\uB85D \\uC5EC\\uAC1D\\uC774 \\uB9CE\\uACE0, \\uC0C9\\uC740 \\uD0D1\\uC2B9\\uB960:")+"</span>"+[["#a9d3cf",u("70% \\u4EE5\\u4E0B","under 70%","70%\\u672A\\u6E80","70% \\uBBF8\\uB9CC")],["#76b7b2","70\\u201380%"],["#4b8e89","80\\u201390%"],["#2b5f5b",u("90% \\u4EE5\\u4E0A","90%+","90%\\u4EE5\\u4E0A","90% \\uC774\\uC0C1")]].map(([c,A])=>`<span><i style="background:${c}"></i>${A}</span>`).join("")+\'</div><div class="wminfo" id="rt-info" aria-live="polite"></div>\'+J(\'data-st="o" aria-label="\'+u("\\u6392\\u5E8F","Sort","\\u4E26\\u3079\\u66FF\\u3048","\\uC815\\uB82C")+\'"\',[["pax",u("\\u65C5\\u5BA2\\u6700\\u591A","Most passengers","\\u65C5\\u5BA2\\u304C\\u591A\\u3044\\u9806","\\uC5EC\\uAC1D \\uB9CE\\uC740 \\uC21C")],["hi",u("\\u6700\\u6EFF","Fullest","\\u642D\\u4E57\\u7387\\u304C\\u9AD8\\u3044\\u9806","\\uD0D1\\uC2B9\\uB960 \\uB192\\uC740 \\uC21C")],["lo",u("\\u6700\\u7A7A","Emptiest","\\u642D\\u4E57\\u7387\\u304C\\u4F4E\\u3044\\u9806","\\uD0D1\\uC2B9\\uB960 \\uB0AE\\uC740 \\uC21C")]],"pax")+`<p class="note" id="rt-note"></p><div class="tables"><div><h3>${u("\\u822A\\u9EDE\\uFF08\\u9EDE\\u4E00\\u4E0B\\u770B\\u5404\\u822A\\u7A7A\\u516C\\u53F8\\uFF09","Destinations (tap for airlines)","\\u5C31\\u822A\\u5730\\uFF08\\u30BF\\u30C3\\u30D7\\u3067\\u822A\\u7A7A\\u4F1A\\u793E\\u5225\\uFF09","\\uCDE8\\uD56D\\uC9C0(\\uD0ED\\uD558\\uBA74 \\uD56D\\uACF5\\uC0AC\\uBCC4)")}</h3><table class="rt">${C}<tbody id="rt-routes"></tbody></table><button type="button" class="more" id="rt-more" hidden></button></div><div><h3>${u("\\u822A\\u7A7A\\u516C\\u53F8","Airlines","\\u822A\\u7A7A\\u4F1A\\u793E","\\uD56D\\uACF5\\uC0AC")}</h3><table class="rt">${D}<tbody id="rt-airlines"></tbody></table></div></div><p class="note">${u("\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\uFF0C\\u542B\\u6240\\u6709\\u6A5F\\u5834\\u9032\\u51FA\\uFF08\\u5165\\u5883\\uFF0B\\u51FA\\u5883\\uFF09\\u3002\\u8F09\\u5BA2\\u7387\\uFF1D\\u8F09\\u5BA2\\u4EBA\\u6578\\xF7\\u5EA7\\u4F4D\\u6578\\u3002","Scheduled international and mainland China flights, arrivals plus departures. Load factor = passengers \\xF7 seats.","\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3001\\u5168\\u7A7A\\u6E2F\\u306E\\u5230\\u7740\\uFF0B\\u51FA\\u767A\\u3002\\u642D\\u4E57\\u7387\\uFF1D\\u65C5\\u5BA2\\u6570\\xF7\\u5EA7\\u5E2D\\u6570\\u3002","\\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8, \\uC804\\uCCB4 \\uACF5\\uD56D\\uC758 \\uB3C4\\uCC29+\\uCD9C\\uBC1C. \\uD0D1\\uC2B9\\uB960 = \\uC5EC\\uAC1D \\uC218 \\xF7 \\uC88C\\uC11D \\uC218.")}</p></section>`);let W=q.filter(c=>a[c]&&Object.keys(a[c]).length);S.push(`<section class="box"><h2>${u("\\u5B9A\\u671F\\u822A\\u73ED\\u8F09\\u5BA2\\u7387","Monthly load factor","\\u5B9A\\u671F\\u4FBF\\u306E\\u642D\\u4E57\\u7387","\\uC815\\uAE30\\uD3B8 \\uD0D1\\uC2B9\\uB960")}</h2>`+J(\'data-swap aria-label="\'+u("\\u6A5F\\u5834","Airport","\\u7A7A\\u6E2F","\\uACF5\\uD56D")+\'"\',W.map(c=>[c,c!=="ALL"?ct(c):j]),"ALL")+`<p class="tip">${u("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u6708\\u6578\\u5B57","Hover or tap the chart to see each month","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u6708\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC6D4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")}</p>`+W.map(c=>Yt(a,n,c)).join("")+`<p class="note">${u("\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u3002","Scheduled international and mainland China flights.","\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3002","\\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8.")}</p></section>`);let _=Object.entries(Vt(n[o]||[],"ALL")).sort((c,A)=>A[1]-c[1]).slice(0,3),G=g?`${f(g.pax/g.seats*100)}%`:"",H,B,K;$.EN?(H=`Taiwan Flight Load Factors by Route and Airline, ${d} | Taiwan Data`,B=`How full were flights to and from Taiwan in ${d}? Scheduled international and mainland China flights were ${G} full. Rankings of the busiest, fullest and emptiest routes (${_.map(([c])=>ot(c)).join(", ")}\\u2026) and airlines, by airport, from Civil Aeronautics Administration data.`,K=`<div>Source: Civil Aeronautics Administration (CAA), Ministry of Transportation and Communications, civil aviation statistics (open data). Figures cover scheduled international and mainland China flights. Checked daily; the CAA usually publishes each month\'s figures near the end of the following month.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):$.JA?(H=`\\u53F0\\u6E7E\\u306E\\u822A\\u7A7A\\u4FBF\\u642D\\u4E57\\u7387\\uFF1A${d}\\u306E\\u8DEF\\u7DDA\\u5225\\u30FB\\u822A\\u7A7A\\u4F1A\\u793E\\u5225\\u30E9\\u30F3\\u30AD\\u30F3\\u30B0\\uFF5CTaiwan Data`,B=`\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u306E\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${d}\\u306E\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u5B9A\\u671F\\u4FBF\\u306E\\u642D\\u4E57\\u7387\\u306F ${G}\\u3002\\u4EBA\\u6C17\\u306E\\u5C31\\u822A\\u5730\\uFF08${_.map(([c])=>ot(c)).join("\\u3001")}\\u2026\\uFF09\\u3068\\u822A\\u7A7A\\u4F1A\\u793E\\u306E\\u65C5\\u5BA2\\u6570\\u30FB\\u642D\\u4E57\\u7387\\u30E9\\u30F3\\u30AD\\u30F3\\u30B0\\u3092\\u3001\\u7A7A\\u6E2F\\u5225\\u3001\\u642D\\u4E57\\u7387\\u306E\\u9AD8\\u3044\\u9806\\u30FB\\u4F4E\\u3044\\u9806\\u3067\\u3002`,K=`<div>\\u51FA\\u5178\\uFF1A\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u300C\\u6C11\\u822A\\u904B\\u8F38\\u7D71\\u8A08\\u300D\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u3002\\u6570\\u5024\\u306F\\u56FD\\u969B\\u7DDA\\u30FB\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA\\u306E\\u5B9A\\u671F\\u4FBF\\u3067\\u3059\\u3002\\u6BCE\\u65E5\\u78BA\\u8A8D\\u3057\\u3066\\u304A\\u308A\\u3001\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u306F\\u901A\\u5E38\\u3001\\u7FCC\\u6708\\u672B\\u306B\\u524D\\u6708\\u5206\\u3092\\u767A\\u8868\\u3057\\u307E\\u3059\\u3002</div>\n    <div>${lt.ja.FOOT}</div>`):$.KO?(H=`\\uB300\\uB9CC \\uD56D\\uACF5\\uD3B8 \\uD0D1\\uC2B9\\uB960: ${d} \\uB178\\uC120\\uBCC4\\xB7\\uD56D\\uACF5\\uC0AC\\uBCC4 \\uC21C\\uC704 | Taiwan Data`,B=`\\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D \\uCD5C\\uC2E0 \\uD1B5\\uACC4: ${d} \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8 \\uD0D1\\uC2B9\\uB960\\uC740 ${G}. \\uC778\\uAE30 \\uCDE8\\uD56D\\uC9C0(${_.map(([c])=>ot(c)).join(", ")}\\u2026)\\uC640 \\uD56D\\uACF5\\uC0AC\\uBCC4 \\uC5EC\\uAC1D \\uC218\\xB7\\uD0D1\\uC2B9\\uB960 \\uC21C\\uC704\\uB97C \\uACF5\\uD56D\\uBCC4, \\uD0D1\\uC2B9\\uB960 \\uB192\\uC740 \\uC21C\\xB7\\uB0AE\\uC740 \\uC21C\\uC73C\\uB85C.`,K=`<div>\\uCD9C\\uCC98: \\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D \\u300C\\uBBFC\\uD56D\\uC6B4\\uC218\\uD1B5\\uACC4\\u300D \\uACF5\\uACF5\\uB370\\uC774\\uD130. \\uC218\\uCE58\\uB294 \\uAD6D\\uC81C\\uC120\\xB7\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 \\uC815\\uAE30\\uD3B8\\uC785\\uB2C8\\uB2E4. \\uB9E4\\uC77C \\uD655\\uC778\\uD558\\uBA70, \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D\\uC740 \\uBCF4\\uD1B5 \\uB2E4\\uC74C \\uB2EC \\uB9D0\\uC5D0 \\uC804\\uC6D4\\uBD84\\uC744 \\uBC1C\\uD45C\\uD569\\uB2C8\\uB2E4.</div>\n    <div>${lt.ko.FOOT}</div>`):(H=`\\u53F0\\u7063\\u822A\\u73ED\\u8F09\\u5BA2\\u7387\\uFF1A${d}\\u5404\\u822A\\u7DDA\\u3001\\u822A\\u7A7A\\u516C\\u53F8\\u6392\\u884C\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA`,B=`\\u6C11\\u822A\\u5C40\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${d}\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u8F09\\u5BA2\\u7387 ${G}\\u3002\\u71B1\\u9580\\u822A\\u9EDE\\uFF08${_.map(([c])=>c).join("\\u3001")}\\u2026\\uFF09\\u8207\\u822A\\u7A7A\\u516C\\u53F8\\u7684\\u65C5\\u5BA2\\u3001\\u8F09\\u5BA2\\u7387\\u6392\\u884C\\uFF0C\\u53EF\\u4F9D\\u6A5F\\u5834\\u3001\\u6700\\u6EFF\\u3001\\u6700\\u7A7A\\u67E5\\u770B\\u3002`,K=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u300C\\u6C11\\u822A\\u904B\\u8F38\\u7D71\\u8A08\\u300D\\u958B\\u653E\\u8CC7\\u6599\\u3002\\u6578\\u5B57\\u70BA\\u570B\\u969B\\u53CA\\u5169\\u5CB8\\u5B9A\\u671F\\u822A\\u73ED\\u3002\\u6BCF\\u5929\\u6AA2\\u67E5\\u4E00\\u6B21\\uFF0C\\u6C11\\u822A\\u5C40\\u901A\\u5E38\\u5728\\u6B21\\u6708\\u6708\\u5E95\\u516C\\u5E03\\u4E0A\\u500B\\u6708\\u6578\\u5B57\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`);let Pt=`<div class="wrap">\n  <div class="top">${I}${O}</div>\n  <div class="grid">${S.join("")}</div>\n  <footer>\n    ${K}\n  </footer>\n</div>`;return{title:H,desc:B,url:`${_t}/${Wt[$.LANG]}flights/`,wrap:Pt,json:v,last:o}}function Dt(t,r){let e=r.ALL||{},a=Object.keys(e).length?Object.keys(e):Object.keys(t).filter(p=>p.length===7);if(!a.length)return[];let n=a.reduce((p,o)=>o>p?o:p),s=parseInt(n.slice(0,4),10),l=new Set([n,`${s}-ytd`,String(s-1)]);for(let p of q){let o=Object.keys(r[p]||{}).sort().slice(-24);o.length&&l.add(String(parseInt(o[0].slice(0,4),10)-1))}return[...l]}(async function(){try{let t=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?flights\\/$/);if(!t)return;let r={en:"en",jp:"ja",kr:"ko"}[t[1]]||"zh",e=document.getElementById("rt-data"),a=document.querySelector(".wrap");if(!e||!a)return;let n=x=>fetch("/data/"+x,{cache:"no-cache"}).then(b=>b.ok&&!(b.headers.get("content-type")||"").includes("html")?b.text():null).catch(()=>null),s="flights/",[l,p,o,i]=await Promise.all(["segments.csv","airports.csv","loadfactor.csv","routes/ytd.json"].map(x=>n(s+x)));if(!l||!o)return;let h={"segments.csv":l,"airports.csv":p,"loadfactor.csv":o,"ytd.json":i,routes:{}},d=ut(h),m=Dt(d.seg,d.lf),g=await Promise.all(m.map(x=>n(s+"routes/"+x+".csv")));m.forEach((x,b)=>{g[b]&&(h.routes[x]=g[b])}),Ot(r);let T=ut(h),I=await n("world-map.json");if(!I)return;let k=jt(Nt(I),T);if(k.json===e.textContent)return;let O=document.createElement("div");O.innerHTML=k.wrap;let S=O.firstElementChild;if(!S)return;a.replaceWith(S),e.textContent=k.json,document.title=k.title;for(let[x,b]of[[\'meta[name="description"]\',k.desc],[\'meta[property="og:description"]\',k.desc],[\'meta[property="og:title"]\',k.title]]){let y=document.querySelector(x);y&&y.setAttribute("content",b)}for(let x of[vt,mt]){let b=document.createElement("script");b.textContent=x.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(b)}}catch(t){console.log("\\u822A\\u73ED\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",t)}})();})();\n';

// build/client_travel.txt
var client_travel_default = '(()=>{var _={W:420,H:280,L:50,R:14,T:12,B:26,MON:["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],PREFIX:{zh:"",en:"en/",ja:"jp/",ko:"kr/"},COUNTIES:[["\\u81FA\\u5317\\u5E02","taipei"],["\\u65B0\\u5317\\u5E02","new-taipei"],["\\u6843\\u5712\\u5E02","taoyuan"],["\\u81FA\\u4E2D\\u5E02","taichung"],["\\u81FA\\u5357\\u5E02","tainan"],["\\u9AD8\\u96C4\\u5E02","kaohsiung"],["\\u57FA\\u9686\\u5E02","keelung"],["\\u65B0\\u7AF9\\u5E02","hsinchu-city"],["\\u65B0\\u7AF9\\u7E23","hsinchu-county"],["\\u82D7\\u6817\\u7E23","miaoli"],["\\u5F70\\u5316\\u7E23","changhua"],["\\u5357\\u6295\\u7E23","nantou"],["\\u96F2\\u6797\\u7E23","yunlin"],["\\u5609\\u7FA9\\u5E02","chiayi-city"],["\\u5609\\u7FA9\\u7E23","chiayi-county"],["\\u5C4F\\u6771\\u7E23","pingtung"],["\\u5B9C\\u862D\\u7E23","yilan"],["\\u82B1\\u84EE\\u7E23","hualien"],["\\u81FA\\u6771\\u7E23","taitung"],["\\u6F8E\\u6E56\\u7E23","penghu"],["\\u91D1\\u9580\\u7E23","kinmen"],["\\u9023\\u6C5F\\u7E23","lienchiang"]],JS:`<script>\n(function () {\n  // \\u5716\\u8868\\uFF1A\\u6ED1\\u904E\\uFF0F\\u9EDE\\u9577\\u689D\\u6216\\u9EDE\\uFF0C\\u5728\\u5716\\u4E0A\\u65B9\\u986F\\u793A\\u90A3\\u4E00\\u671F\\u7684\\u6578\\u5B57\\uFF08\\u6BCF\\u500B .hit \\u5E36 data-tip\\uFF09\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.previousElementSibling, def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n\n  // \\u63DB\\u7E23\\u5E02\\u7684\\u683C\\u5B50\n  var pb = document.getElementById("pickbtn"), pp = document.getElementById("pickpanel");\n  function setPick(open) { pp.hidden = !open; pb.setAttribute("aria-expanded", open); }\n  pb.addEventListener("click", function (ev) { ev.stopPropagation(); setPick(pp.hidden); });\n  document.addEventListener("click", function (ev) { if (!pp.hidden && !pp.contains(ev.target)) setPick(false); });\n  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") setPick(false); });\n\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];\n  var D = JSON.parse(document.getElementById("bd-data").textContent);\n  var cur = D.m.length - 1, key = "b";\n  function f(x) { return x.toLocaleString("en-US"); }\n  function lab(ym) { return EN ? MON[ym.slice(5) - 1] + " " + (+ym.slice(0, 4)) : JA ? (+ym.slice(0, 4)) + "\\u5E74" + (+ym.slice(5)) + "\\u6708" : KO ? (+ym.slice(0, 4)) + "\\uB144 " + (+ym.slice(5)) + "\\uC6D4" : (+ym.slice(0, 4)) + " \\u5E74 " + (+ym.slice(5)) + " \\u6708"; }\n  function B(a) { return a[0] + a[1]; }\n  function Dd(a) { return a[2] + a[3]; }\n  function sgn(v) { return v === 0 ? "0" : (v < 0 ? "\\u2212" : "+") + f(Math.abs(v)); }\n  function pct(v, p) { if (!p) return ""; var d = (v - p) / p * 100; return (d > 0 ? "\\u25B2 " : d < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(d).toFixed(1) + "%"; }\n\n  // \\u55AE\\u6708\\uFF1A\\u9078\\u904E\\u53BB 36 \\u500B\\u6708\n  var box = document.getElementById("mbox");\n  function setMonth(i) {\n    cur = i;\n    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;\n    if (a) {\n      [["birth", 0, B], ["death", 2, Dd]].forEach(function (x) {\n        var el = box.querySelector(".j-" + x[0]);\n        el.querySelector(".j-v").textContent = f(x[2](a));\n        el.querySelector(".j-m").textContent = f(a[x[1]]);\n        el.querySelector(".j-f").textContent = f(a[x[1] + 1]);\n        var y = p ? pct(x[2](a), x[2](p)) : "";\n        el.querySelector(".j-yoy").textContent = y;\n        el.querySelector(".yoy").hidden = !y;\n      });\n      var ni = box.querySelector(".j-ni");\n      ni.querySelector(".j-v").textContent = sgn(B(a) - Dd(a));\n      ni.querySelector(".j-yoy").textContent = p ? sgn(B(p) - Dd(p)) : "";\n      ni.querySelector(".yoy").hidden = !p;\n    }\n    document.querySelector(".j-mapmonth").textContent = lab(D.m[i]);\n    paint();\n  }\n  document.getElementById("mpick").addEventListener("change", function () { setMonth(D.m.indexOf(this.value)); });\n\n  // \\u5404\\u7E23\\u5E02\\u5730\\u5716\\uFF1A\\u5404\\u7E23\\u5E02\\u4EBA\\u53E3\\u5DEE\\u5F88\\u591A\\uFF0C\\u6240\\u4EE5\\u770B\\u300C\\u6BCF\\u5343\\u4EBA\\u300D\\u6BD4\\u7387\\uFF08\\u8FD1 12 \\u500B\\u6708\\u5408\\u8A08 \\xF7 \\u4EBA\\u53E3 \\xD7 1000\\uFF0C\\u5C31\\u662F\\u4E00\\u5E74\\u7684\\u7C97\\u51FA\\u751F\\u7387\\uFF0F\\u7C97\\u6B7B\\u4EA1\\u7387\\uFF09\n  // \\u984F\\u8272\\uFF1A\\u6700\\u4F4E\\u5230\\u6700\\u9AD8\\u5E73\\u5747\\u5207 5 \\u7D1A\\uFF0C\\u6578\\u5B57\\u53D6\\u5230 0.5\\uFF0C\\u5716\\u4F8B\\u4E00\\u770B\\u5C31\\u61C2\n  // \\u984F\\u8272\\u90FD\\u5F9E\\u7DB2\\u7AD9\\u7684 10 Tableau \\u8ABF\\u51FA\\u4F86\\uFF08Shane 2026-11-03 \\u9078 A\\uFF09\\uFF1A\\u51FA\\u751F \\u9EC3 f1ce63 \\u2192 \\u6A58 f28e2b \\u2192 \\u7D05 e15759 \\u2192 \\u52A0\\u6DF1\\uFF1B\n  // \\u6B7B\\u4EA1 \\u6DFA\\u9752 \\u2192 \\u9752\\u7DA0 76b7b2 \\u2192 \\u6DF1\\u9752 499894 \\u2192 \\u85CD 4e79a7 \\u2192 \\u52A0\\u6DF1\\u3002\\u6DFA\\u5230\\u6DF1\\uFF1Bp\\uFF1A\\u81EA\\u7136\\u589E\\u52A0\\u7387 0 \\u4EE5\\u4E0A\n  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };\n  function ink(h) {  // \\u96E2\\u5CF6\\u65B9\\u584A\\u4E0A\\u7684\\u5B57\\uFF1A\\u5E95\\u8272\\u4EAE\\u7528\\u6DF1\\u5B57\\uFF0C\\u5E95\\u8272\\u6697\\u7528\\u767D\\u5B57\n    var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);\n    return y > 150 ? "#1d2125" : "#ffffff";\n  }\n  var shapes = document.querySelectorAll(".tmap [data-c]"), tip = document.getElementById("maptip"), leg = document.getElementById("mapleg");\n  var tipDef = tip.textContent, picked = null;\n  function sum12(c, g) {  // \\u5230\\u6240\\u9078\\u6708\\u4EFD\\u70BA\\u6B62 12 \\u500B\\u6708\\u7684\\u5408\\u8A08\\uFF1B\\u4E0D\\u8DB3 12 \\u500B\\u6708\\u5C31\\u6309\\u6BD4\\u4F8B\\u653E\\u5927\n    var t = 0, k = 0;\n    for (var i = Math.max(0, cur - 11); i <= cur; i++) { var a = D.c[c] && D.c[c][i]; if (a) { t += g(a); k++; } }\n    return k ? t * 12 / k : null;\n  }\n  function rates(c) {\n    var p = D.p[c] && D.p[c][cur], b = sum12(c, B), d = sum12(c, Dd);\n    if (!p || b === null) return null;\n    return { b: b / p * 1000, d: d / p * 1000, g: (b - d) / p * 1000 };\n  }\n  function val(c) { var r = rates(c); return r ? r[key] : null; }\n  function r1(x) { return x.toFixed(1); }\n  function paint() {\n    var vals = [];\n    shapes.forEach(function (s) { var v = val(s.getAttribute("data-c")); if (v !== null) vals.push(v); });\n    var lo = Math.floor(Math.min.apply(null, vals) * 2) / 2, hi = Math.ceil(Math.max.apply(null, vals) * 2) / 2;\n    var ramp, edges, colorOf;\n    if (key === "g") {  // \\u81EA\\u7136\\u589E\\u52A0\\u7387\\uFF1A\\u8CA0\\u7684\\uFF08\\u6B7B\\u4EA1\\u6BD4\\u51FA\\u751F\\u591A\\uFF09\\u7528\\u6B7B\\u4EA1\\u7684\\u984F\\u8272\\u5206 4 \\u7D1A\\uFF0C\\u6B63\\u7684\\u7528\\u51FA\\u751F\\u7684\\u984F\\u8272\n      var neg = Math.min(lo, -0.5), st = Math.ceil(-neg / 4 * 2) / 2;\n      var O = RAMP.d.slice(0, 4);  // \\u6DFA\\u5230\\u6DF1\\uFF1A\\u8D8A\\u8CA0\\u8D8A\\u6DF1\n      colorOf = function (v) { return v >= 0 ? RAMP.p : O[Math.min(3, Math.floor(-v / st))]; };\n    } else {\n      var step = Math.max(0.5, Math.ceil((hi - lo) / 5 * 2) / 2);\n      ramp = RAMP[key];\n      edges = [0, 1, 2, 3, 4, 5].map(function (k) { return lo + k * step; });\n      colorOf = function (v) { return ramp[Math.min(4, Math.floor((v - lo) / step))]; };\n    }\n    shapes.forEach(function (s) {\n      var v = val(s.getAttribute("data-c")), c = v === null ? "" : colorOf(v);\n      s.style.fill = c;\n      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? ink(c) : "";\n    });\n    function sg(v) { return (v < 0 ? "\\u2212" : "") + r1(Math.abs(v)); }\n    var html = "";\n    if (key === "g") {\n      for (var k = 3; k >= 0; k--) html += \'<span><i style="background:\' + colorOf(-(k + 0.5) * st) + \'"></i>\' + sg(-(k + 1) * st) + "\\uFF5E" + sg(-k * st) + "</span>";\n      html += \'<span><i style="background:\' + RAMP.p + \'"></i>\' + (EN ? "0 or more" : JA ? "0\\u4EE5\\u4E0A" : KO ? "0 \\uC774\\uC0C1" : "0 \\u4EE5\\u4E0A") + "</span>";\n    } else {\n      html = ramp.map(function (c, k) { return \'<span><i style="background:\' + c + \'"></i>\' + r1(edges[k]) + "\\uFF5E" + r1(edges[k + 1]) + "</span>"; }).join("");\n    }\n    leg.innerHTML = html + \'<span class="u">\' + (EN ? "per 1,000 people, last 12 months" : JA ? "\\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\u30FB\\u76F4\\u8FD112\\u304B\\u6708" : KO ? "\\uC778\\uAD6C 1,000\\uBA85\\uB2F9\\xB7\\uCD5C\\uADFC 12\\uAC1C\\uC6D4" : "\\u6BCF\\u5343\\u4EBA\\u30FB\\u8FD1 12 \\u500B\\u6708") + "</span>";\n    if (picked) show(picked);\n  }\n  function show(s) {\n    var c = s.getAttribute("data-c"), nm = s.getAttribute("data-n") || c, a = D.c[c] && D.c[c][cur];\n    if (!a) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var r = rates(c), u = s.getAttribute("data-u");\n    if (!r) { tip.textContent = nm + (EN ? ": no data" : JA ? "\\uFF1A\\u30C7\\u30FC\\u30BF\\u306A\\u3057" : KO ? ": \\uB370\\uC774\\uD130 \\uC5C6\\uC74C" : "\\uFF1A\\u6C92\\u6709\\u8CC7\\u6599"); return; }\n    var g = (r.g < 0 ? "\\u2212" : "+") + r1(Math.abs(r.g));\n    tip.innerHTML = EN\n      ? "<b>" + nm + "</b> per 1,000 people, last 12 months: " + r1(r.b) + " births, " + r1(r.d) + " deaths (" + g + ")  <a href=\'" + u + "\'>Open " + nm + " \\u203A</a>"\n      : JA ? "<b>" + nm + "</b> \\u4EBA\\u53E3\\u5343\\u4EBA\\u3042\\u305F\\u308A\\uFF08\\u76F4\\u8FD112\\u304B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>" + nm + "\\u306E\\u30DA\\u30FC\\u30B8\\u3078 \\u203A</a>"\n      : KO ? "<b>" + nm + "</b> \\uC778\\uAD6C 1,000\\uBA85\\uB2F9(\\uCD5C\\uADFC 12\\uAC1C\\uC6D4): \\uCD9C\\uC0DD " + r1(r.b) + ", \\uC0AC\\uB9DD " + r1(r.d) + " (" + g + ")  <a href=\'" + u + "\'>" + nm + " \\uD398\\uC774\\uC9C0 \\u203A</a>"\n      : "<b>" + nm + "</b> \\u6BCF\\u5343\\u4EBA\\uFF08\\u8FD1 12 \\u500B\\u6708\\uFF09\\uFF1A\\u51FA\\u751F " + r1(r.b) + "\\u3001\\u6B7B\\u4EA1 " + r1(r.d) + "\\uFF08" + g + "\\uFF09\\u3000<a href=\'" + u + "\'>\\u770B" + nm + " \\u203A</a>";\n  }\n  shapes.forEach(function (s) {\n    s.addEventListener("mouseenter", function () { show(s); });\n    s.addEventListener("mouseleave", function () { if (picked) show(picked); else tip.textContent = tipDef; });\n    s.addEventListener("click", function () {\n      if (picked === s) { location.href = s.getAttribute("data-u"); return; }\n      if (picked) picked.classList.remove("on");\n      picked = s; s.classList.add("on"); show(s);\n    });\n    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });\n    s.addEventListener("focus", function () { show(s); });\n  });\n  document.querySelectorAll(".seg button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      key = b.getAttribute("data-k");\n      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      paint();\n    });\n  });\n  paint();\n})();\n<\\/script>`,ISLANDS:[["\\u9023\\u6C5F\\u7E23",24],["\\u91D1\\u9580\\u7E23",134],["\\u6F8E\\u6E56\\u7E23",244]],REGIONS:[["\\u5317\\u90E8",["\\u81FA\\u5317\\u5E02","\\u65B0\\u5317\\u5E02","\\u57FA\\u9686\\u5E02","\\u6843\\u5712\\u5E02","\\u65B0\\u7AF9\\u5E02","\\u65B0\\u7AF9\\u7E23","\\u5B9C\\u862D\\u7E23"]],["\\u4E2D\\u90E8",["\\u82D7\\u6817\\u7E23","\\u81FA\\u4E2D\\u5E02","\\u5F70\\u5316\\u7E23","\\u5357\\u6295\\u7E23","\\u96F2\\u6797\\u7E23"]],["\\u5357\\u90E8",["\\u5609\\u7FA9\\u5E02","\\u5609\\u7FA9\\u7E23","\\u81FA\\u5357\\u5E02","\\u9AD8\\u96C4\\u5E02","\\u5C4F\\u6771\\u7E23"]],["\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6",["\\u82B1\\u84EE\\u7E23","\\u81FA\\u6771\\u7E23","\\u6F8E\\u6E56\\u7E23","\\u91D1\\u9580\\u7E23","\\u9023\\u6C5F\\u7E23"]]],REGIONS_EN:{\\u5317\\u90E8:"North",\\u4E2D\\u90E8:"Central",\\u5357\\u90E8:"South","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"East and islands"},REGIONS_KO:{\\u5317\\u90E8:"\\uBD81\\uBD80",\\u4E2D\\u90E8:"\\uC911\\uBD80",\\u5357\\u90E8:"\\uB0A8\\uBD80","\\u6771\\u90E8\\u30FB\\u96E2\\u5CF6":"\\uB3D9\\uBD80\\xB7\\uC12C \\uC9C0\\uC5ED"}},ct={FOOT:"\\u672C\\u30B5\\u30A4\\u30C8\\u306F\\u500B\\u4EBA\\u304C\\u904B\\u55B6\\u3059\\u308B\\u975E\\u516C\\u5F0F\\u30B5\\u30A4\\u30C8\\u3067\\u3001\\u653F\\u5E9C\\u3068\\u306F\\u95A2\\u4FC2\\u3042\\u308A\\u307E\\u305B\\u3093\\u3002\\u6570\\u5024\\u306F\\u3059\\u3079\\u3066\\u653F\\u5E9C\\u306E\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\u306B\\u3088\\u308B\\u3082\\u306E\\u3067\\u3059\\u3002",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\u57FA\\u9686\\u5E02",\\u81FA\\u5317\\u5E02:"\\u53F0\\u5317\\u5E02",\\u65B0\\u5317\\u5E02:"\\u65B0\\u5317\\u5E02",\\u6843\\u5712\\u5E02:"\\u6843\\u5712\\u5E02",\\u65B0\\u7AF9\\u5E02:"\\u65B0\\u7AF9\\u5E02",\\u65B0\\u7AF9\\u7E23:"\\u65B0\\u7AF9\\u770C",\\u82D7\\u6817\\u7E23:"\\u82D7\\u6817\\u770C",\\u81FA\\u4E2D\\u5E02:"\\u53F0\\u4E2D\\u5E02",\\u5F70\\u5316\\u7E23:"\\u5F70\\u5316\\u770C",\\u5357\\u6295\\u7E23:"\\u5357\\u6295\\u770C",\\u96F2\\u6797\\u7E23:"\\u96F2\\u6797\\u770C",\\u5609\\u7FA9\\u5E02:"\\u5609\\u7FA9\\u5E02",\\u5609\\u7FA9\\u7E23:"\\u5609\\u7FA9\\u770C",\\u81FA\\u5357\\u5E02:"\\u53F0\\u5357\\u5E02",\\u9AD8\\u96C4\\u5E02:"\\u9AD8\\u96C4\\u5E02",\\u5C4F\\u6771\\u7E23:"\\u5C4F\\u6771\\u770C",\\u5B9C\\u862D\\u7E23:"\\u5B9C\\u862D\\u770C",\\u82B1\\u84EE\\u7E23:"\\u82B1\\u84EE\\u770C",\\u81FA\\u6771\\u7E23:"\\u53F0\\u6771\\u770C",\\u6F8E\\u6E56\\u7E23:"\\u6F8E\\u6E56\\u770C",\\u91D1\\u9580\\u7E23:"\\u91D1\\u9580\\u770C",\\u9023\\u6C5F\\u7E23:"\\u9023\\u6C5F\\u770C"}},dt={FOOT:"\\uC774 \\uC0AC\\uC774\\uD2B8\\uB294 \\uAC1C\\uC778\\uC774 \\uC6B4\\uC601\\uD558\\uB294 \\uBE44\\uACF5\\uC2DD \\uC0AC\\uC774\\uD2B8\\uB85C, \\uC815\\uBD80\\uC640 \\uAD00\\uACC4\\uAC00 \\uC5C6\\uC2B5\\uB2C8\\uB2E4. \\uBAA8\\uB4E0 \\uC218\\uCE58\\uB294 \\uC815\\uBD80 \\uACF5\\uACF5\\uB370\\uC774\\uD130\\uC5D0\\uC11C \\uAC00\\uC838\\uC654\\uC2B5\\uB2C8\\uB2E4.",COUNTIES:{\\u57FA\\u9686\\u5E02:"\\uC9C0\\uB8FD\\uC2DC",\\u81FA\\u5317\\u5E02:"\\uD0C0\\uC774\\uBCA0\\uC774\\uC2DC",\\u65B0\\u5317\\u5E02:"\\uC2E0\\uBCA0\\uC774\\uC2DC",\\u6843\\u5712\\u5E02:"\\uD0C0\\uC624\\uC704\\uC548\\uC2DC",\\u65B0\\u7AF9\\u5E02:"\\uC2E0\\uC8FC\\uC2DC",\\u65B0\\u7AF9\\u7E23:"\\uC2E0\\uC8FC\\uD604",\\u82D7\\u6817\\u7E23:"\\uBA00\\uC624\\uB9AC\\uD604",\\u81FA\\u4E2D\\u5E02:"\\uD0C0\\uC774\\uC911\\uC2DC",\\u5F70\\u5316\\u7E23:"\\uC7A5\\uD654\\uD604",\\u5357\\u6295\\u7E23:"\\uB09C\\uD130\\uC6B0\\uD604",\\u96F2\\u6797\\u7E23:"\\uC708\\uB9B0\\uD604",\\u5609\\u7FA9\\u5E02:"\\uC790\\uC774\\uC2DC",\\u5609\\u7FA9\\u7E23:"\\uC790\\uC774\\uD604",\\u81FA\\u5357\\u5E02:"\\uD0C0\\uC774\\uB09C\\uC2DC",\\u9AD8\\u96C4\\u5E02:"\\uAC00\\uC624\\uC29D\\uC2DC",\\u5C4F\\u6771\\u7E23:"\\uD551\\uB465\\uD604",\\u5B9C\\u862D\\u7E23:"\\uC774\\uB780\\uD604",\\u82B1\\u84EE\\u7E23:"\\uD654\\uB844\\uD604",\\u81FA\\u6771\\u7E23:"\\uD0C0\\uC774\\uB465\\uD604",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4\\uD604",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C\\uD604",\\u9023\\u6C5F\\u7E23:"\\uB844\\uC7A5\\uD604(\\uB9C8\\uCB48)"},ISLAND_SHORT:{\\u9023\\u6C5F\\u7E23:"\\uB9C8\\uCB48",\\u91D1\\u9580\\u7E23:"\\uC9C4\\uBA3C",\\u6F8E\\u6E56\\u7E23:"\\uD391\\uD6C4"}};var _t=["ALL","TPE","KHH","TSA","RMQ"];var Yt=`<script>\n(function () {\n  var LG = document.documentElement.lang, EN = LG === "en", JA = LG === "ja", KO = LG === "ko";\n  function L(zh, en, ja, ko) { return EN ? en : JA ? ja : KO ? ko : zh; }\n  function f(x) { return x.toLocaleString("en-US"); }\n  document.querySelectorAll("svg.bd").forEach(function (svg) {\n    var tip = svg.closest(".box").querySelector(".tip"), def = tip.textContent;\n    svg.querySelectorAll(".hit").forEach(function (h) {\n      function on() { tip.textContent = h.getAttribute("data-tip"); }\n      h.addEventListener("mouseenter", on); h.addEventListener("focus", on); h.addEventListener("click", on);\n      h.addEventListener("mouseleave", function () { tip.textContent = def; });\n    });\n  });\n  var D = JSON.parse(document.getElementById("tv-data").textContent);\n  function bars(el, cur, prev, names) {\n    var rows = Object.keys(cur).map(function (k) { return [k, cur[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, +el.getAttribute("data-n"));\n    var top = rows.length ? rows[0][1] : 1;\n    el.innerHTML = rows.map(function (r) {\n      var p = prev && prev[r[0]], d = "", c = "";\n      if (p) { var x = (r[1] - p) / p * 100; d = (x > 0 ? "\\u25B2 " : x < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(x).toFixed(1) + "%"; c = x > 0 ? "up" : x < 0 ? "down" : ""; }\n      return \'<li><span class="nm">\' + (names[r[0]] || r[0]) + \'</span><span class="track"><span class="fill" style="width:\' + (r[1] / top * 100).toFixed(1) +\n        \'%"></span></span><span class="val">\' + f(r[1]) + \'<small class="\' + c + \'">\' + d + "</small></span></li>";\n    }).join("");\n  }\n  var sel = document.getElementById("ypick");\n  function show() {\n    var y = sel.value;\n    document.querySelectorAll("[data-set]").forEach(function (el) {\n      var k = el.getAttribute("data-set"); bars(el, D[k][y] || {}, D[k][y - 1], D.names);\n    });\n    document.querySelectorAll(".j-year").forEach(function (el) { el.textContent = y; });\n  }\n  var mp = document.getElementById("mpick");\n  if (mp) mp.addEventListener("change", function () {\n    document.querySelectorAll("[data-mpane]").forEach(function (p) { p.hidden = p.getAttribute("data-mpane") !== mp.value; });\n  });\n  sel.addEventListener("change", function () { show(); setYear(+sel.value); });\n\n  // \\u4E16\\u754C\\u5730\\u5716\\uFF1A\\u5404\\u570B\\u4F9D\\u4EBA\\u6578\\u4E0A\\u8272\\uFF0C\\u5E74\\u4EFD\\u53EF\\u4EE5\\u64AD\\u653E\n  var svg = document.getElementById("tm-map"), ov = svg.querySelector(".ov"), info = document.getElementById("tm-info");\n  var slider = document.getElementById("tm-slider"), playB = document.getElementById("tm-play"), yl = document.getElementById("tm-year");\n  var BINS = [1e6, 3e5, 1e5, 3e4, 1e4, 1];\n  var PAL = { "in": ["#1f3f66", "#2f5b8f", "#4e79a7", "#7fa3c8", "#aec7e0", "#d6e3f0"], out: ["#7a3a07", "#b0560f", "#e0761c", "#f28e2b", "#f7b778", "#fbdcbc"] };  // \\u6DFA\\u8272\\u5730\\u5716\\uFF1A\\u4EBA\\u8D8A\\u591A\\u8D8A\\u6DF1\\uFF1B\\u4F86\\u53F0\\u85CD\\u3001\\u51FA\\u570B\\u6A58\n  var M = { dir: "in", year: +slider.value, sel: null, timer: null };\n  var paths = {}; svg.querySelectorAll(".land .c").forEach(function (p) { paths[p.getAttribute("data-id")] = p; });\n  function color(v) { for (var i = 0; i < BINS.length; i++) if (v >= BINS[i]) return PAL[M.dir][i]; return null; }\n  function pc(now, before) {\n    if (!before) return "";\n    var x = (now - before) / before * 100;\n    return \'<b class="\' + (x > 0 ? "up" : x < 0 ? "down" : "") + \'">\' + (x > 0 ? "\\u25B2 " : x < 0 ? "\\u25BC " : "\\u25B6 ") + Math.abs(x).toFixed(1) + "%</b>";\n  }\n  function paint() {\n    var cur = D[M.dir][M.year] || {}, u = WM.unit(svg);\n    slider.style.accentColor = "var(--" + M.dir + ")";\n    document.querySelectorAll(".tm-sw").forEach(function (e) { e.style.background = PAL[M.dir][+e.getAttribute("data-i")]; });\n    Object.keys(paths).forEach(function (k) { var p = paths[k]; p.style.fill = ""; p.classList.remove("has", "on"); p.removeAttribute("data-p"); });\n    ov.innerHTML = "";\n    Object.keys(cur).forEach(function (pl) {\n      var c = color(cur[pl]), iso = D.iso[pl], dot = D.dot[pl];\n      if (!c) return;\n      if (iso && paths[iso]) {\n        var p = paths[iso]; p.style.fill = c; p.classList.add("has"); p.setAttribute("data-p", pl);\n        if (pl === M.sel) p.classList.add("on");\n      }\n      if (dot) {\n        var e = WM.el("circle", { cx: dot[0], cy: dot[1], r: 6 * u, fill: c, "class": "tm-dot" + (pl === M.sel ? " on" : ""), "data-p": pl });\n        var t = WM.el("title", {}); t.textContent = (D.names[pl] || pl) + " " + f(cur[pl]); e.appendChild(t);\n        ov.appendChild(e);\n      }\n    });\n    var tot = D.tot[M.year] ? D.tot[M.year][M.dir === "in" ? 0 : 1] : 0;\n    yl.innerHTML = M.year + (tot ? "<small>" + (M.dir === "in" ? L("\\u4F86\\u53F0 ", "Visitors ", "\\u8A2A\\u53F0 ", "\\uBC29\\uBB38 ") : L("\\u51FA\\u570B ", "Trips abroad ", "\\u51FA\\u56FD ", "\\uCD9C\\uAD6D ")) + f(tot) + "</small>" : "");\n    profile();\n  }\n  function spark(pl) {\n    var ys = D.years, W = 500, H = 90, vals = ys.map(function (y) { return (D[M.dir][y] || {})[pl] || 0; });\n    var mx = Math.max.apply(null, vals) || 1, pts = vals.map(function (v, i) { return (i / (ys.length - 1) * W).toFixed(1) + "," + (H - 14 - v / mx * (H - 22)).toFixed(1); });\n    var i = ys.indexOf(M.year), cx = i / (ys.length - 1) * W, cy = H - 14 - vals[i] / mx * (H - 22);\n    return \'<svg viewBox="-6 0 \' + (W + 12) + " " + H + \'"><polyline class="ln \' + M.dir + \'" points="\' + pts.join(" ") + \'"/>\' +\n      \'<circle cx="\' + cx.toFixed(1) + \'" cy="\' + cy.toFixed(1) + \'" r="4" fill="var(--\' + M.dir + \')"/>\' +\n      \'<text class="ax" x="0" y="\' + (H - 1) + \'">\' + ys[0] + \'</text><text class="ax" x="\' + W + \'" y="\' + (H - 1) + \'" text-anchor="end">\' + ys[ys.length - 1] + "</text></svg>";\n  }\n  function profile() {\n    var cur = D[M.dir][M.year] || {};\n    if (!M.sel || !cur[M.sel]) {\n      info.innerHTML = \'<span class="muted">\' + L("\\u9EDE\\u570B\\u5BB6\\u770B\\u5B83\\u6B77\\u5E74\\u7684\\u4EBA\\u6578\\u3002", "Tap a country to see its numbers over the years.", "\\u56FD\\u3092\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u305D\\u306E\\u56FD\\u306E\\u5E74\\u3054\\u3068\\u306E\\u4EBA\\u6570\\u3092\\u8868\\u793A\\u3057\\u307E\\u3059\\u3002", "\\uAD6D\\uAC00\\uB97C \\uD0ED\\uD558\\uBA74 \\uC5F0\\uB3C4\\uBCC4 \\uC778\\uC6D0\\uC744 \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4.") + "</span>";\n      return;\n    }\n    var v = cur[M.sel], prev = (D[M.dir][M.year - 1] || {})[M.sel], pre = (D[M.dir][2019] || {})[M.sel];\n    var rank = Object.keys(cur).filter(function (k) { return cur[k] > v; }).length + 1;\n    var h = "<div><h3>" + (D.names[M.sel] || M.sel) + "</h3><div>" + M.year + L(" \\u5E74", ": ", "\\u5E74 ", "\\uB144 ") + (M.dir === "in" ? L("\\u4F86\\u53F0 ", "visitors to Taiwan ", "\\u8A2A\\u53F0 ", "\\uB300\\uB9CC \\uBC29\\uBB38 ") : L("\\u570B\\u4EBA\\u524D\\u5F80 ", "Taiwanese arrivals ", "\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A ", "\\uB300\\uB9CC\\uC778 \\uBC29\\uBB38 ")) +\n      "<b>" + f(v) + "</b>" + L(" \\u4EBA\\u6B21", "", " \\u4EBA", "\\uBA85") + L("\\u30FB\\u7B2C ", " \\xB7 rank ", "\\u30FB", " \\xB7 ") + rank + L(" \\u540D", "", " \\u4F4D", "\\uC704") + "</div><div class=\'muted\'>" +\n      (prev ? L("\\u6BD4\\u524D\\u4E00\\u5E74 ", "vs previous year ", "\\u524D\\u5E74\\u6BD4 ", "\\uC804\\uB144 \\uB300\\uBE44 ") + pc(v, prev) : "") + (pre && M.year > 2019 ? L("\\u30FB", " \\xB7 ", "\\u30FB", " \\xB7 ") + L("2019 \\u5E74\\u7684 ", "", "2019\\u5E74\\u306E ", "2019\\uB144 \\uB300\\uBE44 ") + "<b>" + (v / pre * 100).toFixed(0) + "%</b>" + L("", " of 2019", "", "") : "") +\n      "</div></div>" + spark(M.sel);\n    info.innerHTML = \'<div class="tm-prof">\' + h + "</div>";\n  }\n  function setYear(y) { M.year = y; slider.value = y; if (+sel.value !== y && sel.querySelector(\'option[value="\' + y + \'"]\')) { sel.value = y; show(); } paint(); }\n  slider.addEventListener("input", function () { stop(); setYear(+slider.value); });\n  function stop() { if (M.timer) { clearInterval(M.timer); M.timer = null; } playB.textContent = L("\\u25B6 \\u64AD\\u653E", "\\u25B6 Play", "\\u25B6 \\u518D\\u751F", "\\u25B6 \\uC7AC\\uC0DD"); }\n  playB.addEventListener("click", function () {\n    if (M.timer) { stop(); return; }\n    if (M.year >= +slider.max) setYear(+slider.min);\n    playB.textContent = L("\\u275A\\u275A \\u66AB\\u505C", "\\u275A\\u275A Pause", "\\u275A\\u275A \\u4E00\\u6642\\u505C\\u6B62", "\\u275A\\u275A \\uC77C\\uC2DC\\uC815\\uC9C0");\n    M.timer = setInterval(function () { if (M.year >= +slider.max) { stop(); return; } setYear(M.year + 1); }, 800);\n  });\n  svg.addEventListener("click", function (ev) {\n    var t = ev.target.closest("[data-p]"); M.sel = t && t.getAttribute("data-p") !== M.sel ? t.getAttribute("data-p") : null; paint();\n  });\n  document.querySelectorAll("[data-tmdir] button").forEach(function (b) {\n    b.addEventListener("click", function () {\n      b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n      M.dir = b.getAttribute("data-k"); M.sel = null; paint();\n    });\n  });\n  svg.addEventListener("wmview", paint);\n  WM.init(svg);\n  show();\n})();\n<\\/script>`,Gt=`<script>\n// \\u4E16\\u754C\\u5730\\u5716\\u5171\\u7528\\uFF1A\\u4E9E\\u6D32\\uFF0F\\u5168\\u7403\\u5207\\u63DB\\uFF0C\\u4EE5\\u53CA\\u300C\\u4E00\\u500B\\u87A2\\u5E55\\u50CF\\u7D20\\u7B49\\u65BC\\u5E7E\\u500B SVG \\u55AE\\u4F4D\\u300D\\uFF08\\u756B\\u7DDA\\u3001\\u5B57\\u7528\\uFF09\nwindow.WM = {\n  view: function (svg, v) {\n    svg.setAttribute("viewBox", svg.getAttribute("data-" + v));\n    svg.classList.toggle("world", v === "world");\n    svg.dispatchEvent(new Event("wmview"));\n  },\n  unit: function (svg) {\n    var vb = svg.viewBox.baseVal, r = svg.getBoundingClientRect();\n    return Math.max(vb.width / (r.width || 1), vb.height / (r.height || 1));\n  },\n  el: function (tag, attrs) {\n    var e = document.createElementNS("http://www.w3.org/2000/svg", tag);\n    for (var k in attrs) e.setAttribute(k, attrs[k]);\n    return e;\n  },\n  init: function (svg) {\n    var box = svg.closest(".box");\n    var start = box.getBoundingClientRect().width >= 700 ? "world" : "asia";\n    box.querySelectorAll("[data-wmview] button").forEach(function (b) {\n      b.setAttribute("aria-pressed", b.getAttribute("data-k") === start);\n      b.addEventListener("click", function () {\n        b.parentNode.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });\n        WM.view(svg, b.getAttribute("data-k"));\n      });\n    });\n    WM.view(svg, start);\n    var t; window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(function () { svg.dispatchEvent(new Event("wmview")); }, 150); });\n  }\n};\n<\\/script>`,Ut="158",zt={asia:"327.8 86.4 177.8 179.0",world:"0 0 1000 386"},Vt={\\u4E0A\\u6D77\\u6D66\\u6771:"[421.7,135.4]",\\u4E0A\\u6D77\\u8679\\u6A4B:"[420.4,135.2]",\\u4E0B\\u5730\\u5CF6:"[430.9,154.8]",\\u4E9E\\u5E87:"[405.7,213.1]",\\u4ED9\\u53F0:"[474.8,113.8]",\\u4F0A\\u65AF\\u5766\\u5821:"[163.2,104.1]",\\u4F11\\u58EB\\u9813:"[818.5,139.0]",\\u4F50\\u8CC0:"[445.3,129.2]",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"[82.1,72.6]",\\u514B\\u62C9\\u514B:"[418.2,184.6]",\\u51FD\\u9928:"[474.5,102.6]",\\u5317\\u4E5D\\u5DDE:"[447.3,127.0]",\\u5317\\u4EAC:"[407.2,107.8]",\\u5357\\u4EAC:"[413.5,133.5]",\\u5409\\u9686\\u5761:"[365.9,223.0]",\\u540D\\u53E4\\u5C4B:"[463.4,123.9]",\\u58A8\\u723E\\u672C:"[485.7,347.7]",\\u591A\\u502B\\u591A:"[862.1,96.7]",\\u5927\\u5206:"[449.3,128.1]",\\u5927\\u90B1:"[440.7,120.7]",\\u5927\\u962A:"[459.0,125.2]",\\u5967\\u514B\\u862D:"[568.9,345.7]",\\u5B89\\u5927\\u7565:"[756.7,126.4]",\\u5BAE\\u5D0E:"[448.5,133.1]",\\u5BBF\\u9727:"[427.7,199.7]",\\u5BCC\\u570B\\u5CF6:"[372.2,200.1]",\\u5BE7\\u6CE2:"[420.7,139.4]",\\u5C0F\\u677E:"[462.3,119.2]",\\u5CA1\\u5C71:"[455.2,124.2]",\\u5CC7\\u91CC\\u5CF6:"[403.3,258.5]",\\u5CF4\\u6E2F:"[383.9,182.0]",\\u5DF4\\u9ECE:"[90.4,80.2]",\\u5E03\\u62C9\\u683C:"[122.9,76.9]",\\u5E03\\u91CC\\u65AF\\u672C:"[508.7,316.0]",\\u5E1B\\u7409:"[457.1,208.7]",\\u5EC8\\u9580:"[411.5,155.7]",\\u5EE3\\u5CF6:"[452.6,125.2]",\\u5EE3\\u5DDE:"[398.1,159.3]",\\u6155\\u5C3C\\u9ED1:"[116.1,82.3]",\\u6210\\u90FD\\u5929\\u5E9C:"[373.4,137.9]",\\u65B0\\u52A0\\u5761:"[372.2,227.3]",\\u65B0\\u6F5F:"[469.8,114.3]",\\u65ED\\u5DDD:"[479.0,96.7]",\\u666E\\u5409:"[356.4,206.5]",\\u66FC\\u8C37\\u5ECA\\u66FC:"[362.8,188.5]",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"[363.2,189.2]",\\u672D\\u5E4C:"[476.9,99.4]",\\u675C\\u62DC:"[237.1,153.5]",\\u676D\\u5DDE:"[417.9,138.2]",\\u6771\\u4EAC\\u6210\\u7530:"[473.3,121.1]",\\u6771\\u4EAC\\u7FBD\\u7530:"[471.6,121.8]",\\u677E\\u5C71:"[451.9,127.1]",\\u69AE\\u5E02:"[376.9,173.6]",\\u6A80\\u9999\\u5C71:"[644.7,165.7]",\\u6AB3\\u57CE:"[361.9,215.1]",\\u6B66\\u6F22:"[400.6,136.5]",\\u6C76\\u840A:"[402.6,216.2]",\\u6C96\\u7E69:"[437.9,150.6]",\\u6CB3\\u5167:"[377.3,166.0]",\\u6CD5\\u862D\\u514B\\u798F:"[107.1,77.0]",\\u6D1B\\u6749\\u78EF:"[754.4,126.7]",\\u6DF1\\u5733:"[399.5,161.6]",\\u6E05\\u5DDE:"[437.5,118.1]",\\u6E05\\u9081:"[358.2,173.5]",\\u6EAB\\u54E5\\u83EF:"[741.2,79.7]",\\u6FB3\\u9580:"[398.9,163.1]",\\u6FDF\\u5DDE:"[434.7,128.1]",\\u718A\\u672C:"[446.8,130.1]",\\u77F3\\u57A3\\u5CF6:"[428.5,156.2]",\\u795E\\u6236:"[458.9,124.6]",\\u798F\\u5CA1:"[445.7,127.8]",\\u798F\\u5CF6:"[473.4,116.6]",\\u798F\\u5DDE:"[415.7,151.4]",\\u79CB\\u7530:"[472.8,109.2]",\\u7C73\\u5B50:"[453.4,121.9]",\\u7C73\\u862D:"[107.6,90.6]",\\u7D10\\u7D04:"[878.4,106.0]",\\u7DAD\\u4E5F\\u7D0D:"[129.4,83.0]",\\u7F85\\u99AC:"[117.4,102.5]",\\u80E1\\u5FD7\\u660E\\u5E02:"[379.6,198.1]",\\u820A\\u91D1\\u5C71:"[743.4,115.4]",\\u829D\\u52A0\\u54E5:"[839.2,101.9]",\\u82B1\\u5377:"[475.4,109.8]",\\u82BD\\u838A\\u91D1\\u862D:"[386.7,194.5]",\\u8328\\u57CE:"[473.4,119.8]",\\u84EE\\u59DC:"[384.4,195.2]",\\u8584\\u8377\\u5CF6:"[427.1,201.9]",\\u897F\\u96C5\\u5716:"[743.6,85.0]",\\u9054\\u62C9\\u65AF:"[813.8,129.9]",\\u912D\\u5DDE:"[399.6,124.9]",\\u91CD\\u6176:"[379.6,139.8]",\\u91D1\\u908A:"[374.6,195.8]",\\u91DC\\u5C71:"[441.5,122.9]","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"[422.1,194.7]",\\u95DC\\u5CF6:"[485.6,189.9]",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"[96.6,70.0]",\\u963F\\u5E03\\u9054\\u6BD4:"[235.1,156.1]",\\u96C5\\u52A0\\u9054:"[379.6,250.4]",\\u96EA\\u68A8:"[503.3,336.2]",\\u9752\\u5CF6:"[416.9,119.3]",\\u9752\\u68EE:"[474.1,105.8]",\\u975C\\u5CA1:"[467.2,124.1]",\\u9996\\u723E\\u4EC1\\u5DDD:"[434.6,115.9]",\\u9996\\u723E\\u91D1\\u6D66:"[435.6,115.6]",\\u9999\\u6E2F:"[399.8,162.6]",\\u99AC\\u5C3C\\u62C9:"[419.5,186.7]",\\u9AD8\\u677E:"[455.6,125.9]",\\u9AD8\\u77E5:"[454.6,127.9]",\\u9CF3\\u51F0\\u57CE:"[772.2,128.3]",\\u9E7F\\u5152\\u5CF6:"[446.4,133.3]",\\u4EF0\\u5149:"[350.4,179.3]",\\u5929\\u6D25:"[409.3,110.7]",\\u700B\\u967D:"[426.3,103.0]",\\u5927\\u9023:"[420.9,111.2]",\\u9577\\u6C99:"[397.8,144.5]",\\u897F\\u5B89:"[385.4,125.2]",\\u6606\\u660E:"[369.3,154.0]",\\u5357\\u660C:"[405.3,142.4]",\\u5408\\u80A5:"[408.3,132.7]",\\u6FDF\\u5357:"[408.9,117.7]",\\u7159\\u53F0:"[419.4,115.2]",\\u6EAB\\u5DDE:"[419.0,145.3]",\\u6CC9\\u5DDE:"[412.8,154.9]",\\u7121\\u932B:"[417.9,134.3]",\\u63DA\\u5DDE:"[415.9,131.0]",\\u5357\\u5BE7:"[383.8,161.7]",\\u8CB4\\u967D:"[380.0,149.6]",\\u6D77\\u53E3:"[390.2,170.0]",\\u4E09\\u4E9E:"[387.3,175.0]",\\u54C8\\u723E\\u6FF1:"[434.0,90.7]",\\u77F3\\u5BB6\\u838A:"[401.9,113.3]",\\u592A\\u539F:"[396.2,115.0]",\\u862D\\u5DDE:"[371.2,118.8]",\\u5E38\\u5DDE:"[416.1,133.0]",\\u90A3\\u9738:"[437.9,150.6]",\\u5BAE\\u53E4\\u5CF6:"[431.4,155.0]",\\u5FB7\\u91CC:"[297.5,143.3]",\\u5B5F\\u8CB7:"[285.8,172.6]",\\u6D77\\u9632:"[379.8,167.2]",\\u66B9\\u7C92:"[371.7,190.1]",\\u585E\\u73ED:"[488.1,184.8]",\\u5BCC\\u5C71:"[464.4,118.4]",\\u6210\\u90FD\\u96D9\\u6D41:"[372.1,137.1]",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"[868.2,111.3]",\\u502B\\u6566:"[82.1,72.6]",\\u66FC\\u8C37:"[363.2,189.2]",\\u80E1\\u5FD7\\u660E:"[379.6,198.1]"},Xt={ALL:"[420.1,154.1]",TPE:"[420.1,154.1]",KHH:"[417.6,161.8]",TSA:"[421.0,154.1]",RMQ:"[418.4,156.6]"},yt={\\u65B0\\u52A0\\u5761:"[371.7,227.3]",\\u9999\\u6E2F:"[400.5,162.6]",\\u6FB3\\u9580:"[398.8,163.0]",\\u6E2F\\u6FB3:"[399.9,162.7]",\\u5E1B\\u7409:"[457.2,208.3]",\\u6C76\\u840A:"[401.9,217.6]"},xt={\\u65E5\\u672C:"392",\\u97D3\\u570B:"410",\\u4E2D\\u570B\\u5927\\u9678:"156",\\u8D8A\\u5357:"704",\\u6CF0\\u570B:"764",\\u99AC\\u4F86\\u897F\\u4E9E:"458",\\u83F2\\u5F8B\\u8CD3:"608",\\u5370\\u5C3C:"360",\\u5370\\u5EA6:"356",\\u5357\\u975E:"710",\\u7F8E\\u570B:"840",\\u52A0\\u62FF\\u5927:"124",\\u58A8\\u897F\\u54E5:"484",\\u963F\\u6839\\u5EF7:"032",\\u5DF4\\u897F:"076",\\u6FB3\\u6D32:"036",\\u7D10\\u897F\\u862D:"554",\\u6BD4\\u5229\\u6642:"056",\\u6CD5\\u570B:"250",\\u5FB7\\u570B:"276",\\u7FA9\\u5927\\u5229:"380",\\u8377\\u862D:"528",\\u82F1\\u570B:"826",\\u897F\\u73ED\\u7259:"724",\\u745E\\u5178:"752",\\u745E\\u58EB:"756",\\u5967\\u5730\\u5229:"040",\\u5E0C\\u81D8:"300",\\u4FC4\\u7F85\\u65AF:"643",\\u6C76\\u840A:"096",\\u67EC\\u57D4\\u5BE8:"116",\\u7DEC\\u7538:"104",\\u963F\\u806F:"784",\\u571F\\u8033\\u5176:"792",\\u65B0\\u52A0\\u5761:"702",\\u9999\\u6E2F:"344",\\u6FB3\\u9580:"446",\\u5E1B\\u7409:"585"},kt={\\u696D\\u52D9:"Business",\\u89C0\\u5149:"Leisure",\\u63A2\\u89AA:"Visiting relatives",\\u6703\\u8B70:"Conferences",\\u6C42\\u5B78:"Study",\\u5C55\\u89BD:"Exhibitions",\\u91AB\\u7642:"Medical",\\u5176\\u4ED6:"Other"},At={\\u98DB\\u6A5F\\u6843\\u5712:["\\u6843\\u5712\\u6A5F\\u5834","Taoyuan Airport"],\\u98DB\\u6A5F\\u9AD8\\u96C4:["\\u9AD8\\u96C4\\u6A5F\\u5834","Kaohsiung Airport"],\\u98DB\\u6A5F\\u677E\\u5C71:["\\u677E\\u5C71\\u6A5F\\u5834","Songshan Airport"],\\u98DB\\u6A5F\\u81FA\\u4E2D:["\\u53F0\\u4E2D\\u6A5F\\u5834","Taichung Airport"],\\u8F2A\\u8239\\u5C0F\\u8A08:["\\u642D\\u8239","By sea"],\\u98DB\\u6A5F\\u5176\\u4ED6:["\\u5176\\u4ED6\\u6A5F\\u5834","Other airports"]},Zt={"HongKong. Macao":"Hong Kong & Macau","U.K.":"UK",USA:"USA",UAE:"UAE","S. Africa":"South Africa","Russian Federation":"Russia",Macao:"Macau"},Qt={\\u963F\\u62C9\\u4F2F\\u806F\\u5408\\u5927\\u516C\\u570B:"\\u963F\\u806F","\\u9999\\u6E2F.\\u6FB3\\u9580":"\\u6E2F\\u6FB3"},Mt=["#4e79a7","#f28e2b","#e15759","#76b7b2","#59a14f"],tn={AIRPORTS:{ALL:["\\u5168\\u90E8\\u6A5F\\u5834","All airports"],TPE:["\\u6843\\u5712","Taoyuan"],KHH:["\\u9AD8\\u96C4","Kaohsiung"],TSA:["\\u677E\\u5C71","Taipei Songshan"],RMQ:["\\u53F0\\u4E2D","Taichung"],HUN:["\\u82B1\\u84EE","Hualien"],TTT:["\\u53F0\\u6771","Taitung"],MZG:["\\u6F8E\\u6E56","Penghu"],TNN:["\\u53F0\\u5357","Tainan"],CYI:["\\u5609\\u7FA9","Chiayi"],CMJ:["\\u4E03\\u7F8E","Qimei"],WOT:["\\u671B\\u5B89","Wang-an"],KYD:["\\u862D\\u5DBC","Lanyu"],GNI:["\\u7DA0\\u5CF6","Green Island"],KNH:["\\u91D1\\u9580","Kinmen"],MFK:["\\u99AC\\u7956\\u5317\\u7AFF","Matsu Beigan"],PIF:["\\u5C4F\\u6771","Pingtung"],HSZ:["\\u65B0\\u7AF9","Hsinchu"],LZN:["\\u99AC\\u7956\\u5357\\u7AFF","Matsu Nangan"],HCN:["\\u6046\\u6625","Hengchun"]},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"Shanghai Pudong",\\u4E0A\\u6D77\\u8679\\u6A4B:"Shanghai Hongqiao",\\u4E0B\\u5730\\u5CF6:"Shimojishima",\\u4E9E\\u5E87:"Kota Kinabalu",\\u4ED9\\u53F0:"Sendai",\\u4F0A\\u65AF\\u5766\\u5821:"Istanbul",\\u4F11\\u58EB\\u9813:"Houston",\\u4F50\\u8CC0:"Saga",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"London Heathrow",\\u514B\\u62C9\\u514B:"Clark",\\u51FD\\u9928:"Hakodate",\\u5317\\u4E5D\\u5DDE:"Kitakyushu",\\u5317\\u4EAC:"Beijing",\\u5357\\u4EAC:"Nanjing",\\u5409\\u9686\\u5761:"Kuala Lumpur",\\u540D\\u53E4\\u5C4B:"Nagoya",\\u58A8\\u723E\\u672C:"Melbourne",\\u591A\\u502B\\u591A:"Toronto",\\u5927\\u5206:"Oita",\\u5927\\u90B1:"Daegu",\\u5927\\u962A:"Osaka",\\u5967\\u514B\\u862D:"Auckland",\\u5B89\\u5927\\u7565:"Ontario (California)",\\u5BAE\\u5D0E:"Miyazaki",\\u5BBF\\u9727:"Cebu",\\u5BCC\\u570B\\u5CF6:"Phu Quoc",\\u5BE7\\u6CE2:"Ningbo",\\u5C0F\\u677E:"Komatsu",\\u5CA1\\u5C71:"Okayama",\\u5CC7\\u91CC\\u5CF6:"Bali",\\u5CF4\\u6E2F:"Da Nang",\\u5DF4\\u9ECE:"Paris",\\u5E03\\u62C9\\u683C:"Prague",\\u5E03\\u91CC\\u65AF\\u672C:"Brisbane",\\u5E1B\\u7409:"Palau",\\u5EC8\\u9580:"Xiamen",\\u5EE3\\u5CF6:"Hiroshima",\\u5EE3\\u5DDE:"Guangzhou",\\u6155\\u5C3C\\u9ED1:"Munich",\\u6210\\u90FD\\u5929\\u5E9C:"Chengdu Tianfu",\\u65B0\\u52A0\\u5761:"Singapore",\\u65B0\\u6F5F:"Niigata",\\u65ED\\u5DDD:"Asahikawa",\\u666E\\u5409:"Phuket",\\u66FC\\u8C37\\u5ECA\\u66FC:"Bangkok Don Mueang",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"Bangkok Suvarnabhumi",\\u672D\\u5E4C:"Sapporo",\\u675C\\u62DC:"Dubai",\\u676D\\u5DDE:"Hangzhou",\\u6771\\u4EAC\\u6210\\u7530:"Tokyo Narita",\\u6771\\u4EAC\\u7FBD\\u7530:"Tokyo Haneda",\\u677E\\u5C71:"Matsuyama",\\u69AE\\u5E02:"Vinh",\\u6A80\\u9999\\u5C71:"Honolulu",\\u6AB3\\u57CE:"Penang",\\u6B66\\u6F22:"Wuhan",\\u6C76\\u840A:"Brunei",\\u6C96\\u7E69:"Okinawa",\\u6CB3\\u5167:"Hanoi",\\u6CD5\\u862D\\u514B\\u798F:"Frankfurt",\\u6D1B\\u6749\\u78EF:"Los Angeles",\\u6DF1\\u5733:"Shenzhen",\\u6E05\\u5DDE:"Cheongju",\\u6E05\\u9081:"Chiang Mai",\\u6EAB\\u54E5\\u83EF:"Vancouver",\\u6FB3\\u9580:"Macau",\\u6FDF\\u5DDE:"Jeju",\\u718A\\u672C:"Kumamoto",\\u77F3\\u57A3\\u5CF6:"Ishigaki",\\u795E\\u6236:"Kobe",\\u798F\\u5CA1:"Fukuoka",\\u798F\\u5CF6:"Fukushima",\\u798F\\u5DDE:"Fuzhou",\\u79CB\\u7530:"Akita",\\u7C73\\u5B50:"Yonago",\\u7C73\\u862D:"Milan",\\u7D10\\u7D04:"New York",\\u7DAD\\u4E5F\\u7D0D:"Vienna",\\u7F85\\u99AC:"Rome",\\u80E1\\u5FD7\\u660E\\u5E02:"Ho Chi Minh City",\\u820A\\u91D1\\u5C71:"San Francisco",\\u829D\\u52A0\\u54E5:"Chicago",\\u82B1\\u5377:"Hanamaki",\\u82BD\\u838A\\u91D1\\u862D:"Nha Trang (Cam Ranh)",\\u8328\\u57CE:"Ibaraki",\\u84EE\\u59DC:"Da Lat",\\u8584\\u8377\\u5CF6:"Bohol",\\u897F\\u96C5\\u5716:"Seattle",\\u9054\\u62C9\\u65AF:"Dallas",\\u912D\\u5DDE:"Zhengzhou",\\u91CD\\u6176:"Chongqing",\\u91D1\\u908A:"Phnom Penh",\\u91DC\\u5C71:"Busan","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"Boracay (Caticlan)",\\u95DC\\u5CF6:"Guam",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"Amsterdam",\\u963F\\u5E03\\u9054\\u6BD4:"Abu Dhabi",\\u96C5\\u52A0\\u9054:"Jakarta",\\u96EA\\u68A8:"Sydney",\\u9752\\u5CF6:"Qingdao",\\u9752\\u68EE:"Aomori",\\u975C\\u5CA1:"Shizuoka",\\u9996\\u723E\\u4EC1\\u5DDD:"Seoul Incheon",\\u9996\\u723E\\u91D1\\u6D66:"Seoul Gimpo",\\u9999\\u6E2F:"Hong Kong",\\u99AC\\u5C3C\\u62C9:"Manila",\\u9AD8\\u677E:"Takamatsu",\\u9AD8\\u77E5:"Kochi",\\u9CF3\\u51F0\\u57CE:"Phoenix",\\u9E7F\\u5152\\u5CF6:"Kagoshima",\\u4EF0\\u5149:"Yangon",\\u5929\\u6D25:"Tianjin",\\u700B\\u967D:"Shenyang",\\u5927\\u9023:"Dalian",\\u9577\\u6C99:"Changsha",\\u897F\\u5B89:"Xi\'an",\\u6606\\u660E:"Kunming",\\u5357\\u660C:"Nanchang",\\u5408\\u80A5:"Hefei",\\u6FDF\\u5357:"Jinan",\\u7159\\u53F0:"Yantai",\\u6EAB\\u5DDE:"Wenzhou",\\u6CC9\\u5DDE:"Quanzhou",\\u7121\\u932B:"Wuxi",\\u63DA\\u5DDE:"Yangzhou",\\u5357\\u5BE7:"Nanning",\\u8CB4\\u967D:"Guiyang",\\u6D77\\u53E3:"Haikou",\\u4E09\\u4E9E:"Sanya",\\u54C8\\u723E\\u6FF1:"Harbin",\\u77F3\\u5BB6\\u838A:"Shijiazhuang",\\u592A\\u539F:"Taiyuan",\\u862D\\u5DDE:"Lanzhou",\\u5E38\\u5DDE:"Changzhou",\\u90A3\\u9738:"Naha",\\u5BAE\\u53E4\\u5CF6:"Miyako",\\u5FB7\\u91CC:"Delhi",\\u5B5F\\u8CB7:"Mumbai",\\u80E1\\u5FD7\\u660E:"Ho Chi Minh City",\\u6D77\\u9632:"Hai Phong",\\u91D1\\u862D:"Cam Ranh",\\u66B9\\u7C92:"Siem Reap",\\u66FC\\u8C37:"Bangkok",\\u585E\\u73ED:"Saipan",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"Ontario (California)",\\u502B\\u6566:"London",\\u5BCC\\u5C71:"Toyama",\\u6210\\u90FD\\u96D9\\u6D41:"Chengdu Shuangliu",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"Washington Dulles"},AIRLINES:{\\u4E0A\\u6D77:"Shanghai Airlines",\\u4E2D\\u83EF:"China Airlines",\\u5168\\u4E9E\\u6D32:"AirAsia X",\\u5168\\u65E5\\u7A7A:"ANA",\\u5357\\u65B9:"China Southern",\\u53EF\\u4F9D:"Aero K",\\u53F0\\u7063\\u864E\\u822A:"Tigerair Taiwan",\\u5409\\u7965:"Juneyao Air",\\u56DB\\u5DDD:"Sichuan Airlines",\\u570B\\u6CF0:"Cathay Pacific",\\u570B\\u822A:"Air China",\\u571F\\u8033\\u5176:"Turkish Airlines",\\u5927\\u7063\\u5340:"Greater Bay Airlines",\\u5927\\u97D3:"Korean Air",\\u592A\\u967D\\u5BCC\\u570B:"Sun PhuQuoc Airways",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"Cebu Pacific",\\u5C71\\u6771:"Shandong Airlines",\\u5EC8\\u9580:"Xiamen Airlines",\\u5FB7\\u5A01:"T\'way Air",\\u6377\\u661F\\u65E5\\u672C:"Jetstar Japan",\\u65B0\\u52A0\\u5761:"Singapore Airlines",\\u65E5\\u672C:"Japan Airlines",\\u65E5\\u672C\\u8D8A\\u6D0B:"Japan Transocean Air",\\u6613\\u65AF\\u9054:"Eastar Jet",\\u661F\\u5B87:"STARLUX",\\u661F\\u6085:"StarFlyer",\\u6625\\u79CB:"Spring Airlines",\\u6771\\u65B9:"China Eastern",\\u6A02\\u6843:"Peach",\\u6C76\\u840A\\u7687\\u5BB6:"Royal Brunei",\\u6CF0\\u4E9E\\u6D32:"Thai AirAsia",\\u6CF0\\u570B:"Thai Airways",\\u6CF0\\u7345:"Thai Lion Air","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"T\'way Air",\\u6CF0\\u8D8A\\u6377:"Thai Vietjet",\\u6D77\\u5357:"Hainan Airlines",\\u6DF1\\u5733:"Shenzhen Airlines",\\u6FB3\\u9580:"Air Macau",\\u6FDF\\u5DDE:"Jeju Air",\\u771F\\u822A:"Jin Air",\\u7ACB\\u69AE:"UNI Air",\\u7D10\\u897F\\u862D:"Air New Zealand",\\u806F\\u5408:"United Airlines",\\u8377\\u862D\\u7687\\u5BB6:"KLM",\\u83EF\\u4FE1:"Mandarin Airlines",\\u83F2\\u4E9E\\u6D32:"Philippines AirAsia",\\u83F2\\u5F8B\\u8CD3:"Philippine Airlines",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"Royal Air Philippines",\\u8D8A\\u5357:"Vietnam Airlines",\\u8D8A\\u6377:"Vietjet",\\u8D8A\\u7AF9:"Bamboo Airways",\\u9054\\u7F8E:"Delta",\\u9177\\u822A:"Scoot",\\u91DC\\u5C71:"Air Busan",\\u9577\\u69AE:"EVA Air",\\u9577\\u9F8D:"Loong Air",\\u963F\\u63D0\\u54C8\\u5FB7:"Etihad",\\u963F\\u806F\\u914B:"Emirates",\\u97D3\\u4E9E:"Asiana",\\u9999\\u6E2F:"Hong Kong Airlines",\\u9999\\u6E2F\\u5FEB\\u904B:"HK Express",\\u99AC\\u4E9E\\u6D32:"AirAsia",\\u99AC\\u4F86\\u897F\\u4E9E:"Malaysia Airlines",\\u99AC\\u5370:"Batik Air Malaysia",\\u7DEC\\u7538:"Myanmar Airways",\\u9996\\u723E:"Air Seoul",\\u5370\\u5C3C\\u4E9E\\u6D32:"Indonesia AirAsia",\\u5929\\u6D25:"Tianjin Airlines",\\u5CC7\\u8FEA:"Batik Air",\\u7F8E\\u570B:"American Airlines",\\u52A0\\u62FF\\u5927:"Air Canada",\\u6CD5\\u570B:"Air France",\\u5FB7\\u570B\\u6F22\\u838E:"Lufthansa",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"Scoot",\\u5370\\u5EA6:"Air India",\\u4EE5\\u8272\\u5217:"El Al",\\u5361\\u9054:"Qatar Airways"}},Y={AIRPORTS:{ALL:"\\u3059\\u3079\\u3066\\u306E\\u7A7A\\u6E2F",TPE:"\\u6843\\u5712",KHH:"\\u9AD8\\u96C4",TSA:"\\u53F0\\u5317\\u677E\\u5C71",RMQ:"\\u53F0\\u4E2D",HUN:"\\u82B1\\u84EE",TTT:"\\u53F0\\u6771",MZG:"\\u6F8E\\u6E56",TNN:"\\u53F0\\u5357",CYI:"\\u5609\\u7FA9",CMJ:"\\u4E03\\u7F8E",WOT:"\\u671B\\u5B89",KYD:"\\u862D\\u5DBC",GNI:"\\u7DD1\\u5CF6",KNH:"\\u91D1\\u9580",MFK:"\\u99AC\\u7956\\u5317\\u7AFF",PIF:"\\u5C4F\\u6771",HSZ:"\\u65B0\\u7AF9",LZN:"\\u99AC\\u7956\\u5357\\u7AFF",HCN:"\\u6052\\u6625"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\u4E0A\\u6D77\\u6D66\\u6771",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\u4E0A\\u6D77\\u8679\\u6A4B",\\u4E0B\\u5730\\u5CF6:"\\u4E0B\\u5730\\u5CF6",\\u4E9E\\u5E87:"\\u30B3\\u30BF\\u30AD\\u30CA\\u30D0\\u30EB",\\u4ED9\\u53F0:"\\u4ED9\\u53F0",\\u4F0A\\u65AF\\u5766\\u5821:"\\u30A4\\u30B9\\u30BF\\u30F3\\u30D6\\u30FC\\u30EB",\\u4F11\\u58EB\\u9813:"\\u30D2\\u30E5\\u30FC\\u30B9\\u30C8\\u30F3",\\u4F50\\u8CC0:"\\u4F50\\u8CC0",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\u30ED\\u30F3\\u30C9\\u30F3\\u30FB\\u30D2\\u30FC\\u30B9\\u30ED\\u30FC",\\u514B\\u62C9\\u514B:"\\u30AF\\u30E9\\u30FC\\u30AF",\\u51FD\\u9928:"\\u51FD\\u9928",\\u5317\\u4E5D\\u5DDE:"\\u5317\\u4E5D\\u5DDE",\\u5317\\u4EAC:"\\u5317\\u4EAC",\\u5357\\u4EAC:"\\u5357\\u4EAC",\\u5409\\u9686\\u5761:"\\u30AF\\u30A2\\u30E9\\u30EB\\u30F3\\u30D7\\u30FC\\u30EB",\\u540D\\u53E4\\u5C4B:"\\u540D\\u53E4\\u5C4B",\\u58A8\\u723E\\u672C:"\\u30E1\\u30EB\\u30DC\\u30EB\\u30F3",\\u591A\\u502B\\u591A:"\\u30C8\\u30ED\\u30F3\\u30C8",\\u5927\\u5206:"\\u5927\\u5206",\\u5927\\u90B1:"\\u5927\\u90B1",\\u5927\\u962A:"\\u5927\\u962A",\\u5967\\u514B\\u862D:"\\u30AA\\u30FC\\u30AF\\u30E9\\u30F3\\u30C9",\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u5BAE\\u5D0E:"\\u5BAE\\u5D0E",\\u5BBF\\u9727:"\\u30BB\\u30D6",\\u5BCC\\u570B\\u5CF6:"\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF",\\u5BCC\\u5C71:"\\u5BCC\\u5C71",\\u5BE7\\u6CE2:"\\u5BE7\\u6CE2",\\u5C0F\\u677E:"\\u5C0F\\u677E",\\u5CA1\\u5C71:"\\u5CA1\\u5C71",\\u5CC7\\u91CC\\u5CF6:"\\u30D0\\u30EA",\\u5CF4\\u6E2F:"\\u30C0\\u30CA\\u30F3",\\u5DF4\\u9ECE:"\\u30D1\\u30EA",\\u5E03\\u62C9\\u683C:"\\u30D7\\u30E9\\u30CF",\\u5E03\\u91CC\\u65AF\\u672C:"\\u30D6\\u30EA\\u30B9\\u30D9\\u30F3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5EC8\\u9580:"\\u53A6\\u9580",\\u5EE3\\u5CF6:"\\u5E83\\u5CF6",\\u5EE3\\u5DDE:"\\u5E83\\u5DDE",\\u6155\\u5C3C\\u9ED1:"\\u30DF\\u30E5\\u30F3\\u30D8\\u30F3",\\u6210\\u90FD\\u5929\\u5E9C:"\\u6210\\u90FD\\u5929\\u5E9C",\\u6210\\u90FD\\u96D9\\u6D41:"\\u6210\\u90FD\\u53CC\\u6D41",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65B0\\u6F5F:"\\u65B0\\u6F5F",\\u65ED\\u5DDD:"\\u65ED\\u5DDD",\\u666E\\u5409:"\\u30D7\\u30FC\\u30B1\\u30C3\\u30C8",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30C9\\u30F3\\u30E0\\u30A2\\u30F3",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\u30D0\\u30F3\\u30B3\\u30AF\\u30FB\\u30B9\\u30EF\\u30F3\\u30CA\\u30D7\\u30FC\\u30E0",\\u672D\\u5E4C:"\\u672D\\u5E4C",\\u675C\\u62DC:"\\u30C9\\u30D0\\u30A4",\\u676D\\u5DDE:"\\u676D\\u5DDE",\\u6771\\u4EAC\\u6210\\u7530:"\\u6771\\u4EAC\\u30FB\\u6210\\u7530",\\u6771\\u4EAC\\u7FBD\\u7530:"\\u6771\\u4EAC\\u30FB\\u7FBD\\u7530",\\u677E\\u5C71:"\\u677E\\u5C71\\uFF08\\u611B\\u5A9B\\uFF09",\\u69AE\\u5E02:"\\u30F4\\u30A3\\u30F3",\\u6A80\\u9999\\u5C71:"\\u30DB\\u30CE\\u30EB\\u30EB",\\u6AB3\\u57CE:"\\u30DA\\u30CA\\u30F3",\\u6B66\\u6F22:"\\u6B66\\u6F22",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6C96\\u7E69:"\\u6C96\\u7E04",\\u6CB3\\u5167:"\\u30CF\\u30CE\\u30A4",\\u6CD5\\u862D\\u514B\\u798F:"\\u30D5\\u30E9\\u30F3\\u30AF\\u30D5\\u30EB\\u30C8",\\u6D1B\\u6749\\u78EF:"\\u30ED\\u30B5\\u30F3\\u30BC\\u30EB\\u30B9",\\u6DF1\\u5733:"\\u6DF1\\u5733",\\u6E05\\u5DDE:"\\u6E05\\u5DDE",\\u6E05\\u9081:"\\u30C1\\u30A7\\u30F3\\u30DE\\u30A4",\\u6EAB\\u54E5\\u83EF:"\\u30D0\\u30F3\\u30AF\\u30FC\\u30D0\\u30FC",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u6FDF\\u5DDE:"\\u6E08\\u5DDE",\\u718A\\u672C:"\\u718A\\u672C",\\u77F3\\u57A3\\u5CF6:"\\u77F3\\u57A3\\u5CF6",\\u795E\\u6236:"\\u795E\\u6238",\\u798F\\u5CA1:"\\u798F\\u5CA1",\\u798F\\u5CF6:"\\u798F\\u5CF6",\\u798F\\u5DDE:"\\u798F\\u5DDE",\\u79CB\\u7530:"\\u79CB\\u7530",\\u7C73\\u5B50:"\\u7C73\\u5B50",\\u7C73\\u862D:"\\u30DF\\u30E9\\u30CE",\\u7D10\\u7D04:"\\u30CB\\u30E5\\u30FC\\u30E8\\u30FC\\u30AF",\\u7DAD\\u4E5F\\u7D0D:"\\u30A6\\u30A3\\u30FC\\u30F3",\\u7F85\\u99AC:"\\u30ED\\u30FC\\u30DE",\\u80E1\\u5FD7\\u660E\\u5E02:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u820A\\u91D1\\u5C71:"\\u30B5\\u30F3\\u30D5\\u30E9\\u30F3\\u30B7\\u30B9\\u30B3",\\u829D\\u52A0\\u54E5:"\\u30B7\\u30AB\\u30B4",\\u82B1\\u5377:"\\u82B1\\u5DFB",\\u82BD\\u838A\\u91D1\\u862D:"\\u30CB\\u30E3\\u30C1\\u30E3\\u30F3\\uFF08\\u30AB\\u30E0\\u30E9\\u30F3\\uFF09",\\u8328\\u57CE:"\\u8328\\u57CE",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\u30EF\\u30B7\\u30F3\\u30C8\\u30F3\\u30FB\\u30C0\\u30EC\\u30B9",\\u84EE\\u59DC:"\\u30C0\\u30E9\\u30C3\\u30C8\\uFF08\\u30EA\\u30A8\\u30F3\\u30AF\\u30AA\\u30F3\\uFF09",\\u8584\\u8377\\u5CF6:"\\u30DC\\u30DB\\u30FC\\u30EB",\\u897F\\u96C5\\u5716:"\\u30B7\\u30A2\\u30C8\\u30EB",\\u9054\\u62C9\\u65AF:"\\u30C0\\u30E9\\u30B9",\\u912D\\u5DDE:"\\u912D\\u5DDE",\\u91CD\\u6176:"\\u91CD\\u6176",\\u91D1\\u908A:"\\u30D7\\u30CE\\u30F3\\u30DA\\u30F3",\\u91DC\\u5C71:"\\u91DC\\u5C71","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\u30DC\\u30E9\\u30AB\\u30A4\\uFF08\\u30AB\\u30C6\\u30A3\\u30AF\\u30E9\\u30F3\\uFF09",\\u95DC\\u5CF6:"\\u30B0\\u30A2\\u30E0",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\u30A2\\u30E0\\u30B9\\u30C6\\u30EB\\u30C0\\u30E0",\\u963F\\u5E03\\u9054\\u6BD4:"\\u30A2\\u30D6\\u30C0\\u30D3",\\u96C5\\u52A0\\u9054:"\\u30B8\\u30E3\\u30AB\\u30EB\\u30BF",\\u96EA\\u68A8:"\\u30B7\\u30C9\\u30CB\\u30FC",\\u9752\\u5CF6:"\\u9752\\u5CF6",\\u9752\\u68EE:"\\u9752\\u68EE",\\u975C\\u5CA1:"\\u9759\\u5CA1",\\u9996\\u723E\\u4EC1\\u5DDD:"\\u30BD\\u30A6\\u30EB\\u30FB\\u4EC1\\u5DDD",\\u9996\\u723E\\u91D1\\u6D66:"\\u30BD\\u30A6\\u30EB\\u30FB\\u91D1\\u6D66",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u99AC\\u5C3C\\u62C9:"\\u30DE\\u30CB\\u30E9",\\u9AD8\\u677E:"\\u9AD8\\u677E",\\u9AD8\\u77E5:"\\u9AD8\\u77E5",\\u9CF3\\u51F0\\u57CE:"\\u30D5\\u30A7\\u30CB\\u30C3\\u30AF\\u30B9",\\u9E7F\\u5152\\u5CF6:"\\u9E7F\\u5150\\u5CF6",\\u4EF0\\u5149:"\\u30E4\\u30F3\\u30B4\\u30F3",\\u5929\\u6D25:"\\u5929\\u6D25",\\u700B\\u967D:"\\u700B\\u967D",\\u5927\\u9023:"\\u5927\\u9023",\\u9577\\u6C99:"\\u9577\\u6C99",\\u897F\\u5B89:"\\u897F\\u5B89",\\u6606\\u660E:"\\u6606\\u660E",\\u5357\\u660C:"\\u5357\\u660C",\\u5408\\u80A5:"\\u5408\\u80A5",\\u6FDF\\u5357:"\\u6E08\\u5357",\\u7159\\u53F0:"\\u7159\\u53F0",\\u6EAB\\u5DDE:"\\u6E29\\u5DDE",\\u6CC9\\u5DDE:"\\u6CC9\\u5DDE",\\u7121\\u932B:"\\u7121\\u932B",\\u63DA\\u5DDE:"\\u63DA\\u5DDE",\\u5357\\u5BE7:"\\u5357\\u5BE7",\\u8CB4\\u967D:"\\u8CB4\\u967D",\\u6D77\\u53E3:"\\u6D77\\u53E3",\\u4E09\\u4E9E:"\\u4E09\\u4E9C",\\u54C8\\u723E\\u6FF1:"\\u30CF\\u30EB\\u30D3\\u30F3",\\u77F3\\u5BB6\\u838A:"\\u77F3\\u5BB6\\u8358",\\u592A\\u539F:"\\u592A\\u539F",\\u862D\\u5DDE:"\\u862D\\u5DDE",\\u5E38\\u5DDE:"\\u5E38\\u5DDE",\\u90A3\\u9738:"\\u90A3\\u8987",\\u5BAE\\u53E4\\u5CF6:"\\u5BAE\\u53E4\\u5CF6",\\u5FB7\\u91CC:"\\u30C7\\u30EA\\u30FC",\\u5B5F\\u8CB7:"\\u30E0\\u30F3\\u30D0\\u30A4",\\u80E1\\u5FD7\\u660E:"\\u30DB\\u30FC\\u30C1\\u30DF\\u30F3",\\u6D77\\u9632:"\\u30CF\\u30A4\\u30D5\\u30A9\\u30F3",\\u91D1\\u862D:"\\u30AB\\u30E0\\u30E9\\u30F3",\\u66B9\\u7C92:"\\u30B7\\u30A7\\u30E0\\u30EA\\u30A2\\u30C3\\u30D7",\\u66FC\\u8C37:"\\u30D0\\u30F3\\u30B3\\u30AF",\\u585E\\u73ED:"\\u30B5\\u30A4\\u30D1\\u30F3",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\u30AA\\u30F3\\u30BF\\u30EA\\u30AA\\uFF08\\u7C73\\u56FD\\uFF09",\\u502B\\u6566:"\\u30ED\\u30F3\\u30C9\\u30F3"},AIRLINES:{\\u4E0A\\u6D77:"\\u4E0A\\u6D77\\u822A\\u7A7A",\\u4E2D\\u83EF:"\\u30C1\\u30E3\\u30A4\\u30CA\\u30A8\\u30A2\\u30E9\\u30A4\\u30F3",\\u5168\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2X",\\u5168\\u65E5\\u7A7A:"\\u5168\\u65E5\\u7A7A\\uFF08ANA\\uFF09",\\u5357\\u65B9:"\\u4E2D\\u56FD\\u5357\\u65B9\\u822A\\u7A7A",\\u53EF\\u4F9D:"\\u30A8\\u30A2\\u30EDK",\\u53F0\\u7063\\u864E\\u822A:"\\u30BF\\u30A4\\u30AC\\u30FC\\u30A8\\u30A2\\u53F0\\u6E7E",\\u5409\\u7965:"\\u5409\\u7965\\u822A\\u7A7A",\\u56DB\\u5DDD:"\\u56DB\\u5DDD\\u822A\\u7A7A",\\u570B\\u6CF0:"\\u30AD\\u30E3\\u30BB\\u30A4\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u570B\\u822A:"\\u4E2D\\u56FD\\u56FD\\u969B\\u822A\\u7A7A",\\u571F\\u8033\\u5176:"\\u30BF\\u30FC\\u30AD\\u30C3\\u30B7\\u30E5 \\u30A8\\u30A2\\u30E9\\u30A4\\u30F3\\u30BA",\\u5927\\u7063\\u5340:"\\u30B0\\u30EC\\u30FC\\u30BF\\u30FC\\u30D9\\u30A4\\u822A\\u7A7A",\\u5927\\u97D3:"\\u5927\\u97D3\\u822A\\u7A7A",\\u592A\\u967D\\u5BCC\\u570B:"\\u30B5\\u30F3\\u30FB\\u30D5\\u30FC\\u30B3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\u30BB\\u30D6\\u30D1\\u30B7\\u30D5\\u30A3\\u30C3\\u30AF\\u822A\\u7A7A",\\u5C71\\u6771:"\\u5C71\\u6771\\u822A\\u7A7A",\\u5EC8\\u9580:"\\u53A6\\u9580\\u822A\\u7A7A",\\u5FB7\\u5A01:"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6377\\u661F\\u65E5\\u672C:"\\u30B8\\u30A7\\u30C3\\u30C8\\u30B9\\u30BF\\u30FC\\u30FB\\u30B8\\u30E3\\u30D1\\u30F3",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB\\u822A\\u7A7A",\\u65E5\\u672C:"\\u65E5\\u672C\\u822A\\u7A7A\\uFF08JAL\\uFF09",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\u65E5\\u672C\\u30C8\\u30E9\\u30F3\\u30B9\\u30AA\\u30FC\\u30B7\\u30E3\\u30F3\\u822A\\u7A7A",\\u6613\\u65AF\\u9054:"\\u30A4\\u30FC\\u30B9\\u30BF\\u30FC\\u822A\\u7A7A",\\u661F\\u5B87:"\\u30B9\\u30BF\\u30FC\\u30E9\\u30C3\\u30AF\\u30B9\\u822A\\u7A7A",\\u661F\\u6085:"\\u30B9\\u30BF\\u30FC\\u30D5\\u30E9\\u30A4\\u30E4\\u30FC",\\u6625\\u79CB:"\\u6625\\u79CB\\u822A\\u7A7A",\\u6771\\u65B9:"\\u4E2D\\u56FD\\u6771\\u65B9\\u822A\\u7A7A",\\u6A02\\u6843:"\\u30D4\\u30FC\\u30C1",\\u6C76\\u840A\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30D6\\u30EB\\u30CD\\u30A4\\u822A\\u7A7A",\\u6CF0\\u4E9E\\u6D32:"\\u30BF\\u30A4\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u6CF0\\u570B:"\\u30BF\\u30A4\\u56FD\\u969B\\u822A\\u7A7A",\\u6CF0\\u7345:"\\u30BF\\u30A4\\u30FB\\u30E9\\u30A4\\u30AA\\u30F3\\u30FB\\u30A8\\u30A2","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\u30C6\\u30A3\\u30FC\\u30A6\\u30A7\\u30A4\\u822A\\u7A7A",\\u6CF0\\u8D8A\\u6377:"\\u30BF\\u30A4\\u30FB\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u6D77\\u5357:"\\u6D77\\u5357\\u822A\\u7A7A",\\u6DF1\\u5733:"\\u6DF1\\u5733\\u822A\\u7A7A",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA\\u822A\\u7A7A",\\u6FDF\\u5DDE:"\\u30C1\\u30A7\\u30B8\\u30E5\\u822A\\u7A7A",\\u771F\\u822A:"\\u30B8\\u30F3\\u30A8\\u30A2\\u30FC",\\u7ACB\\u69AE:"\\u30E6\\u30CB\\u30FC\\u822A\\u7A7A",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9\\u822A\\u7A7A",\\u806F\\u5408:"\\u30E6\\u30CA\\u30A4\\u30C6\\u30C3\\u30C9\\u822A\\u7A7A",\\u8377\\u862D\\u7687\\u5BB6:"KLM\\u30AA\\u30E9\\u30F3\\u30C0\\u822A\\u7A7A",\\u83EF\\u4FE1:"\\u30DE\\u30F3\\u30C0\\u30EA\\u30F3\\u822A\\u7A7A",\\u83F2\\u4E9E\\u6D32:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3\\u822A\\u7A7A",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\u30ED\\u30A4\\u30E4\\u30EB\\u30A8\\u30A2\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0\\u822A\\u7A7A",\\u8D8A\\u6377:"\\u30D9\\u30C8\\u30B8\\u30A7\\u30C3\\u30C8\\u30A8\\u30A2",\\u8D8A\\u7AF9:"\\u30D0\\u30F3\\u30D6\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9054\\u7F8E:"\\u30C7\\u30EB\\u30BF\\u822A\\u7A7A",\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u91DC\\u5C71:"\\u30A8\\u30A2\\u30D7\\u30B5\\u30F3",\\u9577\\u69AE:"\\u30A8\\u30D0\\u30FC\\u822A\\u7A7A",\\u9577\\u9F8D:"\\u9577\\u7ADC\\u822A\\u7A7A",\\u963F\\u63D0\\u54C8\\u5FB7:"\\u30A8\\u30C6\\u30A3\\u30CF\\u30C9\\u822A\\u7A7A",\\u963F\\u806F\\u914B:"\\u30A8\\u30DF\\u30EC\\u30FC\\u30C4\\u822A\\u7A7A",\\u97D3\\u4E9E:"\\u30A2\\u30B7\\u30A2\\u30CA\\u822A\\u7A7A",\\u9999\\u6E2F:"\\u9999\\u6E2F\\u822A\\u7A7A",\\u9999\\u6E2F\\u5FEB\\u904B:"\\u9999\\u6E2F\\u30A8\\u30AF\\u30B9\\u30D7\\u30EC\\u30B9",\\u99AC\\u4E9E\\u6D32:"\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2\\u822A\\u7A7A",\\u99AC\\u5370:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2\\u30FB\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC\\u30FB\\u30A8\\u30A2\\u30A6\\u30A7\\u30A4\\u30BA",\\u9996\\u723E:"\\u30A8\\u30A2\\u30BD\\u30A6\\u30EB",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2\\u30FB\\u30A8\\u30A2\\u30A2\\u30B8\\u30A2",\\u5929\\u6D25:"\\u5929\\u6D25\\u822A\\u7A7A",\\u5CC7\\u8FEA:"\\u30D0\\u30C6\\u30A3\\u30C3\\u30AF\\u30FB\\u30A8\\u30A2",\\u7F8E\\u570B:"\\u30A2\\u30E1\\u30EA\\u30AB\\u30F3\\u822A\\u7A7A",\\u52A0\\u62FF\\u5927:"\\u30A8\\u30A2\\u30FB\\u30AB\\u30CA\\u30C0",\\u6CD5\\u570B:"\\u30A8\\u30FC\\u30EB\\u30D5\\u30E9\\u30F3\\u30B9\\u822A\\u7A7A",\\u5FB7\\u570B\\u6F22\\u838E:"\\u30EB\\u30D5\\u30C8\\u30CF\\u30F3\\u30B6 \\u30C9\\u30A4\\u30C4\\u822A\\u7A7A",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\u30B9\\u30AF\\u30FC\\u30C8",\\u5370\\u5EA6:"\\u30A8\\u30A2\\u30FB\\u30A4\\u30F3\\u30C7\\u30A3\\u30A2",\\u4EE5\\u8272\\u5217:"\\u30A8\\u30EB\\u30FB\\u30A2\\u30EB\\u822A\\u7A7A",\\u5361\\u9054:"\\u30AB\\u30BF\\u30FC\\u30EB\\u822A\\u7A7A"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\u4E2D\\u56FD\\u5927\\u9678",\\u4E2D\\u6771:"\\u4E2D\\u6771",\\u4FC4\\u7F85\\u65AF:"\\u30ED\\u30B7\\u30A2",\\u52A0\\u62FF\\u5927:"\\u30AB\\u30CA\\u30C0",\\u5357\\u975E:"\\u5357\\u30A2\\u30D5\\u30EA\\u30AB",\\u5370\\u5C3C:"\\u30A4\\u30F3\\u30C9\\u30CD\\u30B7\\u30A2",\\u5370\\u5EA6:"\\u30A4\\u30F3\\u30C9",\\u571F\\u8033\\u5176:"\\u30C8\\u30EB\\u30B3",\\u58A8\\u897F\\u54E5:"\\u30E1\\u30AD\\u30B7\\u30B3",\\u5967\\u5730\\u5229:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30EA\\u30A2",\\u5DF4\\u897F:"\\u30D6\\u30E9\\u30B8\\u30EB",\\u5E0C\\u81D8:"\\u30AE\\u30EA\\u30B7\\u30E3",\\u5E1B\\u7409:"\\u30D1\\u30E9\\u30AA",\\u5FB7\\u570B:"\\u30C9\\u30A4\\u30C4",\\u65B0\\u52A0\\u5761:"\\u30B7\\u30F3\\u30AC\\u30DD\\u30FC\\u30EB",\\u65E5\\u672C:"\\u65E5\\u672C",\\u67EC\\u57D4\\u5BE8:"\\u30AB\\u30F3\\u30DC\\u30B8\\u30A2",\\u6BD4\\u5229\\u6642:"\\u30D9\\u30EB\\u30AE\\u30FC",\\u6C76\\u840A:"\\u30D6\\u30EB\\u30CD\\u30A4",\\u6CD5\\u570B:"\\u30D5\\u30E9\\u30F3\\u30B9",\\u6CF0\\u570B:"\\u30BF\\u30A4",\\u6FB3\\u6D32:"\\u30AA\\u30FC\\u30B9\\u30C8\\u30E9\\u30EA\\u30A2",\\u6FB3\\u9580:"\\u30DE\\u30AB\\u30AA",\\u745E\\u5178:"\\u30B9\\u30A6\\u30A7\\u30FC\\u30C7\\u30F3",\\u745E\\u58EB:"\\u30B9\\u30A4\\u30B9",\\u7D10\\u897F\\u862D:"\\u30CB\\u30E5\\u30FC\\u30B8\\u30FC\\u30E9\\u30F3\\u30C9",\\u7DEC\\u7538:"\\u30DF\\u30E3\\u30F3\\u30DE\\u30FC",\\u7F8E\\u570B:"\\u7C73\\u56FD",\\u7FA9\\u5927\\u5229:"\\u30A4\\u30BF\\u30EA\\u30A2",\\u82F1\\u570B:"\\u82F1\\u56FD",\\u8377\\u862D:"\\u30AA\\u30E9\\u30F3\\u30C0",\\u83F2\\u5F8B\\u8CD3:"\\u30D5\\u30A3\\u30EA\\u30D4\\u30F3",\\u897F\\u73ED\\u7259:"\\u30B9\\u30DA\\u30A4\\u30F3",\\u8D8A\\u5357:"\\u30D9\\u30C8\\u30CA\\u30E0",\\u963F\\u806F:"\\u30A2\\u30E9\\u30D6\\u9996\\u9577\\u56FD\\u9023\\u90A6",\\u963F\\u6839\\u5EF7:"\\u30A2\\u30EB\\u30BC\\u30F3\\u30C1\\u30F3",\\u97D3\\u570B:"\\u97D3\\u56FD",\\u9999\\u6E2F:"\\u9999\\u6E2F",\\u6E2F\\u6FB3:"\\u9999\\u6E2F\\u30FB\\u30DE\\u30AB\\u30AA",\\u99AC\\u4F86\\u897F\\u4E9E:"\\u30DE\\u30EC\\u30FC\\u30B7\\u30A2"},PURPOSE:{\\u696D\\u52D9:"\\u30D3\\u30B8\\u30CD\\u30B9",\\u89C0\\u5149:"\\u89B3\\u5149",\\u63A2\\u89AA:"\\u89AA\\u65CF\\u8A2A\\u554F",\\u6703\\u8B70:"\\u4F1A\\u8B70",\\u6C42\\u5B78:"\\u7559\\u5B66",\\u5C55\\u89BD:"\\u5C55\\u793A\\u4F1A",\\u91AB\\u7642:"\\u533B\\u7642",\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\u6843\\u5712\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\u9AD8\\u96C4\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u677E\\u5C71:"\\u677E\\u5C71\\u7A7A\\u6E2F",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\u53F0\\u4E2D\\u7A7A\\u6E2F",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\u8239\\u8236",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\u305D\\u306E\\u4ED6\\u306E\\u7A7A\\u6E2F"}},G={AIRPORTS:{ALL:"\\uC804\\uCCB4 \\uACF5\\uD56D",TPE:"\\uD0C0\\uC624\\uC704\\uC548",KHH:"\\uAC00\\uC624\\uC29D",TSA:"\\uD0C0\\uC774\\uBCA0\\uC774 \\uC479\\uC0B0",RMQ:"\\uD0C0\\uC774\\uC911",HUN:"\\uD654\\uB844",TTT:"\\uD0C0\\uC774\\uB465",MZG:"\\uD391\\uD6C4",TNN:"\\uD0C0\\uC774\\uB09C",CYI:"\\uC790\\uC774",CMJ:"\\uCE58\\uBA54\\uC774",WOT:"\\uC655\\uC548",KYD:"\\uB780\\uC704",GNI:"\\uB93C\\uB2E4\\uC624",KNH:"\\uC9C4\\uBA3C",MFK:"\\uB9C8\\uCB48 \\uBCA0\\uC774\\uAC04",PIF:"\\uD551\\uB465",HSZ:"\\uC2E0\\uC8FC",LZN:"\\uB9C8\\uCB48 \\uB09C\\uAC04",HCN:"\\uD5DD\\uCD98"},DESTS:{\\u4E0A\\u6D77\\u6D66\\u6771:"\\uC0C1\\uD558\\uC774 \\uD478\\uB465",\\u4E0A\\u6D77\\u8679\\u6A4B:"\\uC0C1\\uD558\\uC774 \\uD6D9\\uCC28\\uC624",\\u4E0B\\u5730\\u5CF6:"\\uC2DC\\uBAA8\\uC9C0\\uC2DC\\uB9C8",\\u4E9E\\u5E87:"\\uCF54\\uD0C0\\uD0A4\\uB098\\uBC1C\\uB8E8",\\u4ED9\\u53F0:"\\uC13C\\uB2E4\\uC774",\\u4F0A\\u65AF\\u5766\\u5821:"\\uC774\\uC2A4\\uD0C4\\uBD88",\\u4F11\\u58EB\\u9813:"\\uD734\\uC2A4\\uD134",\\u4F50\\u8CC0:"\\uC0AC\\uAC00",\\u502B\\u6566\\u5E0C\\u65AF\\u6D1B:"\\uB7F0\\uB358 \\uD788\\uC2A4\\uB85C",\\u514B\\u62C9\\u514B:"\\uD074\\uB77C\\uD06C",\\u51FD\\u9928:"\\uD558\\uCF54\\uB2E4\\uD14C",\\u5317\\u4E5D\\u5DDE:"\\uAE30\\uD0C0\\uD050\\uC288",\\u5317\\u4EAC:"\\uBCA0\\uC774\\uC9D5",\\u5357\\u4EAC:"\\uB09C\\uC9D5",\\u5409\\u9686\\u5761:"\\uCFE0\\uC54C\\uB77C\\uB8F8\\uD478\\uB974",\\u540D\\u53E4\\u5C4B:"\\uB098\\uACE0\\uC57C",\\u58A8\\u723E\\u672C:"\\uBA5C\\uBC84\\uB978",\\u591A\\u502B\\u591A:"\\uD1A0\\uB860\\uD1A0",\\u5927\\u5206:"\\uC624\\uC774\\uD0C0",\\u5927\\u90B1:"\\uB300\\uAD6C",\\u5927\\u962A:"\\uC624\\uC0AC\\uCE74",\\u5967\\u514B\\u862D:"\\uC624\\uD074\\uB79C\\uB4DC",\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u5BAE\\u5D0E:"\\uBBF8\\uC57C\\uC790\\uD0A4",\\u5BBF\\u9727:"\\uC138\\uBD80",\\u5BCC\\u570B\\u5CF6:"\\uD478\\uAFB8\\uC625",\\u5BCC\\u5C71:"\\uB3C4\\uC57C\\uB9C8",\\u5BE7\\u6CE2:"\\uB2DD\\uBCF4",\\u5C0F\\u677E:"\\uACE0\\uB9C8\\uC4F0",\\u5CA1\\u5C71:"\\uC624\\uCE74\\uC57C\\uB9C8",\\u5CC7\\u91CC\\u5CF6:"\\uBC1C\\uB9AC",\\u5CF4\\u6E2F:"\\uB2E4\\uB0AD",\\u5DF4\\u9ECE:"\\uD30C\\uB9AC",\\u5E03\\u62C9\\u683C:"\\uD504\\uB77C\\uD558",\\u5E03\\u91CC\\u65AF\\u672C:"\\uBE0C\\uB9AC\\uC988\\uBC88",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5EC8\\u9580:"\\uC0E4\\uBA3C",\\u5EE3\\u5CF6:"\\uD788\\uB85C\\uC2DC\\uB9C8",\\u5EE3\\u5DDE:"\\uAD11\\uC800\\uC6B0",\\u6155\\u5C3C\\u9ED1:"\\uBB8C\\uD5E8",\\u6210\\u90FD\\u5929\\u5E9C:"\\uCCAD\\uB450 \\uD188\\uD478",\\u6210\\u90FD\\u96D9\\u6D41:"\\uCCAD\\uB450 \\uC1BD\\uB958",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65B0\\u6F5F:"\\uB2C8\\uAC00\\uD0C0",\\u65ED\\u5DDD:"\\uC544\\uC0AC\\uD788\\uCE74\\uC640",\\u666E\\u5409:"\\uD478\\uAEEB",\\u66FC\\u8C37\\u5ECA\\u66FC:"\\uBC29\\uCF55 \\uB3C8\\uBBC0\\uC559",\\u66FC\\u8C37\\u8607\\u51E1\\u7D0D\\u5E03:"\\uBC29\\uCF55 \\uC218\\uC644\\uB098\\uD488",\\u672D\\u5E4C:"\\uC0BF\\uD3EC\\uB85C",\\u675C\\u62DC:"\\uB450\\uBC14\\uC774",\\u676D\\u5DDE:"\\uD56D\\uC800\\uC6B0",\\u6771\\u4EAC\\u6210\\u7530:"\\uB3C4\\uCFC4 \\uB098\\uB9AC\\uD0C0",\\u6771\\u4EAC\\u7FBD\\u7530:"\\uB3C4\\uCFC4 \\uD558\\uB124\\uB2E4",\\u677E\\u5C71:"\\uB9C8\\uC4F0\\uC57C\\uB9C8(\\uC5D0\\uD788\\uBA54)",\\u69AE\\u5E02:"\\uBE48",\\u6A80\\u9999\\u5C71:"\\uD638\\uB180\\uB8F0\\uB8E8",\\u6AB3\\u57CE:"\\uD398\\uB0AD",\\u6B66\\u6F22:"\\uC6B0\\uD55C",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6C96\\u7E69:"\\uC624\\uD0A4\\uB098\\uC640",\\u6CB3\\u5167:"\\uD558\\uB178\\uC774",\\u6CD5\\u862D\\u514B\\u798F:"\\uD504\\uB791\\uD06C\\uD478\\uB974\\uD2B8",\\u6D1B\\u6749\\u78EF:"\\uB85C\\uC2A4\\uC564\\uC824\\uB808\\uC2A4",\\u6DF1\\u5733:"\\uC120\\uC804",\\u6E05\\u5DDE:"\\uCCAD\\uC8FC",\\u6E05\\u9081:"\\uCE58\\uC559\\uB9C8\\uC774",\\u6EAB\\u54E5\\u83EF:"\\uBC34\\uCFE0\\uBC84",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC",\\u718A\\u672C:"\\uAD6C\\uB9C8\\uBAA8\\uD1A0",\\u77F3\\u57A3\\u5CF6:"\\uC774\\uC2DC\\uAC00\\uD0A4\\uC9C0\\uB9C8",\\u795E\\u6236:"\\uACE0\\uBCA0",\\u798F\\u5CA1:"\\uD6C4\\uCFE0\\uC624\\uCE74",\\u798F\\u5CF6:"\\uD6C4\\uCFE0\\uC2DC\\uB9C8",\\u798F\\u5DDE:"\\uD478\\uC800\\uC6B0",\\u79CB\\u7530:"\\uC544\\uD0A4\\uD0C0",\\u7C73\\u5B50:"\\uC694\\uB098\\uACE0",\\u7C73\\u862D:"\\uBC00\\uB77C\\uB178",\\u7D10\\u7D04:"\\uB274\\uC695",\\u7DAD\\u4E5F\\u7D0D:"\\uBE48(\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544)",\\u7F85\\u99AC:"\\uB85C\\uB9C8",\\u80E1\\u5FD7\\u660E\\u5E02:"\\uD638\\uCC0C\\uBBFC",\\u820A\\u91D1\\u5C71:"\\uC0CC\\uD504\\uB780\\uC2DC\\uC2A4\\uCF54",\\u829D\\u52A0\\u54E5:"\\uC2DC\\uCE74\\uACE0",\\u82B1\\u5377:"\\uD558\\uB098\\uB9C8\\uD0A4",\\u82BD\\u838A\\u91D1\\u862D:"\\uB098\\uD2B8\\uB791(\\uAE5C\\uB780)",\\u8328\\u57CE:"\\uC774\\uBC14\\uB77C\\uD0A4",\\u83EF\\u76DB\\u9813\\u675C\\u52D2\\u65AF:"\\uC6CC\\uC2F1\\uD134 \\uB35C\\uB808\\uC2A4",\\u84EE\\u59DC:"\\uB2EC\\uB78F(\\uB9AC\\uC5D4\\uD06C\\uC5C9)",\\u8584\\u8377\\u5CF6:"\\uBCF4\\uD640",\\u897F\\u96C5\\u5716:"\\uC2DC\\uC560\\uD2C0",\\u9054\\u62C9\\u65AF:"\\uB308\\uB7EC\\uC2A4",\\u912D\\u5DDE:"\\uC815\\uC800\\uC6B0",\\u91CD\\u6176:"\\uCDA9\\uCE6D",\\u91D1\\u908A:"\\uD504\\uB188\\uD39C",\\u91DC\\u5C71:"\\uBD80\\uC0B0","\\u9577\\u7058\\u5CF6(\\u5361\\u63D0\\u514B\\u862D)":"\\uBCF4\\uB77C\\uCE74\\uC774(\\uCE74\\uD2F0\\uD074\\uB780)",\\u95DC\\u5CF6:"\\uAD0C",\\u963F\\u59C6\\u65AF\\u7279\\u4E39:"\\uC554\\uC2A4\\uD14C\\uB974\\uB2F4",\\u963F\\u5E03\\u9054\\u6BD4:"\\uC544\\uBD80\\uB2E4\\uBE44",\\u96C5\\u52A0\\u9054:"\\uC790\\uCE74\\uB974\\uD0C0",\\u96EA\\u68A8:"\\uC2DC\\uB4DC\\uB2C8",\\u9752\\u5CF6:"\\uCE6D\\uB2E4\\uC624",\\u9752\\u68EE:"\\uC544\\uC624\\uBAA8\\uB9AC",\\u975C\\u5CA1:"\\uC2DC\\uC988\\uC624\\uCE74",\\u9996\\u723E\\u4EC1\\u5DDD:"\\uC11C\\uC6B8 \\uC778\\uCC9C",\\u9996\\u723E\\u91D1\\u6D66:"\\uC11C\\uC6B8 \\uAE40\\uD3EC",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u99AC\\u5C3C\\u62C9:"\\uB9C8\\uB2D0\\uB77C",\\u9AD8\\u677E:"\\uB2E4\\uCE74\\uB9C8\\uC4F0",\\u9AD8\\u77E5:"\\uACE0\\uCE58",\\u9CF3\\u51F0\\u57CE:"\\uD53C\\uB2C9\\uC2A4",\\u9E7F\\u5152\\u5CF6:"\\uAC00\\uACE0\\uC2DC\\uB9C8",\\u4EF0\\u5149:"\\uC591\\uACE4",\\u5929\\u6D25:"\\uD188\\uC9C4",\\u700B\\u967D:"\\uC120\\uC591",\\u5927\\u9023:"\\uB2E4\\uB844",\\u9577\\u6C99:"\\uCC3D\\uC0AC",\\u897F\\u5B89:"\\uC2DC\\uC548",\\u6606\\u660E:"\\uCFE4\\uBC0D",\\u5357\\u660C:"\\uB09C\\uCC3D",\\u5408\\u80A5:"\\uD5C8\\uD398\\uC774",\\u6FDF\\u5357:"\\uC9C0\\uB09C",\\u7159\\u53F0:"\\uC60C\\uD0C0\\uC774",\\u6EAB\\u5DDE:"\\uC6D0\\uC800\\uC6B0",\\u6CC9\\u5DDE:"\\uCDE8\\uC548\\uC800\\uC6B0",\\u7121\\u932B:"\\uC6B0\\uC2DC",\\u63DA\\u5DDE:"\\uC591\\uC800\\uC6B0",\\u5357\\u5BE7:"\\uB09C\\uB2DD",\\u8CB4\\u967D:"\\uAD6C\\uC774\\uC591",\\u6D77\\u53E3:"\\uD558\\uC774\\uCEE4\\uC6B0",\\u4E09\\u4E9E:"\\uC2FC\\uC57C",\\u54C8\\u723E\\u6FF1:"\\uD558\\uC5BC\\uBE48",\\u77F3\\u5BB6\\u838A:"\\uC2A4\\uC790\\uC8A1",\\u592A\\u539F:"\\uD0C0\\uC774\\uC704\\uC548",\\u862D\\u5DDE:"\\uB780\\uC800\\uC6B0",\\u5E38\\u5DDE:"\\uCC3D\\uC800\\uC6B0",\\u90A3\\u9738:"\\uB098\\uD558",\\u5BAE\\u53E4\\u5CF6:"\\uBBF8\\uC57C\\uCF54\\uC9C0\\uB9C8",\\u5FB7\\u91CC:"\\uB378\\uB9AC",\\u5B5F\\u8CB7:"\\uBB44\\uBC14\\uC774",\\u80E1\\u5FD7\\u660E:"\\uD638\\uCC0C\\uBBFC",\\u6D77\\u9632:"\\uD558\\uC774\\uD401",\\u91D1\\u862D:"\\uAE5C\\uB780",\\u66B9\\u7C92:"\\uC2DC\\uC5E0\\uB808\\uC544\\uD504",\\u66FC\\u8C37:"\\uBC29\\uCF55",\\u585E\\u73ED:"\\uC0AC\\uC774\\uD310",\\u52A0\\u5DDE\\u5B89\\u5927\\u7565:"\\uC628\\uD0C0\\uB9AC\\uC624(\\uBBF8\\uAD6D)",\\u502B\\u6566:"\\uB7F0\\uB358"},AIRLINES:{\\u4E0A\\u6D77:"\\uC0C1\\uD558\\uC774\\uD56D\\uACF5",\\u4E2D\\u83EF:"\\uC911\\uD654\\uD56D\\uACF5",\\u5168\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544 X",\\u5168\\u65E5\\u7A7A:"\\uC804\\uC77C\\uBCF8\\uACF5\\uC218(ANA)",\\u5357\\u65B9:"\\uC911\\uAD6D\\uB0A8\\uBC29\\uD56D\\uACF5",\\u53EF\\u4F9D:"\\uC5D0\\uC5B4\\uB85C\\uCF00\\uC774",\\u53F0\\u7063\\u864E\\u822A:"\\uD0C0\\uC774\\uAC70\\uC5D0\\uC5B4 \\uD0C0\\uC774\\uC644",\\u5409\\u7965:"\\uAE38\\uC0C1\\uD56D\\uACF5",\\u56DB\\u5DDD:"\\uC4F0\\uCD28\\uD56D\\uACF5",\\u570B\\u6CF0:"\\uCE90\\uC138\\uC774\\uD37C\\uC2DC\\uD53D",\\u570B\\u822A:"\\uC911\\uAD6D\\uAD6D\\uC81C\\uD56D\\uACF5",\\u571F\\u8033\\u5176:"\\uD130\\uD0A4\\uD56D\\uACF5",\\u5927\\u7063\\u5340:"\\uADF8\\uB808\\uC774\\uD130\\uBCA0\\uC774\\uD56D\\uACF5",\\u5927\\u97D3:"\\uB300\\uD55C\\uD56D\\uACF5",\\u592A\\u967D\\u5BCC\\u570B:"\\uC120\\uD478\\uAFB8\\uC625\\uD56D\\uACF5",\\u5BBF\\u9727\\u592A\\u5E73\\u6D0B:"\\uC138\\uBD80\\uD37C\\uC2DC\\uD53D",\\u5C71\\u6771:"\\uC0B0\\uB465\\uD56D\\uACF5",\\u5EC8\\u9580:"\\uC0E4\\uBA3C\\uD56D\\uACF5",\\u5FB7\\u5A01:"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6377\\u661F\\u65E5\\u672C:"\\uC82F\\uC2A4\\uD0C0 \\uC7AC\\uD32C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974\\uD56D\\uACF5",\\u65E5\\u672C:"\\uC77C\\uBCF8\\uD56D\\uACF5(JAL)",\\u65E5\\u672C\\u8D8A\\u6D0B:"\\uC77C\\uBCF8\\uD2B8\\uB79C\\uC2A4\\uC624\\uC158\\uD56D\\uACF5",\\u6613\\u65AF\\u9054:"\\uC774\\uC2A4\\uD0C0\\uD56D\\uACF5",\\u661F\\u5B87:"\\uC2A4\\uD0C0\\uB7ED\\uC2A4\\uD56D\\uACF5",\\u661F\\u6085:"\\uC2A4\\uD0C0\\uD50C\\uB77C\\uC774\\uC5B4",\\u6625\\u79CB:"\\uCD98\\uCD94\\uD56D\\uACF5",\\u6771\\u65B9:"\\uC911\\uAD6D\\uB3D9\\uBC29\\uD56D\\uACF5",\\u6A02\\u6843:"\\uD53C\\uCE58\\uD56D\\uACF5",\\u6C76\\u840A\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uBE0C\\uB8E8\\uB098\\uC774\\uD56D\\uACF5",\\u6CF0\\u4E9E\\u6D32:"\\uD0C0\\uC774 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u6CF0\\u570B:"\\uD0C0\\uC774\\uD56D\\uACF5",\\u6CF0\\u7345:"\\uD0C0\\uC774 \\uB77C\\uC774\\uC628\\uC5D0\\uC5B4","\\u6CF0\\u745E(\\u5FB7\\u5A01)":"\\uD2F0\\uC6E8\\uC774\\uD56D\\uACF5",\\u6CF0\\u8D8A\\u6377:"\\uD0C0\\uC774 \\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u6D77\\u5357:"\\uD558\\uC774\\uB09C\\uD56D\\uACF5",\\u6DF1\\u5733:"\\uC120\\uC804\\uD56D\\uACF5",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624\\uD56D\\uACF5",\\u6FDF\\u5DDE:"\\uC81C\\uC8FC\\uD56D\\uACF5",\\u771F\\u822A:"\\uC9C4\\uC5D0\\uC5B4",\\u7ACB\\u69AE:"\\uC720\\uB2C8\\uD56D\\uACF5",\\u7D10\\u897F\\u862D:"\\uC5D0\\uC5B4\\uB274\\uC9C8\\uB79C\\uB4DC",\\u806F\\u5408:"\\uC720\\uB098\\uC774\\uD2F0\\uB4DC\\uD56D\\uACF5",\\u8377\\u862D\\u7687\\u5BB6:"KLM \\uB124\\uB35C\\uB780\\uB4DC\\uD56D\\uACF5",\\u83EF\\u4FE1:"\\uB9CC\\uB2E4\\uB9B0\\uD56D\\uACF5",\\u83F2\\u4E9E\\u6D32:"\\uD544\\uB9AC\\uD540 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540\\uD56D\\uACF5",\\u83F2\\u5F8B\\u8CD3\\u7687\\u5BB6:"\\uB85C\\uC5F4\\uC5D0\\uC5B4 \\uD544\\uB9AC\\uD540",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8\\uD56D\\uACF5",\\u8D8A\\u6377:"\\uBE44\\uC5E3\\uC82F\\uD56D\\uACF5",\\u8D8A\\u7AF9:"\\uBC40\\uBD80\\uD56D\\uACF5",\\u9054\\u7F8E:"\\uB378\\uD0C0\\uD56D\\uACF5",\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u91DC\\u5C71:"\\uC5D0\\uC5B4\\uBD80\\uC0B0",\\u9577\\u69AE:"\\uC5D0\\uBC14\\uD56D\\uACF5",\\u9577\\u9F8D:"\\uCC3D\\uB8FD\\uD56D\\uACF5",\\u963F\\u63D0\\u54C8\\u5FB7:"\\uC5D0\\uD2F0\\uD558\\uB4DC\\uD56D\\uACF5",\\u963F\\u806F\\u914B:"\\uC5D0\\uBBF8\\uB808\\uC774\\uD2B8\\uD56D\\uACF5",\\u97D3\\u4E9E:"\\uC544\\uC2DC\\uC544\\uB098\\uD56D\\uACF5",\\u9999\\u6E2F:"\\uD64D\\uCF69\\uD56D\\uACF5",\\u9999\\u6E2F\\u5FEB\\u904B:"\\uD64D\\uCF69\\uC775\\uC2A4\\uD504\\uB808\\uC2A4",\\u99AC\\u4E9E\\u6D32:"\\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544\\uD56D\\uACF5",\\u99AC\\u5370:"\\uBC14\\uD2F1\\uC5D0\\uC5B4 \\uB9D0\\uB808\\uC774\\uC2DC\\uC544",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8\\uAD6D\\uC81C\\uD56D\\uACF5",\\u9996\\u723E:"\\uC5D0\\uC5B4\\uC11C\\uC6B8",\\u5370\\u5C3C\\u4E9E\\u6D32:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544 \\uC5D0\\uC5B4\\uC544\\uC2DC\\uC544",\\u5929\\u6D25:"\\uD188\\uC9C4\\uD56D\\uACF5",\\u5CC7\\u8FEA:"\\uBC14\\uD2F1\\uC5D0\\uC5B4",\\u7F8E\\u570B:"\\uC544\\uBA54\\uB9AC\\uCE78\\uD56D\\uACF5",\\u52A0\\u62FF\\u5927:"\\uC5D0\\uC5B4\\uCE90\\uB098\\uB2E4",\\u6CD5\\u570B:"\\uC5D0\\uC5B4\\uD504\\uB791\\uC2A4",\\u5FB7\\u570B\\u6F22\\u838E:"\\uB8E8\\uD504\\uD2B8\\uD55C\\uC790",\\u65B0\\u52A0\\u5761\\u9177\\u822A:"\\uC2A4\\uCFE0\\uD2B8",\\u5370\\u5EA6:"\\uC5D0\\uC5B4\\uC778\\uB514\\uC544",\\u4EE5\\u8272\\u5217:"\\uC5D8\\uC54C \\uC774\\uC2A4\\uB77C\\uC5D8\\uD56D\\uACF5",\\u5361\\u9054:"\\uCE74\\uD0C0\\uB974\\uD56D\\uACF5"},PLACES:{\\u4E2D\\u570B\\u5927\\u9678:"\\uC911\\uAD6D \\uBCF8\\uD1A0",\\u4E2D\\u6771:"\\uC911\\uB3D9",\\u4FC4\\u7F85\\u65AF:"\\uB7EC\\uC2DC\\uC544",\\u52A0\\u62FF\\u5927:"\\uCE90\\uB098\\uB2E4",\\u5357\\u975E:"\\uB0A8\\uC544\\uD504\\uB9AC\\uCE74\\uACF5\\uD654\\uAD6D",\\u5370\\u5C3C:"\\uC778\\uB3C4\\uB124\\uC2DC\\uC544",\\u5370\\u5EA6:"\\uC778\\uB3C4",\\u571F\\u8033\\u5176:"\\uD280\\uB974\\uD0A4\\uC608",\\u58A8\\u897F\\u54E5:"\\uBA55\\uC2DC\\uCF54",\\u5967\\u5730\\u5229:"\\uC624\\uC2A4\\uD2B8\\uB9AC\\uC544",\\u5DF4\\u897F:"\\uBE0C\\uB77C\\uC9C8",\\u5E0C\\u81D8:"\\uADF8\\uB9AC\\uC2A4",\\u5E1B\\u7409:"\\uD314\\uB77C\\uC6B0",\\u5FB7\\u570B:"\\uB3C5\\uC77C",\\u65B0\\u52A0\\u5761:"\\uC2F1\\uAC00\\uD3EC\\uB974",\\u65E5\\u672C:"\\uC77C\\uBCF8",\\u67EC\\u57D4\\u5BE8:"\\uCE84\\uBCF4\\uB514\\uC544",\\u6BD4\\u5229\\u6642:"\\uBCA8\\uAE30\\uC5D0",\\u6C76\\u840A:"\\uBE0C\\uB8E8\\uB098\\uC774",\\u6CD5\\u570B:"\\uD504\\uB791\\uC2A4",\\u6CF0\\u570B:"\\uD0DC\\uAD6D",\\u6FB3\\u6D32:"\\uD638\\uC8FC",\\u6FB3\\u9580:"\\uB9C8\\uCE74\\uC624",\\u745E\\u5178:"\\uC2A4\\uC6E8\\uB374",\\u745E\\u58EB:"\\uC2A4\\uC704\\uC2A4",\\u7D10\\u897F\\u862D:"\\uB274\\uC9C8\\uB79C\\uB4DC",\\u7DEC\\u7538:"\\uBBF8\\uC580\\uB9C8",\\u7F8E\\u570B:"\\uBBF8\\uAD6D",\\u7FA9\\u5927\\u5229:"\\uC774\\uD0C8\\uB9AC\\uC544",\\u82F1\\u570B:"\\uC601\\uAD6D",\\u8377\\u862D:"\\uB124\\uB35C\\uB780\\uB4DC",\\u83F2\\u5F8B\\u8CD3:"\\uD544\\uB9AC\\uD540",\\u897F\\u73ED\\u7259:"\\uC2A4\\uD398\\uC778",\\u8D8A\\u5357:"\\uBCA0\\uD2B8\\uB0A8",\\u963F\\u806F:"\\uC544\\uB78D\\uC5D0\\uBBF8\\uB9AC\\uD2B8",\\u963F\\u6839\\u5EF7:"\\uC544\\uB974\\uD5E8\\uD2F0\\uB098",\\u97D3\\u570B:"\\uD55C\\uAD6D",\\u9999\\u6E2F:"\\uD64D\\uCF69",\\u6E2F\\u6FB3:"\\uD64D\\uCF69\\xB7\\uB9C8\\uCE74\\uC624",\\u99AC\\u4F86\\u897F\\u4E9E:"\\uB9D0\\uB808\\uC774\\uC2DC\\uC544"},PURPOSE:{\\u696D\\u52D9:"\\uBE44\\uC988\\uB2C8\\uC2A4",\\u89C0\\u5149:"\\uAD00\\uAD11",\\u63A2\\u89AA:"\\uCE5C\\uC9C0 \\uBC29\\uBB38",\\u6703\\u8B70:"\\uD68C\\uC758",\\u6C42\\u5B78:"\\uC720\\uD559",\\u5C55\\u89BD:"\\uC804\\uC2DC\\uD68C",\\u91AB\\u7642:"\\uC758\\uB8CC",\\u5176\\u4ED6:"\\uAE30\\uD0C0"},PORT:{\\u98DB\\u6A5F\\u6843\\u5712:"\\uD0C0\\uC624\\uC704\\uC548 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u9AD8\\u96C4:"\\uAC00\\uC624\\uC29D \\uACF5\\uD56D",\\u98DB\\u6A5F\\u677E\\u5C71:"\\uC479\\uC0B0 \\uACF5\\uD56D",\\u98DB\\u6A5F\\u81FA\\u4E2D:"\\uD0C0\\uC774\\uC911 \\uACF5\\uD56D",\\u8F2A\\u8239\\u5C0F\\u8A08:"\\uC120\\uBC15",\\u98DB\\u6A5F\\u5176\\u4ED6:"\\uAE30\\uD0C0 \\uACF5\\uD56D"}};var St=t=>t.replace(/\\B(?=(\\d{3})+(?!\\d))/g,",");function wt(t,n){let e=Math.abs(t),i=e.toFixed(n),o=e*10**n,r=o-Math.floor(o);if(r<.4999||r>.5001)return i;let d=Math.abs(t).toFixed(Math.min(100,n+30)),l=d.slice(d.indexOf(".")+1+n);if(/^50*$/.test(l)){let s=d.slice(0,d.indexOf(".")+(n?1+n:0));i=Number(s.replace(".","").slice(-1))%2===0?s:Math.abs(t).toFixed(n)}return i}function _n(t,n=6){if(n===6&&t>=1e-4&&t<1e6){let l=String(t);if(!l.includes("e")&&l.replace(".","").replace(/^0+/,"").length<=6)return l;let s=Math.floor(Math.log10(t));10**s>t?s--:10**(s+1)<=t&&s++;let c=wt(t,5-s);if(c.indexOf(".")<0?c.length<=6:c.indexOf(".")<=6)return c.includes(".")&&(c=c.replace(/0+$/,"").replace(/\\.$/,"")),c}if(t===0)return Object.is(t,-0)?"-0":"0";if(!Number.isFinite(t))return t>0?"inf":t<0?"-inf":"nan";let e=t<0;t=Math.abs(t);let[i,o]=t.toExponential(n-1).split("e"),r=Number(o),d;return r>=-4&&r<n?(d=wt(t,n-1-r),d.includes(".")&&(d=d.replace(/0+$/,"").replace(/\\.$/,""))):d=(i.includes(".")?i.replace(/0+$/,"").replace(/\\.$/,""):i)+"e"+(r<0?"-":"+")+String(Math.abs(r)).padStart(2,"0"),(e?"-":"")+d}var nn=new Map;function v(t,n){let e=nn.get(n);if(!e){if(e=n.match(/^(0?)(\\d*)(,?)(?:\\.(\\d+))?([fgd%]?)$/),!e)throw new Error("fmt spec "+n);nn.set(n,e)}let[,i,o,r,d,l]=e,s,c=t<0||Object.is(t,-0);if(l==="f"||l==="%"){let f=l==="%"?t*100:t;if(s=wt(f,d===void 0?6:Number(d)),c=f>0||f===0&&!Object.is(f,-0)?!1:f<0&&Number(s.replace(/[^1-9]/g,""))!==0?!0:Object.is(f,-0)||f<0,r){let[m,x]=s.split(".");s=St(m)+(x!==void 0?"."+x:"")}l==="%"&&(s+="%")}else if(l==="g"){if(s=_n(Math.abs(t),d===void 0?6:Math.max(1,Number(d))),r){let[f,m]=s.split(".");s=(f.includes("e")?f:St(f))+(m!==void 0?"."+m:"")}}else{if(!Number.isInteger(t))throw new Error("fmt int "+t+" "+n);s=String(Math.abs(t)),r&&(s=St(s))}return c&&(s="-"+s),o&&s.length<Number(o)&&(s=i?c?"-"+s.slice(1).padStart(Number(o)-1,"0"):s.padStart(Number(o),"0"):s.padStart(Number(o))),s}var Yn=/[&<>"\']/,U=t=>Yn.test(t=String(t))?t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#x27;"):t;function N(t){if(!t)return[];let n=t.replace(/^\uFEFF/,"").split(/\\r?\\n/).filter(i=>i.length);if(!n.length)return[];let e=en(n[0]);return n.slice(1).map(i=>{let o=en(i),r={};return e.forEach((d,l)=>r[d]=o[l]===void 0?"":o[l]),r})}function en(t){if(!t.includes(\'"\'))return t.split(",");let n=[],e="",i=!1;for(let o=0;o<t.length;o++){let r=t[o];i?r===\'"\'?t[o+1]===\'"\'?(e+=\'"\',o++):i=!1:e+=r:r===\'"\'?i=!0:r===","?(n.push(e),e=""):e+=r}return n.push(e),n}var Gn={bb:_},{W:at,H:z,L:V,R:pt,T:ut,B:an,MON:Un,PREFIX:ve}=Gn.bb,$={LANG:"zh",EN:!1,JA:!1,KO:!1};function sn(t){Object.assign($,{LANG:t,EN:t==="en",JA:t==="ja",KO:t==="ko"})}var zn=t=>v(t,",");function rn(t){let n=parseInt(t.slice(0,4),10),e=parseInt(t.slice(5),10);return $.EN?`${Un[e-1]} ${n}`:$.JA?`${n}\\u5E74${e}\\u6708`:$.KO?`${n}\\uB144 ${e}\\uC6D4`:`${n} \\u5E74 ${e} \\u6708`}function Vn(t,n,e=4,i=!1){i&&(t=0);let r=(n-t||n||1)/e,d=10**(String(Math.trunc(r)).length-1),l=[1,2,2.5,5,10].map(s=>s*d).find(s=>s>=r);return Math.max(Math.abs(t),Math.abs(n))>=1e4&&(l=[1,2,5,10,20,50,100,200,500,1e3,2e3,5e3,1e4].map(s=>s*1e3).find(s=>s>=l)),t=Math.floor(t/l)*l,n=-Math.floor(-n/l)*l,n===t&&(n=t+l),[t,n,l]}function on(t,n=!1){if(t=Math.trunc(t),t<0)return"\\u2212"+on(-t,n);if(n){if($.EN)return t===0?"0":t>=1e6?`${v(t/1e6,"g")}M`:`${v(t/1e3,"g")}k`;let e=$.JA?"\\u4E07":$.KO?"\\uB9CC":" \\u842C";return t===0?"0":t>=1e6?`${v(t/1e4,"g")}${e}`:`${v(t/1e4,".1f")}${e}`}return zn(t)}function Xn(t,n,e,i){let o="",r=t,d=Math.max(Math.abs(t),Math.abs(n))>=1e4;for(;r<=n+1e-9;)o+=`<line x1="${V}" x2="${at-pt}" y1="${v(i(r),".1f")}" y2="${v(i(r),".1f")}" class="${t<0&&Math.abs(r)<1e-9?"z":"g"}"/><text x="${V-5}" y="${v(i(r)+4,".1f")}" text-anchor="end">${on(r,d)}</text>`,r+=e;return o}function Et(t,n){let e=n.length?Math.max(...n.map(o=>o[0])):0,i="";for(let[o,r,...d]of n){if(d.length){i+=`<text class="xl" x="${v(t(o),".1f")}" y="${z-8}" text-anchor="middle">${r}</text><text class="xs" x="${v(t(o),".1f")}" y="${z-8}" text-anchor="middle">${d[0]}</text>`;continue}i+=`<text x="${v(t(o),".1f")}" y="${z-8}" text-anchor="${o===0&&t(o)-V<12?"start":o===e&&at-pt-t(o)<12?"end":"middle"}">${r}</text>`}return i}function Lt(t,n,e,i,o,r=""){return`<section class="box"><h2>${t}</h2>${n}<p class="tip">${U(o)}</p><svg class="chart bd" viewBox="0 0 ${at} ${z}" role="img" aria-label="${U(i)}">${e}</svg>${r}</section>`}function Tt(t,n,e,i,o=!1,r=null,d=!1){let l=n.flatMap(([,h])=>h.filter(y=>y!=null)).concat(d?[0]:[]),[s,c,f]=Vn(Math.min(...l),Math.max(...l),4,o),m=Math.max(1,t-1),x=h=>V+(at-V-pt-(r?$.EN?44:34:0))*h/m,A=h=>ut+(z-ut-an)*(c-h)/(c-s),S=Xn(s,c,f,A),w=[];for(let[h,y]of n){let D=[],H="M";y.forEach((E,R)=>{if(E==null){H="M";return}D.push(`${H}${v(x(R),".1f")},${v(A(E),".1f")}`),H="L"}),S+=`<path d="${D.join(" ")}" class="line ${h}"/>`;let M=null;y.forEach((E,R)=>{E!=null&&(M=R)}),M!==null&&["b","d","y0"].includes(h)&&(S+=`<circle cx="${v(x(M),".1f")}" cy="${v(A(y[M]),".1f")}" r="4" class="dot ${h}"/>`),r&&M!==null&&h in r&&w.push([A(y[M]),x(M),r[h]])}w.sort((h,y)=>h[0]-y[0]||h[1]-y[1]||(h[2]<y[2]?-1:h[2]>y[2]?1:0));for(let h=1;h<w.length;h++)w[h][0]=Math.max(w[h][0],w[h-1][0]+15);S+=w.map(([h,y,D])=>`<text x="${v(y+8,".1f")}" y="${v(h+4,".1f")}" class="lab">${D}</text>`).join(""),S+=Et(x,e);let j=t>1?x(1)-x(0):at-V-pt;return S+=i.map((h,y)=>`<rect x="${v(x(y)-j/2,".1f")}" y="${ut}" width="${v(j,".1f")}" height="${z-ut-an}" class="hit" tabindex="0" data-tip="${U(h)}"/>`).join(""),S}var Zn={bb:_,ja:ct,ko:dt},X={SCOPES:_t,TAIWAN:Ut,VIEWS:zt,DEST_XY:Vt,AIRPORT_XY:Xt,en:tn,ja:Y,ko:G},{W:dn,H:ln,L:ht,R:un,T:ft,B:cn,MON:Ae,PREFIX:Me}=Zn.bb;var Se=X.SCOPES,u=(t,n,e,i)=>$.EN?n:$.JA?e:$.KO?i:t,g=t=>v(t,","),I=t=>v(t,".1f");function Ct(t){sn(t)}function pn(t){return $.EN?t>=1e6?`${v(t/1e6,".2f")}M`:t>=1e4?`${v(t/1e3,".0f")}k`:g(t):t>=1e4?`${v(t/1e4,",.1f")}${$.JA?"\\u4E07":$.KO?"\\uB9CC":" \\u842C"}`:g(t)}function O(t,n){if(!n)return"";let e=(t-n)/n*100;return`${e>0?"\\u25B2":e<0?"\\u25BC":"\\u25B6"} ${I(Math.abs(e))}%`}function Qn(t){var i,o;let[n,e]=X.en.AIRPORTS[t]||[t,t];return $.EN?e:$.JA?(i=X.ja.AIRPORTS[t])!=null?i:n:$.KO&&(o=X.ko.AIRPORTS[t])!=null?o:n}function fn(t){let n=JSON.parse(t),e=t.indexOf(\'"countries"\'),i=t.indexOf("{",e),o=0,r=i;for(;r<t.length;r++)if(t[r]==="{")o++;else if(t[r]==="}"&&--o===0)break;let d=[],l=/"((?:[^"\\\\]|\\\\.)*)"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"/g,s=t.slice(i+1,r),c;for(;c=l.exec(s);)d.push([JSON.parse(\'"\'+c[1]+\'"\'),JSON.parse(\'"\'+c[2]+\'"\')]);return{width:n.width,height:n.height,list:d}}function hn(t,n,e,i="",o=""){let r="";for(let[l,s]of t.list)r+=`<path data-id="${l}" class="c${l===X.TAIWAN?" tw":""}" d="${s}"/>`;let d=X.VIEWS;return`<div class="wmwrap"><svg class="wm ${i}" id="${n}" viewBox="${d.asia}" data-asia="${d.asia}" data-world="${d.world}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${e}"><rect class="sea" x="-500" y="-500" width="${t.width+1e3}" height="${t.height+1e3}"/><g class="land">${r}</g><g class="ov"></g></svg>${o}</div>`}function mn(t){var d,l,s;let n={};for(let c of N(t["segments.csv"]||"")){let f={};for(let m in c)m!=="period"&&(f[m]=parseInt(c[m],10));n[c.period]=f}let e={};for(let c of N(t["airports.csv"]||""))(e[d=c.period]||(e[d]={}))[c.airport]=parseInt(c.pax,10);let i={};for(let c of N(t["loadfactor.csv"]||"")){if(((l=c.region)!=null?l:"all")!=="all")continue;let f={};for(let m in c)["month","scope","region"].includes(m)||(f[m]=m==="lf"?parseFloat(c[m]):parseInt(c[m],10));(i[s=c.scope]||(i[s]={}))[c.month]=f}let o={};for(let c of Object.keys(t.routes||{}).sort())o[c]=N(t.routes[c]);let r=t["ytd.json"]?JSON.parse(t["ytd.json"]):{};return{seg:n,airports:e,lf:i,routes:o,ytd:r}}function Ot(t,n,e){return`<div class="seg" role="group" ${t}>`+n.map(([i,o])=>`<button type="button" data-k="${i}" aria-pressed="${i===e?"true":"false"}">${o}</button>`).join("")+"</div>"}function te(t,n=4){let e=t/n,i=10**(String(Math.trunc(e)).length-1),o=[1,2,2.5,5,10].map(r=>r*i).find(r=>r>=e);return[0,-Math.floor(-t/o)*o,o]}function ne(t){return t===0?"0":$.EN?t>=1e6?`${v(t/1e6,"g")}M`:`${v(t/1e3,"g")}k`:t>=1e4?`${v(t/1e4,"g")}${$.JA?"\\u4E07":$.KO?"\\uB9CC":" \\u842C"}`:g(t)}function ee(t,n,e,i){let o="",r=t;for(;r<=n+1e-9;)o+=`<line x1="${ht}" x2="${dn-un}" y1="${I(i(r))}" y2="${I(i(r))}" class="g"/><text x="${ht-5}" y="${I(i(r)+4)}" text-anchor="end">${ne(r)}</text>`,r+=e;return o}function ae(t){let n=t.length-1;return t.map((e,i)=>[i,`${parseInt(e.slice(0,4),10)}/${parseInt(e.slice(5),10)}`,e]).filter(([e,,i])=>e===0||e===n||i.slice(5)==="01"&&2<=e&&e<=n-2).map(([e,i])=>[e,i])}function gn(t,n){let e=n.map(m=>t[m].pax_intl+t[m].pax_cross+t[m].pax_dom),[i,o,r]=te(Math.max(...e)),d=(dn-ht-un)/n.length,l=Math.max(2,d*.7),s=m=>ht+d*(m+.5),c=m=>ft+(ln-ft-cn)*(o-m)/(o-i),f=ee(i,o,r,c);return n.forEach((m,x)=>{let A=t[m],S=0;for(let[w,j]of[["pax_intl","i"],["pax_cross","c"],["pax_dom","o"]]){let h=c(S),y=c(S+A[w]);f+=`<rect x="${I(s(x)-l/2)}" y="${I(y)}" width="${I(l)}" height="${I(Math.max(0,h-y-.6))}" class="bar ${j}"/>`,S+=A[w]}}),f+=Et(s,ae(n)),n.forEach((m,x)=>{let A=t[m],S=rn(m),w=u(`${S}\\uFF1A\\u5171 ${g(e[x])} \\u4EBA\\u6B21\\uFF08\\u570B\\u969B ${g(A.pax_intl)}\\u3001\\u5169\\u5CB8 ${g(A.pax_cross)}\\u3001\\u570B\\u5167 ${g(A.pax_dom)}\\uFF09`,`${S}: ${g(e[x])} passengers (international ${g(A.pax_intl)}, mainland China ${g(A.pax_cross)}, domestic ${g(A.pax_dom)})`,`${S}\\uFF1A\\u8A08 ${g(e[x])} \\u4EBA\\uFF08\\u56FD\\u969B\\u7DDA ${g(A.pax_intl)}\\u3001\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA ${g(A.pax_cross)}\\u3001\\u56FD\\u5185\\u7DDA ${g(A.pax_dom)}\\uFF09`,`${S}: \\uCD1D ${g(e[x])}\\uBA85(\\uAD6D\\uC81C\\uC120 ${g(A.pax_intl)}, \\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120 ${g(A.pax_cross)}, \\uAD6D\\uB0B4\\uC120 ${g(A.pax_dom)})`);f+=`<rect x="${I(s(x)-d/2)}" y="${ft}" width="${I(d)}" height="${ln-ft-cn}" class="hit" tabindex="0" data-tip="${U(w)}"/>`}),f}function vn(t,n){let e=`${parseInt(n.slice(0,4),10)-1}-${n.slice(5)}`,i=t[n]||{},o=t[e]||{},r=Object.entries(i).filter(([s,c])=>s!=="ALL"&&c>0).sort((s,c)=>c[1]-s[1]),d=r.length?r[0][1]:1,l="";for(let[s,c]of r){let f=O(c,o[s]),m=f.startsWith("\\u25B2")?"up":f.startsWith("\\u25BC")?"down":"";l+=`<li><span class="nm">${Qn(s)}</span><span class="track"><span class="fill" style="width:${I(c/d*100)}%"></span></span><span class="val">${g(c)}<small class="${m}">${f}</small></span></li>`}return l}var{MON:Nt,PREFIX:se,W:ie,H:re}=_,oe="https://taiwandata.info",xn=t=>v(t,".1f"),mt=JSON.stringify;function $n(t,n){if(!n)return"";let e=(t-n)/n*100;return`<b class="${e>0?"up":e<0?"down":""}">${e>0?"+":e<0?"-":""}${xn(Math.abs(e))}%</b>`}function le(t){let n=parseInt(t.slice(0,4),10),e=parseInt(t.slice(5),10);return $.EN?`${Nt[e-1]} ${n}`:$.JA?`${n}\\u5E74${e}\\u6708`:$.KO?`${n}\\uB144 ${e}\\uC6D4`:`${n} \\u5E74 ${e} \\u6708`}var It=(t,n)=>`${t}-${String(n).padStart(2,"0")}`;function ce(t,n,e,i){let o=[];for(let l=1;l<=e;l++)o.push(It(n,l));let r={};if(o.every(l=>l in t)){for(let l of i)r[l]=o.reduce((s,c)=>s+t[c][l],0);return r}let d=[];for(let l=e+1;l<=12;l++)d.push(It(n,l));if(String(n)in t&&d.every(l=>l in t)){for(let l of i)r[l]=t[String(n)][l]-d.reduce((s,c)=>s+t[c][l],0);return r}return null}function bn(t){var o,r;let n=/[A-Za-z]/.exec(t);if(!n)return[t,t];let e=t.slice(n.index).trim(),i=t.slice(0,n.index).trim();return[(o=Qt[i])!=null?o:i,(r=Zt[e])!=null?r:e]}var de=t=>!["\\u5408\\u8A08","\\u5C0F\\u8A08","\\u7E3D\\u8A08","\\u672A\\u5217\\u660E","\\u5176\\u4ED6"].some(n=>t.includes(n));function yn(t,n="place"){let e=new Map;for(let i of t){let o=parseInt(i.year,10);e.has(o)||e.set(o,new Map),e.get(o).set(i[n],parseInt(i.count,10))}return e}function kn(t){let n=yn(N(t["inbound.csv"])),e=yn(N(t["outbound.csv"])),i=new Map;for(let d of N(t["totals.csv"]))i.set(parseInt(d.year,10),[parseInt(d.inbound||"0",10),parseInt(d.outbound||"0",10)]);let o=new Map,r=new Map;for(let d of N(t["purpose.csv"]))if(d.place.startsWith("\\u7E3D\\u8A08")){let l=parseInt(d.year,10);o.has(l)||o.set(l,new Map),o.get(l).set(d.purpose,parseInt(d.count,10))}for(let d of N(t["ports.csv"]))if(d.place.startsWith("\\u7E3D\\u8A08")){let l=parseInt(d.year,10);r.has(l)||r.set(l,new Map),r.get(l).set(d.port,parseInt(d.count,10))}return{inbound:n,outbound:e,totals:i,purpose:o,port:r}}function K(t){return t instanceof Map?"{"+[...t].map(([n,e])=>mt(String(n))+":"+K(e)).join(",")+"}":mt(t)}function ue(t,n,e,i){var l;let o=[...t].sort((s,c)=>c[1]-s[1]).slice(0,i),r=o.length?o[0][1]:1,d="";for(let[s,c]of o){let f=n?O(c,n.get(s)):"",m=f.startsWith("\\u25B2")?"up":f.startsWith("\\u25BC")?"down":"";d+=`<li><span class="nm">${(l=e.get(s))!=null?l:s}</span><span class="track"><span class="fill" style="width:${xn(c/r*100)}%"></span></span><span class="val">${g(c)}<small class="${m}">${f}</small></span></li>`}return d}function An(t,{inbound:n,outbound:e,totals:i,purpose:o,port:r},{seg:d,airports:l}){var Ht,Bt,Ft,Kt,Rt,Jt,qt;let s=-1/0;for(let[a,[p,b]]of i)p&&b&&a>s&&(s=a);let[c,f]=i.get(s),[m,x]=i.get(s-1)||[0,0],A=i.get(2019),S=(a,p,b,L,C)=>{let J=C&&s>2019?`<div class="yoy">${u("\\u75AB\\u60C5\\u524D 2019 \\u5E74\\u7684","","\\u30B3\\u30ED\\u30CA\\u524D\\u306E2019\\u5E74\\u306E","\\uCF54\\uB85C\\uB098 \\uC774\\uC804 2019\\uB144 \\uB300\\uBE44")} <b>${v(b/C*100,".0f")}%</b>${u(""," of the 2019 (pre-Covid) level","","")}</div>`:"";return`<div><div class="k"><i style="background:var(--${p})"></i>${a}</div><div class="v">${g(b)}<small>${u("\\u4EBA\\u6B21","","\\u4EBA","\\uBA85")}</small></div><div class="yoy">${u("\\u6BD4\\u524D\\u4E00\\u5E74","vs previous year","\\u524D\\u5E74\\u6BD4","\\uC804\\uB144 \\uB300\\uBE44")} <b>${O(b,L)}</b></div>${J}</div>`},w=`<section class="box"><h2>${u(`${s} \\u5E74\\u5168\\u5E74`,`Full year ${s}`,`${s}\\u5E74\\uFF08\\u901A\\u5E74\\uFF09`,`${s}\\uB144(\\uC5F0\\uAC04)`)}</h2><div class="duo">`+S(u("\\u4F86\\u53F0\\u65C5\\u5BA2","Visitors to Taiwan","\\u8A2A\\u53F0\\u5BA2","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D"),"in",c,m,A&&A[0])+S(u("\\u570B\\u4EBA\\u51FA\\u570B","Outbound trips by Taiwanese","\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD","\\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790"),"out",f,x,A&&A[1])+`</div><p class="note">${u("\\u89C0\\u5149\\u7F72\\u6BCF\\u5E74\\u516C\\u5E03\\u4E00\\u6B21\\u5168\\u5E74\\u7D71\\u8A08\\u3002","Published once a year by the Tourism Administration.","\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72\\u304C\\u5E741\\u56DE\\u3001\\u901A\\u5E74\\u306E\\u7D71\\u8A08\\u3092\\u767A\\u8868\\u3057\\u307E\\u3059\\u3002","\\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C\\uAC00 1\\uB144\\uC5D0 \\uD55C \\uBC88 \\uC5F0\\uAC04 \\uD1B5\\uACC4\\uB97C \\uBC1C\\uD45C\\uD569\\uB2C8\\uB2E4.")}</p></section>`,j="",h="",y="",D="",H=Object.keys(d).filter(a=>a.length===7).sort();if(H.length){let a=H[H.length-1],p=parseInt(a.slice(0,4),10),b=parseInt(a.slice(5),10),L=[[u("\\u570B\\u969B","International","\\u56FD\\u969B\\u7DDA","\\uAD6D\\uC81C\\uC120"),"intl","pax_intl"],[u("\\u5169\\u5CB8","Mainland China","\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA","\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120"),"cross","pax_cross"],[u("\\u570B\\u5167","Domestic","\\u56FD\\u5185\\u7DDA","\\uAD6D\\uB0B4\\uC120"),"dom","pax_dom"]],C=["pax",...L.map(k=>k[2])],J=(k,W,vt)=>{let Rn=$n(k.pax,W&&W.pax),Jn=\'<dl class="split">\'+L.map(([qn,Wn,$t])=>`<div><dt><i style="background:var(--${Wn})"></i>${qn}</dt><dd>${pn(k[$t])}${W?"<small>"+$n(k[$t],W[$t])+"</small>":""}</dd></div>`).join("")+"</dl>";return`<div class="big">${g(k.pax)}<small>${u("\\u4EBA\\u6B21","","\\u4EBA","\\uBA85")}</small></div><div class="yoy">${vt} ${Rn||u("\\uFF08\\u53BB\\u5E74\\u8CC7\\u6599\\u5C1A\\u672A\\u6536\\u9304\\uFF09","(no data for last year yet)","\\uFF08\\u524D\\u5E74\\u306E\\u30C7\\u30FC\\u30BF\\u306F\\u672A\\u53CE\\u9332\\uFF09","(\\uC804\\uB144 \\uB370\\uC774\\uD130\\uB294 \\uC544\\uC9C1 \\uC5C6\\uC74C)")}</div>${Jn}`},Wt=k=>d[`${parseInt(k.slice(0,4),10)-1}-${k.slice(5)}`],ot=H.filter(k=>Wt(k));ot.length||(ot=[a]);let Bn=ot.map(k=>`<div data-mpane="${k}"${k===a?"":" hidden"}>${J(d[k],Wt(k),u("\\u6BD4\\u53BB\\u5E74\\u540C\\u6708","vs same month last year","\\u524D\\u5E74\\u540C\\u6708\\u6BD4","\\uC804\\uB144 \\uB3D9\\uC6D4 \\uB300\\uBE44"))}</div>`).join(""),Fn=ot.slice().reverse().map(k=>`<option value="${k}"${k===a?" selected":""}>${le(k)}</option>`).join("");j=`<section class="box"><h2><select id="mpick" aria-label="${u("\\u6708\\u4EFD","Month","\\u6708","\\uC6D4")}">${Fn}</select>${u("\\u30FB\\u5168\\u53F0\\u6A5F\\u5834\\u65C5\\u5BA2"," \\xB7 airport passengers in Taiwan","\\u30FB\\u53F0\\u6E7E\\u306E\\u7A7A\\u6E2F\\u306E\\u65C5\\u5BA2\\u6570"," \\xB7 \\uB300\\uB9CC \\uACF5\\uD56D \\uC5EC\\uAC1D \\uC218")}</h2>${Bn}<p class="note">${u("\\u542B\\u5165\\u5883\\u3001\\u51FA\\u5883\\u53CA\\u904E\\u5883\\u65C5\\u5BA2\\uFF1B\\u6C11\\u822A\\u5C40\\u6BCF\\u6708\\u516C\\u5E03\\u3002","Arrivals, departures and transit; published monthly by the Civil Aeronautics Administration.","\\u5230\\u7740\\u30FB\\u51FA\\u767A\\u30FB\\u4E57\\u308A\\u7D99\\u304E\\u306E\\u65C5\\u5BA2\\u3092\\u542B\\u3080\\u3002\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u304C\\u6BCE\\u6708\\u767A\\u8868\\u3002","\\uB3C4\\uCC29\\xB7\\uCD9C\\uBC1C\\xB7\\uD658\\uC2B9 \\uC5EC\\uAC1D \\uD3EC\\uD568. \\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D\\uC774 \\uB9E4\\uC6D4 \\uBC1C\\uD45C.")}</p></section>`;let gt=[];for(let k=1;k<=b;k++)gt.push(It(p,k));let lt=null;if(gt.every(k=>k in d)){lt={};for(let k of C)lt[k]=gt.reduce((W,vt)=>W+d[vt][k],0)}lt&&(D=`<section class="box"><h2>${u(`${p} \\u5E74 1\\uFF5E${b} \\u6708\\u7D2F\\u8A08\\u30FB\\u5168\\u53F0\\u6A5F\\u5834\\u65C5\\u5BA2`,`Year to date (Jan\\u2013${Nt[b-1]} ${p}): airport passengers`,`${p}\\u5E741\\uFF5E${b}\\u6708\\u306E\\u7D2F\\u8A08\\u30FB\\u53F0\\u6E7E\\u306E\\u7A7A\\u6E2F\\u306E\\u65C5\\u5BA2\\u6570`,`${p}\\uB144 1~${b}\\uC6D4 \\uB204\\uACC4 \\xB7 \\uB300\\uB9CC \\uACF5\\uD56D \\uC5EC\\uAC1D \\uC218`)}</h2>`+J(lt,ce(d,p-1,b,C),u("\\u6BD4\\u53BB\\u5E74\\u540C\\u671F","vs same period last year","\\u524D\\u5E74\\u540C\\u671F\\u6BD4","\\uC804\\uB144 \\uB3D9\\uAE30 \\uB300\\uBE44"))+`<p class="note">${u("\\u4ECA\\u5E74\\u5230\\u6700\\u65B0\\u6708\\u4EFD\\u7684\\u5408\\u8A08\\u3002","Total from January to the latest month.","1\\u6708\\u304B\\u3089\\u6700\\u65B0\\u6708\\u307E\\u3067\\u306E\\u5408\\u8A08\\u3002","1\\uC6D4\\uBD80\\uD130 \\uCD5C\\uC2E0 \\uC6D4\\uAE4C\\uC9C0\\uC758 \\uD569\\uACC4.")}</p></section>`),h=`<section class="box"><h2>${u(`\\u5404\\u6A5F\\u5834\\u65C5\\u5BA2\\uFF08${p} \\u5E74 ${b} \\u6708\\uFF09`,`Passengers by airport (${Nt[b-1]} ${p})`,`\\u7A7A\\u6E2F\\u5225\\u306E\\u65C5\\u5BA2\\u6570\\uFF08${p}\\u5E74${b}\\u6708\\uFF09`,`\\uACF5\\uD56D\\uBCC4 \\uC5EC\\uAC1D \\uC218(${p}\\uB144 ${b}\\uC6D4)`)}</h2><p class="note" style="margin:0 0 6px">${u("\\u53F3\\u908A\\u662F\\u6BD4\\u53BB\\u5E74\\u540C\\u6708","Right: change vs. the same month last year","\\u53F3\\u5074\\u306F\\u524D\\u5E74\\u540C\\u6708\\u6BD4","\\uC624\\uB978\\uCABD\\uC740 \\uC804\\uB144 \\uB3D9\\uC6D4 \\uB300\\uBE44")}</p><ul class="hbars in">${vn(l,a)}</ul></section>`;let Kn=H.slice(-24);y=`<section class="box"><h2>${u("\\u6BCF\\u6708\\u6A5F\\u5834\\u65C5\\u5BA2","Airport passengers per month","\\u7A7A\\u6E2F\\u306E\\u6708\\u5225\\u65C5\\u5BA2\\u6570","\\uACF5\\uD56D \\uC6D4\\uBCC4 \\uC5EC\\uAC1D \\uC218")}</h2><p class="legend"><i class="sq" style="background:var(--intl)"></i>${u("\\u570B\\u969B","International","\\u56FD\\u969B\\u7DDA","\\uAD6D\\uC81C\\uC120")}<i class="sq" style="background:var(--cross)"></i>${u("\\u5169\\u5CB8","Mainland China","\\u4E2D\\u56FD\\u5927\\u9678\\u7DDA","\\uC911\\uAD6D \\uBCF8\\uD1A0 \\uB178\\uC120")}<i class="sq" style="background:var(--dom)"></i>${u("\\u570B\\u5167","Domestic","\\u56FD\\u5185\\u7DDA","\\uAD6D\\uB0B4\\uC120")}</p><p class="tip">${u("\\u6ED1\\u904E\\u6216\\u9EDE\\u9577\\u689D\\u770B\\u7576\\u6708\\u6578\\u5B57","Hover or tap a bar to see that month","\\u68D2\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u305D\\u306E\\u6708\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uB9C9\\uB300\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uD574\\uB2F9 \\uC6D4\\uC758 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")}</p><svg class="chart bd" viewBox="0 0 ${ie} ${re}" role="img" aria-label="${u("\\u6BCF\\u6708\\u6A5F\\u5834\\u65C5\\u5BA2\\u4EBA\\u6B21","Airport passengers per month","\\u7A7A\\u6E2F\\u306E\\u6708\\u5225\\u65C5\\u5BA2\\u6570","\\uACF5\\uD56D \\uC6D4\\uBCC4 \\uC5EC\\uAC1D \\uC218")}">${gn(d,Kn)}</svg></section>`}let M=[...i.keys()].sort((a,p)=>a-p).filter(a=>a>=1990&&a<=s),E=a=>i.get(a),R=M.map(a=>u(`${a} \\u5E74\\uFF1A\\u4F86\\u53F0 ${g(E(a)[0])}\\u3001\\u51FA\\u570B ${g(E(a)[1])}`,`${a}: ${g(E(a)[0])} visitors, ${g(E(a)[1])} trips abroad`,`${a}\\u5E74\\uFF1A\\u8A2A\\u53F0 ${g(E(a)[0])}\\u3001\\u51FA\\u56FD ${g(E(a)[1])}`,`${a}\\uB144: \\uBC29\\uBB38 ${g(E(a)[0])}, \\uCD9C\\uAD6D ${g(E(a)[1])}`)),Mn=M.map((a,p)=>[p,String(a),a]).filter(([a,,p])=>p%10===0&&p<M[M.length-1]-4||a===M.length-1).map(([a,p])=>[a,p]),Sn=Lt(u(`\\u6B77\\u5E74\\u4F86\\u53F0\\u8207\\u51FA\\u570B\\u4EBA\\u6B21\\uFF08${M[0]}\\uFF5E${s}\\uFF09`,`Visitors and trips abroad, ${M[0]}\\u2013${s}`,`\\u8A2A\\u53F0\\u5BA2\\u6570\\u3068\\u51FA\\u56FD\\u8005\\u6570\\u306E\\u63A8\\u79FB\\uFF08${M[0]}\\uFF5E${s}\\u5E74\\uFF09`,`\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D\\uACFC \\uCD9C\\uAD6D\\uC790 \\uCD94\\uC774(${M[0]}~${s}\\uB144)`),`<p class="legend"><span class="k b"></span>${u("\\u4F86\\u53F0\\u65C5\\u5BA2","Visitors to Taiwan","\\u8A2A\\u53F0\\u5BA2","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D")}<span class="k d"></span>${u("\\u570B\\u4EBA\\u51FA\\u570B","Outbound trips","\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD","\\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790")}</p>`,Tt(M.length,[["b",M.map(a=>E(a)[0])],["d",M.map(a=>E(a)[1])]],Mn,R,!0),u("\\u6B77\\u5E74\\u4F86\\u53F0\\u65C5\\u5BA2\\u8207\\u570B\\u4EBA\\u51FA\\u570B\\u4EBA\\u6B21\\u6298\\u7DDA\\u5716","Visitors to Taiwan and trips abroad by year","\\u8A2A\\u53F0\\u5BA2\\u6570\\u3068\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD\\u8005\\u6570\\u306E\\u63A8\\u79FB\\u306E\\u6298\\u308C\\u7DDA\\u30B0\\u30E9\\u30D5","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D\\uACFC \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790 \\uC5F0\\uB3C4\\uBCC4 \\uAEBE\\uC740\\uC120 \\uADF8\\uB798\\uD504"),u("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5E74\\u6578\\u5B57","Hover or tap the chart to see each year","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u5E74\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC5F0\\uB3C4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")).replaceAll(" \\u842C<","\\u842C<"),wn={China:"Mainland China",Korea:"South Korea"},B=new Map;for(let a of[n,e])for(let[,p]of a)for(let b of p.keys()){let[L,C]=bn(b);B.set(b,$.EN?(Ht=wn[C])!=null?Ht:C:$.JA?(Bt=Y.PLACES[L])!=null?Bt:L:$.KO&&(Ft=G.PLACES[L])!=null?Ft:L)}for(let a in kt)B.set(a,$.EN?kt[a]:$.JA?(Kt=Y.PURPOSE[a])!=null?Kt:a:$.KO&&(Rt=G.PURPOSE[a])!=null?Rt:a);for(let a in At){let[p,b]=At[a];B.set(a,$.EN?b:$.JA?(Jt=Y.PORT[a])!=null?Jt:p:$.KO&&(qt=G.PORT[a])!=null?qt:p)}let jt=a=>{let p=new Map;for(let[b,L]of a)p.set(b,new Map([...L].filter(([C])=>de(C))));return p},F=jt(n),Z=jt(e),En=[...F.keys()].filter(a=>Z.has(a)).sort((a,p)=>p-a),Ln=`<div class="yearpick"><label for="ypick">${u("\\u770B\\u54EA\\u4E00\\u5E74\\uFF1A","Year:","\\u5E74\\u3092\\u9078\\u629E\\uFF1A","\\uC5F0\\uB3C4:")}</label><select id="ypick">`+En.map(a=>`<option value="${a}"${a===s?" selected":""}>${a}</option>`).join("")+`</select><span>${u("\\u4E0B\\u9762\\u56DB\\u5F35\\u5716\\u8DDF\\u8457\\u63DB\\uFF1B\\u53F3\\u908A\\u662F\\u6BD4\\u524D\\u4E00\\u5E74","Applies to the four charts below. Right column: change vs. the previous year.","\\u4E0B\\u306E4\\u3064\\u306E\\u30B0\\u30E9\\u30D5\\u304C\\u5207\\u308A\\u66FF\\u308F\\u308A\\u307E\\u3059\\u3002\\u53F3\\u5074\\u306F\\u524D\\u5E74\\u6BD4","\\uC544\\uB798 4\\uAC1C \\uADF8\\uB798\\uD504\\uAC00 \\uBC14\\uB01D\\uB2C8\\uB2E4. \\uC624\\uB978\\uCABD\\uC740 \\uC804\\uB144 \\uB300\\uBE44")}</span></div>`,st=(a,p,b,L,C,J="")=>`<section class="box"><h2>${a}${u("\\uFF08"," (","\\uFF08"," (")}<span class="j-year">${s}</span>${u("\\uFF09",")","\\uFF09",")")}</h2><ul class="hbars ${L}" data-set="${p}" data-n="${C}">${ue(b.get(s)||new Map,b.get(s-1),B,C)}</ul>`+(J?`<p class="note">${J}</p>`:"")+"</section>",it=[st(u("\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90","Visitor origins","\\u8A2A\\u53F0\\u5BA2\\u306E\\u5C45\\u4F4F\\u56FD\\u30FB\\u5730\\u57DF","\\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED"),"in",F,"in",15,u("\\u4F9D\\u65C5\\u5BA2\\u5C45\\u4F4F\\u5730\\u3002","By country of residence.","\\u65C5\\u5BA2\\u306E\\u5C45\\u4F4F\\u5730\\u5225\\u3002","\\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC\\uC9C0\\uBCC4.")),st(u("\\u51FA\\u570B\\u76EE\\u7684\\u5730","Destinations abroad","\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148","\\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0"),"out",Z,"out",15,u("\\u4F9D\\u51FA\\u570B\\u5F8C\\u7B2C\\u4E00\\u7AD9\\u62B5\\u9054\\u7684\\u5730\\u65B9\\u3002","By first destination after leaving Taiwan.","\\u51FA\\u56FD\\u5F8C\\u306B\\u6700\\u521D\\u306B\\u5230\\u7740\\u3057\\u305F\\u56FD\\u30FB\\u5730\\u57DF\\u5225\\u3002","\\uCD9C\\uAD6D \\uD6C4 \\uCC98\\uC74C \\uB3C4\\uCC29\\uD55C \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED\\uBCC4.")),st(u("\\u4F86\\u53F0\\u76EE\\u7684","Purpose of visit","\\u8A2A\\u53F0\\u76EE\\u7684","\\uBC29\\uBB38 \\uBAA9\\uC801"),"purpose",o,"in",8),st(u("\\u5165\\u5883\\u5730\\u9EDE","Ports of entry","\\u5165\\u56FD\\u5730\\u70B9","\\uC785\\uAD6D \\uC9C0\\uC810"),"port",r,"in",6)],Q=[...F.get(s)||new Map].sort((a,p)=>p[1]-a[1]).slice(0,5),P=[];for(let a=s-10;a<=s;a++)F.has(a)&&P.push(a);let Tn=Q.map(([a],p)=>[`c${p}`,P.map(b=>{var L;return(L=F.get(b).get(a))!=null?L:null})]);R=P.map(a=>u(`${a} \\u5E74\\uFF1A`,`${a}: `,`${a}\\u5E74\\uFF1A`,`${a}\\uB144: `)+Q.map(([p])=>{var b;return`${B.get(p)} ${g((b=F.get(a).get(p))!=null?b:0)}`}).join(u("\\u3001",", ","\\u3001",", ")));let Cn=Mt.map((a,p)=>`.bd .line.c${p} { stroke:${a}; }`).join(""),On=\'<p class="legend">\'+Q.map(([a],p)=>`<span class="sw" style="border-color:${Mt[p]}"></span>${B.get(a)}`).join("")+"</p>";it.push(Lt(u(`\\u524D\\u4E94\\u5927\\u4F86\\u6E90\\u5730\\uFF1A\\u8FD1 ${P.length} \\u5E74`,`Top five source markets, last ${P.length} years`,`\\u8A2A\\u53F0\\u5BA2\\u306E\\u4E0A\\u4F4D5\\u304B\\u56FD\\u30FB\\u5730\\u57DF\\uFF1A\\u76F4\\u8FD1${P.length}\\u5E74`,`\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D \\uC0C1\\uC704 5\\uAC1C \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED: \\uCD5C\\uADFC ${P.length}\\uB144`),On,Tt(P.length,Tn,P.map((a,p)=>[p,String(a)]).filter(([a])=>a%2===0||a===P.length-1),R,!0),u("\\u524D\\u4E94\\u5927\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90\\u5730\\u6B77\\u5E74\\u4EBA\\u6B21","Visitors from the top five markets by year","\\u8A2A\\u53F0\\u5BA2\\u306E\\u4E0A\\u4F4D5\\u304B\\u56FD\\u30FB\\u5730\\u57DF\\u306E\\u63A8\\u79FB","\\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D \\uC0C1\\uC704 5\\uAC1C \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED \\uCD94\\uC774"),u("\\u6ED1\\u904E\\u6216\\u9EDE\\u5716\\u770B\\u6BCF\\u5E74\\u6578\\u5B57","Hover or tap the chart to see each year","\\u30B0\\u30E9\\u30D5\\u306B\\u30AB\\u30FC\\u30BD\\u30EB\\u3092\\u5408\\u308F\\u305B\\u308B\\u304B\\u30BF\\u30C3\\u30D7\\u3059\\u308B\\u3068\\u3001\\u5404\\u5E74\\u306E\\u6570\\u5024\\u3092\\u8868\\u793A","\\uADF8\\uB798\\uD504\\uC5D0 \\uB9C8\\uC6B0\\uC2A4\\uB97C \\uC62C\\uB9AC\\uAC70\\uB098 \\uD0ED\\uD558\\uBA74 \\uC5F0\\uB3C4\\uBCC4 \\uC218\\uCE58\\uB97C \\uBCFC \\uC218 \\uC788\\uC2B5\\uB2C8\\uB2E4")));let q=[...F.keys()].filter(a=>Z.has(a)).sort((a,p)=>a-p),Dt=new Map,Pt=new Map;for(let a of q)for(let p of[...F.get(a).keys(),...Z.get(a).keys()]){let b=bn(p)[0];b in xt&&Dt.set(p,xt[b]),b in yt&&Pt.set(p,yt[b])}let Nn=[u("100 \\u842C\\u4EE5\\u4E0A","1M+","100\\u4E07\\u4EE5\\u4E0A","100\\uB9CC \\uC774\\uC0C1"),u("30\\uFF5E100 \\u842C","300k\\u20131M","30\\uFF5E100\\u4E07","30\\uB9CC~100\\uB9CC"),u("10\\uFF5E30 \\u842C","100k\\u2013300k","10\\uFF5E30\\u4E07","10\\uB9CC~30\\uB9CC"),u("3\\uFF5E10 \\u842C","30k\\u2013100k","3\\uFF5E10\\u4E07","3\\uB9CC~10\\uB9CC"),u("1\\uFF5E3 \\u842C","10k\\u201330k","1\\uFF5E3\\u4E07","1\\uB9CC~3\\uB9CC"),u("1 \\u842C\\u4EE5\\u4E0B","under 10k","1\\u4E07\\u672A\\u6E80","1\\uB9CC \\uBBF8\\uB9CC")],In=["#1f3f66","#2f5b8f","#4e79a7","#7fa3c8","#aec7e0","#d6e3f0"],jn=`<section class="box" id="tmap"><h2>${u("\\u4E16\\u754C\\u5730\\u5716\\uFF1A\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90\\u8207\\u51FA\\u570B\\u76EE\\u7684\\u5730","World map: visitor origins and destinations abroad","\\u4E16\\u754C\\u5730\\u56F3\\uFF1A\\u8A2A\\u53F0\\u5BA2\\u306E\\u5C45\\u4F4F\\u56FD\\u3068\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148","\\uC138\\uACC4 \\uC9C0\\uB3C4: \\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC\\uAD6D\\uACFC \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0")}</h2>`+Ot(\'data-tmdir aria-label="\'+u("\\u65B9\\u5411","Direction","\\u65B9\\u5411","\\uBC29\\uD5A5")+\'"\',[["in",u("\\u4F86\\u53F0\\u65C5\\u5BA2\\u4F86\\u6E90","Visitor origins","\\u8A2A\\u53F0\\u5BA2\\u306E\\u5C45\\u4F4F\\u56FD","\\uBC29\\uBB38\\uAC1D \\uAC70\\uC8FC\\uAD6D")],["out",u("\\u51FA\\u570B\\u76EE\\u7684\\u5730","Destinations abroad","\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148","\\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0")]],"in")+Ot(\'data-wmview aria-label="\'+u("\\u5730\\u5716\\u7BC4\\u570D","Map view","\\u5730\\u56F3\\u306E\\u7BC4\\u56F2","\\uC9C0\\uB3C4 \\uBC94\\uC704")+\'"\',[["asia",u("\\u4E9E\\u6D32","Asia","\\u30A2\\u30B8\\u30A2","\\uC544\\uC2DC\\uC544")],["world",u("\\u5168\\u7403","World","\\u4E16\\u754C","\\uC138\\uACC4")]],"asia")+hn(t,"tm-map",u("\\u5404\\u570B\\u65C5\\u5BA2\\u4EBA\\u6578\\u4E16\\u754C\\u5730\\u5716","World map of travellers by country","\\u56FD\\u5225\\u65C5\\u5BA2\\u6570\\u306E\\u4E16\\u754C\\u5730\\u56F3","\\uAD6D\\uAC00\\uBCC4 \\uC5EC\\uD589\\uAC1D \\uC218 \\uC138\\uACC4 \\uC9C0\\uB3C4"),"",\'<div class="tm-year" id="tm-year"></div>\')+`<div class="play"><button type="button" id="tm-play">${u("\\u25B6 \\u64AD\\u653E","\\u25B6 Play","\\u25B6 \\u518D\\u751F","\\u25B6 \\uC7AC\\uC0DD")}</button><input type="range" id="tm-slider" min="${q[0]}" max="${q[q.length-1]}" step="1" value="${s}" aria-label="${u("\\u5E74\\u4EFD","Year","\\u5E74","\\uC5F0\\uB3C4")}"></div><div class="wmleg"><span>`+u("\\u4EBA\\u6B21\\uFF1A","Travellers:","\\u4EBA\\u6570\\uFF1A","\\uC778\\uC6D0:")+"</span>"+Nn.map((a,p)=>`<span><i class="tm-sw" data-i="${p}" style="background:${In[p]}"></i>${a}</span>`).join("")+`</div><div class="wminfo" id="tm-info" aria-live="polite"></div><p class="note">${u("\\u89C0\\u5149\\u7F72\\u6BCF\\u5E74\\u7D71\\u8A08\\uFF1A\\u4F86\\u53F0\\u4F9D\\u5C45\\u4F4F\\u5730\\uFF0C\\u51FA\\u570B\\u4F9D\\u7B2C\\u4E00\\u7AD9\\u62B5\\u9054\\u5730\\u3002\\u7070\\u8272\\u662F\\u6C92\\u6709\\u55AE\\u7368\\u7D71\\u8A08\\u7684\\u570B\\u5BB6\\uFF1B\\u9999\\u6E2F\\u3001\\u6FB3\\u9580\\u7B49\\u5C0F\\u5730\\u65B9\\u756B\\u6210\\u5713\\u9EDE\\u3002","Tourism Administration yearly figures: visitors by country of residence, trips abroad by first destination. Grey countries are not counted separately; small places such as Hong Kong and Macau are shown as dots.","\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72\\u306E\\u5E74\\u9593\\u7D71\\u8A08\\uFF1A\\u8A2A\\u53F0\\u5BA2\\u306F\\u5C45\\u4F4F\\u5730\\u5225\\u3001\\u51FA\\u56FD\\u8005\\u306F\\u6700\\u521D\\u306E\\u5230\\u7740\\u5730\\u5225\\u3002\\u7070\\u8272\\u306F\\u500B\\u5225\\u306B\\u96C6\\u8A08\\u3055\\u308C\\u3066\\u3044\\u306A\\u3044\\u56FD\\u3067\\u3059\\u3002\\u9999\\u6E2F\\u30FB\\u30DE\\u30AB\\u30AA\\u306A\\u3069\\u5C0F\\u3055\\u306A\\u5730\\u57DF\\u306F\\u5186\\u3067\\u8868\\u793A\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002","\\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C \\uC5F0\\uAC04 \\uD1B5\\uACC4: \\uBC29\\uBB38\\uAC1D\\uC740 \\uAC70\\uC8FC\\uC9C0\\uBCC4, \\uCD9C\\uAD6D\\uC790\\uB294 \\uCCAB \\uB3C4\\uCC29\\uC9C0\\uBCC4. \\uD68C\\uC0C9\\uC740 \\uB530\\uB85C \\uC9D1\\uACC4\\uB418\\uC9C0 \\uC54A\\uC740 \\uB098\\uB77C\\uC785\\uB2C8\\uB2E4. \\uD64D\\uCF69\\xB7\\uB9C8\\uCE74\\uC624\\uCC98\\uB7FC \\uC791\\uC740 \\uC9C0\\uC5ED\\uC740 \\uC6D0\\uC73C\\uB85C \\uD45C\\uC2DC\\uD588\\uC2B5\\uB2C8\\uB2E4.")}</p></section>`,Dn=new Map(q.filter(a=>i.has(a)).map(a=>[a,i.get(a)])),Pn=`{"names":${K(B)},"in":${K(F)},"out":${K(Z)},"purpose":${K(o)},"port":${K(r)},"iso":${K(Dt)},"dot":{${[...Pt].map(([a,p])=>mt(a)+":"+p).join(",")}},"years":${mt(q)},"tot":${K(Dn)}}`,rt=$.EN||$.KO?Q.slice(0,3).map(([a])=>B.get(a)).join(", "):Q.slice(0,3).map(([a])=>B.get(a)).join("\\u3001"),tt,nt,et;$.EN?(tt=`Taiwan Tourism and Travellers ${s}: ${v(c/1e6,".2f")}M Visitors, ${v(f/1e6,".2f")}M Trips Abroad | Taiwan Data`,nt=`Taiwan welcomed ${g(c)} visitors in ${s} (${O(c,m)}) and Taiwanese made ${g(f)} trips abroad (${O(f,x)}). Top markets: ${rt}. Visitors by country, purpose and port of entry, destinations of Taiwanese travellers, and trends since ${M[0]}.`,et=`<div>Sources: Tourism Administration, Ministry of Transportation and Communications, tourism statistics open data (yearly); monthly airport passengers from the Civil Aeronautics Administration. Checked daily.</div>\n    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>`):$.JA?(tt=`\\u53F0\\u6E7E\\u306E\\u65C5\\u5BA2\\u6570\\uFF1A${s}\\u5E74\\u306E\\u8A2A\\u53F0\\u5BA2 ${v(c/1e4,",.0f")}\\u4E07\\u4EBA\\u3001\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD ${v(f/1e4,",.0f")}\\u4E07\\u4EBA\\uFF5CTaiwan Data`,nt=`\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72\\u306E\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${s}\\u5E74\\u306E\\u8A2A\\u53F0\\u5BA2\\u306F ${g(c)}\\u4EBA\\uFF08${O(c,m)}\\uFF09\\u3001\\u53F0\\u6E7E\\u4EBA\\u306E\\u51FA\\u56FD\\u8005\\u306F ${g(f)}\\u4EBA\\uFF08${O(f,x)}\\uFF09\\u3002\\u7A7A\\u6E2F\\u5225\\u306E\\u65C5\\u5BA2\\u6570\\u3001\\u4E3B\\u306A\\u5C45\\u4F4F\\u56FD\\u30FB\\u5730\\u57DF\\uFF08${rt}\\uFF09\\u3001\\u8A2A\\u53F0\\u76EE\\u7684\\u3001\\u5165\\u56FD\\u5730\\u70B9\\u3001\\u53F0\\u6E7E\\u304B\\u3089\\u306E\\u6E21\\u822A\\u5148\\u3001${M[0]}\\u5E74\\u4EE5\\u964D\\u306E\\u63A8\\u79FB\\u3002`,et=`<div>\\u51FA\\u5178\\uFF1A\\u4EA4\\u901A\\u90E8\\u89B3\\u5149\\u7F72 \\u89B3\\u5149\\u7D71\\u8A08\\u30AA\\u30FC\\u30D7\\u30F3\\u30C7\\u30FC\\u30BF\\uFF08\\u5E74\\u6B21\\uFF09\\u3001\\u7A7A\\u6E2F\\u306E\\u6708\\u5225\\u65C5\\u5BA2\\u6570\\u306F\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u3002\\u6BCE\\u65E5\\u78BA\\u8A8D\\u3057\\u3066\\u3044\\u307E\\u3059\\u3002</div>\n    <div>${ct.FOOT}</div>`):$.KO?(tt=`\\uB300\\uB9CC \\uC5EC\\uAC1D \\uC218: ${s}\\uB144 \\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D ${v(c/1e4,",.0f")}\\uB9CC \\uBA85, \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D ${v(f/1e4,",.0f")}\\uB9CC \\uBA85 | Taiwan Data`,nt=`\\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C \\uCD5C\\uC2E0 \\uD1B5\\uACC4: ${s}\\uB144 \\uB300\\uB9CC \\uBC29\\uBB38\\uAC1D\\uC740 ${g(c)}\\uBA85(${O(c,m)}), \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D\\uC790\\uB294 ${g(f)}\\uBA85(${O(f,x)}). \\uACF5\\uD56D\\uBCC4 \\uC5EC\\uAC1D \\uC218, \\uC8FC\\uC694 \\uAC70\\uC8FC \\uAD6D\\uAC00\\xB7\\uC9C0\\uC5ED(${rt}), \\uBC29\\uBB38 \\uBAA9\\uC801, \\uC785\\uAD6D \\uC9C0\\uC810, \\uB300\\uB9CC\\uC778 \\uCD9C\\uAD6D \\uBAA9\\uC801\\uC9C0, ${M[0]}\\uB144 \\uC774\\uD6C4 \\uCD94\\uC774.`,et=`<div>\\uCD9C\\uCC98: \\uAD50\\uD1B5\\uBD80 \\uAD00\\uAD11\\uC11C \\uAD00\\uAD11\\uD1B5\\uACC4 \\uACF5\\uACF5\\uB370\\uC774\\uD130(\\uC5F0\\uAC04), \\uACF5\\uD56D \\uC6D4\\uBCC4 \\uC5EC\\uAC1D \\uC218\\uB294 \\uAD50\\uD1B5\\uBD80 \\uBBFC\\uC6A9\\uD56D\\uACF5\\uAD6D. \\uB9E4\\uC77C \\uD655\\uC778\\uD569\\uB2C8\\uB2E4.</div>\n    <div>${dt.FOOT}</div>`):(tt=`\\u53F0\\u7063\\u65C5\\u5BA2\\u4EBA\\u6B21\\uFF1A${s} \\u5E74\\u4F86\\u53F0 ${v(c/1e4,",.0f")} \\u842C\\u4EBA\\u6B21\\u3001\\u51FA\\u570B ${v(f/1e4,",.0f")} \\u842C\\u4EBA\\u6B21\\uFF5CTaiwan Data \\u53F0\\u7063\\u6578\\u64DA`,nt=`\\u89C0\\u5149\\u7F72\\u6700\\u65B0\\u7D71\\u8A08\\uFF1A${s} \\u5E74\\u4F86\\u53F0\\u65C5\\u5BA2 ${g(c)} \\u4EBA\\u6B21\\uFF08${O(c,m)}\\uFF09\\uFF0C\\u570B\\u4EBA\\u51FA\\u570B ${g(f)} \\u4EBA\\u6B21\\uFF08${O(f,x)}\\uFF09\\u3002\\u5404\\u6A5F\\u5834\\u65C5\\u5BA2\\u3001\\u4E3B\\u8981\\u4F86\\u6E90\\u5730${rt}\\uFF1B\\u4F86\\u53F0\\u76EE\\u7684\\u3001\\u5165\\u5883\\u6E2F\\u53E3\\u3001\\u570B\\u4EBA\\u51FA\\u570B\\u76EE\\u7684\\u5730\\u8207 ${M[0]} \\u5E74\\u4EE5\\u4F86\\u8DA8\\u52E2\\u3002`,et=`<div>\\u8CC7\\u6599\\u4F86\\u6E90\\uFF1A\\u4EA4\\u901A\\u90E8\\u89C0\\u5149\\u7F72\\u89C0\\u5149\\u7D71\\u8A08\\u958B\\u653E\\u8CC7\\u6599\\uFF08\\u6BCF\\u5E74\\uFF09\\uFF1B\\u6BCF\\u6708\\u6A5F\\u5834\\u65C5\\u5BA2\\u4F86\\u81EA\\u4EA4\\u901A\\u90E8\\u6C11\\u7528\\u822A\\u7A7A\\u5C40\\u3002\\u6BCF\\u5929\\u6AA2\\u67E5\\u4E00\\u6B21\\u3002</div>\n    <div>\\u672C\\u7AD9\\u70BA\\u500B\\u4EBA\\u7D93\\u71DF\\uFF0C\\u975E\\u653F\\u5E9C\\u7DB2\\u7AD9\\uFF1B\\u6240\\u6709\\u6578\\u64DA\\u7686\\u4F86\\u81EA\\u653F\\u5E9C\\u958B\\u653E\\u8CC7\\u6599\\u3002</div>`);let Hn=`<div class="wrap">\n  <div class="top">${j}${D}</div>\n  ${jn}\n  <div class="grid">${w}${h}${y}${Sn}${it[it.length-1]}</div>\n  ${Ln}\n  <div class="grid">${it.slice(0,-1).join("")}</div>\n  <footer>\n    ${et}\n  </footer>\n</div>`;return{title:tt,desc:nt,url:`${oe}/${se[$.LANG]}tourism/`,style:Cn,wrap:Hn,json:Pn}}(async function(){try{let t=location.pathname.match(/^\\/(?:(en|jp|kr)\\/)?tourism\\/$/);if(!t)return;let n={en:"en",jp:"ja",kr:"ko"}[t[1]]||"zh",e=document.getElementById("tv-data"),i=document.querySelector(".wrap");if(!e||!i)return;let o=h=>fetch("/data/"+h,{cache:"no-cache"}).then(y=>y.ok&&!(y.headers.get("content-type")||"").includes("html")?y.text():null).catch(()=>null),r=["segments.csv","airports.csv","loadfactor.csv"],d=["inbound.csv","outbound.csv","totals.csv","purpose.csv","ports.csv"],l=await Promise.all([...r.map(h=>o("flights/"+h)),...d.map(h=>o("travel/"+h))]);if(l.slice(3).some(h=>!h)||!l[0])return;let s={routes:{}},c={};r.forEach((h,y)=>{s[h]=l[y]}),d.forEach((h,y)=>{c[h]=l[3+y]}),Ct(n);let f=await o("world-map.json");if(!f)return;let m=mn(s),x=An(fn(f),kn(c),m),A=Object.keys(m.seg).filter(h=>h.length===7).sort().pop()||"",S=document.querySelector("#mpick option[selected]");if(x.json===e.textContent&&(!S||S.value===A))return;let w=document.createElement("div");w.innerHTML=x.wrap;let j=w.firstElementChild;if(!j)return;i.replaceWith(j),e.textContent=x.json,document.title=x.title;for(let[h,y]of[[\'meta[name="description"]\',x.desc],[\'meta[property="og:description"]\',x.desc],[\'meta[property="og:title"]\',x.title]]){let D=document.querySelector(h);D&&D.setAttribute("content",y)}for(let h of[Gt,Yt]){let y=document.createElement("script");y.textContent=h.replace(/^<script>|<\\/script>$/g,""),document.body.appendChild(y)}}catch(t){console.log("\\u65C5\\u5BA2\\u9801\\u5373\\u6642\\u66F4\\u65B0\\u5931\\u6557\\uFF0C\\u986F\\u793A\\u4E0A\\u4E00\\u6B21\\u7684\\u5167\\u5BB9\\uFF1A",t)}})();})();\n';

// build/client_relay.txt
var client_relay_default = '(()=>{var h="https://opendata.wra.gov.tw/api/v2/2be9044c-6e44-4856-aad5-dd108c2e6679?format=JSON",m="https://opendata.wra.gov.tw/api/v2/51023e88-4c76-4dbc-bbb9-470da690d539?format=JSON",y="https://fhy.wra.gov.tw/Disaster/api/ReservoirHistoryApi/GetComparision",g="https://fhy.wra.gov.tw/Disaster/api/ReservoirStationsApi/GetAll",b=[-99,-998,-999,-9998,-9999,-99999],S={credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"},r=e=>e==null?"":String(e).trim(),l=e=>Array.isArray(e)?e:Object.values(e||{}).find(t=>Array.isArray(t))||[],u=e=>Object.fromEntries(Object.entries(e).map(([t,i])=>[String(t).trim().toLowerCase(),i])),p=e=>{let t=r(e).replace(" ","T").replace(/\\//g,"-").match(/^(\\d{4})-(\\d{1,2})-(\\d{1,2})T(\\d{1,2}):(\\d{2})(?::(\\d{2}))?/);return t?`${t[1]}-${t[2].padStart(2,"0")}-${t[3].padStart(2,"0")}T${t[4].padStart(2,"0")}:${t[5]}:${t[6]||"00"}`:""},v=e=>{let t=Number(r(e.effectivewaterstoragecapacity));return r(e.effectivewaterstoragecapacity)!==""&&Number.isFinite(t)&&t>=0&&!b.includes(t)},d=(e,t)=>fetch(e,Object.assign({},S,t)).then(i=>{if(!i.ok)throw new Error(i.status);return i.json()});function O(e){let t={};for(let n of l(e)){let o=u(n),a=r(o.reservoiridentifier),c=p(o.observationtime);!/^\\d{5}$/.test(a)||!c||(t[a]=t[a]||[]).push([a,c,r(o.effectivewaterstoragecapacity),r(o.waterlevel),r(o.inflowdischarge),r(o.totaloutflow),r(o.accumulaterainfallincatchment),r(o.statustype),v(o)])}let i=[];for(let n in t){let o=t[n].sort((s,w)=>s[1]<w[1]?1:-1),a=new Set(o.slice(0,4)),c=o.find(s=>s[8]);c&&a.add(c);for(let s of a)i.push(s.slice(0,8))}return i}function T(e){let t={};for(let i of l(e)){let n=u(i),o=r(n.reservoiridentifier),a=p(n.datetime);if(!/^\\d{5}$/.test(o)||!a)continue;let c=[o,a,r(n.reservoirname),r(n.capacity),r(n.inflow),r(n.outflow),r(n.outflowtotal),r(n.basinrainfall),r(n.dwl),r(n.nwlmax)];(!t[o]||t[o][1]<a)&&(t[o]=c)}return Object.values(t)}async function A(e){if(!e.length)return[];let t=l(await d(g)).map(o=>r(o.ST_NO)).filter(o=>/^\\d{5}$/.test(o)),i=[];for(let o=0;o<e.length;o+=2)for(let a=0;a<t.length;a+=8){let c=new URLSearchParams({ST_NO:t.slice(a,a+8).join(","),StartDate:e[o].replace(/-/g,"/"),EndDate:(e[o+1]||e[o]).replace(/-/g,"/")});i.push(d(y,{method:"POST",body:c}).catch(()=>[]))}let n=[];for(let o of await Promise.all(i))for(let a of l(o)){let c=r(a.DATE).slice(0,10);e.includes(c)&&n.push([r(a.ST_NO),c,r(a.Capacity),r(a.CapacityRate),r(a.WaterLine),r(a.NAME_C)])}return n}function f(e){try{let t="td_wra",i=+localStorage.getItem(t)||0;if(Date.now()-i<6e5)return;localStorage.setItem(t,String(Date.now()))}catch(t){}Promise.all([d(h),d(m),A(e).catch(()=>[])]).then(([t,i,n])=>fetch("/data/wra/submit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({h:O(t),d:T(i),b:n}),credentials:"omit"})).catch(()=>{})}(function(){let e=document.currentScript,t=(e&&e.getAttribute("data-back")||"").split(",").filter(n=>/^\\d{4}-\\d{2}-\\d{2}$/.test(n)),i=n=>window.requestIdleCallback?window.requestIdleCallback(n,{timeout:8e3}):setTimeout(n,3e3);document.readyState==="complete"?i(()=>f(t)):window.addEventListener("load",()=>i(()=>f(t)))})();})();\n';

// src/relay.js
var SUB = "state/wra/sub/";
var SALT_KEY = "state/wra/salt";
var ROWS_KEY = "state/wra/rows.json";
var STALE = 75 * 6e4;
var MIN_GAP = 10 * 6e4;
var PEERS = 6 * 36e5;
var MAX_BODY = 2e5;
var memo = { t: 0, v: null };
async function relayState(env) {
  if (memo.v && Date.now() - memo.t < 6e4) return memo.v;
  const [lat, miss] = await Promise.all([env.SITE.head("data/latest.json"), env.SITE.get(MISSING_KEY)]);
  const g = lat && lat.customMetadata && Date.parse(lat.customMetadata.generated_at);
  const age = lat ? Date.now() - (g || lat.uploaded.getTime()) : Infinity;
  let back = [];
  if (miss) {
    try {
      back = JSON.parse(await miss.text());
    } catch {
      back = [];
    }
  } else {
    const h = await readText(env, "data/history.csv", "/data/history.csv").catch(() => "");
    if (h) {
      back = missingDays(h, twNow().date);
      await env.SITE.put(MISSING_KEY, JSON.stringify(back));
    }
  }
  memo = { t: Date.now(), v: { need: age > STALE, back: back.slice(-31) } };
  return memo.v;
}
async function relayTag(request, env, res) {
  if (request.method !== "GET" || res.status !== 200) return res;
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  if ((request.cf || {}).country !== "TW") return res;
  const path = new URL(request.url).pathname;
  if (path.startsWith("/__shell/") || path.startsWith("/data/")) return res;
  let st;
  try {
    st = await relayState(env);
  } catch {
    return res;
  }
  if (!st.need) return res;
  const tag = '<script src="/data/wra/relay.js?v=1" data-back="' + st.back.join(",") + '" async><\/script>';
  let done = false;
  return new HTMLRewriter().on("body", { element(el) {
    done = true;
    el.append(tag, { html: true });
  } }).onDocument({ end(end) {
    if (!done) end.append(tag, { html: true });
  } }).transform(res);
}
var ID = /^\d{5}$/;
var TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
var DATE = /^\d{4}-\d{2}-\d{2}$/;
var NUM = /^(-?\d{1,7}(\.\d{1,20})?)?$/;
var NAME = /^[\p{L}\p{N}]{0,16}$/u;
var STATUS2 = /^[\p{L}\p{N} -]{0,12}$/u;
var tw2 = (s) => Date.parse(s + "+08:00");
var isStr = (v) => typeof v === "string" && v.length <= 40;
function okRow(r, n4, checks) {
  if (!Array.isArray(r) || r.length !== n4 || !r.every(isStr)) return false;
  return checks.every(([i, re]) => re.test(r[i]));
}
var HOUR = /:00:00$/;
var okH = (r, now) => okRow(r, 8, [[0, ID], [1, TS], [1, HOUR], [2, NUM], [3, NUM], [4, NUM], [5, NUM], [6, NUM], [7, STATUS2]]) && tw2(r[1]) > now - 50 * 36e5 && tw2(r[1]) < now + 15 * 6e4;
var okD = (r, now) => okRow(r, 10, [[0, ID], [1, TS], [2, NAME], [3, NUM], [4, NUM], [5, NUM], [6, NUM], [7, NUM], [8, NUM], [9, NUM]]) && tw2(r[1]) > now - 10 * 864e5 && tw2(r[1]) < now + 15 * 6e4;
var okB = (r, back) => okRow(r, 6, [[0, ID], [1, DATE], [2, NUM], [3, NUM], [4, NUM], [5, NAME]]) && back.has(r[1]);
async function ipKey(env, request) {
  let ip = request.headers.get("cf-connecting-ip") || "";
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":");
  let salt = await env.SITE.get(SALT_KEY).then((o) => o ? o.text() : null);
  if (!salt) {
    salt = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await env.SITE.put(SALT_KEY, salt);
  }
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|" + ip)));
  return [...d.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
var json = (o, status2 = 200) => new Response(JSON.stringify(o), { status: status2, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
async function relaySubmit(request, env) {
  if ((request.cf || {}).country !== "TW") return json({ ok: false, why: "not-tw" }, 403);
  const len = +(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return json({ ok: false, why: "too-big" }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ ok: false, why: "too-big" }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ ok: false, why: "bad-json" }, 400);
  }
  const now = Date.now();
  const st = await relayState(env);
  const back = new Set(st.back);
  const h = Array.isArray(body.h) ? body.h.slice(0, 600).filter((r2) => okH(r2, now)) : [];
  const d = Array.isArray(body.d) ? body.d.slice(0, 200).filter((r2) => okD(r2, now)) : [];
  const b = Array.isArray(body.b) ? body.b.slice(0, 900).filter((r2) => okB(r2, back)) : [];
  if (!h.length && !b.length) return json({ ok: false, why: "empty" }, 400);
  const me = await ipKey(env, request);
  const mine = await env.SITE.head(SUB + me);
  if (mine && now - mine.uploaded.getTime() < MIN_GAP) return json({ ok: false, why: "slow-down" }, 429);
  await env.SITE.put(SUB + me, JSON.stringify({ h, d, b }));
  const list = await env.SITE.list({ prefix: SUB, limit: 1e3 });
  const peers = list.objects.filter((o) => o.key !== SUB + me && now - o.uploaded.getTime() < PEERS).sort((x, y) => y.uploaded - x.uploaded).slice(0, 12);
  const seen = /* @__PURE__ */ new Map();
  for (const o of await Promise.all(peers.map((p) => env.SITE.get(p.key).then((x) => x ? x.json() : null).catch(() => null)))) {
    if (!o) continue;
    const mine1 = /* @__PURE__ */ new Set();
    for (const k of ["h", "d", "b"]) for (const r2 of o[k] || []) mine1.add(k + JSON.stringify(r2));
    for (const x of mine1) seen.set(x, (seen.get(x) || 0) + 1);
  }
  const n4 = (k, r2) => seen.get(k + JSON.stringify(r2)) || 0;
  const ch = h.filter((r2) => n4("h", r2) >= 1);
  const cd = d.filter((r2) => n4("d", r2) >= 1);
  const cb = b.filter((r2) => n4("b", r2) >= 1);
  if (!ch.length && !cb.length) return json({ ok: true, confirmed: 0 });
  const r = await apply(env, ch, cd, cb, (row) => n4("h", row) >= 2);
  return json({ ok: true, confirmed: ch.length + cb.length, ...r });
}
var H_KEYS = ["reservoiridentifier", "observationtime", "effectivewaterstoragecapacity", "waterlevel", "inflowdischarge", "totaloutflow", "accumulaterainfallincatchment", "statustype"];
var D_KEYS = ["reservoiridentifier", "datetime", "reservoirname", "capacity", "inflow", "outflow", "outflowtotal", "basinrainfall", "dwl", "nwlmax"];
var obj = (keys, r) => Object.fromEntries(keys.map((k, i) => [k, r[i]]));
var num4 = (s) => s === "" || s === void 0 ? null : Number(s);
var maxJump = (hours) => 15 + 30 * Math.max(0, hours) / 24;
var PENDING = "state/wra/pending";
async function apply(env, ch, cd, cb, strong) {
  const [prevTxt, rowsTxt] = await Promise.all([
    readText(env, "data/latest.json", "/data/latest.json"),
    env.SITE.get(ROWS_KEY).then((o) => o ? o.text() : "{}")
  ]);
  const prevById = Object.fromEntries((JSON.parse(prevTxt).reservoirs || []).map((x) => [x.id, x]));
  const rows3 = Object.assign({ h: {}, d: {}, back: [] }, JSON.parse(rowsTxt));
  for (const r of cd) {
    const p = prevById[r[0]], cap = num4(r[3]);
    if (p && p.capacity && cap && Math.abs(cap - p.capacity) / p.capacity > 0.05) continue;
    const old = rows3.d[r[0]];
    if (!old || tw2(r[1]) >= tw2(old[1])) rows3.d[r[0]] = r;
  }
  let newer = 0;
  for (const r of [...ch].sort((a, b) => tw2(a[1]) - tw2(b[1]))) {
    const cap = num4((rows3.d[r[0]] || [])[3]) || (prevById[r[0]] || {}).capacity;
    const s = num4(r[2]), t = tw2(r[1]), p0 = prevById[r[0]];
    if (s !== null && cap && s > cap * 1.35) continue;
    const stored = rows3.h[r[0]] || [];
    const same = stored.find((x) => x[1] === r[1]);
    if (same && JSON.stringify(same) === JSON.stringify(r)) continue;
    const before = stored.filter((x) => tw2(x[1]) < t && num4(x[2]) !== null).sort((a, b) => tw2(b[1]) - tw2(a[1]))[0];
    let base = null;
    if (before && cap) base = [num4(before[2]) / cap * 100, tw2(before[1])];
    else if (p0 && p0.percent != null && p0.observed_at && Date.parse(p0.observed_at) < t) base = [p0.percent, Date.parse(p0.observed_at)];
    if (base && !(base[0] >= 0 && base[0] <= 135)) base = null;
    if (s !== null && cap && base && !strong(r) && Math.abs(s / cap * 100 - base[0]) > maxJump((t - base[1]) / 36e5)) continue;
    const list = stored.filter((x) => x[1] !== r[1]);
    list.push(r);
    list.sort((a, b) => tw2(b[1]) - tw2(a[1]));
    rows3.h[r[0]] = list.slice(0, 3);
    if (!p0 || !p0.observed_at || t >= Date.parse(p0.observed_at)) newer++;
  }
  const have = new Set(rows3.back.map((x) => x.date + x.id));
  const back = cb.map((r) => ({ id: r[0], date: r[1], storage: num4(r[2]), rate: num4(r[3]), level: num4(r[4]), name: r[5], capacity: (prevById[r[0]] || {}).capacity || null })).filter((x) => x.storage > 0 && x.rate > 0 && x.rate <= 1.05).filter((x) => !x.capacity || (x.rate >= 0.999 ? x.storage <= x.capacity * 1.35 : Math.abs(x.storage / x.rate - x.capacity) / x.capacity <= 0.25 && x.storage <= x.capacity * 1.3)).filter((x) => !have.has(x.date + x.id));
  rows3.back.push(...back);
  await env.SITE.put(ROWS_KEY, JSON.stringify(rows3));
  if (!newer && !back.length) return { staged: false };
  await env.SITE.put(PENDING, (/* @__PURE__ */ new Date()).toISOString());
  return { staged: true, newer, backfill: back.length };
}
async function relayFlush(env) {
  if (!await env.SITE.head(PENDING)) return null;
  const [infoTxt, history, prevTxt, rowsTxt] = await Promise.all([
    readText(env, "data/reservoir_info.json", "/data/reservoir_info.json"),
    readText(env, "data/history.csv", "/data/history.csv"),
    readText(env, "data/latest.json", "/data/latest.json"),
    env.SITE.get(ROWS_KEY).then((o) => o ? o.text() : "{}")
  ]);
  await env.SITE.delete(PENDING);
  const prevById = Object.fromEntries((JSON.parse(prevTxt).reservoirs || []).map((x) => [x.id, x]));
  const rows3 = Object.assign({ h: {}, d: {}, back: [] }, JSON.parse(rowsTxt));
  const back = rows3.back;
  const res = build(Object.values(rows3.d).map((r) => obj(D_KEYS, r)), Object.values(rows3.h).flat().map((r) => obj(H_KEYS, r)), parseInfo(infoTxt));
  const byId = { ...prevById };
  for (const x of res) {
    const p = prevById[x.id];
    if (!p) byId[x.id] = x;
    else if (x.observed_at && (!p.observed_at || Date.parse(x.observed_at) >= Date.parse(p.observed_at))) byId[x.id] = x;
    else if (!x.observed_at && !p.observed_at && x.daily_date && (!p.daily_date || x.daily_date >= p.daily_date)) byId[x.id] = x;
  }
  const merged = Object.values(byId);
  merged.sort((a, b) => (a.name === null) - (b.name === null) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const fresh = (x) => !!x.observed_at && Date.now() - Date.parse(x.observed_at) < 24 * 36e5;
  const out = await save(
    env,
    merged,
    history,
    infoTxt,
    back.length ? (hs) => addBackfill(hs, back) : null,
    (x) => byId[x.id] !== prevById[x.id] || fresh(x)
  );
  rows3.back = [];
  await env.SITE.put(ROWS_KEY, JSON.stringify(rows3));
  memo = { t: 0, v: null };
  const sk = "data/status/reservoir.json";
  const so = await env.SITE.get(sk);
  const s = so ? await so.json() : {};
  s.relay_ok = (/* @__PURE__ */ new Date()).toISOString();
  s.data_time = out.generated_at;
  s.relay_backfill = back.length;
  await env.SITE.put(sk, JSON.stringify(s), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
  return { ...out, backfill: back.length };
}
async function relayCleanup(env) {
  const list = await env.SITE.list({ prefix: SUB, limit: 1e3 });
  const old = list.objects.filter((o) => Date.now() - o.uploaded.getTime() > 24 * 36e5).map((o) => o.key);
  if (old.length) await env.SITE.delete(old);
  return old.length;
}

// src/seo.js
var SITE4 = "https://taiwandata.info";
var NAME2 = "Taiwan Data \u53F0\u7063\u6578\u64DA";
var PRE = { zh: "", en: "en/", ja: "jp/", ko: "kr/" };
var IN_LANG = { zh: "zh-Hant-TW", en: "en", ja: "ja", ko: "ko" };
var AG = {
  wra: ["https://www.wra.gov.tw/", "\u7D93\u6FDF\u90E8\u6C34\u5229\u7F72", "Water Resources Agency, Ministry of Economic Affairs", "\u7D4C\u6E08\u90E8\u6C34\u5229\u7F72", "\uACBD\uC81C\uBD80 \uC218\uB9AC\uC11C"],
  ris: ["https://www.ris.gov.tw/", "\u5167\u653F\u90E8\u6236\u653F\u53F8", "Department of Household Registration, Ministry of the Interior", "\u5185\u653F\u90E8\u6238\u653F\u53F8", "\uB0B4\uC815\uBD80 \uD638\uC815\uC0AC"],
  caa: ["https://www.caa.gov.tw/", "\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40", "Civil Aeronautics Administration, Ministry of Transportation and Communications", "\u4EA4\u901A\u90E8\u6C11\u7528\u822A\u7A7A\u5C40", "\uAD50\uD1B5\uBD80 \uBBFC\uC6A9\uD56D\uACF5\uAD6D"],
  tour: ["https://admin.taiwan.net.tw/", "\u4EA4\u901A\u90E8\u89C0\u5149\u7F72", "Tourism Administration, Ministry of Transportation and Communications", "\u4EA4\u901A\u90E8\u89B3\u5149\u7F72", "\uAD50\uD1B5\uBD80 \uAD00\uAD11\uC11C"],
  land: ["https://www.land.moi.gov.tw/", "\u5167\u653F\u90E8\u5730\u653F\u53F8", "Department of Land Administration, Ministry of the Interior", "\u5185\u653F\u90E8\u5730\u653F\u53F8", "\uB0B4\uC815\uBD80 \uC9C0\uC815\uC0AC"],
  stat: ["https://www.moi.gov.tw/", "\u5167\u653F\u90E8\u7D71\u8A08\u8655", "Department of Statistics, Ministry of the Interior", "\u5185\u653F\u90E8\u7D71\u8A08\u51E6", "\uB0B4\uC815\uBD80 \uD1B5\uACC4\uCC98"],
  cbc: ["https://www.cbc.gov.tw/", "\u4E2D\u592E\u9280\u884C", "Central Bank of the Republic of China (Taiwan)", "\u4E2D\u592E\u9280\u884C", "\uC911\uC559\uC740\uD589"],
  mof: ["https://www.mof.gov.tw/", "\u8CA1\u653F\u90E8", "Ministry of Finance", "\u8CA1\u653F\u90E8", "\uC7AC\uC815\uBD80"]
};
var SOURCES2 = { reservoir: ["wra"], births: ["ris"], flights: ["caa"], tourism: ["tour", "caa"], housing: ["land", "stat", "cbc", "mof"] };
var LI = { zh: 1, en: 2, ja: 3, ko: 4 };
var L4 = (lang, zh, en3, ja3, ko3) => lang === "en" ? en3 : lang === "ja" ? ja3 : lang === "ko" ? ko3 : zh;
var unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (m, k) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", nbsp: " " })[k]);
var clean3 = (s) => unesc(s).replace(/\s+/g, " ").trim();
var head = (title) => clean3(title).split(/｜| \| /)[0].trim();
var short2 = (title) => head(title).split(/：|: /)[0].trim();
function seoTag(request, res) {
  if (request.method !== "GET" || res.status !== 200) return res;
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  const path = new URL(request.url).pathname;
  const m = path.match(/^\/(?:(en|jp|kr)\/)?(?:([a-z-]+)\/(?:([a-z0-9-]+)\/)?)?$/);
  if (!m) return res;
  const lang = { en: "en", jp: "ja", kr: "ko" }[m[1]] || "zh";
  const pg = { title: "", desc: "", canon: "", sec: "", h1: "", h1n: 0, noindex: false, has: false, inLang: "" };
  return new HTMLRewriter().on("html", { element(e) {
    pg.inLang = e.getAttribute("lang") || "";
  } }).on("title", { element() {
    pg.tn = (pg.tn || 0) + 1;
  }, text(t) {
    if (pg.tn === 1) pg.title += t.text;
  } }).on('meta[name="description"]', { element(e) {
    if (!pg.desc) pg.desc = e.getAttribute("content") || "";
  } }).on('link[rel="canonical"]', { element(e) {
    if (!pg.canon) pg.canon = e.getAttribute("href") || "";
  } }).on('meta[name="robots"]', { element(e) {
    if (/noindex/i.test(e.getAttribute("content") || "")) pg.noindex = true;
  } }).on('script[type="application/ld+json"]', { element() {
    pg.has = true;
  } }).on(".sitesection", { text(t) {
    pg.sec += t.text;
  } }).on(".wrap h1", { element() {
    pg.h1n++;
  }, text(t) {
    if (pg.h1n === 1) pg.h1 += t.text;
  } }).on("body", { element(e) {
    e.onEndTag((end) => {
      pg.done = true;
      const j2 = build3(pg, lang, m[2] || "", m[3] || "");
      if (j2) end.before(j2, { html: true });
    });
  } }).onDocument({ end(end) {
    if (pg.done) return;
    const j2 = build3(pg, lang, m[2] || "", m[3] || "");
    if (j2) end.append(j2, { html: true });
  } }).transform(res);
}
function build3(pg, lang, sec, sub) {
  if (pg.noindex || pg.has || !pg.canon.startsWith(SITE4 + "/")) return "";
  const home2 = SITE4 + "/" + PRE[lang];
  const site = { "@type": "WebSite", "@id": SITE4 + "/#website", name: NAME2, url: SITE4 + "/", inLanguage: Object.values(IN_LANG) };
  const graph = [site];
  const secName = clean3(pg.sec) || head(pg.title);
  const leaf = sub ? sec === "reservoir" && clean3(pg.h1) ? clean3(pg.h1) : short2(pg.title) : "";
  if (sec) {
    const items = [[NAME2, home2], [secName, sub ? home2 + sec + "/" : pg.canon]];
    if (sub) items.push([leaf, pg.canon]);
    graph.push({ "@type": "BreadcrumbList", itemListElement: items.map(([name3, item], i) => ({ "@type": "ListItem", position: i + 1, name: name3, item })) });
  }
  const src = SOURCES2[sec];
  let desc = clean3(pg.desc);
  if (src && desc && desc.length < 50) desc += L4(lang, "\u8CC7\u6599\u4F86\u6E90\uFF1A", " Source: ", "\u51FA\u5178\uFF1A", " \uCD9C\uCC98: ") + src.map((k) => AG[k][LI[lang]]).join(L4(lang, "\u3001", ", ", "\u3001", ", ")) + L4(lang, "\u3002", ".", "\u3002", ".");
  if (src && desc.length >= 50) {
    graph.push({
      "@type": "Dataset",
      name: sub ? leaf : secName,
      description: desc,
      url: pg.canon,
      inLanguage: pg.inLang || IN_LANG[lang],
      isAccessibleForFree: true,
      isPartOf: { "@id": SITE4 + "/#website" },
      spatialCoverage: { "@type": "Place", name: "Taiwan" },
      creator: src.map((k) => ({ "@type": "GovernmentOrganization", name: AG[k][LI[lang]], url: AG[k][0] }))
    });
  }
  const json2 = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return '<script type="application/ld+json">' + json2 + "<\/script>";
}
var MAPS = ["sitemap.xml", "sitemap-kr.xml"];
var iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "+00:00");
async function listAll(env, prefix) {
  const out = [];
  let cursor;
  for (let i = 0; i < 6; i++) {
    const l = await env.SITE.list({ prefix, cursor, limit: 1e3 });
    out.push(...l.objects);
    if (!l.truncated) break;
    cursor = l.cursor;
  }
  return out;
}
async function lastmods(env) {
  const [pages, shells, lat] = await Promise.all([listAll(env, "pages/"), listAll(env, "shell/"), env.SITE.head("data/latest.json")]);
  const t = /* @__PURE__ */ new Map();
  for (const [list, pre] of [[pages, "pages/"], [shells, "shell/"]]) for (const o of list) {
    if (!o.key.endsWith("index.html")) continue;
    const p = "/" + o.key.slice(pre.length, -"index.html".length);
    if (!t.has(p) || t.get(p) < o.uploaded) t.set(p, o.uploaded);
  }
  if (lat) for (const L5 of ["", "en/", "jp/", "kr/"]) {
    const p = "/" + L5 + "reservoir/";
    if (!t.has(p) || t.get(p) < lat.uploaded) t.set(p, lat.uploaded);
  }
  return t;
}
async function baseMap(env, name3) {
  const o = await env.SITE.get("shell/" + name3);
  if (o) return o.text();
  const r = await fetch(ORIGIN + "/" + name3, { cf: { cacheTtl: 0 } });
  if (!r.ok || !(r.headers.get("content-type") || "").includes("xml")) throw new Error("\u62FF\u4E0D\u5230 " + name3);
  return r.text();
}
async function buildSitemap(env, name3, times) {
  const xml = await baseMap(env, name3);
  times = times || await lastmods(env);
  return xml.replace(/<loc>([^<]+)<\/loc>(\s*)<lastmod>[^<]*<\/lastmod>/g, (all, loc, sp) => {
    const t = loc.startsWith(SITE4 + "/") ? times.get(loc.slice(SITE4.length)) : null;
    return t ? `<loc>${loc}</loc>${sp}<lastmod>${iso(t)}</lastmod>` : all;
  });
}
async function sitemapResponse(env, ctx, origin, name3) {
  if (!MAPS.includes(name3)) return null;
  const ck = new Request(origin + "/__seo/" + name3);
  const head2 = { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" };
  const hit = await caches.default.match(ck);
  if (hit) return new Response(hit.body, { headers: head2 });
  const xml = await buildSitemap(env, name3);
  ctx.waitUntil(caches.default.put(ck, new Response(xml, { headers: head2 })));
  return new Response(xml, { headers: head2 });
}
var KEY3 = "582790584fa751b118eaa0140ee98550";
var ENDPOINTS = ["https://searchadvisor.naver.com/indexnow", "https://api.indexnow.org/indexnow"];
var IN_STATE = "state/indexnow.json";
async function indexNow(env) {
  const so = await env.SITE.get(IN_STATE);
  const st = so ? await so.json() : {};
  const times = await lastmods(env);
  const since = st.last ? Date.parse(st.last) - 36e5 : 0;
  const set = /* @__PURE__ */ new Set();
  for (const name3 of MAPS) {
    const xml = await buildSitemap(env, name3, times);
    for (const [, loc, lm] of xml.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]*)<\/lastmod>/g)) {
      if (loc.startsWith(SITE4 + "/") && Date.parse(lm) >= since) set.add(loc);
    }
  }
  const urls = [...set];
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (!urls.length) {
    st.last = now;
    st.result = "\u6C92\u6709\u66F4\u65B0\u7684\u7DB2\u5740";
    await env.SITE.put(IN_STATE, JSON.stringify(st));
    return st.result;
  }
  const body = JSON.stringify({ host: "taiwandata.info", key: KEY3, keyLocation: `${SITE4}/${KEY3}.txt`, urlList: urls.slice(0, 1e4) });
  const res = await Promise.all(ENDPOINTS.map((u) => fetch(u, { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body }).then((r) => r.status).catch((e) => String(e).slice(0, 80))));
  if (res.some((x) => x === 200 || x === 202)) st.last = now;
  st.tried = now;
  st.count = urls.length;
  st.result = Object.fromEntries(ENDPOINTS.map((u, i) => [new URL(u).host, res[i]]));
  await env.SITE.put(IN_STATE, JSON.stringify(st));
  return st;
}

// src/index.js
var TYPES2 = { json: "application/json; charset=utf-8", csv: "text/csv; charset=utf-8", js: "text/javascript; charset=utf-8", png: "image/png", ods: "application/vnd.oasis.opendocument.spreadsheet" };
var LIVE2 = { "data/home/live.js": client_home_default, "data/reservoir/live.js": client_reservoir_default, "data/births/live.js": client_births_default, "data/flights/live.js": client_flights_default, "data/tourism/live.js": client_travel_default, "data/wra/relay.js": client_relay_default };
var PAGES = { "/": "home", "/en/": "home", "/jp/": "home", "/kr/": "home", "/flights/": "flights", "/en/flights/": "flights", "/jp/flights/": "flights", "/kr/flights/": "flights", "/tourism/": "tourism", "/en/tourism/": "tourism", "/jp/tourism/": "tourism", "/kr/tourism/": "tourism" };
async function read(env, key) {
  const o = await env.SITE.get(key);
  if (o) return o.text();
  const r = await fetch(ORIGIN + "/" + key, { cf: { cacheTtl: 0 } });
  if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) return null;
  return (await r.text()).replace(/^﻿/, "");
}
var index_default = {
  async scheduled(event, env, ctx) {
    const t = new Date(event.scheduledTime);
    const h = t.getUTCHours(), m = t.getUTCMinutes();
    const log = (name3) => [(s) => console.log(name3, "ok", JSON.stringify(s)), (e) => console.log(name3, "\u5931\u6557\uFF08\u6CBF\u7528\u4E0A\u4E00\u6B21\uFF09\uFF1A", String(e))];
    const rd = (k) => read(env, k);
    const cron = event.cron || "";
    if (cron === "*/2 * * * *") {
      ctx.waitUntil(housingStep(env, event.scheduledTime).then(...log("\u623F\u5E02")));
      return;
    }
    if (cron === "* * * * *" && h === 1 && m === 7) {
      ctx.waitUntil(indexNow(env).then(...log("IndexNow")));
      return;
    }
    if (cron === "* * * * *" && m % 5 !== 0) {
      ctx.waitUntil(relayFlush(env).catch((e) => (console.log("\u6C34\u5EAB\uFF08\u8B80\u8005\u4EA4\u56DE\uFF09\u5B58\u6A94\u5931\u6557\uFF1A", String(e)), null)).then((r) => r ? console.log("\u6C34\u5EAB\uFF08\u8B80\u8005\u4EA4\u56DE\uFF09ok", JSON.stringify(r)) : renderNext(env, rd).then(...log("\u9810\u5148\u756B\u9801"))));
      return;
    }
    if (cron.includes("/5") || cron === "* * * * *") {
      if (m % 10 < 5) ctx.waitUntil(updateFlights(env, rd).then(...log("\u822A\u73ED")));
      else ctx.waitUntil(updateTravel(env).then((s) => s === "\u89C0\u5149\u7F72\uFF1A\u4ECA\u5929\u90FD\u6AA2\u67E5\u904E\u4E86" ? updateFlights(env, rd) : s).then(...log("\u89C0\u5149/\u822A\u73ED")));
      return;
    }
    if (m < 20) ctx.waitUntil(reservoirRun(env));
    else if (m >= 50) {
      ctx.waitUntil(updateBirths(env, rd).then(...log("\u51FA\u751F\u6B7B\u4EA1")));
      ctx.waitUntil(updateAlert(env, rd, h % 3 === 0).then(...log("\u6C34\u60C5\u71C8\u865F")));
    } else if (m >= 35 && h === 16) ctx.waitUntil(backup(env).then(...log("\u5099\u4EFD")));
  },
  async fetch(request, env, ctx) {
    try {
      return await relayTag(request, env, seoTag(request, await serve(request, env, ctx)));
    } catch (e) {
      console.log("fetch \u5931\u6557\uFF0C\u6539\u7528 Pages\uFF1A", String(e));
      return fetch(request);
    }
  }
};
async function reservoirRun(env) {
  const key = "data/status/reservoir.json";
  const o = await env.SITE.get(key);
  const st = o ? await o.json() : {};
  st.last_try = (/* @__PURE__ */ new Date()).toISOString();
  try {
    const s = await update(env);
    st.last_ok = st.last_try;
    st.data_time = s.generated_at;
    st.fails = 0;
    delete st.last_error;
    console.log("\u6C34\u5EAB", "ok", JSON.stringify(s));
  } catch (e) {
    st.last_error = String(e).slice(0, 300);
    st.fails = (st.fails || 0) + 1;
    console.log("\u6C34\u5EAB", "\u5931\u6557\uFF08\u6CBF\u7528\u4E0A\u4E00\u6B21\uFF09\uFF1A", st.last_error);
  }
  try {
    await relayCleanup(env);
  } catch (e) {
    console.log("\u6E05\u8B80\u8005\u4EA4\u56DE\u7684\u820A\u8CC7\u6599\u5931\u6557\uFF1A", String(e));
  }
  await env.SITE.put(key, JSON.stringify(st), { httpMetadata: { contentType: TYPES2.json } });
}
async function serve(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/__shell/")) return upload(request, env, path.slice("/__shell/".length));
  if (path === "/sitemap.xml" || path === "/sitemap-kr.xml") {
    try {
      const r = await sitemapResponse(env, ctx, url.origin, path.slice(1));
      if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r;
    } catch (e) {
      console.log("\u7DB2\u7AD9\u5730\u5716\u5931\u6557\uFF0C\u7528\u539F\u672C\u7684\uFF1A", String(e));
    }
  }
  if (path === "/data/wra/submit") return request.method === "POST" ? relaySubmit(request, env) : new Response("POST only", { status: 405 });
  const pw = path.match(/^\/(?:(en|jp|kr)\/)?power(?:\/.*)?$/);
  if (pw) {
    const to = pw[1] && await env.SITE.head(shellKey(pw[1] + "/housing/")) ? "/" + pw[1] + "/housing/" : "/housing/";
    return Response.redirect(url.origin + to, 301);
  }
  if (path.startsWith("/data/power/")) return new Response("gone", { status: 410, headers: { "cache-control": "public, max-age=86400" } });
  if (request.method === "GET" && path.startsWith("/data/")) {
    const key = path.slice(1);
    const ext = key.slice(key.lastIndexOf(".") + 1);
    const head2 = { "content-type": TYPES2[ext], "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" };
    if (LIVE2[key]) return new Response(LIVE2[key], { headers: head2 });
    if (TYPES2[ext] && !key.includes("..")) {
      const r = await fromR2(env, ctx, url.origin, key, head2, 300);
      if (r) return r;
    }
  }
  const kind = PAGES[path] || (/^\/(?:(?:en|jp|kr)\/)?reservoir\/\d+\/$/.test(path) ? "reservoir" : /^\/(?:(?:en|jp|kr)\/)?births\/(?:[a-z-]+\/)?$/.test(path) ? "births" : null);
  if (kind && (request.method === "GET" || request.method === "HEAD")) {
    const r = await fromR2(env, ctx, url.origin, pageKey(path.slice(1)), PAGE_HEAD, 60);
    if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r;
  }
  const get = request.method === "GET" || request.method === "HEAD";
  if (get && /^\/(?:(?:en|jp|kr)\/)?housing\/$/.test(path)) {
    const r = await fromR2(env, ctx, url.origin, pageKey(path.slice(1)), PAGE_HEAD, 60);
    if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r;
  }
  const live = (res2) => {
    if (!kind || !(res2.headers.get("content-type") || "").includes("text/html")) return res2;
    const tag = '<script src="/data/' + kind + '/live.js" defer><\/script>';
    return new HTMLRewriter().on("body", { element(el) {
      el.append(tag, { html: true });
    } }).transform(res2);
  };
  if (get && !path.includes("..")) {
    const ext = /\.([a-z]+)$/.exec(path);
    if (!ext && !path.endsWith("/") && await env.SITE.head(shellKey(path.slice(1) + "/"))) return Response.redirect(url.origin + path + "/" + url.search, 301);
    const type = !ext || ext[1] === "html" ? PAGE_HEAD["content-type"] : SHELL_TYPES[ext[1]];
    if (type) {
      const r = await fromR2(env, ctx, url.origin, shellKey(path.slice(1)), { ...PAGE_HEAD, "content-type": type }, 60);
      if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : live(r);
    }
  }
  const res = await fetch(request);
  if (get && res.status === 404 && (res.headers.get("content-type") || "").includes("text/html")) {
    const nf = await env.SITE.get(shellKey("404.html"));
    if (nf) return new Response(nf.body, { status: 404, headers: PAGE_HEAD });
  }
  return live(res);
}
var PAGE_HEAD = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=0, must-revalidate",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(), geolocation=()"
};
var SHELL_TYPES = { xml: "application/xml; charset=utf-8", txt: "text/plain; charset=utf-8" };
var UPLOAD_SHA256 = "1a2305984fd2990385391b646fb07571ffdfea5c349de1b3a29e667068bae228";
async function upload(request, env, key) {
  const tok = request.headers.get("x-upload-token") || "";
  const dig = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tok)));
  const hex = [...dig].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (tok.length < 32 || hex !== UPLOAD_SHA256) return new Response("forbidden", { status: 403 });
  if (!/^[a-z0-9_.\/-]+$/i.test(key) || key.includes("..") || key.startsWith("/")) return new Response("bad key", { status: 400 });
  if (key.startsWith("_hs/")) {
    const k = S2 + key.slice(4);
    if (request.method === "GET") {
      const o = await env.SITE.get(k);
      return o ? new Response(o.body, { headers: { "content-type": o.httpMetadata?.contentType || "application/octet-stream", "x-r2-etag": o.etag } }) : new Response("none", { status: 404 });
    }
    if (request.method === "PUT") {
      const body = await request.arrayBuffer();
      if (body.byteLength > 5e6) return new Response("too big", { status: 413 });
      const o = await env.SITE.put(k, body, { httpMetadata: { contentType: request.headers.get("content-type") || "application/octet-stream" } });
      return new Response("ok " + k + " " + o.etag);
    }
    if (request.method === "DELETE") {
      await env.SITE.delete(k);
      return new Response("deleted " + k);
    }
  }
  if (request.method === "PUT") {
    const body = await request.arrayBuffer();
    if (body.byteLength > 5e6) return new Response("too big", { status: 413 });
    const ext = /\.([a-z]+)$/.exec(key);
    await env.SITE.put("shell/" + key, body, { httpMetadata: { contentType: ext && SHELL_TYPES[ext[1]] || PAGE_HEAD["content-type"] } });
    if (key.endsWith("index.html")) await env.SITE.delete("pages/" + key);
    return new Response("ok " + key);
  }
  if (request.method === "DELETE") {
    await env.SITE.delete("shell/" + key);
    return new Response("deleted " + key);
  }
  if (request.method === "POST" && key === "_purge_power") {
    let n4 = 0;
    for (const pre of ["data/power/", "pages/power/", "pages/en/power/", "pages/jp/power/", "pages/kr/power/", "shell/power/", "shell/en/power/", "shell/jp/power/", "shell/kr/power/"]) {
      let cur;
      do {
        const l = await env.SITE.list({ prefix: pre, cursor: cur, limit: 1e3 });
        if (l.objects.length) {
          await env.SITE.delete(l.objects.map((x) => x.key));
          n4 += l.objects.length;
        }
        cur = l.truncated ? l.cursor : void 0;
      } while (cur);
    }
    return new Response("purged " + n4);
  }
  if (request.method === "POST" && key === "_grab") {
    const { url, key: k } = await request.json();
    try {
      return Response.json(await grab(env, url, k));
    } catch (e) {
      return Response.json({ error: String(e).slice(0, 200) }, { status: 502 });
    }
  }
  if (request.method === "GET" && key.startsWith("_raw/")) {
    const o = await env.SITE.get(RAW + key.slice(5));
    return o ? new Response(o.body, { headers: { "content-type": "application/octet-stream", "x-r2-etag": o.etag } }) : new Response("none", { status: 404 });
  }
  if (request.method === "POST" && key === "_housing_step") return new Response(await housingStep(env));
  if (request.method === "POST" && key === "_housing_live") {
    const on = (await request.text()).trim() === "on";
    if (on) await env.SITE.put(LIVE_KEY, (/* @__PURE__ */ new Date()).toISOString());
    else {
      const keys = ["", "en/", "jp/", "kr/"].map((L5) => pageKey(L5 + "housing/"));
      await env.SITE.delete(LIVE_KEY);
      await env.SITE.delete(keys);
      await Promise.all(keys.map((k) => caches.default.delete(new Request(new URL(request.url).origin + "/__r2/" + k))));
    }
    return new Response("housing live " + (on ? "on" : "off"));
  }
  if (request.method === "POST" && key === "_probe_housing") {
    return new Response(JSON.stringify(await housingProbe(env, "manual")), { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  if (request.method === "POST" && key === "_version") {
    await env.SITE.put(SHELL_VER, (/* @__PURE__ */ new Date()).toISOString());
    return new Response("version");
  }
  return new Response("method", { status: 405 });
}
async function fromR2(env, ctx, origin, key, head2, ttl) {
  const ck = new Request(origin + "/__r2/" + key);
  const cache = caches.default;
  const hit = await cache.match(ck);
  if (hit) return new Response(hit.body, { headers: { ...head2, "last-modified": hit.headers.get("last-modified") || "" } });
  const o = await env.SITE.get(key);
  if (!o) return null;
  const buf = await o.arrayBuffer(), lm = o.uploaded.toUTCString();
  ctx.waitUntil(cache.put(ck, new Response(buf, { headers: { "content-type": head2["content-type"] || "application/octet-stream", "cache-control": "public, max-age=" + ttl, "last-modified": lm } })));
  return new Response(buf, { headers: { ...head2, "last-modified": lm } });
}
export {
  index_default as default
};
