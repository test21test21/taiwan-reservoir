// 航班頁（scripts/build_flights.py）的 JS 版，輸出和 Python 逐字相同；旅客頁也共用這裡的小工具。
import { bb, ja, ko } from "./consts.json";
const C = { bb, ja, ko };
import { SCOPES as F_SCOPES, TAIWAN, VIEWS, DEST_XY, AIRPORT_XY, en as Fen, ja as Fja, ko as Fko } from "./consts_fl.json";
const F = { SCOPES: F_SCOPES, TAIWAN, VIEWS, DEST_XY, AIRPORT_XY, en: Fen, ja: Fja, ko: Fko };
import { fmt, esc as e, readCSV } from "./py.js";
import { S, setLang as bbSetLang, ymLabel, xlabels } from "./charts.js";

export const { W, H, L, R, T, B, MON, PREFIX } = C.bb;
const SITE = "https://taiwandata.info";
const SCOPES = F.SCOPES;
export const tr = (zh, en, ja, ko) => (S.EN ? en : S.JA ? ja : S.KO ? ko : zh);
export const n = (x) => fmt(x, ",");
const f1 = (x) => fmt(x, ".1f");
export function setLang(lang) { bbSetLang(lang); }

export function wan(x) {
  if (S.EN) return x >= 1e6 ? `${fmt(x / 1e6, ".2f")}M` : x >= 1e4 ? `${fmt(x / 1e3, ".0f")}k` : n(x);
  return x >= 1e4 ? `${fmt(x / 1e4, ",.1f")}${S.JA ? "万" : S.KO ? "만" : " 萬"}` : n(x);
}
export function pct(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  return `${d > 0 ? "▲" : d < 0 ? "▼" : "▶"} ${f1(Math.abs(d))}%`;
}
export function ap(code) {
  const [zh, en] = F.en.AIRPORTS[code] || [code, code];
  return S.EN ? en : S.JA ? F.ja.AIRPORTS[code] ?? zh : S.KO ? F.ko.AIRPORTS[code] ?? zh : zh;
}
const dest = (x) => (S.EN ? F.en.DESTS[x] ?? x : S.JA ? F.ja.DESTS[x] ?? x : S.KO ? F.ko.DESTS[x] ?? x : x);

// 世界地圖底圖（worldmap.svg）；world 是 /data/world-map.json 的原文（國家代碼是數字，JSON.parse 會打亂順序，所以直接掃文字）
export function parseWorld(text) {
  const w = JSON.parse(text);
  const i = text.indexOf('"countries"'), j = text.indexOf("{", i);
  let depth = 0, end = j;
  for (; end < text.length; end++) { if (text[end] === "{") depth++; else if (text[end] === "}" && --depth === 0) break; }
  const list = [], re = /"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g, body = text.slice(j + 1, end);
  let m;
  while ((m = re.exec(body))) list.push([JSON.parse('"' + m[1] + '"'), JSON.parse('"' + m[2] + '"')]);
  return { width: w.width, height: w.height, list };
}
export function worldSvg(world, id, label, classes = "", extra = "") {
  let paths = "";
  for (const [k, d] of world.list) paths += `<path data-id="${k}" class="c${k === F.TAIWAN ? " tw" : ""}" d="${d}"/>`;
  const v = F.VIEWS;
  return `<div class="wmwrap"><svg class="wm ${classes}" id="${id}" viewBox="${v.asia}" data-asia="${v.asia}" `
    + `data-world="${v.world}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${label}">`
    + `<rect class="sea" x="-500" y="-500" width="${world.width + 1000}" height="${world.height + 1000}"/>`
    + `<g class="land">${paths}</g><g class="ov"></g></svg>${extra}</div>`;
}

// files：{ "segments.csv": 文字, "airports.csv", "loadfactor.csv", "ytd.json", routes: {期間: 文字} }
export function load(files) {
  const seg = {};
  for (const r of readCSV(files["segments.csv"] || "")) {
    const o = {};
    for (const k in r) if (k !== "period") o[k] = parseInt(r[k], 10);
    seg[r.period] = o;
  }
  const airports = {};
  for (const r of readCSV(files["airports.csv"] || "")) (airports[r.period] ||= {})[r.airport] = parseInt(r.pax, 10);
  const lf = {};
  for (const r of readCSV(files["loadfactor.csv"] || "")) {
    if ((r.region ?? "all") !== "all") continue;
    const o = {};
    for (const k in r) if (!["month", "scope", "region"].includes(k)) o[k] = k === "lf" ? parseFloat(r[k]) : parseInt(r[k], 10);
    (lf[r.scope] ||= {})[r.month] = o;
  }
  const routes = {};
  for (const p of Object.keys(files.routes || {}).sort()) routes[p] = readCSV(files.routes[p]);
  const ytd = files["ytd.json"] ? JSON.parse(files["ytd.json"]) : {};
  return { seg, airports, lf, routes, ytd };
}

export function segButtons(attr, items, on) {
  return `<div class="seg" role="group" ${attr}>` + items.map(([k, label]) => `<button type="button" data-k="${k}" aria-pressed="${k === on ? "true" : "false"}">${label}</button>`).join("") + "</div>";
}
function scale(hi, ticks = 4) {
  const raw = hi / ticks;
  const mag = 10 ** (String(Math.trunc(raw)).length - 1);
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((v) => v >= raw);
  return [0, -Math.floor(-hi / step) * step, step];
}
function axis(v) {
  if (v === 0) return "0";
  if (S.EN) return v >= 1e6 ? `${fmt(v / 1e6, "g")}M` : `${fmt(v / 1e3, "g")}k`;
  return v >= 1e4 ? `${fmt(v / 1e4, "g")}${S.JA ? "万" : S.KO ? "만" : " 萬"}` : n(v);
}
function frame(lo, hi, step, Y) {
  let out = "", g = lo;
  while (g <= hi + 1e-9) {
    out += `<line x1="${L}" x2="${W - R}" y1="${f1(Y(g))}" y2="${f1(Y(g))}" class="g"/>`
      + `<text x="${L - 5}" y="${f1(Y(g) + 4)}" text-anchor="end">${axis(g)}</text>`;
    g += step;
  }
  return out;
}
function monthTicks(months) {
  const k = months.length - 1;
  return months.map((mm, i) => [i, `${parseInt(mm.slice(0, 4), 10)}/${parseInt(mm.slice(5), 10)}`, mm])
    .filter(([i, , mm]) => i === 0 || i === k || (mm.slice(5) === "01" && 2 <= i && i <= k - 2)).map(([i, t]) => [i, t]);
}
export function paxBars(seg, months) {
  const tot = months.map((m) => seg[m].pax_intl + seg[m].pax_cross + seg[m].pax_dom);
  const [lo, hi, step] = scale(Math.max(...tot));
  const slot = (W - L - R) / months.length;
  const bw = Math.max(2, slot * 0.7);
  const X = (i) => L + slot * (i + 0.5);
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  let svg = frame(lo, hi, step, Y);
  months.forEach((m, i) => {
    const s = seg[m]; let y = 0;
    for (const [key, cls] of [["pax_intl", "i"], ["pax_cross", "c"], ["pax_dom", "o"]]) {
      const y1 = Y(y), y2 = Y(y + s[key]);
      svg += `<rect x="${f1(X(i) - bw / 2)}" y="${f1(y2)}" width="${f1(bw)}" height="${f1(Math.max(0, y1 - y2 - .6))}" class="bar ${cls}"/>`;
      y += s[key];
    }
  });
  svg += xlabels(X, monthTicks(months));
  months.forEach((m, i) => {
    const s = seg[m], ym = ymLabel(m);
    const t = tr(`${ym}：共 ${n(tot[i])} 人次（國際 ${n(s.pax_intl)}、兩岸 ${n(s.pax_cross)}、國內 ${n(s.pax_dom)}）`,
      `${ym}: ${n(tot[i])} passengers (international ${n(s.pax_intl)}, mainland China ${n(s.pax_cross)}, domestic ${n(s.pax_dom)})`,
      `${ym}：計 ${n(tot[i])} 人（国際線 ${n(s.pax_intl)}、中国大陸線 ${n(s.pax_cross)}、国内線 ${n(s.pax_dom)}）`, `${ym}: 총 ${n(tot[i])}명(국제선 ${n(s.pax_intl)}, 중국 본토 노선 ${n(s.pax_cross)}, 국내선 ${n(s.pax_dom)})`);
    svg += `<rect x="${f1(X(i) - slot / 2)}" y="${T}" width="${f1(slot)}" height="${H - T - B}" class="hit" tabindex="0" data-tip="${e(t)}"/>`;
  });
  return svg;
}
function yearLf(routes, year, scope) {
  const rows = (routes[String(year)] || []).filter((r) => r.scope === scope);
  let seats = 0, pax = 0;
  for (const r of rows) { seats += parseInt(r.seats, 10); pax += parseInt(r.pax, 10); }
  return seats ? pax / seats * 100 : null;
}
function lfChart(lf, routes, scope) {
  const d = lf[scope] || {};
  const months = Object.keys(d).sort().slice(-24);
  if (!months.length) return "";
  const avg = yearLf(routes, parseInt(months[0].slice(0, 4), 10) - 1, scope);
  const series = [["b", months.map((m) => d[m].lf)]];
  if (avg) series.push(["d", months.map(() => avg)]);
  const vals = series.flatMap(([, s]) => s);
  const lo = Math.min(60, Math.trunc(Math.floor(Math.min(...vals) / 5) * 5)), hi = Math.max(95, Math.ceil(Math.trunc(Math.max(...vals)) / 5) * 5);
  const k = Math.max(1, months.length - 1);
  const X = (i) => L + (W - L - R - 40) * i / k;
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  let svg = "";
  for (let g = lo; g < hi + 1; g += hi - lo <= 25 ? 5 : 10) svg += `<line x1="${L}" x2="${W - R}" y1="${f1(Y(g))}" y2="${f1(Y(g))}" class="g"/><text x="${L - 5}" y="${f1(Y(g) + 4)}" text-anchor="end">${g}%</text>`;
  for (const [cls, s] of series) svg += `<path d="${s.map((v, i) => (i === 0 ? "M" : "L") + `${f1(X(i))},${f1(Y(v))}`).join(" ")}" class="line ${cls}"/>`;
  const lastV = series[0][1][series[0][1].length - 1], li = months.length - 1;
  svg += `<circle cx="${f1(X(li))}" cy="${f1(Y(lastV))}" r="4" class="dot b"/>`;
  svg += `<text x="${f1(X(li) + 8)}" y="${f1(Y(lastV) + 4)}" class="lab">${f1(lastV)}%</text>`;
  const labels = months.length <= 12
    ? months.map((m, i) => { const mo = parseInt(m.slice(5), 10); return [i, tr(`${mo}月`, MON[mo - 1], `${mo}月`, `${mo}월`)]; })
    : monthTicks(months);
  svg += xlabels(X, labels);
  const cw = months.length > 1 ? X(1) - X(0) : W - L - R;
  months.forEach((m, i) => {
    const x = d[m], ym = ymLabel(m);
    const inLf = x.in_seats ? x.in_pax / x.in_seats * 100 : 0, outLf = x.out_seats ? x.out_pax / x.out_seats * 100 : 0;
    const t = tr(`${ym}：載客率 ${f1(x.lf)}%（入境 ${f1(inLf)}%、出境 ${f1(outLf)}%），${n(x.flights)} 個航班、${n(x.pax)} 人次`,
      `${ym}: load factor ${f1(x.lf)}% (arrivals ${f1(inLf)}%, departures ${f1(outLf)}%), ${n(x.flights)} flights, ${n(x.pax)} passengers`,
      `${ym}：搭乗率 ${f1(x.lf)}%（到着 ${f1(inLf)}%、出発 ${f1(outLf)}%）、${n(x.flights)} 便、${n(x.pax)} 人`, `${ym}: 탑승률 ${f1(x.lf)}%(도착 ${f1(inLf)}%, 출발 ${f1(outLf)}%), ${n(x.flights)}편, ${n(x.pax)}명`);
    svg += `<rect x="${f1(X(i) - cw / 2)}" y="${T}" width="${f1(cw)}" height="${H - T - B}" class="hit" tabindex="0" data-tip="${e(t)}"/>`;
  });
  const py = parseInt(months[0].slice(0, 4), 10) - 1;
  const legend = `<p class="legend"><span class="k b"></span>${tr("每月載客率", "Monthly load factor", "月別搭乗率", "월별 탑승률")}`
    + (avg ? `<span class="k d"></span>${tr(`${py} 年全年平均 ${f1(avg)}%`, `${py} average ${f1(avg)}%`, `${py}年の年間平均 ${f1(avg)}%`, `${py}년 연평균 ${f1(avg)}%`)}` : "")
    + "</p>";
  const a = ap(scope);
  return `<div data-pane="${scope}"${scope === "ALL" ? "" : " hidden"}>${legend}`
    + `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(tr(`${a}國際及兩岸定期航班每月載客率`, `Monthly load factor, ${a}`, `${a}の国際線・中国大陸線定期便の月別搭乗率`, `${a} 국제선·중국 본토 노선 정기편 월별 탑승률`))}">${svg}</svg></div>`;
}
export function airportList(airports, last) {
  const prev = `${parseInt(last.slice(0, 4), 10) - 1}-${last.slice(5)}`;
  const now = airports[last] || {}, before = airports[prev] || {};
  const rows = Object.entries(now).filter(([c, v]) => c !== "ALL" && v > 0).sort((a, b) => b[1] - a[1]);
  const top = rows.length ? rows[0][1] : 1;
  let out = "";
  for (const [c, v] of rows) {
    const d = pct(v, before[c]);
    const cls = d.startsWith("▲") ? "up" : d.startsWith("▼") ? "down" : "";
    out += `<li><span class="nm">${ap(c)}</span><span class="track"><span class="fill" style="width:${f1(v / top * 100)}%"></span></span>`
      + `<span class="val">${n(v)}<small class="${cls}">${d}</small></span></li>`;
  }
  return out;
}
// rt-data 的 JSON（和 Python json.dumps 逐字相同）
function routeData(routes, periods, extra) {
  const dn = [], an = [], packed = {}, di = {}, ai = {};
  for (const [key] of periods) {
    packed[key] = {};
    for (const r of routes[key] || []) {
      if (!SCOPES.includes(r.scope)) continue;
      if (!(r.dest in di)) { di[r.dest] = dn.length; dn.push(r.dest); }
      if (!(r.airline in ai)) { ai[r.airline] = an.length; an.push(r.airline); }
      (packed[key][r.scope] ||= []).push([r.region === "intl" ? 0 : 1, di[r.dest], ai[r.airline], parseInt(r.flights, 10), parseInt(r.seats, 10), parseInt(r.pax, 10)]);
    }
  }
  const Tn = S.JA ? F.ja : S.KO ? F.ko : F.en;
  const j = JSON.stringify;
  return "{" + `"dn":${j([dn, dn.map((x) => Tn.DESTS[x] ?? null)])},"an":${j([an, an.map((x) => Tn.AIRLINES[x] ?? null)])},"D":{${periods.map(([k]) => j(k) + ":" + j(packed[k])).join(",")}},`
    + `"xy":[${dn.map((x) => F.DEST_XY[x] || "null").join(",")}],"o":{${SCOPES.map((c) => j(c) + ":" + F.AIRPORT_XY[c]).join(",")}},`
    + `"P":${j(periods)},"min":{${periods.map(([k]) => j(k) + ":" + j(extra[k])).join(",")}}}`;
}
function defaultdictSum(rows, scope) {
  const out = {};
  for (const r of rows) if (r.scope === scope) out[r.dest] = (out[r.dest] || 0) + parseInt(r.pax, 10);
  return out;
}

// 回傳 { title, desc, wrap, json }
export function page(world, { seg, airports, lf, routes, ytd: ytdThrough }) {
  const lfa = lf.ALL || {};
  const cands = Object.keys(lfa).length ? Object.keys(lfa) : Object.keys(seg).filter((p) => p.length === 7);
  const last = cands.reduce((a, b) => (b > a ? b : a));
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const ym = ymLabel(last);
  function stat(title, x, sub) {
    const inLf = x.in_seats ? x.in_pax / x.in_seats * 100 : 0, outLf = x.out_seats ? x.out_pax / x.out_seats * 100 : 0;
    return `<section class="box hero"><h2>${title}</h2>`
      + `<div class="v">${f1(x.pax / x.seats * 100)}<small>% ${tr("載客率", "load factor", "搭乗率", "탑승률")}</small></div>${sub}`
      + `<dl class="split"><div><dt>${tr("航班", "Flights", "便数", "편수")}</dt><dd>${n(x.flights)}</dd></div>`
      + `<div><dt>${tr("座位", "Seats", "座席数", "좌석 수")}</dt><dd>${wan(x.seats)}</dd></div>`
      + `<div><dt>${tr("載客", "Passengers", "旅客数", "여객 수")}</dt><dd>${wan(x.pax)}</dd></div></dl>`
      + `<p class="note">${tr(`入境 ${f1(inLf)}%・出境 ${f1(outLf)}%。國際及兩岸定期航班。`, `Arrivals ${f1(inLf)}% · departures ${f1(outLf)}%. Scheduled international and mainland China flights.`, `到着 ${f1(inLf)}%・出発 ${f1(outLf)}%。国際線・中国大陸線の定期便。`, `도착 ${f1(inLf)}% · 출발 ${f1(outLf)}%. 국제선·중국 본토 노선 정기편.`)}</p></section>`;
  }
  const cur = lfa[last];
  const avg = yearLf(routes, y - 1, "ALL");
  const hero = cur ? stat(tr(`${ym}・航班載客率`, `Load factor, ${ym}`, `${ym}・航空便の搭乗率`, `${ym} 항공편 탑승률`), cur,
    avg ? `<div class="yoy">${tr(`${y - 1} 年平均`, `${y - 1} average`, `${y - 1}年の平均`, `${y - 1}년 평균`)} <b>${f1(avg)}%</b></div>` : "") : "";
  const ytdM = []; for (let i = 1; i <= m; i++) ytdM.push(`${y}-${String(i).padStart(2, "0")}`);
  let ytdBox = "";
  if (m > 1 && ytdM.every((mm) => mm in lfa)) {
    const agg = {};
    for (const k of ["flights", "seats", "pax", "in_pax", "in_seats", "out_pax", "out_seats"]) agg[k] = ytdM.reduce((s, mm) => s + lfa[mm][k], 0);
    ytdBox = stat(tr(`${y} 年 1～${m} 月累計`, `Year to date (Jan–${MON[m - 1]} ${y})`, `${y}年1～${m}月の累計`, `${y}년 1~${m}월 누계`), agg, "");
  }
  const blocks = [];
  let periods = [[last, tr(`${y} 年 ${m} 月`, `${MON[m - 1]} ${y}`, `${y}年${m}月`, `${y}년 ${m}월`)]];
  const yk = `${y}-ytd`;
  if (yk in routes && (ytdThrough[yk] || 0) > 1) {
    const t = ytdThrough[yk];
    periods.push([yk, tr(`今年 1～${t} 月`, `Jan–${MON[t - 1]}`, `今年1～${t}月`, `올해 1~${t}월`)]);
  }
  if (String(y - 1) in routes) periods.push([String(y - 1), tr(`${y - 1} 全年`, `${y - 1}`, `${y - 1}年（通年）`, `${y - 1}년(연간)`)]);
  periods = periods.filter((p) => p[0] in routes);
  const monthsIn = { [last]: 1, [yk]: ytdThrough[yk] ?? 1, [String(y - 1)]: 12 };
  const minv = {};
  for (const [k] of periods) minv[k] = 30 * (monthsIn[k] ?? 1);
  const json = routeData(routes, periods, minv);
  const th = `<tr><th></th><th>${tr("航點", "Destination", "就航地", "취항지")}</th><th class="n">${tr("旅客", "Passengers", "旅客数", "여객 수")}</th>`
    + `<th class="n">${tr("載客率", "Load factor", "搭乗率", "탑승률")}</th><th class="n fl">${tr("航班", "Flights", "便数", "편수")}</th></tr>`;
  const tha = `<tr><th></th><th>${tr("航空公司", "Airline", "航空会社", "항공사")}</th><th class="n">${tr("旅客", "Passengers", "旅客数", "여객 수")}</th>`
    + `<th class="n">${tr("載客率", "Load factor", "搭乗率", "탑승률")}</th><th class="n fl">${tr("航點", "Routes", "就航地数", "취항지 수")}</th></tr>`;
  const all = tr("全部", "All", "すべて", "전체");
  blocks.push(
    `<section class="box wide" id="routes"><h2>${tr("航線地圖與熱門航點", "Route map and top destinations", "路線地図と人気の就航地", "노선 지도와 인기 취항지")}</h2>`
    + segButtons('data-st="p" aria-label="' + tr("期間", "Period", "期間", "기간") + '"', periods, periods[0][0])
    + segButtons('data-st="s" aria-label="' + tr("機場", "Airport", "空港", "공항") + '"', SCOPES.map((c) => [c, c !== "ALL" ? ap(c) : all]), "ALL")
    + segButtons('data-wmview aria-label="' + tr("地圖範圍", "Map view", "地図の範囲", "지도 범위") + '"', [["asia", tr("亞洲", "Asia", "アジア", "아시아")], ["world", tr("全球", "World", "世界", "세계")]], "asia")
    + worldSvg(world, "rt-map", tr("台灣飛往各城市的航線地圖", "Map of routes from Taiwan", "台湾から各都市への路線地図", "대만발 노선 지도"))
    + '<div class="wmleg"><span>' + tr("線越粗旅客越多；顏色是載客率：", "Thicker line = more passengers. Colour = load factor:", "線が太いほど旅客が多く、色は搭乗率：", "선이 굵을수록 여객이 많고, 색은 탑승률:") + "</span>"
    + [["#a9d3cf", tr("70% 以下", "under 70%", "70%未満", "70% 미만")], ["#76b7b2", "70–80%"], ["#4b8e89", "80–90%"], ["#2b5f5b", tr("90% 以上", "90%+", "90%以上", "90% 이상")]].map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("")
    + '</div><div class="wminfo" id="rt-info" aria-live="polite"></div>'
    + segButtons('data-st="o" aria-label="' + tr("排序", "Sort", "並べ替え", "정렬") + '"',
      [["pax", tr("旅客最多", "Most passengers", "旅客が多い順", "여객 많은 순")], ["hi", tr("最滿", "Fullest", "搭乗率が高い順", "탑승률 높은 순")], ["lo", tr("最空", "Emptiest", "搭乗率が低い順", "탑승률 낮은 순")]], "pax")
    + `<p class="note" id="rt-note"></p><div class="tables">`
    + `<div><h3>${tr("航點（點一下看各航空公司）", "Destinations (tap for airlines)", "就航地（タップで航空会社別）", "취항지(탭하면 항공사별)")}</h3><table class="rt">${th}<tbody id="rt-routes"></tbody></table>`
    + `<button type="button" class="more" id="rt-more" hidden></button></div>`
    + `<div><h3>${tr("航空公司", "Airlines", "航空会社", "항공사")}</h3><table class="rt">${tha}<tbody id="rt-airlines"></tbody></table></div></div>`
    + `<p class="note">${tr("國際及兩岸定期航班，含所有機場進出（入境＋出境）。載客率＝載客人數÷座位數。", "Scheduled international and mainland China flights, arrivals plus departures. Load factor = passengers ÷ seats.", "国際線・中国大陸線の定期便、全空港の到着＋出発。搭乗率＝旅客数÷座席数。", "국제선·중국 본토 노선 정기편, 전체 공항의 도착+출발. 탑승률 = 여객 수 ÷ 좌석 수.")}</p></section>`);
  const scopes = SCOPES.filter((c) => lf[c] && Object.keys(lf[c]).length);
  blocks.push(
    `<section class="box"><h2>${tr("定期航班載客率", "Monthly load factor", "定期便の搭乗率", "정기편 탑승률")}</h2>`
    + segButtons('data-swap aria-label="' + tr("機場", "Airport", "空港", "공항") + '"', scopes.map((c) => [c, c !== "ALL" ? ap(c) : all]), "ALL")
    + `<p class="tip">${tr("滑過或點圖看每月數字", "Hover or tap the chart to see each month", "グラフにカーソルを合わせるかタップすると、各月の数値を表示", "그래프에 마우스를 올리거나 탭하면 월별 수치를 볼 수 있습니다")}</p>`
    + scopes.map((c) => lfChart(lf, routes, c)).join("")
    + `<p class="note">${tr("國際及兩岸定期航班。", "Scheduled international and mainland China flights.", "国際線・中国大陸線の定期便。", "국제선·중국 본토 노선 정기편.")}</p></section>`);
  const topDest = Object.entries(defaultdictSum(routes[last] || [], "ALL")).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const lfTxt = cur ? `${f1(cur.pax / cur.seats * 100)}%` : "";
  let title, desc, foot;
  if (S.EN) {
    title = `Taiwan Flight Load Factors by Route and Airline, ${ym} | Taiwan Data`;
    desc = `How full were flights to and from Taiwan in ${ym}? Scheduled international and mainland China flights were ${lfTxt} full. `
      + `Rankings of the busiest, fullest and emptiest routes (${topDest.map(([d]) => dest(d)).join(", ")}…) and airlines, `
      + "by airport, from Civil Aeronautics Administration data.";
    foot = "<div>Source: Civil Aeronautics Administration (CAA), Ministry of Transportation and Communications, civil aviation "
      + "statistics (open data). Figures cover scheduled "
      + "international and mainland China flights. Checked daily; the CAA usually publishes each month's figures near the end of the following month.</div>\n"
      + "    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = `台湾の航空便搭乗率：${ym}の路線別・航空会社別ランキング｜Taiwan Data`;
    desc = `交通部民用航空局の最新統計：${ym}の国際線・中国大陸線定期便の搭乗率は ${lfTxt}。`
      + `人気の就航地（${topDest.map(([d]) => dest(d)).join("、")}…）と航空会社の旅客数・搭乗率ランキングを、空港別、搭乗率の高い順・低い順で。`;
    foot = "<div>出典：交通部民用航空局「民航運輸統計」オープンデータ。数値は国際線・中国大陸線の定期便です。"
      + "毎日確認しており、民用航空局は通常、翌月末に前月分を発表します。</div>\n"
      + `    <div>${C.ja.FOOT}</div>`;
  } else if (S.KO) {
    title = `대만 항공편 탑승률: ${ym} 노선별·항공사별 순위 | Taiwan Data`;
    desc = `교통부 민용항공국 최신 통계: ${ym} 국제선·중국 본토 노선 정기편 탑승률은 ${lfTxt}. `
      + `인기 취항지(${topDest.map(([d]) => dest(d)).join(", ")}…)와 항공사별 여객 수·탑승률 순위를 공항별, 탑승률 높은 순·낮은 순으로.`;
    foot = "<div>출처: 교통부 민용항공국 「민항운수통계」 공공데이터. 수치는 국제선·중국 본토 노선 정기편입니다. "
      + "매일 확인하며, 민용항공국은 보통 다음 달 말에 전월분을 발표합니다.</div>\n"
      + `    <div>${C.ko.FOOT}</div>`;
  } else {
    title = `台灣航班載客率：${ym}各航線、航空公司排行｜Taiwan Data 台灣數據`;
    desc = `民航局最新統計：${ym}國際及兩岸定期航班載客率 ${lfTxt}。`
      + `熱門航點（${topDest.map(([d]) => d).join("、")}…）與航空公司的旅客、載客率排行，可依機場、最滿、最空查看。`;
    foot = "<div>資料來源：交通部民用航空局「民航運輸統計」開放資料。數字為國際及兩岸定期航班。"
      + "每天檢查一次，民航局通常在次月月底公布上個月數字。</div>\n"
      + "    <div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>";
  }
  const wrap = `<div class="wrap">
  <div class="top">${hero}${ytdBox}</div>
  <div class="grid">${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url: `${SITE}/${PREFIX[S.LANG]}flights/`, wrap, json, last };
}

// 網頁要讀哪些航線檔（Python 是讀整個資料夾；網頁只能一個一個問，所以列出會用到的期間）
export function routeKeys(seg, lf) {
  const lfa = lf.ALL || {};
  const cands = Object.keys(lfa).length ? Object.keys(lfa) : Object.keys(seg).filter((p) => p.length === 7);
  if (!cands.length) return [];
  const last = cands.reduce((a, b) => (b > a ? b : a));
  const y = parseInt(last.slice(0, 4), 10);
  const keys = new Set([last, `${y}-ytd`, String(y - 1)]);
  for (const c of SCOPES) {
    const ms = Object.keys(lf[c] || {}).sort().slice(-24);
    if (ms.length) keys.add(String(parseInt(ms[0].slice(0, 4), 10) - 1));
  }
  return [...keys];
}
