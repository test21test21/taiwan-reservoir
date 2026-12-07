// 給搜尋引擎看的部分（讀者看不到，網頁外觀不變）：
// 1. 結構化資料（JSON-LD）：網站名稱、麵包屑（首頁 › 單元 › 這一頁）、資料頁的官方來源。在網頁送出時加在 </body> 前面。
// 2. 網站地圖：每個網址的「最後更新時間」改成這一頁真正重畫的時間（原本停在 11/27）。
// 3. IndexNow：每天一次把前一天更新過的網址告訴 Bing、Naver 等（不用帳號；驗證檔照規定公開在網站根目錄）。
import { ORIGIN } from "./reservoir.js";

const SITE = "https://taiwandata.info";
const NAME = "Taiwan Data 台灣數據";
const PRE = { zh: "", en: "en/", ja: "jp/", ko: "kr/" };
const IN_LANG = { zh: "zh-Hant-TW", en: "en", ja: "ja", ko: "ko" };

// 各單元的官方來源（和各頁「資料來源」寫的一樣）
const AG = {
  wra: ["https://www.wra.gov.tw/", "經濟部水利署", "Water Resources Agency, Ministry of Economic Affairs", "経済部水利署", "경제부 수리서"],
  ris: ["https://www.ris.gov.tw/", "內政部戶政司", "Department of Household Registration, Ministry of the Interior", "内政部戸政司", "내정부 호정사"],
  caa: ["https://www.caa.gov.tw/", "交通部民用航空局", "Civil Aeronautics Administration, Ministry of Transportation and Communications", "交通部民用航空局", "교통부 민용항공국"],
  tour: ["https://admin.taiwan.net.tw/", "交通部觀光署", "Tourism Administration, Ministry of Transportation and Communications", "交通部観光署", "교통부 관광서"],
  land: ["https://www.land.moi.gov.tw/", "內政部地政司", "Department of Land Administration, Ministry of the Interior", "内政部地政司", "내정부 지정사"],
  stat: ["https://www.moi.gov.tw/", "內政部統計處", "Department of Statistics, Ministry of the Interior", "内政部統計処", "내정부 통계처"],
  cbc: ["https://www.cbc.gov.tw/", "中央銀行", "Central Bank of the Republic of China (Taiwan)", "中央銀行", "중앙은행"],
  mof: ["https://www.mof.gov.tw/", "財政部", "Ministry of Finance", "財政部", "재정부"],
};
// 各機關的開放資料都用「政府資料開放授權條款－第1版」（data.gov.tw 上的授權欄）
const LICENSE = "https://data.gov.tw/license";
const SOURCES = { reservoir: ["wra"], births: ["ris"], flights: ["caa"], tourism: ["tour", "caa"], housing: ["land", "stat", "cbc", "mof"] };
const LI = { zh: 1, en: 2, ja: 3, ko: 4 };
const L = (lang, zh, en, ja, ko) => (lang === "en" ? en : lang === "ja" ? ja : lang === "ko" ? ko : zh);

const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (m, k) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", nbsp: " " })[k]);
const clean = (s) => unesc(s).replace(/\s+/g, " ").trim();
const head = (title) => clean(title).split(/｜| \| /)[0].trim();          // 標題「｜」前面那段
const short = (title) => head(title).split(/：|: /)[0].trim();           // 再取「：」前面（出生頁各縣市：「臺北市出生與死亡人數」）

// 網頁送出時：讀標題、描述、正式網址、單元名稱，在 </body> 前加一段 JSON-LD
export function seoTag(request, res) {
  if (request.method !== "GET" || res.status !== 200) return res;
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  const path = new URL(request.url).pathname;
  const m = path.match(/^\/(?:(en|jp|kr)\/)?(?:([a-z-]+)\/(?:([a-z0-9-]+)\/)?)?$/);
  if (!m) return res;
  const lang = { en: "en", jp: "ja", kr: "ko" }[m[1]] || "zh";
  const pg = { title: "", desc: "", canon: "", sec: "", h1: "", h1n: 0, noindex: false, has: false, inLang: "" };
  return new HTMLRewriter()
    .on("html", { element(e) { pg.inLang = e.getAttribute("lang") || ""; } })
    // 有些頁沒寫 <html><head><body>（瀏覽器會自己補），所以不限定在 <head> 裡：只取第一個（圖表 SVG 裡也有 <title>）
    .on("title", { element() { pg.tn = (pg.tn || 0) + 1; }, text(t) { if (pg.tn === 1) pg.title += t.text; } })
    .on('meta[name="description"]', { element(e) { if (!pg.desc) pg.desc = e.getAttribute("content") || ""; } })
    .on('link[rel="canonical"]', { element(e) { if (!pg.canon) pg.canon = e.getAttribute("href") || ""; } })
    .on('meta[name="robots"]', { element(e) { if (/noindex/i.test(e.getAttribute("content") || "")) pg.noindex = true; } })
    .on('script[type="application/ld+json"]', { element() { pg.has = true; } })
    .on(".sitesection", { text(t) { pg.sec += t.text; } })
    .on(".wrap h1", { element() { pg.h1n++; }, text(t) { if (pg.h1n === 1) pg.h1 += t.text; } })
    .on("body", { element(e) { e.onEndTag((end) => { pg.done = true; const j = build(pg, lang, m[2] || "", m[3] || ""); if (j) end.before(j, { html: true }); }); } })
    // 沒寫 </body> 的頁（例如水庫總覽）：加在檔案最後
    .onDocument({ end(end) { if (pg.done) return; const j = build(pg, lang, m[2] || "", m[3] || ""); if (j) end.append(j, { html: true }); } })
    .transform(res);
}

function build(pg, lang, sec, sub) {
  if (pg.noindex || pg.has || !pg.canon.startsWith(SITE + "/")) return "";
  const home = SITE + "/" + PRE[lang];
  const site = { "@type": "WebSite", "@id": SITE + "/#website", name: NAME, url: SITE + "/", inLanguage: Object.values(IN_LANG) };
  const graph = [site];
  const secName = clean(pg.sec) || head(pg.title);
  const leaf = sub ? (sec === "reservoir" && clean(pg.h1) ? clean(pg.h1) : short(pg.title)) : "";
  if (sec) {
    const items = [[NAME, home], [secName, sub ? home + sec + "/" : pg.canon]];
    if (sub) items.push([leaf, pg.canon]);
    graph.push({ "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
  }
  const src = SOURCES[sec];
  let desc = clean(pg.desc);
  // Google 要求資料集描述至少 50 個字：太短的（例如水庫總覽）在後面補一句資料來源
  if (src && desc && desc.length < 50) desc += L(lang, "資料來源：", " Source: ", "出典：", " 출처: ") + src.map((k) => AG[k][LI[lang]]).join(L(lang, "、", ", ", "、", ", ")) + L(lang, "。", ".", "。", ".");
  if (src && desc.length >= 50) {
    graph.push({
      "@type": "Dataset", name: sub ? leaf : secName, description: desc, url: pg.canon,
      inLanguage: pg.inLang || IN_LANG[lang], isAccessibleForFree: true, license: LICENSE,
      spatialCoverage: { "@type": "Place", name: "Taiwan" },
      // Google 的資料集只認 Person／Organization（GovernmentOrganization 會被標「物件類型無效」）
      creator: src.map((k) => ({ "@type": "Organization", name: AG[k][LI[lang]], url: AG[k][0] })),
    });
  }
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return '<script type="application/ld+json">' + json + "</script>";
}

// ---------- 網站地圖：每個網址換上真正的更新時間 ----------
const MAPS = ["sitemap.xml", "sitemap-kr.xml"];
const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "+00:00");

async function listAll(env, prefix) {
  const out = [];
  let cursor;
  for (let i = 0; i < 6; i++) {
    const l = await env.SITE.list({ prefix, cursor, limit: 1000 });
    out.push(...l.objects);
    if (!l.truncated) break;
    cursor = l.cursor;
  }
  return out;
}
// 每一頁最後一次改動的時間：排程重畫的整頁（pages/）或新上傳的靜態頁（shell/），取比較新的；
// 水庫總覽頁（地圖）在瀏覽器畫，跟著水庫資料（data/latest.json）
async function lastmods(env) {
  const [pages, shells, lat] = await Promise.all([listAll(env, "pages/"), listAll(env, "shell/"), env.SITE.head("data/latest.json")]);
  const t = new Map();
  for (const [list, pre] of [[pages, "pages/"], [shells, "shell/"]]) for (const o of list) {
    if (!o.key.endsWith("index.html")) continue;
    const p = "/" + o.key.slice(pre.length, -"index.html".length);
    if (!t.has(p) || t.get(p) < o.uploaded) t.set(p, o.uploaded);
  }
  if (lat) for (const L of ["", "en/", "jp/", "kr/"]) { const p = "/" + L + "reservoir/"; if (!t.has(p) || t.get(p) < lat.uploaded) t.set(p, lat.uploaded); }
  return t;
}
async function baseMap(env, name) {
  const o = await env.SITE.get("shell/" + name);
  if (o) return o.text();
  const r = await fetch(ORIGIN + "/" + name, { cf: { cacheTtl: 0 } });
  if (!r.ok || !(r.headers.get("content-type") || "").includes("xml")) throw new Error("拿不到 " + name);
  return r.text();
}
export async function buildSitemap(env, name, times) {
  const xml = await baseMap(env, name);
  times = times || await lastmods(env);
  return xml.replace(/<loc>([^<]+)<\/loc>(\s*)<lastmod>[^<]*<\/lastmod>/g, (all, loc, sp) => {
    const t = loc.startsWith(SITE + "/") ? times.get(loc.slice(SITE.length)) : null;
    return t ? `<loc>${loc}</loc>${sp}<lastmod>${iso(t)}</lastmod>` : all;
  });
}
// /sitemap.xml、/sitemap-kr.xml：每個機房最多一小時算一次
export async function sitemapResponse(env, ctx, origin, name) {
  if (!MAPS.includes(name)) return null;
  const ck = new Request(origin + "/__seo/" + name);
  const head = { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" };
  const hit = await caches.default.match(ck);
  if (hit) return new Response(hit.body, { headers: head });
  const xml = await buildSitemap(env, name);
  ctx.waitUntil(caches.default.put(ck, new Response(xml, { headers: head })));
  return new Response(xml, { headers: head });
}

// ---------- IndexNow：每天一次，把上次之後更新過的網址送給 Naver 和 IndexNow 共用入口（Bing 等會互相分享） ----------
const KEY = "582790584fa751b118eaa0140ee98550";  // 照 IndexNow 規定公開放在 /<KEY>.txt，不是密碼
const ENDPOINTS = ["https://searchadvisor.naver.com/indexnow", "https://api.indexnow.org/indexnow"];
const IN_STATE = "state/indexnow.json";
export async function indexNow(env) {
  const so = await env.SITE.get(IN_STATE);
  const st = so ? await so.json() : {};
  const times = await lastmods(env);
  const since = st.last ? Date.parse(st.last) - 3600e3 : 0;
  const set = new Set();
  for (const name of MAPS) {
    const xml = await buildSitemap(env, name, times);
    for (const [, loc, lm] of xml.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]*)<\/lastmod>/g)) {
      if (loc.startsWith(SITE + "/") && Date.parse(lm) >= since) set.add(loc);
    }
  }
  const urls = [...set];
  const now = new Date().toISOString();
  if (!urls.length) { st.last = now; st.result = "沒有更新的網址"; await env.SITE.put(IN_STATE, JSON.stringify(st)); return st.result; }
  const body = JSON.stringify({ host: "taiwandata.info", key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls.slice(0, 10000) });
  const res = await Promise.all(ENDPOINTS.map((u) => fetch(u, { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body })
    .then((r) => r.status).catch((e) => String(e).slice(0, 80))));
  // 至少一個入口收下（200／202）才往前推；都失敗的話明天連今天的一起再送
  if (res.some((x) => x === 200 || x === 202)) st.last = now;
  st.tried = now; st.count = urls.length; st.result = Object.fromEntries(ENDPOINTS.map((u, i) => [new URL(u).host, res[i]]));
  await env.SITE.put(IN_STATE, JSON.stringify(st));
  return st;
}
