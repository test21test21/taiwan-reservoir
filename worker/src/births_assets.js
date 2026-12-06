// 出生死亡頁（2026-12 改版）的樣式和小程式：上線時取代靜態頁裡原本出生頁那一段 <style> 和最後那一段 <script>。
import { BX } from "./births_page.js";

// 出生紅 e15759、死亡青綠 76b7b2、自然增減藍 4e79a7（深色模式用淡一點的同色）；近三年比較：今年用項目色、去年灰、前年灰虛線
export const CSS = `<style>
/* 出生死亡頁（2026-12 照 Shane 的版型圖）：出生紅、死亡青綠、自然增減藍；近三年比較今年用項目色、去年灰、前年灰虛線 */
:root { --birth:#e15759; --birth-ln:#e15759; --death:#76b7b2; --ni:#4e79a7; --ni-op:.42; --y1:#bab0ac; --y2:#bab0ac; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --birth:#ee7a7c; --birth-ln:#ee7a7c; --death:#8ccbc6; --ni:#7aa6d6; --ni-op:.55; } }
:root[data-theme="dark"] { --birth:#ee7a7c; --birth-ln:#ee7a7c; --death:#8ccbc6; --ni:#7aa6d6; --ni-op:.55; }
.wrap { max-width:1840px; padding-inline:max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); }
.wrap .box { margin-top:16px; min-width:0; }
.wrap h2 { font-size:19px; margin:0; line-height:1.35; }
.dot { width:11px; height:11px; border-radius:50%; display:inline-block; flex:none; }
.dot.b { background:var(--birth); } .dot.d { background:var(--death); } .dot.g { background:var(--ni); }
/* 下拉選單（縣市、月份、期間、項目） */
.sel { position:relative; display:inline-flex; min-width:0; }
.sel select { appearance:none; -webkit-appearance:none; font:inherit; font-size:16px; font-weight:500; color:var(--fg); background:var(--surface); border:1px solid var(--line-strong, #c9ccd0); border-radius:10px; padding:6px 36px 6px 14px; cursor:pointer; max-width:100%; }
.sel::after { content:""; position:absolute; right:15px; top:50%; width:7px; height:7px; border-right:2px solid var(--fg); border-bottom:2px solid var(--fg); transform:translateY(-70%) rotate(45deg); pointer-events:none; }
.sel select:hover { border-color:var(--fg); }
/* 最上面一排：縣市、月份｜統計依戶籍登記月份｜資料來源與口徑 */
.bxbar { display:flex; flex-wrap:wrap; align-items:center; gap:10px 18px; margin:6px 0 0; }
.bxbar .sels { display:flex; gap:10px; min-width:0; max-width:100%; }
.bxbar .sels .sel { flex:0 1 auto; }
.bxbar .sels .sel:last-child { flex-shrink:0; }
.bxbar .sels select { width:100%; min-width:0; text-overflow:ellipsis; }
@media (max-width:420px) { .bxbar .sels { gap:8px; } .bxbar .sel select { font-size:15px; padding:6px 28px 6px 10px; } .bxbar .sel::after { right:11px; } }
.bxbar .meta { flex:1 1 auto; display:flex; align-items:center; justify-content:space-between; gap:6px 16px; flex-wrap:wrap; font-size:15px; }
.bxbar .meta > * { white-space:nowrap; }
.bxbar .meta a { display:inline-flex; align-items:center; gap:5px; color:var(--ni); font-weight:500; text-decoration:none; }
.bxbar .meta a:hover { text-decoration:underline; }
.bxbar .meta svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
/* 當月概況 */
.wrap .kh { display:flex; align-items:baseline; gap:12px; margin:22px 0 0; font-size:23px; }
.kh span { font-size:17px; font-weight:500; }
.wrap .kpi { margin-top:10px; container-type:inline-size; }
.kcols { display:grid; grid-template-columns:1fr 1fr; gap:14px 16px; }
.kc { min-width:0; display:flex; flex-direction:column; }
.kc-g { grid-column:1 / -1; border-top:1px solid var(--line); padding-top:14px; }
.kl { display:flex; align-items:center; gap:8px; font-size:16px; font-weight:700; white-space:nowrap; }
.kv { font-size:min(30px, 9cqi); font-weight:700; line-height:1.15; margin-top:4px; white-space:nowrap; }
.kv small { font-size:min(17px, 5.2cqi); font-weight:500; margin-left:4px; }
.kr { font-size:15px; margin-top:4px; white-space:nowrap; }
.ks { margin-top:10px; padding-top:10px; border-top:1px solid var(--line); font-size:14px; display:flex; flex-direction:column; gap:0 18px; }
.ks span { white-space:nowrap; }
.kno { margin:0; color:var(--muted); }
/* 手機兩欄：「較去年同月 −15.0%」維持一行，最窄的手機把字縮小一點 */
@container (max-width:300px) { .kc-b .kr, .kc-d .kr { font-size:14px; } }
@container (max-width:272px) { .kc-b .kr, .kc-d .kr { font-size:13px; } }
@container (min-width:420px) { .ks { flex-direction:row; flex-wrap:wrap; } .kv { font-size:36px; } }
@container (min-width:800px) {
  .kcols { grid-template-columns:1fr 1fr 1fr; gap:0; }
  .kc { padding:0 24px; border-left:1px solid var(--line); }
  .kc:first-child { padding-left:4px; border-left:0; }
  .kc-g { grid-column:auto; border-top:0; padding-top:0; }
  .kv { font-size:clamp(36px,4.2cqi,48px); }
  .kr { font-size:16px; } .ks { font-size:15px; }
}
/* 今年累計 */
.wrap .ytd { container-type:inline-size; padding-block:14px; }
.wrap .yt { font-size:17px; white-space:nowrap; }
.yt .yp { font-weight:500; }
.yis { display:grid; gap:10px; margin-top:10px; }
.yi { min-width:0; }
.yl { display:flex; align-items:center; gap:6px; font-size:15px; font-weight:700; white-space:nowrap; }
.yl b { font-size:20px; margin-left:4px; }
.yl small { font-size:14px; font-weight:500; }
.yr { font-size:14px; margin:2px 0 0 17px; white-space:nowrap; }
@container (min-width:720px) {
  .yis { grid-template-columns:repeat(3, 1fr); gap:0; }
  .yi { padding:0 20px; border-left:1px solid var(--line); }
  .yi:first-child { padding-left:0; border-left:0; }
}
@container (min-width:720px) and (max-width:900px) { .yi { padding:0 14px; } .yr { font-size:13px; } }
@container (min-width:1180px) {
  .yw { display:grid; grid-template-columns:auto 1fr; align-items:center; column-gap:20px; }
  .yis { margin-top:0; }
  .yi:first-child { padding-left:20px; border-left:1px solid var(--line); }
}
/* 區塊標題列：左邊標題，右邊切換鈕 */
.th, .ch { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-start; gap:10px 16px; }
.wrap .lead { font-size:15px; color:var(--fg); margin:4px 0 0; }
.seg { display:inline-flex; border:1px solid var(--line-strong, #c9ccd0); border-radius:10px; overflow:hidden; flex:none; }
.seg button { font:inherit; font-size:15px; border:0; background:none; color:var(--fg); padding:6px 16px; cursor:pointer; white-space:nowrap; }
.seg button + button { border-left:1px solid var(--line-strong, #c9ccd0); }
.seg button[aria-pressed="true"] { background:var(--chip); font-weight:700; box-shadow:inset 0 0 0 1.5px var(--fg); border-radius:9px; }
@container (max-width:420px) { .seg button { padding:6px 11px; font-size:14px; } .wrap .lead { font-size:14px; } }
/* 圖例 */
.lg { display:flex; flex-wrap:wrap; justify-content:center; gap:4px 22px; margin:10px 0 2px; font-size:14px; color:var(--fg); }
.lg span { display:inline-flex; align-items:center; gap:7px; white-space:nowrap; }
.lk { position:relative; width:26px; height:0; border-top:2.5px solid; display:inline-block; }
.lk::after { content:""; position:absolute; left:50%; top:-5.75px; width:9px; height:9px; margin-left:-4.5px; border-radius:50%; background:currentColor; }
.lk.b { border-color:var(--birth-ln); color:var(--birth-ln); }
.lk.d { border-color:var(--death); color:var(--death); }
.lk.y0 { border-color:var(--c0); color:var(--c0); }
.lk.y1 { border-color:var(--y1); color:var(--y1); }
.lk.y2 { border-top-style:dashed; border-color:var(--y2); color:var(--y2); }
.lk.y2::after { background:var(--surface); border:2px solid var(--y2); box-sizing:border-box; }
@container (max-width:380px) { .lg { gap:4px 12px; } .lk { width:18px; } .lg span { gap:5px; } }
@container (max-width:300px) { .lg { gap:4px 9px; font-size:13px; } .lk { width:16px; } .lg span { gap:4px; } }
/* 會伸縮的圖：左邊刻度、中間圖、下面月份 */
.fc { position:relative; display:grid; grid-template-columns:var(--yw, 54px) minmax(0, 1fr); grid-template-rows:var(--h, 200px) auto; margin-top:16px; container-type:inline-size; }
.fy { position:relative; }
.fy span { position:absolute; right:9px; transform:translateY(-50%); font-size:12px; color:var(--muted); white-space:nowrap; line-height:1; }
.fy .fu { position:absolute; right:9px; top:-26px; font-style:normal; font-size:12px; color:var(--muted); line-height:1; }
/* 最窄的手機：刻度欄窄一點、刻度字小一點，x 軸「11」「12」不會黏在一起 */
@container (max-width:300px) { .fc { --yw:46px; } .fy span, .fy .fu { right:6px; font-size:11px; } }
.fx em.y2 { display:none; }
@container (max-width:300px) { .fx .t { display:none; } .fx em.y1 { display:none; } .fx em.y2 { display:block; font-size:11px; } }
.fp { position:relative; }
.fp svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; display:block; }
.fp .g { stroke:var(--line); stroke-width:1; }
.fp .z { stroke:var(--muted); stroke-width:1; }
.fp .ln { fill:none; stroke-width:2.5; stroke-linejoin:round; stroke-linecap:round; }
.fp .ln.b { stroke:var(--birth-ln); } .fp .ln.d { stroke:var(--death); }
.fp .ln.y0 { stroke:var(--c0); stroke-width:3; } .fp .ln.y1 { stroke:var(--y1); stroke-width:2; } .fp .ln.y2 { stroke:var(--y2); stroke-width:2; stroke-dasharray:6 4; }
.pt { position:absolute; width:9px; height:9px; margin:-6.5px 0 0 -6.5px; border-radius:50%; border:2px solid var(--surface); pointer-events:none; }
.pt.b { background:var(--birth-ln); } .pt.d { background:var(--death); }
.pt.y0 { background:var(--c0); } .pt.y1 { background:var(--y1); }
.pt.y2 { background:var(--surface); border-color:var(--y2); width:5px; height:5px; margin:-4.5px 0 0 -4.5px; }
.fy3 .pt.y1 { width:6px; height:6px; margin:-5px 0 0 -5px; }
.end { position:absolute; transform:translateY(-100%); margin-top:-9px; font-size:15px; font-weight:700; white-space:nowrap; pointer-events:none; text-shadow:0 0 3px var(--surface), 0 0 3px var(--surface), 0 0 3px var(--surface); }
.end.b { color:var(--birth-ln); } .end.d { color:var(--death); }
.fp .bar { fill:var(--ni); fill-opacity:var(--ni-op); }
.fp .bar.now { fill-opacity:1; }
.blab { position:absolute; font-size:15px; font-weight:700; color:var(--ni); white-space:nowrap; pointer-events:none; transform:translateX(-50%); }
.blab.down { margin-top:4px; } .blab.up { transform:translate(-50%,-100%); margin-top:-4px; }
.blab.r { transform:none; } .blab.r.up { transform:translateY(-100%); }
.fx { grid-column:2; position:relative; height:22px; }
.fx span { position:absolute; top:5px; transform:translateX(-50%); font-size:12px; color:var(--muted); white-space:nowrap; line-height:1.3; text-align:center; }
.fx b { font-weight:400; }
.fx em { display:block; font-style:normal; }
.fx .xw { display:none; }
.x2 .fx { height:40px; }
.trend, .yc { container-type:inline-size; }
.fl { --h:190px; margin-top:30px; } .fb { --h:120px; } .fy3 { --h:170px; }
@container (min-width:600px) { .fl { --h:230px; } .fb { --h:140px; } .fy3 { --h:190px; } }
@container (min-width:780px) { .fx .xw { display:inline; } .fx .xn { display:none; } .x2 .fx { height:22px; } }
@container (max-width:560px) { .fx .odd { display:none; } }
.hit { position:absolute; top:0; bottom:0; cursor:pointer; }
.hit:hover, .hit:focus, .hit.on { background:var(--fg); opacity:.06; outline:none; }
.ftip { position:absolute; top:-8px; z-index:5; transform:translateY(-100%); background:var(--surface); color:var(--fg); border:1px solid var(--line-strong, #c9ccd0); border-radius:8px; padding:5px 10px; font-size:13px; white-space:nowrap; box-shadow:0 4px 14px rgba(0,0,0,.12); pointer-events:none; }
.nl { margin:16px 0 0; font-size:15px; font-weight:700; }
.trend .fb { margin-top:10px; }
.tv[hidden] { display:none; }
/* 近三年比較：出生、死亡並排；手機上標題分兩行（每月出生人數／近三年比較） */
@container (max-width:480px) { .yc h2 .sep { display:none; } .yc h2 .h2s { display:block; font-size:15px; font-weight:500; } }
.two { display:grid; gap:0 16px; }
@media (min-width:900px) { .two { grid-template-columns:1fr 1fr; } }
/* 各縣市比較 */
.cctl { display:flex; flex-wrap:wrap; align-items:center; gap:10px 12px; }
.cctl .per { display:inline-flex; align-items:center; gap:6px; font-size:15px; font-weight:700; white-space:nowrap; }
.cbox { container-type:inline-size; }
.cb2 { display:grid; gap:16px; margin-top:16px; }
.cmap { min-width:0; }
.tmap { display:block; width:100%; height:auto; max-height:560px; margin:0 auto; }
.tmap path, .tmap rect.isl { stroke:var(--surface); stroke-width:1.5; cursor:pointer; }
.tmap .me { stroke:var(--fg); stroke-width:4; }
.tmap [tabindex]:focus { outline:none; }
.tmap path:hover, .tmap rect.isl:hover, .tmap .on { stroke:var(--fg); stroke-width:3; }
.tmap text { font-size:22px; font-family:var(--f-body); pointer-events:none; }
.mleg { display:grid; grid-template-columns:repeat(auto-fill, minmax(100px, 1fr)); gap:4px 12px; font-size:13px; margin-top:8px; }
.mleg span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.mleg .lu { grid-column:1 / -1; font-size:13px; font-weight:500; color:var(--muted); }
.mleg i { width:14px; height:14px; border-radius:3px; display:inline-block; }
.ctw { min-width:0; }
.ct { width:100%; border-collapse:collapse; font-size:14px; }
.ct th, .ct td { padding:6px 6px; border-top:1px solid var(--line); white-space:nowrap; }
.ct thead th { border-top:0; border-bottom:1.5px solid var(--line-strong, #c9ccd0); font-weight:700; color:var(--fg); }
.ct th:first-child, .ct td:first-child { padding-left:2px; }
.ct td.n, .ct th.n { text-align:right; }
.ct td.on { font-weight:700; }
.ct .cb { display:block; height:5px; margin:0 0 3px; }
.ct .cb i { display:block; height:100%; margin-left:auto; border-radius:2px; }
.cb i.b { background:var(--birth); opacity:.8; } .cb i.d { background:var(--death); } .cb i.g { background:var(--ni); opacity:.8; }
.ct tr.me td { background:var(--chip); font-weight:700; }
.ct tbody tr:hover td, .ct tbody tr.on td { background:var(--chip); }
.ct a { font-weight:500; text-decoration:none; }
.ct a:hover { text-decoration:underline; }
.ct .ns { display:none; }
@container (max-width:420px) { .ct .nf { display:none; } .ct .ns { display:inline; } .ct { font-size:13px; } .ct th, .ct td { padding:6px 4px; } }
@container (max-width:280px) { .ct { font-size:12.5px; } .ct th, .ct td { padding:6px 3px; } }
@container (min-width:560px) {
  .ct td.on, .ct th.on { width:46%; }
  .ct td.on .cb { display:inline-block; vertical-align:middle; width:calc(100% - 78px); height:14px; margin:0 12px 0 0; }
  .ct td.on .cb i { margin-left:0; }
  .ct td.on span:last-child { display:inline-block; min-width:62px; }
}
@container (min-width:760px) {
  .cb2 { grid-template-columns:minmax(300px, 36%) 1fr; align-items:stretch; }
  .cmap { display:grid; grid-template-columns:minmax(0, 1fr) auto; align-items:end; gap:0 12px; }
  .tmap { max-height:none; height:100%; min-height:420px; }
  .mleg { display:flex; flex-direction:column; gap:6px; margin:0 0 6px; }
}
/* 歷年出生與死亡人數（年度統計表） */
.ann { container-type:inline-size; }
.ann .ctw { margin-top:10px; }
.at th:first-child, .at td:first-child { width:28%; }
.at .pm { margin-left:8px; font-size:13px; font-weight:400; color:var(--muted); }
.at .cb { display:none; }
@container (max-width:480px) { .at .pm { display:none; } }
@container (min-width:560px) {
  .at th:first-child, .at td:first-child { width:auto; }
  .at td.bar { width:36%; }
  .at td.bar .cb { display:inline-block; vertical-align:middle; width:calc(100% - 86px); height:14px; margin:0 12px 0 0; }
  .at td.bar .cb i { margin-left:0; }
  .at td.bar span:last-child { display:inline-block; min-width:74px; }
}
footer#src { margin-top:28px; }
</style>`;

// 換縣市、換月份、切換期間、圖上滑過看數字、各縣市比較
export const JS = "<script>\n(function () {\n"
  + "  var D = JSON.parse(document.getElementById(\"bd-data\").textContent);\n"
  + "  var A = (" + BX.toString() + ")(D, D.g);\n"
  + `  var cp = document.getElementById("cpick");
  if (cp) cp.addEventListener("change", function () { location.href = cp.value; });
  // 換月份：當月概況、今年累計跟著換
  var mp = document.getElementById("mpick");
  if (mp) mp.addEventListener("change", function () {
    var i = D.m.indexOf(mp.value); if (i < 0) return;
    document.getElementById("kmon").textContent = A.ml(D.m[i]);
    document.getElementById("kcols").innerHTML = A.kpi(i);
    document.getElementById("ybox").innerHTML = A.ytd(i);
  });
  // 切換按鈕
  function seg(box, fn) {
    if (!box) return;
    var bs = box.querySelectorAll("button");
    bs.forEach(function (b) { b.addEventListener("click", function () { bs.forEach(function (x) { x.setAttribute("aria-pressed", x === b); }); fn(b.getAttribute("data-v")); }); });
  }
  seg(document.querySelector("#trend .seg"), function (v) {
    document.querySelectorAll("#trend .tv").forEach(function (t) { t.hidden = t.getAttribute("data-v") !== v; });
  });
  // 圖上滑過或點：跳出那一個月的數字
  document.querySelectorAll(".fp").forEach(function (fp) {
    var tip = fp.querySelector(".ftip"), cur = null;
    if (!tip) return;
    function hide() { tip.hidden = true; if (cur) cur.classList.remove("on"); cur = null; }
    function show(h) {
      if (cur) cur.classList.remove("on");
      cur = h; h.classList.add("on");
      tip.textContent = h.getAttribute("data-tip"); tip.hidden = false;
      var w = fp.clientWidth, tw = tip.offsetWidth, x = h.offsetLeft + h.offsetWidth / 2 - tw / 2;
      tip.style.left = Math.max(0, Math.min(w - tw, x)) + "px";
    }
    fp.querySelectorAll(".hit").forEach(function (h) {
      h.addEventListener("mouseenter", function () { show(h); });
      h.addEventListener("focus", function () { show(h); });
      h.addEventListener("click", function (ev) { ev.stopPropagation(); if (cur === h) hide(); else show(h); });
    });
    fp.addEventListener("mouseleave", hide);
    document.addEventListener("click", function (ev) { if (!fp.contains(ev.target)) hide(); });
  });
  // 各縣市比較
  var st = { per: "ytd", met: "b", mode: "r" };
  var shapes = document.querySelectorAll(".tmap [data-c]"), tab = document.getElementById("ctab");
  if (!tab) return;
  function draw() {
    var o = A.county(st);
    document.getElementById("csub").textContent = o.sub;
    document.getElementById("mleg").innerHTML = o.legend;
    tab.innerHTML = o.table;
    shapes.forEach(function (s) {
      var c = o.fills[s.getAttribute("data-c")] || "";
      s.style.fill = c;
      if (s.tagName.toLowerCase() === "rect" && s.nextElementSibling) s.nextElementSibling.style.fill = c ? A.ink(c) : "";
    });
  }
  var per = document.getElementById("cper"), met = document.getElementById("cmet");
  if (per) per.addEventListener("change", function () { st.per = per.value; draw(); });
  if (met) met.addEventListener("change", function () { st.met = met.value; draw(); });
  seg(document.getElementById("cmode"), function (v) { st.mode = v; draw(); });
  // 地圖和表格對照：滑過縣市，表格那一列亮起來；點縣市進入該縣市的頁面
  function mark(c, on) {
    var tr = tab.querySelector('tr[data-c="' + c + '"]'); if (tr) tr.classList.toggle("on", on);
    shapes.forEach(function (s) { if (s.getAttribute("data-c") === c) s.classList.toggle("on", on); });
  }
  shapes.forEach(function (s) {
    var c = s.getAttribute("data-c");
    s.addEventListener("mouseenter", function () { mark(c, true); });
    s.addEventListener("mouseleave", function () { mark(c, false); });
    s.addEventListener("click", function () { location.href = s.getAttribute("data-u"); });
    s.addEventListener("keydown", function (ev) { if (ev.key === "Enter") location.href = s.getAttribute("data-u"); });
  });
  tab.addEventListener("mouseover", function (ev) { var tr = ev.target.closest("tr[data-c]"); if (tr) mark(tr.getAttribute("data-c"), true); });
  tab.addEventListener("mouseout", function (ev) { var tr = ev.target.closest("tr[data-c]"); if (tr) mark(tr.getAttribute("data-c"), false); });
})();
</script>`;
