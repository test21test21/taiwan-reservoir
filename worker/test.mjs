import w from "./updater.js";
import fs from "fs";
const store = {};
const env = { SITE: {
  async get(k) { if (!(k in store)) return null; const v = store[k]; return { text: async () => v, body: v, uploaded: new Date() }; },
  async put(k, v) { store[k] = v; },
} };
const files = { "/data/reservoir_info.json": fs.readFileSync("../data/reservoir_info.json", "utf8"), "/data/history.csv": fs.readFileSync("../data/history.csv", "utf8") };
const raw = { "51023e88": fs.readFileSync("/tmp/51023e88-4c76-4dbc-bbb9-470da690d539.json", "utf8"), "2be9044c": fs.readFileSync("/tmp/2be9044c-6e44-4856-aad5-dd108c2e6679.json", "utf8") };
globalThis.fetch = async (u) => {
  u = String(u);
  for (const [p, t] of Object.entries(files)) if (u.endsWith(p)) return new Response(t);
  for (const [p, t] of Object.entries(raw)) if (u.includes(p)) return new Response(t);
  return new Response("x", { status: 404 });
};
let done; for (let i=0;i<5;i++){ const t=performance.now(); await w.scheduled({}, env, { waitUntil: (p) => (done = p) }); await done; console.log("run",i,(performance.now()-t).toFixed(1)); }
const t0 = performance.now();
await w.scheduled({}, env, { waitUntil: (p) => (done = p) });
await done;
console.log("ms", performance.now() - t0);
fs.writeFileSync("/tmp/js_latest.json", store["data/latest.json"]);
fs.writeFileSync("/tmp/js_history.csv", store["data/history.csv"]);
const r = await w.fetch(new Request("https://taiwandata.info/data/latest.json"), env);
console.log(r.status, r.headers.get("content-type"));
