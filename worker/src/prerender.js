// 預先畫好整頁：排程每分鐘挑一個「資料已經更新、頁面還沒跟上」的頁面，用最新資料畫好整頁存到 R2 的 pages/。
// 有人開網頁時直接送出畫好的頁面（伺服器幾乎不用算），打開就是最新數字，不會先出現舊數字再跳。
// 免費方案每次排程只能算 10 毫秒，所以一次只畫一頁（各水庫小頁一次畫 12 頁）。
import { ORIGIN } from "./reservoir.js";
import { reservoirData, rows, housingRow } from "./home.js";
import { load as rLoad, page as rPage, context as rContext } from "./reservoir_page.js";
import { load as bLoad, page as bPage, setLang as bLang, SLUGS } from "./births_page.js";
import { load as fLoad, page as fPage, setLang as fLang, routeKeys, parseWorld } from "./flights_page.js";
import { load as tLoad, page as tPage } from "./tourism_page.js";
import { lfTable, monthsOf, pack, page as f2Page, setLang as f2Lang, shift as f2Shift } from "./flights2.js";
import { names as f2Names } from "./flights2_names.js";
import { readCSV } from "./py.js";
import C from "./consts.json";

const LANGS = [["zh", ""], ["en", "en/"], ["ja", "jp/"], ["ko", "kr/"]];
const STATE = "state/render.json";
const BATCH = 12;  // 各水庫小頁一次畫幾頁
export const pageKey = (path) => "pages/" + path + "index.html";  // path：""、"en/"、"power/"、"jp/reservoir/10201/"…

// 用 HTMLRewriter 把靜態頁換上新內容（和瀏覽器端重畫做的事一樣）。
// 靜態頁先用 R2 shell/ 裡新上傳的版本（選單、樣式改了不用重新上傳 Pages），沒有才用 Pages 上的。
export const shellKey = (path) => "shell/" + path + (path === "" || path.endsWith("/") ? "index.html" : "");
export const SHELL_VER = "shell/_version";  // 每次上傳一批靜態頁，最後改這個檔；所有頁面會照新的靜態頁重畫
async function shell(path, env) {
  const o = env && await env.SITE.get(shellKey(path));
  if (o) return new Response(o.body, { headers: { "content-type": "text/html; charset=utf-8" } });
  const r = await fetch(ORIGIN + "/" + path, { cf: { cacheTtl: 0 } });
  if (!r.ok || !(r.headers.get("content-type") || "").includes("text/html")) throw new Error("拿不到靜態頁 " + path);
  return r;
}
const H = { html: true };
function swap(rw, o, dataId) {  // .wrap、標題、描述、頁面資料
  if (o.wrap) rw.on("div.wrap", { element(e) { e.replace(o.wrap, H); } });
  if (o.title) rw.on("title", { element(e) { e.setInnerContent(o.title); } }).on('meta[property="og:title"]', { element(e) { e.setAttribute("content", o.title); } });
  rw.on('meta[name="description"]', { element(e) { e.setAttribute("content", o.desc); } }).on('meta[property="og:description"]', { element(e) { e.setAttribute("content", o.desc); } });
  if (dataId) rw.on("script#" + dataId, { element(e) { e.setInnerContent(o.json, H); } });
  return rw;
}
async function save(env, path, res) {
  const html = (await res.text()).replace(/<script src="\/data\/[a-z]+\/live\.js" defer><\/script>/g, "");  // 保險：畫好的頁不需要瀏覽器再重畫
  if (html.length < 2000 || !html.includes("</html>")) throw new Error("畫出來的頁面不完整 " + path);
  // 跟上次畫的一模一樣就不重寫：網站地圖的「最後更新時間」和 IndexNow 只在內容真的變了才動
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const old = await env.SITE.head(pageKey(path));
  if (old && old.customMetadata && old.customMetadata.h === h) return;
  await env.SITE.put(pageKey(path), html, { httpMetadata: { contentType: "text/html; charset=utf-8" }, customMetadata: { h } });
}

// 一次排程裡，同一個檔案只讀一次
function reader(env, read) {
  const memo = new Map(), ver = new Map();
  return {
    text: (k) => { if (!memo.has(k)) memo.set(k, read(k)); return memo.get(k); },
    // 資料版本：R2 檔案的 etag；R2 沒有（還在用 Pages 的舊檔）就是 "p"
    ver: (k) => { if (!ver.has(k)) ver.set(k, env.SITE.head(k).then((o) => (o ? o.etag : "p"))); return ver.get(k); },
  };
}

const RES_SRC = ["data/latest.json", "data/history.csv", "data/reservoir_info.json", "data/alert.json"];
const HOUSING_SRC = ["state/housing/out/data.json", "state/housing/live"];  // 房市自動更新（上線後首頁房市那一列跟著換）
const FL_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", "data/flights/loadfactor.csv", "data/flights/routes/ytd.json", "data/flights/source.json"];
const FL_INDEX = "data/flights/routes/index.json";  // 航班新版：有哪些月份的航線檔（每次寫航線檔都會重寫，所以也代表航線檔有沒有變）
const TV_F = ["inbound", "outbound", "totals", "ports", "outports"];  // 旅客頁（2026-12 新版）用到的觀光署資料；outports 是出國各港口
const TV_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", ...TV_F.map((f) => `data/travel/${f}.csv`)];

// 所有頁面，越前面越先畫
async function jobs(R) {
  const out = [];
  // 電力頁 2026-11-27 拿掉（Shane：「我不想要電力那一頁」）：不再畫電力頁，首頁只更新水庫那一列
  for (const [lang, pre] of LANGS) out.push({ key: "home:" + lang, paths: [pre], src: [...RES_SRC.slice(0, 2), ...HOUSING_SRC], run: (env) => home(env, R, lang, pre) });
  const lat = await R.text("data/latest.json");
  const ids = lat ? [...new Set(JSON.parse(lat).reservoirs.filter((r) => r.name).map((r) => String(r.id)))].sort() : [];
  for (let i = 0; i < ids.length; i += BATCH) for (const [lang, pre] of LANGS) {
    const part = ids.slice(i, i + BATCH);
    out.push({ key: `res:${lang}:${part[0]}`, paths: part.map((id) => `${pre}reservoir/${id}/`), src: RES_SRC, run: (env) => reservoirs(env, R, lang, pre, part) });
  }
  // 航班頁的靜態頁也算資料來源：新版（2026-12）靜態頁上傳後馬上照新版重畫
  for (const [lang, pre] of LANGS) out.push({ key: "flights:" + lang, paths: [pre + "flights/"], src: [...FL_SRC, FL_INDEX, shellKey(pre + "flights/")], run: (env) => flights(env, R, lang, pre) });
  // 旅客頁的靜態頁也算資料來源：新版靜態頁上傳後馬上照新版重畫
  for (const [lang, pre] of LANGS) out.push({ key: "tourism:" + lang, paths: [pre + "tourism/"], src: [...TV_SRC, shellKey(pre + "tourism/")], run: (env) => tourism(env, R, lang, pre) });
  for (const slug of ["", ...Object.values(SLUGS)]) for (const [lang, pre] of LANGS)
    out.push({ key: `births:${lang}:${slug}`, paths: [`${pre}births/${slug ? slug + "/" : ""}`], src: ["data/births/monthly.csv"], run: (env) => births(env, R, lang, pre, slug) });
  for (const j of out) j.src = [...j.src, SHELL_VER];  // 靜態頁換新版時，每一頁都重畫一次
  return out;
}

export async function renderNext(env, read) {
  const R = reader(env, read);
  const so = await env.SITE.get(STATE);
  const st = so ? await so.json() : { done: {}, fail: {} };
  for (const j of await jobs(R)) {
    const v = (await Promise.all(j.src.map(R.ver))).join("|");
    if (st.done[j.key] === v) continue;
    if ((st.fail[j.key] || 0) >= 3 && st.failv && st.failv[j.key] === v) continue;  // 這一版畫了 3 次都失敗：等下一版資料
    // 先記一次「嘗試」，萬一超過 CPU 被中斷，下次才知道
    st.fail[j.key] = (st.failv && st.failv[j.key] === v ? st.fail[j.key] || 0 : 0) + 1;
    (st.failv ||= {})[j.key] = v;
    if (st.fail[j.key] >= 3) {
      // 已經失敗 2 次：先把舊的畫好頁拿掉，網站退回原本的做法（靜態頁＋瀏覽器補新數字），不會一直顯示舊數字
      await env.SITE.delete(j.paths.map(pageKey));
    }
    await env.SITE.put(STATE, JSON.stringify(st));
    await j.run(env);
    st.done[j.key] = v;
    delete st.fail[j.key]; delete st.failv[j.key];
    await env.SITE.put(STATE, JSON.stringify(st));
    return "畫好 " + j.key;
  }
  return "頁面都是最新的";
}

// 首頁：「水庫」「電力」兩列（和 client_home.js 一樣）
async function home(env, R, lang, pre) {
  const [lat, hist] = await Promise.all(["data/latest.json", "data/history.csv"].map(R.text));
  const r = lat && hist ? reservoirData(lat, hist) : null;
  if (!r) throw new Error("首頁資料不齊");
  const o = rows(lang, r, null);
  const rw = new HTMLRewriter();
  for (const [k, href] of [["reservoir", "reservoir/"]]) {
    const x = o[k], row = `a.row[href="${href}"] `;
    rw.on(row + ".fig .num", { element(e) { e.setInnerContent(x.num, H); } })
      .on(row + ".fig .chg", { element(e) { e.remove(); } })
      .on(row + ".fig", { element(e) { if (x.chg) e.append(x.chg, H); } })
      .on(row + ".viz svg.chart", { element(e) { e.remove(); } })
      .on(row + ".viz", { element(e) { e.prepend(x.chart, H); } })
      .on(row + ".when", { element(e) { e.setInnerContent(x.when); } });
  }
  if (o.updated) rw.on(".hero .meta span:nth-child(2)", { element(e) { e.setInnerContent(o.updated, H); } });
  // 房市那一列：房市自動更新上線（state/housing/live）後才換；長條下面的季別只有靜態頁本來就有時才換
  if (await env.SITE.head("state/housing/live")) {
    const hd = await env.SITE.get("state/housing/out/data.json");
    const x = hd ? housingRow(lang, await hd.json()) : null, row = 'a.row[href="housing/"] ';
    if (x) rw.on(row + ".fig .num", { element(e) { e.setInnerContent(x.num, H); } })
      .on(row + ".fig .chg", { element(e) { e.remove(); } })
      .on(row + ".fig", { element(e) { if (x.chg) e.append(x.chg, H); } })
      .on(row + ".viz svg.chart", { element(e) { e.replace(x.chart, H); } })
      .on(row + ".viz span.ql", { element(e) { e.replace(x.labels, H); } })
      .on(row + ".when", { element(e) { e.setInnerContent(x.when); } });
  }
  await save(env, pre, rw.transform(await shell(pre, env)));
}

// 各水庫小頁（和 client_reservoir.js 一樣），一次一批
async function reservoirs(env, R, lang, pre, ids) {
  const [lat, hist, info, al] = await Promise.all(RES_SRC.map(R.text));
  const d = rLoad(lat, hist, info);
  let alert = null;
  try { alert = al ? JSON.parse(al) : null; } catch (e) { alert = null; }
  const ctx = rContext(d.latest, lang);
  // history.csv 只掃一次，挑出這批水庫的列
  const lines = hist.split("\n"), want = new Set(ids), mine = new Map(ids.map((id) => [id, []]));
  const idCol = lines[0].split(",").indexOf("id");
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    const a = l.indexOf(","), id = idCol === 1 ? l.slice(a + 1, l.indexOf(",", a + 1)) : l.split(",")[idCol];
    if (want.has(id)) mine.get(id).push(l);
  }
  for (const id of ids) {
    const r = d.latest.reservoirs.find((x) => String(x.id) === id && x.name);
    if (!r) continue;
    const h = histRows(lines[0], mine.get(id), id);
    const o = rPage(r, d.info[id], h, alert, ctx.byRegion[r.region], ctx.updated, lang);
    const path = `${pre}reservoir/${id}/`;
    const rw = new HTMLRewriter().on("div.wrap", { element(e) { e.setInnerContent(o.body, H); } });
    await save(env, path, swap(rw, { title: o.title, desc: o.desc, wrap: null }, null).transform(await shell(path, env)));
  }
}
// reservoir_page.histOf() 的同樣結果，只是不用每頁重掃整個檔案
function histRows(head, ls, id) {
  const out = [];
  for (const row of readCSV([head, ...ls].join("\n"))) {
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

async function births(env, R, lang, pre, slug) {
  const csv = await R.text("data/births/monthly.csv");
  const name = slug ? Object.keys(SLUGS).find((c) => SLUGS[c] === slug) : "全台";
  const { data, pop } = bLoad(csv);
  if (!data[name]) return;
  const shapes = JSON.parse(await R.text("reservoir/taiwan-map.json"));
  bLang(lang);
  const o = bPage(shapes, data, pop, name, slug);
  const path = `${pre}births/${slug ? slug + "/" : ""}`;
  await save(env, path, swap(new HTMLRewriter(), o, "bd-data").transform(await shell(path, env)));
}

async function flightFiles(R, withRoutes) {
  const [segments, airports, loadfactor, ytd] = await Promise.all(["segments.csv", "airports.csv", "loadfactor.csv", "routes/ytd.json"].map((f) => R.text("data/flights/" + f)));
  const files = { "segments.csv": segments, "airports.csv": airports, "loadfactor.csv": loadfactor, "ytd.json": ytd, routes: {} };
  if (withRoutes) {
    const d0 = fLoad(files);
    const keys = routeKeys(d0.seg, d0.lf);
    const texts = await Promise.all(keys.map((k) => R.text("data/flights/routes/" + k + ".csv")));
    keys.forEach((k, i) => { if (texts[i]) files.routes[k] = texts[i]; });
  }
  return files;
}
async function flights(env, R, lang, pre) {
  const path = pre + "flights/";
  const sh = await (await shell(path, env)).text();
  if (sh.includes("航班頁（2026-12")) {  // 新版靜態頁：照 Shane 的 V4 版面（當月、去年同月、前年同月）
    const [lfText, idx] = await Promise.all([R.text("data/flights/loadfactor.csv"), R.text(FL_INDEX)]);
    if (!lfText || !idx) throw new Error("航班資料不齊");
    const lf = lfTable(lfText), ms = monthsOf(JSON.parse(idx).months, lf);
    if (!ms.length) throw new Error("航班：還沒有三年同月都齊的月份");
    const m = ms[0], ks = [m, f2Shift(m, -12), f2Shift(m, -24)];
    const tx = await Promise.all(ks.map((k) => R.text(`data/flights/routes/${k}.csv`)));
    if (tx.some((t) => !t)) throw new Error("航班：航線檔不齊");
    const texts = {}; ks.forEach((k, i) => (texts[k] = tx[i]));
    const nm = f2Names(lang);
    f2Lang(lang, nm);
    const o = f2Page(pack(lf, texts, m, ms), nm);
    await save(env, path, swap(new HTMLRewriter(), o, "fl-data").transform(new Response(sh, { headers: { "content-type": "text/html; charset=utf-8" } })));
    return;
  }
  const files = await flightFiles(R, true);
  fLang(lang);
  const o = fPage(parseWorld(await R.text("data/world-map.json")), fLoad(files));
  await save(env, path, swap(new HTMLRewriter(), o, "rt-data").transform(new Response(sh, { headers: { "content-type": "text/html; charset=utf-8" } })));
}
async function tourism(env, R, lang, pre) {
  const path = pre + "tourism/";
  const sh = await (await shell(path, env)).text();
  if (!sh.includes("旅客頁（2026-12")) return;  // 新版靜態頁還沒上傳：保留原本畫好的舊版頁面，不拿新內容套舊樣式
  const ff = await flightFiles(R, false);
  const tf = {};
  for (const f of TV_F) tf[f + ".csv"] = await R.text(`data/travel/${f}.csv`);
  fLang(lang);
  const o = tPage(tLoad(tf), fLoad(ff));
  await save(env, path, swap(new HTMLRewriter(), o, "tv-data").transform(new Response(sh, { headers: { "content-type": "text/html; charset=utf-8" } })));
}
