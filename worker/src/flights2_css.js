// 航班頁（2026-12 改版）的樣式：上線時取代靜態頁裡原本航班頁那一段 <style>（「全站「大地」配色…」）。
// 顏色：白底、航班青綠 76b7b2（深 2b5f5b）、去年比較用灰、漲綠 59a14f 跌紅 e15759（和旅客頁一樣）；沒有藍橘、沒有紫。
export const CSS = `<style>
/* 航班頁（2026-12 照 Shane 的 V4 版面）：白底、航班青綠、去年比較用灰、漲綠跌紅 */
:root { --fa:#76b7b2; --fad:#2b5f5b; --fg2:#dcd7d2; --fg3:#bab0ac; --fup:#59a14f; --fdown:#e15759; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --fa:#8fcbc6; --fad:#8fcbc6; --fg2:#4c4845; --fg3:#6f6a67; --fup:#7cc26f; --fdown:#ee7a7c; } }
:root[data-theme="dark"] { --fa:#8fcbc6; --fad:#8fcbc6; --fg2:#4c4845; --fg3:#6f6a67; --fup:#7cc26f; --fdown:#ee7a7c; }
.wrap.fl { max-width:1840px; padding-inline:max(16px, env(safe-area-inset-left)) max(16px, env(safe-area-inset-right)); }
.fl [hidden] { display:none !important; }
.fl .opn { display:none; }
/* 中文以外（英日韓字比較長）的手機版另外處理，前面都加 html:not([lang^="zh"]) */
@media (max-width:599.98px) { html:not([lang^="zh"]) .fl .op { display:none; } html:not([lang^="zh"]) .fl .opn { display:inline; } }
@media (max-width:374.98px) { .fl .op { display:none; } .fl .opn { display:inline; } }
.fl .mu { color:var(--muted); } .fl .up { color:var(--fup); } .fl .down { color:var(--fdown); }
.fl select { appearance:none; -webkit-appearance:none; font:inherit; color:var(--fg); background:transparent; border:0; margin:0; cursor:pointer; min-width:0; }
.fl .fl-s { position:relative; display:flex; min-width:0; flex:1 1 auto; }
.fl .fl-s select { width:100%; padding:0 22px 0 0; text-overflow:ellipsis; }
.fl .fl-s::after { content:""; position:absolute; right:3px; top:50%; width:7px; height:7px; border-right:2px solid var(--fg); border-bottom:2px solid var(--fg); transform:translateY(-70%) rotate(45deg); pointer-events:none; }
.fl select:focus-visible, .fl button:focus-visible { outline:2px solid var(--fad); outline-offset:2px; }
.fl-head { display:flex; align-items:flex-end; justify-content:space-between; gap:10px 20px; flex-wrap:wrap; margin:8px 0 14px; }
.fl-head h1 { white-space:nowrap; }
.fl-sub { margin:4px 0 0; font-size:14px; color:var(--muted); white-space:nowrap; }
.fl-per { display:inline-flex; align-items:center; gap:10px; border:1px solid var(--line); border-radius:10px; padding:7px 12px 7px 14px; background:var(--surface); white-space:nowrap; cursor:pointer; }
.fl-per:hover { border-color:var(--fg); }
.fl-per small { font-size:13px; color:var(--muted); }
.fl-per select { font-size:16px; font-weight:700; }
@media (max-width:640px) { .fl-head > div:last-child { width:100%; } .fl-per { display:flex; width:100%; } }
/* 兩張大卡 */
.fl-kpi { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:16px; }
@media (max-width:899.98px) { .fl-kpi { grid-template-columns:minmax(0, 1fr); gap:10px; } }
.fl-card { background:var(--surface); border:1px solid var(--line); border-radius:14px; padding:16px 20px 14px; min-width:0; container-type:inline-size; }
.fl-ch { font-size:16px; font-weight:700; white-space:nowrap; }
.fl-main { display:flex; justify-content:space-between; align-items:flex-end; gap:6px 16px; margin-top:4px; flex-wrap:wrap; }
.fl-lf { white-space:nowrap; line-height:1; }
.fl-lf b { font-size:56px; font-weight:700; letter-spacing:-.5px; }
.fl-lf small { font-size:24px; font-weight:700; }
.fl-lf i { font-style:normal; font-size:14px; color:var(--muted); margin-left:8px; }
.fl-dl { text-align:right; white-space:nowrap; }
.fl-dl b { display:block; font-size:18px; font-weight:700; }
.fl-dl span { font-size:13px; color:var(--muted); }
.fl-st { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); margin:14px 0 0; padding-top:12px; border-top:1px solid var(--line); }
.fl-st > div { min-width:0; padding:0 12px; border-left:1px solid var(--line); }
.fl-st > div:first-child { padding-left:0; border-left:0; }
.fl-st dt { font-size:13px; color:var(--muted); }
.fl-st dd { margin:2px 0 0; white-space:nowrap; } .fl-st dd b { font-size:26px; font-weight:700; } .fl-st dd i { font-style:normal; font-size:13px; color:var(--muted); margin-left:3px; }
.fl-io { margin:10px 0 0; font-size:13px; color:var(--muted); white-space:nowrap; } .fl-io b { color:var(--fg); font-weight:500; }
/* 卡片窄的時候兩張都改成上下排，兩張高度才一樣 */
/* 中文字比較短：卡片 445 以下（電腦 900–1010 寬）數字縮小、單位放數字下面，不然會壓到分隔線 */
@media (min-width:560px) { @container (max-width:444.98px) { html[lang^="zh"] .fl-st dd b { font-size:22px; } html[lang^="zh"] .fl-st dd i { display:block; margin:0; } } }
@media (min-width:560px) { @container (max-width:519.98px) { html:not([lang^="zh"]) .fl-st dd b { font-size:22px; } html:not([lang^="zh"]) .fl-st dd i { display:block; margin:0; } html:not([lang^="zh"]) .fl-main { display:block; } html:not([lang^="zh"]) .fl-dl { text-align:left; margin-top:6px; } html:not([lang^="zh"]) .fl-dl b { display:inline; font-size:16px; margin-right:6px; } } }
@media (max-width:559.98px) {
  .fl-card { padding:12px 14px 10px; }
  .fl-main { display:block; } .fl-dl { text-align:left; margin-top:6px; } .fl-dl b { display:inline; font-size:16px; margin-right:6px; }
  .fl-lf b { font-size:44px; } .fl-lf small { font-size:20px; }
  .fl-st > div { padding:0 8px; } .fl-st dd b { font-size:19px; } .fl-st dd i { display:block; font-size:11.5px; margin:0; }
}
@media (max-width:374.98px) { .fl-dl b { display:block !important; margin:0 !important; } html:not([lang^="zh"]) .fl-io { font-size:12px; } }
@media (max-width:359.98px) { .fl-st dd b { font-size:16px; } }
/* 中文：放得下的寬度（414 以上）單位跟在數字後面；更窄會碰到分隔線，才放到數字下面 */
@media (min-width:414px) and (max-width:559.98px) { html[lang^="zh"] .fl-st dd i { display:inline; margin-left:2px; } }
/* 區塊 */
.fl-box { background:var(--surface); border:1px solid var(--line); border-radius:14px; padding:16px 20px 14px; margin-top:16px; min-width:0; display:flex; flex-direction:column; }
.fl-bh { display:flex; justify-content:space-between; align-items:baseline; gap:4px 16px; flex-wrap:wrap; }
.fl-bh h2 { font-size:20px; margin:0; white-space:nowrap; }
.fl-meta { font-size:13px; color:var(--muted); white-space:nowrap; margin:2px 0 0; }
.fl-hint { font-size:13px; color:var(--muted); white-space:nowrap; }
.fl-note { font-size:13px; color:var(--muted); margin:10px 0 0; }
@media (max-width:640px) { .fl-box { padding:14px 14px 12px; } .fl-bh h2 { font-size:17px; } }
/* 篩選 */
.fl-filt { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:12px; margin-top:12px; }
.fl-sel { display:flex; align-items:center; gap:10px; border:1px solid var(--line); border-radius:10px; padding:8px 12px 8px 14px; font-size:14px; white-space:nowrap; min-width:0; cursor:pointer; }
.fl-sel:hover { border-color:var(--fg); }
.fl-sel small { color:var(--muted); font-size:13px; flex:none; }
.fl-sel select { font-size:14px; }
@media (max-width:719.98px) { .fl-filt { grid-template-columns:minmax(0, 1fr); gap:8px; } }
/* 四個小圖 */
.fl-four { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); margin-top:14px; }
.fl-four > div { min-width:0; padding:0 16px; border-left:1px solid var(--line); container-type:inline-size; }
.fl-four > div:first-child { padding-left:0; border-left:0; } .fl-four > div:last-child { padding-right:0; }
.fl-m-h { font-size:15px; font-weight:700; white-space:nowrap; }
.fl-m-v { display:flex; justify-content:space-between; align-items:baseline; gap:8px; white-space:nowrap; }
.fl-m-v > b { font-size:28px; font-weight:700; } .fl-m-v > b i { font-style:normal; font-size:13px; color:var(--muted); font-weight:400; margin-left:4px; }
.fl-m-v span { font-size:13px; } .fl-m-v span b { font-size:14px; font-weight:700; } .fl-m-v span em { font-style:normal; color:var(--muted); margin-left:3px; }
.fl-mini { display:none; width:100%; height:auto; margin-top:6px; overflow:visible; }
@container (min-width:250px) { .fl-mini.v-w { display:block; } }
@container (max-width:249.98px) { .fl-mini.v-n { display:block; } }
.fl-mini text { fill:var(--muted); font-family:var(--f-body); font-size:12px; }
.fl-mini .vl { fill:var(--fg); font-weight:700; font-size:13px; } .fl-mini.v-n .vl { font-size:11px; }
.fl-mini .g { stroke:var(--line); } .fl-mini .old { fill:var(--fg2); } .fl-mini .now { fill:var(--fa); }
.fl-mini .ln { fill:none; stroke:var(--fg3); stroke-width:2.2; } .fl-mini .dot { fill:var(--fg3); } .fl-mini .dot.now { fill:var(--fa); }
@media (max-width:1199.98px) { .fl-four { grid-template-columns:repeat(2, minmax(0, 1fr)); row-gap:18px; } .fl-four > div:nth-child(3) { padding-left:0; border-left:0; } .fl-four > div:nth-child(2) { padding-right:0; } }
@media (max-width:599.98px) { .fl-four > div { padding:0 10px; } .fl-four > div:nth-child(2n+1) { padding-left:0; } .fl-m-v { display:block; } .fl-m-v > b { font-size:22px; display:block; } .fl-m-v span { font-size:12px; } }
/* 兩欄的排 */
.fl-row { display:grid; grid-template-columns:minmax(0, 1.55fr) minmax(0, 1fr); gap:16px; }
.fl-row.eq { grid-template-columns:repeat(2, minmax(0, 1fr)); }
.fl-row > .fl-box { margin-top:16px; }
@media (max-width:1199.98px) { .fl-row, .fl-row.eq { grid-template-columns:minmax(0, 1fr); gap:0; } }
@media (max-width:1359.98px) { html:not([lang^="zh"]) .fl-row.eq { grid-template-columns:minmax(0, 1fr); gap:0; } }  /* 兩個排行並排要夠寬：日文、英文的航空公司名稱長 */
/* 機場比較表 */
.fl-tb { width:100%; border-collapse:collapse; font-size:14px; margin-top:12px; }
.fl-tb th, .fl-tb td { padding:8px 8px; white-space:nowrap; text-align:right; border-top:1px solid var(--line); }
.fl-tb thead th { background:var(--chip); border-top:0; font-weight:500; color:var(--muted); font-size:13px; }
.fl-tb th:first-child, .fl-tb td:first-child { text-align:left; }
.fl-tb .c { font-size:11.5px; color:var(--muted); margin-left:5px; letter-spacing:.03em; }
.fl-tb td.br, .fl-tb th.br { width:42%; text-align:left; }
.fl-tb .bar { height:10px; background:var(--chip); border-radius:5px; overflow:hidden; } .fl-tb .bar i { display:block; height:100%; background:var(--fa); border-radius:5px; }
.fl-tb td b { font-weight:700; }
.fl-tb tr.ax td { border-top:0; padding-top:2px; font-size:12px; color:var(--muted); }
.fl-tb tr.ax .ax { display:flex; justify-content:space-between; }
.fl-tb .rs, .fl-tb .yy, .fl-tb .ps, .fl-tb .sh { display:none; }
@media (max-width:719.98px) { .fl-tb .br, .fl-tb tr.ax { display:none; } }
@media (max-width:559.98px) { .fl-tb { font-size:13px; } .fl-tb th, .fl-tb td { padding:7px 4px; } .fl-tb thead th { font-size:12px; } .fl-tb .c { display:none; } }
@media (max-width:339.98px) { html[lang^="zh"] .fl-tb { font-size:12px; } html[lang^="zh"] .fl-tb thead th { font-size:11.5px; } }
@media (max-width:374.98px) { .fl-tb { font-size:12.5px; } .fl-tb th, .fl-tb td { padding:7px 2px !important; } .fl-tb .lg { display:none; } .fl-tb .sh { display:inline !important; } }
/* 英日韓手機：每一列兩行（機場＋載客率、航班數；旅客人次＋比去年同月） */
@media (max-width:599.98px) {
  html:not([lang^="zh"]) .fl-tb, html:not([lang^="zh"]) .fl-tb thead, html:not([lang^="zh"]) .fl-tb tbody { display:block; font-size:13px; }
  html:not([lang^="zh"]) .fl-tb tr { display:grid; grid-template-columns:minmax(0, 1fr) auto; column-gap:10px; align-items:baseline; border-top:1px solid var(--line); padding:8px 4px; }
  html:not([lang^="zh"]) .fl-tb thead tr { background:var(--chip); border-top:0; padding:7px 4px; }
  html:not([lang^="zh"]) .fl-tb th, html:not([lang^="zh"]) .fl-tb td { padding:0 !important; border:0; }
  html:not([lang^="zh"]) .fl-tb thead th { font-size:12px; }
  html:not([lang^="zh"]) .fl-tb .c, html:not([lang^="zh"]) .fl-tb .yc, html:not([lang^="zh"]) .fl-tb .lf, html:not([lang^="zh"]) .fl-tb .nf { display:none; }
  html:not([lang^="zh"]) .fl-tb .rs { display:block; font-size:12px; color:var(--muted); margin-top:3px; }
  html:not([lang^="zh"]) .fl-tb .yy { display:block; margin-top:3px; font-size:12px; }
  html:not([lang^="zh"]) .fl-tb .ps { display:inline; font-size:inherit; }
}
/* 可直飛航點 */
.fl-dir { display:flex; gap:0; margin-top:12px; }
.fl-dir > div { flex:1; padding:0 16px; border-left:1px solid var(--line); white-space:nowrap; } .fl-dir > div:first-child { padding-left:0; border-left:0; }
.fl-dir b { font-size:30px; font-weight:700; } .fl-dir span { font-size:13px; color:var(--muted); margin-left:6px; }
.fl-dl2 { list-style:none; margin:12px 0 0; padding:0; flex:1; display:flex; flex-direction:column; justify-content:space-between; }
.fl-dl2 li { display:grid; grid-template-columns:var(--dw, 6.2em) minmax(0, 1fr) 3em; gap:12px; align-items:center; padding:7px 6px; border-top:1px solid var(--line); font-size:14px; white-space:nowrap; }
.fl-dl2 .c { font-size:11.5px; color:var(--muted); margin-left:5px; }
.fl-dl2 .bar { height:10px; background:var(--chip); border-radius:5px; overflow:hidden; } .fl-dl2 .bar i { display:block; height:100%; background:var(--fa); border-radius:5px; }
.fl-dl2 b { text-align:right; }
@media (max-width:559.98px) { html:not([lang^="zh"]) .fl-dl2 li { grid-template-columns:var(--dwn, 5em) minmax(0, 1fr) 2.4em; } html:not([lang^="zh"]) .fl-dl2 .c { display:none; } }
@media (max-width:374.98px) { .fl-dir > div { padding:0 10px; } .fl-dir b { font-size:24px; } .fl-dir span { font-size:12px; margin-left:4px; } html:not([lang^="zh"]) .fl-dir span { display:block; margin:0; } }
/* 散布圖 */
.fl-cq { container-type:inline-size; flex:1; display:flex; flex-direction:column; justify-content:center; }
.fl-sc { display:none; width:100%; height:auto; margin-top:8px; overflow:visible; }
.fl-sc text { fill:var(--muted); font-family:var(--f-body); }
.fl-sc .g { stroke:var(--line); } .fl-sc .avg { stroke:var(--fg3); stroke-dasharray:5 4; }
.fl-sc circle { fill:var(--fa); fill-opacity:.55; } .fl-sc circle.k { fill:var(--fad); fill-opacity:1; }
.fl-sc .lb { fill:var(--fg); font-weight:700; stroke:var(--surface); stroke-width:3px; paint-order:stroke; }
@container (min-width:560px) { .fl-sc.v-w { display:block; } }
@container (max-width:559.98px) { .fl-sc.v-n { display:block; } }
.fl-hl { margin:10px 0 0; padding-top:10px; border-top:1px solid var(--line); font-size:14px; }
.fl-hl b { font-size:16px; margin-right:8px; }
/* 座位數變化 */
.fl-leg { display:flex; justify-content:space-between; gap:6px 16px; flex-wrap:wrap; margin-top:12px; font-size:13px; color:var(--muted); }
.fl-leg > span { display:inline-flex; gap:14px; white-space:nowrap; } .fl-leg i { display:inline-block; width:14px; height:9px; border-radius:2px; margin-right:5px; vertical-align:-1px; }
.fl-leg i.o { background:var(--fg2); } .fl-leg i.n { background:var(--fa); }
.fl-sv { list-style:none; margin:6px 0 0; padding:0; flex:1; display:flex; flex-direction:column; justify-content:space-between; }
.fl-sv li, .fl-sx { display:grid; grid-template-columns:var(--nw, 5.2em) minmax(0, 1fr) 7.2em var(--pw, 4.9em); gap:10px; align-items:center; }
.fl-sv li { padding:6px 0; font-size:14px; white-space:nowrap; border-top:1px solid var(--line); }
.fl-sv .nm { text-align:right; }
.fl-sv .bars { display:grid; gap:3px; } .fl-sv .bars i { display:block; height:8px; border-radius:2px; } .fl-sv .bars i.o { background:var(--fg2); } .fl-sv .bars i.n { background:var(--fa); }
.fl-sv .ft { font-size:13px; color:var(--muted); text-align:right; } .fl-sv .pc { text-align:right; font-weight:700; }
.fl-sx { font-size:12px; color:var(--muted); border-top:1px solid var(--line); padding-top:4px; }
.fl-sx .tk { display:flex; justify-content:space-between; margin-right:-4px; }
@media (max-width:419.98px) { .fl-sv li, .fl-sx { grid-template-columns:var(--nw, 4.6em) minmax(0, 1fr) var(--pw, 4.9em); gap:8px; } .fl-sv li { font-size:13px; } .fl-sv .ft, .fl-sx > span:nth-child(3) { display:none; } }
/* 手機、名稱長（英日韓）：名稱放長條上面，長條才夠長 */
@media (max-width:559.98px) {
  .fl-sv.stk li { grid-template-columns:minmax(0, 1fr) var(--pw, 4.9em); grid-template-areas:"n n" "b p"; row-gap:4px; }
  .fl-sv.stk .nm { grid-area:n; text-align:left; } .fl-sv.stk .bars { grid-area:b; } .fl-sv.stk .pc { grid-area:p; } .fl-sv.stk .ft { display:none; }
  .fl-sx.stk { grid-template-columns:minmax(0, 1fr) var(--pw, 4.9em); } .fl-sx.stk > span:nth-child(1), .fl-sx.stk > span:nth-child(3) { display:none; }
}
/* 排行 */
.fl-tabs { display:inline-flex; background:var(--chip); border-radius:999px; padding:3px; gap:2px; }
.fl-tabs button { font:inherit; font-size:13px; padding:3px 12px; border:0; border-radius:999px; white-space:nowrap; color:var(--muted); background:transparent; cursor:pointer; }
.fl-tabs button.on { background:var(--surface); color:var(--fg); font-weight:700; box-shadow:0 0 0 1px var(--line); }
.fl-rk { width:100%; border-collapse:collapse; font-size:14px; margin-top:12px; }
.fl-rk th, .fl-rk td { padding:9px 8px; white-space:nowrap; text-align:right; border-top:1px solid var(--line); }
.fl-rk thead th { background:var(--chip); border-top:0; font-weight:500; color:var(--muted); font-size:13px; }
.fl-rk th small { font-size:11.5px; margin-left:4px; }
.fl-rk td:first-child, .fl-rk th:first-child { text-align:left; color:var(--muted); width:2em; }
.fl-rk td:nth-child(2), .fl-rk th:nth-child(2) { text-align:left; }
.fl-rk .yo { font-size:12.5px; margin-left:2px; font-weight:500; }
.fl-rk td b { font-weight:700; }
.fl-ft { display:flex; justify-content:space-between; align-items:baseline; gap:8px; margin-top:auto; padding-top:10px; font-size:13px; white-space:nowrap; }
.fl-more { font:inherit; font-size:13px; font-weight:700; color:var(--fad); background:none; border:0; padding:0; cursor:pointer; }
.fl-more:hover { text-decoration:underline; }
.fl-rk .rs { display:none; }
@media (max-width:559.98px) { .fl-rk { font-size:13px; } .fl-rk th, .fl-rk td { padding:8px 4px; } .fl-rk thead th { font-size:12px; } .fl-rk .se { display:none; } .fl-rk .yo { font-size:11.5px; } .fl-rk th small { display:none; } }
@media (max-width:374.98px) { .fl-rk .yo { display:block; margin:0; } }
@media (max-width:599.98px) { .fl-rk .se { display:none; } }  /* 560–600 也收起座位數，不然航班欄會超出 */
/* 中文手機「查看全部」：名稱較長（曼谷蘇凡納布）、名次三位數，年增減改放數字下面 */
@media (max-width:419.98px) { html[lang^="zh"] .fl-rk.all .yo { display:block; margin:0; } }
@media (max-width:374.98px) { html[lang^="zh"] .fl-rk.all { font-size:12px; } html[lang^="zh"] .fl-rk.all th, html[lang^="zh"] .fl-rk.all td { padding:8px 3px; } html[lang^="zh"] .fl-rk.all .rn { padding-right:0; } }
@media (max-width:339.98px) { html[lang^="zh"] .fl-rk.all th, html[lang^="zh"] .fl-rk.all td { padding-left:2px; padding-right:2px; } }
@media (max-width:1599.98px) { html:not([lang^="zh"]) .fl-rk th, html:not([lang^="zh"]) .fl-rk td { padding:9px 6px; } }
/* 英日韓手機：每一列兩行（名稱＋載客率、航班；旅客人次＋年增減），座位數收起來 */
@media (max-width:719.98px) {
  html:not([lang^="zh"]) .fl-rk, html:not([lang^="zh"]) .fl-rk thead, html:not([lang^="zh"]) .fl-rk tbody { display:block; }
  html:not([lang^="zh"]) .fl-rk tr { display:grid; grid-template-columns:1.6em minmax(0, 1fr) auto; grid-template-areas:"r n p" ". s p"; column-gap:10px; align-items:baseline; border-top:1px solid var(--line); padding:8px 4px; }
  html:not([lang^="zh"]) .fl-rk thead tr { grid-template-areas:"r n p"; background:var(--chip); border-top:0; padding:7px 4px; }
  html:not([lang^="zh"]) .fl-rk th, html:not([lang^="zh"]) .fl-rk td { padding:0 !important; border:0; }
  html:not([lang^="zh"]) .fl-rk .rn { grid-area:r; } html:not([lang^="zh"]) .fl-rk .nm, html:not([lang^="zh"]) .fl-rk th:nth-child(2) { grid-area:n; } html:not([lang^="zh"]) .fl-rk .px, html:not([lang^="zh"]) .fl-rk th:nth-child(3) { grid-area:p; }
  html:not([lang^="zh"]) .fl-rk .se, html:not([lang^="zh"]) .fl-rk .lf, html:not([lang^="zh"]) .fl-rk .nf, html:not([lang^="zh"]) .fl-rk th small { display:none; }
  html:not([lang^="zh"]) .fl-rk td.rs { display:block; grid-area:s; font-size:12px; color:var(--muted); text-align:left; margin-top:3px; }
  html:not([lang^="zh"]) .fl-rk .yo { display:block; margin:3px 0 0; font-size:12px; }
}
/* 很窄的手機：名稱自己一行，載客率、航班和旅客人次放第二行 */
@media (max-width:374.98px) {
  html:not([lang^="zh"]) .fl-rk tbody tr { grid-template-columns:1.3em minmax(0, 1fr) auto; grid-template-areas:"r n n" ". s p"; column-gap:8px; }
  html:not([lang^="zh"]) .fl-rk thead tr { grid-template-columns:1.3em minmax(0, 1fr) auto; column-gap:8px; }
  html:not([lang^="zh"]) .fl-rk td.rs { font-size:11.5px; }
}
.fl footer { margin-top:20px; display:flex; justify-content:space-between; gap:6px 20px; flex-wrap:wrap; font-size:13px; color:var(--muted); }
</style>`;
