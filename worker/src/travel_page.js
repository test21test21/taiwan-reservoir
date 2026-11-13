// 旅客頁（scripts/build_travel.py）的 JS 版，輸出和 Python 逐字相同。
import { bb, ja as Cja, ko as Cko } from "./consts.json";
import { PURPOSE_EN, PORT, EN_FIX as EN_FIX0, ZH_FIX, TOP5, PLACE_ISO, SMALL_XY, ja as Fja, ko as Fko } from "./consts_fl.json";
import { fmt, readCSV } from "./py.js";
import { S, box as bbBox, linesChart } from "./charts.js";
import { tr, n, wan, pct, airportList, paxBars, segButtons, worldSvg, setLang } from "./flights_page.js";

export { setLang };
const { MON, PREFIX, W, H } = bb;
const SITE = "https://taiwandata.info";
const f1 = (x) => fmt(x, ".1f");
const j = JSON.stringify;

function sgn(now, before) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  const cls = d > 0 ? "up" : d < 0 ? "down" : "";
  return `<b class="${cls}">${d > 0 ? "+" : d < 0 ? "-" : ""}${f1(Math.abs(d))}%</b>`;
}
function ymFull(p) {
  const y = parseInt(p.slice(0, 4), 10), m = parseInt(p.slice(5), 10);
  return S.EN ? `${MON[m - 1]} ${y}` : S.JA ? `${y}年${m}月` : S.KO ? `${y}년 ${m}월` : `${y} 年 ${m} 月`;
}
const mk = (y, i) => `${y}-${String(i).padStart(2, "0")}`;
function ytdPrev(seg, y, m, keys) {
  const mm = []; for (let i = 1; i <= m; i++) mm.push(mk(y, i));
  const o = {};
  if (mm.every((k) => k in seg)) { for (const k of keys) o[k] = mm.reduce((s, x) => s + seg[x][k], 0); return o; }
  const rest = []; for (let i = m + 1; i <= 12; i++) rest.push(mk(y, i));
  if (String(y) in seg && rest.every((k) => k in seg)) { for (const k of keys) o[k] = seg[String(y)][k] - rest.reduce((s, x) => s + seg[x][k], 0); return o; }
  return null;
}
function splitName(s) {
  const m = /[A-Za-z]/.exec(s);
  if (!m) return [s, s];
  const en = s.slice(m.index).trim(), zh = s.slice(0, m.index).trim();
  return [ZH_FIX[zh] ?? zh, EN_FIX0[en] ?? en];
}
const countable = (p) => !["合計", "小計", "總計", "未列明", "其他"].some((k) => p.includes(k));

// 年份當 key 的物件：JS 會把數字 key 排成由小到大，和 Python 照出現順序不一定一樣，所以用 Map
function byYear(rows, key = "place") {
  const out = new Map();
  for (const r of rows) {
    const y = parseInt(r.year, 10);
    if (!out.has(y)) out.set(y, new Map());
    out.get(y).set(r[key], parseInt(r.count, 10));
  }
  return out;
}
export function load(files) {
  const inbound = byYear(readCSV(files["inbound.csv"])), outbound = byYear(readCSV(files["outbound.csv"]));
  const totals = new Map();
  for (const r of readCSV(files["totals.csv"])) totals.set(parseInt(r.year, 10), [parseInt(r.inbound || "0", 10), parseInt(r.outbound || "0", 10)]);
  const purpose = new Map(), port = new Map();
  for (const r of readCSV(files["purpose.csv"])) if (r.place.startsWith("總計")) { const y = parseInt(r.year, 10); if (!purpose.has(y)) purpose.set(y, new Map()); purpose.get(y).set(r.purpose, parseInt(r.count, 10)); }
  for (const r of readCSV(files["ports.csv"])) if (r.place.startsWith("總計")) { const y = parseInt(r.year, 10); if (!port.has(y)) port.set(y, new Map()); port.get(y).set(r.port, parseInt(r.count, 10)); }
  return { inbound, outbound, totals, purpose, port };
}
// Map（可以是兩層）→ Python json.dumps 的寫法
function pj(v) {
  if (v instanceof Map) return "{" + [...v].map(([k, x]) => j(String(k)) + ":" + pj(x)).join(",") + "}";
  return j(v);
}

function barsHtml(cur, prev, names, limit) {
  const rows = [...cur].sort((a, b) => b[1] - a[1]).slice(0, limit);
  const top = rows.length ? rows[0][1] : 1;
  let out = "";
  for (const [k, v] of rows) {
    const d = prev ? pct(v, prev.get(k)) : "";
    const cls = d.startsWith("▲") ? "up" : d.startsWith("▼") ? "down" : "";
    out += `<li><span class="nm">${names.get(k) ?? k}</span><span class="track"><span class="fill" style="width:${f1(v / top * 100)}%"></span></span>`
      + `<span class="val">${n(v)}<small class="${cls}">${d}</small></span></li>`;
  }
  return out;
}

// 回傳 { title, desc, style, wrap, json }；fl 是 flights_page.load() 的結果（用 seg、airports）
export function page(world, { inbound, outbound, totals, purpose, port }, { seg, airports }) {
  let y = -Infinity;
  for (const [yy, [i, o]] of totals) if (i && o && yy > y) y = yy;
  const [ti, to] = totals.get(y);
  const [pi, po] = totals.get(y - 1) || [0, 0];
  const pre = totals.get(2019);
  const one = (label, cls, v, before, preV) => {
    const rec = preV && y > 2019 ? `<div class="yoy">${tr("疫情前 2019 年的", "", "コロナ前の2019年の", "코로나 이전 2019년 대비")} <b>${fmt(v / preV * 100, ".0f")}%</b>${tr("", " of the 2019 (pre-Covid) level", "", "")}</div>` : "";
    return `<div><div class="k"><i style="background:var(--${cls})"></i>${label}</div>`
      + `<div class="v">${n(v)}<small>${tr("人次", "", "人", "명")}</small></div>`
      + `<div class="yoy">${tr("比前一年", "vs previous year", "前年比", "전년 대비")} <b>${pct(v, before)}</b></div>${rec}</div>`;
  };
  const hero = `<section class="box"><h2>${tr(`${y} 年全年`, `Full year ${y}`, `${y}年（通年）`, `${y}년(연간)`)}</h2><div class="duo">`
    + one(tr("來台旅客", "Visitors to Taiwan", "訪台客", "대만 방문객"), "in", ti, pi, pre && pre[0])
    + one(tr("國人出國", "Outbound trips by Taiwanese", "台湾人の出国", "대만인 출국자"), "out", to, po, pre && pre[1]) + "</div>"
    + `<p class="note">${tr("觀光署每年公布一次全年統計。", "Published once a year by the Tourism Administration.", "交通部観光署が年1回、通年の統計を発表します。", "교통부 관광서가 1년에 한 번 연간 통계를 발표합니다.")}</p></section>`;

  let latest = "", airBox = "", barsBox = "", ytdBox = "";
  const months = Object.keys(seg).filter((p) => p.length === 7).sort();
  if (months.length) {
    const last = months[months.length - 1];
    const ly = parseInt(last.slice(0, 4), 10), lm = parseInt(last.slice(5), 10);
    const items = [[tr("國際", "International", "国際線", "국제선"), "intl", "pax_intl"], [tr("兩岸", "Mainland China", "中国大陸線", "중국 본토 노선"), "cross", "pax_cross"],
      [tr("國內", "Domestic", "国内線", "국내선"), "dom", "pax_dom"]];
    const keys = ["pax", ...items.map((x) => x[2])];
    const block = (x, prev, vs) => {
      const d = sgn(x.pax, prev && prev.pax);
      const split = '<dl class="split">' + items.map(([k, c, f]) =>
        `<div><dt><i style="background:var(--${c})"></i>${k}</dt><dd>${wan(x[f])}`
        + `${prev ? "<small>" + sgn(x[f], prev[f]) + "</small>" : ""}</dd></div>`).join("") + "</dl>";
      return `<div class="big">${n(x.pax)}<small>${tr("人次", "", "人", "명")}</small></div>`
        + `<div class="yoy">${vs} ${d || tr("（去年資料尚未收錄）", "(no data for last year yet)", "（前年のデータは未収録）", "(전년 데이터는 아직 없음)")}</div>${split}`;
    };
    const prevMonth = (p) => seg[`${parseInt(p.slice(0, 4), 10) - 1}-${p.slice(5)}`];
    let pickM = months.filter((p) => prevMonth(p));
    if (!pickM.length) pickM = [last];
    const panes = pickM.map((p) => `<div data-mpane="${p}"${p === last ? "" : " hidden"}>${block(seg[p], prevMonth(p), tr("比去年同月", "vs same month last year", "前年同月比", "전년 동월 대비"))}</div>`).join("");
    const opts = pickM.slice().reverse().map((p) => `<option value="${p}"${p === last ? " selected" : ""}>${ymFull(p)}</option>`).join("");
    latest = `<section class="box"><h2><select id="mpick" aria-label="${tr("月份", "Month", "月", "월")}">${opts}</select>`
      + `${tr("・全台機場旅客", " · airport passengers in Taiwan", "・台湾の空港の旅客数", " · 대만 공항 여객 수")}</h2>${panes}`
      + `<p class="note">${tr("含入境、出境及過境旅客；民航局每月公布。", "Arrivals, departures and transit; published monthly by the Civil Aeronautics Administration.", "到着・出発・乗り継ぎの旅客を含む。民用航空局が毎月発表。", "도착·출발·환승 여객 포함. 교통부 민용항공국이 매월 발표.")}</p></section>`;
    const ym = []; for (let i = 1; i <= lm; i++) ym.push(mk(ly, i));
    let ytd = null;
    if (ym.every((k) => k in seg)) { ytd = {}; for (const k of keys) ytd[k] = ym.reduce((s, x) => s + seg[x][k], 0); }
    if (ytd) {
      ytdBox = `<section class="box"><h2>${tr(`${ly} 年 1～${lm} 月累計・全台機場旅客`, `Year to date (Jan–${MON[lm - 1]} ${ly}): airport passengers`, `${ly}年1～${lm}月の累計・台湾の空港の旅客数`, `${ly}년 1~${lm}월 누계 · 대만 공항 여객 수`)}</h2>`
        + block(ytd, ytdPrev(seg, ly - 1, lm, keys), tr("比去年同期", "vs same period last year", "前年同期比", "전년 동기 대비"))
        + `<p class="note">${tr("今年到最新月份的合計。", "Total from January to the latest month.", "1月から最新月までの合計。", "1월부터 최신 월까지의 합계.")}</p></section>`;
    }
    airBox = `<section class="box"><h2>${tr(`各機場旅客（${ly} 年 ${lm} 月）`, `Passengers by airport (${MON[lm - 1]} ${ly})`, `空港別の旅客数（${ly}年${lm}月）`, `공항별 여객 수(${ly}년 ${lm}월)`)}</h2>`
      + `<p class="note" style="margin:0 0 6px">${tr("右邊是比去年同月", "Right: change vs. the same month last year", "右側は前年同月比", "오른쪽은 전년 동월 대비")}</p>`
      + `<ul class="hbars in">${airportList(airports, last)}</ul></section>`;
    const recent = months.slice(-24);
    barsBox = `<section class="box"><h2>${tr("每月機場旅客", "Airport passengers per month", "空港の月別旅客数", "공항 월별 여객 수")}</h2>`
      + `<p class="legend"><i class="sq" style="background:var(--intl)"></i>${tr("國際", "International", "国際線", "국제선")}`
      + `<i class="sq" style="background:var(--cross)"></i>${tr("兩岸", "Mainland China", "中国大陸線", "중국 본토 노선")}<i class="sq" style="background:var(--dom)"></i>${tr("國內", "Domestic", "国内線", "국내선")}</p>`
      + `<p class="tip">${tr("滑過或點長條看當月數字", "Hover or tap a bar to see that month", "棒にカーソルを合わせるかタップすると、その月の数値を表示", "막대에 마우스를 올리거나 탭하면 해당 월의 수치를 볼 수 있습니다")}</p>`
      + `<svg class="chart bd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr("每月機場旅客人次", "Airport passengers per month", "空港の月別旅客数", "공항 월별 여객 수")}">${paxBars(seg, recent)}</svg></section>`;
  }

  const yrs = [...totals.keys()].sort((a, b) => a - b).filter((yy) => yy >= 1990 && yy <= y);
  const T = (yy) => totals.get(yy);
  let tips = yrs.map((yy) => tr(`${yy} 年：來台 ${n(T(yy)[0])}、出國 ${n(T(yy)[1])}`, `${yy}: ${n(T(yy)[0])} visitors, ${n(T(yy)[1])} trips abroad`, `${yy}年：訪台 ${n(T(yy)[0])}、出国 ${n(T(yy)[1])}`, `${yy}년: 방문 ${n(T(yy)[0])}, 출국 ${n(T(yy)[1])}`));
  const labels = yrs.map((yy, i) => [i, String(yy), yy]).filter(([i, , yy]) => (yy % 10 === 0 && yy < yrs[yrs.length - 1] - 4) || i === yrs.length - 1).map(([i, t]) => [i, t]);
  const trend = bbBox(
    tr(`歷年來台與出國人次（${yrs[0]}～${y}）`, `Visitors and trips abroad, ${yrs[0]}–${y}`, `訪台客数と出国者数の推移（${yrs[0]}～${y}年）`, `대만 방문객과 출국자 추이(${yrs[0]}~${y}년)`),
    `<p class="legend"><span class="k b"></span>${tr("來台旅客", "Visitors to Taiwan", "訪台客", "대만 방문객")}<span class="k d"></span>${tr("國人出國", "Outbound trips", "台湾人の出国", "대만인 출국자")}</p>`,
    linesChart(yrs.length, [["b", yrs.map((yy) => T(yy)[0])], ["d", yrs.map((yy) => T(yy)[1])]], labels, tips, true),
    tr("歷年來台旅客與國人出國人次折線圖", "Visitors to Taiwan and trips abroad by year", "訪台客数と台湾人の出国者数の推移の折れ線グラフ", "대만 방문객과 대만인 출국자 연도별 꺾은선 그래프"),
    tr("滑過或點圖看每年數字", "Hover or tap the chart to see each year", "グラフにカーソルを合わせるかタップすると、各年の数値を表示", "그래프에 마우스를 올리거나 탭하면 연도별 수치를 볼 수 있습니다")).replaceAll(" 萬<", "萬<");

  const EN_FIX = { China: "Mainland China", Korea: "South Korea" };
  const names = new Map();
  for (const d of [inbound, outbound]) for (const [, ps] of d) for (const p of ps.keys()) {
    const [zh, en] = splitName(p);
    names.set(p, S.EN ? EN_FIX[en] ?? en : S.JA ? Fja.PLACES[zh] ?? zh : S.KO ? Fko.PLACES[zh] ?? zh : zh);
  }
  for (const k in PURPOSE_EN) names.set(k, S.EN ? PURPOSE_EN[k] : S.JA ? Fja.PURPOSE[k] ?? k : S.KO ? Fko.PURPOSE[k] ?? k : k);
  for (const k in PORT) { const [zh, en] = PORT[k]; names.set(k, S.EN ? en : S.JA ? Fja.PORT[k] ?? zh : S.KO ? Fko.PORT[k] ?? zh : zh); }

  const only = (d) => { const o = new Map(); for (const [yy, ps] of d) o.set(yy, new Map([...ps].filter(([p]) => countable(p)))); return o; };
  const ib = only(inbound), ob = only(outbound);
  const years = [...ib.keys()].filter((yy) => ob.has(yy)).sort((a, b) => b - a);
  const pick = `<div class="yearpick"><label for="ypick">${tr("看哪一年：", "Year:", "年を選択：", "연도:")}</label><select id="ypick">`
    + years.map((yy) => `<option value="${yy}"${yy === y ? " selected" : ""}>${yy}</option>`).join("")
    + `</select><span>${tr("下面四張圖跟著換；右邊是比前一年", "Applies to the four charts below. Right column: change vs. the previous year.", "下の4つのグラフが切り替わります。右側は前年比", "아래 4개 그래프가 바뀝니다. 오른쪽은 전년 대비")}</span></div>`;
  const hbox = (title, key, d, cls, limit, note = "") =>
    `<section class="box"><h2>${title}${tr("（", " (", "（", " (")}<span class="j-year">${y}</span>${tr("）", ")", "）", ")")}</h2>`
    + `<ul class="hbars ${cls}" data-set="${key}" data-n="${limit}">${barsHtml(d.get(y) || new Map(), d.get(y - 1), names, limit)}</ul>`
    + (note ? `<p class="note">${note}</p>` : "") + "</section>";
  const blocks = [
    hbox(tr("來台旅客來源", "Visitor origins", "訪台客の居住国・地域", "방문객 거주 국가·지역"), "in", ib, "in", 15, tr("依旅客居住地。", "By country of residence.", "旅客の居住地別。", "방문객 거주지별.")),
    hbox(tr("出國目的地", "Destinations abroad", "台湾からの渡航先", "대만인 출국 목적지"), "out", ob, "out", 15, tr("依出國後第一站抵達的地方。", "By first destination after leaving Taiwan.", "出国後に最初に到着した国・地域別。", "출국 후 처음 도착한 국가·지역별.")),
    hbox(tr("來台目的", "Purpose of visit", "訪台目的", "방문 목적"), "purpose", purpose, "in", 8),
    hbox(tr("入境地點", "Ports of entry", "入国地点", "입국 지점"), "port", port, "in", 6),
  ];
  const top = [...(ib.get(y) || new Map())].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const ys = []; for (let yy = y - 10; yy <= y; yy++) if (ib.has(yy)) ys.push(yy);
  const series = top.map(([p], i) => [`c${i}`, ys.map((yy) => ib.get(yy).get(p) ?? null)]);
  tips = ys.map((yy) => tr(`${yy} 年：`, `${yy}: `, `${yy}年：`, `${yy}년: `) + top.map(([p]) => `${names.get(p)} ${n(ib.get(yy).get(p) ?? 0)}`).join(tr("、", ", ", "、", ", ")));
  const style = TOP5.map((c, i) => `.bd .line.c${i} { stroke:${c}; }`).join("");
  const legend = '<p class="legend">' + top.map(([p], i) => `<span class="sw" style="border-color:${TOP5[i]}"></span>${names.get(p)}`).join("") + "</p>";
  blocks.push(bbBox(tr(`前五大來源地：近 ${ys.length} 年`, `Top five source markets, last ${ys.length} years`, `訪台客の上位5か国・地域：直近${ys.length}年`, `대만 방문객 상위 5개 국가·지역: 최근 ${ys.length}년`), legend,
    linesChart(ys.length, series, ys.map((yy, i) => [i, String(yy)]).filter(([i]) => i % 2 === 0 || i === ys.length - 1), tips, true),
    tr("前五大來台旅客來源地歷年人次", "Visitors from the top five markets by year", "訪台客の上位5か国・地域の推移", "대만 방문객 상위 5개 국가·지역 추이"),
    tr("滑過或點圖看每年數字", "Hover or tap the chart to see each year", "グラフにカーソルを合わせるかタップすると、各年の数値を表示", "그래프에 마우스를 올리거나 탭하면 연도별 수치를 볼 수 있습니다")));

  const yearsAll = [...ib.keys()].filter((yy) => ob.has(yy)).sort((a, b) => a - b);
  const iso = new Map(), dot = new Map();
  for (const yy of yearsAll) for (const p of [...ib.get(yy).keys(), ...ob.get(yy).keys()]) {
    const zh = splitName(p)[0];
    if (zh in PLACE_ISO) iso.set(p, PLACE_ISO[zh]);
    if (zh in SMALL_XY) dot.set(p, SMALL_XY[zh]);
  }
  const bins = [tr("100 萬以上", "1M+", "100万以上", "100만 이상"), tr("30～100 萬", "300k–1M", "30～100万", "30만~100만"), tr("10～30 萬", "100k–300k", "10～30万", "10만~30만"),
    tr("3～10 萬", "30k–100k", "3～10万", "3만~10만"), tr("1～3 萬", "10k–30k", "1～3万", "1만~3만"), tr("1 萬以下", "under 10k", "1万未満", "1만 미만")];
  const palIn = ["#1f3f66", "#2f5b8f", "#4e79a7", "#7fa3c8", "#aec7e0", "#d6e3f0"];
  const tmap = `<section class="box" id="tmap"><h2>${tr("世界地圖：來台旅客來源與出國目的地", "World map: visitor origins and destinations abroad", "世界地図：訪台客の居住国と台湾からの渡航先", "세계 지도: 대만 방문객 거주국과 대만인 출국 목적지")}</h2>`
    + segButtons('data-tmdir aria-label="' + tr("方向", "Direction", "方向", "방향") + '"', [["in", tr("來台旅客來源", "Visitor origins", "訪台客の居住国", "방문객 거주국")], ["out", tr("出國目的地", "Destinations abroad", "台湾からの渡航先", "출국 목적지")]], "in")
    + segButtons('data-wmview aria-label="' + tr("地圖範圍", "Map view", "地図の範囲", "지도 범위") + '"', [["asia", tr("亞洲", "Asia", "アジア", "아시아")], ["world", tr("全球", "World", "世界", "세계")]], "asia")
    + worldSvg(world, "tm-map", tr("各國旅客人數世界地圖", "World map of travellers by country", "国別旅客数の世界地図", "국가별 여행객 수 세계 지도"), "", '<div class="tm-year" id="tm-year"></div>')
    + `<div class="play"><button type="button" id="tm-play">${tr("▶ 播放", "▶ Play", "▶ 再生", "▶ 재생")}</button>`
    + `<input type="range" id="tm-slider" min="${yearsAll[0]}" max="${yearsAll[yearsAll.length - 1]}" step="1" value="${y}" aria-label="${tr("年份", "Year", "年", "연도")}"></div>`
    + '<div class="wmleg"><span>' + tr("人次：", "Travellers:", "人数：", "인원:") + "</span>"
    + bins.map((t, i) => `<span><i class="tm-sw" data-i="${i}" style="background:${palIn[i]}"></i>${t}</span>`).join("") + "</div>"
    + '<div class="wminfo" id="tm-info" aria-live="polite"></div>'
    + `<p class="note">${tr("觀光署每年統計：來台依居住地，出國依第一站抵達地。灰色是沒有單獨統計的國家；香港、澳門等小地方畫成圓點。", "Tourism Administration yearly figures: visitors by country of residence, trips abroad by first destination. Grey countries are not counted separately; small places such as Hong Kong and Macau are shown as dots.", "交通部観光署の年間統計：訪台客は居住地別、出国者は最初の到着地別。灰色は個別に集計されていない国です。香港・マカオなど小さな地域は円で表示しています。", "교통부 관광서 연간 통계: 방문객은 거주지별, 출국자는 첫 도착지별. 회색은 따로 집계되지 않은 나라입니다. 홍콩·마카오처럼 작은 지역은 원으로 표시했습니다.")}</p></section>`;

  const tot = new Map(yearsAll.filter((yy) => totals.has(yy)).map((yy) => [yy, totals.get(yy)]));
  const json = "{" + `"names":${pj(names)},"in":${pj(ib)},"out":${pj(ob)},"purpose":${pj(purpose)},"port":${pj(port)},"iso":${pj(iso)},`
    + `"dot":{${[...dot].map(([k, v]) => j(k) + ":" + v).join(",")}},"years":${j(yearsAll)},"tot":${pj(tot)}}`;
  const top3 = S.EN || S.KO ? top.slice(0, 3).map(([p]) => names.get(p)).join(", ") : top.slice(0, 3).map(([p]) => names.get(p)).join("、");
  let title, desc, foot;
  if (S.EN) {
    title = `Taiwan Tourism and Travellers ${y}: ${fmt(ti / 1e6, ".2f")}M Visitors, ${fmt(to / 1e6, ".2f")}M Trips Abroad | Taiwan Data`;
    desc = `Taiwan welcomed ${n(ti)} visitors in ${y} (${pct(ti, pi)}) and Taiwanese made ${n(to)} trips abroad (${pct(to, po)}). `
      + `Top markets: ${top3}. Visitors by country, purpose and port of entry, destinations of Taiwanese travellers, and trends since ${yrs[0]}.`;
    foot = "<div>Sources: Tourism Administration, Ministry of Transportation and Communications, tourism statistics open data (yearly); "
      + "monthly airport passengers from the Civil Aeronautics Administration. Checked daily.</div>\n"
      + "    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = `台湾の旅客数：${y}年の訪台客 ${fmt(ti / 1e4, ",.0f")}万人、台湾人の出国 ${fmt(to / 1e4, ",.0f")}万人｜Taiwan Data`;
    desc = `交通部観光署の最新統計：${y}年の訪台客は ${n(ti)}人（${pct(ti, pi)}）、台湾人の出国者は ${n(to)}人（${pct(to, po)}）。`
      + `空港別の旅客数、主な居住国・地域（${top3}）、訪台目的、入国地点、台湾からの渡航先、${yrs[0]}年以降の推移。`;
    foot = "<div>出典：交通部観光署 観光統計オープンデータ（年次）、空港の月別旅客数は交通部民用航空局。毎日確認しています。</div>\n"
      + `    <div>${Cja.FOOT}</div>`;
  } else if (S.KO) {
    title = `대만 여객 수: ${y}년 대만 방문객 ${fmt(ti / 1e4, ",.0f")}만 명, 대만인 출국 ${fmt(to / 1e4, ",.0f")}만 명 | Taiwan Data`;
    desc = `교통부 관광서 최신 통계: ${y}년 대만 방문객은 ${n(ti)}명(${pct(ti, pi)}), 대만인 출국자는 ${n(to)}명(${pct(to, po)}). `
      + `공항별 여객 수, 주요 거주 국가·지역(${top3}), 방문 목적, 입국 지점, 대만인 출국 목적지, ${yrs[0]}년 이후 추이.`;
    foot = "<div>출처: 교통부 관광서 관광통계 공공데이터(연간), 공항 월별 여객 수는 교통부 민용항공국. 매일 확인합니다.</div>\n"
      + `    <div>${Cko.FOOT}</div>`;
  } else {
    title = `台灣旅客人次：${y} 年來台 ${fmt(ti / 1e4, ",.0f")} 萬人次、出國 ${fmt(to / 1e4, ",.0f")} 萬人次｜Taiwan Data 台灣數據`;
    desc = `觀光署最新統計：${y} 年來台旅客 ${n(ti)} 人次（${pct(ti, pi)}），國人出國 ${n(to)} 人次（${pct(to, po)}）。`
      + `各機場旅客、主要來源地${top3}；來台目的、入境港口、國人出國目的地與 ${yrs[0]} 年以來趨勢。`;
    foot = "<div>資料來源：交通部觀光署觀光統計開放資料（每年）；每月機場旅客來自交通部民用航空局。每天檢查一次。</div>\n"
      + "    <div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>";
  }
  const wrap = `<div class="wrap">
  <div class="top">${latest}${ytdBox}</div>
  ${tmap}
  <div class="grid">${hero}${airBox}${barsBox}${trend}${blocks[blocks.length - 1]}</div>
  ${pick}
  <div class="grid">${blocks.slice(0, -1).join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url: `${SITE}/${PREFIX[S.LANG]}tourism/`, style, wrap, json };
}
