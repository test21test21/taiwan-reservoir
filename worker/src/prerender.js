// 預先畫好整頁：排程每分鐘挑一個「資料已經更新、頁面還沒跟上」的頁面，用最新資料畫好整頁存到 R2 的 pages/。
// 有人開網頁時直接送出畫好的頁面（伺服器幾乎不用算），打開就是最新數字，不會先出現舊數字再跳。
// 免費方案每次排程只能算 10 毫秒，所以一次只畫一頁（各水庫小頁一次畫 12 頁）。
import { ORIGIN } from "./reservoir.js";
import { reservoirData, powerData, rows } from "./home.js";
import { load as pLoad, page as pPage, setLang as pLang, reserveBlock } from "./power.js";
import { load as rLoad, page as rPage, context as rContext } from "./reservoir_page.js";
import { load as bLoad, page as bPage, setLang as bLang, SLUGS } from "./births_page.js";
import { load as fLoad, page as fPage, setLang as fLang, routeKeys, parseWorld } from "./flights_page.js";
import { load as tLoad, page as tPage } from "./travel_page.js";
import { readCSV } from "./py.js";
import C from "./consts.json";

const LANGS = [["zh", ""], ["en", "en/"], ["ja", "jp/"], ["ko", "kr/"]];
const STATE = "state/render.json";
const BATCH = 12;  // 各水庫小頁一次畫幾頁
export const pageKey = (path) => "pages/" + path + "index.html";  // path：""、"en/"、"power/"、"jp/reservoir/10201/"…

// 用 HTMLRewriter 把 Pages 上的靜態頁換上新內容（和瀏覽器端重畫做的事一樣）
async function shell(path) {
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
  await env.SITE.put(pageKey(path), html, { httpMetadata: { contentType: "text/html; charset=utf-8" } });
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
const POWER_SRC = ["data/power/latest.json", "data/power/reserve.csv", "data/power/daily.csv", "data/power/forecast.csv"];
const FL_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", "data/flights/loadfactor.csv", "data/flights/routes/ytd.json", "data/flights/source.json"];
const TV_SRC = ["data/flights/segments.csv", "data/flights/airports.csv", ...["inbound", "outbound", "totals", "purpose", "ports"].map((f) => `data/travel/${f}.csv`)];

// 所有頁面，越前面越先畫
async function jobs(R) {
  const out = [];
  for (const [lang, pre] of LANGS) out.push({ key: "home:" + lang, paths: [pre], src: [...RES_SRC.slice(0, 2), ...POWER_SRC.slice(0, 2)], run: (env) => home(env, R, lang, pre) });
  // 電力頁分兩次畫（免費方案一次只能算 10 毫秒）：先畫最重的「每天備轉容量率」區塊，再畫整頁
  for (const [lang] of LANGS) out.push({ key: "powres:" + lang, paths: [], src: ["data/power/reserve.csv"], run: (env) => powerReserve(env, R, lang) });
  for (const [lang, pre] of LANGS) out.push({ key: "power:" + lang, paths: [pre + "power/"], src: [...POWER_SRC, PWR(lang)], run: (env) => power(env, R, lang, pre) });
  const lat = await R.text("data/latest.json");
  const ids = lat ? [...new Set(JSON.parse(lat).reservoirs.filter((r) => r.name).map((r) => String(r.id)))].sort() : [];
  for (let i = 0; i < ids.length; i += BATCH) for (const [lang, pre] of LANGS) {
    const part = ids.slice(i, i + BATCH);
    out.push({ key: `res:${lang}:${part[0]}`, paths: part.map((id) => `${pre}reservoir/${id}/`), src: RES_SRC, run: (env) => reservoirs(env, R, lang, pre, part) });
  }
  for (const [lang, pre] of LANGS) out.push({ key: "flights:" + lang, paths: [pre + "flights/"], src: FL_SRC, run: (env) => flights(env, R, lang, pre) });
  for (const [lang, pre] of LANGS) out.push({ key: "tourism:" + lang, paths: [pre + "tourism/"], src: TV_SRC, run: (env) => tourism(env, R, lang, pre) });
  for (const slug of ["", ...Object.values(SLUGS)]) for (const [lang, pre] of LANGS)
    out.push({ key: `births:${lang}:${slug}`, paths: [`${pre}births/${slug ? slug + "/" : ""}`], src: ["data/births/monthly.csv"], run: (env) => births(env, R, lang, pre, slug) });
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
  const [lat, hist, pl, rv] = await Promise.all(["data/latest.json", "data/history.csv", "data/power/latest.json", "data/power/reserve.csv"].map(R.text));
  const hourly = pl ? await R.text("data/power/hourly/" + JSON.parse(pl).time.slice(0, 7) + ".csv") : null;
  const r = lat && hist ? reservoirData(lat, hist) : null;
  const p = pl && rv ? powerData(pl, rv, hourly) : null;
  if (!r || !p) throw new Error("首頁資料不齊");
  const o = rows(lang, r, p);
  const rw = new HTMLRewriter();
  for (const [k, href] of [["reservoir", "reservoir/"], ["power", "power/"]]) {
    const x = o[k], row = `a.row[href="${href}"] `;
    rw.on(row + ".fig .num", { element(e) { e.setInnerContent(x.num, H); } })
      .on(row + ".fig .chg", { element(e) { e.remove(); } })
      .on(row + ".fig", { element(e) { if (x.chg) e.append(x.chg, H); } })
      .on(row + ".viz svg.chart", { element(e) { e.remove(); } })
      .on(row + ".viz", { element(e) { e.prepend(x.chart, H); } })
      .on(row + ".when", { element(e) { e.setInnerContent(x.when); } });
  }
  if (o.updated) rw.on(".hero .meta span:nth-child(2)", { element(e) { e.setInnerContent(o.updated, H); } });
  await save(env, pre, rw.transform(await shell(pre)));
}

const PWR = (lang) => `work/render/power-reserve.${lang}.html`;
async function powerReserve(env, R, lang) {
  pLang(lang);
  const rv = await R.text("data/power/reserve.csv");
  const [, reserve] = pLoad({ "latest.json": "{}", "reserve.csv": rv, "daily.csv": "date\n", "forecast.csv": "date\n", hourly: [] });
  await env.SITE.put(PWR(lang), reserveBlock(reserve), { customMetadata: { v: await R.ver("data/power/reserve.csv") } });
}
// 電力頁（和 client_power.js 一樣）
async function power(env, R, lang, pre) {
  const latest = await R.text("data/power/latest.json");
  const month = JSON.parse(latest).time.slice(0, 7);
  const [reserve, daily, forecast, hourly] = await Promise.all(["reserve.csv", "daily.csv", "forecast.csv", "hourly/" + month + ".csv"].map((f) => R.text("data/power/" + f)));
  pLang(lang);
  const files = { "latest.json": latest, "reserve.csv": reserve, "daily.csv": daily, "forecast.csv": forecast || "date\n", hourly: hourly ? [hourly] : [] };
  // 上一步先畫好的區塊；沒有或資料版本不同就當場畫
  const cached = await env.SITE.get(PWR(lang));
  const fresh = cached && cached.customMetadata && cached.customMetadata.v === await R.ver("data/power/reserve.csv");
  const { html, desc } = pPage(() => "", () => "", ...pLoad(files), null, null, fresh ? { reserve: await cached.text() } : undefined);
  const a = html.indexOf('<div class="wrap">'), b = html.indexOf("\n" + C.power.JS);
  if (a < 0 || b < 0) throw new Error("電力頁畫不出來");
  const path = pre + "power/";
  await save(env, path, swap(new HTMLRewriter(), { wrap: html.slice(a, b), desc }).transform(await shell(path)));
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
    await save(env, path, swap(rw, { title: o.title, desc: o.desc, wrap: null }, null).transform(await shell(path)));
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
  await save(env, path, swap(new HTMLRewriter(), o, "bd-data").transform(await shell(path)));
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
  const files = await flightFiles(R, true);
  fLang(lang);
  const o = fPage(parseWorld(await R.text("data/world-map.json")), fLoad(files));
  const path = pre + "flights/";
  await save(env, path, swap(new HTMLRewriter(), o, "rt-data").transform(await shell(path)));
}
async function tourism(env, R, lang, pre) {
  const ff = await flightFiles(R, false);
  const tf = {};
  for (const f of ["inbound", "outbound", "totals", "purpose", "ports"]) tf[f + ".csv"] = await R.text(`data/travel/${f}.csv`);
  fLang(lang);
  const o = tPage(parseWorld(await R.text("data/world-map.json")), tLoad(tf), fLoad(ff));
  const path = pre + "tourism/";
  await save(env, path, swap(new HTMLRewriter(), o, "tv-data").transform(await shell(path)));
}
