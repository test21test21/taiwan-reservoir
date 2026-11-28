// 房市：財政部「賦稅收入初步統計」新聞稿（每月 10 日前後）。
// 新聞稿列表 → 最新一期的新聞稿頁 → 附件 ODS：61201（房地合一所得稅，各縣市，千元）、6820（整體賦稅，契稅，百萬元）。
// 換算和頁面原本的 hl、deed 相同：
// - 房地合一只看「個人」（9 月等月份營利事業也有本月數，頁面原本就只算個人）
// - 全國＝[本月千元/1e5, (本月−較上年同月增減)/1e5]（億元）
// - 縣市＝[百萬元 m/100, m/(1+增減率/100)/100]（m＝千元/1000 四捨五入）；m 是 0 或增減率不是數字時去年欄是 null
// - 契稅＝[本月百萬/100, (本月−增減)/100]（億元）
import { zipEntry } from "./inflate.js";
import { scan } from "./ods_rows.js";

export const MOF_LIST = "https://www.mof.gov.tw/multiplehtml/384fb3077bb349ea973e7fc6f13b6974?categoryCode=STAT";

// 列表頁 → 最新的 [{ ym: "2026-10", url }]（新到舊）
export function mofList(html) {
  const out = [];
  const re = /href="(\/singlehtml\/384fb3077bb349ea973e7fc6f13b6974\?cntId=[0-9a-f]+)"[^>]*title='(\d+)年(\d+)月(?:全國)?賦稅收入初步統計'/g;
  for (let m; (m = re.exec(html));) out.push({ ym: (+m[2] + 1911) + "-" + m[3].padStart(2, "0"), url: "https://www.mof.gov.tw" + m[1] });
  return out.sort((a, b) => (a.ym < b.ym ? 1 : -1));
}

// 新聞稿頁 → 兩個附件 ODS 的網址
export function mofRelease(html, ym) {
  const r = String(+ym.slice(0, 4) - 1911) + ym.slice(5);
  const find = (id) => {
    const m = new RegExp('href="(https://service\\.mof\\.gov\\.tw/public/Data/statistic/news/[^"/]+/' + id + "_" + r + '\\.ods)\\s*"').exec(html);
    if (!m) throw new Error("財政部：新聞稿頁找不到 " + id + "_" + r + ".ods");
    return m[1];
  };
  return { hl: find("61201"), deed: find("6820") };
}

export async function odsRows(buf) {
  const e = zipEntry(buf, "content.xml");
  const src = new Uint8Array(buf, e.start, e.csize);
  let txt;
  if (e.method === 0) txt = new TextDecoder().decode(src);
  else txt = await new Response(new Blob([src]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  return scan(txt).items.filter((x) => Array.isArray(x));
}

const name = (s) => s.replace(/[\s　]/g, "");
const num = (s) => (s === undefined || s === "" || !Number.isFinite(+s) ? null : +s);

// 61201 → { 全國: [今年, 去年], 新北市: [...], ... }（用「個人」那三欄：9 月等月份營利事業也有本月數，頁面一直是看個人）
export function hlParse(rows, counties) {
  const hr = rows.find((r) => r.some((x) => name(x) === "個人"));
  if (!hr) throw new Error("財政部 61201：找不到「個人」欄");
  const p = hr.findIndex((x) => name(x) === "個人");
  const out = {};
  for (const r of rows) {
    const c = name(r[0] || ""), v = num(r[p]), d = num(r[p + 1]), rate = num(r[p + 2]);
    if (v === null) continue;
    if (c === "總計") out["全國"] = [v / 1e5, d === null ? null : (v - d) / 1e5];
    else if (counties.includes(c)) {
      const m = Math.round(v / 1000);  // 百萬元
      out[c] = [m / 100, m && rate !== null ? m / (1 + rate / 100) / 100 : null];
    }
  }
  if (!out["全國"] || Object.keys(out).length < counties.length + 1) throw new Error("財政部 61201：縣市不齊（" + Object.keys(out).length + "）");
  return out;
}

// 6820 → [今年, 去年]（契稅）
export function deedParse(rows) {
  for (const r of rows) if (name(r[0] || "") === "契稅") {
    const v = num(r[2]), d = num(r[3]);
    if (v === null || d === null) break;
    return [v / 100, (v - d) / 100];
  }
  throw new Error("財政部 6820：找不到契稅");
}
