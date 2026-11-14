// 今日電力頁（scripts/build_power.py 的 JS 版）。page() 輸出和 Python 版逐字相同。
import C from "./consts.json";
import { fmt, esc as e, readCSV, D, pysum } from "./py.js";
import { S, setLang as setLangBB, W, H, L, R, T, B, MON, PREFIX, niceScale, xlabels, linesChart, ymLabel } from "./charts.js";

const P = C.power;
const { FUELS, FUELS_KO, LIGHTS, LIGHTS_KO, PLANTS_EN, PLANTS_KO, JA_TXT, KO_TXT, CSS, JS, WEEK, WEEK_JA, WEEK_KO, WEEK_EN } = P;
const RENEW = new Set(P.RENEW);
const SITE = "https://taiwandata.info";

export function setLang(lang) { setLangBB(lang); }
function tr(zh, en, ja = null, ko = null) {
  if (S.JA) return ja !== null ? ja : JA_TXT[en];
  if (S.KO) return ko !== null ? ko : KO_TXT[en];
  return S.EN ? en : zh;
}
function fuelName(k) {
  if (S.KO) return FUELS_KO[k] !== undefined ? FUELS_KO[k] : k;
  for (const [key, zh, en, ja] of FUELS) if (key === k) return S.EN ? en : S.JA ? ja : zh;
  return k;
}
const gw = (mw, d = 1) => (S.EN ? fmt(mw / 1000, `,.${d}f`) : fmt(mw / 10, `,.${d}f`));
const unit = () => tr("萬瓩", "GW", "万kW", "만 kW");
function lightOf(rate, reserve) {
  if (reserve !== null && reserve !== undefined && reserve <= 50) return LIGHTS[4];
  if (reserve !== null && reserve !== undefined && reserve <= 90) return LIGHTS[3];
  if (rate >= 10) return LIGHTS[0];
  if (rate >= 6) return LIGHTS[1];
  return LIGHTS[2];
}
const lamp = (li) => `<i class="lamp" style="background:${li[5]}"></i>`;
function lightText(li) {
  if (S.KO) return LIGHTS_KO[li[0]].join(" · ");
  return S.EN ? `${li[3]} · ${li[4]}` : S.JA ? `${li[6]}・${li[7]}` : `${li[1]}・${li[2]}`;
}
function ddate(d, week = true) {
  const wd = d.weekday();
  const w = S.EN ? WEEK_EN[wd] : S.JA ? WEEK_JA[wd] : S.KO ? WEEK_KO[wd] : WEEK[wd];
  if (S.KO) return week ? `${d.month}/${d.day}(${w})` : `${d.year}년 ${d.month}월 ${d.day}일`;
  if (S.JA) return week ? `${d.month}/${d.day}（${w}）` : `${d.year}年${d.month}月${d.day}日`;
  if (S.EN) return week ? `${w} ${MON[d.month - 1]} ${d.day}` : `${MON[d.month - 1]} ${d.day}, ${d.year}`;
  return week ? `${d.month}/${d.day}（${w}）` : `${d.year} 年 ${d.month} 月 ${d.day} 日`;
}
function fl(x) {
  if (x === null || x === undefined) return null;
  const s = String(x).trim();
  if (s === "" || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$|^[+-]?(inf|nan)$/i.test(s)) return null;
  return Number(s);
}

// files：{ "latest.json": 文字, "reserve.csv": 文字, "daily.csv":…, "forecast.csv":…, "hourly": [每月 CSV 文字，依檔名排序] }
export function load(files) {
  const latest = JSON.parse(files["latest.json"]);
  const reserve = readCSV(files["reserve.csv"]).filter((r) => fl(r.rate) !== null)
    .map((r) => [D.iso(r.date), fl(r.reserve), fl(r.rate)]);
  const toObj = (r) => { const o = {}; for (const k in r) if (k !== "date") o[k] = fl(r[k]); return o; };
  const daily = readCSV(files["daily.csv"]).map((r) => [D.iso(r.date), toObj(r)]).filter(([, x]) => x.peak);
  const forecast = readCSV(files["forecast.csv"]).map((r) => [D.iso(r.date), toObj(r)]);
  let hourly = [];
  for (const t of files.hourly || []) hourly = hourly.concat(readCSV(t));
  return [latest, reserve, daily, forecast, hourly];
}

function plantOf(name) {
  name = name.replace(/\(註\d+\)/g, "").trim();
  let base = name.replace(/(新)?(CC|GT)?#.*$/, "");
  base = base.replace(/Gas.*$/, "").trim();
  return base || name;
}
function plants(units) {
  const agg = new Map();
  for (const u of units) {
    if (u.fuel === "storage_load") continue;
    const k = plantOf(u.name) + "\u0000" + u.fuel;
    if (!agg.has(k)) agg.set(k, { name: plantOf(u.name), fuel: u.fuel, mw: 0, cap: 0, n: 0, notes: new Set() });
    const a = agg.get(k);
    a.mw += u.mw || 0; a.cap += u.cap || 0; a.n += 1;
    if (u.note) a.notes.add(u.note);
  }
  return [...agg.values()].sort((a, b) => b.mw - a.mw);
}
function seg(attrs, opts, cur) {
  return `<div class="seg" role="group" ${attrs}>` + opts.map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur ? "true" : "false"}">${t}</button>`).join("") + "</div>";
}

function reserveChart(rows) {
  const vals = rows.map((x) => x[2]);
  const [lo, hi, step] = niceScale(0, Math.max(...vals, 12), 4, true);
  const n = rows.length;
  const X = (i) => L + (W - L - R) * i / Math.max(1, n - 1);
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  let svg = "", g = lo;
  while (g <= hi + 1e-9) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/>`
      + `<text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${fmt(g, "g")}%</text>`;
    g += step;
  }
  for (const [v, li] of [[10, LIGHTS[1]], [6, LIGHTS[2]]]) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${fmt(Y(v), ".1f")}" y2="${fmt(Y(v), ".1f")}" class="th" stroke="${li[5]}"/>`
      + `<text x="${W - R - 2}" y="${fmt(Y(v) - 3, ".1f")}" text-anchor="end" class="thl" fill="${li[5]}">${v}%</text>`;
  }
  svg += '<path d="' + rows.map(([, , r], i) => `${i === 0 ? "M" : "L"}${fmt(X(i), ".1f")},${fmt(Y(r), ".1f")}`).join(" ") + '" class="line r"/>';
  rows.forEach(([d, res, r], i) => {
    const li = lightOf(r, res);
    if (li[0] !== "G") svg += `<circle cx="${fmt(X(i), ".1f")}" cy="${fmt(Y(r), ".1f")}" r="3.5" fill="${li[5]}"/>`;
  });
  const k = n - 1;
  const labels = [[0, `${rows[0][0].year}/${rows[0][0].month}`]];
  if (n > 1) labels.push([k, `${rows[n - 1][0].month}/${rows[n - 1][0].day}`]);
  if (n > 200) rows.forEach(([d], i) => { if (d.month === 1 && d.day === 1 && 30 < i && i < k - 30) labels.push([i, String(d.year)]); });
  labels.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  svg += xlabels(X, labels);
  const cw = n > 1 ? X(1) - X(0) : W - L - R;
  svg += rows.map(([d, res, r], i) =>
    `<rect x="${fmt(X(i) - cw / 2, ".1f")}" y="${T}" width="${fmt(Math.max(cw, 0.5), ".1f")}" height="${H - T - B}" class="hit" `
    + `data-tip="${e(ddate(d, false))}${tr("：備轉容量率 ", ": operating reserve ")}${fmt(r, ".2f")}%`
    + `${tr("（", " (")}${res !== null ? gw(res * 10) : "–"} ${unit()}${tr("）", ")")}・${e(lightText(lightOf(r, res)))}"/>`).join("");
  return svg;
}

function peakChart(daily) {
  const last = daily[daily.length - 1][0];
  const by = new Map(daily.map(([d, x]) => [d.key(), x.peak]));
  let days = [];
  for (let i = 364; i >= 0; i--) days.push(last.add(-i));
  days = days.filter((d) => by.has(d.key()));
  if (days.length < 30) return "";
  const cur = days.map((d) => by.get(d.key()));
  const ly = (d) => { const p = d.replaceYear(d.year - 1); return p && by.has(p.key()) ? by.get(p.key()) : null; };
  const prev = days.map(ly);
  let series = prev.some((v) => v) ? [["y1", prev], ["b", cur]] : [["b", cur]];
  const labels = [[0, `${days[0].year}/${days[0].month}`], [days.length - 1, `${days[days.length - 1].month}/${days[days.length - 1].day}`]];
  const tips = days.map((d, i) => {
    const v = cur[i], p = prev[i];
    return `${ddate(d, false)}${tr("：尖峰用電 ", ": peak demand ")}${gw(v * 10)} ${unit()}`
      + (p ? `${tr("（去年同一天 ", " (same day last year ")}${gw(p * 10)}${tr("）", ")")}` : "");
  });
  if (S.EN) series = series.map(([c, s]) => [c, s.map((v) => (v ? v / 100 : null))]);
  return linesChart(days.length, series, labels, tips);
}

function monthUse(daily) {
  const m = new Map();
  const fix = (v) => (v && v > 2000 ? v / 100 : v || 0);
  for (const [d, x] of daily) {
    const k = `${d.year}-${String(d.month).padStart(2, "0")}`;
    if (!m.has(k)) m.set(k, [0, 0, 0]);
    const a = m.get(k);
    a[0] += fix(x.industry); a[1] += fix(x.home); a[2] += 1;
  }
  const months = [...m.keys()].sort().filter((k) => m.get(k)[2] >= 28);
  if (months.length < 3) return ["", null];
  const tot = months.map((k) => (m.get(k)[0] + m.get(k)[1]) / 100);
  const [lo, hi, step] = niceScale(0, Math.max(...tot), 4, true);
  const n = months.length;
  const slot = (W - L - R) / n;
  const bw = Math.max(2, slot - 3);
  const X = (i) => L + slot * (i + 0.5);
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  let svg = "", g = lo;
  while (g <= hi + 1e-9) {
    const lab = S.EN ? fmt(g / 10, "g") : fmt(g, "g");
    svg += `<line x1="${L}" x2="${W - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/>`
      + `<text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${lab}</text>`;
    g += step;
  }
  months.forEach((k, i) => {
    const ind = m.get(k)[0] / 100, home = m.get(k)[1] / 100;
    const x = X(i) - bw / 2;
    svg += `<rect x="${fmt(x, ".1f")}" y="${fmt(Y(ind), ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(Y(0) - Y(ind), ".1f")}" fill="var(--ind)"/>`
      + `<rect x="${fmt(x, ".1f")}" y="${fmt(Y(ind + home), ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(Math.max(0, Y(ind) - Y(ind + home) - 1), ".1f")}" rx="2" fill="var(--home)"/>`;
  });
  const labels = [];
  months.forEach((k, i) => { if (i === 0 || i === n - 1 || (k.slice(5) === "01" && 2 <= i && i <= n - 3)) labels.push([i, `${parseInt(k.slice(0, 4), 10)}/${parseInt(k.slice(5), 10)}`]); });
  svg += xlabels(X, labels);
  svg += months.map((k, i) => {
    const [a, b] = m.get(k);
    const lab = ymLabel(k);
    const tip = S.EN ? `${lab}: ${fmt((a + b) / 1000, ".1f")} TWh (industry ${fmt(a / 1000, ".1f")}, homes and businesses ${fmt(b / 1000, ".1f")})`
      : S.JA ? `${lab}：${fmt((a + b) / 100, ",.1f")} 億kWh（産業用 ${fmt(a / 100, ",.1f")}、民生用 ${fmt(b / 100, ",.1f")}）`
      : S.KO ? `${lab}: ${fmt((a + b) / 100, ",.1f")}억 kWh(산업용 ${fmt(a / 100, ",.1f")}, 가정·상업용 ${fmt(b / 100, ",.1f")})`
      : `${lab}：${fmt((a + b) / 100, ",.1f")} 億度（工業 ${fmt(a / 100, ",.1f")}、民生 ${fmt(b / 100, ",.1f")}）`;
    return `<rect x="${fmt(X(i) - slot / 2, ".1f")}" y="${T}" width="${fmt(slot, ".1f")}" height="${H - T - B}" class="hit" tabindex="0" data-tip="` + tip + '"/>';
  }).join("");
  return [svg, months[months.length - 1]];
}

function todayChart(hourly, day) {
  const rows = hourly.filter((r) => (r.time || "").slice(0, 10) === day);
  if (rows.length < 3) return "";
  const keys = FUELS.map((f) => f[0]);
  const vals = rows.map((r) => { const o = {}; for (const k of keys) o[k] = Math.max(0, fl(r[k]) || 0); return o; });
  const tot = vals.map((v) => pysum(keys.map((k) => v[k])));
  const [lo, hi, step] = niceScale(0, Math.max(...tot) / (S.EN ? 1000 : 10), 4, true);
  const slot = (W - L - R) / 24;
  const bw = Math.max(2, slot - 2);
  const X = (h) => L + slot * (h + 0.5);
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  const sc = S.EN ? (mw) => mw / 1000 : (mw) => mw / 10;
  let svg = "", g = lo;
  while (g <= hi + 1e-9) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${fmt(Y(g), ".1f")}" y2="${fmt(Y(g), ".1f")}" class="g"/>`
      + `<text x="${L - 5}" y="${fmt(Y(g) + 4, ".1f")}" text-anchor="end">${fmt(g, ",g")}</text>`;
    g += step;
  }
  rows.forEach((r, j) => {
    const v = vals[j], t = tot[j];
    const h = parseInt(r.time.slice(11, 13), 10);
    let acc = 0;
    for (const [k, , , , c] of FUELS) {
      if (v[k] <= 0) continue;
      const y0 = Y(sc(acc)), y1 = Y(sc(acc + v[k]));
      svg += `<rect x="${fmt(X(h) - bw / 2, ".1f")}" y="${fmt(y1, ".1f")}" width="${fmt(bw, ".1f")}" height="${fmt(Math.max(0, y0 - y1), ".1f")}" fill="${c}"/>`;
      acc += v[k];
    }
    const ren = pysum([...RENEW].map((k) => v[k]));
    const tip = `${r.time.slice(11, 16)}${tr("：發電 ", ": ")}${gw(t)} ${unit()}${tr("，再生能源 ", ", renewables ")}${fmt(ren / t * 100, ".1f")}%`
      + tr("（太陽能 ", " (solar ") + `${fmt(v.solar / t * 100, ".1f")}%` + tr("）", ")");
    svg += `<rect x="${fmt(X(h) - slot / 2, ".1f")}" y="${T}" width="${fmt(slot, ".1f")}" height="${H - T - B}" class="hit" tabindex="0" data-tip="${e(tip)}"/>`;
  });
  svg += xlabels(X, [[0, "0"], [6, "6"], [12, "12"], [18, "18"], [23, "23" + tr(" 時", "h")]]);
  return svg;
}

// 回傳整頁 HTML（和 Python page() 寫出的檔案相同）。head、nav 是函式，跟 Python 一樣。
// 「每天的備轉容量率」區塊：最花時間的部分（每天一個提示），排程可以先單獨畫好
export function reserveBlock(reserve) {
  const blocks = [];
  if (reserve.length) {
    const opts = []; let panes = "";
    const lastD = reserve[reserve.length - 1][0];
    for (const [key, label, days] of [["90", tr("90 天", "90 days"), 90], ["365", tr("1 年", "1 year"), 365], ["all", tr("全部", "All"), 99999]]) {
      const cut = lastD.add(-days).key();
      const rows = reserve.filter((x) => x[0].key() > cut);
      opts.push([key, label]);
      panes += `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" data-pane="${key}"${key === "90" ? "" : " hidden"} `
        + `aria-label="${e(tr("每日尖峰備轉容量率", "Daily operating reserve at peak"))}">${reserveChart(rows)}</svg>`;
    }
    blocks.push(`<section class="box"><h2>${tr("每天的備轉容量率", "Operating reserve each day")}</h2>`
      + seg('data-swap aria-label="' + tr("期間", "Period") + '"', opts, "90")
      + `<p class="tip">${tr("滑過或點圖看每天數字", "Hover or tap the chart to see each day")}</p>${panes}`
      + `<p class="note">${tr("每天用電尖峰時段的備轉容量率（台電公布的實績）。虛線是黃燈（10%）和橘燈（6%）的界線。", "Reserve margin at each day’s peak (Taipower actuals). Dashed lines mark the yellow (10%) and orange (6%) thresholds.")}</p></section>`);
  }
  return blocks.join("");
}

export function page(head, nav, latest, reserve, daily, forecast, hourly, foot_ja, foot_ko, pre) {
  const units = latest.units;
  const t = latest.time;
  const tday = D.iso(t.slice(0, 10));
  const tot = new Map();
  const get = (k) => (tot.has(k) ? tot.get(k) : 0);
  for (const u of units) tot.set(u.fuel, get(u.fuel) + (u.mw || 0));
  const gen = pysum([...tot].filter(([k]) => k !== "storage_load").map(([, v]) => v));
  const load = gen + get("storage_load");
  const ren = pysum([...RENEW].map((k) => get(k)));
  const order = FUELS.filter((f) => get(f[0]) > 0.5).sort((a, b) => get(b[0]) - get(a[0]));
  const hm = t.slice(11, 16);
  const when = S.EN ? `${MON[tday.month - 1]} ${tday.day}, ${hm}` : S.JA ? `${tday.month}月${tday.day}日 ${hm}`
    : S.KO ? `${tday.month}월 ${tday.day}일 ${hm}` : `${tday.month} 月 ${tday.day} 日 ${hm}`;
  const mix = order.map(([k, , , , c]) => `<span style="width:${fmt(get(k) / gen * 100, ".2f")}%;background:${c}" title="${e(fuelName(k))}"></span>`).join("");
  const bars = order.map(([k, , , , c]) =>
    `<li><span class="nm"><i style="background:${c}"></i>${e(fuelName(k))}</span>`
    + `<span class="track"><span class="fill" style="width:${fmt(get(k) / get(order[0][0]) * 100, ".1f")}%;background:${c}"></span></span>`
    + `<span class="val">${gw(get(k), S.EN ? 2 : 1)}<small>${fmt(get(k) / gen * 100, ".1f")}%</small></span></li>`).join("");
  const charge = -get("storage_load");
  const hero = `<section class="box hero"><h2>${tr("現在用電", "Power demand right now")}</h2>`
    + `<div class="v">${gw(load)}<small>${unit()}</small></div>`
    + `<div class="sub">${when}${tr("・再生能源 ", " · renewables ")}<b>${fmt(ren / gen * 100, ".1f")}%</b>`
    + `${tr("・燃氣 ", " · gas ")}<b>${fmt(get("lng") / gen * 100, ".1f")}%</b>${tr("・燃煤 ", " · coal ")}<b>${fmt(get("coal") / gen * 100, ".1f")}%</b></div>`
    + `<div class="mix" aria-hidden="true">${mix}</div><ul class="hbars">${bars}</ul>`
    + (charge > 0.5 ? `<p class="note">${tr(`另有 ${gw(charge)} 萬瓩用來替儲能充電（抽蓄、電池），已從用電扣除。`, `Another ${gw(charge, 2)} GW is charging storage (pumped hydro, batteries) and is not counted as demand.`,
      `このほか ${gw(charge)} 万kW を蓄電（揚水・電池）の充電に使っており、需要からは除いています。`,
      `이 밖에 ${gw(charge)}만 kW는 에너지저장(양수·배터리) 충전에 쓰이며 수요에서 제외했습니다.`)}</p>` : "")
    + `<p class="note">${tr("各類機組淨發電量加總，台電每 10 分鐘更新，本站每小時抓一次。民營電廠併入同燃料。", "Sum of net output of all generating units. Taipower updates every 10 minutes; this page refreshes hourly. Private plants are included with their fuel type.")}</p></section>`;

  let lightBox = "";
  if (reserve.length) {
    const [d, res, r] = reserve[reserve.length - 1];
    const li = lightOf(r, res);
    const fcRows = forecast.filter(([fd, x]) => fd.key() > d.key() && x.rate !== null && x.rate !== undefined).map(([fd, x]) =>
      `<tr><td>${ddate(fd)}</td><td>${lamp(lightOf(x.rate, x.reserve === undefined ? null : x.reserve))}${fmt(x.rate, ".2f")}%</td>`
      + `<td class="n">${gw((x.peak || 0) * 10, !S.EN ? 0 : 1)}</td><td class="n rs">${gw((x.reserve || 0) * 10, !S.EN ? 0 : 2)}</td></tr>`).join("");
    lightBox = `<section class="box hero"><h2>${tr("供電燈號", "Power supply light")}</h2>`
      + `<div class="sub">${tr(`${ddate(d)}尖峰時段`, `Peak hours, ${ddate(d)}`, `${ddate(d)}のピーク時`, `${ddate(d)} 피크 시간`)}</div>`
      + `<div class="lightnow">${lamp(li)}<b>${e(lightText(li))}</b></div>`
      + `<div class="v" style="margin-top:6px">${fmt(r, ".2f")}<small>% ${tr("備轉容量率", "operating reserve")}</small></div>`
      + `<div class="sub">${tr("備轉容量 ", "Reserve ")}<b>${gw(res * 10)}</b> ${unit()}</div>`
      + (fcRows ? `<div class="plwrap"><table class="fc"><thead><tr><th>${tr("未來一週（台電預估）", "Next 7 days (Taipower forecast)")}</th><th>${tr("備轉容量率", "Reserve")}</th>`
        + `<th class="n">${tr("尖峰用電", "Peak demand")}</th><th class="n rs">${tr("備轉容量", "Reserve", "予備力", "운영예비력")}</th></tr></thead><tbody>${fcRows}</tbody></table></div>` : "")
      + '<p class="note">' + LIGHTS.map((x) => `${lamp(x)} ${S.EN ? x[3] : S.JA ? x[6] : S.KO ? LIGHTS_KO[x[0]][0] : x[1]}`).join("　") + "</p>"
      + `<p class="note">${tr("燈號依台電標準：備轉容量率 10% 以上綠燈、6～10% 黃燈、6% 以下橘燈；備轉容量 90 萬瓩以下紅燈、50 萬瓩以下黑燈。單位：萬瓩。", "Lights follow Taipower’s rules: reserve margin 10% or more is green, 6–10% yellow, under 6% orange; reserve of 0.9 GW or less is red, 0.5 GW or less black. Figures in GW.")}</p></section>`;
  }

  const blocks = [];
  const rb = pre && pre.reserve !== undefined ? pre.reserve : reserveBlock(reserve);
  if (rb) blocks.push(rb);

  const tc = todayChart(hourly, t.slice(0, 10));
  let leg = FUELS.filter(([k]) => get(k) > 0.5).map(([k, , , , c]) => `<span class="sq" style="background:${c}"></span>${e(fuelName(k))}`).join("");
  blocks.push(`<section class="box"><h2>${tr("今天每小時的發電", "Today’s generation, hour by hour")}</h2>`
    + (tc ? `<p class="legend">${leg}</p><p class="tip">${tr("滑過或點長條看每小時數字（單位：萬瓩）", "Hover or tap a bar for that hour (GW)")}</p>`
      + `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(tr("今天每小時發電組成", "Generation mix by hour today"))}">${tc}</svg>`
      : `<p class="note">${tr("本站從 2026 年 10 月起每小時記錄一次各類發電量，今天記錄滿 3 個小時後這裡會出現圖表。", "We record the generation mix every hour; the chart appears once today has 3 hours of records.")}</p>`)
    + "</section>");

  if (daily.length) {
    const pc = peakChart(daily);
    if (pc) {
      const hasLy = pc.includes('class="line y1"');
      leg = `<p class="legend"><span class="k b"></span>${tr("最近一年", "Past year")}`
        + (hasLy ? `<span class="k y1"></span>${tr("前一年同一天", "Same day a year earlier")}` : "") + "</p>";
      const ld = ddate(daily[daily.length - 1][0], false);
      blocks.push(`<section class="box"><h2>${tr("每天的尖峰用電", "Peak demand each day")}</h2>${leg}`
        + `<p class="tip">${tr("滑過或點圖看每天數字（單位：萬瓩）", "Hover or tap the chart to see each day (GW)")}</p>`
        + `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(tr("每日尖峰負載", "Daily peak demand"))}">${pc}</svg>`
        + `<p class="note">${tr(`台電每日尖峰負載，目前公布到 ${ld}。`, `Taipower daily peak load, published up to ${ld}.`, `台湾電力の日別最大電力。${ld}まで公表済み。`, `대만전력공사의 일별 최대전력. ${ld}까지 공개.`)}</p></section>`);
    }
    const [mu] = monthUse(daily);
    if (mu) {
      blocks.push(`<section class="box"><h2>${tr("每月用電量", "Electricity used each month")}</h2>`
        + `<p class="legend"><span class="sq" style="background:var(--ind)"></span>${tr("工業", "Industry")}`
        + `<span class="sq" style="background:var(--home)"></span>${tr("民生（住宅、商業）", "Homes and businesses")}</p>`
        + `<p class="tip">${tr("滑過或點長條看每月數字（單位：億度）", "Hover or tap a bar for each month (TWh)")}</p>`
        + `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(tr("每月工業與民生用電", "Monthly industrial and residential use"))}">${mu}</svg>`
        + `<p class="note">${tr("台電每日工業、民生用電加總，只列資料完整的月份。", "Sum of Taipower daily industrial and residential use; complete months only.")}</p></section>`);
    }
  }

  const pl = plants(units);
  let prow = "";
  pl.forEach((a, i) => {
    const f = FUELS.find(([k]) => k === a.fuel);
    const c = f ? f[4] : "#999";
    const nm = S.KO ? (PLANTS_KO[a.name] || (PLANTS_EN[a.name] !== undefined ? PLANTS_EN[a.name] : a.name))
      : S.EN ? (PLANTS_EN[a.name] !== undefined ? PLANTS_EN[a.name] : a.name) : a.name;
    const cap = a.cap && a.mw <= a.cap * 1.2 ? `${fmt(a.mw / a.cap * 100, ".0f")}%` : "–";
    prow += `<tr${i >= 15 ? " hidden" : ""} class="${i >= 15 ? "x" : ""}"><td class="r">${i + 1}</td><td><i style="background:${c}"></i>${e(nm)}</td>`
      + `<td>${e(fuelName(a.fuel))}</td><td class="n">${gw(a.mw)}</td><td class="n cap">${cap}</td>`
      + `<td class="nt">${!(S.EN || S.JA || S.KO) ? e([...a.notes].sort().join("、")) : ""}</td></tr>`;
  });
  const N = pl.length;
  blocks.push(`<section class="box wide"><h2>${tr("各電廠現在發電", "Power plants right now")}</h2>`
    + `<div class="plwrap"><table class="pl"><thead><tr><th></th><th>${tr("電廠", "Plant")}</th><th>${tr("類別", "Type")}</th>`
    + `<th class="n">${tr("發電（萬瓩）", "Output (GW)")}</th><th class="n cap">${tr("出力", "Load")}</th><th>${S.EN || S.JA || S.KO ? "" : "備註"}</th></tr></thead>`
    + `<tbody>${prow}</tbody></table></div>`
    + (N > 15 ? `<button type="button" class="seg-more" onclick="this.parentNode.querySelectorAll('tr.x').forEach(function(r){r.hidden=false});this.remove()" `
      + `style="margin-top:8px;font:inherit;font-size:14px;border:1px solid var(--line);background:var(--surface);color:var(--fg);border-radius:999px;padding:6px 14px;cursor:pointer">`
      + `${tr(`看全部 ${N} 座`, `Show all ${N}`, `全 ${N} か所を見る`, `전체 ${N}곳 보기`)}</button>` : "")
    + `<p class="note">${tr("同一電廠的機組合併計算；出力＝發電÷裝置容量。備註為台電標示（歲修、檢修、環保停機等）。", "Units at the same plant are combined. Load = output ÷ installed capacity.")}</p></section>`);

  const path = "power/";
  const url = `${SITE}/${PREFIX[S.LANG]}${path}`;
  const rtxt = reserve.length ? `${fmt(reserve[reserve.length - 1][2], ".2f")}%` : "";
  const rp = fmt(ren / gen * 100, ".1f");
  let title, desc, foot;
  if (S.EN) {
    title = "Taiwan Electricity Today: Live Power Demand, Operating Reserve and Energy Mix | Taiwan Data";
    desc = `Taiwan's power demand right now (${gw(load)} GW), the official supply light and operating reserve (${rtxt} yesterday), `
      + `Taipower's 7-day forecast, and the live mix of gas, coal, solar, wind and hydro (renewables ${rp}%). Updated hourly.`;
    foot = "<div>Source: Taiwan Power Company (Taipower) open data: live generation by unit, daily operating reserve, daily supply and demand, "
      + "and the 7-day forecast. This page refreshes hourly.</div>\n"
      + "    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = "台湾の電力需給：リアルタイムの電力需要・予備率・電源構成｜Taiwan Data";
    desc = `台湾のいまの電力需要 ${gw(load)} 万kW、台湾電力の需給ランプと昨日の予備率（${rtxt}）、今後1週間の見通し、`
      + `LNG・石炭・太陽光・風力・水力のリアルタイム電源構成（再エネ ${rp}%）と発電所別の出力。1時間ごとに更新。`;
    foot = "<div>出典：台湾電力公司（台湾電力）オープンデータ（発電機別リアルタイム出力、日別予備率、過去の電力需給、今後1週間の需給見通し）。このページは1時間ごとに更新します。</div>\n"
      + `    <div>${C.ja.FOOT}</div>`;
  } else if (S.KO) {
    title = "대만 전력 수급: 실시간 전력 수요, 운영예비율, 전원 구성 | Taiwan Data";
    desc = `대만의 현재 전력 수요 ${gw(load)}만 kW, 대만전력공사 수급 신호와 어제 운영예비율(${rtxt}), 향후 1주일 전망, `
      + `가스·석탄·태양광·풍력·수력의 실시간 전원 구성(재생에너지 ${rp}%)과 발전소별 출력. 매시간 업데이트.`;
    foot = "<div>출처: 대만전력공사(台灣電力公司) 공공데이터(발전기별 실시간 출력, 일별 운영예비율, 과거 전력 수급, 향후 1주일 수급 전망). 이 페이지는 매시간 업데이트됩니다.</div>\n"
      + `    <div>${C.ko.FOOT}</div>`;
  } else {
    title = "今日電力：台灣即時用電、備轉容量率、供電燈號、發電來源｜Taiwan Data 台灣數據";
    desc = `台灣現在用電 ${gw(load)} 萬瓩，昨天尖峰備轉容量率 ${rtxt}。台電供電燈號、未來一週預估、`
      + `燃氣、燃煤、太陽能、風力、水力即時發電佔比（再生能源 ${rp}%）與各電廠發電，每小時更新。`;
    foot = "<div>資料來源：台灣電力公司開放資料（各機組即時發電量、每日備轉容量率、過去電力供需資訊、未來一週電力供需預測）。本頁每小時更新。</div>\n"
      + "    <div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>";
  }
  const html = `${head(title, desc, url, "og.png", S.LANG, "/" + path)}
<body>
<style>${CSS}</style>
${nav(S.LANG, "/" + path)}
<div class="wrap">
  <div class="top">${hero}${lightBox}</div>
  <div class="grid">${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>
${JS}
</body>
</html>
`;
  return { html, title, desc, url };
}

export function build(head, nav, files) {
  const data = load(files);
  const out = {};
  for (const lang of ["zh", "en", "ja", "ko"]) {
    setLang(lang);
    out[(PREFIX[lang] || "") + "power/"] = page(head, nav, ...data);
  }
  setLang("zh");
  return out;
}
