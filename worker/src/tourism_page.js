// 旅客頁 2026-12 改版（照 Shane 12/8 的版面）：上面 6 張數字卡、歷年來台與出國、各國人次淨額、
// 旅客地圖與主要客源趨勢、來台客源與出國目的地排行（依機場）、各機場入出境人次。
// 顏色用網站自己的：白底、來台用旅客橘、出國用灰、漲綠跌紅；機場用房市頁的青綠／黃（沒有藍橘、沒有紫）。
// 觀光署每月的「來台旅客／國人出國」只在有防爬蟲保護的網站，雲端抓不到：每月數字用民航局機場旅客，其他都是觀光署全年資料。
import { fmt, readCSV } from "./py.js";
import { S } from "./charts.js";
import { tr, n, setLang, PREFIX, MON } from "./flights_page.js";
import { EN_FIX as EN_FIX0, ZH_FIX, ja as Fja, ko as Fko } from "./consts_fl.json";
import ASIA from "./asia_land.json";
import { ja as Cja, ko as Cko } from "./consts.json";

export { setLang };
const SITE = "https://taiwandata.info";
const MINUS = "−";

// ---------- 資料 ----------
function byYear(text) {
  const out = new Map();
  for (const r of readCSV(text)) {
    const y = parseInt(r.year, 10);
    if (!out.has(y)) out.set(y, new Map());
    out.get(y).set(r.place, parseInt(r.count, 10));
  }
  return out;
}
function portsOf(text) {  // 年 → 地方 → 港口 → 人次
  const out = new Map();
  if (!text) return out;
  for (const r of readCSV(text)) {
    const y = parseInt(r.year, 10);
    if (!out.has(y)) out.set(y, new Map());
    const m = out.get(y);
    if (!m.has(r.place)) m.set(r.place, new Map());
    m.get(r.place).set(r.port, parseInt(r.count, 10));
  }
  return out;
}
export function load(files) {
  const totals = new Map();
  for (const r of readCSV(files["totals.csv"])) totals.set(parseInt(r.year, 10), [parseInt(r.inbound || "0", 10), parseInt(r.outbound || "0", 10)]);
  return { inbound: byYear(files["inbound.csv"]), outbound: byYear(files["outbound.csv"]), totals,
    inPorts: portsOf(files["ports.csv"]), outPorts: portsOf(files["outports.csv"]) };
}

// ---------- 名稱、數字 ----------
const EN_FIX = { China: "Mainland China", Korea: "South Korea" };
function splitName(s) {
  const m = /[A-Za-z]/.exec(s);
  if (!m) return [s, s];
  const en = s.slice(m.index).trim(), zh = s.slice(0, m.index).trim().split(/\s+/).pop();
  return [ZH_FIX[zh] ?? zh, EN_FIX0[en] ?? en];
}
const zhOf = (p) => splitName(p)[0];
function nameOf(p) {
  const [zh, en] = splitName(p);
  return S.EN ? EN_FIX[en] ?? en : S.JA ? Fja.PLACES[zh] ?? zh : S.KO ? Fko.PLACES[zh] ?? zh : zh;
}
const MAP_EN = { "港澳": "HK & Macau", "中國大陸": "China", "韓國": "Korea" };
const mapName = (zh) => (S.EN ? MAP_EN[zh] ?? zhName(zh) : zhName(zh));
const zhName = (zh) => (S.EN ? EN_NAMES[zh] ?? zh : S.JA ? Fja.PLACES[zh] ?? zh : S.KO ? Fko.PLACES[zh] ?? zh : zh);
const EN_NAMES = { "日本": "Japan", "中國大陸": "Mainland China", "韓國": "South Korea", "港澳": "Hong Kong & Macau", "越南": "Vietnam", "泰國": "Thailand",
  "新加坡": "Singapore", "澳洲": "Australia", "菲律賓": "Philippines", "美國": "USA", "印尼": "Indonesia", "馬來西亞": "Malaysia" };
const countable = (p) => !["合計", "小計", "總計", "未列明", "其他"].some((k) => p.includes(k));
const unit = () => tr("萬人次", "million", "万人", "만 명");
const wanS = (x) => tr(" 萬", "M", "万", "만");
// 數字卡的大數字：中日韓用「萬」、英文用百萬
const bigN = (x) => (S.EN ? fmt(x / 1e6, ".2f") : fmt(x / 1e4, ",.1f")).replace("-", MINUS);
// 表格裡的短數字：148.3 萬／1.48M
const short = (x) => (S.EN ? fmt(x / 1e6, ".2f") : fmt(x / 1e4, ",.1f")).replace("-", MINUS) + wanS();
const signed = (x) => (x > 0 ? "+" : x < 0 ? MINUS : "") + n(Math.abs(x));
function chg(now, before, label) {
  if (!before) return "";
  const d = (now - before) / before * 100;
  const c = d > 0 ? "up" : d < 0 ? "down" : "";
  return `<b class="${c}">${d > 0 ? "▲" : d < 0 ? "▼" : "▶"} ${fmt(Math.abs(d), ".1f")}%</b> ${label}`;
}
function ymFull(p) {
  const y = parseInt(p.slice(0, 4), 10), m = parseInt(p.slice(5), 10);
  return S.EN ? `${MON[m - 1]} ${y}` : S.JA ? `${y}年${m}月` : S.KO ? `${y}년 ${m}월` : `${y} 年 ${m} 月`;
}
const ytdLabel = (y, m) => (m === 1 ? ymFull(`${y}-01`) : tr(`${y} 年 1～${m} 月`, `Jan–${MON[m - 1]} ${y}`, `${y}年1～${m}月`, `${y}년 1~${m}월`));
const yearLabel = (y) => tr(`${y} 年全年`, `Full year ${y}`, `${y}年（通年）`, `${y}년 연간`);
const monLabel = (m) => tr(`${m} 月`, MON[m - 1], `${m}月`, `${m}월`);
const mk = (y, i) => `${y}-${String(i).padStart(2, "0")}`;

// ---------- 小線圖（拉伸到卡片寬度，線寬固定） ----------
function spark(a, b) {
  const all = [...a, ...(b || [])].filter((v) => v != null);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi === lo) { hi += 1; lo -= 1; }
  const cnt = Math.max(a.length, b ? b.length : 0);
  const X = (i) => 2 + i * 96 / Math.max(1, cnt - 1), Y = (v) => 27 - (v - lo) / (hi - lo) * 24;
  const path = (s) => s.map((v, i) => (v == null ? "" : `${i && s[i - 1] != null ? "L" : "M"}${X(i).toFixed(2)} ${Y(v).toFixed(2)}`)).join("");
  let h = b ? `<path class="sb" d="${path(b)}"/>` : "";
  h += `<path class="sa" d="${path(a)}"/>`;
  let li = a.length - 1; while (li > 0 && a[li] == null) li--;
  h += `<path class="sd" d="M${X(li).toFixed(2)} ${Y(a[li]).toFixed(2)}h0"/>`;
  return `<svg class="tv-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${h}</svg>`;
}
function card(lab, per, val, yoy, sub, sp, sx, lg = "") {
  return `<div class="tv-card"><div class="tv-top"><span class="lab">${lab}</span><span class="per">${per}</span></div>`
    + `<div class="tv-big"><b>${val}</b><i>${unit()}</i></div><div class="tv-yoy">${yoy}</div><div class="tv-sub">${sub}</div>${sp}`
    + `<div class="tv-sx"><span>${sx[0]}</span>${lg}<span>${sx[1]}</span></div></div>`;
}

// ---------- 折線圖（三種寬度各畫一張，CSS 依欄寬顯示其中一張，字才不會太小或太大） ----------
const VAR = { w: { W: 1200, H: 300, fs: 13 }, m: { W: 760, H: 280, fs: 13 }, n: { W: 360, H: 250, fs: 12 } };
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}
function steps(max) {
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  for (const s of [p / 4, p / 2, p, 2 * p, 2.5 * p, 5 * p]) if (max / s <= 5 && max / s >= 2) return s;
  return max / 4;
}
// xs：年份；series：[{ cls, vals, end }]；end 有字就把名字寫在線的右端
// bars：{ cls, vals } 每年一根長條畫在線的後面（2026-12-09 Shane：歷年來台與出國加「出國 − 來台」長條）；有長條時每年佔一格，線點在格子中間
function lineChart(kind, xs, series, { band, endLabels, aria, scale, bars }) {
  const { W, H, fs } = VAR[kind];
  // 右邊留給線尾的名字：照最長的名字算（中日韓字一個字寬約等於字級，英文約一半）
  const tw = (t) => [...t].reduce((a, ch) => a + (ch.charCodeAt(0) >= 0x2e80 ? fs : fs * 0.58), 0);
  const L = kind === "n" ? 34 : 44, Rm = endLabels ? 12 + Math.max(...series.map((s) => (s.end ? tw(s.end) : 0))) : 14, T = 34, B = 26;
  const all = [...series, ...(bars ? [bars] : [])].flatMap((s) => s.vals.filter((v) => v != null));
  const max = niceMax(Math.max(...all) / scale) * scale;
  const st = steps(max / scale) * scale;
  const min = Math.min(0, Math.floor(Math.min(...all) / st) * st);  // 長條有負的才往下延伸
  const x0 = xs[0], x1 = xs[xs.length - 1];
  const slot = bars ? (W - L - Rm) / (x1 - x0 + 1) : 0;  // 有長條：每年一格
  const X = bars ? (x) => L + (x - x0 + 0.5) * slot : (x) => L + (x - x0) * (W - L - Rm) / (x1 - x0);
  const Y = (v) => T + (max - v) / (max - min) * (H - T - B);
  let h = "";
  if (band && band[0] >= x0) {
    const bx0 = X(band[0]) - slot / 2, bx1 = X(band[1]) + slot / 2;
    h += `<rect class="band" x="${bx0.toFixed(1)}" y="${T}" width="${(bx1 - bx0).toFixed(1)}" height="${H - T - B}"/>`
      + `<text class="bl" x="${((bx0 + bx1) / 2).toFixed(1)}" y="${T + fs + 2}" text-anchor="middle">${tr("疫情期間", "Covid", "コロナ禍", "코로나 기간")}</text>`;
  }
  for (let v = min; v <= max + 1e-9; v += st) {
    const y = Y(v).toFixed(1);
    h += `<line class="g" x1="${L}" x2="${W - Rm}" y1="${y}" y2="${y}"/><text x="${L - 6}" y="${(+y + 4).toFixed(1)}" text-anchor="end">${fmt(v / scale, st / scale < 1 ? ",.1f" : ",.0f")}</text>`;
  }
  h += `<text x="0" y="${T - 16}" class="un">${tr("萬人次", "million", "万人", "만 명")}</text>`;
  // x 軸：字至少隔 48 像素，最後一年一定標；有長條時優先選能整除年數的間隔（2000～2025 → 每 5 年），最後兩個年份才不會擠在一起
  const span = x1 - x0, per = bars ? slot : (W - L - Rm) / span;
  const gaps = [1, 2, 5, 10].filter((s) => per * s >= 48);
  const gap = Math.max(1, (bars && gaps.find((s) => span % s === 0)) || gaps[0] || 10);
  const ticks = xs.filter((x) => (x - x0) % gap === 0 || x === x1);
  if (ticks.length > 1 && (x1 - ticks[ticks.length - 2]) * per < 40) ticks.splice(ticks.length - 2, 1);
  for (const x of ticks) h += `<text x="${X(x).toFixed(1)}" y="${H - 6}" text-anchor="middle">${x}</text>`;
  if (bars) {
    const bw = Math.max(2, slot * 0.62), y0 = Y(0);
    h += `<g class="bar ${bars.cls}">` + bars.vals.map((v, i) => {
      if (v == null || !v) return "";
      const yv = Y(v);
      return `<rect x="${(X(xs[i]) - bw / 2).toFixed(1)}" y="${Math.min(yv, y0).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.abs(y0 - yv).toFixed(1)}"/>`;
    }).join("") + "</g>";
  }
  const ends = [];
  for (const s of series) {
    const d = s.vals.map((v, i) => (v == null ? "" : `${i && s.vals[i - 1] != null ? "L" : "M"}${X(xs[i]).toFixed(1)} ${Y(v).toFixed(1)}`)).join("");
    h += `<path class="ln ${s.cls}" d="${d}"/>`;
    const li = s.vals.length - 1;
    if (s.end) ends.push({ y: Y(s.vals[li]), t: s.end, cls: s.cls });
  }
  if (ends.length) {
    ends.sort((a, b) => a.y - b.y);
    const gapY = fs + 3;
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < gapY) ends[i].y = ends[i - 1].y + gapY;
    const yb = H - B - 2;
    for (let j = ends.length - 1; j >= 0; j--) { const lim = j === ends.length - 1 ? yb : ends[j + 1].y - gapY; if (ends[j].y > lim) ends[j].y = lim; }
    for (const e of ends) h += `<text class="el ${e.cls}" x="${W - Rm + 6}" y="${(e.y + 4).toFixed(1)}">${e.t}</text>`;
  }
  return `<svg class="tv-chart v-${kind}" viewBox="0 0 ${W} ${H}" style="font-size:${fs}px" role="img" aria-label="${aria}">${h}</svg>`;
}
const charts = (xs, series, opt) => `<div class="tv-cq">${["w", "m", "n"].map((k) => lineChart(k, xs, series, opt)).join("")}</div>`;

// ---------- 地圖（亞洲，圓點面積代表人次） ----------
const POS = { "日本": [36.0, 138.0, "b"], "韓國": [36.4, 127.9, "t"], "港澳": [22.3, 114.2, "b"], "中國大陸": [31.0, 112.0, "t"], "菲律賓": [12.9, 121.8, "r"],
  "越南": [16.0, 107.6, "r"], "泰國": [15.3, 101.0, "l"], "新加坡": [1.35, 103.8, "r"], "馬來西亞": [4.0, 101.6, "t"] };
const MX = (lon) => ((lon - ASIA.lon0) % 360) * ASIA.k * ASIA.s, MY = (lat) => (ASIA.lat0 - lat) * ASIA.s;
function mapSvg(kind, vals, top, cls, vmax, aria) {
  const [x0, y0, vw, vh] = ASIA.vb, px = kind === "w" ? 560 : 340, k = px / vw, fs = (kind === "w" ? 12.5 : 11.5) / k;
  let h = `<use href="#tv-land"/><path class="tw" d="${ASIA.tw}"/>`;
  const names = Object.keys(vals).filter((z) => POS[z]).sort((a, b) => vals[b] - vals[a]);
  for (const z of names) {
    const [lat, lon, side] = POS[z], cx = MX(lon), cy = MY(lat), r = Math.max(2.4 / k, (kind === "w" ? 34 : 24) / k * Math.sqrt(vals[z] / vmax));
    h += `<circle class="${cls}" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r.toFixed(2)}" stroke-width="${(1 / k).toFixed(3)}"/>`;
    const t = mapName(z) + (top.includes(z) ? " " + short(vals[z]) : "");
    const tx = side === "r" ? cx + r + 3 / k : side === "l" ? cx - r - 3 / k : cx, ty = side === "t" ? cy - r - 4 / k : side === "b" ? cy + r + fs * 1.05 : cy + fs * 0.35;
    h += `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="${side === "r" ? "start" : side === "l" ? "end" : "middle"}" font-size="${fs.toFixed(2)}"`
      + `${top.includes(z) ? ' font-weight="700"' : ""} stroke-width="${(3 / k).toFixed(3)}">${t}</text>`;
  }
  return `<svg class="tv-map v-${kind}" viewBox="${x0} ${y0} ${vw} ${vh}" role="img" aria-label="${aria}">${h}</svg>`;
}

// ---------- 機場 ----------
const PORTS = [["飛機桃園", "p1"], ["飛機松山", "p2"], ["飛機高雄", "p3"], ["飛機臺中", "p4"], ["飛機其他", "p5"], ["輪船小計", "p6"]];
const portName = (k) => ({
  "飛機桃園": tr("桃園", "Taoyuan", "桃園", "타오위안"), "飛機松山": tr("松山", "Songshan", "松山", "쑹산"), "飛機高雄": tr("高雄", "Kaohsiung", "高雄", "가오슝"),
  "飛機臺中": tr("台中", "Taichung", "台中", "타이중"), "飛機其他": tr("其他機場", "Other airports", "その他の空港", "기타 공항"), "輪船小計": tr("海運", "By sea", "船舶", "해운"),
})[k];

// 回傳 { title, desc, url, wrap, json }；fl 是 flights_page.load() 的結果（用 seg：民航局每月機場旅客）
export function page({ inbound, outbound, totals, inPorts, outPorts }, { seg }) {
  let y = -Infinity;
  for (const [yy, [i, o]] of totals) if (i && o && yy > y) y = yy;
  const T = (yy) => totals.get(yy) || [0, 0];
  const [ti, to] = T(y), [pi, po] = T(y - 1), pre = T(2019);

  // ---- 1. 頁首＋數字卡 ----
  const months = Object.keys(seg).filter((p) => p.length === 7).sort();
  const last = months[months.length - 1];
  const prevM = (p) => seg[`${parseInt(p.slice(0, 4), 10) - 1}-${p.slice(5)}`];
  let pick = months.filter((p) => prevM(p));
  if (!pick.length && last) pick = [last];
  const X = (o) => (o ? o.pax_intl + o.pax_cross : null);
  const ytdOf = (yy, m, f) => {  // 1～m 月合計；去年少了某幾個月時，用全年減掉後面幾個月
    const mm = []; for (let i = 1; i <= m; i++) mm.push(mk(yy, i));
    if (mm.every((k) => k in seg)) return mm.reduce((s, k) => s + f(seg[k]), 0);
    const rest = []; for (let i = m + 1; i <= 12; i++) rest.push(mk(yy, i));
    if (String(yy) in seg && rest.every((k) => k in seg)) return f(seg[String(yy)]) - rest.reduce((s, k) => s + f(seg[k]), 0);
    return null;
  };
  const tot = (o) => o.pax;
  const vsM = tr("比去年同月", "y/y", "前年同月比", "전년 동월 대비");
  const vsY = tr("比去年同期", "y/y", "前年同期比", "전년 동기 대비");
  const vsA = tr("比前一年", `vs ${y - 1}`, "前年比", "전년 대비");
  const lgYTD = `<span class="lg"><span><i></i>${tr("今年", "this year", "今年", "올해")}</span><span><i class="g"></i>${tr("去年", "last year", "前年", "작년")}</span></span>`;
  const sep = tr("・", " · ", "・", " · ");
  const panes = pick.map((p) => {
    const yy = parseInt(p.slice(0, 4), 10), m = parseInt(p.slice(5), 10), o = seg[p], b = prevM(p);
    const l13 = (f) => { const a = []; for (let i = 0; i <= 12; i++) { const mm = m + i, k = mk(yy - 1 + Math.floor((mm - 1) / 12), ((mm - 1) % 12) + 1); a.push(seg[k] ? f(seg[k]) : null); } return a; };
    const yt = ytdOf(yy, m, X), yp = ytdOf(yy - 1, m, X);
    const mon = (yy2) => { const a = []; for (let i = 1; i <= m; i++) { const k = mk(yy2, i); a.push(seg[k] ? X(seg[k]) : null); } return a; };
    const per = ymFull(p), sx = [`${yy - 1}/${m}`, `${yy}/${m}`];
    const split = (a, c) => `<span>${tr("國際", "Intl.", "国際線", "국제선")} ${short(a)}</span><span>${tr("兩岸", "Mainland", "中国線", "양안")} ${short(c)}</span>`;
    const ytdSplit = (() => {
      const f1 = (o2) => o2.pax_intl, f2 = (o2) => o2.pax_cross;
      const a = ytdOf(yy, m, f1), c = ytdOf(yy, m, f2);
      return a != null && c != null ? split(a, c) : "";
    })();
    return `<div class="tv-m" data-m="${p}"${p === last ? "" : " hidden"}>`
      + card(tr("出入境旅客", "International passengers", "国際線旅客", "국제선 여객"), per, bigN(X(o)), chg(X(o), X(b), vsM), split(o.pax_intl, o.pax_cross), spark(l13(X)), sx)
      + card(tr("出入境旅客累計", "Intl. passengers, YTD", "国際線旅客の累計", "국제선 여객 누계"), ytdLabel(yy, m), yt == null ? "—" : bigN(yt), yt != null && yp ? chg(yt, yp, vsY) : "", ytdSplit,
        spark(mon(yy), mon(yy - 1)), [monLabel(1), monLabel(m)], lgYTD)
      + card(tr("全台機場旅客", "All airport passengers", "空港旅客（全体）", "전체 공항 여객"), per, bigN(tot(o)), chg(tot(o), tot(b), vsM),
        `${tr("含國內線", "Incl. domestic", "国内線を含む", "국내선 포함")} ${short(o.pax_dom)}`, spark(l13(tot)), sx)
      + "</div>";
  }).join("");
  const ys = []; for (let yy = Math.max(2015, y - 10); yy <= y; yy++) ys.push(yy);
  const preLine = (v, p0) => (p0 && y > 2019 ? "<span>" + tr(`疫情前 2019 年的 ${fmt(v / p0 * 100, ".0f")}%`, `${fmt(v / p0 * 100, ".0f")}% of 2019 level`, `2019年の${fmt(v / p0 * 100, ".0f")}%`, `2019년의 ${fmt(v / p0 * 100, ".0f")}%`) + "</span>" : "");
  const annual = card(tr("來台旅客", "Visitors to Taiwan", "訪台客", "대만 방문객"), yearLabel(y), bigN(ti), chg(ti, pi, vsA), preLine(ti, pre[0]), spark(ys.map((yy) => T(yy)[0])), [ys[0], y])
    + card(tr("國人出國", "Trips abroad", "台湾人の出国", "대만인 출국"), yearLabel(y), bigN(to), chg(to, po, vsA), preLine(to, pre[1]), spark(ys.map((yy) => T(yy)[1])), [ys[0], y])
    + card(tr("人次淨額", "Net travellers", "旅客の差", "여객 순차"), yearLabel(y), bigN(ti - to),
      `<span>${tr("去年", "Last year", "前年", "작년")} ${bigN(pi - po)}${tr(" 萬", "M", "万", "만")}</span>`, tr("來台旅客減國人出國", "Visitors − trips abroad", "訪台客－台湾人の出国", "방문객 − 대만인 출국"),
      spark(ys.map((yy) => T(yy)[0] - T(yy)[1])), [ys[0], y]);
  const opts = pick.slice().reverse().map((p) => `<option value="${p}"${p === last ? " selected" : ""}>${ymFull(p)}</option>`).join("");
  const head = `<div class="tv-head"><h1>${tr("台灣旅客人次", "Taiwan Travellers", "台湾の出入国", "대만 입출국 통계")}</h1>`
    + `<div class="tv-pick"><span class="sel"><select id="tv-month" aria-label="${tr("月份", "Month", "月", "월")}">${opts}</select></span>`
    + `<span class="tv-pnote">${tr("月份只換第一排的數字卡；其他是全年資料", "The month changes only the first row of cards; the rest is full-year data", "月を選ぶと1段目のカードだけ変わります。ほかは通年のデータです", "월을 바꾸면 첫 줄 카드만 바뀝니다. 나머지는 연간 자료입니다")}</span></div></div>`;
  const cards = `<div class="tv-cards">${panes}${annual}</div>`
    + `<p class="tv-note">${tr("第一排：國際及兩岸航線的入境和出境旅客，民航局每月公布。第二排：觀光署每年公布的全年統計。",
      "First row: arriving and departing passengers on international and Mainland China flights, published monthly by the Civil Aeronautics Administration. Second row: full-year figures published yearly by the Tourism Administration.",
      "1段目：国際線・中国線の到着・出発旅客（民用航空局、毎月）。2段目：交通部観光署が毎年発表する通年の統計。",
      "첫 줄: 국제선·중국 노선의 도착·출발 여객(민용항공국, 매월). 둘째 줄: 교통부 관광서가 매년 발표하는 연간 통계.")}</p>`;

  // ---- 2. 歷年來台與出國 ----
  const yrs = [...totals.keys()].sort((a, b) => a - b).filter((yy) => yy >= 2000 && yy <= y);  // 2026-12-09 Shane：從 2000 年開始
  const scale = S.EN ? 1e6 : 1e4;
  const lInK = tr("來台旅客", "Visitors to Taiwan", "訪台客", "대만 방문객"), lOutK = tr("國人出國", "Trips abroad", "台湾人の出国", "대만인 출국");
  const hist = `<section class="tv-box"><div class="tv-bh"><h2>${tr("歷年來台與出國人次", "Visitors & trips abroad", "訪台客と出国者の推移", "연도별 방문객과 출국자")}</h2>`
    + `<span class="tv-meta">${tr(`${yrs[0]}～${y} 年・全年`, `${yrs[0]}–${y}, full years`, `${yrs[0]}～${y}年・通年`, `${yrs[0]}~${y}년 · 연간`)}</span></div>`
    + `<p class="tv-leg"><span><i class="k in"></i>${lInK}</span><span><i class="k out"></i>${lOutK}</span><span><i class="sq df"></i>${tr("出國 − 來台", "Trips abroad − visitors", "出国 − 訪台", "출국 − 방문객")}</span></p>`
    + charts(yrs, [{ cls: "out", vals: yrs.map((yy) => T(yy)[1]) }, { cls: "in", vals: yrs.map((yy) => T(yy)[0]) }],
      { band: [2020, 2022], scale: S.EN ? 1e6 : 1e4, bars: { cls: "df", vals: yrs.map((yy) => T(yy)[1] - T(yy)[0]) },
        aria: tr("歷年來台旅客與國人出國人次折線圖，長條是出國減來台", "Line chart of visitors to Taiwan and trips abroad by year, with bars for trips abroad minus visitors", "訪台客と出国者の推移の折れ線グラフ（棒は出国 − 訪台）", "연도별 방문객과 출국자 꺾은선 그래프(막대는 출국 − 방문객)") })
    + "</section>";

  // ---- 3. 各國人次淨額 ----
  const inY = inbound.get(y) || new Map(), outY = outbound.get(y) || new Map();
  const sumZh = (m, zhs) => { let s = 0, any = false; for (const [p, v] of m) if (zhs.includes(zhOf(p))) { s += v; any = true; } return any ? s : null; };
  const MK = [["日本", ["日本"], ["日本"]], ["中國大陸", ["中國大陸"], ["中國大陸"]], ["韓國", ["韓國"], ["韓國"]], ["港澳", ["港澳"], ["香港", "澳門"]],
    ["越南", ["越南"], ["越南"]], ["泰國", ["泰國"], ["泰國"]], ["新加坡", ["新加坡"], ["新加坡"]], ["澳洲", ["澳洲"], ["澳洲"]], ["菲律賓", ["菲律賓"], ["菲律賓"]],
    ["美國", ["美國"], ["美國"]], ["印尼", ["印尼"], ["印尼"]], ["馬來西亞", ["馬來西亞"], ["馬來西亞"]]];
  const net = MK.map(([z, a, b]) => [z, sumZh(inY, a), sumZh(outY, b)]).filter(([, a, b]) => a != null && b != null).map(([z, a, b]) => [z, a, b, a - b]).sort((p, q) => p[3] - q[3]);
  const negM = Math.max(0, ...net.map((r) => -r[3])), posM = Math.max(0, ...net.map((r) => r[3])), zero = negM / Math.max(1, negM + posM) * 100;
  const netRows = net.map(([z, a, b, d]) => {
    const w = (Math.abs(d) / Math.max(1, negM + posM) * 100).toFixed(2);
    const bar = d < 0 ? `<i class="neg" style="right:${(100 - zero).toFixed(2)}%;width:${w}%"></i>` : `<i class="pos" style="left:${zero.toFixed(2)}%;width:${w}%"></i>`;
    return `<div class="tv-nr"><span class="nm">${zhName(z)}</span><span class="a">${n(a)}</span><span class="b">${n(b)}</span><span class="d ${d < 0 ? "neg" : "pos"}">${signed(d)}</span>`
      + `<span class="bar" style="--z:${zero.toFixed(2)}%">${bar}</span><span class="ab">${tr("來台", "Visitors", "訪台", "방문")} ${short(a)}${sep}${tr("出國", "Trips", "出国", "출국")} ${short(b)}</span></div>`;
  }).join("");
  const jp = net.find((r) => r[0] === "日本");
  const netBox = `<section class="tv-box"><div class="tv-bh"><h2>${tr("各國人次淨額", "Net travellers by country", "国・地域別の旅客の差", "국가·지역별 여객 순차")}</h2>`
    + `<span class="tv-meta">${tr(`${yearLabel(y)}・人次・${net.length} 個雙向市場`, `${yearLabel(y)} · ${net.length} two-way markets`, `${yearLabel(y)}・${net.length}の双方向市場`, `${yearLabel(y)} · 양방향 시장 ${net.length}곳`)}</span></div>`
    + `<div class="tv-net"><div class="tv-nr th"><span class="nm">${tr("國家／地區", "Country / area", "国・地域", "국가·지역")}</span><span class="a">${tr("來台旅客", "Visitors", "訪台客", "방문객")}</span>`
    + `<span class="b">${tr("國人出國", "Trips abroad", "台湾人の出国", "대만인 출국")}</span><span class="d">${tr("人次淨額", "Net", "差", "순차")}</span>`
    + `<span class="bar"><em class="l">${tr("◀ 國人出國較多", "◀ More trips abroad", "◀ 出国が多い", "◀ 출국이 많음")}</em><em class="r">${tr("來台較多 ▶", "More visitors ▶", "訪台が多い ▶", "방문이 많음 ▶")}</em></span></div>${netRows}</div>`
    + `<p class="tv-note">${jp ? tr(`日本：來台 ${short(jp[1])}，國人出國第一站赴日 ${short(jp[2])}。`, `Japan: ${short(jp[1])} visitors, ${short(jp[2])} trips with Japan as the first stop. `, `日本：訪台 ${short(jp[1])}、台湾人の出国（最初の到着地が日本）${short(jp[2])}。`, `일본: 방문 ${short(jp[1])}, 대만인 출국(첫 도착지 일본) ${short(jp[2])}. `) : ""}`
    + tr("人次淨額＝來台旅客－國人出國。來台按居住地算，出國按第一站抵達地算；港澳是香港、澳門合計。",
      "Net = visitors to Taiwan minus trips abroad. Visitors are counted by country of residence, trips abroad by first destination; Hong Kong and Macau are combined.",
      "差＝訪台客－台湾人の出国。訪台客は居住地別、出国は最初の到着地別。香港とマカオは合計。",
      "순차 = 대만 방문객 − 대만인 출국. 방문객은 거주지별, 출국은 첫 도착지별로 셉니다. 홍콩과 마카오는 합계입니다.") + "</p></section>";

  // ---- 4. 地圖與主要客源趨勢 ----
  const inZ = {}, outZ = {};
  for (const z of Object.keys(POS)) {
    const a = sumZh(inY, [z]), b = sumZh(outY, z === "港澳" ? ["香港", "澳門"] : [z]);
    if (a != null) inZ[z] = a;
    if (b != null) outZ[z] = b;
  }
  const vmax = Math.max(...Object.values(inZ), ...Object.values(outZ), 1);
  const topIn = Object.keys(inZ).sort((a, b) => inZ[b] - inZ[a]).slice(0, 4), topOut = Object.keys(outZ).sort((a, b) => outZ[b] - outZ[a]).slice(0, 4);
  const chip = (t) => `<span class="tv-chip">${t}</span>`;
  const mapCol = (title, vals, top, cls, aria) => `<div class="tv-col"><h3>${title}${chip(yearLabel(y))}</h3><div class="tv-mapbox tv-cq">`
    + mapSvg("w", vals, top, cls, vmax, aria) + mapSvg("n", vals, top, cls, vmax, aria) + "</div></div>";
  const ib = new Map([...inY].filter(([p]) => countable(p)));
  const top5 = [...ib].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const ty = []; for (let yy = Math.max(2015, y - 10); yy <= y; yy++) if (inbound.has(yy)) ty.push(yy);
  const trendSeries = top5.map(([p], i) => ({ cls: i ? "o" : "in", vals: ty.map((yy) => (inbound.get(yy) || new Map()).get(p) ?? null), end: nameOf(p) })).reverse();
  const mapsBox = `<section class="tv-box"><div class="tv-bh"><h2>${tr("旅客地圖與主要客源趨勢", "Map and top markets", "旅客の地図と主な市場の推移", "여객 지도와 주요 시장 추이")}</h2></div>`
    + `<div class="tv-maps">`
    + mapCol(tr("來台旅客來源", "Where visitors come from", "訪台客の居住地", "방문객 거주지"), inZ, topIn, "in", tr("來台旅客來源地圖", "Map of visitor origins", "訪台客の居住地の地図", "방문객 거주지 지도"))
    + mapCol(tr("國人出國第一站", "First stop of trips abroad", "台湾人の出国先", "대만인 출국 첫 도착지"), outZ, topOut, "out", tr("國人出國第一站地圖", "Map of first destinations", "台湾人の出国先の地図", "대만인 출국 첫 도착지 지도"))
    + `<div class="tv-col tv-trend"><h3>${tr("來台前五大客源", "Top 5 source markets", "訪台客の上位5市場", "방문객 상위 5개 시장")}${chip(tr(`${ty[0]}～${y} 年全年`, `${ty[0]}–${y}`, `${ty[0]}～${y}年`, `${ty[0]}~${y}년`))}</h3>`
    + charts(ty, trendSeries, { band: [2020, 2022], endLabels: true, scale, aria: tr("來台前五大客源歷年人次", "Visitors from the top five markets by year", "訪台客の上位5市場の推移", "방문객 상위 5개 시장 추이") }) + "</div></div>"
    + `<p class="tv-note">${tr("圓點面積代表人次；地圖只畫亞洲主要市場，港澳為兩地合計。", "Circle area shows travellers; only major Asian markets are drawn, Hong Kong and Macau combined.", "円の面積は人数。地図はアジアの主な市場のみ、香港とマカオは合計。", "원 면적은 인원입니다. 지도에는 아시아 주요 시장만 표시하며 홍콩·마카오는 합계입니다.")}</p></section>`;

  // ---- 5. 排行（依機場） ----
  const legend = `<p class="tv-leg ports">${PORTS.map(([k, c]) => `<span><i class="sq ${c}"></i>${portName(k)}</span>`).join("")}</p>`;
  const rank = (pm, fallback, limit) => {
    const yp = pm.get(y);
    let rows;
    if (yp && yp.size) rows = [...yp].filter(([p]) => countable(p)).map(([p, m]) => [p, PORTS.reduce((s, [k]) => s + (m.get(k) || 0), 0), m]);
    else rows = [...fallback].filter(([p]) => countable(p)).map(([p, v]) => [p, v, null]);
    rows.sort((a, b) => b[1] - a[1]);
    rows = rows.slice(0, limit);
    const top = rows.length ? rows[0][1] : 1;
    return rows.map(([p, v, m]) => {
      const segs = m ? PORTS.map(([k, c]) => { const x = m.get(k) || 0; return x ? `<i class="${c}" style="width:${(x / top * 100).toFixed(2)}%"></i>` : ""; }).join("")
        : `<i class="p0" style="width:${(v / top * 100).toFixed(2)}%"></i>`;
      return `<li><span class="nm">${nameOf(p)}</span><span class="track">${segs}</span><span class="val">${n(v)}</span></li>`;
    }).join("");
  };
  const rankBox = `<section class="tv-box"><div class="tv-bh"><h2>${tr("來台客源與出國目的地排行", "Origins & destinations", "訪台客と出国先ランキング", "방문객 거주지와 출국 목적지 순위")}</h2>`
    + `<span class="tv-meta">${tr(`${yearLabel(y)}・人次`, yearLabel(y), yearLabel(y), yearLabel(y))}</span></div>${legend}<div class="tv-two">`
    + `<div><h3>${tr("來台旅客・按居住地", "Visitors, by country of residence", "訪台客・居住地別", "방문객 · 거주지별")}</h3><ul class="tv-rank">${rank(inPorts, ib, 15)}</ul></div>`
    + `<div><h3>${tr("國人出國・按第一站抵達地", "Trips abroad, by first destination", "台湾人の出国・最初の到着地別", "대만인 출국 · 첫 도착지별")}</h3><ul class="tv-rank">${rank(outPorts, new Map([...outY].filter(([p]) => countable(p))), 15)}</ul></div>`
    + `</div><p class="tv-note">${tr("長條顏色是入境或出境的機場、港口；左右兩邊各用自己的比例尺。", "Bar colours show the airport or seaport used; each side has its own scale.", "棒の色は利用した空港・港。左右はそれぞれ別の目盛りです。", "막대 색은 이용한 공항·항구입니다. 좌우는 각각 다른 눈금입니다.")}</p></section>`;

  // ---- 6. 各機場入出境 ----
  const grand = (pm, yy) => { const m = pm.get(yy); if (!m) return null; for (const [p, v] of m) if (p.startsWith("總計")) return v; return null; };
  const nn = (v) => `<span class="fl">${n(v)}</span><span class="sh">${short(v)}</span>`;
  const portTable = (title, pm) => {
    const a = grand(pm, y), b = grand(pm, y - 1);
    if (!a) return "";
    const tot = (m) => (m ? PORTS.reduce((s, [k]) => s + (m.get(k) || 0), 0) : 0);
    const row = (k, c, va, vb, cls = "") => `<tr${cls}><td><span class="pn">${c ? `<i class="sq ${c}"></i>` : ""}${k}</span></td><td class="n mu">${vb ? nn(vb) : "—"}</td><td class="n"><b>${nn(va)}</b></td><td class="n">${vb ? chg(va, vb, "").trim() : ""}</td></tr>`;
    return `<div><h3>${title}</h3><table class="tv-pt"><thead><tr><th>${tr("機場／港口", "Airport / port", "空港・港", "공항·항구")}</th><th class="n">${y - 1}</th><th class="n">${y}</th><th class="n">${tr("年增率", "Change", "前年比", "증감률")}</th></tr></thead><tbody>`
      + PORTS.map(([k, c]) => row(portName(k), c, a.get(k) || 0, b ? b.get(k) || 0 : 0)).join("")
      + row(tr("合計", "Total", "合計", "합계"), "", tot(a), b ? tot(b) : 0, ' class="sum"') + "</tbody></table></div>";
  };
  const inT = portTable(tr("來台旅客入境", "Visitors arriving", "訪台客の入国", "방문객 입국"), inPorts), outT = portTable(tr("國人出境", "Taiwanese departing", "台湾人の出国", "대만인 출국"), outPorts);
  const portBox = inT || outT ? `<section class="tv-box"><div class="tv-bh"><h2>${tr("各機場入出境人次", "Travellers by airport", "空港別の出入国者数", "공항별 출입국 인원")}</h2>`
    + `<span class="tv-meta">${tr(`${y} 年全年 vs. ${y - 1} 年全年`, `${y} vs ${y - 1}, full years`, `${y}年と${y - 1}年（通年）`, `${y}년 vs ${y - 1}년(연간)`)}</span></div><div class="tv-two">${inT}${outT}</div>`
    + `<p class="tv-note">${tr("兩欄都是全年比較，合計包含各機場與海運。", "Both tables compare full years; totals include all airports and seaports.", "どちらも通年の比較。合計はすべての空港と港を含みます。", "두 표 모두 연간 비교이며 합계는 모든 공항과 항구를 포함합니다.")}</p></section>` : "";

  // ---- 頁尾、標題（標題和描述沿用原本的寫法，沒有改） ----
  const top3 = (S.EN || S.KO ? (a) => a.join(", ") : (a) => a.join("、"))(top5.slice(0, 3).map(([p]) => nameOf(p)));
  let title, desc, foot;
  const pct = (a, b) => { if (!b) return ""; const d = (a - b) / b * 100; return `${d > 0 ? "▲" : d < 0 ? "▼" : "▶"} ${fmt(Math.abs(d), ".1f")}%`; };
  if (S.EN) {
    title = `Taiwan Tourism and Travellers ${y}: ${fmt(ti / 1e6, ".2f")}M Visitors, ${fmt(to / 1e6, ".2f")}M Trips Abroad | Taiwan Data`;
    desc = `Taiwan welcomed ${n(ti)} visitors in ${y} (${pct(ti, pi)}) and Taiwanese made ${n(to)} trips abroad (${pct(to, po)}). `
      + `Top markets: ${top3}. Visitors by country and port of entry, destinations of Taiwanese travellers, and trends since ${yrs[0]}.`;
    foot = "<div>Sources: Tourism Administration, Ministry of Transportation and Communications, tourism statistics open data (yearly); "
      + "monthly airport passengers from the Civil Aeronautics Administration. Checked daily. Basemap: Natural Earth.</div>\n"
      + "    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    title = `台湾の旅客数：${y}年の訪台客 ${fmt(ti / 1e4, ",.0f")}万人、台湾人の出国 ${fmt(to / 1e4, ",.0f")}万人｜Taiwan Data`;
    desc = `交通部観光署の最新統計：${y}年の訪台客は ${n(ti)}人（${pct(ti, pi)}）、台湾人の出国者は ${n(to)}人（${pct(to, po)}）。`
      + `空港別の旅客数、主な居住国・地域（${top3}）、入国地点、台湾からの渡航先、${yrs[0]}年以降の推移。`;
    foot = "<div>出典：交通部観光署 観光統計オープンデータ（年次）、空港の月別旅客数は交通部民用航空局。毎日確認しています。地図：Natural Earth。</div>\n"
      + `    <div>${Cja.FOOT}</div>`;
  } else if (S.KO) {
    title = `대만 여객 수: ${y}년 대만 방문객 ${fmt(ti / 1e4, ",.0f")}만 명, 대만인 출국 ${fmt(to / 1e4, ",.0f")}만 명 | Taiwan Data`;
    desc = `교통부 관광서 최신 통계: ${y}년 대만 방문객은 ${n(ti)}명(${pct(ti, pi)}), 대만인 출국자는 ${n(to)}명(${pct(to, po)}). `
      + `공항별 여객 수, 주요 거주 국가·지역(${top3}), 입국 지점, 대만인 출국 목적지, ${yrs[0]}년 이후 추이.`;
    foot = "<div>출처: 교통부 관광서 관광통계 공공데이터(연간), 공항 월별 여객 수는 교통부 민용항공국. 매일 확인합니다. 지도: Natural Earth.</div>\n"
      + `    <div>${Cko.FOOT}</div>`;
  } else {
    title = `台灣旅客人次：${y} 年來台 ${fmt(ti / 1e4, ",.0f")} 萬人次、出國 ${fmt(to / 1e4, ",.0f")} 萬人次｜Taiwan Data 台灣數據`;
    desc = `觀光署最新統計：${y} 年來台旅客 ${n(ti)} 人次（${pct(ti, pi)}），國人出國 ${n(to)} 人次（${pct(to, po)}）。`
      + `各機場旅客、主要來源地${top3}；入境港口、國人出國目的地與 ${yrs[0]} 年以來趨勢。`;
    foot = "<div>資料來源：交通部觀光署觀光統計開放資料（每年）；每月機場旅客來自交通部民用航空局。每天檢查一次。底圖：Natural Earth。</div>\n"
      + "    <div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>";
  }
  const defs = `<svg class="tv-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><path id="tv-land" d="${ASIA.land}"/></defs></svg>`;
  const wrap = `<div class="wrap tv">
  ${head}${cards}${hist}${netBox}${mapsBox}${rankBox}${portBox}${defs}
  <footer>
    ${foot}
  </footer>
</div>`;
  // 頁面資料：只放判斷「資料有沒有變」用的東西
  const json = JSON.stringify({ v: 2, y, t: T(y), last, lp: last ? seg[last].pax : 0, op: outPorts.size, ip: inPorts.size, nk: net.map((r) => r[3]) });
  return { title, desc, url: `${SITE}/${PREFIX[S.LANG]}tourism/`, wrap, json };
}
