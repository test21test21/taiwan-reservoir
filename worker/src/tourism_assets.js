// 旅客頁（2026-12 改版）的樣式和小程式：上線時取代靜態頁裡原本旅客頁那一段 <style>、世界地圖和旅客頁的兩段 <script>。
// 顏色：來台旅客橘 f28e2b、出國灰 79706e、比較用淺灰；漲綠跌紅；機場用房市頁的深青綠／青綠／深黃／黃＋灰（沒有藍橘、沒有紫）
export const CSS = `<style>
/* 旅客頁（2026-12 照 Shane 的版面）：來台旅客橘、出國灰、漲綠跌紅；機場顏色取自房市頁 */
:root { --tin:#f28e2b; --tout:#79706e; --tgrey:#bab0ac; --tup:#59a14f; --tdown:#e15759; --tland:#e7e2d4; --tlandl:#ffffff; --ttw:#79706e; --tband:#f4f3f0;
  --p1:#2b5f5b; --p2:#76b7b2; --p3:#b8962e; --p4:#edc948; --p5:#bab0ac; --p6:#dcd7d2; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --tin:#f5a05a; --tout:#a39d98; --tgrey:#6f6a67; --tup:#7cc26f; --tdown:#ee7a7c; --tland:#2d3136; --tlandl:#1b1e21; --ttw:#a39d98; --tband:#22262a;
  --p1:#4f9a93; --p2:#8fcbc6; --p3:#d0ad4a; --p4:#f0d470; --p5:#8a8480; --p6:#4c4845; } }
:root[data-theme="dark"] { --tin:#f5a05a; --tout:#a39d98; --tgrey:#6f6a67; --tup:#7cc26f; --tdown:#ee7a7c; --tland:#2d3136; --tlandl:#1b1e21; --ttw:#a39d98; --tband:#22262a;
  --p1:#4f9a93; --p2:#8fcbc6; --p3:#d0ad4a; --p4:#f0d470; --p5:#8a8480; --p6:#4c4845; }
.wrap.tv { max-width:1840px; padding-inline:max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); }
.tv [hidden] { display:none !important; }
.tv .up { color:var(--tup); } .tv .down { color:var(--tdown); }
/* 頁首：標題＋月份 */
.tv-head { display:flex; align-items:center; justify-content:space-between; gap:10px 20px; flex-wrap:wrap; margin:8px 0 14px; }
.tv-head h1 { white-space:nowrap; }
.tv-pick { display:flex; flex-direction:column; align-items:flex-end; gap:4px; }
.tv-pnote { font-size:13px; color:var(--muted); }
.tv .sel { position:relative; display:inline-flex; }
.tv .sel select { appearance:none; -webkit-appearance:none; font:inherit; font-size:16px; font-weight:700; color:var(--fg); background:var(--chip); border:1px solid var(--line); border-radius:10px; padding:7px 40px 7px 16px; cursor:pointer; }
.tv .sel::after { content:""; position:absolute; right:16px; top:50%; width:7px; height:7px; border-right:2px solid var(--fg); border-bottom:2px solid var(--fg); transform:translateY(-70%) rotate(45deg); pointer-events:none; }
.tv .sel select:hover { border-color:var(--fg); }
@media (max-width:640px) { .tv-pick { align-items:stretch; width:100%; } .tv .sel, .tv .sel select { width:100%; } }
/* 數字卡 */
.tv-cards { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:14px; }
.tv-m { display:contents; }
.tv-card { background:var(--surface); border:1px solid var(--line); border-radius:14px; padding:14px 18px 10px; min-width:0; display:flex; flex-direction:column; }
.tv-top { display:flex; justify-content:space-between; align-items:baseline; gap:8px; }
.tv-top .lab { font-size:15px; font-weight:700; white-space:nowrap; }
.tv-top .per { font-size:13px; color:var(--muted); white-space:nowrap; }
.tv-big { margin-top:4px; white-space:nowrap; line-height:1.15; }
.tv-big b { font-size:40px; font-weight:700; letter-spacing:-.3px; }
.tv-big i { font-style:normal; font-size:14px; color:var(--muted); margin-left:6px; }
.tv-yoy, .tv-sub { font-size:14px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tv-sub span + span::before { content:"・"; }
.tv-yoy { margin-top:4px; } .tv-yoy b { font-weight:500; }
.tv-spark { display:block; width:100%; height:42px; margin-top:auto; padding-top:8px; overflow:visible; box-sizing:content-box; }
.tv-spark path { fill:none; vector-effect:non-scaling-stroke; stroke-linejoin:round; stroke-linecap:round; }
.tv-spark .sa { stroke:var(--tin); stroke-width:2.4; } .tv-spark .sb { stroke:var(--tgrey); stroke-width:2; stroke-dasharray:5 4; }
.tv-spark .sd { stroke:var(--tin); stroke-width:8; }
.tv-sx { display:flex; justify-content:space-between; gap:8px; font-size:12px; color:var(--muted); white-space:nowrap; margin-top:2px; }
.tv-sx .lg { display:inline-flex; gap:10px; }
.tv-sx .lg i { display:inline-block; width:14px; border-top:2px solid var(--tin); vertical-align:middle; margin-right:4px; }
.tv-sx .lg i.g { border-top:2px dashed var(--tgrey); }
@media (max-width:1199.98px) { .tv-top { display:block; } .tv-top .per { display:block; } }
@media (max-width:860px) {
  .tv-cards { grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; }
  .tv-card { padding:11px 14px 8px; }
  .tv-big b { font-size:30px; } .tv-big i { font-size:12px; margin-left:4px; }
  .tv-yoy, .tv-sub { font-size:13px; }
  .tv-spark { height:34px; padding-top:6px; }
  .tv-sx { font-size:11.5px; }
}
/* 手機：一張卡一列，小線圖放右邊 */
@media (max-width:559.98px) {
  .tv-cards { grid-template-columns:minmax(0, 1fr); gap:8px; }
  .tv-card { display:grid; grid-template-columns:minmax(0, 1fr) 38%; grid-template-areas:"top top" "big sp" "yoy sp" "sub sx"; column-gap:14px; padding:10px 14px 9px; }
  .tv-top { grid-area:top; display:flex; } .tv-top .per { display:inline; font-size:12px; }
  .tv-big { grid-area:big; } .tv-big b { font-size:28px; }
  .tv-yoy { grid-area:yoy; margin-top:2px; } .tv-sub { grid-area:sub; }
  .tv-spark { grid-area:sp; height:auto; min-height:44px; padding:6px 0 0; align-self:stretch; }
  .tv-sx { grid-area:sx; align-self:end; } .tv-sx .lg { display:none; }
  .tv-sub span { display:block; } .tv-sub span + span::before { content:none; }
}
@media (max-width:374.98px) { .tv-card { grid-template-columns:minmax(0, 1fr) 33%; } .tv-big b { font-size:25px; } }
.tv-note { font-size:13px; color:var(--muted); margin:10px 0 0; }
/* 區塊 */
.tv-box { background:var(--surface); border:1px solid var(--line); border-radius:14px; padding:16px 20px 14px; margin-top:16px; min-width:0; }
.tv-bh { display:flex; justify-content:space-between; align-items:baseline; gap:4px 16px; flex-wrap:wrap; }
.tv-bh h2 { font-size:20px; margin:0; white-space:nowrap; }
.tv-meta { font-size:13px; color:var(--muted); white-space:nowrap; }
.tv h3 { font-size:16px; margin:0 0 8px; white-space:nowrap; display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; }
.tv-chip { font-size:12.5px; font-weight:700; background:var(--chip); border-radius:999px; padding:1px 10px; white-space:nowrap; }
@media (max-width:389.98px) { .tv h3:has(.tv-chip) { flex-direction:column; align-items:flex-start; } }  /* 最窄的手機：地圖、趨勢的期間標籤一律放標題下一行，三個標題一致 */
.tv-leg { display:flex; flex-wrap:wrap; gap:4px 16px; margin:6px 0 0; font-size:13px; color:var(--muted); }
.tv-leg span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.tv-leg .k { width:18px; border-top:3px solid; } .tv-leg .k.in { border-color:var(--tin); } .tv-leg .k.out { border-color:var(--tout); }
.tv .sq { display:inline-block; width:11px; height:11px; border-radius:2px; flex:none; }
.tv .p1 { background:var(--p1); } .tv .p2 { background:var(--p2); } .tv .p3 { background:var(--p3); } .tv .p4 { background:var(--p4); } .tv .p5 { background:var(--p5); }
.tv .p6 { background:repeating-linear-gradient(-45deg, var(--p5) 0 1.5px, var(--p6) 1.5px 4px); } .tv .p0 { background:var(--tout); }
/* 折線圖：三種寬度各一張，依欄寬顯示一張 */
.tv-cq { container-type:inline-size; }
.tv-chart { display:none; width:100%; height:auto; margin-top:6px; overflow:visible; }
.tv-chart text { fill:var(--muted); font-family:var(--f-body); }
.tv-chart .un { font-size:.92em; }
.tv-chart .g { stroke:var(--line); }
.tv-chart .band { fill:var(--tband); } .tv-chart .bl { fill:var(--muted); }
.tv-chart .ln { fill:none; stroke-width:2.4; stroke-linejoin:round; stroke-linecap:round; }
.tv-chart .ln.in { stroke:var(--tin); stroke-width:3; } .tv-chart .ln.out { stroke:var(--tout); } .tv-chart .ln.o { stroke:var(--tgrey); }
.tv-chart .el { fill:var(--muted); } .tv-chart .el.in { fill:var(--fg); font-weight:700; }
.tv-chart .bar.df rect { fill:var(--p6); } .tv .sq.df { background:var(--p6); }
@container (min-width:900px) { .tv-chart.v-w { display:block; } }
@container (min-width:520px) and (max-width:899.98px) { .tv-chart.v-m { display:block; } }
@container (max-width:519.98px) { .tv-chart.v-n { display:block; } }
/* 各國人次淨額 */
.tv-net { margin-top:10px; container-type:inline-size; }
.tv-nr { display:grid; grid-template-columns:minmax(90px, 1.1fr) minmax(86px, .9fr) minmax(86px, .9fr) minmax(96px, .9fr) minmax(0, 4fr); gap:0 14px; align-items:center;
  padding:5px 8px; border-top:1px solid var(--line); font-size:14px; }
.tv-nr > span { white-space:nowrap; }
.tv-nr .a, .tv-nr .b, .tv-nr .d { text-align:right; }
.tv-nr .d { font-weight:700; } .tv-nr .d.neg { color:var(--fg); } .tv-nr .d.pos { color:var(--fg); }
.tv-nr .bar { position:relative; height:14px; }
.tv-nr .bar::before { content:""; position:absolute; left:var(--z, 50%); top:-6px; bottom:-6px; border-left:1px solid var(--muted); opacity:.5; }
.tv-nr .bar i { position:absolute; top:0; bottom:0; border-radius:2px; }
.tv-nr .bar i.neg { background:var(--tout); } .tv-nr .bar i.pos { background:var(--tin); }
.tv-nr .ab { display:none; }
.tv-nr.th { font-size:12.5px; color:var(--muted); background:var(--chip); border-top:0; border-radius:8px; }
.tv-nr.th .bar { height:auto; display:flex; justify-content:space-between; }
.tv-nr.th .bar::before { display:none; }
.tv-nr.th em { font-style:normal; }
@container (max-width:719.98px) {
  .tv-nr { grid-template-columns:minmax(0, 1fr) auto; grid-template-areas:"nm d" "bar bar" "ab ab"; gap:3px 10px; padding:7px 4px; }
  .tv-nr .nm { grid-area:nm; font-weight:700; } .tv-nr .d { grid-area:d; } .tv-nr .bar { grid-area:bar; height:10px; } .tv-nr .ab { grid-area:ab; display:block; font-size:12.5px; color:var(--muted); }
  .tv-nr .a, .tv-nr .b { display:none; }
  .tv-nr.th { grid-template-areas:"nm d" "bar bar"; } .tv-nr.th .bar { font-size:12px; }
}
/* 地圖＋趨勢 */
.tv-maps { display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.15fr); gap:20px; margin-top:12px; }
.tv-col { min-width:0; display:flex; flex-direction:column; }
.tv-mapbox { border:1px solid var(--line); border-radius:10px; overflow:hidden; flex:1; display:flex; }
.tv-map { display:none; width:100%; height:auto; background:var(--surface); }
.tv-map use { fill:var(--tland); stroke:var(--tlandl); stroke-width:.25; } .tv-map .tw { fill:var(--ttw); }
.tv-map circle { fill-opacity:.88; stroke:var(--surface); } .tv-map circle.in { fill:var(--tin); } .tv-map circle.out { fill:var(--tout); }
.tv-map text { fill:var(--fg); stroke:var(--surface); paint-order:stroke; stroke-linejoin:round; font-family:var(--f-body); }
@container (min-width:450px) { .tv-map.v-w { display:block; } }
@container (max-width:449.98px) { .tv-map.v-n { display:block; } }
.tv-trend .tv-cq { flex:1; display:flex; flex-direction:column; justify-content:center; }
@media (max-width:1180px) { .tv-maps { grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); } .tv-trend { grid-column:1 / -1; } }
@media (max-width:640px) { .tv-maps { grid-template-columns:minmax(0, 1fr); gap:16px; } }
/* 排行、機場表：兩欄 */
.tv-two { display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); gap:16px 28px; margin-top:12px; }
@media (max-width:960px) { .tv-two { grid-template-columns:minmax(0, 1fr); } }
.tv-leg.ports { margin-top:8px; }
.tv-rank { list-style:none; margin:0; padding:0; }
.tv-rank li { display:grid; grid-template-columns:minmax(64px, auto) minmax(0, 1fr) auto; gap:10px; align-items:center; padding:3px 6px; border-top:1px solid var(--line); font-size:14px; }
.tv-rank li:nth-child(odd) { background:color-mix(in srgb, var(--chip) 45%, transparent); }
.tv-rank .nm { white-space:nowrap; }
.tv-rank .track { display:flex; height:11px; min-width:0; }
.tv-rank .track i { height:100%; flex:none; }
.tv-rank .val { text-align:right; white-space:nowrap; min-width:76px; }
.tv-rank { --nmw:7em; } .tv-rank li { grid-template-columns:var(--nmw) minmax(0, 1fr) auto; }
html[lang="en"] .tv-rank, html[lang="ko"] .tv-rank { --nmw:8.5em; } html[lang="ja"] .tv-rank { --nmw:8em; }
.tv-pt { font-size:14px; }
.tv-pt th, .tv-pt td { padding:6px 8px; white-space:nowrap; }
.tv-pt .pn { display:inline-flex; align-items:center; gap:8px; }
.tv-pt thead th { background:var(--chip); border-top:0; }
.tv-pt .mu { color:var(--muted); }
.tv-pt .sh { display:none; }
@media (max-width:559.98px) { .tv-pt { font-size:13px; } .tv-pt .fl { display:none; } .tv-pt .sh { display:inline; } }
@media (max-width:374.98px) { .tv-pt th:nth-child(2), .tv-pt td:nth-child(2) { display:none; } }
.tv-pt tr.sum td { font-weight:700; border-top:2px solid var(--line); }
.tv-pt td b { font-weight:700; }
.tv-defs { position:absolute; width:0; height:0; overflow:hidden; }
@media (max-width:640px) { .tv-box { padding:14px 14px 12px; } .tv-bh h2 { font-size:17px; } .tv-pt th, .tv-pt td { padding:6px 5px; } }
</style>`;

// 月份選單：只換第一排三張卡（用 document 監聽，頁面內容整段換新後也有效）
export const JS = `<script>
(function () {
  document.addEventListener("change", function (e) {
    var s = e.target;
    if (!s || s.id !== "tv-month") return;
    [].forEach.call(document.querySelectorAll(".tv-m"), function (d) { d.hidden = d.getAttribute("data-m") !== s.value; });
  });
})();
</script>`;
