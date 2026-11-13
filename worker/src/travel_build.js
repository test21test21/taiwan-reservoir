// 觀光署 6 個原始 CSV → 網站用的 inbound／outbound／totals／purpose／ports.csv（scripts/fetch_travel.py build() 的 JS 版，輸出逐字相同）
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
function it(x) {
  x = pyStrip(String(x).replace(/,/g, "").replace(/%/g, "").trim());
  x = x.replace(/_/g, "");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(x)) return null;
  return Math.trunc(parseFloat(x));
}
function place(s) {
  s = pyStrip(s).replace(/\s+/g, " ");
  return s.replace(/([^\x00-\x7f])([A-Za-z])/g, "$1 $2");
}
function wide(text) {
  const r = rows(text);
  const years = r[0].slice(2);
  const out = [];
  for (const row of r.slice(1)) {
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
function long(text, cols) {
  const r = rows(text);
  const head = r[0].map(pyStrip);
  const out = [];
  for (const row of r.slice(1)) {
    if (row.length < head.length || !isDigit(pyStrip(row[0]))) continue;
    const p = place(row[2]);
    for (const c of cols) {
      const k = head.indexOf(c);
      if (k >= 0 && it(row[k]) !== null) out.push([parseInt(row[0], 10), p, c, it(row[k])]);
    }
  }
  return out;
}
// src：{7: 文字, 1: …}；回傳 {檔名: CSV 文字}
export function build(src) {
  const inb = yearlyTotal(src[12], "總計人數"), outb = yearlyTotal(src[17], "合計");
  const ys = [...new Set([...inb.keys(), ...outb.keys()])].sort((a, b) => a - b);
  return {
    "inbound.csv": writeCSV(["year", "area", "place", "count"], wide(src[7])),
    "outbound.csv": writeCSV(["year", "area", "place", "count"], wide(src[1])),
    "totals.csv": writeCSV(["year", "inbound", "outbound"], ys.map((y) => [y, inb.has(y) ? inb.get(y) : "", outb.has(y) ? outb.get(y) : ""])),
    "purpose.csv": writeCSV(["year", "place", "purpose", "count"], long(src[6], PURPOSES)),
    "ports.csv": writeCSV(["year", "place", "port", "count"], long(src[13], PORTS)),
  };
}
