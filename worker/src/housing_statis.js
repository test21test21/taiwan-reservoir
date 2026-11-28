// 房市：建物所有權登記（內政部統計處 內政統計查詢網 statis.moi.gov.tw，表 c0510302，逐月）。
// 不動產資訊平台（pip）擋外部主機，這裡是同一份官方統計的另一個官方出口；加總成季後和頁面原本的 pip 4.1.x 逐季相同。
// 4.1.1＝所有權第一次登記、4.1.3＝買賣、4.1.7＝繼承、4.1.9＝贈與＋夫妻贈與（棟數）。
export const REG = { "4.1.1": ["所有權第一次登記"], "4.1.3": ["買賣"], "4.1.7": ["繼承"], "4.1.9": ["贈與", "夫妻贈與"] };
const ITEM = Object.fromEntries(Object.entries(REG).flatMap(([k, v]) => v.map((x) => [x, k])));

// 一季三個月（民國年月）的查詢網址
export function statisURL(q) {  // q："2026 Q3"
  const y = +q.slice(0, 4) - 1911, m1 = (+q.slice(-1) - 1) * 3 + 1;
  const ym = (m) => y + String(m).padStart(2, "0");
  return "https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=c0510302&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldlst=11&codspc0=0,2,3,2,6,1,9,1,12,1,15,16,&codspc1=0,14,"
    + "&ym=" + ym(m1) + "&ymt=" + ym(m1 + 2);
}

// CSV → { months: Set("2026-07",…), v: { 縣市: { "4.1.3": 棟數, … } } }（只加總逐月的列，年度合計的列不算）
export function statisParse(text) {
  const months = new Set(), v = {};
  for (const line of text.replace(/^﻿/, "").split("\n")) {
    const m = /^"(\d+)年\s*(\d+)月\/\s*([^/]+?)\/\s*([^"]+?)",([^,]*)/.exec(line);
    if (!m) continue;
    const k = ITEM[m[4]];
    months.add((+m[1] + 1911) + "-" + m[2].padStart(2, "0"));
    if (!k) continue;
    const c = m[3] === "區域別總計" ? "全國" : m[3];
    const n = m[5].trim() === "-" ? 0 : +m[5];
    if (!Number.isFinite(n)) throw new Error("內政統計：數字看不懂 " + line.slice(0, 80));
    const o = v[c] ||= { "4.1.1": 0, "4.1.3": 0, "4.1.7": 0, "4.1.9": 0 };
    o[k] += n;
  }
  return { months, v };
}
