// 觀光署 7 個原始 CSV → 網站用的 inbound／outbound／totals／purpose／ports／outports.csv（前 5 個是 scripts/fetch_travel.py build() 的 JS 版，輸出逐字相同）
// outports.csv（2026-12 加）：opendata/3「國人出國搭乘交通工具及出境港口」，欄位和 13（來台入境港口）一樣，第 3 欄是首站抵達地
import { writeCSV } from "./py.js";

const PURPOSES = ["業務", "觀光", "探親", "會議", "求學", "展覽", "醫療", "其他"];
const PORTS = ["飛機松山", "飛機桃園", "飛機臺中", "飛機高雄", "飛機其他", "輪船小計"];

// Python csv.reader：引號內可以有逗號、換行；空行回傳 []
export function rows(text) {
  text = text.replace(/^﻿/, "");
  const out = [];
  let row = [], cur = "", q = false, i = 0, any = false;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i += 2; continue; } q = false; i++; continue; }
      cur += ch; i++; continue;
    }
    if (ch === '"' && cur === "") { q = true; any = true; i++; continue; }
    if (ch === ",") { row.push(cur); cur = ""; any = true; i++; continue; }
    if (ch === "\r" || ch === "\n") {
      if (any || cur !== "") row.push(cur);
      out.push(row); row = []; cur = ""; any = false;
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    cur += ch; i++;
  }
  if (any || cur !== "") { row.push(cur); out.push(row); }
  return out;
}
const pyStrip = (s) => s.replace(/^[\s\u001c-\u001f\u0085]+|[\s\u001c-\u001f\u0085]+$/g, "");
const isDigit = (s) => s.length > 0 && /^\d+$/.test(s);
const INT = /^\d{1,15}$/;
function it(x) {
  if (INT.test(x)) return +x;
  x = pyStrip(String(x).replace(/,/g, "").replace(/%/g, "").trim());
  x = x.replace(/_/g, "");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(x)) return null;
  return Math.trunc(parseFloat(x));
}
function place(s) {
  s = pyStrip(s).replace(/\s+/g, " ");
  return s.replace(/([^\x00-\x7f])([A-Za-z])/g, "$1 $2");
}
// 第 i 段（共 n 段）的資料列
const part = (r, i, n) => { const m = r.length - 1, a = Math.floor(m * i / n), b = Math.floor(m * (i + 1) / n); return r.slice(1 + a, 1 + b); };
function wide(text, i = 0, n = 1) {
  const r = rows(text);
  const years = r[0].slice(2);
  const out = [];
  for (const row of part(r, i, n)) {
    if (row.length < 3) continue;
    const vals = row.slice(2);
    for (let k = 0; k < Math.min(years.length, vals.length); k++) {
      const v = it(vals[k]), y = pyStrip(years[k]);
      if (v !== null && isDigit(y)) out.push([parseInt(years[k], 10), pyStrip(row[0]), place(row[1]), v]);
    }
  }
  return out;
}
function yearlyTotal(text, col) {
  const r = rows(text);
  const i = r[0].includes(col) ? r[0].indexOf(col) : 1;
  const o = new Map();
  for (const row of r.slice(1)) if (row.length && isDigit(pyStrip(row[0])) && it(row[i]) !== null) o.set(parseInt(row[0], 10), it(row[i]));
  return o;
}
function long(text, cols, i = 0, n = 1) {
  const r = rows(text);
  const head = r[0].map(pyStrip);
  const out = [], ks = cols.map((c) => [c, head.indexOf(c)]).filter(([, k]) => k >= 0);
  for (const row of part(r, i, n)) {
    if (row.length < head.length || !isDigit(pyStrip(row[0]))) continue;
    const p = place(row[2]), y = parseInt(row[0], 10);
    for (const [c, k] of ks) { const v = it(row[k]); if (v !== null) out.push([y, p, c, v]); }
  }
  return out;
}
// 一次只做一段（免費方案 CPU 10 毫秒）：[檔名, 第幾段, 共幾段]；每段輸出接起來就是完整的 CSV
export const JOBS = [["inbound.csv", 0, 2], ["inbound.csv", 1, 2], ["outbound.csv", 0, 1], ["totals.csv", 0, 1],
  ...[0, 1, 2, 3].map((i) => ["purpose.csv", i, 4]), ...[0, 1, 2, 3].map((i) => ["ports.csv", i, 4]), ...[0, 1, 2, 3].map((i) => ["outports.csv", i, 4])];
const HEAD = { "inbound.csv": ["year", "area", "place", "count"], "outbound.csv": ["year", "area", "place", "count"], "totals.csv": ["year", "inbound", "outbound"],
  "purpose.csv": ["year", "place", "purpose", "count"], "ports.csv": ["year", "place", "port", "count"], "outports.csv": ["year", "place", "port", "count"] };
export function buildPart(f, i, n, src) {
  let body;
  if (f === "inbound.csv") body = wide(src[7], i, n);
  else if (f === "outbound.csv") body = wide(src[1], i, n);
  else if (f === "totals.csv") {
    const inb = yearlyTotal(src[12], "總計人數"), outb = yearlyTotal(src[17], "合計");
    const ys = [...new Set([...inb.keys(), ...outb.keys()])].sort((a, b) => a - b);
    body = ys.map((y) => [y, inb.has(y) ? inb.get(y) : "", outb.has(y) ? outb.get(y) : ""]);
  } else if (f === "purpose.csv") body = long(src[6], PURPOSES, i, n);
  else if (f === "outports.csv") body = long(src[3], PORTS, i, n);
  else body = long(src[13], PORTS, i, n);
  const t = writeCSV(HEAD[f], body);
  return i === 0 ? t : t.slice(t.indexOf("\r\n") + 2);
}
export const SRC = { "inbound.csv": [7], "outbound.csv": [1], "totals.csv": [12, 17], "purpose.csv": [6], "ports.csv": [13], "outports.csv": [3] };
export function build(src) {
  const o = {};
  for (const [f, i, n] of JOBS) o[f] = (o[f] || "") + buildPart(f, i, n, src);
  return o;
}
