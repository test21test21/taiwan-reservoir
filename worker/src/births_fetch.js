// 抓內政部戶政司每月各村里出生、死亡、人口（scripts/fetch_births.py 的 Worker 版），加總成各縣市，接在 R2 的 data/births/monthly.csv 後面。
// 一頁約 2.6 MB，免費方案 CPU 只有 10 毫秒：每次排程只抓一頁、用字串搜尋取欄位（不整個 JSON.parse），進度存在 R2 的 state/births.json。
const API = "https://www.ris.gov.tw/rs-opendata/api/v1/datastore";
const KEY = "data/births/monthly.csv";
const STATE = "state/births.json";
import { fill } from "./births_fill.js";
const ZH = { "區域別": "site_id", "出生數_合計_男": "birth_total_m", "出生數_合計_女": "birth_total_f", "死亡人數_男": "death_m", "死亡人數_女": "death_f", "人口數_合計": "people_total" };
const FIELDS = ["birth_total_m", "birth_total_f", "death_m", "death_f", "people_total"];

const n = (x) => { const s = String(x === undefined || x === null ? "" : x).replace(/,/g, "").trim(); return s === "" ? 0 : /^[+-]?\d+$/.test(s) ? parseInt(s, 10) : 0; };
const tableFor = (y, m) => (y * 100 + m >= 202009 ? "ODRP061" : "ODRP012");
function field(rec, key) {
  let i = rec.indexOf('"' + key + '":');
  if (i >= 0) i += key.length + 3;
  else {
    for (const [zh, en] of Object.entries(ZH)) {
      if (en !== key) continue;
      i = rec.indexOf('"' + zh + '":');
      if (i >= 0) { i += zh.length + 3; break; }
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

export async function updateBirths(env, read) {
  const tw = new Date(Date.now() + 8 * 3600e3);
  const today = tw.toISOString().slice(0, 10);
  let st = null;
  const so = await env.SITE.get(STATE);
  if (so) st = await so.json();
  if (!st) {
    let csv = await read(KEY);
    if (!csv) throw new Error("讀不到 monthly.csv");
    // 2022 年 3 月官方月報缺：補上算好的那 22 列（只會寫一次）
    const fixed = fill(csv);
    if (fixed !== csv) { await env.SITE.put(KEY, fixed); return "補上 2022-03（官方年報推算）"; }
    const last = csv.trimEnd().split(/\r?\n/).pop().slice(0, 7);
    let y = Number(last.slice(0, 4)), m = Number(last.slice(5, 7)) + 1;
    if (m === 13) { y++; m = 1; }
    if (y * 100 + m > tw.getUTCFullYear() * 100 + tw.getUTCMonth() + 1) return "已是最新：" + last;
    st = { y, m, page: 1, pages: 1, agg: {}, tried: "" };
  }
  if (st.page === 1 && st.tried === today) return `${st.y}-${st.m} 今天已試過，明天再試`;
  const ym = `${st.y - 1911}${String(st.m).padStart(2, "0")}`;
  const r = await fetch(`${API}/${tableFor(st.y, st.m)}/${ym}?PAGE=${st.page}`, { headers: { "user-agent": "taiwandata.info" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error("戶政司 HTTP " + r.status);
  const text = await r.text();
  const start = text.indexOf("[");
  const empty = start < 0 || !/[{]\s*"/.test(text.slice(start, start + 50));
  if (empty) {
    if (st.page === 1) { st.tried = today; await env.SITE.put(STATE, JSON.stringify(st)); return `${st.y}-${st.m} 查無資料（還沒公布）`; }
  } else {
    st.pages = n(header(text, "totalPage")) || 1;
    const add = (site, vals) => {
      const county = [...site.trim()].slice(0, 3).join("");
      if (!county) return;
      const a = st.agg[county] || (st.agg[county] = [0, 0, 0, 0, 0]);
      vals.forEach((v, i) => (a[i] += n(v)));
    };
    // 快速路徑：一個正規表示式掃過整頁（欄位順序固定）；筆數對不上就逐筆找欄位
    const re = /"site_id":"([^"]*)"[^}]*?"people_total":"([^"]*)"[^}]*?"birth_total_m":"([^"]*)","birth_total_f":"([^"]*)"[^}]*?"death_m":"([^"]*)","death_f":"([^"]*)"/g;
    const hits = [];
    let m;
    while ((m = re.exec(text))) hits.push(m);
    const size = n(header(text, "pageDataSize"));
    if (size && hits.length === size) for (const h of hits) add(h[1], [h[3], h[4], h[5], h[6], h[2]]);
    else for (const rec of text.slice(start).split(/\}\s*,\s*\{/)) add(field(rec, "site_id"), FIELDS.map((k) => field(rec, k)));
  }
  if (!empty && st.page < st.pages) {
    st.page++;
    await env.SITE.put(STATE, JSON.stringify(st));
    return `${st.y}-${st.m} 第 ${st.page - 1}/${st.pages} 頁`;
  }
  // 這個月抓完：接到 monthly.csv 後面（月份最新，排序不變），刪掉進度
  const csv = fill(await read(KEY));
  const nl = csv.includes("\r\n") ? "\r\n" : "\n";
  const key = `${st.y}-${String(st.m).padStart(2, "0")}`;
  if (csv.includes(nl + key + ",")) { await env.SITE.delete(STATE); return key + " 已經有了"; }
  const counties = Object.keys(st.agg).sort();
  const add = counties.map((c) => [key, c, ...st.agg[c]].join(",")).join(nl);
  await env.SITE.put(KEY, csv.replace(/(\r?\n)*$/, "") + nl + add + nl);
  await env.SITE.delete(STATE);
  return `${key} 完成：${counties.length} 縣市`;
}
