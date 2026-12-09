// fetch_flights.py 的 parse_*／merge_csv／write_csv 的 JS 版（輸出逐字相同）。sheets：Map(分頁名稱 → 列[])
import { pyround, pyfloat, writeCSV, readCSV } from "./py.js";

const AIRPORTS = {
  "臺灣桃園國際機場": "TPE", "高雄國際機場": "KHH", "臺北松山國際機場": "TSA", "臺中國際機場": "RMQ",
  "花蓮機場": "HUN", "臺東機場": "TTT", "澎湖機場": "MZG", "臺南機場": "TNN", "嘉義機場": "CYI",
  "七美機場": "CMJ", "望安機場": "WOT", "蘭嶼機場": "KYD", "綠島機場": "GNI", "金門機場": "KNH",
  "馬祖北竿機場": "MFK", "屏東機場": "PIF", "新竹機場": "HSZ", "馬祖南竿機場": "LZN", "恆春機場": "HCN",
};
// 分頁是哪個機場：看分頁標題（「表36-5臺南機場…」），不看分頁編號。各年編號不一樣：115 年 36-5 是臺南，114 年是花蓮
// 沒有「-數字」的分頁（32、36）是全部機場合計
const SHEET = /^(\d+)(-\d)?(_\d)?$/;
function sheetScope(name, rows) {
  const m = name.match(SHEET);
  if (!m || m[3]) return null;
  if (!m[2]) return "ALL";
  for (const r of rows.slice(0, 10)) for (const c of r) {
    const s = clean(c);
    if (!s.startsWith("表")) continue;
    for (const k in AIRPORTS) if (s.includes(k)) return AIRPORTS[k];
  }
  return null;
}

const pystrip = (s) => s.replace(/^[\s\u001c-\u001f\u0085]+|[\s\u001c-\u001f\u0085]+$/g, "");
const INT = /^\d{1,15}$/;
export function num(x) {
  if (INT.test(x)) return +x;
  if (x === "") return null;
  const s = pystrip(String(x).replace(/,/g, ""));
  if (/^[+-]?(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?$/.test(s)) return parseFloat(s.replace(/_/g, ""));
  if (/^[+-]?(?:inf|infinity)$/i.test(s)) return s[0] === "-" ? -Infinity : Infinity;
  if (/^[+-]?nan$/i.test(s)) return NaN;
  return null;
}
const it = (x) => { const v = num(x); return v !== null ? pyround(v) : 0; };
const clean = (s) => (s || "").replace(/[\s　]+/g, "");
const ROC = (y) => parseInt(y, 10) + 1911;
const p2 = (m) => String(parseInt(m, 10)).padStart(2, "0");
const first = (sheets) => sheets.values().next().value || [];

function periodRows(rows) {
  const out = [];
  let year = null;
  for (const r of rows) {
    if (!r.length || !r[0]) continue;
    const lab = clean(r[0]);
    let m = lab.match(/^(\d{2,3})年$/);
    if (m) {
      year = ROC(m[1]);
      if (r.length > 2 && num(r[1]) !== null) out.push([String(year), r]);
      continue;
    }
    m = lab.match(/^(\d{1,2})月$/);
    if (m && year) out.push([`${year}-${p2(m[1])}`, r]);
  }
  const partial = new Set(out.filter(([p], i) => p.length === 4 && i + 1 < out.length && out[i + 1][0] === `${p}-01`).map(([p]) => p));
  return out.filter(([p]) => !partial.has(p));
}
function fixYears(rows) {
  const seen = new Map();
  for (const r of rows) seen.set(r.period + "\u0000" + (r.airport ?? ""), r);
  return [...seen.values()];
}
export function parseAirports(sheets) {
  const rows = first(sheets);
  const head = rows.find((r) => r.length && r.some((c) => c.includes("臺灣桃園國際機場")));
  const cols = [];
  head.forEach((c, i) => {
    const name = clean(c).replace(/^\d+\./, "");
    if (name === "總計") cols.push(["ALL", i]);
    else if (name in AIRPORTS) cols.push([AIRPORTS[name], i]);
  });
  if (!rows.some((r) => r.includes("合計"))) throw new Error("表3 格式變了（找不到「合計」）");
  const out = [];
  for (const [period, r] of periodRows(rows)) {
    for (const [code, i] of cols) {
      const flights = i < r.length ? it(r[i]) : 0, pax = i + 1 < r.length ? it(r[i + 1]) : 0;
      const nxt = Math.min(...cols.map(([, k]) => k).filter((k) => k > i), head.length);
      const cargo = nxt - 1 < r.length ? num(r[nxt - 1]) : null;
      out.push({ period, airport: code, flights, pax, cargo: cargo ? pyfloat(pyround(cargo, 1)) : "0" });
    }
  }
  return fixYears(out);
}
const SEG = ["period", "flights", "flights_intl", "flights_cross", "flights_dom", "pax", "pax_intl", "pax_cross", "pax_dom", "pax_transit"];
export function parseSegments(sheets) {
  const rows = sheets.get("5") || first(sheets);
  const out = [];
  for (const [period, r] of periodRows(rows)) {
    const v = r.slice(1, 10).map(it);
    if (v.length < 9) continue;
    const o = {};
    SEG.forEach((k, i) => (o[k] = i ? v[i - 1] : period));
    out.push(o);
  }
  return fixYears(out);
}
function rocYear(rows) {
  for (const r of rows.slice(0, 8)) for (const c of r) { const m = clean(c).match(/中華民國(\d{2,3})年/); if (m) return ROC(m[1]); }
  return null;
}
export function parseLoadfactor(sheets) {
  const out = [];
  for (const [name, rows] of sheets) {
    if (!/^32(-\d)?$/.test(name) || !rows || !rows.length) continue;
    const scope = sheetScope(name, rows);
    if (!scope) continue;
    const y = rocYear(rows);
    let block = -1;
    for (const r of rows) {
      if (r.length && clean(r[0]) === "月別") { block++; continue; }
      const m = (r.length ? clean(r[0]) : "").match(/^(\d{1,2})月$/);
      if (!m || r.length < 13 || num(r[1]) === null || !(block >= 0 && block <= 2)) continue;
      const lf = num(r[4]);
      out.push({ month: `${y}-${p2(m[1])}`, scope, region: ["all", "intl", "cross"][block], flights: it(r[1]), seats: it(r[2]),
        pax: it(r[3]), lf: lf === null ? "" : pyfloat(lf), in_pax: it(r[7]), in_seats: it(r[6]), out_pax: it(r[11]), out_seats: it(r[10]) });
    }
  }
  return out;
}
function routeSheet(rows) {
  const out = [];
  let region = null, dest = null;
  for (const r of rows) {
    if (r.length < 14) continue;
    const a = clean(r[0]), b = clean(r[1]), c = clean(r[2]);
    if (a.startsWith("國際")) { region = "intl"; dest = null; continue; }
    if (a.startsWith("兩岸")) { region = "cross"; dest = null; continue; }
    if (b === "總計" || a === "總計" || !region) continue;
    if (b && !c) { dest = b; continue; }
    if (c && dest && c !== "合計") {
      const v = r.slice(3, 15).map(it);
      out.push({ region, dest, airline: c, flights: v[0], seats: v[1], pax: v[2], in_seats: v[5], in_pax: v[6], out_seats: v[9], out_pax: v[10] });
    }
  }
  return out;
}
function periodOf(rows) {
  for (const r of rows.slice(0, 10)) for (const c of r) {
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
export function parseRoutes(sheets) {
  const out = new Map(), through = new Map();
  for (const [name, rows] of sheets) {
    const scope = sheetScope(name, rows);
    if (!scope) continue;
    const [period, upto] = periodOf(rows);
    if (!period) continue;
    if (upto) through.set(period, upto);
    for (const r of routeSheet(rows)) { if (!out.has(period)) out.set(period, []); out.get(period).push({ scope, ...r }); }
  }
  return [out, through];
}

export const FIELDS = {
  airports: [["period", "airport", "flights", "pax", "cargo"], ["period", "airport"]],
  segments: [SEG, ["period"]],
  loadfactor: [["month", "scope", "region", "flights", "seats", "pax", "lf", "in_pax", "in_seats", "out_pax", "out_seats"], ["month", "scope", "region"]],
};
export const ROUTE_FIELDS = ["scope", "region", "dest", "airline", "flights", "seats", "pax", "in_pax", "in_seats", "out_pax", "out_seats"];
export const toCSV = (fields, rows) => writeCSV(fields, rows.map((r) => fields.map((f) => (r[f] === undefined || r[f] === null ? "" : r[f]))));

// merge_csv：舊檔＋新列（同 key 用新的），依 key 排序
export function mergeCSV(oldText, rows, fields, key) {
  const old = new Map();
  for (const r of readCSV(oldText || "")) old.set(key.map((k) => r[k]).join("\u0000"), r);
  for (const r of rows) old.set(key.map((k) => String(r[k])).join("\u0000"), r);
  const ks = [...old.keys()].sort(pycmp);
  return toCSV(fields, ks.map((k) => old.get(k)));
}
// Python 字串比較（照 code point，不是 UTF-16）；key 用 \0 連起來，和 tuple 比較結果相同
const SUR = /[\uD800-\uDFFF]/;
function pycmp(a, b) {
  if (!SUR.test(a) && !SUR.test(b)) return a < b ? -1 : a > b ? 1 : 0;
  const A = [...a], B = [...b];
  for (let i = 0; i < Math.min(A.length, B.length); i++) if (A[i] !== B[i]) return A[i].codePointAt(0) - B[i].codePointAt(0);
  return A.length - B.length;
}

export function parse(kind, sheets) {
  if (kind === "airports") return parseAirports(sheets);
  if (kind === "segments") return parseSegments(sheets);
  if (kind === "loadfactor") return parseLoadfactor(sheets);
  return parseRoutes(sheets);
}

// 航線表（routes、routes_year）邊解邊整理：每次只拿到一段列，狀態 st 存起來下次接著用。
// 結果 out：[[期間, CSV 一列]…]；st.through：{期間: 到幾月}
import { csvCell } from "./py.js";
function routeRow(st, r, out) {
  if (r.length < 14) return;
  const a = clean(r[0]), b = clean(r[1]), c = clean(r[2]);
  if (a.startsWith("國際")) { st.region = "intl"; st.dest = null; return; }
  if (a.startsWith("兩岸")) { st.region = "cross"; st.dest = null; return; }
  if (b === "總計" || a === "總計" || !st.region) return;
  if (b && !c) { st.dest = b; return; }
  if (c && st.dest && c !== "合計") {
    const v = r.slice(3, 15).map(it);
    const o = { scope: st.scope, region: st.region, dest: st.dest, airline: c, flights: v[0], seats: v[1], pax: v[2], in_seats: v[5], in_pax: v[6], out_seats: v[9], out_pax: v[10] };
    out.push([st.period, ROUTE_FIELDS.map((f) => csvCell(o[f] ?? "")).join(",")]);
  }
}
function routeStart(st, out) {  // 前 10 列收齊（或分頁結束）：看標題決定機場和期間，把收著的列處理掉
  const [period, upto] = periodOf(st.buf);
  st.scope = sheetScope(st.name, st.buf);
  if (!period || !st.scope) { st.skip = true; st.buf = null; return; }
  st.period = period;
  if (upto) st.through[period] = upto;
  const rows = st.buf; st.buf = null;
  for (const r of rows) routeRow(st, r, out);
}
export function feedRoutes(st, items, end, out) {
  st.through ||= {};
  for (const x of items) {
    if (typeof x === "string") {
      if (st.buf) routeStart(st, out);
      const m = x.match(SHEET), ok = !!(m && !m[3]);
      // 航線表後面還有別的表（例如表 42）：用不到，告訴 step() 不用再往下解壓
      if (m && st.table && m[1] !== st.table) { st.stop = true; st.skip = true; st.buf = null; continue; }
      if (ok && !st.table) st.table = m[1];
      Object.assign(st, { name: x, skip: !ok, scope: null, buf: ok ? [] : null, period: null, region: null, dest: null });
      continue;
    }
    if (st.skip || st.skip === undefined) continue;
    if (st.buf) { st.buf.push(x); if (st.buf.length >= 10) routeStart(st, out); continue; }
    routeRow(st, x, out);
  }
  if (end && st.buf) routeStart(st, out);
}
