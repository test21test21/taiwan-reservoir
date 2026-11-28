// 房市：建照、開工、使照（內政部統計處 內政統計查詢網，逐月）和房貸、建築貸款（中央銀行，逐月）。
// 不動產資訊平台擋外部主機，Shane 2026-11-28 說好：建照開工使照改用「住宅類總樓地板面積」（統計處沒有宅數），
// 房貸改用中央銀行的全國數字。
export const PERMIT = { "2.4.1": "c0850101", "2.3.2": "c0850401", "2.4.3": "c0850201" };  // 建照、開工、使照（按用途別）
export const PING = 3.30579;  // 1 坪 = 3.30579 平方公尺
export const CBC_URL = "https://www.cbc.gov.tw/public/data/OpenData/%E7%B6%93%E7%A0%94%E8%99%95/EF99M01.csv";

const roc = (y, m) => (y - 1911) + String(m).padStart(2, "0");
// 從 now 這一季往前 11 季的第一個月，到這個月（還沒公布的月份查詢網會略過）
export function permitURL(k, now) {
  const d = new Date(now + 8 * 3600e3);
  let y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) - 10;
  while (q < 0) { q += 4; y--; }
  return "https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=" + PERMIT[k]
    + "&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldspc=0,36,&codspc0=0,2,3,2,6,1,9,1,12,1,15,18,"
    + "&ym=" + roc(y, q * 3 + 1) + "&ymt=" + roc(d.getUTCFullYear(), d.getUTCMonth() + 1);
}

function cells(line) {  // 簡單 CSV：只有第一欄有引號
  const out = []; let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') { const j = line.indexOf('"', i + 1); out.push(line.slice(i + 1, j)); i = j + 2; }
    else { let j = line.indexOf(",", i); if (j < 0) j = line.length; out.push(line.slice(i, j)); i = j + 1; }
  }
  return out;
}

// CSV → { q: { "2026 Q3": { 縣市: 平方公尺 } }, n: { "2026 Q3": 月數 } }（只加逐月的列；全國＝區域別總計）
export function permitParse(text) {
  const lines = text.replace(/^﻿/, "").split("\n");
  const h = cells(lines[0].trim());
  const ai = h.findIndex((x) => /^總樓(地)?板面積/.test(x));
  const col = h.findIndex((x, i) => i > ai && x === "住宿類(H類)/住宅");
  if (ai < 0 || col < 0) throw new Error("內政統計建照：找不到住宅樓地板面積欄");
  const q = {}, mo = {};
  for (const line of lines.slice(1)) {
    const m = /^"(\d+)年 (\d+)月\/ ([^"]+)"/.exec(line);
    if (!m) continue;
    const r = cells(line.trim());
    const y = +m[1] + 1911, n = +m[2], lb = y + " Q" + (Math.floor((n - 1) / 3) + 1);
    const c = m[3].trim() === "區域別總計" ? "全國" : m[3].trim();
    const v = r[col] === "-" || r[col] === "" ? 0 : +r[col];
    if (!Number.isFinite(v)) throw new Error("內政統計建照：數字看不懂 " + line.slice(0, 60));
    const o = (q[lb] ||= {});
    o[c] = (o[c] || 0) + v;
    if (c === "全國") (mo[lb] ||= new Set()).add(n);
  }
  return { q, n: Object.fromEntries(Object.entries(mo).map(([k, s]) => [k, s.size])) };
}

// 央行 CSV → { "2026-09": [購置住宅貸款, 建築貸款]（百萬元） }
export function cbcParse(text) {
  const lines = text.replace(/^﻿/, "").split("\n").map((l) => l.trim()).filter(Boolean);
  const h = lines[0].split(",").map((x) => x.replace(/"/g, ""));
  const a = h.indexOf("消費者貸款-購置住宅貸款-原始值"), b = h.indexOf("建築貸款-原始值");
  if (a < 0 || b < 0) throw new Error("央行：找不到購置住宅貸款或建築貸款欄");
  const out = {};
  for (const l of lines.slice(1)) {
    const r = l.split(",").map((x) => x.replace(/"/g, ""));
    const m = /^(\d{4})M(\d{2})$/.exec(r[0]);
    if (!m || r[a] === "-" || r[b] === "-") continue;
    const x = +r[a], y = +r[b];
    if (Number.isFinite(x) && Number.isFinite(y)) out[m[1] + "-" + m[2]] = [x, y];
  }
  return out;
}

// 組進 D：建照開工使照最近 9 個完整的季（坪）；房貸最近 9 個季底（全國，百萬元）
export function permitAssemble(D, P, C, cs) {
  if (P && Object.keys(PERMIT).every((k) => P[k])) {
    const full = (k) => Object.keys(P[k].q).filter((q) => P[k].n[q] === 3);
    const qs = full("2.4.1").filter((q) => full("2.3.2").includes(q) && full("2.4.3").includes(q)).sort().slice(-9);
    if (qs.length === 9) {
      D.pip = { ...D.pip };
      for (const k of Object.keys(PERMIT)) D.pip[k] = Object.fromEntries(["全國", ...cs].map((c) => [c, qs.map((q) => Math.round((P[k].q[q][c] || 0) / PING))]));
      D.pipQ = qs;
    }
  }
  if (C) {
    const ms = Object.keys(C).filter((ym) => /-(03|06|09|12)$/.test(ym)).sort().slice(-9);
    if (ms.length === 9) {
      D.pip = { ...D.pip };
      D.pip["5.2.2"] = { "全國": ms.map((ym) => C[ym][0]) };
      D.pip["5.1.2"] = { "全國": ms.map((ym) => C[ym][1]) };
      D.loanQ = ms.map((ym) => ym.slice(0, 4) + " Q" + (+ym.slice(5) / 3));
      D.loanYM = ms[8];
    }
  }
  delete D.inv; delete D.invQ;
  return D;
}
