// scripts/build_births.py 共用的圖表小工具（nice_scale、xlabels、lines_chart…）的 JS 版，輸出和 Python 逐字相同。
import { bb } from "./consts.json";
const C = { bb };
import { fmt, esc as e } from "./py.js";

export const { W, H, L, R, T, B, MON, PREFIX } = C.bb;
export const S = { LANG: "zh", EN: false, JA: false, KO: false };
export function setLang(lang) { Object.assign(S, { LANG: lang, EN: lang === "en", JA: lang === "ja", KO: lang === "ko" }); }

export const n = (x) => fmt(x, ",");
export function pct(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "▶";
  return `${arrow} ${fmt(Math.abs(d), ".1f")}%`;
}
export function ymLabel(ym) {
  const y = parseInt(ym.slice(0, 4), 10), m = parseInt(ym.slice(5), 10);
  return S.EN ? `${MON[m - 1]} ${y}` : S.JA ? `${y}年${m}月` : S.KO ? `${y}년 ${m}월` : `${y} 年 ${m} 月`;
}
export function niceScale(lo, hi, ticks = 4, zero = false) {
  if (zero) lo = 0;
  const span = (hi - lo) || hi || 1;
  const raw = span / ticks;
  const mag = 10 ** (String(Math.trunc(raw)).length - 1);
  let step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((v) => v >= raw);
  if (Math.max(Math.abs(lo), Math.abs(hi)) >= 10000) {
    step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((s) => s * 1000).find((v) => v >= step);
  }
  lo = Math.floor(lo / step) * step;
  hi = -Math.floor(-hi / step) * step;
  if (hi === lo) hi = lo + step;
  return [lo, hi, step];
}
export function short(v, wan = false) {
  v = Math.trunc(v);
  if (v < 0) return "−" + short(-v, wan);
  if (wan) {
    if (S.EN) return v === 0 ? "0" : v >= 1e6 ? `${fmt(v / 1e6, "g")}M` : `${fmt(v / 1000, "g")}k`;
    const w = S.JA ? "万" : S.KO ? "만" : " 萬";
    return v === 0 ? "0" : v >= 1e6 ? `${fmt(v / 10000, "g")}${w}` : `${fmt(v / 10000, ".1f")}${w}`;
  }
  return n(v);
}
export function frame(lo, hi, step, Y) {
  let out = "", g = lo;
  const wan = Math.max(Math.abs(lo), Math.abs(hi)) >= 10000;
  while (g <= hi + 1e-9) {
    out += `<line x1="${L}" x2="${W - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="${lo < 0 && Math.abs(g) < 1e-9 ? "z" : "g"}"/>`
      + `<text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${short(g, wan)}</text>`;
    g += step;
  }
  return out;
}
export function xlabels(X, labels) {
  const k = labels.length ? Math.max(...labels.map((x) => x[0])) : 0;
  let out = "";
  for (const [i, t, ...sm] of labels) {
    if (sm.length) {
      out += `<text class="xl" x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="middle">${t}</text>`
        + `<text class="xs" x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="middle">${sm[0]}</text>`;
      continue;
    }
    out += `<text x="${fmt(X(i), ".1f")}" y="${H - 8}" text-anchor="${i === 0 && X(i) - L < 12 ? "start" : i === k && W - R - X(i) < 12 ? "end" : "middle"}">${t}</text>`;
  }
  return out;
}
export function box(title, legend, svg, aria, defaultTip, extra = "") {
  return `<section class="box"><h2>${title}</h2>${legend}<p class="tip">${e(defaultTip)}</p>`
    + `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(aria)}">${svg}</svg>${extra}</section>`;
}
export function linesChart(nX, series, labels, tips, zero = false, endLabels = null, with0 = false) {
  const vals = series.flatMap(([, s]) => s.filter((v) => v !== null && v !== undefined)).concat(with0 ? [0] : []);
  const [lo, hi, step] = niceScale(Math.min(...vals), Math.max(...vals), 4, zero);
  const k = Math.max(1, nX - 1);
  const X = (i) => L + (W - L - R - (endLabels ? (S.EN ? 44 : 34) : 0)) * i / k;
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  let svg = frame(lo, hi, step, Y);
  const ends = [];
  for (const [cls, s] of series) {
    const pts = []; let pen = "M";
    s.forEach((v, i) => {
      if (v === null || v === undefined) { pen = "M"; return; }
      pts.push(`${pen}${fmt(X(i), ".1f")},${fmt(Y(v), ".1f")}`); pen = "L";
    });
    svg += `<path d="${pts.join(" ")}" class="line ${cls}"/>`;
    let last = null;
    s.forEach((v, i) => { if (v !== null && v !== undefined) last = i; });
    if (last !== null && ["b", "d", "y0"].includes(cls)) svg += `<circle cx="${fmt(X(last), ".1f")}" cy="${fmt(Y(s[last]), ".1f")}" r="4" class="dot ${cls}"/>`;
    if (endLabels && last !== null && cls in endLabels) ends.push([Y(s[last]), X(last), endLabels[cls]]);
  }
  ends.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  for (let i = 1; i < ends.length; i++) ends[i][0] = Math.max(ends[i][0], ends[i - 1][0] + 15);
  svg += ends.map(([y, x, t]) => `<text x="${fmt(x + 8, ".1f")}" y="${fmt(y + 4, ".1f")}" class="lab">${t}</text>`).join("");
  svg += xlabels(X, labels);
  const cw = nX > 1 ? X(1) - X(0) : W - L - R;
  svg += tips.map((t, i) => `<rect x="${fmt(X(i) - cw / 2, ".1f")}" y="${T}" width="${fmt(cw, ".1f")}" height="${H - T - B}" class="hit" tabindex="0" data-tip="${e(t)}"/>`).join("");
  return svg;
}
export function signed(v, wan = false) {
  return v === 0 ? "0" : (v < 0 ? "−" : "+") + short(Math.abs(v), wan).replace(/ /g, "");
}
