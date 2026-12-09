// 瀏覽器端：航班頁（2026-12 新版）換月份、篩選、排行分頁、看全部。畫法和伺服器同一份（flights2.js），輸出一模一樣。
import { setLang, lfTable, pack, body, three, rank, shift, UI0 } from "./flights2.js";

(function () {
  const el = document.getElementById("fl-data");
  if (!el || !document.querySelector(".wrap.fl")) return;
  let md;
  try { md = JSON.parse(el.textContent); } catch (e) { return; }
  setLang(md.lang, md.tn);
  const ui = { ...UI0 };
  const get = (f) => fetch("/data/flights/" + f).then((r) => (r.ok && !(r.headers.get("content-type") || "").includes("html") ? r.text() : null)).catch(() => null);
  let lfText = null, busy = false;
  const out = (sel, html, focus) => {
    const o = document.querySelector(sel);
    if (!o) return;
    o.outerHTML = html;
    if (focus) { const f = document.querySelector(focus); if (f) f.focus(); }
  };

  document.addEventListener("change", async (e) => {
    const t = e.target;
    if (!t || !t.closest || !t.closest(".wrap.fl")) return;
    if (t.id === "fl-m") {
      const m = t.value;
      if (busy || m === md.m) return;
      busy = true;
      try {
        if (!lfText) lfText = await get("loadfactor.csv");
        const ks = [m, shift(m, -12), shift(m, -24)];
        const tx = await Promise.all(ks.map((k) => get("routes/" + k + ".csv")));
        if (!lfText || tx.some((x) => !x)) { t.value = md.m; return; }
        const texts = {}; ks.forEach((k, i) => (texts[k] = tx[i]));
        const dn = ui.d >= 0 ? md.d[ui.d] : null, an = ui.a >= 0 ? md.a[ui.a] : null;
        md = { ...pack(lfTable(lfText), texts, m, md.ms), lang: md.lang, tn: md.tn };
        ui.d = dn === null ? -1 : md.d.indexOf(dn);
        ui.a = an === null ? -1 : md.a.indexOf(an);
        const w = document.querySelector(".wrap.fl");
        w.innerHTML = body(md, ui);
        const s = document.getElementById("fl-m"); if (s) s.focus();
      } finally { busy = false; }
      return;
    }
    const f = t.getAttribute("data-f");
    if (f) {
      ui[f] = f === "ap" ? (t.value === "-1" ? "ALL" : t.value) : +t.value;
      out("#fl-three", three(md, ui), `#fl-three select[data-f="${f}"]`);
    }
  });

  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest(".wrap.fl [data-tab], .wrap.fl [data-more]");
    if (!b) return;
    const tab = b.getAttribute("data-tab"), more = b.getAttribute("data-more");
    if (tab) { ui.tab = tab; out("#fl-rkd", rank(md, 1, ui), `#fl-rkd [data-tab="${tab}"]`); }
    else if (more === "d") { ui.allD = !ui.allD; out("#fl-rkd", rank(md, 1, ui), '#fl-rkd [data-more]'); }
    else if (more === "a") { ui.allA = !ui.allA; out("#fl-rka", rank(md, 2, ui), '#fl-rka [data-more]'); }
  });

})();
