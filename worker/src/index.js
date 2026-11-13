// taiwandata-updater：Cloudflare Worker（免費方案），只用 Cloudflare，不經過任何第三方。
// 排程（UTC）：每小時 10 分 水庫；每小時 40 分 台電即時發電；25 分（每 6 小時）台電每日表格；台灣半夜備份。
// Cloudflare 排程設定：10,40 * * * * 和 25 1,2,7,8,13,14,19,20 * * *
// 網站讀 /data/... 時回傳 R2 裡最新的檔案，R2 沒有就交給 Cloudflare Pages 原本的檔案。
// 電力頁：在 Pages 的靜態頁尾端加一行 <script>，由瀏覽器用最新資料重畫（伺服器免費 CPU 只有 10 毫秒）。
// 程式碼裡沒有任何金鑰。
import { update, backup, ORIGIN } from "./reservoir.js";
import { updatePower } from "./power_fetch.js";
import POWER_JS from "../build/client_power.txt";

const TYPES = { json: "application/json; charset=utf-8", csv: "text/csv; charset=utf-8", js: "text/javascript; charset=utf-8" };
const LIVE = { "data/power/live.js": POWER_JS };
const POWER_PAGES = new Set(["/power/", "/en/power/", "/jp/power/", "/kr/power/"]);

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
    if (m < 20) ctx.waitUntil(update(env).then(...log("水庫")));
    else if (m < 35) {
      const part = h % 6 === 1 ? "reserve" : "daily";
      ctx.waitUntil(updatePower(env, rd, part).then(...log("電力 " + part)));
    } else {
      ctx.waitUntil(updatePower(env, rd, "live").then(...log("電力即時")));
      if (h === 16) ctx.waitUntil(backup(env).then(...log("備份")));
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path.startsWith("/data/")) {
      const key = path.slice(1);
      const ext = key.slice(key.lastIndexOf(".") + 1);
      const head = { "content-type": TYPES[ext], "cache-control": "public, max-age=300", "x-content-type-options": "nosniff", "access-control-allow-origin": "*" };
      if (LIVE[key]) return new Response(LIVE[key], { headers: head });
      if (TYPES[ext] && !key.includes("..")) {
        const o = await env.SITE.get(key);
        if (o) return new Response(o.body, { headers: { ...head, "last-modified": o.uploaded.toUTCString() } });
      }
    }
    const res = await fetch(request); // 其他檔案照常由 Cloudflare Pages 提供
    if (POWER_PAGES.has(path) && (res.headers.get("content-type") || "").includes("text/html")) {
      return new HTMLRewriter().on("body", { element(el) { el.append('<script src="/data/power/live.js" defer></script>', { html: true }); } }).transform(res);
    }
    return res;
  },
};
