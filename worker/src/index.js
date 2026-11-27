// taiwandata-updater：Cloudflare Worker（免費方案），只用 Cloudflare，不經過任何第三方。
// 排程（UTC）：每小時 10 分 水庫；每小時 40 分 台電即時發電；25 分（每 6 小時）台電每日表格；55 分 內政部出生死亡（一次抓一頁）和水利署水情燈號（每 3 小時看一次官網）；台灣半夜備份。
// Cloudflare 排程設定：10,40 * * * *、25 1,2,7,8,13,14,19,20 * * * 、55 * * * * 和 * * * * *（每 5 分鐘那次做大檔案分段處理，其他分鐘預先畫頁）
// 網站讀 /data/... 時回傳 R2 裡最新的檔案，R2 沒有就交給 Cloudflare Pages 原本的檔案。
// 首頁、各水庫小頁、出生死亡、航班、旅客頁：排程每分鐘用最新資料預先畫好一頁存進 R2（pages/），有人開網頁時直接送出。
// 還沒畫好的頁面才退回舊做法：在 Pages 的靜態頁尾端加一行 <script>，由瀏覽器重畫。
// 程式碼裡沒有任何金鑰。
import { update, backup, ORIGIN } from "./reservoir.js";
import { updateBirths } from "./births_fetch.js";
import { updateAlert } from "./alert_fetch.js";
import { updateFlights } from "./flights_fetch.js";
import { updateTravel } from "./travel_fetch.js";
import { renderNext, pageKey, shellKey, SHELL_VER } from "./prerender.js";
import HOME_JS from "../build/client_home.txt";
import RES_JS from "../build/client_reservoir.txt";
import BIRTHS_JS from "../build/client_births.txt";
import FLIGHTS_JS from "../build/client_flights.txt";
import TRAVEL_JS from "../build/client_travel.txt";

const TYPES = { json: "application/json; charset=utf-8", csv: "text/csv; charset=utf-8", js: "text/javascript; charset=utf-8", png: "image/png", ods: "application/vnd.oasis.opendocument.spreadsheet" };
const LIVE = { "data/home/live.js": HOME_JS, "data/reservoir/live.js": RES_JS, "data/births/live.js": BIRTHS_JS, "data/flights/live.js": FLIGHTS_JS, "data/tourism/live.js": TRAVEL_JS };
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
    if (cron === "* * * * *" && m % 5 !== 0) {  // 每分鐘：預先畫好一頁（或一批水庫小頁）
      ctx.waitUntil(renderNext(env, rd).then(...log("預先畫頁")));
      return;
    }
    if (cron.includes("/5") || cron === "* * * * *") {  // 每 5 分鐘：民航局、觀光署這種大檔案，一次做一小段
      if (m % 10 < 5) ctx.waitUntil(updateFlights(env, rd).then(...log("航班")));
      // 觀光署一天只要檢查 6 次；沒事做的時候這一格也給民航局用
      else ctx.waitUntil(updateTravel(env).then((s) => (s === "觀光署：今天都檢查過了" ? updateFlights(env, rd) : s)).then(...log("觀光/航班")));
      return;
    }
    if (m < 20) ctx.waitUntil(update(env).then(...log("水庫")));
    else if (m >= 50) {
      ctx.waitUntil(updateBirths(env, rd).then(...log("出生死亡")));
      ctx.waitUntil(updateAlert(env, rd, h % 3 === 0).then(...log("水情燈號")));
    }
    // 電力頁 2026-11-27 拿掉（Shane：「我不想要電力那一頁」），不再抓台電；40 分那次只剩台灣半夜的備份
    else if (m >= 35 && h === 16) ctx.waitUntil(backup(env).then(...log("備份")));
  },
  async fetch(request, env, ctx) {
    try {
      return await serve(request, env, ctx);
    } catch (e) {  // 出任何錯都交給 Pages，網站不會掛
      console.log("fetch 失敗，改用 Pages：", String(e));
      return fetch(request);
    }
  },
};

async function serve(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith("/__shell/")) return upload(request, env, path.slice("/__shell/".length));
    // 電力頁拿掉了：舊網址永久轉到房市頁（房市頁還沒有該語言版時，先轉到中文版）
    const pw = path.match(/^\/(?:(en|jp|kr)\/)?power(?:\/.*)?$/);
    if (pw) return Response.redirect(url.origin + (HOUSING[pw[1] || ""] || "/housing/"), 301);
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
// 電力頁拿掉後，各語言舊網址轉到哪裡（房市頁的英日韓版上線後改成 /en/housing/ 等）
const HOUSING = { "": "/housing/", en: "/housing/", jp: "/housing/", kr: "/housing/" };

// 上傳新版靜態頁到 R2 shell/（網站建好後由 Claude 的建置環境上傳，不用再拖檔案到 Pages）。
// 只認一組通行碼：程式裡只放它的 SHA-256，通行碼本身不在程式碼、對話或任何檔案裡。
const UPLOAD_SHA256 = "1a2305984fd2990385391b646fb07571ffdfea5c349de1b3a29e667068bae228";
async function upload(request, env, key) {
  const tok = request.headers.get("x-upload-token") || "";
  const dig = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tok)));
  const hex = [...dig].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (tok.length < 32 || hex !== UPLOAD_SHA256) return new Response("forbidden", { status: 403 });
  if (!/^[a-z0-9_.\/-]+$/i.test(key) || key.includes("..") || key.startsWith("/")) return new Response("bad key", { status: 400 });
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
