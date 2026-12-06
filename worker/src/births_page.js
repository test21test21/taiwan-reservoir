// 出生死亡頁 /births/（＋22 縣市）：2026-12 照 Shane 給的版型圖改版。
// 版面由上到下：縣市、月份選單 → 當月概況 → 今年累計 → 出生與死亡趨勢（近12個月／近5年／歷年，自然增減另一條長條）
// → 每月出生、死亡、自然增減「近三年比較」→ 各縣市比較（地圖＋22 縣市表，預設每千人比率）→ 頁尾。
// 伺服器（prerender.js）和瀏覽器（client_births.js）都用這支畫，輸出相同。
// bx() 是自己完整的一段（不用外面的變數）：伺服器用它畫第一次，瀏覽器拿它的原始碼（bx.toString()）在換月份、換縣市條件時重畫。
import { FILL, FILL_MONTH } from "./births_fill.js";
import { bb, ja, ko, en } from "./consts.json";
import { esc as e, splitCSV } from "./py.js";
import { S, setLang } from "./charts.js";

export { setLang };
const C = { bb, ja, ko, en };
const { MON, PREFIX, COUNTIES, ISLANDS, REGIONS, REGIONS_EN, REGIONS_KO } = C.bb;
const SLUG = Object.fromEntries(COUNTIES);
const SITE = "https://taiwandata.info";
const SRC_URL = "https://www.ris.gov.tw/app/portal/346";  // 內政部戶政司「人口統計資料」
const tr = (zh, en, ja, ko) => (S.EN ? en : S.JA ? ja : S.KO ? ko : zh);

function cname(c) {
  if (S.JA) return c === "全台" ? "台湾全体" : C.ja.COUNTIES[c] ?? c;
  if (S.KO) return c === "全台" ? "대만 전체" : C.ko.COUNTIES[c] ?? c;
  if (!S.EN) return c;
  return c === "全台" ? "All Taiwan" : c === "連江縣" ? "Matsu" : C.en.COUNTIES[c] ?? c;
}
const births = (a) => a[0] + a[1];
const deaths = (a) => a[2] + a[3];

// 回傳 { data: {縣市: {月份: [出生男, 出生女, 死亡男, 死亡女]}}（含 "全台"）, pop: {縣市: {月份: 人口}} }
export function load(text) {
  // 免費方案每次只能算 10 毫秒：沒有引號的列直接切、縣市名換字只做一次
  const lines = text.split("\n");
  const cut = (L) => (L.charCodeAt(L.length - 1) === 13 ? L.slice(0, -1) : L);
  const head = splitCSV(cut(lines[0]).replace(/^\uFEFF/, ""));
  const ix = (k) => head.indexOf(k);
  const iM = ix("month"), iC = ix("county"), iP = ix("population");
  const iv = ["births_m", "births_f", "deaths_m", "deaths_f"].map(ix);
  const data = {}, pop = {}, cn = new Map();
  let seen = false;
  const add = (L) => {
    const r = L.indexOf('"') < 0 ? L.split(",") : splitCSV(L);
    let c = cn.get(r[iC]);
    if (c === undefined) { c = r[iC].replace(/台/g, "臺"); cn.set(r[iC], c); }
    const mo = r[iM];
    const v = iv.map((i) => parseInt(r[i], 10));
    for (const key of [c, "全台"]) {
      const dd = (data[key] ||= {});
      const a = (dd[mo] ||= [0, 0, 0, 0]);
      for (let i = 0; i < 4; i++) a[i] += v[i];
    }
    if (iP >= 0 && r[iP]) (pop[c] ||= {})[mo] = parseInt(r[iP], 10);
  };
  for (let li = 1; li < lines.length; li++) {
    const L = cut(lines[li]);
    if (!L) continue;
    if (!seen && L.startsWith(FILL_MONTH + ",")) seen = true;
    add(L);
  }
  // 2022 年 3 月官方月報缺：用年報算出來的 22 列補上（births_fill.js）
  if (!seen && data["全台"] && data["全台"]["2022-04"]) for (const L of FILL) add(L);
  return { data, pop };
}

// ───────────────────────── 伺服器和瀏覽器共用（不可用到外面的變數） ─────────────────────────
// D：頁面資料 {m: 月份, t: 這一頁（全台或該縣市）每月 [出生男,出生女,死亡男,死亡女], c: 各縣市, p: 各縣市人口, g: 語言、縣市名、網址}
function bx(D, G) {
  var EN = G.lang === "en", JA = G.lang === "ja", KO = G.lang === "ko";
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // 地圖顏色：網站 10 Tableau 調出來的色階 A（Shane 2026-11-03 選的），淺到深
  var RAMP = { b: ["#f1ce63", "#f28e2b", "#e15759", "#b4343a", "#901221"], d: ["#b8d9d6", "#76b7b2", "#499894", "#4e79a7", "#335b85"], p: "#e15759" };
  function tr(z, e, j, k) { return EN ? e : JA ? j : KO ? k : z; }
  function f(x) { return String(Math.round(Math.abs(x))).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function sg(v) { return v === 0 ? "0" : (v < 0 ? "−" : "+") + f(v); }
  function r1(x) { return Math.round(x * 10) / 10; }
  function f1(x) { return (x < 0 ? "−" : "") + Math.abs(x).toFixed(1); }
  function s1(x) { return x === 0 ? "0.0" : (x < 0 ? "−" : "+") + Math.abs(x).toFixed(1); }
  function pc(v, p) { if (!p) return ""; var r = r1((v - p) / p * 100); return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toFixed(1) + "%"; }
  function ppl(x) { return x + tr(" 人", "", "人", "명"); }
  function ml(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5); return tr(y + " 年 " + m + " 月", MON[m - 1] + " " + y, y + "年" + m + "月", y + "년 " + m + "월"); }
  function span(y, m) {  // 今年 1 月到 m 月
    return m > 1 ? tr(y + " 年 1–" + m + " 月", "Jan–" + MON[m - 1] + " " + y, y + "年1–" + m + "月", y + "년 1–" + m + "월")
      : tr(y + " 年 1 月", "Jan " + y, y + "年1月", y + "년 1월");
  }
  function B(a) { return a[0] + a[1]; }
  function Dd(a) { return a[2] + a[3]; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  // 自然增減跟去年比：兩年都減少就說「自然減少較去年多／少」，兩年都增加就說「自然增加…」，其他就寫差幾人
  function niCmp(v, p, per) {
    if (p === null || p === undefined) return "";
    var d = Math.abs(v) - Math.abs(p), more = d > 0;
    if (v < 0 && p < 0) {
      if (d === 0) return tr("自然減少和去年一樣", "Same decline as a year ago", "自然減は前年と同じ", "자연 감소 전년과 같음");
      return more ? tr("自然減少較去年多 " + f(d) + " 人", "Decline up " + f(d) + " YoY", "自然減は前年より" + f(d) + "人多い", "자연 감소 전년보다 " + f(d) + "명 많음")
        : tr("自然減少較去年少 " + f(d) + " 人", "Decline down " + f(d) + " YoY", "自然減は前年より" + f(d) + "人少ない", "자연 감소 전년보다 " + f(d) + "명 적음");
    }
    if (v > 0 && p > 0) {
      if (d === 0) return tr("自然增加和去年一樣", "Same growth as a year ago", "自然増は前年と同じ", "자연 증가 전년과 같음");
      return more ? tr("自然增加較去年多 " + f(d) + " 人", "Growth up " + f(d) + " YoY", "自然増は前年より" + f(d) + "人多い", "자연 증가 전년보다 " + f(d) + "명 많음")
        : tr("自然增加較去年少 " + f(d) + " 人", "Growth down " + f(d) + " YoY", "自然増は前年より" + f(d) + "人少ない", "자연 증가 전년보다 " + f(d) + "명 적음");
    }
    return per === "m" ? tr("較去年同月 " + sg(v - p) + " 人", "YoY " + sg(v - p), "前年同月比 " + sg(v - p) + "人", "전년동월비 " + sg(v - p) + "명")
      : tr("較去年同期 " + sg(v - p) + " 人", "YoY " + sg(v - p), "前年同期比 " + sg(v - p) + "人", "전년동기비 " + sg(v - p) + "명");
  }
  var LB = { b: tr("出生人數", "Births", "出生数", "출생아 수"), d: tr("死亡人數", "Deaths", "死亡数", "사망자 수"), g: tr("自然增減", "Natural change", "自然増減", "자연 증감") };
  var SH = { b: tr("出生", "Births", "出生", "출생"), d: tr("死亡", "Deaths", "死亡", "사망"), g: LB.g };
  var YOYM = tr("較去年同月", "YoY", "前年同月比", "전년동월비"), YOYY = tr("較去年同期", "YoY", "前年同期比", "전년동기비");
  var UNIT = EN ? "" : "<small>" + tr("人", "", "人", "명") + "</small>";

  // 當月概況：出生、死亡、自然增減三欄
  function kpi(i) {
    var a = D.t[i], p = i >= 12 ? D.t[i - 12] : null;
    if (!a) return '<p class="kno">' + tr("這個月沒有資料", "No data for this month", "この月のデータはありません", "이 달의 데이터가 없습니다") + "</p>";
    function col(k, v, pv, sex) {
      var y = pv ? pc(v, pv) : "";
      return '<div class="kc kc-' + k + '"><div class="kl"><i class="dot ' + k + '"></i>' + LB[k] + "</div>"
        + '<div class="kv">' + f(v) + UNIT + "</div>"
        + '<div class="kr">' + (y ? '<span class="kq">' + YOYM + "</span> <span>" + y + "</span>" : "&nbsp;") + "</div>"
        + '<div class="ks"><span>' + tr("男 ", "Male ", "男 ", "남 ") + ppl(f(sex[0])) + "</span><span>" + tr("女 ", "Female ", "女 ", "여 ") + ppl(f(sex[1])) + "</span></div></div>";
    }
    var v = B(a) - Dd(a), pv = p ? B(p) - Dd(p) : null;
    return col("b", B(a), p && B(p), [a[0], a[1]]) + col("d", Dd(a), p && Dd(p), [a[2], a[3]])
      + '<div class="kc kc-g"><div class="kl"><i class="dot g"></i>' + LB.g + "</div>"
      + '<div class="kv">' + sg(v) + UNIT + "</div>"
      + '<div class="kr">' + (pv !== null ? niCmp(v, pv, "m") : "&nbsp;") + "</div>"
      + '<div class="ks"><span>' + (pv !== null ? tr("去年同月 ", "A year ago ", "前年同月 ", "전년 동월 ") + ppl(sg(pv)) : "&nbsp;") + "</span></div></div>";
  }
  // 今年累計（到所選月份）：跟去年同期比
  function ytd(i) {
    var ym = D.m[i], y = +ym.slice(0, 4), m = +ym.slice(5);
    function sum(yy) {
      var t = [0, 0, 0, 0], n = 0;
      for (var k = 1; k <= m; k++) {
        var j = D.m.indexOf(yy + "-" + (k < 10 ? "0" : "") + k), a = j >= 0 ? D.t[j] : null;
        if (a) { for (var q = 0; q < 4; q++) t[q] += a[q]; n++; }
      }
      return n === m ? t : null;
    }
    var c = sum(y), l = sum(y - 1);
    var h = '<h2 class="yt"><span>' + tr("今年累計", "Year to date", "今年の累計", "올해 누계") + '</span><span class="yp">' + tr("｜", " | ", "｜", " | ") + span(y, m) + "</span></h2>";
    if (!c) return '<div class="yw">' + h + '<p class="kno">' + tr("沒有資料", "No data", "データなし", "데이터 없음") + "</p></div>";
    function item(k, v, cmp) {
      return '<div class="yi yi-' + k + '"><div class="yl"><i class="dot ' + k + '"></i>' + SH[k] + " <b>" + (k === "g" ? sg(v) : f(v)) + "</b>"
        + UNIT + '</div><div class="yr">' + (cmp || "&nbsp;") + "</div></div>";
    }
    var g = B(c) - Dd(c), pg = l ? B(l) - Dd(l) : null;
    return '<div class="yw">' + h + '<div class="yis">' + item("b", B(c), l ? YOYY + " " + pc(B(c), B(l)) : "")
      + item("d", Dd(c), l ? YOYY + " " + pc(Dd(c), Dd(l)) : "")
      + item("g", g, l ? niCmp(g, pg, "y") : "") + "</div></div>";
  }
  // 各縣市比較：期間、項目、人數／每千人 → 地圖顏色、圖例、表格
  function periods() {
    var L = D.m.length - 1, last = D.m[L], y = +last.slice(0, 4), m = +last.slice(5), out = [];
    var j0 = D.m.indexOf(y + "-01");
    out.push({ v: "ytd", i0: j0 >= 0 ? j0 : 0, i1: L, lab: span(y, m), sub: tr("今年累計", "year to date", "今年の累計", "올해 누계") });
    for (var yy = y - 1; yy >= y - 3; yy--) {
      var a = D.m.indexOf(yy + "-01"), b = D.m.indexOf(yy + "-12");
      if (a >= 0 && b >= 0) out.push({ v: String(yy), i0: a, i1: b, lab: tr(yy + " 年", String(yy), yy + "年", yy + "년"), sub: tr(yy + " 年", "in " + yy, yy + "年", yy + "년") });
    }
    return out;
  }
  function under(x) {  // 1、2、2.5、5 × 10ⁿ，取 ≤ x 的最大值
    if (!(x > 0)) return 0;
    var p = 1;
    while (p * 10 <= x) p *= 10;
    while (p > x) p /= 10;
    var m = x / p;
    return (m >= 5 ? 5 : m >= 2.5 ? 2.5 : m >= 2 ? 2 : 1) * p;
  }
  function county(st) {
    var P = periods(), per = P[0];
    for (var q = 0; q < P.length; q++) if (P[q].v === st.per) per = P[q];
    var rate = st.mode === "r", k = st.met, rows = [];
    for (var ci = 0; ci < G.order.length; ci++) {
      var c = G.order[ci], arr = D.c[c] || [], t = [0, 0, 0, 0], ok = true;
      for (var i = per.i0; i <= per.i1; i++) { var a = arr[i]; if (!a) { ok = false; break; } for (var j = 0; j < 4; j++) t[j] += a[j]; }
      var pop = D.p[c] && D.p[c][per.i1];
      if (!ok || (rate && !pop)) { rows.push({ c: c, v: null }); continue; }
      var vals = { b: B(t), d: Dd(t), g: B(t) - Dd(t) };
      if (rate) for (var kk in vals) vals[kk] = r1(vals[kk] / pop * 1000);
      rows.push({ c: c, b: vals.b, d: vals.d, g: vals.g, v: vals[k] });
    }
    var have = rows.filter(function (r) { return r.v !== null; });
    have.sort(function (p, q) { return q.v - p.v; });
    var vs = have.map(function (r) { return r.v; });
    var mx = Math.max.apply(null, vs), mn = Math.min.apply(null, vs);
    var num = function (v, kk) { return rate ? (kk === "g" ? s1(v) : f1(v)) : (kk === "g" ? sg(v) : f(v)); };
    var lv = function (x) { return rate ? f1(x) : (x < 0 ? "−" : "") + f(x); };
    var colorOf, leg = [];
    if (k === "g") {
      var neg = Math.min(mn, rate ? -0.5 : -1);
      var stp = Math.max(rate ? 0.5 : 1, under(-neg / 3));  // 最深一格（≤ −3 格）一定有縣市，圖例不會有空的顏色
      var eps = rate ? 0.1 : 1;
      colorOf = function (v) { return v >= 0 ? RAMP.p : RAMP.d[Math.min(3, Math.floor(-v / stp + 1e-9))]; };
      if (mx >= 0) leg.push([RAMP.p, tr("0 以上", "0 or more", "0以上", "0 이상")]);  // 沒有縣市是自然增加時，不列這一格
      for (var b0 = 0; b0 < 4; b0++) leg.push([RAMP.d[b0], b0 === 3 ? "≤ " + lv(-3 * stp) : lv(-(b0 === 0 ? eps : b0 * stp)) + " – " + lv(-((b0 + 1) * stp - eps))]);
    } else {
      var lo, stp2, eps2 = rate ? 0.1 : 1;
      // 最深一格（≥ 第 4 格）一定有縣市，圖例不會有空的顏色
      if (rate) { lo = Math.floor(mn * 2) / 2; stp2 = Math.max(0.5, under((mx - lo) / 4)); }
      else { lo = 0; stp2 = Math.max(1, under(mx / 4)); }
      var ramp = RAMP[k];
      colorOf = function (v) { return ramp[Math.max(0, Math.min(4, Math.floor((v - lo) / stp2 + 1e-9)))]; };
      for (var b1 = 4; b1 >= 0; b1--) {
        var e0 = lo + b1 * stp2, e1 = lo + (b1 + 1) * stp2;
        leg.push([ramp[b1], b1 === 4 ? "≥ " + lv(e0) : b1 === 0 ? "< " + lv(e1) : lv(e0) + " – " + lv(e1 - eps2)]);
      }
    }
    var top = Math.max.apply(null, vs.map(Math.abs)) || 1, fills = {};
    have.forEach(function (r) { fills[r.c] = colorOf(r.v); });
    // 英文「Natural change」在 320 寬的手機放不下，窄的時候換成「Nat. change」
    var th = function (kk) { var t = rate ? SH[kk] : LB[kk]; if (kk === "g" && G.lang === "en") t = '<span class="nf">' + t + '</span><span class="ns">Nat. change</span>';
      return '<th class="n' + (kk === k ? " on" : "") + '">' + t + "</th>"; };
    var body = have.concat(rows.filter(function (r) { return r.v === null; })).map(function (r) {
      var me = r.c === G.me ? ' class="me"' : "";
      var sn = G.short && G.short[r.c];
      var nm = '<td><a href="' + G.urls[r.c] + '">' + (sn ? '<span class="nf">' + esc(G.names[r.c]) + '</span><span class="ns">' + esc(sn) + "</span>" : esc(G.names[r.c])) + "</a></td>";
      if (r.v === null) return "<tr" + me + ' data-c="' + r.c + '">' + nm + '<td class="n" colspan="3">' + tr("沒有資料", "No data", "データなし", "데이터 없음") + "</td></tr>";
      return "<tr" + me + ' data-c="' + r.c + '">' + nm + ["b", "d", "g"].map(function (kk) {
        var cls = "n" + (kk === k ? " on" : "") + (r[kk] < 0 ? " neg" : "");
        var bar = kk === k ? '<span class="cb"><i class="' + kk + '" style="width:' + (Math.abs(r[kk]) / top * 100).toFixed(1) + '%"></i></span>' : "";
        return '<td class="' + cls + '">' + bar + "<span>" + num(r[kk], kk) + "</span></td>";
      }).join("") + "</tr>";
    }).join("");
    var sub = EN ? LB[k] + (rate ? " per 1,000" : "") + ", " + per.sub
      : JA ? per.sub + "・" + (rate ? "千人あたり" : "") + LB[k]
        : KO ? per.sub + " · " + (rate ? "1,000명당 " : "") + LB[k]
          : per.sub + (rate ? "每千人" : "") + LB[k] + "比較";
    var unit = rate ? tr("每千人", "Per 1,000 people", "人口千人あたり", "인구 1,000명당") : tr("人", "People", "人", "명");
    return {
      sub: sub, fills: fills,
      legend: '<b class="lu">' + unit + "</b>" + leg.map(function (x) { return '<span><i style="background:' + x[0] + '"></i>' + x[1] + "</span>"; }).join(""),
      table: "<thead><tr><th>" + tr("縣市", "County", "県・市", "시·현") + "</th>" + th("b") + th("d") + th("g") + "</tr></thead><tbody>" + body + "</tbody>",
    };
  }
  // 離島方塊上的字：底色亮用深字，底色暗用白字
  function ink(h) { var n = parseInt(h.slice(1), 16), y = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255); return y > 150 ? "#1d2125" : "#ffffff"; }
  return { kpi: kpi, ytd: ytd, county: county, periods: periods, ml: ml, ink: ink };
}
// ───────────────────────── 共用到這裡 ─────────────────────────

function nice(lo, hi, n) {
  const raw = (hi - lo) / n || 1;
  const mg = 10 ** Math.floor(Math.log10(raw));
  const st = [1, 2, 2.5, 5, 10].map((s) => s * mg).find((v) => v >= raw - 1e-9);
  return [Math.floor(lo / st) * st, Math.ceil(hi / st) * st, st];
}
const pct = (x) => (Math.round(x * 100) / 100).toString();
const fN = (x) => {  // 千分位（不用正規表示式，比較快）
  const s = String(Math.round(Math.abs(x)));
  if (s.length < 4) return s;
  let o = "";
  for (let i = 0; i < s.length; i++) { if (i && (s.length - i) % 3 === 0) o += ","; o += s[i]; }
  return o;
};
const sgN = (v) => (v === 0 ? "0" : (v < 0 ? "−" : "+") + fN(v));
const ymL = (ym) => {
  const y = +ym.slice(0, 4), m = +ym.slice(5);
  return tr(`${y} 年 ${m} 月`, `${MON[m - 1]} ${y}`, `${y}年${m}月`, `${y}년 ${m}월`);
};

// 會隨寬度伸縮的折線／長條圖：線和長條畫在 SVG（拉伸也不變粗細），刻度、標籤、點用 HTML 疊上去，所以字永遠一樣大、不會留白
// xl：[[位置, 寬版字, 窄版字, 窄版第二行（年份）, class]]
function frame({ n, lo, hi, ticks, xl, tips, svg, over = "", cls = "", aria, unit = "" }) {
  const Y = (v) => (hi - v) / (hi - lo) * 100;
  const X = (i) => (i + 0.5) / n * 100;
  const grid = ticks.map((g) => `<line x1="0" x2="1000" y1="${pct(Y(g) * 10)}" y2="${pct(Y(g) * 10)}" class="${g === 0 && lo < 0 ? "z" : "g"}" vector-effect="non-scaling-stroke"/>`).join("");
  const yl = ticks.map((g) => `<span style="top:${pct(Y(g))}%">${g < 0 ? "−" + fN(g) : fN(g)}</span>`).join("");
  // sub：年份那一行；sub2：最窄手機隔月標時，年份改標的位置（和 sub 一樣就只寫一次）
  const em = (sub, sub2) => (sub2 === undefined || sub === sub2 ? (sub ? `<em>${sub}</em>` : "")
    : (sub ? `<em class="y1">${sub}</em>` : "") + (sub2 ? `<em class="y2">${sub2}</em>` : ""));
  const xs = xl.map(([i, wide, nar, sub, c, sub2]) => `<span${c ? ` class="${c}"` : ""} style="left:${pct(X(i))}%"><b class="xw">${wide}</b><b class="xn">${nar}${em(sub, sub2)}</b></span>`).join("");
  const w = 100 / n;
  const hits = tips.map((t, i) => (t ? `<b class="hit" tabindex="0" style="left:${pct(i * w)}%;width:${pct(w)}%" data-tip="${e(t)}"></b>` : "")).join("");
  const two = xl.some((x) => x[3]) ? " x2" : "";
  return `<div class="fc ${cls}${two}"><div class="fy" aria-hidden="true">${unit ? `<em class="fu">${unit}</em>` : ""}${yl}</div><div class="fp">`
    + `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="${e(aria)}">${grid}${svg}</svg>${over}${hits}<div class="ftip" hidden></div></div>`
    + `<div class="fx" aria-hidden="true">${xs}</div></div>`;
}
function linePath(vals, n, Y) {
  const X = (i) => (i + 0.5) / n * 1000;
  let d = "", pen = "M";
  vals.forEach((v, i) => {
    if (v === null || v === undefined) { pen = "M"; return; }
    d += `${pen}${pct(X(i))},${pct(Y(v) * 10)} `; pen = "L";
  });
  return d.trim();
}

// 出生與死亡趨勢的一個檢視（近12個月／近5年／歷年）
function trendView(months, d, mode) {
  const n = months.length;
  const b = months.map((mm) => (d[mm] ? births(d[mm]) : null)), dd = months.map((mm) => (d[mm] ? deaths(d[mm]) : null));
  const ni = b.map((x, i) => (x === null || dd[i] === null ? null : x - dd[i]));
  const vals = [...b, ...dd].filter((v) => v !== null);
  let [lo, hi, st] = nice(Math.min(...vals), Math.max(...vals), 5);
  const top = Math.max(b[n - 1] ?? 0, dd[n - 1] ?? 0);
  if ((hi - top) / (hi - lo) < 0.15) hi += st;  // 最後一點上面要放得下「死亡 17,393」這種數字
  if (lo < 0) lo = 0;
  const Y = (v) => (hi - v) / (hi - lo) * 100;
  const X = (i) => (i + 0.5) / n * 100;
  const ticks = []; for (let g = lo; g <= hi + 1e-9; g += st) ticks.push(Math.round(g));
  // x 軸：12 個月每個月都標；5 年、歷年只標每年 1 月（窄的時候歷年隔年標）
  const xl = [];
  months.forEach((mm, i) => {
    const y = +mm.slice(0, 4), m = +mm.slice(5);
    if (mode === "12") {
      // 最窄的手機隔月標（一定留最新一個月），年份改標在留下來的那個月下面
      const keep = (months.length - 1 - i) % 2 === 0;
      const prevKept = keep && months.slice(0, i).filter((_, j) => (months.length - 1 - j) % 2 === 0).pop();
      const y2 = keep && (!prevKept || +prevKept.slice(0, 4) !== y) ? String(y) : "";
      xl.push([i, `${y}/${String(m).padStart(2, "0")}`, S.EN ? MON[m - 1][0] : String(m), i === 0 || m === 1 ? String(y) : "", keep ? "" : "t", y2]);
    }
    else if (m === 1) xl.push([i, String(y), String(y), "", mode === "all" && y % 2 ? "odd" : ""]);
  });
  const tips = months.map((mm, i) => (b[i] === null ? "" : tr(
    `${ymL(mm)}：出生 ${fN(b[i])}、死亡 ${fN(dd[i])}、自然增減 ${sgN(ni[i])}`,
    `${ymL(mm)}: ${fN(b[i])} births, ${fN(dd[i])} deaths, natural change ${sgN(ni[i])}`,
    `${ymL(mm)}：出生 ${fN(b[i])}、死亡 ${fN(dd[i])}、自然増減 ${sgN(ni[i])}`,
    `${ymL(mm)}: 출생 ${fN(b[i])}, 사망 ${fN(dd[i])}, 자연 증감 ${sgN(ni[i])}`)));
  const last = n - 1;
  const dots = mode === "12" ? (cls, s) => s.map((v, i) => (v === null ? "" : `<i class="pt ${cls}" style="left:${pct(X(i))}%;top:${pct(Y(v))}%"></i>`)).join("")
    : (cls, s) => (s[last] === null ? "" : `<i class="pt ${cls}" style="left:${pct(X(last))}%;top:${pct(Y(s[last]))}%"></i>`);
  // 線尾的數字（死亡 17,393、出生 8,035）：放在最後一點的上面，靠右對齊；兩個太近就上下推開
  let yd = Y(dd[last]), yb = Y(b[last]);
  if (Math.abs(yd - yb) < 13) { if (yd <= yb) yb = yd + 13; else yd = yb + 13; }
  const endLab = (cls, y, txt) => `<span class="end ${cls}" style="top:${pct(y)}%;right:${pct(Math.max(0, 100 - X(last) - 0.6))}%">${txt}</span>`;
  const over = dots("d", dd) + dots("b", b)
    + endLab("d", yd, `${tr("死亡", "Deaths", "死亡", "사망")} ${fN(dd[last])}`) + endLab("b", yb, `${tr("出生", "Births", "出生", "출생")} ${fN(b[last])}`);
  const svg = `<path d="${linePath(dd, n, Y)}" class="ln d" vector-effect="non-scaling-stroke"/><path d="${linePath(b, n, Y)}" class="ln b" vector-effect="non-scaling-stroke"/>`;
  const aria = tr("每月出生、死亡人數折線圖", "Monthly births and deaths, line chart", "月別出生数・死亡数の折れ線グラフ", "월별 출생·사망 꺾은선 그래프");
  const line = frame({ n, lo, hi, ticks, xl, tips, svg, over, cls: "fl", aria, unit: tr("人", "", "人", "명") });
  // 自然增減長條：淡藍，最新一個月深藍並標數字
  const nv = ni.filter((v) => v !== null);
  let [lo2, hi2, st2] = nice(Math.min(0, ...nv), Math.max(0, ...nv), 3);
  const lastV = ni[last];
  if (lastV < 0 && (lastV - lo2) / (hi2 - lo2) < 0.24) lo2 -= st2;  // 最後一根長條下面要放得下數字
  if (lastV > 0 && (hi2 - lastV) / (hi2 - lo2) < 0.24) hi2 += st2;
  const Y2 = (v) => (hi2 - v) / (hi2 - lo2) * 100;
  const t2 = []; for (let g = lo2; g <= hi2 + 1e-9; g += st2) t2.push(Math.round(g));
  const bw = 1000 / n * (mode === "12" ? 0.62 : 0.7);
  const bars = ni.map((v, i) => (v === null ? "" : `<rect x="${pct((i + 0.5) / n * 1000 - bw / 2)}" y="${pct(Math.min(Y2(0), Y2(v)) * 10)}" width="${pct(bw)}" height="${pct(Math.max(0.5, Math.abs(Y2(v) - Y2(0)) * 10))}" class="bar${i === last ? " now" : ""}"/>`)).join("");
  const lx = X(last), ly = Y2(lastV);
  const vlab = `<span class="blab ${lastV < 0 ? "down" : "up"}${lx > 90 ? " r" : ""}" style="top:${pct(ly)}%;${lx > 90 ? "right:0" : `left:${pct(lx)}%`}">${sgN(lastV)}</span>`;
  const bar = frame({ n, lo: lo2, hi: hi2, ticks: t2, xl, tips, svg: bars, over: vlab, cls: "fb", aria: tr("每月自然增減長條圖", "Monthly natural change, bar chart", "月別自然増減の棒グラフ", "월별 자연 증감 막대그래프") });
  return `${line}<p class="nl">${tr("自然增減（人）", "Natural change", "自然増減（人）", "자연 증감(명)")}</p>${bar}`;
}

// 每月出生／死亡／自然增減：近三年比較（今年用項目色、去年灰、前年灰虛線）
function yearsChart(d, y, key, title) {
  const fn = key === "b" ? births : key === "d" ? deaths : (a) => births(a) - deaths(a);
  const k2 = (yy, m) => `${yy}-${String(m).padStart(2, "0")}`;
  const yrs = [y, y - 1, y - 2].filter((yy) => [...Array(12)].some((_, i) => d[k2(yy, i + 1)]));
  const ser = yrs.map((yy) => [...Array(12)].map((_, i) => (d[k2(yy, i + 1)] ? fn(d[k2(yy, i + 1)]) : null)));
  const vals = ser.flat().filter((v) => v !== null);
  const [lo, hi, st] = nice(Math.min(...vals), Math.max(...vals), 4);
  const Y = (v) => (hi - v) / (hi - lo) * 100, X = (i) => (i + 0.5) / 12 * 100;
  const ticks = []; for (let g = lo; g <= hi + 1e-9; g += st) ticks.push(Math.round(g));
  const cs = ["y0", "y1", "y2"];
  const svg = ser.map((s, k) => `<path d="${linePath(s, 12, Y)}" class="ln ${cs[k]}" vector-effect="non-scaling-stroke"/>`).reverse().join("");
  const over = ser.map((s, k) => s.map((v, i) => (v === null ? "" : `<i class="pt ${cs[k]}" style="left:${pct(X(i))}%;top:${pct(Y(v))}%"></i>`)).join("")).reverse().join("");
  const xl = [...Array(12)].map((_, i) => [i, tr(`${i + 1}月`, MON[i], `${i + 1}月`, `${i + 1}월`), S.EN ? MON[i][0] : String(i + 1), "", i % 2 ? "t" : ""]);  // 最窄的手機只標單數月
  const word = { b: tr("出生", "births", "出生", "출생"), d: tr("死亡", "deaths", "死亡", "사망"), g: tr("自然增減", "natural change", "自然増減", "자연 증감") }[key];
  const fm = key === "g" ? sgN : fN;
  const tips = [...Array(12)].map((_, i) => {
    const parts = yrs.map((yy, k) => (ser[k][i] === null ? "" : `${yy}${tr(" 年 ", ": ", "年 ", "년: ")}${fm(ser[k][i])}`)).filter((x) => x);
    return parts.length ? tr(`${i + 1} 月${word}：`, `${MON[i]} ${word}: `, `${i + 1}月の${word}：`, `${i + 1}월 ${word}: `) + parts.join(tr("、", ", ", "、", ", ")) : "";
  });
  const legend = `<p class="lg">${yrs.map((yy, k) => `<span><i class="lk ${cs[k]}"></i>${yy}${tr(" 年", "", "年", "년")}</span>`).join("")}</p>`;
  const aria = tr(`${title.replace(/<[^>]+>/g, "")}折線圖`, `${title.replace(/<[^>]+>/g, "")} (line chart)`, `${title.replace(/<[^>]+>/g, "")}の折れ線グラフ`, `${title.replace(/<[^>]+>/g, "")} 꺾은선 그래프`);
  const col = { b: "var(--birth-ln)", d: "var(--death)", g: "var(--ni)" }[key];
  return `<section class="box yc yc-${key}" style="--c0:${col}"><h2>${title}</h2>${legend}${frame({ n: 12, lo, hi, ticks, xl, tips, svg, over, cls: "fy3", aria })}</section>`;
}

function pageBody(name, data, pop, shapes, prefix) {
  const d = data[name];
  const months = Object.keys(d).sort();
  const last = months[months.length - 1];
  const y = +last.slice(0, 4), m = +last.slice(5);
  const J = pageJSON(data, pop, name, prefix);
  const A = bx(J, J.g);
  const L = J.m.length - 1;

  // 上面一排：縣市、月份、口徑、資料來源
  const opt = (c, url) => `<option value="${url}"${c === name ? " selected" : ""}>${e(cname(c))}</option>`;
  const cpick = `<span class="sel"><select id="cpick" aria-label="${tr("選縣市", "Choose county", "県・市を選択", "시·현 선택")}">${opt("全台", prefix || "./")}`
    + REGIONS.map(([r, cs]) => `<optgroup label="${tr(r, REGIONS_EN[r], r, REGIONS_KO[r])}">${cs.map((c) => opt(c, `${prefix}${SLUG[c]}/`)).join("")}</optgroup>`).join("")
    + "</select></span>";
  const mopts = J.m.slice(-36).reverse().map((mm) => `<option value="${mm}"${mm === last ? " selected" : ""}>${A.ml(mm)}</option>`).join("");
  const mpick = `<span class="sel"><select id="mpick" aria-label="${tr("選月份", "Choose month", "月を選択", "월 선택")}">${mopts}</select></span>`;
  const bar = `<div class="bxbar"><div class="sels">${cpick}${mpick}</div><div class="meta"><span>${tr("統計依戶籍登記月份", "By month of registration", "戸籍登録月で集計", "호적 등록 월 기준")}</span>`
    + `<a href="${SRC_URL}" target="_blank" rel="noopener">${tr("資料來源與口徑", "Source and definitions", "出典と定義", "출처와 기준")}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></div></div>`;

  const kpi = `<h2 class="kh">${tr("當月概況", "This month", "当月の概況", "이달의 현황")}<span id="kmon">${A.ml(last)}</span></h2>`
    + `<section class="box kpi"><div class="kcols" id="kcols">${A.kpi(L)}</div></section>`;
  const ytd = `<section class="box ytd" id="ybox">${A.ytd(L)}</section>`;

  // 出生與死亡趨勢
  const gap = births(d[last]) - deaths(d[last]);
  const lead = gap < 0
    ? tr(`${m} 月死亡比出生多 ${fN(-gap)} 人`, `${MON[m - 1]}: ${fN(-gap)} more deaths than births`, `${m}月は死亡が出生より${fN(-gap)}人多い`, `${m}월 사망이 출생보다 ${fN(-gap)}명 많음`)
    : gap > 0
      ? tr(`${m} 月出生比死亡多 ${fN(gap)} 人`, `${MON[m - 1]}: ${fN(gap)} more births than deaths`, `${m}月は出生が死亡より${fN(gap)}人多い`, `${m}월 출생이 사망보다 ${fN(gap)}명 많음`)
      : tr(`${m} 月出生和死亡一樣多`, `${MON[m - 1]}: births equal deaths`, `${m}月は出生と死亡が同数`, `${m}월 출생과 사망이 같음`);
  const views = [
    ["12", tr("近12個月", "12 months", "直近12か月", "최근 12개월"), months.slice(-12)],
    ["5", tr("近 5 年", "5 years", "直近5年", "최근 5년"), months.slice(-60)],
    ["all", tr("歷年", "All years", "全期間", "전체"), months],
  ];
  const seg = `<div class="seg" role="group" aria-label="${tr("期間", "Period", "期間", "기간")}">${views.map(([k, lab], i) => `<button type="button" data-v="${k}" aria-pressed="${i === 0}">${lab}</button>`).join("")}</div>`;
  const trend = `<section class="box trend" id="trend"><div class="th"><div><h2>${tr("出生與死亡趨勢", "Births and deaths", "出生と死亡の推移", "출생과 사망 추이")}</h2><p class="lead">${lead}</p></div>${seg}</div>`
    + `<p class="lg"><span><i class="lk b"></i>${tr("出生人數", "Births", "出生数", "출생아 수")}</span><span><i class="lk d"></i>${tr("死亡人數", "Deaths", "死亡数", "사망자 수")}</span></p>`
    + views.map(([k, , ms], i) => `<div class="tv" data-v="${k}"${i ? " hidden" : ""}>${trendView(ms, d, k)}</div>`).join("") + "</section>";

  const sep = tr("｜", " | ", "｜", " | ");
  const three = tr("近三年比較", "last three years", "直近3年の比較", "최근 3년 비교");
  const t2 = (a) => `<span class="h2m">${a}</span><span class="sep">${sep}</span><span class="h2s">${three}</span>`;
  const yb = yearsChart(d, y, "b", t2(tr("每月出生人數", "Monthly births", "月別出生数", "월별 출생아 수")));
  const yd = yearsChart(d, y, "d", t2(tr("每月死亡人數", "Monthly deaths", "月別死亡数", "월별 사망자 수")));
  const yg = yearsChart(d, y, "g", t2(tr("每月自然增減", "Monthly natural change", "月別自然増減", "월별 자연 증감")));

  // 歷年年度統計（Shane 2026-12-06）：每年出生、死亡、自然增減，新的年份在上面；今年還沒滿 12 個月就註明到幾月
  const yrs = new Map();
  for (const mm of months) {
    const a = d[mm];
    if (!a) continue;
    const k = mm.slice(0, 4), t = yrs.get(k) || [0, 0, 0, 0];
    t[0] += births(a); t[1] += deaths(a); t[2]++; t[3] = +mm.slice(5);
    yrs.set(k, t);
  }
  const part = (yy, t) => tr(`1～${t[3]} 月`, `Jan–${MON[t[3] - 1]}`, `1～${t[3]}月`, `1~${t[3]}월`);
  const py = [...yrs].find(([, t]) => t[2] < 12);
  const alead = py ? `<p class="lead">${tr(`${py[0]} 年為 ${part(...py)}累計`, `${py[0]} covers ${part(...py)}`, `${py[0]}年は${part(...py)}の累計`, `${py[0]}년은 ${part(...py)} 누계`)}</p>` : "";
  // 寬的螢幕：出生、死亡兩欄加長條（同一把尺，看得出出生變少、死亡變多），手機只有數字
  const atop = Math.max(1, ...[...yrs.values()].flatMap((t) => [t[0], t[1]]));
  const abar = (v, k) => `<td class="n bar"><span class="cb"><i class="${k}" style="width:${(v / atop * 100).toFixed(1)}%"></i></span><span>${fN(v)}</span></td>`;
  const arows = [...yrs].sort((p, q) => (p[0] < q[0] ? 1 : -1)).map(([yy, t]) =>
    `<tr><td>${tr(yy + " 年", yy, yy + "年", yy + "년")}${t[2] < 12 ? `<small class="pm">${part(yy, t)}</small>` : ""}</td>`
    + `${abar(t[0], "b")}${abar(t[1], "d")}<td class="n">${sgN(t[0] - t[1])}</td></tr>`).join("");
  const ng = S.EN ? '<span class="nf">Natural change</span><span class="ns">Nat. change</span>' : tr("自然增減", "", "自然増減", "자연 증감");
  const ann = `<section class="box ann" id="ann"><h2>${tr("歷年出生與死亡人數", "Births and deaths by year", "年別の出生数・死亡数", "연도별 출생·사망자 수")}</h2>${alead}`
    + `<div class="ctw"><table class="ct at"><thead><tr><th>${tr("年份", "Year", "年", "연도")}</th><th class="n">${tr("出生人數", "Births", "出生数", "출생아 수")}</th>`
    + `<th class="n">${tr("死亡人數", "Deaths", "死亡数", "사망자 수")}</th><th class="n">${ng}</th></tr></thead><tbody>${arows}</tbody></table></div></section>`;

  // 各縣市比較：預設今年累計、出生、每千人比率（Shane 2026-12-05 選的）
  const cv = A.county({ per: "ytd", met: "b", mode: "r" });
  const paths = Object.entries(shapes.counties).filter(([c]) => SLUG[c]).map(([c, p]) =>
    `<path d="${p}" data-c="${c}" data-n="${e(cname(c))}" data-u="${prefix}${SLUG[c]}/" tabindex="0"${c === name ? ' class="me"' : ""} style="fill:${cv.fills[c] || "var(--chip)"}"/>`).join("");
  const isl = ISLANDS.map(([c, yy]) => {
    const fl = cv.fills[c];
    return `<rect x="24" y="${yy}" width="170" height="90" rx="12" class="isl${c === name ? " me" : ""}" data-c="${c}" data-n="${e(cname(c))}" data-u="${prefix}${SLUG[c]}/" tabindex="0" style="fill:${fl || "var(--chip)"}"/>`
      + `<text x="109" y="${yy + 53}" text-anchor="middle" style="fill:${fl ? A.ink(fl) : "var(--fg)"}">${tr(c.slice(0, 2), cname(c), c.slice(0, 2), C.ko.ISLAND_SHORT[c])}</text>`;
  }).join("");
  const popt = A.periods().map((p, i) => `<option value="${p.v}"${i ? "" : " selected"}>${p.lab}</option>`).join("");
  const mets = [["b", tr("出生人數", "Births", "出生数", "출생아 수")], ["d", tr("死亡人數", "Deaths", "死亡数", "사망자 수")], ["g", tr("自然增減", "Natural change", "自然増減", "자연 증감")]];
  const cbox = `<section class="box cbox" id="cbox"><div class="ch"><div><h2>${tr("各縣市比較", "By county", "県・市別の比較", "시·현별 비교")}</h2><p class="lead" id="csub">${cv.sub}</p></div>`
    + `<div class="cctl"><label class="per"><span>${tr("期間：", "Period:", "期間：", "기간:")}</span><span class="sel"><select id="cper">${popt}</select></span></label>`
    + `<span class="sel"><select id="cmet" aria-label="${tr("項目", "Measure", "項目", "항목")}">${mets.map(([k, l]) => `<option value="${k}"${k === "b" ? " selected" : ""}>${l}</option>`).join("")}</select></span>`
    + `<div class="seg" id="cmode" role="group" aria-label="${tr("單位", "Unit", "単位", "단위")}"><button type="button" data-v="n" aria-pressed="false">${tr("人數", "Count", "人数", "인원")}</button>`
    + `<button type="button" data-v="r" aria-pressed="true">${tr("每千人比率", "Per 1,000", "千人あたり", "1,000명당")}</button></div></div></div>`
    + `<div class="cb2"><div class="cmap"><svg class="tmap" viewBox="0 0 ${shapes.width} ${shapes.height}" role="img" aria-label="${tr("各縣市地圖", "Map by county", "県・市別の地図", "시·현별 지도")}">${paths}${isl}</svg>`
    + `<div class="mleg" id="mleg">${cv.legend}</div></div><div class="ctw"><table class="ct" id="ctab">${cv.table}</table></div></div></section>`;

  return { last, y, m, html: `${bar}${kpi}${ytd}${trend}<div class="two">${yb}${yd}</div>${yg}${ann}${cbox}`, json: JSON.stringify(J) };
}

// 頁面資料（瀏覽器換月份、換縣市條件用）：最近 60 個月
function pageJSON(data, pop, name, prefix) {
  const months = Object.keys(data["全台"]).sort().slice(-60);
  const pack = (dd) => months.map((mm) => (dd[mm] === undefined ? null : dd[mm]));
  const c = {}, p = {}, names = {}, urls = {}, short = {};
  for (const [k, slug] of COUNTIES) {
    c[k] = pack(data[k] || {});
    p[k] = months.map((mm) => (pop[k] && pop[k][mm] !== undefined ? pop[k][mm] : null));
    names[k] = cname(k); urls[k] = `${prefix}${slug}/`;
    if (/ County$/.test(names[k])) short[k] = names[k].replace(/ County$/, " Co.");  // 手機上的表格放不下 Hsinchu County
  }
  return { m: months, t: pack(data[name]), c, p, g: { lang: S.LANG, me: name, order: COUNTIES.map(([k]) => k), names, urls, short } };
}
export function pageData(data, pop, name, slug) {
  return JSON.stringify(pageJSON(data, pop, name, slug ? "../" : ""));
}

// 回傳 { title, desc, url, wrap（<div class="wrap">…</div>）, json（bd-data） }
export function page(shapes, data, pop, name, slug) {
  const prefix = slug ? "../" : "";
  const { last, y, m, html, json } = pageBody(name, data, pop, shapes, prefix);
  const a = data[name][last];
  const ys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].slice(0, m).map((i) => data[name][`${y}-${String(i).padStart(2, "0")}`]);
  const cy = m > 1 && ys.every((x) => x) ? [0, 1, 2, 3].map((j) => ys.reduce((s, r) => s + r[j], 0)) : null;
  const path = `births/${slug ? slug + "/" : ""}`;
  const url = `${SITE}/${PREFIX[S.LANG]}${path}`;
  const L_ = ymL(last);
  let title, desc, foot, where;
  if (S.EN) {
    where = name === "全台" ? "Taiwan" : `${cname(name)}, Taiwan`;
    title = `${where} Births and Deaths | Yearly and Monthly Statistics`;  // Shane 2026-12-06：標題不放會過時的月份和數字
    desc = `Taiwan vital statistics from the Ministry of the Interior: ${where} recorded ${fN(births(a))} births and ${fN(deaths(a))} deaths `
      + `in ${L_}.` + (cy ? ` Jan–${MON[m - 1]} ${y}: ${fN(births(cy))} births, ${fN(deaths(cy))} deaths.` : "")
      + " Natural change (births minus deaths), comparison with the past two years, and a county map.";
    foot = "<div>Department of Household Registration, Ministry of the Interior | Natural change = births − deaths, not counting migration. Per 1,000 = people in the period ÷ population at the end of the period × 1,000.</div>\n"
      + "    <div>Source: Department of Household Registration, Ministry of the Interior, open data (monthly births and deaths "
      + "by village, added up here by county and for all of Taiwan; March 2022, missing from the village data, is the official 2022 annual total minus the other 11 months). Figures are by month of registration, not the month "
      + "of birth or death. Checked daily; usually published early in the following month.</div>\n"
      + "    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    where = name === "全台" ? "台湾" : `台湾・${cname(name)}`;
    title = `${where}の出生数・死亡数｜年次統計と最新月報`;
    desc = `内政部戸政司の最新統計：${L_}の${where}の出生数は ${fN(births(a))}人、死亡数は ${fN(deaths(a))}人。`
      + (cy ? `${y}年1～${m}月の累計は出生 ${fN(births(cy))}人、死亡 ${fN(deaths(cy))}人。` : "")
      + "自然増減（出生－死亡）、過去2年との比較、県・市別の地図。";
    foot = "<div>内政部戸政司｜自然増減＝出生－死亡、人口移動は含みません。千人あたり＝期間内の人数 ÷ 期末人口 × 1,000。</div>\n"
      + "    <div>出典：内政部戸政司オープンデータ「動態資料統計表」（村里別の毎月の出生数・死亡数を、本サイトで県・市別と台湾全体に集計。村里別データにない2022年3月は、戸政司の2022年年間統計から他の11か月を引いた値）。"
      + "数値は戸籍登録の月によるもので、実際に出生・死亡した月ではありません。毎日確認しており、通常は翌月上旬に前月分が発表されます。</div>\n"
      + `    <div>${C.ja.FOOT}</div>`;
  } else if (S.KO) {
    where = name === "全台" ? "대만" : `대만 ${cname(name)}`;
    title = `${where} 출생·사망자 수 | 연도별 통계와 최신 월간 통계`;
    desc = `내정부 호정사 최신 통계: ${L_} ${where}의 출생아 수는 ${fN(births(a))}명, 사망자 수는 ${fN(deaths(a))}명.`
      + (cy ? ` ${y}년 1~${m}월 누계는 출생 ${fN(births(cy))}명, 사망 ${fN(deaths(cy))}명.` : "")
      + " 자연 증감(출생−사망), 최근 2년과의 비교, 시·현별 지도.";
    foot = "<div>내정부 호정사 | 자연 증감 = 출생 − 사망, 인구 이동은 포함하지 않습니다. 1,000명당 = 기간 내 인원 ÷ 기간 말 인구 × 1,000.</div>\n"
      + "    <div>출처: 내정부 호정사 공공데이터 「동태자료통계표」(촌리별 월간 출생·사망자 수를 이 사이트에서 시·현별과 대만 전체로 합산. 촌리별 자료에 없는 2022년 3월은 호정사 2022년 연간 통계에서 나머지 11개월을 뺀 값). "
      + "수치는 호적 등록 월 기준이며 실제 출생·사망 월이 아닙니다. 매일 확인하며, 보통 다음 달 초에 전월분이 발표됩니다.</div>\n"
      + `    <div>${C.ko.FOOT}</div>`;
  } else {
    where = name === "全台" ? "台灣" : name;
    title = `${where}出生與死亡人數｜歷年統計與最新月報`;
    desc = `內政部戶政司最新統計：${L_}${name === "全台" ? "全台" : name}出生 ${fN(births(a))} 人、`
      + `死亡 ${fN(deaths(a))} 人。` + (cy ? `${y} 年 1～${m} 月累計出生 ${fN(births(cy))} 人、死亡 ${fN(deaths(cy))} 人。` : "")
      + "自然增減（出生減死亡）、跟前兩年比較、各縣市地圖。";
    foot = "<div>內政部戶政司｜自然增減＝出生－死亡，不含人口遷移；每千人比率＝期間內人數 ÷ 期末人口 × 1,000。</div>\n"
      + "    <div>資料來源：內政部戶政司開放資料「動態資料統計表」（各村里每月出生、死亡數，本站加總成縣市與全台；村里資料缺的 2022 年 3 月，用戶政司 2022 年全年統計減去其他 11 個月）。"
      + "數字依戶籍登記月份計算，不是實際出生或死亡的月份；每天檢查一次，通常每月上旬公布上個月。</div>\n"
      + "    <div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>";
  }
  const wrap = `<div class="wrap">
  ${html}
  <footer id="src">
    ${foot}
  </footer>
</div>`;
  return { title, desc, url, wrap, json };
}

export const SLUGS = SLUG;
export const BX = bx;  // 瀏覽器端小程式要用它的原始碼（births_assets.js）
