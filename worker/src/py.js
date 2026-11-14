// 和 Python 一樣的數字格式（f"{x:,.1f}"、f"{x:g}"…），讓 Worker 產生的網頁和 Python 版逐字相同。
const group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

function fixed(x, d) {
  // Python 用「四捨六入五成雙」處理剛好一半的情況；JS toFixed 一律進位。
  const ax = Math.abs(x);
  let s = ax.toFixed(d);
  const y = ax * 10 ** d, fr = y - Math.floor(y);
  if (fr < 0.4999 || fr > 0.5001) return s;  // 離「剛好一半」很遠：toFixed 本身就正確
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
  if (p === 6 && x >= 1e-4 && x < 1e6) {  // 快速路徑：本來就不超過 6 位有效數字時，JS 和 Python 寫法相同
    const s = String(x);
    if (!s.includes("e")) {
      const dig = s.replace(".", "").replace(/^0+/, "");
      if (dig.length <= 6) return s;
    }
    let e = Math.floor(Math.log10(x));
    if (10 ** e > x) e--; else if (10 ** (e + 1) <= x) e++;
    let out = fixed(x, 5 - e);
    if (out.indexOf(".") < 0 ? out.length <= 6 : out.indexOf(".") <= 6) {
      if (out.includes(".")) out = out.replace(/0+$/, "").replace(/\.$/, "");
      return out;
    }
  }
  if (x === 0) return Object.is(x, -0) ? "-0" : "0";
  if (!Number.isFinite(x)) return x > 0 ? "inf" : x < 0 ? "-inf" : "nan";
  const neg = x < 0; x = Math.abs(x);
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

// fmt(x, ",.1f") / fmt(x, ".2f") / fmt(x, "g") / fmt(x, ",g") / fmt(n, ",") / fmt(n, "02d") / fmt(x, ".0f")
const SPECS = new Map();
export function fmt(x, spec) {
  let m = SPECS.get(spec);
  if (!m) { m = spec.match(/^(0?)(\d*)(,?)(?:\.(\d+))?([fgd%]?)$/); if (!m) throw new Error("fmt spec " + spec); SPECS.set(spec, m); }
  const [, zero, width, comma, prec, type] = m;
  let s, neg = x < 0 || Object.is(x, -0);
  if (type === "f" || type === "%") {
    const v = type === "%" ? x * 100 : x;
    s = fixed(v, prec === undefined ? 6 : Number(prec));
    neg = v > 0 || (v === 0 && !Object.is(v, -0)) ? false : v < 0 && Number(s.replace(/[^1-9]/g, "")) !== 0 ? true : Object.is(v, -0) || v < 0;
    if (comma) { const [a, b] = s.split("."); s = group(a) + (b !== undefined ? "." + b : ""); }
    if (type === "%") s += "%";
  } else if (type === "g") {
    s = gfmt(Math.abs(x), prec === undefined ? 6 : Math.max(1, Number(prec)));
    if (comma) { const [a, b] = s.split("."); s = (a.includes("e") ? a : group(a)) + (b !== undefined ? "." + b : ""); }
  } else { // d、空白：整數
    if (!Number.isInteger(x)) throw new Error("fmt int " + x + " " + spec);
    s = String(Math.abs(x));
    if (comma) s = group(s);
  }
  if (neg) s = "-" + s;
  if (width && s.length < Number(width)) s = zero ? (neg ? "-" + s.slice(1).padStart(Number(width) - 1, "0") : s.padStart(Number(width), "0")) : s.padStart(Number(width));
  return s;
}

// Python str(float)：整數值也寫成 12.0
export function pyfloat(x) {
  if (Number.isInteger(x) && Math.abs(x) < 1e16) return x.toFixed(1);
  if (x !== 0 && Math.abs(x) < 1e-4) return x.toExponential().replace(/e([+-])(\d)$/, "e$10$2");
  const r = String(x);
  return r.replace(/e([+-])(\d)$/, "e$10$2");
}

// html.escape（quote=True）
const ESC = /[&<>"']/;
export const esc = (s) => !ESC.test(s = String(s)) ? s : s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

// Python 的 // 和 -(-a // b)
export const floordiv = (a, b) => Math.floor(a / b);

// Python round()：五成雙
export function pyround(x, d = 0) {
  const s = fixed(x, d);
  const v = Number((x < 0 ? "-" : "") + s);
  return d === 0 ? v : v;
}

// CSV 讀寫（和 Python csv 模組相容的簡單版：資料裡沒有引號和逗號）
export function readCSV(text) {
  if (!text) return [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.length);
  if (!lines.length) return [];
  const head = splitCSV(lines[0]);
  return lines.slice(1).map((l) => { const c = splitCSV(l); const o = {}; head.forEach((h, i) => (o[h] = c[i] === undefined ? "" : c[i])); return o; });
}
export function splitCSV(line) {
  if (!line.includes('"')) return line.split(",");
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}
const NEEDQ = /[",\r\n]/;
export function csvCell(v) {
  if (typeof v === "number") return String(v);
  const s = String(v);
  return NEEDQ.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export const writeCSV = (head, rows) => [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

// 日期（不受時區影響）：date 物件只用年、月、日
export class D {
  constructor(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); this.t = t; this.year = t.getUTCFullYear(); this.month = t.getUTCMonth() + 1; this.day = t.getUTCDate(); }
  static iso(s) { const [y, m, d] = s.slice(0, 10).split("-").map(Number); const o = new D(y, m, d); if (o.month !== m || o.day !== d) throw new Error("bad date " + s); return o; }
  weekday() { return (this.t.getUTCDay() + 6) % 7; }
  add(days) { return D.fromT(this.t.getTime() + days * 864e5); }
  static fromT(ms) { const t = new Date(ms); return new D(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
  key() { return this.t.getTime(); }
  isoformat() { return `${String(this.year).padStart(4, "0")}-${String(this.month).padStart(2, "0")}-${String(this.day).padStart(2, "0")}`; }
  replaceYear(y) { const o = new D(y, this.month, this.day); return o.month === this.month ? o : null; }
}

// Python 3.12+ 的 sum()：浮點數用 Neumaier 補償加法，結果和 JS 逐項相加可能差最後一位。
export function pysum(xs) {
  let s = 0, c = 0;
  for (const x of xs) {
    const t = s + x;
    c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s;
    s = t;
  }
  return c && Number.isFinite(c) ? s + c : s;
}
