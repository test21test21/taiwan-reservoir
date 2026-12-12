// 首頁「水庫」那一列的數字和小圖（scripts/build_home.py 的 JS 版，輸出逐字相同）。
// 「房市」那一列：房市自動更新上線後，用排程算好的 data.json 換數字和長條（也是逐字照 build_home.py）。其他列每月才變，維持靜態。
import { fmt, esc as e, readCSV, splitCSV, pysum } from "./py.js";

export const MAJOR = new Set(["10201", "10205", "10401", "10405", "10501", "10601", "20101", "20201", "20202", "20501", "20502",
  "20503", "20509", "30301", "30401", "30501", "30502", "30503", "30802", "30901", "31201"]);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const T = {
  zh: { pt: " 個百分點", vs_ly: "比去年同期", updated: "資料更新" },
  en: { pt: " pp", vs_ly: "vs. a year ago", updated: "Updated" },  // pp＝百分點（2026-12-12 翻譯審查，Shane「1 1」）
  ja: { pt: "ポイント", vs_ly: "前年同期比", updated: "データ更新" },
  ko: { pt: "%p", vs_ly: "전년 동기 대비", updated: "데이터 업데이트" },
};
// datetime.fromisoformat(iso) 再照各語言格式寫（不換時區）
export function dt(lang, iso) {
  const mo = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10)), hm = iso.slice(11, 16);
  return lang === "en" ? `${MON[mo - 1]} ${d}, ${hm}` : `${mo}/${d} ${hm}`;
}
export function lineChart(vals, w = 140, h = 44) {
  if (vals.length < 2) return "";
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = (hi - lo) || 1;
  const pts = vals.map((v, i) => [3 + i * (w - 9) / (vals.length - 1), 5 + (h - 12) * (1 - (v - lo) / span)]);
  const d = pts.map(([x, y]) => `${fmt(x, ".1f")},${fmt(y, ".1f")}`).join(" ");
  const [x, y] = pts[pts.length - 1];
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="base" d="M0 ${h - 0.5}H${w}"/>`
    + `<polygon class="area" points="3,${h - 1} ${d} ${fmt(x, ".1f")},${h - 1}"/><polyline class="ln" points="${d}"/>`
    + `<path class="pt" d="M${fmt(x, ".1f")} ${fmt(y, ".1f")}h0"/></svg>`;
}
function chip(val, label, unit = "%", digits = 1) {
  if (val === null || val === undefined) return "";
  const [cls, arrow] = val > 0.05 ? ["up", "▲"] : val < -0.05 ? ["down", "▼"] : ["flat", "▶"];
  return `<span class="chg"><b class="chip ${cls}">${arrow} ${fmt(Math.abs(val), `.${digits}f`)}${unit}</b>${e(label)}</span>`;
}

// history.csv 依日期排序：只留下最後 n 個「有主要水庫資料」的日期（結果和讀整個檔案相同，但快很多）
function recent(text, n) {
  text = text.replace(/^\uFEFF/, "");
  const nl = text.indexOf("\n"), head = splitCSV(text.slice(0, nl).replace(/\r$/, ""));
  const iD = head.indexOf("date"), iI = head.indexOf("id"), iP = head.indexOf("percent"), iC = head.indexOf("capacity");
  const seen = new Set();
  let end = text.length, cut = nl + 1;  // cut：要保留的第一列的開頭
  while (end > nl + 1) {
    const s = text.lastIndexOf("\n", end - 1), line = text.slice(s + 1, end).replace(/\r$/, "");
    if (line) {
      const c = splitCSV(line);
      if (MAJOR.has(c[iI]) && c[iP] && c[iC] && Number(c[iP]) >= 0 && !seen.has(c[iD])) {
        if (seen.size === n) { cut = end + 1; break; }
        seen.add(c[iD]);
      }
    }
    end = s;
  }
  return text.slice(0, nl + 1) + text.slice(cut);
}
export function reservoirData(latestText, historyText) {
  const lat = JSON.parse(latestText);
  const maj = lat.reservoirs.filter((r) => MAJOR.has(r.id) && r.percent !== null && r.percent !== undefined && r.percent >= 0 && !r.suspect && r.capacity)
    .map((r) => ({ ...r, percent: Math.min(r.percent, 100), last_year_percent: r.last_year_percent === null || r.last_year_percent === undefined ? null : Math.min(r.last_year_percent, 100) }));
  const cap = pysum(maj.map((r) => r.capacity));
  const ly = maj.filter((r) => r.last_year_percent !== null);
  const daily = new Map();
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
    when: maj.map((r) => r.observed_at).reduce((a, b) => (b > a ? b : a)),
    spark: days.map((d) => daily.get(d)[0] / daily.get(d)[1]),
    generated_at: lat.generated_at,
  };
}
// 回傳水庫那一列的 .fig 裡的 .num／.chg、.viz 的圖、.when 文字，以及頂端「資料更新」
export function rows(lang, r, p) {
  const t = T[lang];
  return {
    reservoir: { num: `${fmt(r.pct, ".1f")}<small>%</small>`, chg: chip(r.last_year !== null ? r.pct - r.last_year : null, t.vs_ly, t.pt), chart: lineChart(r.spark), when: dt(lang, r.when) },
    updated: r.generated_at ? `${t.updated} ${e(dt(lang, r.generated_at))}` : null,
  };
}

// ---------- 房市那一列（build_home.py：全國住宅交易件數＝成屋＋預售屋，比去年同一季） ----------
const TH = {
  zh: { count: (n) => `${fmt(n, ",d")}<small>件</small>`, vs: "比去年同季", when: (q) => `${q.slice(0, 4)} 年第 ${q.slice(-1)} 季` },
  en: { count: (n) => fmt(n, ",d"), vs: "vs. same quarter last year", when: (q) => `Q${q.slice(-1)} ${q.slice(0, 4)}` },
  ja: { count: (n) => `${fmt(n, ",d")}<small>件</small>`, vs: "前年同期比", when: (q) => `${q.slice(0, 4)}年第${q.slice(-1)}四半期` },
  ko: { count: (n) => `${fmt(n, ",d")}<small>건</small>`, vs: "전년 동기 대비", when: (q) => `${q.slice(0, 4)}년 ${q.slice(-1)}분기` },
};
export function barChart(vals, w = 140, h = 44) {
  if (!vals.length) return "";
  const hi = Math.max(...vals) || 1, n = vals.length, gap = n > 16 ? 2 : 3, bw = (w - gap * (n - 1)) / n;
  const out = vals.map((v, i) => {
    const bh = Math.max(1.5, (h - 4) * v / hi);
    return `<rect class="${i === n - 1 ? "last" : "b"}" x="${fmt(i * (bw + gap), ".1f")}" y="${fmt(h - bh, ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(bh, ".1f")}" rx="1"/>`;
  });
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${out.join("")}</svg>`;
}
export function barLabels(labels) {
  const gap = labels.length > 16 ? 2 : 3;
  return `<span class="ql" style="column-gap:${fmt(gap / 140 * 100, ".3f")}%">` + labels.map((x) => `<span><i>${e(x.slice(0, 5))}</i>${e(x.slice(5))}</span>`).join("") + "</span>";
}
export function housingRow(lang, D) {
  const tx = D.tx["全國"], qs = D.txSeasons, t = TH[lang];
  const n = tx.A.map((a, i) => a + tx.B[i]);
  const [y, q] = qs[qs.length - 1].split(" Q"), ago = `${+y - 1} Q${q}`, j = qs.indexOf(ago);
  const last = n[n.length - 1];
  return { num: t.count(last), chg: chip(j >= 0 ? (last / n[j] - 1) * 100 : null, t.vs), chart: barChart(n), labels: barLabels(qs), when: t.when(qs[qs.length - 1]) };
}
