// 航班頁（2026-12 照 Shane 的 V4 版面改版）：伺服器預先畫頁、瀏覽器換月份／篩選／排行分頁，共用這一個檔（輸出一模一樣）。
// 資料：民航局表32（loadfactor.csv：各月全部機場的載客率）、表36（routes/YYYY-MM.csv：台灣機場×航點×航空公司）。
// 比較都用同一個月份：當月、去年同月、前年同月。顏色：白底、航班青綠、去年用灰、漲綠跌紅（和旅客頁一樣）。

let LG = "zh", TN = { d: {}, a: {}, ap: {} };
export function setLang(lang, names) { LG = lang; if (names) TN = names; }
const tr = (zh, en, ja, ko) => (LG === "en" ? en : LG === "ja" ? ja : LG === "ko" ? ko : zh);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ESC = /[&<>"']/;
const esc = (s) => (!ESC.test(s = String(s)) ? s : s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;"));
const MINUS = "−";
const op = (t) => `<span class="op">${t}</span>`;  // 手機上收起來的補充說明（窄螢幕放不下一行）
const opn = (t) => `<span class="opn">${t}</span>`;  // 只在手機上出現的短說法
const grp = (x) => { const s = String(Math.round(Math.abs(x))).replace(/\B(?=(\d{3})+(?!\d))/g, ","); return x < 0 && Math.round(x) ? MINUS + s : s; };
const f1 = (x) => x.toFixed(1);
const g1 = (x) => { const [a, b] = Math.abs(x).toFixed(1).split("."); return grp(+a) + "." + b; };
const dn = (x) => esc(TN.d[x] || x), an = (x) => esc(TN.a[x] || x);
const apn = (c) => esc(TN.ap[c] || c);
const yy = (m) => +m.slice(0, 4), mo = (m) => +m.slice(5, 7);
export const shift = (m, k) => { const t = yy(m) * 12 + mo(m) - 1 + k; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`; };
const ymL = (m) => tr(`${yy(m)} 年 ${mo(m)} 月`, `${MON[mo(m) - 1]} ${yy(m)}`, `${yy(m)}年${mo(m)}月`, `${yy(m)}년 ${mo(m)}월`);
const ytdL = (m) => tr(`${yy(m)} 年 1～${mo(m)} 月`, `Jan–${MON[mo(m) - 1]} ${yy(m)}`, `${yy(m)}年1～${mo(m)}月`, `${yy(m)}년 1~${mo(m)}월`);
// 大數字：中日韓用「萬」、英文用 million
const big = (x) => (LG === "en" ? (x / 1e6).toFixed(2) : g1(x / 1e4));
const uPax = () => tr("萬人次", "million", "万人", "만 명"), uSeat = () => tr("萬席", "million", "万席", "만 석");
const lfOf = (p, se) => (se ? p / se * 100 : null);
const up = (d) => (d > 0 ? "up" : d < 0 ? "down" : "mu");
const arrow = (d) => (d > 0 ? "▲" : d < 0 ? "▼" : "");
const pp = (d) => `${arrow(d)} ${f1(Math.abs(d))}${tr(" 個百分點", " pts", "ポイント", "%p")}`;
const pc = (d) => `${arrow(d)} ${f1(Math.abs(d))}%`;
const yo = (now, old) => {  // 排行用：括號裡的年增減
  if (!old || !now) return '<span class="yo mu">(—)</span>';
  const d = (now / old - 1) * 100;
  return `<span class="yo ${up(+f1(d))}">(${arrow(+f1(d))}${f1(Math.abs(d))}%)</span>`;
};

// ---------- 資料 ----------
function cells(line) {  // 一列 CSV（欄位可能有引號）；沒有引號的直接切，快很多
  if (line.indexOf('"') < 0) return line.split(",");
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}
function csv(text, fn) {  // 每一列呼叫 fn(欄位陣列)，col(名稱) 給欄位位置
  const lines = (text || "").replace(/^\uFEFF/, "").split("\n");
  const head = cells((lines[0] || "").replace(/\r$/, ""));
  const col = (h) => head.indexOf(h);
  const go = fn(col);
  for (let i = 1; i < lines.length; i++) { const l = lines[i].replace(/\r$/, ""); if (l) go(cells(l)); }
}
const LFK = ["flights", "seats", "pax", "in_pax", "in_seats", "out_pax", "out_seats"];
export function lfTable(text) {  // 月 → [航班, 座位, 旅客, 入境旅客, 入境座位, 出境旅客, 出境座位]（全部機場合計）
  const lf = {};
  csv(text, (col) => {
    const [cm, cs, cr] = ["month", "scope", "region"].map(col), ck = LFK.map(col);
    return (r) => { if (r[cs] === "ALL" && r[cr] === "all") lf[r[cm]] = ck.map((i) => +r[i] || 0); };
  });
  return lf;
}
// 可以選的月份：當月、去年同月、前年同月的航線檔都在，而且今年、去年 1 月到這個月的載客率都在
export function monthsOf(routeMonths, lf) {
  const have = new Set(routeMonths);
  return routeMonths.filter((m) => {
    if (!have.has(shift(m, -12)) || !have.has(shift(m, -24))) return false;
    for (let i = 1; i <= mo(m); i++) for (const y of [yy(m), yy(m) - 1]) if (!lf[`${y}-${String(i).padStart(2, "0")}`]) return false;
    return true;
  }).sort().reverse();
}
// 打包成網頁用的資料（也嵌在網頁裡給瀏覽器用）：機場、航點、航空公司編號；每列 6 個數字
export function pack(lf, texts, m, months) {
  const sc = [], d = [], a = [], ix = (arr, map, x) => (map.has(x) ? map.get(x) : (map.set(x, arr.length), arr.push(x), arr.length - 1));
  const sm = new Map(), dm = new Map(), am = new Map();
  const r = {};
  for (const k of [m, shift(m, -12), shift(m, -24)]) {
    const out = [];
    csv(texts[k], (col) => {
      const [cs, cd, ca, cf, ce, cp] = ["scope", "dest", "airline", "flights", "seats", "pax"].map(col);
      return (x) => {
        const f = +x[cf] || 0, se = +x[ce] || 0, p = +x[cp] || 0;
        if (f || se || p) out.push(ix(sc, sm, x[cs]), ix(d, dm, x[cd]), ix(a, am, x[ca]), f, se, p);
      };
    });
    r[k] = out;
  }
  const keep = {};
  for (const [k, v] of Object.entries(lf)) if (+k.slice(0, 4) >= yy(m) - 1 && k <= m) keep[k] = v;
  return { m, ms: months, lf: keep, sc, d, a, r };
}

// 加總：年月 k、機場 s（"ALL" 是全部機場）、航點 d、航空公司 a（-1 是不限）
function each(md, k, fn) { const R = md.r[k] || []; for (let i = 0; i < R.length; i += 6) fn(md.sc[R[i]], R[i + 1], R[i + 2], R[i + 3], R[i + 4], R[i + 5]); }
// 每個月份先整理一次（各機場合計、全部機場的各航點、各航空公司），同一頁裡重複用，伺服器畫頁才不會超過免費方案的 CPU 時間
const AGG = new WeakMap();
function agg(md, k) {
  let c = AGG.get(md);
  if (!c) AGG.set(md, (c = {}));
  if (c[k]) return c[k];
  const o = { sc: new Map(), d: new Map(), a: new Map() };
  const add = (m, nm, f, se, p, dn) => { let x = m.get(nm); if (!x) m.set(nm, (x = { f: 0, se: 0, p: 0, ds: new Set() })); x.f += f; x.se += se; x.p += p; if (f) x.ds.add(dn); };
  each(md, k, (sc, di, ai, f, se, p) => {
    const dn = md.d[di];
    add(o.sc, sc, f, se, p, dn);
    if (sc === "ALL") { add(o.d, dn, f, se, p, dn); add(o.a, md.a[ai], f, se, p, dn); }
  });
  return (c[k] = o);
}
function total(md, k, s, d = -1, a = -1) {
  if (d < 0 && a < 0) return agg(md, k).sc.get(s) || { f: 0, se: 0, p: 0, ds: new Set() };
  const o = { f: 0, se: 0, p: 0, ds: new Set() };
  each(md, k, (sc, di, ai, f, se, p) => {
    if (sc !== s || (d >= 0 && md.d[di] !== md.d[d]) || (a >= 0 && md.a[ai] !== md.a[a])) return;
    o.f += f; o.se += se; o.p += p; if (f) o.ds.add(md.d[di]);
  });
  return o;
}
function by(md, k, s, key) {  // 依航點（key=1）或航空公司（key=2）加總，名稱 → {f, se, p, ds}
  if (s === "ALL") return key === 1 ? agg(md, k).d : agg(md, k).a;
  const o = new Map();
  each(md, k, (sc, di, ai, f, se, p) => {
    if (sc !== s) return;
    const nm = key === 1 ? md.d[di] : md.a[ai];
    const x = o.get(nm) || { f: 0, se: 0, p: 0, ds: new Set() };
    x.f += f; x.se += se; x.p += p; if (f) x.ds.add(md.d[di]);
    o.set(nm, x);
  });
  return o;
}
const AP_ORDER = ["TPE", "KHH", "TSA", "RMQ", "TNN", "HUN", "TTT", "MZG", "CYI", "KNH"];

// ---------- 小工具：刻度 ----------
const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
function niceStep(raw, steps = STEPS) {
  if (!(raw > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return steps.map((s) => s * mag).find((v) => v >= raw * (1 - 1e-9)) || 10 * mag;
}
function axis(max, int) {  // 2 或 3 格，挑最貼近最大值的；int：只用整數刻度（航點數、航班數）
  const c = [2, 3].map((nn) => { const st = int ? Math.max(1, niceStep(max / nn)) : niceStep(max / nn); return [st, Math.ceil(max / st - 1e-9) * st, nn]; });
  const [st, top] = c[1][1] < c[0][1] ? c[1] : c[0];
  const ticks = []; for (let v = 0; v <= top + st / 2; v += st) ticks.push(+v.toFixed(6));
  return { top: top || 1, ticks };
}
const fmtT = (v) => (Number.isInteger(v) ? grp(v) : String(+v.toFixed(2)));

// ---------- 版面 ----------
function head(md) {
  const opts = md.ms.map((k) => `<option value="${k}"${k === md.m ? " selected" : ""}>${ymL(k)}</option>`).join("");
  return `<div class="fl-head"><div><h1>${tr("台灣航班", "Taiwan Flights", "台湾の航空便", "대만 항공편")}</h1>`
    + `<p class="fl-sub">${tr(`國際及兩岸定期航班${op("・入境與出境合計")}`, `${op("Scheduled international and mainland China flights · arrivals and departures")}${opn("International &amp; mainland China flights")}`, `国際線・中国大陸線の定期便${op("・到着と出発の合計")}`, `국제선·중국 본토 노선 정기편${op(" · 도착과 출발 합계")}`)}</p></div>`
    + `<div><label class="fl-per"><small>${tr("統計期間", "Period", "集計期間", "통계 기간")}</small><span class="fl-s"><select id="fl-m" aria-label="${tr("統計期間", "Period", "集計期間", "통계 기간")}">${opts}</select></span></label></div></div>`;
}
function kcard(title, x, old, oldLabel) {
  const lf = lfOf(x[2], x[1]), lo = old ? lfOf(old[2], old[1]) : null;
  const d = lo === null ? null : +f1(lf - lo);  // 照 V4：用原始載客率相減（例：83.37−79.63＝3.7）
  const dl = d === null ? "" : `<b class="${up(d)}">${pp(d)}</b><span>${tr(`比 ${oldLabel} ${f1(lo)}%`, `vs ${f1(lo)}% in ${oldLabel}`, `${oldLabel}は ${f1(lo)}%`, `${oldLabel} ${f1(lo)}% 대비`)}</span>`;
  const st = [[tr("旅客", "Passengers", "旅客数", "여객 수"), big(x[2]), uPax()], [tr("座位", "Seats", "座席数", "좌석 수"), big(x[1]), uSeat()],
    [tr("航班", "Flights", "便数", "편수"), grp(x[0]), tr("班", "", "便", "편")]];
  const io = tr(`入境載客率 <b>${f1(lfOf(x[3], x[4]))}%</b>・出境載客率 <b>${f1(lfOf(x[5], x[6]))}%</b>`, `Arrivals <b>${f1(lfOf(x[3], x[4]))}%</b> · departures <b>${f1(lfOf(x[5], x[6]))}%</b>`,
    `到着の搭乗率 <b>${f1(lfOf(x[3], x[4]))}%</b>・出発の搭乗率 <b>${f1(lfOf(x[5], x[6]))}%</b>`, `도착 탑승률 <b>${f1(lfOf(x[3], x[4]))}%</b> · 출발 탑승률 <b>${f1(lfOf(x[5], x[6]))}%</b>`);
  return `<div class="fl-card"><div class="fl-ch">${title}</div><div class="fl-main"><div class="fl-lf"><b>${f1(lf)}</b><small>%</small><i>${tr("載客率", "load factor", "搭乗率", "탑승률")}</i></div>`
    + `<div class="fl-dl">${dl}</div></div><dl class="fl-st">`
    + st.map(([a, b, c]) => `<div><dt>${a}</dt><dd><b>${b}</b>${c ? `<i>${c}</i>` : ""}</dd></div>`).join("") + `</dl><p class="fl-io">${io}</p></div>`;
}
function kpi(md) {
  const m = md.m, p = shift(m, -12), sumY = (k) => {
    const o = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 1; i <= mo(k); i++) { const x = md.lf[`${yy(k)}-${String(i).padStart(2, "0")}`]; if (x) x.forEach((v, j) => (o[j] += v)); }
    return o;
  };
  return '<div class="fl-kpi">' + kcard(ymL(m), md.lf[m], md.lf[p], ymL(p))
    + kcard(tr(`${ytdL(m)}累計`, `${ytdL(m)} (year to date)`, `${ytdL(m)}の累計`, `${ytdL(m)} 누계`), sumY(m), sumY(p), ytdL(p)) + "</div>";
}

// 近三年：四個小圖（寬、窄兩種，用 container query 換）
function miniBars(vals, labs, fmtv, unit, int) {
  const ax = axis(Math.max(...vals, 1), int);
  return [false, true].map((nar) => {
    const [W, H, L, R, T, B] = nar ? [170, 132, 30, 2, 16, 20] : [300, 150, 36, 6, 18, 24];
    const pw = W - L - R, ph = H - T - B, s = [`<svg class="fl-mini ${nar ? "v-n" : "v-w"}" viewBox="0 0 ${W} ${H}" aria-hidden="true">`];
    for (const tv of ax.ticks) {
      const y = T + ph - tv / ax.top * ph;
      s.push(`<line class="g" x1="${L}" x2="${W - R}" y1="${f1(y)}" y2="${f1(y)}"/><text x="${L - 6}" y="${f1(y + 4)}" text-anchor="end">${unit(tv, ax.top)}</text>`);
    }
    const bw = pw / 3 * 0.56;
    vals.forEach((v, i) => {
      const cx = L + pw / 3 * (i + 0.5), h = v / ax.top * ph;
      s.push(`<rect class="${i === 2 ? "now" : "old"}" x="${f1(cx - bw / 2)}" y="${f1(T + ph - h)}" width="${f1(bw)}" height="${f1(h)}" rx="2"/>`
        + `<text class="vl" x="${f1(cx)}" y="${f1(T + ph - h - 5)}" text-anchor="middle">${fmtv(v)}</text><text x="${f1(cx)}" y="${H - 6}" text-anchor="middle">${labs[nar ? 1 : 0][i]}</text>`);
    });
    return s.join("") + "</svg>";
  }).join("");
}
function miniLine(vals, labs) {
  const ok = vals.filter((v) => v !== null);
  if (!ok.length) return "";
  let lo = Math.floor((Math.min(...ok) - 2) / 10) * 10, hi = Math.ceil((Math.max(...ok) + 2) / 10) * 10;
  hi = lo + Math.max(20, Math.ceil((hi - lo) / 20) * 20);
  if (hi > 100) { lo -= hi - 100; hi = 100; }
  const ticks = [lo, (lo + hi) / 2, hi];
  return [false, true].map((nar) => {
    const [W, H, L, R, T, B] = nar ? [170, 132, 30, 2, 16, 20] : [300, 150, 36, 6, 18, 24];
    const pw = W - L - R, ph = H - T - B, Y = (v) => T + ph - (v - lo) / (hi - lo) * ph;
    const s = [`<svg class="fl-mini ${nar ? "v-n" : "v-w"}" viewBox="0 0 ${W} ${H}" aria-hidden="true">`];
    for (const tv of ticks) s.push(`<line class="g" x1="${L}" x2="${W - R}" y1="${f1(Y(tv))}" y2="${f1(Y(tv))}"/><text x="${L - 6}" y="${f1(Y(tv) + 4)}" text-anchor="end">${tv}%</text>`);
    const pts = vals.map((v, i) => (v === null ? null : [L + pw / 3 * (i + 0.5), Y(v)]));
    const seg = pts.filter(Boolean);
    if (seg.length > 1) s.push(`<path class="ln" d="M${seg.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L")}"/>`);
    vals.forEach((v, i) => {
      const x = L + pw / 3 * (i + 0.5);
      if (v !== null) s.push(`<circle class="dot${i === 2 ? " now" : ""}" cx="${f1(x)}" cy="${f1(pts[i][1])}" r="${i === 2 ? 5 : 4}"/><text class="vl" x="${f1(x)}" y="${f1(pts[i][1] - 10)}" text-anchor="middle">${f1(v)}%</text>`);
      s.push(`<text x="${f1(x)}" y="${H - 6}" text-anchor="middle">${labs[nar ? 1 : 0][i]}</text>`);
    });
    return s.join("") + "</svg>";
  }).join("");
}
function sel(id, label, all, items, cur) {
  return `<label class="fl-sel"><small>${label}</small><span class="fl-s"><select data-f="${id}" aria-label="${label}"><option value="-1">${all}</option>`
    + items.map(([v, t]) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${t}</option>`).join("") + "</select></span></label>";
}
export function three(md, ui) {
  const ks = [shift(md.m, -24), shift(md.m, -12), md.m];
  const labs = [ks.map((k) => tr(`${yy(k)}/${mo(k)}`, `${MON[mo(k) - 1]} ${yy(k)}`, `${yy(k)}/${mo(k)}`, `${yy(k)}/${mo(k)}`)),
    ks.map((k) => tr(`${yy(k) % 100}/${mo(k)}`, `${MON[mo(k) - 1]} ${yy(k) % 100}`, `${yy(k) % 100}/${mo(k)}`, `${yy(k) % 100}/${mo(k)}`))];
  const s = ui.ap || "ALL";
  const t = ks.map((k) => total(md, k, s, ui.d, ui.a));
  // 篩選選單：今年旅客多的排前面
  const cur = (key) => { const o = new Map(); for (const k of ks) for (const [nm, x] of by(md, k, "ALL", key)) o.set(nm, (k === md.m ? 1e12 : 0) + x.p + (o.get(nm) || 0)); return o; };
  const dOrd = [...cur(1)].sort((x, y) => y[1] - x[1]).map(([nm]) => [md.d.indexOf(nm), dn(nm)]);
  const aOrd = [...cur(2)].sort((x, y) => y[1] - x[1]).map(([nm]) => [md.a.indexOf(nm), an(nm)]);
  const aps = AP_ORDER.filter((c) => ks.some((k) => total(md, k, c).f));
  const [o, n] = [t[1], t[2]];
  const lfs = t.map((x) => lfOf(x.p, x.se));
  const dd = (a, b, f) => (b ? `<b class="${up(a - b)}">${f(a, b)}</b><em>${tr("比去年", `${op("vs last year")}${opn("YoY")}`, "前年比", "작년 대비")}</em>` : `<em>${tr("去年無資料", "no data last year", "前年はデータなし", "작년 자료 없음")}</em>`);
  // 航班數刻度：中日韓 2 萬以上用「萬」，英文 1,000 以上用 k；篩選後數字小就直接寫
  const wanS = (v, top) => (!v ? "0" : LG === "en" ? (top >= 1e4 ? `${fmtT(v / 1e3)}k` : grp(v)) : top >= 2e4 ? `${fmtT(v / 1e4)}${tr("萬", "", "万", "만")}` : grp(v));
  const four = [
    [tr("航點數", "Destinations", "就航地数", "취항지 수"), `${grp(n.ds.size)}<i>${tr("個", "", "か所", "곳")}</i>`,
      dd(n.ds.size, o.ds.size, (a, b) => `${arrow(a - b)} ${grp(Math.abs(a - b))}${tr(" 個", "", "か所", "곳")}`.trim()),
      miniBars(t.map((x) => x.ds.size), labs, grp, (v) => grp(v), true)],
    [tr("航班數", "Flights", "便数", "편수"), `${grp(n.f)}<i>${tr("班", "", "便", "편")}</i>`, dd(n.f, o.f, (a, b) => pc((a / b - 1) * 100)),
      miniBars(t.map((x) => x.f), labs, grp, wanS, true)],
    [tr("座位數", "Seats", "座席数", "좌석 수"), `${big(n.se)}<i>${uSeat()}</i>`, dd(n.se, o.se, (a, b) => pc((a / b - 1) * 100)),
      miniBars(t.map((x) => (LG === "en" ? x.se / 1e6 : x.se / 1e4)), labs, (v) => (LG === "en" ? v.toFixed(2) : f1(v)), fmtT)],
    [tr("載客率", "Load factor", "搭乗率", "탑승률"), lfs[2] === null ? "—" : `${f1(lfs[2])}%`,
      lfs[2] !== null && lfs[1] !== null ? `<b class="${up(+f1(lfs[2] - lfs[1]))}">${pp(+f1(lfs[2] - lfs[1]))}</b>` : "", miniLine(lfs, labs)],
  ];
  return `<section class="fl-box" id="fl-three"><div class="fl-bh"><div><h2>${tr("近三年航網與載客率", `Network and load factor${op(", last three years")}`, "直近3年の路線網と搭乗率", "최근 3년 노선망과 탑승률")}</h2>`
    + `<p class="fl-meta">${tr(`${yy(ks[0])}～${yy(md.m)} 年・各年 ${mo(md.m)} 月同期比較${op("・入出境合計")}`, `${MON[mo(md.m) - 1]} ${yy(ks[0])}–${yy(md.m)} · same month each year${op(" · arrivals + departures")}`,
      `${yy(ks[0])}～${yy(md.m)}年・各年${mo(md.m)}月の同月比較${op("・到着＋出発")}`, `${yy(ks[0])}~${yy(md.m)}년 · 매년 ${mo(md.m)}월 동월 비교${op(" · 도착+출발")}`)}</p></div>`
    + `<span class="fl-hint">${tr("以下四圖共用篩選條件", "Filters apply to all four charts", "4つのグラフは同じ条件で絞り込み", "네 그래프에 같은 필터 적용")}</span></div>`
    + '<div class="fl-filt">'
    + sel("ap", tr("台灣機場", "Taiwan airport", "台湾の空港", "대만 공항"), tr("全部台灣機場", "All airports", "すべての空港", "모든 공항"), aps.map((c) => [c, apn(c)]), s === "ALL" ? -1 : s)
    + sel("d", tr("國外城市", "Destination", "就航地", "취항지"), tr("全部國外城市", "All destinations", "すべての就航地", "모든 취항지"), dOrd, ui.d)
    + sel("a", tr("航空公司", "Airline", "航空会社", "항공사"), tr("全部航空公司", "All airlines", "すべての航空会社", "모든 항공사"), aOrd, ui.a)
    + '</div><div class="fl-four">' + four.map(([a, b, c, d]) => `<div><div class="fl-m-h">${a}</div><div class="fl-m-v"><b>${b}</b><span>${c}</span></div>${d}</div>`).join("") + "</div></section>";
}

// 台灣機場比較＋各機場可直飛航點
function airports(md) {
  const m = md.m, p = shift(m, -12);
  const rows = AP_ORDER.map((c) => [c, total(md, m, c), total(md, p, c)]).filter(([, x]) => x.f).sort((x, y) => y[1].p - x[1].p);
  const top = rows.length ? rows[0][1].p : 1;
  const step = niceStep(top / 1, [1, 1.2, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9, 10]);
  const wanAx = LG === "en" ? `${fmtT(step / 1e6)}M` : `${fmtT(step / 1e4)} ${uPax()}`;
  const lg = (a, b) => `<span class="lg">${a}</span><span class="sh">${b}</span>`;  // 中文很窄的手機用短的說法
  let s = `<section class="fl-box"><div class="fl-bh"><div><h2>${tr("台灣機場比較", "Taiwan airports compared", "台湾の空港比較", "대만 공항 비교")}</h2>`
    + `<p class="fl-meta">${tr(`${ymL(m)}${op("・國際及兩岸定期航班")}・入出境合計`, `${ymL(m)}${op(" · scheduled international and mainland China flights")} · arrivals + departures`, `${ymL(m)}${op("・国際線・中国大陸線の定期便")}・到着＋出発`, `${ymL(m)}${op(" · 국제선·중국 본토 노선 정기편")} · 도착+출발`)}</p></div></div>`
    + `<table class="fl-tb"><thead><tr><th>${tr("台灣機場", "Airport", "空港", "공항")}</th><th class="br">${tr("旅客量", "Passengers", "旅客数", "여객 수")}</th>`
    + `<th>${tr("旅客人次", "Passengers", "旅客数", "여객 수")}<small class="ps">${tr("（比去年同月）", " (vs a year ago)", "（前年同月比）", "(전년 동월 대비)")}</small></th><th class="yc">${lg(tr("比去年同月", "vs a year ago", "前年同月比", "전년 동월 대비"), tr("比去年", "YoY", "前年比", "전년 대비"))}</th>`
    + `<th class="lf">${tr("載客率", "Load factor", "搭乗率", "탑승률")}</th><th class="nf">${tr("航班數", "Flights", "便数", "편수")}</th></tr></thead><tbody>`;
  for (const [c, x, o] of rows) {
    const y = o.p ? `<span class="${up(+f1((x.p / o.p - 1) * 100))}">${pc((x.p / o.p - 1) * 100)}</span>` : `<span class="mu">${lg(tr("去年無航班", "no flights a year ago", "前年は運航なし", "작년 운항 없음"), tr("去年無", "new", "前年なし", "작년 없음"))}</span>`;
    const lf = f1(lfOf(x.p, x.se));
    // 手機：載客率、航班數收到機場名稱下面一行；比去年放在旅客人次下面
    const rs = tr(`載客率 ${lf}%・${grp(x.f)} 班`, `${lf}% full · ${grp(x.f)} flights`, `搭乗率 ${lf}%・${grp(x.f)}便`, `탑승률 ${lf}% · ${grp(x.f)}편`);
    const yy = o.p ? y : `<span class="mu">${tr("去年無航班", "new", "前年は運航なし", "작년 운항 없음")}</span>`;
    s += `<tr><td class="nm">${apn(c)}<span class="c">${c}</span><span class="rs">${rs}</span></td><td class="br"><div class="bar"><i style="width:${(x.p / step * 100).toFixed(2)}%"></i></div></td>`
      + `<td class="px"><b>${grp(x.p)}</b><span class="yy">${yy}</span></td><td class="yc">${y}</td><td class="lf">${lf}%</td><td class="nf">${grp(x.f)}</td></tr>`;
  }
  s += `<tr class="ax"><td></td><td class="br"><div class="ax"><span>0</span><span>${wanAx}</span></div></td><td colspan="4"></td></tr></tbody></table>`;
  // 一句話：旅客最多、載客率最高（照 Shane 的圖）
  if (rows.length > 1) {
    const hiLf = rows.reduce((a, b) => (lfOf(b[1].p, b[1].se) > lfOf(a[1].p, a[1].se) ? b : a));
    const lfv = f1(lfOf(hiLf[1].p, hiLf[1].se));
    let t = hiLf[0] === rows[0][0]
      ? tr(`${apn(rows[0][0])}旅客量和載客率都最高（${lfv}%）`, `${apn(rows[0][0])} had the most passengers and the highest load factor (${lfv}%)`, `${apn(rows[0][0])}が旅客数・搭乗率とも最高（${lfv}%）`, `${apn(rows[0][0])} 공항이 여객 수와 탑승률(${lfv}%) 모두 가장 높습니다`)
      : tr(`${apn(rows[0][0])}旅客量最高，${apn(hiLf[0])}載客率最高（${lfv}%）`, `${apn(rows[0][0])} had the most passengers; ${apn(hiLf[0])} had the highest load factor (${lfv}%)`, `旅客数は${apn(rows[0][0])}、搭乗率は${apn(hiLf[0])}が最高（${lfv}%）`, `여객 수는 ${apn(rows[0][0])}, 탑승률은 ${apn(hiLf[0])}(${lfv}%)이 가장 높습니다`);
    t += tr("。", ".", "。", ".");
    s += `<p class="fl-note">${t}</p>`;
  }
  s += "</section>";
  // 各機場可直飛航點
  const all = total(md, m, "ALL");
  const per = AP_ORDER.map((c) => [c, total(md, m, c).ds.size]).filter(([, k]) => k).sort((a, b) => b[1] - a[1]);
  const routes = per.reduce((t, [, k]) => t + k, 0);
  // 機場名稱那一欄的寬度（英文名稱長）：電腦有代碼、手機不放代碼
  const dwn = Math.max(...per.map(([c]) => tw(TN.ap[c] || c, 1)), 2) + 0.3, dw = Math.max(6.2, ...per.map(([c]) => tw(TN.ap[c] || c, 1) + tw(c, 0.82) + 0.7));
  s += `<section class="fl-box"><div class="fl-bh"><div><h2>${tr("各機場可直飛航點", "Direct destinations by airport", "空港別の直行便就航地", "공항별 직항 취항지")}</h2>`
    + `<p class="fl-meta">${tr(`${ymL(m)}・當月有班次`, `${ymL(m)} · flights operated that month`, `${ymL(m)}・当月に運航あり`, `${ymL(m)} · 해당 월 운항`)}</p></div></div>`
    + `<div class="fl-dir"><div><b>${grp(all.ds.size)}</b><span>${tr("個海外航點", "destinations", "就航地", "개 취항지")}</span></div><div><b>${grp(routes)}</b><span>${tr("條直飛航線", "direct routes", "直行路線", "개 직항 노선")}</span></div></div><ul class="fl-dl2" style="--dw:${dw.toFixed(1)}em;--dwn:${dwn.toFixed(1)}em">`
    + per.map(([c, k]) => `<li><span>${apn(c)}<span class="c">${c}</span></span><span class="bar"><i style="width:${(k / all.ds.size * 100).toFixed(1)}%"></i></span><b>${k}</b></li>`).join("")
    + `</ul><p class="fl-note">${tr("海外航點全台去重；航線按台灣機場 × 海外航點計算，往返合計一條。", "Each destination counted once for all of Taiwan; a route is one Taiwan airport to one destination, both directions together.",
      "就航地は台湾全体で重複なし。路線は台湾の空港×就航地で数え、往復で1路線。", "취항지는 대만 전체에서 한 번만 셉니다. 노선은 대만 공항 × 취항지 기준이며 왕복을 1개로 셉니다.")}</p></section>`;
  return `<div class="fl-row">${s}</div>`;
}

// 航點旅客量 × 載客率（散布圖）＋各航點座位數變化
const tw = (s, fs) => [...s].reduce((w, ch) => w + (/[⺀-￿]/.test(ch) ? fs : /[A-Z]/.test(ch) ? fs * 0.66 : fs * 0.55), 0);
function scatter(md, top, avg) {
  const ks = top.map(([nm, x]) => [nm, x.p, lfOf(x.p, x.se)]);
  const lab = new Set(ks.slice(0, 4).map((x) => x[0]));
  lab.add(ks.reduce((a, b) => (b[2] > a[2] ? b : a))[0]); lab.add(ks.reduce((a, b) => (b[2] < a[2] ? b : a))[0]);
  const div = LG === "en" ? 1e3 : 1e4, maxX = Math.max(...ks.map((x) => x[1])) / div;
  const lfs = ks.map((x) => x[2]).concat([avg]);
  const lo = Math.floor((Math.min(...lfs) - 1) / 5) * 5, hi = Math.ceil((Math.max(...lfs) + 1) / 5) * 5;
  return [false, true].map((nar) => {
    const [W, H, L, R, T, B, fs] = nar ? [360, 303, 34, 8, 10, 37, 12] : [860, 333, 40, 16, 12, 39, 13];  // 底下多 3px：網站字型（Noto Sans）時刻度和「旅客人次（萬）」不擠
    const stx = niceStep(maxX / (nar ? 3 : 6), [1, 2, 2.5, 5, 10]), xmax = Math.ceil(maxX / stx - 1e-9) * stx;
    const pw = W - L - R, ph = H - T - B, X = (v) => L + v / xmax * pw, Y = (v) => T + ph - (v - lo) / (hi - lo) * ph;
    const sty = nar || hi - lo > 40 ? 10 : 5;
    const s = [`<svg class="fl-sc v-${nar ? "n" : "w"}" viewBox="0 0 ${W} ${H}" font-size="${fs}" role="img" aria-label="${tr("航點旅客量與載客率", "Passengers and load factor by destination", "就航地別の旅客数と搭乗率", "취항지별 여객 수와 탑승률")}">`];
    const tick = [];  // 左邊刻度字的位置：城市名字不能壓到
    for (let v = lo; v <= hi + 1e-9; v += sty) {
      s.push(`<line class="g" x1="${L}" x2="${W - R}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/><text x="${L - 6}" y="${f1(Y(v) + 4)}" text-anchor="end">${v}%</text>`);
      tick.push([L - 6 - tw(v + "%", fs), Y(v) + 4 - fs - 1.5, L - 6, Y(v) + 8]);
    }
    // 0 靠左對齊，不和左邊的 65% 擠在一起
    for (let v = 0; v <= xmax + 1e-9; v += stx) s.push(`<text x="${f1(X(v))}" y="${T + ph + 16}" text-anchor="${v ? "middle" : "start"}">${fmtT(v)}</text>`);
    s.push(`<text x="${W - R}" y="${H - 2}" text-anchor="end">${tr("旅客人次（萬）", "Passengers (thousand)", "旅客数（万人）", "여객 수(만 명)")}</text>`);
    const avT = tr(`當月整體 ${f1(avg)}%`, `All destinations ${f1(avg)}%`, `当月全体 ${f1(avg)}%`, `월 전체 ${f1(avg)}%`);
    const ax = nar ? L + 4 : W - R, ay = Y(avg) - 5;
    s.push(`<line class="avg" x1="${L}" x2="${W - R}" y1="${f1(Y(avg))}" y2="${f1(Y(avg))}"/><text x="${f1(ax)}" y="${f1(ay)}" text-anchor="${nar ? "start" : "end"}">${avT}</text>`);
    const boxes = [[nar ? ax : ax - tw(avT, fs), ay - fs, nar ? ax + tw(avT, fs) : ax, ay + 2], ...tick];
    for (const [nm, p, lf] of ks) if (!lab.has(nm)) s.push(`<circle cx="${f1(X(p / div))}" cy="${f1(Y(lf))}" r="4.5"/>`);
    const pts = ks.filter((x) => lab.has(x[0])).map(([nm, p, lf]) => [nm, X(p / div), Y(lf)]);
    for (const [, x, y] of pts) { s.push(`<circle class="k" cx="${f1(x)}" cy="${f1(y)}" r="6"/>`); boxes.push([x - 7, y - 7, x + 7, y + 7]); }
    const hit = (b) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    for (const [nm, x, y] of pts) {
      const t = TN.d[nm] || nm, w = tw(t, fs);
      let cands = [["start", 9, 4], ["end", -9, 4], ["middle", 0, -10], ["middle", 0, 18], ["start", 7, -8], ["end", -7, -8], ["start", 7, 16], ["end", -7, 16]];
      if (x > L + pw * 0.8) cands = [["end", -9, 18], ["end", -9, 4]].concat(cands);  // 最右邊的點（香港）名字放左下，照 V4
      // 放不下時再試遠一點的位置；都放不下就選壓到最少的位置（名字不疊在別的點或名字上）
      cands = cands.concat([["middle", 0, -16], ["middle", 0, 24], ["start", 9, -12], ["end", -9, -12], ["start", 9, 20], ["end", -9, 20], ["start", 14, 4], ["end", -14, 4]]);
      const box = (c) => { const x0 = c[0] === "start" ? x + c[1] : c[0] === "end" ? x + c[1] - w : x - w / 2; return [x0 - 2, y + c[2] - fs - 1.5, x0 + w + 2, y + c[2] + 4]; };
      const inside = (b) => b[0] >= 0 && b[2] <= W && b[1] >= 0 && b[3] <= T + ph;
      let pick = cands.find((c) => inside(box(c)) && !hit(box(c)));
      if (!pick) {
        const ov = (b) => boxes.reduce((a, o) => a + Math.max(0, Math.min(b[2], o[2]) - Math.max(b[0], o[0])) * Math.max(0, Math.min(b[3], o[3]) - Math.max(b[1], o[1])), 0);
        pick = cands.filter((c) => inside(box(c))).sort((a, b) => ov(box(a)) - ov(box(b)))[0] || cands[0];
      }
      boxes.push(box(pick));
      s.push(`<text class="lb" x="${f1(x + pick[1])}" y="${f1(y + pick[2])}" text-anchor="${pick[0]}">${esc(t)}</text>`);
    }
    return s.join("") + "</svg>";
  }).join("");
}
function destBlocks(md) {
  const m = md.m, p = shift(m, -12);
  const cur = by(md, m, "ALL", 1), old = by(md, p, "ALL", 1);
  const all = total(md, m, "ALL"), avg = lfOf(all.p, all.se);
  const top = [...cur].sort((a, b) => b[1].p - a[1].p).slice(0, 20);
  const [hn, hx] = top[0];
  const hlf = lfOf(hx.p, hx.se), dlt = +f1(hlf) - +f1(avg);
  const hpax = LG === "en" ? `${grp(hx.p / 1e3)}k` : `${g1(hx.p / 1e4)}${tr(" 萬人次", "", "万人", "만 명")}`;
  const cmp = Math.abs(dlt) < 0.05 ? tr("和當月整體差不多", "about the same as all destinations", "当月全体とほぼ同じ", "월 전체와 비슷합니다")
    : tr(`比當月整體${dlt > 0 ? "高" : "低"} ${f1(Math.abs(dlt))} 個百分點`, `${f1(Math.abs(dlt))} pts ${dlt > 0 ? "above" : "below"} all destinations`, `当月全体より ${f1(Math.abs(dlt))}ポイント${dlt > 0 ? "高い" : "低い"}`, `월 전체보다 ${f1(Math.abs(dlt))}%p ${dlt > 0 ? "높습니다" : "낮습니다"}`);
  let s = `<section class="fl-box"><div class="fl-bh"><div><h2>${tr("航點旅客量 × 載客率", `Passengers × load factor${op(" by destination")}`, "就航地別の旅客数×搭乗率", "취항지별 여객 수 × 탑승률")}</h2>`
    + `<p class="fl-meta">${tr(`${ymL(m)}・旅客人次前 20 個航點${op("・全台")}`, `${ymL(m)} · top 20 destinations${op(" by passengers · all airports")}`, `${ymL(m)}・旅客数上位20就航地${op("・全空港")}`, `${ymL(m)} · 여객 수 상위 20개 취항지${op(" · 전체 공항")}`)}</p></div></div>`
    + `<div class="fl-cq">${scatter(md, top, avg)}</div>`
    + `<p class="fl-hl">${tr(`<b>${dn(hn)} ${hpax}</b>載客率 ${f1(hlf)}%，${cmp}。`, `<b>${dn(hn)} ${hpax}</b>passengers, load factor ${f1(hlf)}%, ${cmp}.`,
      `<b>${dn(hn)} ${hpax}</b>搭乗率 ${f1(hlf)}%、${cmp}。`, `<b>${dn(hn)} ${hpax}</b>탑승률 ${f1(hlf)}%로 ${cmp}.`)}</p></section>`;
  // 座位數前 8 個航點：去年同月（灰）→ 今年（青綠）
  const sv = [...cur].sort((a, b) => b[1].se - a[1].se).slice(0, 8).map(([nm, x]) => [nm, (old.get(nm) || { se: 0 }).se, x.se]);
  const div = LG === "en" ? 1e3 : 1e4;
  const st = niceStep(Math.max(...sv.map((x) => Math.max(x[1], x[2]))) / div / 4, [1, 2, 2.5, 5, 10]);
  const top4 = Math.ceil(Math.max(...sv.map((x) => Math.max(x[1], x[2]))) / div / st - 1e-9) * st;
  const nw = Math.max(4, ...sv.map(([nm]) => tw(TN.d[nm] || nm, 1))) + 0.4;
  const stk = nw > 6.5 ? " stk" : "";  // 名稱長（英日韓）：手機上名稱放長條上面
  const pw = sv.some(([, a, b]) => a && (b / a - 1) * 100 >= 99.95) ? "--pw:5.5em;" : "";  // 增加 100% 以上（四位數字）：增減那欄放寬，備用字型也放得下
  const v1 = (x) => (LG === "en" ? grp(x / 1e3) : f1(x / 1e4));
  s += `<section class="fl-box"><div class="fl-bh"><div><h2>${tr("各航點座位數變化", "Seats by destination", "就航地別の座席数の変化", "취항지별 좌석 수 변화")}</h2>`
    + `<p class="fl-meta">${tr(`${op(`${ymL(m)}比 ${ymL(p)}・`)}座位數前 8 個航點`, `${op(`${ymL(m)} vs ${ymL(p)} · `)}8 destinations with the most seats`, `${op(`${ymL(m)}と${ymL(p)}・`)}座席数上位8就航地`, `${op(`${ymL(m)} vs ${ymL(p)} · `)}좌석 수 상위 8개 취항지`)}</p></div></div>`
    + `<div class="fl-leg"><span><span><i class="o"></i>${ymL(p)}</span><span><i class="n"></i>${ymL(m)}</span></span><span>${tr("座位數（萬席）・年增減", "Seats (thousand) · change", "座席数（万席）・増減", "좌석 수(만 석) · 증감")}</span></div>`
    + `<ul class="fl-sv${stk}" style="${pw}--nw:${nw.toFixed(1)}em">`
    + sv.map(([nm, a, b]) => `<li><span class="nm">${dn(nm)}</span><span class="bars"><i class="o" style="width:${(a / div / top4 * 100).toFixed(1)}%"></i><i class="n" style="width:${(b / div / top4 * 100).toFixed(1)}%"></i></span>`
      + `<span class="ft">${a ? v1(a) : "—"} → ${v1(b)}</span><span class="pc">${a ? `<span class="${up(+f1((b / a - 1) * 100))}">${pc((b / a - 1) * 100)}</span>` : '<span class="mu">—</span>'}</span></li>`).join("")
    + `</ul><div class="fl-sx${stk}" style="${pw}--nw:${nw.toFixed(1)}em"><span></span><span class="tk">${Array.from({ length: Math.round(top4 / st) + 1 }, (_, i) => `<span>${fmtT(i * st)}</span>`).join("")}</span><span></span><span></span></div></section>`;
  return `<div class="fl-row">${s}</div>`;
}

// 航點排行、航空公司排行（前 8 名；可看全部）
const MINSEATS = 10000;  // 最滿、最空只看座位數 1 萬席以上的航點，免得一週一班的小航線排在最前面
function rankRows(md, key, tab) {
  const m = md.m, cur = by(md, m, "ALL", key), old = by(md, shift(m, -12), "ALL", key);
  let list = [...cur].filter(([, x]) => x.f);
  if (tab === "hi" || tab === "lo") list = list.filter(([, x]) => x.se >= MINSEATS).sort((a, b) => (tab === "hi" ? 1 : -1) * (lfOf(b[1].p, b[1].se) - lfOf(a[1].p, a[1].se)));
  else list.sort((a, b) => b[1].p - a[1].p);
  return list.map(([nm, x]) => [nm, x, old.get(nm)]);
}
export function rank(md, key, ui) {
  const tab = key === 1 ? ui.tab || "pax" : "pax", open = key === 1 ? ui.allD : ui.allA;
  const rows = rankRows(md, key, tab);
  const head = key === 1 ? tr("航點排行", "Top destinations", "就航地ランキング", "취항지 순위") : tr("航空公司排行", "Top airlines", "航空会社ランキング", "항공사 순위");
  let s = `<section class="fl-box" id="${key === 1 ? "fl-rkd" : "fl-rka"}"><div class="fl-bh"><div><h2>${head}</h2><p class="fl-meta">${tr(`${ymL(md.m)}${op("・全台")}・括號為比去年同月`, `${ymL(md.m)} · ${op("all airports · change on a year ago in brackets")}${opn("YoY change in brackets")}`, `${ymL(md.m)}${op("・全空港")}・（ ）内は前年同月比`, `${ymL(md.m)}${op(" · 전체 공항")} · 괄호는 전년 동월 대비`)}</p></div>`;
  if (key === 1) s += `<span class="fl-tabs" role="group">${[["pax", tr("旅客最多", "Busiest", "旅客数", "여객 수")], ["hi", tr("最滿", "Fullest", "搭乗率高", "탑승률 높음")], ["lo", tr("最空", "Emptiest", "搭乗率低", "탑승률 낮음")]]
    .map(([k, t]) => `<button type="button" data-tab="${k}"${k === tab ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'}>${t}</button>`).join("")}</span>`;
  s += `</div><table class="fl-rk${open ? " all" : ""}"><thead><tr><th class="rn">#</th><th>${key === 1 ? tr("航點", "Destination", "就航地", "취항지") : tr("航空公司", "Airline", "航空会社", "항공사")}</th>`
    + `<th>${tr("旅客人次", "Passengers", "旅客数", "여객 수")}<small>${tr("（年增減）", "(YoY)", "（前年比）", "(전년 대비)")}</small></th><th class="se">${tr("座位數", "Seats", "座席数", "좌석 수")}<small>${tr("（年增減）", "(YoY)", "（前年比）", "(전년 대비)")}</small></th>`
    + `<th class="lf">${tr("載客率", "Load factor", "搭乗率", "탑승률")}</th><th class="nf">${key === 1 ? tr("航班", "Flights", "便数", "편수") : tr("航點", "Destinations", "就航地数", "취항지 수")}</th></tr></thead><tbody>`;
  rows.forEach(([nm, x, o], i) => {
    const lf = f1(lfOf(x.p, x.se)), nf = key === 1 ? grp(x.f) : x.ds.size;
    // 手機：載客率、航班（航點數）收到名稱下面一行
    const rs = key === 1 ? tr(`載客率 ${lf}%・${nf} 班`, `${lf}% full · ${nf} flights`, `搭乗率 ${lf}%・${nf}便`, `탑승률 ${lf}% · ${nf}편`)
      : tr(`載客率 ${lf}%・${nf} 個航點`, `${lf}% full · ${nf} destinations`, `搭乗率 ${lf}%・就航地 ${nf}`, `탑승률 ${lf}% · 취항지 ${nf}곳`);
    s += `<tr${i >= 8 && !open ? " hidden" : ""}><td class="rn">${i + 1}</td><td class="nm">${key === 1 ? dn(nm) : an(nm)}</td><td class="rs">${rs}</td><td class="px"><b>${grp(x.p)}</b>${yo(x.p, o && o.p)}</td>`
      + `<td class="se">${grp(x.se)}${yo(x.se, o && o.se)}</td><td class="lf">${lf}%</td><td class="nf">${nf}</td></tr>`;
  });
  const n = rows.length;
  const more = key === 1 ? tr(`查看全部 ${n} 個航點`, `See all ${n} destinations`, `全${n}就航地を見る`, `전체 ${n}개 취항지 보기`) : tr("查看全部航空公司", "See all airlines", "全航空会社を見る", "전체 항공사 보기");  // 照 V4：航空公司不寫家數
  const less = tr("只看前 8 名", "Show top 8", "上位8位だけ表示", "상위 8위만 보기");
  const left = tr("顯示前 8 名", "Top 8 shown", "上位8位を表示", "상위 8위 표시") + (tab !== "pax" ? tr("・座位 1 萬席以上", " · 10,000+ seats", "・座席1万席以上", " · 좌석 1만 석 이상") : "");
  s += `</tbody></table><div class="fl-ft"><span class="mu">${open ? tr(`共 ${n} ${key === 1 ? "個航點" : "家航空公司"}`, `All ${n} ${key === 1 ? "destinations" : "airlines"}`, `全${n}${key === 1 ? "就航地" : "社"}`, `전체 ${n}${key === 1 ? "개 취항지" : "개 항공사"}`) : left}</span>`
    + (n > 8 ? `<button type="button" class="fl-more" data-more="${key === 1 ? "d" : "a"}" aria-expanded="${open}">${open ? less : more} ${open ? "↑" : "→"}</button>` : "") + "</div></section>";
  return s;
}

const FOOT = () => tr(
  "<div>資料來源：交通部民用航空局「民航運輸統計」開放資料（國際及兩岸定期航班）。每天檢查一次。</div><div>載客率＝旅客人次 ÷ 座位數・各年比較都用同一個月份</div><div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>",
  "<div>Source: Civil Aeronautics Administration (CAA), Ministry of Transportation and Communications, civil aviation statistics, open data (scheduled international and mainland China flights). Checked daily.</div><div>Load factor = passengers ÷ seats · each year is compared for the same month</div><div>An independent site, not affiliated with the government. All figures come from government open data.</div>",
  "<div>出典：交通部民用航空局「民航運輸統計」オープンデータ（国際線・中国大陸線の定期便）。毎日確認しています。</div><div>搭乗率＝旅客数 ÷ 座席数・各年とも同じ月で比較</div><div>本サイトは個人が運営する非公式サイトで、政府とは関係ありません。数値はすべて政府のオープンデータによるものです。</div>",
  "<div>출처: 교통부 민용항공국 「민항운수통계」 공공데이터(국제선·중국 본토 노선 정기편). 매일 확인합니다.</div><div>탑승률 = 여객 수 ÷ 좌석 수 · 각 연도는 같은 달끼리 비교</div><div>이 사이트는 개인이 운영하는 비공식 사이트로, 정부와 관계가 없습니다. 모든 수치는 정부 공공데이터에서 가져왔습니다.</div>");

export const UI0 = { ap: "ALL", d: -1, a: -1, tab: "pax", allD: false, allA: false };
export function body(md, ui = UI0) {  // .wrap 裡面全部
  return head(md) + kpi(md) + three(md, ui) + airports(md) + destBlocks(md)
    + `<div class="fl-row eq">${rank(md, 1, ui)}${rank(md, 2, ui)}</div><footer>${FOOT()}</footer>`;
}
// 伺服器用：整個 .wrap、標題、描述、嵌入資料
export function page(md, names) {
  const m = md.m, ym = ymL(m);
  const all = total(md, m, "ALL"), lfTxt = `${f1(lfOf(md.lf[m][2], md.lf[m][1]))}%`;
  const topDest = [...by(md, m, "ALL", 1)].sort((a, b) => b[1].p - a[1].p).slice(0, 3).map(([d]) => d);
  void all;
  const D = (d) => TN.d[d] || d;
  let title, desc;
  if (LG === "en") {
    title = `Taiwan Flight Load Factors by Route and Airline, ${ym} | Taiwan Data`;
    desc = `How full were flights to and from Taiwan in ${ym}? Scheduled international and mainland China flights were ${lfTxt} full. `
      + `Rankings of the busiest, fullest and emptiest routes (${topDest.map(D).join(", ")}…) and airlines, by airport, from Civil Aeronautics Administration data.`;
  } else if (LG === "ja") {
    title = `台湾の航空便搭乗率：${ym}の路線別・航空会社別ランキング｜Taiwan Data`;
    desc = `交通部民用航空局の最新統計：${ym}の国際線・中国大陸線定期便の搭乗率は ${lfTxt}。人気の就航地（${topDest.map(D).join("、")}…）と航空会社の旅客数・搭乗率ランキングを、空港別、搭乗率の高い順・低い順で。`;
  } else if (LG === "ko") {
    title = `대만 항공편 탑승률: ${ym} 노선별·항공사별 순위 | Taiwan Data`;
    desc = `교통부 민용항공국 최신 통계: ${ym} 국제선·중국 본토 노선 정기편 탑승률은 ${lfTxt}. 인기 취항지(${topDest.map(D).join(", ")}…)와 항공사별 여객 수·탑승률 순위를 공항별, 탑승률 높은 순·낮은 순으로.`;
  } else {
    title = `台灣航班載客率：${ym}各航線、航空公司排行｜Taiwan Data 台灣數據`;
    desc = `民航局最新統計：${ym}國際及兩岸定期航班載客率 ${lfTxt}。熱門航點（${topDest.join("、")}…）與航空公司的旅客、載客率排行，可依機場、最滿、最空查看。`;
  }
  const wrap = `<div class="wrap fl">${body(md)}</div>`;
  const json = JSON.stringify({ ...md, lang: LG, tn: names }).replace(/</g, "\\u003c");
  return { title, desc, wrap, json };
}
