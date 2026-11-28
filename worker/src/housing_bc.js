// 房市：預售屋建案備查（內政部實價登錄「預售屋建案」ZIP，每月 1 日更新）。
// 每個縣市一個 {代碼}_lvr_buildcase.csv；同一建案會重複出現，用最後一欄「編號」去重（沒有編號就用整列）。
// 戶數＝第 5 欄「層棟戶數」；月份＝第 6 欄起第一個 1yyMMdd 格式的日期（申報備查日期）。
// 和 2026-11-28 在 Chrome 算出頁面 bcM 的規則相同，22 縣市逐月核對過。
import { CO } from "./housing_plvr.js";

// ZIP 目錄：每個檔案的名稱和壓縮資料位置
export function zipList(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("zip: 找不到目錄");
  let p = dv.getUint32(e + 16, true);
  const n = dv.getUint16(e + 10, true), td = new TextDecoder(), out = [];
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("zip: 目錄格式不對");
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = td.decode(u.subarray(p + 46, p + 46 + nl));
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    out.push({ name, method, start, csize, usize });
    p += 46 + nl + xl + cl;
  }
  return out;
}

// 解開一個檔案（瀏覽器內建的解壓，不佔 Worker 的計算時間）
export async function unzipText(buf, e) {
  const src = new Uint8Array(buf, e.start, e.csize);
  if (e.method === 0) return new TextDecoder().decode(src);
  if (e.method !== 8) throw new Error("zip: 不支援的壓縮方式 " + e.method);
  const ds = new Blob([src]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(ds).text();
}

// 一個縣市的 CSV → { "2026-09": 戶數, ... }
export function bcCount(text) {
  const out = {}, seen = new Set();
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
    for (let j = 5; j < r.length; j++) if (/^1\d{6}$/.test(r[j])) { d = r[j]; break; }
    if (!d) continue;
    const ym = (+d.slice(0, 3) + 1911) + "-" + d.slice(3, 5);
    out[ym] = (out[ym] || 0) + (parseInt(r[4], 10) || 0);
  }
  return out;
}

export const bcEntries = (list) => list.filter((e) => /^[a-z]_lvr_buildcase\.csv$/.test(e.name) && CO[e.name[0]]);

const addM = (ym, k) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + k, 1)); return d.toISOString().slice(0, 7); };
export { addM };

// 各縣市逐月 → 頁面用的 bcMonths、bcM、bcFrom、bcTo
// 比較區間：最新月份的前一個月往回 6 個月（最新月份還在陸續申報）；圖從 bcFrom 畫 7 個月，去年同期往前 12 個月
export function bcBuild(byCounty, counties) {
  let last = null;
  for (const m of Object.values(byCounty)) for (const ym in m) if (!last || ym > last) last = ym;
  if (!last) throw new Error("預售備查：沒有任何月份");
  const bcTo = addM(last, -1), bcFrom = addM(bcTo, -5), first = addM(bcFrom, -12);
  const months = [];
  for (let ym = first; ym <= last; ym = addM(ym, 1)) months.push(ym);
  const bcM = {}, nat = months.map(() => 0);
  for (const c of counties) {
    const m = byCounty[c] || {};
    bcM[c] = months.map((ym, i) => { const v = m[ym] || 0; nat[i] += v; return v; });
  }
  bcM["全國"] = nat;
  return { bcMonths: months, bcM, bcFrom, bcTo };
}
