// 各水庫小頁（scripts/build_pages.py 的 reservoir_page 等）的 JS 版，.wrap 裡的內容和 Python 版逐字相同。
import R from "./consts_res.json";
import { fmt as f, esc as e, readCSV, pyround, D } from "./py.js";

const { ISLAND_COUNTY, TANK, LIGHTS, INFO_FIELDS, CHART_MIN_DAYS, FOOT, MON } = R;
const isNum = (x) => typeof x === "number";
const fmt = (n, d = 0) => (n === null || n === undefined ? "–" : f(n, `,.${d}f`));
const vol = (n) => fmt(n, n !== null && n !== undefined && n < 100 ? 1 : 0);
function volM(n) {
  if (n === null || n === undefined) return "–";
  const v = n / 100;
  return fmt(v, v < 10 ? 2 : 1);
}
const enTime = (iso) => (iso ? `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(11, 16)}` : "");
const enDate = (d) => (d ? `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : "");
const twTime = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))} ${iso.slice(11, 16)}` : "");
const ok = (r) => isNum(r.percent) && r.percent >= 0 && !r.suspect;
const L = (lang, zh, en, ja, ko) => (lang === "en" ? en : lang === "ja" ? ja : lang === "ko" ? ko : zh);
// Python str()：JSON 裡的整數、小數照 Python 的寫法（123 → "123"、110.07 → "110.07"；小數 1.0 這種 JSON 讀進來分不出，資料裡沒有）
const pstr = (v) => String(v);
const truthy = (v) => v !== null && v !== undefined && v !== "" && v !== 0 && v !== false;

function countyOf(r, info) {
  if (ISLAND_COUNTY[r.region] !== undefined) return ISLAND_COUNTY[r.region];
  const loc = (info || {})["鄉鎮市區名稱"] || "";
  const c = [...loc].slice(0, 3).join("").replace(/巿/g, "市").replace(/台/g, "臺");
  return c.endsWith("市") || c.endsWith("縣") ? c : null;
}
const T = (lang) => R[lang];
const trName = (lang, x) => (lang === "zh" ? x.name : T(lang).RESERVOIRS[String(x.id)] !== undefined ? T(lang).RESERVOIRS[String(x.id)] : x.name);
const purposes = (lang, zh) => String(zh || "").replace(/,/g, "、").split("、").filter((p) => p.trim())
  .map((p) => (T(lang).PURPOSES[p.trim()] !== undefined ? T(lang).PURPOSES[p.trim()] : p.trim())).join(lang === "ja" ? "、" : ", ");

// latest.json、history.csv、reservoir_info.json（文字）→ build_pages.load() 的結果
export function load(latestText, historyText, infoText) {
  const latest = JSON.parse(latestText);
  for (const r of latest.reservoirs) {
    if (isNum(r.percent) && !r.suspect) r.percent = Math.min(r.percent, 100);
    if (isNum(r.last_year_percent)) r.last_year_percent = Math.min(r.last_year_percent, 100);
  }
  const info = {};
  if (infoText) for (const x of JSON.parse(infoText.replace(/^﻿/, ""))) info[String(x["水庫代碼"])] = x;
  return { latest, info, history: historyText };
}
export function histOf(historyText, id) {
  const out = [];
  const lines = historyText.split("\n");
  const key = "," + id + ",";
  const mine = [lines[0], ...lines.filter((l) => l.slice(10, 11 + key.length - 1) === key)].join("\n");
  for (const row of readCSV(mine)) {
    if (row.id !== id) continue;
    const s = row.percent || "0";
    const v = Number(s.trim());
    if (s.trim() === "" || Number.isNaN(v)) row.percent = "";
    else if (v < 0 || v > 105) row.percent = "";
    else if (v > 100) row.percent = "100";
    out.push(row);
  }
  return out;
}

function historyChart(rows, lang) {
  const en = lang === "en";
  const allRows = rows.filter((r) => r.percent);
  rows = allRows.slice(-30);
  if (rows.length < CHART_MIN_DAYS) return "";
  const byDate = new Map(allRows.map((r) => [r.date, Number(r.percent)]));
  const days = rows.map((r) => D.iso(r.date));
  const now = rows.map((r) => Number(r.percent));
  const last = days.map((d) => { const ly = d.replaceYear(d.year - 1) || d.add(-365); return byDate.has(ly.isoformat()) ? byDate.get(ly.isoformat()) : null; });
  const hasLast = last.filter((v) => v !== null).length >= CHART_MIN_DAYS;
  const vals = now.concat(hasLast ? last.filter((v) => v !== null) : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  lo = Math.max(0, Math.floor(Math.trunc(lo) / 10) * 10);
  hi = Math.min(110, -Math.floor(-Math.trunc(hi + 0.999) / 10) * 10);
  if (hi - lo < 20) { lo = Math.max(0, hi - 20); hi = lo + 20; }
  const W = 420, H = 220, L_ = 46, Rr = 12, Tt = 12, B = 26;
  const t0 = days[0], span = Math.max(1, Math.round((days[days.length - 1].key() - t0.key()) / 864e5));
  const X = (d) => L_ + (W - L_ - Rr) * Math.round((d.key() - t0.key()) / 864e5) / span;
  const Y = (v) => Tt + (H - Tt - B) * (hi - v) / (hi - lo);
  const path = (series) => {
    const out = []; let pen = "M";
    days.forEach((d, i) => { const v = series[i]; if (v === null) { pen = "M"; return; } out.push(`${pen}${f(X(d), ".1f")},${f(Y(v), ".1f")}`); pen = "L"; });
    return out.join(" ");
  };
  const step = hi - lo <= 40 ? 10 : 20;
  let grid = "";
  for (let g = lo; g < hi + 1; g += step) grid += `<line x1="${L_}" x2="${W - Rr}" y1="${f(Y(g), ".1f")}" y2="${f(Y(g), ".1f")}" class="g"/><text x="${L_ - 5}" y="${f(Y(g) + 4, ".1f")}" text-anchor="end">${g}%</text>`;
  const ticks = [...new Set([0, Math.floor(days.length / 2), days.length - 1])].sort((a, b) => a - b);
  const xlab = ticks.map((i) => `<text x="${f(X(days[i]), ".1f")}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}">`
    + `${en ? enDate(days[i].isoformat()) : `${days[i].month}/${days[i].day}`}</text>`).join("");
  const lyLine = hasLast ? `<path d="${path(last)}" class="ly"/>` : "";
  const dot = `<circle cx="${f(X(days[days.length - 1]), ".1f")}" cy="${f(Y(now[now.length - 1]), ".1f")}" r="4" class="dot"/>`;
  const legend = hasLast ? `<p class="legend"><span class="k now"></span>${L(lang, "今年", "This year", "今年", "올해")}<span class="k ly"></span>${L(lang, "去年同期", "Same day last year", "前年同日", "작년 같은 날")}</p>` : "";
  const n = days.length;
  const title = L(lang, `過去 ${n} 天蓄水率`, `Storage over the last ${n} days`, `過去${n}日間の貯水率`, `최근 ${n}일 저수율`);
  return `<section class="box"><h2>${title}</h2>${legend}<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">${grid}${lyLine}<path d="${path(now)}" class="line"/>${dot}${xlab}</svg></section>`;
}
const md = (d, en) => (en ? enDate(d) : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`);
function historyTable(rows, lang) {
  const en = lang === "en";
  rows = rows.filter((r) => r.percent).slice(-30);
  if (rows.length < 2) return "";
  const v = en ? volM : vol;
  const flow = en ? (x) => fmt(x / 100, 2) : (x) => fmt(x, 1);
  const body = [...rows].reverse().map((r) => `<tr><td>${md(r.date, en)}</td><td class="n">${f(Number(r.percent), ".1f")}%</td>`
    + `<td class="n">${r.storage ? v(Number(r.storage)) : "–"}</td><td class="n">${r.inflow_daily ? flow(Number(r.inflow_daily)) : "–"}</td></tr>`).join("");
  let table, summary, h2;
  const n = rows.length;
  if (en) { table = `<table><tr><th>Date</th><th class="n">Storage %</th><th class="n">Storage</th><th class="n">Inflow</th></tr>${body}</table><p class="lead">Storage and inflow in million m³</p>`; summary = "Daily figures"; h2 = `Storage over the last ${n} days`; }
  else if (lang === "ja") { table = `<table><tr><th>日付</th><th class="n">貯水率</th><th class="n">貯水量</th><th class="n">流入量</th></tr>${body}</table><p class="lead">貯水量・流入量の単位：万m³（約1万トン）</p>`; summary = "日別の数値を見る"; h2 = `直近${n}日間の貯水率`; }
  else if (lang === "ko") { table = `<table><tr><th>날짜</th><th class="n">저수율</th><th class="n">저수량</th><th class="n">유입량</th></tr>${body}</table><p class="lead">저수량·유입량 단위: 만 m³(약 1만 톤)</p>`; summary = "일별 수치 보기"; h2 = `최근 ${n}일 저수율`; }
  else { table = `<table><tr><th>日期</th><th class="n">蓄水率</th><th class="n">蓄水量</th><th class="n">進水量</th></tr>${body}</table><p class="lead">蓄水量、進水量單位：萬立方公尺（約萬噸）</p>`; summary = "看每日數字"; h2 = `最近 ${n} 天蓄水率`; }
  if (n >= CHART_MIN_DAYS) return `<section class="box"><details><summary>${summary}</summary>${table}</details></section>`;
  return `<section class="box"><h2>${h2}</h2>${table}</section>`;
}

// 歷年同日蓄水率（只用水利署官方歷史；少於兩年就不放）。same = { md: "12-04", year: "2026", years: { "2026": 98.41, ... } }
const YR_CSS = "<style>.yrs .yr{display:grid;grid-template-columns:3em 1fr 4.2em;align-items:center;gap:10px;margin-top:8px}.yrs .yr i{display:block;height:14px;border-radius:4px;background:var(--chip);overflow:hidden}.yrs .yr b{display:block;height:100%;border-radius:4px;background:#4e79a7;opacity:.45}.yrs .yr.now b{opacity:1}.yrs .yr .v{text-align:right}.yrs .yr.now span{font-weight:700}.faq h3{font-size:15px;margin:12px 0 2px}.faq h3:first-of-type{margin-top:4px}.faq p{margin:0}.faq .nw{white-space:nowrap}</style>";
function sameDay(name, same, lang) {
  if (!same || !same.years) return "";
  const ys = Object.keys(same.years).filter((y) => isNum(same.years[y]) && same.years[y] > 0).sort().reverse();
  if (ys.length < 2) return "";
  const [mo, dd] = same.md.split("-").map(Number);
  const h2 = L(lang, `${e(name)}歷年同日蓄水率`, `Storage on ${MON[mo - 1]} ${dd}, year by year`, `${e(name)}の各年同日の貯水率`, `${e(name)} 연도별 같은 날 저수율`);
  const sub = L(lang, `每年 ${mo} 月 ${dd} 日早上 7 點，經濟部水利署`, `7:00 a.m. each year, Water Resources Agency`, `毎年${mo}月${dd}日 午前7時、経済部水利署`, `매년 ${mo}월 ${dd}일 오전 7시, 경제부 수리서`);
  const rows = ys.map((y) => {
    const v = f(Math.min(same.years[y], 100), ".1f");
    return `<div class="yr${y === same.year ? " now" : ""}"><span>${y}</span><i><b style="width:${v}%"></b></i><span class="v">${v}%</span></div>`;
  }).join("");
  return `<section class="box yrs"><h2>${h2}</h2><p class="lead">${sub}</p>${rows}</section>`;
}
// 常見問題：三個事實問答（蓄水率怎麼算、多久更新、在哪裡做什麼用），只用官方數字和水利署水庫基本資料
function faq(r, info, name, county, when, lang) {
  const en = lang === "en", qa = [];
  if (ok(r) && isNum(r.storage) && isNum(r.capacity) && r.capacity > 0) {
    const ps = f(r.percent, ".1f");
    const same = f(Math.min(r.storage / r.capacity * 100, 100), ".1f") === ps;  // 算出來和官方蓄水率一樣才寫數字（超過 100% 封頂時不寫）
    // 算式、觀測時間各自不拆行（窄螢幕只在這幾段之間換行）
    const nw = (x) => `<span class="nw">${x}</span>`;
    const a = nw(en ? `${volM(r.storage)} ÷ ${volM(r.capacity)} million m³` : lang === "ja" ? `${vol(r.storage)} ÷ ${vol(r.capacity)} 万m³` : lang === "ko" ? `${vol(r.storage)} ÷ ${vol(r.capacity)}만 m³` : `${vol(r.storage)} ÷ ${vol(r.capacity)} 萬立方公尺`);
    qa.push([L(lang, `${e(name)}蓄水率怎麼算？`, "How is the storage % calculated?", `${e(name)}の貯水率の計算方法は？`, `${e(name)} 저수율은 어떻게 계산하나요?`),
      L(lang, `${nw("有效蓄水量 ÷ 有效容量")}。` + (same ? `最新是 ${a} ${nw(`＝ ${ps}%`)}${nw(`（${e(when)} 觀測）`)}。` : ""),
        `${nw("Effective storage")} ${nw("÷ effective capacity")}.` + (same ? ` Latest: ${a} ${nw(`= ${ps}%`)} ${nw(`(observed ${e(when)})`)}.` : ""),
        `${nw("有効貯水量 ÷ 有効貯水容量")}です。` + (same ? `最新は ${a} ${nw(`＝ ${ps}%`)}${nw(`（${e(when)} 観測）`)}。` : ""),
        `${nw("유효저수량 ÷ 유효저수용량")}입니다.` + (same ? ` 최신 수치는 ${a} ${nw(`= ${ps}%`)}${nw(`(${e(when)} 관측)`)}입니다.` : ""))]);
  }
  qa.push([L(lang, "多久更新一次？", "How often is it updated?", "更新の頻度は？", "얼마나 자주 업데이트되나요?"),
    L(lang, "經濟部水利署每小時發布一次觀測數字，本站跟著更新；頁面上方寫的是觀測時間。",
      "The Water Resources Agency publishes readings every hour, and this page follows them. The observation time is shown at the top.",
      "経済部水利署が毎時観測値を公表し、本サイトもそれに合わせて更新します。ページ上部に観測時刻を表示しています。",
      "경제부 수리서가 매시간 관측값을 발표하며, 이 페이지도 그에 맞춰 업데이트됩니다. 관측 시각은 페이지 상단에 표시됩니다.")]);
  const sv = (k) => (info && truthy(info[k]) ? pstr(info[k]) : "").replace(/\s+/g, "").trim();
  const pz = truthy((info || {})["功能"]) ? info["功能"] : r.purpose;
  const use = truthy(pz) ? (lang === "zh" ? String(pz).replace(/,/g, "、").split("、").map((x) => x.trim()).filter(Boolean).join("、") : purposes(lang, pz)) : "";
  let a3 = "";
  if (lang === "zh") {
    const loc = sv("鄉鎮市區名稱"), river = sv("河川名稱");
    a3 = (loc ? `位於${e(loc)}` + (river ? `，在${e(river)}上。` : "。") : "") + (use ? `用途是${e(use)}。` : "");
  } else {
    const cn = county ? (T(lang).COUNTIES[county] !== undefined ? T(lang).COUNTIES[county] : county) : "";
    a3 = L(lang, "", (cn ? `In ${e(cn)}.` : "") + (use ? `${cn ? " " : ""}Uses: ${e(use)}.` : ""),
      (cn ? `所在地は${e(cn)}。` : "") + (use ? `用途は${e(use)}です。` : ""),
      (cn ? `위치: ${e(cn)}.` : "") + (use ? `${cn ? " " : ""}용도: ${e(use)}.` : ""));
  }
  if (a3) qa.push([L(lang, `${e(name)}在哪裡、做什麼用？`, "Where is it, and what is it for?", `${e(name)}の所在地と用途は？`, `${e(name)}의 위치와 용도는?`), a3]);
  if (qa.length < 2) return "";
  return `<section class="box faq"><h2>${L(lang, "常見問題", "FAQ", "よくある質問", "자주 묻는 질문")}</h2>${qa.map(([q, a]) => `<h3>${q}</h3><p>${a}</p>`).join("")}</section>`;
}

const STATS = [
  ["water_level", "水位", "Water level", "水位", "수위", "公尺", "m", "m", "m", 2, false],
  ["full_level", "滿水位", "Full level", "満水位", "만수위", "公尺", "m", "m", "m", 1, false],
  ["inflow_daily", "昨日進水量", "Inflow yesterday", "前日の流入量", "어제 유입량", "萬噸", "million m³", "万m³", "만 m³", 1, true],
  ["outflow_daily", "昨日取用量", "Drawn yesterday", "前日の取水量", "어제 취수량", "萬噸", "million m³", "万m³", "만 m³", 1, true],
  ["rainfall_daily", "昨日集水區雨量", "Catchment rain yesterday", "前日の流域雨量", "어제 유역 강우량", "毫米", "mm", "mm", "mm", 1, false],
  ["inflow_cms", "目前進水", "Inflow now", "現在の流入量", "현재 유입량", "立方公尺/秒", "m³/s", "m³/s", "m³/s", 1, false],
];

// 回傳 { title, desc, body }：body 是 <div class="wrap"> 裡面（top 到 footer）的 HTML
export function page(r, info, hist, alert, peers, updated, lang, same) {
  const en = lang === "en", ja = lang === "ja", ko = lang === "ko";
  const rid = r.id;
  const name = trName(lang, r);
  const region = lang === "zh" ? r.region : (T(lang).REGIONS[r.region] !== undefined ? T(lang).REGIONS[r.region] : r.region);
  const when = en ? (enTime(r.observed_at) || enDate(r.daily_date)) : (twTime(r.observed_at) || (r.daily_date || "").slice(5).replace(/-/g, "/"));
  let title, desc, big, tank;
  if (ok(r)) {
    const p = r.percent, ps = f(p, ".1f");
    if (en) { title = `${name} Storage ${ps}% (${when}) | Taiwan Reservoir Levels`; desc = `${name}, Taiwan, is at ${ps}% of capacity: ${volM(r.storage)} of ${volM(r.capacity)} million m³ effective storage (observed ${when}). Updated hourly from Water Resources Agency open data.`; }
    else if (ja) { title = `${name}の貯水率 ${ps}%（${when} 更新）｜台湾ダム貯水率`; desc = `台湾・${name}の現在の貯水率は ${ps}%、有効貯水量 ${vol(r.storage)} 万m³、有効貯水容量 ${vol(r.capacity)} 万m³（${when} 観測）。経済部水利署のオープンデータから毎時更新。`; }
    else if (ko) { title = `${name} 저수율 ${ps}% (${when} 업데이트) | 대만 저수지 저수율`; desc = `대만 ${name}의 현재 저수율은 ${ps}%, 유효저수량 ${vol(r.storage)}만 m³, 유효저수용량 ${vol(r.capacity)}만 m³(${when} 관측). 경제부 수리서 공공데이터로 매시간 업데이트.`; }
    else { title = `${name}蓄水率 ${ps}%（${when} 更新）｜台灣水庫水情`; desc = `${name}目前蓄水率 ${ps}%，有效蓄水量 ${vol(r.storage)} 萬立方公尺，有效容量 ${vol(r.capacity)} 萬立方公尺（${when} 觀測）。每小時更新，資料來自經濟部水利署。`; }
    const today = (r.observed_at || "").slice(0, 10);
    const prev = hist.filter((x) => x.percent && x.date < today);
    let change = "";
    if (prev.length) {
      const d = pyround(p - Number(prev[prev.length - 1].percent), 1);
      const [cls, arrow] = d > 0 ? ["up", "▲"] : d < 0 ? ["down", "▼"] : ["flat", "▶"];
      change = `<span class="delta">${L(lang, "比昨天", "vs yesterday", "前日比", "전일 대비")} <b class="${cls}">${arrow} ${f(Math.abs(d), ".1f")}%</b></span>`;
    }
    const lvl = Math.max(0, Math.min(100, p));
    const wc = (TANK.find(([m]) => p >= m) || TANK[TANK.length - 1])[1];
    tank = `<div class="tank${p >= 58 ? " deep" : ""}" style="--p:${f(lvl, ".1f")}%;--wc:${wc}"><div class="pct">${ps}<small>%</small></div>${change}</div>`;
    big = en ? `<div class="lead">Effective storage ${volM(r.storage)} / ${volM(r.capacity)} million m³</div>`
      : ja ? `<div class="lead">有効貯水量 ${vol(r.storage)} / ${vol(r.capacity)} 万m³</div>`
      : ko ? `<div class="lead">유효저수량 ${vol(r.storage)} / ${vol(r.capacity)}만 m³</div>`
      : `<div class="lead">有效蓄水量 ${vol(r.storage)} / ${vol(r.capacity)} 萬立方公尺</div>`;
  } else {
    let msg;
    if (en) { title = `${name} Live Conditions | Taiwan Reservoir Levels`; desc = `Water level, inflow and facts for ${name}, Taiwan. Updated hourly from Water Resources Agency open data.`; msg = r.suspect ? "The official figure looks wrong, so storage % is hidden for now" : "The Water Resources Agency doesn't publish a storage % for this reservoir"; }
    else if (ja) { title = `${name}のリアルタイム水情｜台湾ダム貯水率`; desc = `台湾・${name}の水位、流入量、基本データ。経済部水利署のオープンデータから毎時更新。`; msg = r.suspect ? "公式値に誤りの可能性があるため、貯水率を一時的に表示していません" : "水利署はこのダムの貯水率を公表していません"; }
    else if (ko) { title = `${name} 실시간 수문 현황 | 대만 저수지 저수율`; desc = `대만 ${name}의 수위, 유입량, 기본 정보. 경제부 수리서 공공데이터로 매시간 업데이트.`; msg = r.suspect ? "공식 수치에 오류 가능성이 있어 저수율을 잠시 표시하지 않습니다" : "수리서는 이 저수지의 저수율을 공개하지 않습니다"; }
    else { title = `${name}即時水情｜台灣水庫水情`; desc = `${name}的水位、進出水量與基本資料，每小時更新，資料來自經濟部水利署。`; msg = r.suspect ? "官方數字疑似有誤，暫不顯示蓄水率" : "水利署目前沒有提供這座水庫的蓄水率"; }
    big = `<div class="pct none">${msg}</div>`;
    tank = "";
  }

  const stats = [];
  for (const [key, label, labelEn, labelJa, labelKo, unit, unitEn, unitJa, unitKo, d, mm] of STATS) {
    if (r[key] !== null && r[key] !== undefined) {
      const v = en && mm ? fmt(r[key] / 100, 2) : fmt(r[key], d);
      stats.push(`<div><dt>${L(lang, label, labelEn, labelJa, labelKo)}</dt><dd>${v}<small>${L(lang, unit, unitEn, unitJa, unitKo)}</small></dd></div>`);
    }
  }

  const county = countyOf(r, info);
  let light = "";
  const ak = alert && county && alert.counties ? alert.counties[county] : undefined;
  if (ak !== undefined && LIGHTS[ak]) {
    let [nm, lbl, c] = LIGHTS[ak];
    const pub = alert.published || "";
    if (en) { [nm, lbl] = T("en").LIGHTS[ak]; const cn = T("en").COUNTIES[county] !== undefined ? T("en").COUNTIES[county] : county;
      light = `<section class="box"><h2>${e(cn)} water alert</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl} (${nm} light)</b>  <span class="lead">Water Resources Agency, ${e(enDate(pub))}</span></span></div></section>`; }
    else if (ja) { [nm, lbl] = T("ja").LIGHTS[ak]; const cn = T("ja").COUNTIES[county] !== undefined ? T("ja").COUNTIES[county] : county;
      light = `<section class="box"><h2>${e(cn)}の水情信号</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}（${nm}）</b>　<span class="lead">経済部水利署 ${e(pub)} 発表</span></span></div></section>`; }
    else if (ko) { [nm, lbl] = T("ko").LIGHTS[ak]; const cn = T("ko").COUNTIES[county] !== undefined ? T("ko").COUNTIES[county] : county;
      light = `<section class="box"><h2>${e(cn)} 물 수급 신호</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}(${nm})</b>  <span class="lead">경제부 수리서 ${e(pub)} 발표</span></span></div></section>`; }
    else light = `<section class="box"><h2>${e(county)}水情燈號</h2><div class="light"><i class="lamp" style="background:${c}"></i><span><b>${lbl}（${nm}）</b>　<span class="lead">經濟部水利署 ${e(pub)} 公告</span></span></div></section>`;
  }

  const sv = (k) => (info && truthy(info[k]) ? pstr(info[k]) : "").trim();
  let facts = "";
  if (en || ja || ko) {
    const t = T(lang);
    let rows = "";
    if (county) rows += `<tr><th>${L(lang, "", "Location", "所在地", "위치")}</th><td>${e(t.COUNTIES[county] !== undefined ? t.COUNTIES[county] : county)}</td></tr>`;
    if (info && t.DAM_TYPES[sv("型式")] !== undefined) rows += `<tr><th>${L(lang, "", "Dam type", "型式", "형식")}</th><td>${e(t.DAM_TYPES[sv("型式")])}</td></tr>`;
    if (info && !["", "…"].includes(sv("壩堰高"))) rows += `<tr><th>${L(lang, "", "Dam height", "堤高", "댐 높이")}</th><td>${e(sv("壩堰高"))} m</td></tr>`;
    const purpose = truthy((info || {})["功能"]) ? info["功能"] : r.purpose;
    if (truthy(purpose)) rows += `<tr><th>${L(lang, "", "Purpose", "目的", "용도")}</th><td>${e(purposes(lang, purpose))}</td></tr>`;
    if (rows) facts = `<section class="box"><h2>${L(lang, "", `About ${e(name)}`, `${e(name)}の基本データ`, `${e(name)} 기본 정보`)}</h2><table>${rows}</table></section>`;
  } else if (info && Object.keys(info).length) {
    let rows = INFO_FIELDS.filter(([k]) => !["", "…"].includes(sv(k))).map(([k, lbl]) => `<tr><th>${lbl}</th><td>${e(sv(k))}</td></tr>`).join("");
    if (truthy(r.purpose) && !("功能" in info)) rows += `<tr><th>用途</th><td>${e(r.purpose)}</td></tr>`;
    facts = `<section class="box"><h2>${e(name)}基本資料</h2><table>${rows}</table></section>`;
  } else if (truthy(r.purpose)) {
    facts = `<section class="box"><h2>${e(name)}基本資料</h2><table><tr><th>用途</th><td>${e(r.purpose)}</td></tr></table></section>`;
  }

  let others = peers.filter((x) => x.id !== rid).map((x) => `<li><a href="../${x.id}/">${e(trName(lang, x))}</a>` + (ok(x) ? `<span>${f(x.percent, ".1f")}%</span>` : "") + "</li>").join("");
  if (others) {
    const h = L(lang, `${e(region)}其他水庫`, `Other reservoirs in ${e(region)}`, `${e(region)}のその他のダム`, `${e(region)}의 다른 저수지`);
    others = `<section class="box"><h2>${h}</h2><ul class="links">${others}</ul></section>`;
  }

  let top, cta, foot;
  if (en) {
    top = `<nav class="crumb"><a href="../">Taiwan reservoirs</a> › ${e(region)}</nav>\n  <h1>${e(name)}</h1>\n  <p class="lead">${e(region)} · observed ${e(when)} · updated ${e(updated)}</p>`;
    cta = "See all reservoirs on the map";
    foot = "<div>Source: Water Resources Agency (WRA), Ministry of Economic Affairs, open data (hourly reservoir conditions, daily operations, reservoir facts); updated hourly. Storage % = effective storage ÷ effective capacity. 1 million m³ = 1 billion litres.</div>\n" + `    <div>${FOOT[lang]}</div>`;
  } else if (ja) {
    top = `<nav class="crumb"><a href="../../">Taiwan Data 台湾データ</a> › <a href="../">台湾のダム貯水率</a> › ${e(region)}</nav>\n  <h1>${e(name)}のリアルタイム貯水率</h1>\n  <p class="lead">${e(region)}・${e(when)} 観測・更新 ${e(updated)}</p>`;
    cta = "台湾全体のダム地図を見る";
    foot = "<div>出典：経済部水利署オープンデータ（ダム水情データ、ダム日報、ダム基本データ）、毎時更新。貯水率＝有効貯水量 ÷ 有効貯水容量。1万m³は約1万トンの水です。</div>\n" + `    <div>${FOOT[lang]}</div>`;
  } else if (ko) {
    top = `<nav class="crumb"><a href="../../">Taiwan Data 대만 데이터</a> › <a href="../">대만 저수지 저수율</a> › ${e(region)}</nav>\n  <h1>${e(name)} 실시간 저수율</h1>\n  <p class="lead">${e(region)} · ${e(when)} 관측 · 업데이트 ${e(updated)}</p>`;
    cta = "대만 전체 저수지 지도 보기";
    foot = "<div>출처: 경제부 수리서 공공데이터(저수지 수문 데이터, 저수지 일일 운영 현황, 저수지 기본 데이터), 매시간 업데이트. 저수율 = 유효저수량 ÷ 유효저수용량. 1만 m³는 물 약 1만 톤입니다.</div>\n" + `    <div>${FOOT[lang]}</div>`;
  } else {
    top = `<nav class="crumb"><a href="../../">Taiwan Data 台灣數據</a> › <a href="../">台灣水庫水情</a> › ${e(region)}</nav>\n  <h1>${e(name)}即時蓄水率</h1>\n  <p class="lead">${e(region)}・${e(when)} 觀測・資料更新 ${e(updated)}</p>`;
    cta = "看全台水庫地圖";
    foot = "<div>資料來源：經濟部水利署開放資料（水庫水情資料、水庫每日營運狀況、水庫基本資料），每小時更新。蓄水率＝有效蓄水量 ÷ 有效容量，1 萬立方公尺約等於 1 萬噸水。</div>\n" + `    <div>${FOOT[lang]}</div>`;
  }
  // 「基本資料」上面：歷年同日、常見問題（2026-12-04 Shane 同意）
  const yrs = sameDay(name, same, lang), qa = faq(r, info, name, county, when, lang);
  const extra = yrs || qa ? YR_CSS + yrs + qa : "";
  const body = `
  ${top}
  <section class="box hero${tank ? " has-tank" : ""}">
    <div class="info">
      <div class="big">${big}</div>
      <dl class="stats">${stats.join("")}</dl>
      <a class="cta" href="../">${cta}</a>
    </div>
    ${tank}
  </section>
  ${light}
  ${historyChart(hist, lang)}
  ${historyTable(hist, lang)}
  ${extra}
  ${facts}
  ${others}
  <footer>
    ${foot}
  </footer>
`;
  return { title, desc, body };
}

// build_pages.main() 的 by_region、updated
export function context(latest, lang) {
  const named = latest.reservoirs.filter((r) => r.name);
  const byRegion = {};
  for (const r of [...named].sort((a, b) => -(a.capacity || 0) + (b.capacity || 0))) (byRegion[r.region] = byRegion[r.region] || []).push(r);
  const g = latest.generated_at;
  return { byRegion, updated: lang === "en" ? enTime(g) : twTime(g) };
}
