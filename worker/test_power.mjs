// 本機測試：模擬 R2、台電、Pages，跑 Worker 的排程與網頁回應。 node test_power.mjs
import fs from "fs";
const W = (await import("./build/worker.js")).default;
const DATA = "../data/power/";
const store = new Map();
const env = { SITE: {
  async get(k) { if (!store.has(k)) return null; const v = store.get(k); return { text: async () => v, arrayBuffer: async () => new TextEncoder().encode(v), body: v, uploaded: new Date() }; },
  async put(k, v) { store.set(k, typeof v === "string" ? v : new TextDecoder().decode(v)); },
} };
const latest = JSON.parse(fs.readFileSync(DATA + "latest.json", "utf8"));
const aa = latest.units.map((u) => ({ "機組類型": u.type === "燃氣" ? "燃氣(Gas)" : u.type, "機組名稱": u.name, "裝置容量(MW)": String(u.cap), "淨發電量(MW)": String(u.mw ?? "N/A"), "備註": u.note }));
const toTable = (file, cols) => "日期," + cols.join(",") + "\n" + fs.readFileSync(DATA + file, "utf8").trim().split("\n").slice(1).map((l) => { const [d, ...v] = l.split(","); return d.replace(/-/g, "") + "," + v.join(","); }).join("\n");
const CACHE = {};
globalThis.HTMLRewriter = class { on(sel, h) { this.h = h; return this; } transform(res) { const self = this; return { text: async () => { let t = await res.text(); let add = ""; self.h.element({ append(x) { add += x; } }); return t.replace("</body>", add + "</body>"); } }; } };
const realFetch = async (u) => {
  u = String(u.url || u);
  const ok = (t, type = "text/plain") => new Response(t, { headers: { "content-type": type } });
  if (u.endsWith("d006001/001.json")) return ok("﻿" + JSON.stringify({ DateTime: "2026-11-13T21:50:00", aaData: aa }));
  if (u.endsWith("d006004/001.csv")) return ok(toTable("reserve.csv", ["r", "rate"]).split("\n").filter((l, i) => i === 0 || l < "2026").join("\n"));
  if (u.endsWith("d006002/001.csv")) return ok(toTable("reserve.csv", ["r", "rate"]).split("\n").filter((l, i) => i === 0 || l >= "2026").join("\n"));
  if (u.endsWith("d006005/001.csv")) return ok(toTable("daily.csv", ["a", "b", "c", "d", "e", "f"]));
  if (u.endsWith("d006007/001.csv")) return ok(toTable("forecast.csv", ["a", "b", "c", "d"]));
  const m = u.match(/pages\.dev\/(data\/power\/.*)$/);
  if (m && fs.existsSync("../" + m[1])) return ok(fs.readFileSync("../" + m[1], "utf8"));
  if (u.startsWith("https://taiwandata.info/")) return ok("<html><body><div class=\"wrap\">old</div></body></html>", "text/html");
  return new Response("nf", { status: 404, headers: { "content-type": "text/html" } });
};
globalThis.fetch = async (u) => { const k = String(u.url || u); if (!(k in CACHE)) { const r = await realFetch(u); CACHE[k] = [r.status, r.headers.get("content-type"), await r.text()]; } const [st, ct, t] = CACHE[k]; return new Response(t, { status: st, headers: { "content-type": ct } }); };
const ctx = { p: [], waitUntil(p) { this.p.push(p); } };
const run = async (iso) => { ctx.p = []; const t0 = process.cpuUsage(); await W.scheduled({ scheduledTime: Date.parse(iso) }, env, ctx); await Promise.all(ctx.p); const c = process.cpuUsage(t0); console.log(iso, "cpu ms", ((c.user + c.system) / 1000).toFixed(1)); };
await run("2026-11-13T13:40:00Z");
await run("2026-11-13T13:40:00Z");
for (let i=0;i<5;i++) { await run("2026-11-13T13:25:00Z"); await run("2026-11-13T14:25:00Z"); }
for (const f of ["reserve.csv", "daily.csv", "forecast.csv"]) {
  const a = fs.readFileSync(DATA + f, "utf8").replace(/\r/g, ""), b = store.get("data/power/" + f).replace(/\r/g, "");
  console.log(f, a === b ? "和 Python 版相同" : "不同");
  if (a !== b) { const al = a.split("\n"), bl = b.split("\n"); const i = al.findIndex((l, j) => l !== bl[j]); console.log(al[i], "|", bl[i]); }
}
const h = store.get("data/power/hourly/2026-11.csv").trim().split("\n");
console.log("hourly rows", h.length, h[h.length - 1]);
for (const u of ["/", "/kr/", "/about/", "/reservoir/10201/", "/jp/reservoir/10201/", "/reservoir/"]) { const x = await W.fetch(new Request("https://taiwandata.info" + u), env); console.log(u, (await x.text()).slice(-75)); }
const r = await W.fetch(new Request("https://taiwandata.info/en/power/"), env);
console.log((await r.text()).slice(-90));
const j = await W.fetch(new Request("https://taiwandata.info/data/power/live.js"), env);
console.log(j.headers.get("content-type"), (await j.text()).length);
const k = await W.fetch(new Request("https://taiwandata.info/data/power/reserve.csv"), env);
console.log(k.headers.get("content-type"), (await k.text()).length);
