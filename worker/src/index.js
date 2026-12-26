// taiwandata-updater：Cloudflare Worker（免費方案），只用 Cloudflare，不經過任何第三方。
// 排程（UTC）：每 2 分鐘 房市（一小步）；每天 01:07 IndexNow；每小時 10 分 水庫；55 分 內政部出生死亡（一次抓一頁）和水利署水情燈號（每 3 小時看一次官網）；台灣半夜 00:40 備份。
// Cloudflare 排程設定：10,40 * * * *、55 * * * *、* * * * * 和 */2 * * * *（每 5 分鐘那次做大檔案分段處理，其他分鐘預先畫頁）。電力 2026-11-28 全部拿掉。
// 網站讀 /data/... 時回傳 R2 裡最新的檔案，R2 沒有就交給 Cloudflare Pages 原本的檔案。
// 首頁、各水庫小頁、出生死亡、航班、旅客頁：排程每分鐘用最新資料預先畫好一頁存進 R2（pages/），有人開網頁時直接送出。
// 還沒畫好的頁面才退回舊做法：在 Pages 的靜態頁尾端加一行 <script>，由瀏覽器重畫。
// 程式碼裡沒有任何金鑰。
import { update, backup, repairStale, ORIGIN } from "./reservoir.js";
import { updateBirths } from "./births_fetch.js";
import { updateAlert } from "./alert_fetch.js";
import { updateFlights } from "./flights_fetch.js";
import { updateTravel } from "./travel_fetch.js";
import { renderNext, pageKey, shellKey, SHELL_VER } from "./prerender.js";
import { housingProbe } from "./housing_probe.js";
import { grab, RAW } from "./housing_grab.js";
import { housingStep, S as HS, LIVE_KEY as HOUSING_LIVE } from "./housing_update.js";
import HOME_JS from "../build/client_home.txt";
import RES_JS from "../build/client_reservoir.txt";
import BIRTHS_JS from "../build/client_births.txt";
import FLIGHTS_JS from "../build/client_flights.txt";
import FLIGHTS2_JS from "../build/client_flights2.txt";
import TRAVEL_JS from "../build/client_travel.txt";
import RELAY_JS from "../build/client_relay.txt";
import { relayTag, relaySubmit, relayCleanup, relayFlush } from "./relay.js";
import { navTag } from "./navname.js";
import { seoTag, sitemapResponse, indexNow } from "./seo.js";

const TYPES = { json: "application/json; charset=utf-8", csv: "text/csv; charset=utf-8", js: "text/javascript; charset=utf-8", png: "image/png", ods: "application/vnd.oasis.opendocument.spreadsheet" };
const LIVE = { "data/home/live.js": HOME_JS, "data/reservoir/live.js": RES_JS, "data/births/live.js": BIRTHS_JS, "data/flights/live.js": FLIGHTS_JS, "data/flights/app.js": FLIGHTS2_JS, "data/tourism/live.js": TRAVEL_JS, "data/wra/relay.js": RELAY_JS };
// 這些頁面在尾端加一行 <script>，由瀏覽器換上最新數字
const PAGES = { "/": "home", "/en/": "home", "/jp/": "home", "/kr/": "home", "/flights/": "flights", "/en/flights/": "flights", "/jp/flights/": "flights", "/kr/flights/": "flights", "/tourism/": "tourism", "/en/tourism/": "tourism", "/jp/tourism/": "tourism", "/kr/tourism/": "tourism" };

async function read(env, key) {
  const o = await env.SITE.get(key);
  if (o) return o.text();
  const r = await fetch(ORIGIN + "/" + key, { cf: { cacheTtl: 0 } });
  if (!r.ok || (r.headers.get("content-type") || "").includes("text/html")) return null;
  return (await r.text()).replace(/^﻿/, "");
}

export default {
  async scheduled(event, env, ctx) {
    const t = new Date(event.scheduledTime);
    const h = t.getUTCHours(), m = t.getUTCMinutes();
    const log = (name) => [(s) => console.log(name, "ok", JSON.stringify(s)), (e) => console.log(name, "失敗（沿用上一次）：", String(e))];
    const rd = (k) => read(env, k);
    const cron = event.cron || "";
    if (cron === "*/2 * * * *") {  // 房市：每 2 分鐘做一小步（下載一個檔、算一段、組資料或畫頁）
      ctx.waitUntil(housingStep(env, event.scheduledTime).then(...log("房市")));
      return;
    }
    if (cron === "* * * * *" && h === 1 && m === 7) {  // 台灣早上 9:07：IndexNow 通知搜尋引擎內容真的變了的網址，一天一次（Shane 12/9：「每天就夠了」；這一分鐘不畫頁）
      ctx.waitUntil(indexNow(env, event.scheduledTime).then(...log("IndexNow")));
      return;
    }
    if (cron === "* * * * *" && m % 5 !== 0) {  // 每分鐘：預先畫好一頁（或一批水庫小頁）
      // 有台灣讀者交回、已核對好的水庫數字時，這一分鐘先存水庫（見 relay.js），下一分鐘再畫頁
      // 一次性：清掉 12/8 起照抄的舊數字（見 reservoir.js repairStale）；每小時 10～20 分水庫排程在存檔，這段時間不做
      const fix = () => (m >= 9 && m <= 20 ? Promise.resolve(null) : repairStale(env).catch((e) => (console.log("水庫舊數字清理失敗：", String(e)), null)));
      ctx.waitUntil(relayFlush(env).catch((e) => (console.log("水庫（讀者交回）存檔失敗：", String(e)), null))
        .then((r) => (r ? console.log("水庫（讀者交回）ok", JSON.stringify(r)) : fix().then((f) => (f ? console.log("水庫舊數字清理", JSON.stringify(f))
          : renderNext(env, rd).then(...log("預先畫頁")))))));
      return;
    }
    if (cron.includes("/5") || cron === "* * * * *") {  // 每 5 分鐘：民航局、觀光署這種大檔案，一次做一小段
      if (m % 10 < 5) ctx.waitUntil(updateFlights(env, rd).then(...log("航班")));
      // 觀光署一天只要檢查 6 次；沒事做的時候這一格也給民航局用
      else ctx.waitUntil(updateTravel(env).then((s) => (s === "觀光署：今天都檢查過了" ? updateFlights(env, rd) : s)).then(...log("觀光/航班")));
      return;
    }
    if (m < 20) ctx.waitUntil(reservoirRun(env));
    else if (m >= 50) {
      ctx.waitUntil(updateBirths(env, rd).then(...log("出生死亡")));
      ctx.waitUntil(updateAlert(env, rd, h % 3 === 0).then(...log("水情燈號")));
    }
    // 電力 2026-11-27／28 全部拿掉（Shane：「我不想要電力那一頁」「電力把全部都拉掉」）；40 分那次只剩台灣半夜的備份
    else if (m >= 35 && h === 16) ctx.waitUntil(backup(env).then(...log("備份")));
    // 房市連線實測（2026-11-28 做完了，改成只在手動呼叫 _probe_housing 時跑）
  },
  async fetch(request, env, ctx) {
    try {
      // 台灣讀者、水庫資料又舊了：網頁尾端加一行小程式，請瀏覽器幫忙向水利署拿官方數字（見 relay.js）
      // 搜尋引擎看的結構化資料（seo.js）也在這裡加，讀者看不到
      // 英日韓選單裡旅客那一項的名稱（navname.js）；先換名稱，結構化資料才會讀到新的頁名
      return await relayTag(request, env, seoTag(request, navTag(request, await serve(request, env, ctx))));
    } catch (e) {  // 出任何錯都交給 Pages，網站不會掛
      console.log("fetch 失敗，改用 Pages：", String(e));
      return fetch(request);
    }
  },
};

// 水庫：抓不到就沿用上一次的數字，並把每次結果記在 data/status/reservoir.json（最後成功時間、最後錯誤），方便查是哪裡停了
async function reservoirRun(env) {
  const key = "data/status/reservoir.json";
  const o = await env.SITE.get(key);
  const st = o ? await o.json() : {};
  st.last_try = new Date().toISOString();
  try {
    const s = await update(env);
    if (s.same) {  // 抓得到，但沒有比網站現有的新（例如拿到舊副本）：不存檔，資料更新時間不動
      st.last_same = st.last_try; st.same_newest = s.newest;
      console.log("水庫", "沒有比較新的數字（最新觀測 " + s.newest + "），不存檔");
    } else {
      st.last_ok = st.last_try; st.data_time = s.generated_at; st.fails = 0; delete st.last_error;
      console.log("水庫", "ok", JSON.stringify(s));
    }
  } catch (e) {
    st.last_error = String(e).slice(0, 300); st.fails = (st.fails || 0) + 1;
    console.log("水庫", "失敗（沿用上一次）：", st.last_error);
  }
  try { await relayCleanup(env); } catch (e) { console.log("清讀者交回的舊資料失敗：", String(e)); }
  await env.SITE.put(key, JSON.stringify(st), { httpMetadata: { contentType: TYPES.json } });
}

async function serve(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith("/__shell/")) return upload(request, env, path.slice("/__shell/".length));
    if (path === "/sitemap.xml" || path === "/sitemap-kr.xml") {  // 網站地圖：換上每一頁真正的更新時間；出錯就用原本的檔案
      try { const r = await sitemapResponse(env, ctx, url.origin, path.slice(1)); if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r; }
      catch (e) { console.log("網站地圖失敗，用原本的：", String(e)); }
    }
    if (path === "/data/wra/submit") return request.method === "POST" ? relaySubmit(request, env) : new Response("POST only", { status: 405 });
    // 電力頁拿掉了：舊網址永久轉到同一語言的房市頁（R2 裡沒有那個語言版時，轉到中文版）
    const pw = path.match(/^\/(?:(en|jp|kr)\/)?power(?:\/.*)?$/);
    if (pw) {
      const to = pw[1] && await env.SITE.head(shellKey(pw[1] + "/housing/")) ? "/" + pw[1] + "/housing/" : "/housing/";
      return Response.redirect(url.origin + to, 301);
    }
    // 電力資料也拿掉了：舊的檔案（含 Pages 上 11/13 的舊版）一律回 410，不再送出
    if (path.startsWith("/data/power/")) return new Response("gone", { status: 410, headers: { "cache-control": "public, max-age=86400" } });
    if (request.method === "GET" && path.startsWith("/data/")) {
      const key = path.slice(1);
      const ext = key.slice(key.lastIndexOf(".") + 1);
      const head = { "content-type": TYPES[ext], "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" };
      if (LIVE[key]) return new Response(LIVE[key], { headers: head });
      if (TYPES[ext] && !key.includes("..")) {
        const r = await fromR2(env, ctx, url.origin, key, head, 300);
        if (r) return r;
      }
    }
    const kind = PAGES[path] || (/^\/(?:(?:en|jp|kr)\/)?reservoir\/\d+\/$/.test(path) ? "reservoir"
    : /^\/(?:(?:en|jp|kr)\/)?births\/(?:[a-z-]+\/)?$/.test(path) ? "births" : null);
    if (kind && (request.method === "GET" || request.method === "HEAD")) {
      // 排程已經用最新資料畫好的整頁：直接送出，打開就是最新數字，不會跳
      const r = await fromR2(env, ctx, url.origin, pageKey(path.slice(1)), PAGE_HEAD, 60);
      if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r;
    }
    const get = request.method === "GET" || request.method === "HEAD";
    // 房市頁：排程用最新資料畫好的那一版（上線後才有）；沒有就用下面的靜態頁
    if (get && /^\/(?:(?:en|jp|kr)\/)?housing\/$/.test(path)) {
      const r = await fromR2(env, ctx, url.origin, pageKey(path.slice(1)), PAGE_HEAD, 60);
      if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : r;
    }
    const live = (res) => {  // 還沒預先畫好的頁：尾端加一行 <script>，由瀏覽器換上最新數字
      if (!kind || !(res.headers.get("content-type") || "").includes("text/html")) return res;
      const tag = '<script src="/data/' + kind + '/live.js" defer></script>';
      return new HTMLRewriter().on("body", { element(el) { el.append(tag, { html: true }); } }).transform(res);
    };
    // 新上傳的靜態頁（R2 shell/）：選單、樣式、新頁面（例如房市頁）都在這裡；R2 沒有才用 Pages 上 11/13 的舊檔
    if (get && !path.includes("..")) {
      const ext = /\.([a-z]+)$/.exec(path);
      if (!ext && !path.endsWith("/") && await env.SITE.head(shellKey(path.slice(1) + "/"))) return Response.redirect(url.origin + path + "/" + url.search, 301);
      const type = !ext || ext[1] === "html" ? PAGE_HEAD["content-type"] : SHELL_TYPES[ext[1]];
      if (type) {
        const r = await fromR2(env, ctx, url.origin, shellKey(path.slice(1)), { ...PAGE_HEAD, "content-type": type }, 60);
        if (r) return request.method === "HEAD" ? new Response(null, { headers: r.headers }) : live(r);
      }
    }
    const res = await fetch(request); // 其他檔案照常由 Cloudflare Pages 提供
    if (get && res.status === 404 && (res.headers.get("content-type") || "").includes("text/html")) {
      const nf = await env.SITE.get(shellKey("404.html"));  // 找不到的頁面也用新的選單
      if (nf) return new Response(nf.body, { status: 404, headers: PAGE_HEAD });
    }
    return live(res);
}

const PAGE_HEAD = {
  "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate",
  "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(), geolocation=()" };
const SHELL_TYPES = { xml: "application/xml; charset=utf-8", txt: "text/plain; charset=utf-8" };

// 上傳新版靜態頁到 R2 shell/（網站建好後由 Claude 的建置環境上傳，不用再拖檔案到 Pages）。
// 只認一組通行碼：程式裡只放它的 SHA-256，通行碼本身不在程式碼、對話或任何檔案裡。
const UPLOAD_SHA256 = "1a2305984fd2990385391b646fb07571ffdfea5c349de1b3a29e667068bae228";
async function upload(request, env, key) {
  const tok = request.headers.get("x-upload-token") || "";
  const dig = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tok)));
  const hex = [...dig].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (tok.length < 32 || hex !== UPLOAD_SHA256) return new Response("forbidden", { status: 403 });
  if (!/^[a-z0-9_.\/-]+$/i.test(key) || key.includes("..") || key.startsWith("/")) return new Response("bad key", { status: 400 });
  // 房市自動更新的中間檔（state/housing/，不公開）：讀、放（例如新版模板 tpl/）、刪
  if (key.startsWith("_hs/")) {
    const k = HS + key.slice(4);
    if (request.method === "GET") { const o = await env.SITE.get(k); return o ? new Response(o.body, { headers: { "content-type": o.httpMetadata?.contentType || "application/octet-stream", "x-r2-etag": o.etag } }) : new Response("none", { status: 404 }); }
    if (request.method === "PUT") {
      const body = await request.arrayBuffer();
      if (body.byteLength > 5e6) return new Response("too big", { status: 413 });
      const o = await env.SITE.put(k, body, { httpMetadata: { contentType: request.headers.get("content-type") || "application/octet-stream" } });
      return new Response("ok " + k + " " + o.etag);
    }
    if (request.method === "DELETE") { await env.SITE.delete(k); return new Response("deleted " + k); }
  }
  if (request.method === "PUT") {
    const body = await request.arrayBuffer();
    if (body.byteLength > 5e6) return new Response("too big", { status: 413 });
    const ext = /\.([a-z]+)$/.exec(key);
    await env.SITE.put("shell/" + key, body, { httpMetadata: { contentType: ext && SHELL_TYPES[ext[1]] || PAGE_HEAD["content-type"] } });
    // 這一頁之前預先畫好的版本是照舊靜態頁畫的：拿掉，等排程照新的靜態頁重畫（這段時間由瀏覽器補新數字）
    if (key.endsWith("index.html")) await env.SITE.delete("pages/" + key);
    return new Response("ok " + key);
  }
  if (request.method === "DELETE") { await env.SITE.delete("shell/" + key); return new Response("deleted " + key); }
  if (request.method === "POST" && key === "_purge_power") {  // 一次清掉 R2 裡所有電力的資料和頁面
    let n = 0;
    for (const pre of ["data/power/", "pages/power/", "pages/en/power/", "pages/jp/power/", "pages/kr/power/", "shell/power/", "shell/en/power/", "shell/jp/power/", "shell/kr/power/"]) {
      let cur;
      do {
        const l = await env.SITE.list({ prefix: pre, cursor: cur, limit: 1000 });
        if (l.objects.length) { await env.SITE.delete(l.objects.map((x) => x.key)); n += l.objects.length; }
        cur = l.truncated ? l.cursor : undefined;
      } while (cur);
    }
    return new Response("purged " + n);
  }
  if (request.method === "POST" && key === "_grab") {  // 房市：把一個官方檔案抓進 R2 raw/housing/（只限清單裡的政府網站）
    const { url, key: k } = await request.json();
    try { return Response.json(await grab(env, url, k)); } catch (e) { return Response.json({ error: String(e).slice(0, 200) }, { status: 502 }); }
  }
  if (request.method === "GET" && key.startsWith("_raw/")) {  // 讀回 raw/housing/ 的檔案（要通行碼，不公開）
    const o = await env.SITE.get(RAW + key.slice(5));
    return o ? new Response(o.body, { headers: { "content-type": "application/octet-stream", "x-r2-etag": o.etag } }) : new Response("none", { status: 404 });
  }
  if (request.method === "POST" && key === "_housing_step") return new Response(await housingStep(env));  // 手動做一步
  if (request.method === "POST" && key === "_flights_step") return new Response(await updateFlights(env, (k) => read(env, k)));  // 民航局：手動做一步（補舊年度檔用）
  if (request.method === "POST" && key === "_housing_live") {  // Shane 說上線後才打開：之後排程畫好的房市頁直接給訪客
    const on = (await request.text()).trim() === "on";
    if (on) await env.SITE.put(HOUSING_LIVE, new Date().toISOString());
    else {  // 關掉：退回靜態頁（這個機房的快取馬上清掉，其他機房最多 60 秒）
      const keys = ["", "en/", "jp/", "kr/"].map((L) => pageKey(L + "housing/"));
      await env.SITE.delete(HOUSING_LIVE); await env.SITE.delete(keys);
      await Promise.all(keys.map((k) => caches.default.delete(new Request(new URL(request.url).origin + "/__r2/" + k))));
    }
    return new Response("housing live " + (on ? "on" : "off"));
  }
  if (request.method === "POST" && key === "_probe_housing") {  // 手動實測一次（從離呼叫者最近的機房出去）
    return new Response(JSON.stringify(await housingProbe(env, "manual")), { headers: { "content-type": "application/json; charset=utf-8" } });
  }
  if (request.method === "POST" && key === "_version") {  // 一批上傳完：所有頁面照新的靜態頁重畫一次
    await env.SITE.put(SHELL_VER, new Date().toISOString());
    return new Response("version");
  }
  return new Response("method", { status: 405 });
}

// 讀 R2 前先看 Cloudflare 機房的快取（免費、不算 R2 次數）：同一個檔案每個機房最多每 ttl 秒讀一次 R2，
// 人再多 R2 讀取次數也不會跟著暴增，不會超過免費額度。
async function fromR2(env, ctx, origin, key, head, ttl) {
  const ck = new Request(origin + "/__r2/" + key);
  const cache = caches.default;
  const hit = await cache.match(ck);
  if (hit) return new Response(hit.body, { headers: { ...head, "last-modified": hit.headers.get("last-modified") || "" } });
  const o = await env.SITE.get(key);
  if (!o) return null;
  const buf = await o.arrayBuffer(), lm = o.uploaded.toUTCString();
  ctx.waitUntil(cache.put(ck, new Response(buf, { headers: { "content-type": head["content-type"] || "application/octet-stream", "cache-control": "public, max-age=" + ttl, "last-modified": lm } })));
  return new Response(buf, { headers: { ...head, "last-modified": lm } });
}
