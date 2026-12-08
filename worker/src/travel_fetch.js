// 觀光署「觀光統計」開放資料（scripts/fetch_travel.py 的 Worker 版）：7 個 CSV，一年更新一次（3 是 2026-12 加的出國各港口）。
// 每天輪流檢查（每次排程抓 1 個），內容變了就把原檔存進 R2 的 data/travel/raw/，之後再整理成網站用的 CSV。
const URL = (n) => `https://stat.taiwan.net.tw/data/opendata/${n}`;
export const TRAVEL_IDS = [7, 1, 12, 17, 6, 13, 3];
const STATE = "state/travel.json";
import { JOBS, SRC, buildPart } from "./travel_build.js";

async function sha(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function updateTravel(env) {
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const so = await env.SITE.get(STATE);
  const st = so ? await so.json() : { day: "", done: [], changed: [] };
  if (st.day !== today) { st.day = today; st.done = []; }
  const n = TRAVEL_IDS.find((x) => !st.done.includes(x));
  if (n === undefined) {
    if (!st.changed.length && st.built === 2) return "觀光署：今天都檢查過了";
    // 有新資料（或還沒整理過）：每次做一段，全部做完再把各段接起來存到 data/travel/
    // 2026-12 加出國各港口：其他資料沒變時（之前已整理過，built === true），只整理 outports.csv 這一份
    if (!st.bi) st.only = !st.changed.length && st.built === true ? "outports.csv" : "";
    const todo = st.only ? JOBS.filter(([f]) => f === st.only) : JOBS;
    const bi = st.bi || 0;
    if (bi < todo.length) {
      const [f, i, n] = todo[bi], src = {};
      for (const id of SRC[f]) {
        const o = await env.SITE.get(`data/travel/raw/${id}.csv`);
        if (!o) return `觀光署：缺原檔 ${id}`;
        src[id] = new TextDecoder().decode(await o.arrayBuffer());
      }
      await env.SITE.put(`work/travel/${f}.${i}`, buildPart(f, i, n, src));
      st.bi = bi + 1;
      await env.SITE.put(STATE, JSON.stringify(st));
      return `觀光署：整理 ${f} 第 ${i + 1}/${n} 段`;
    }
    const out = {};
    for (const [f, i] of todo) {
      const o = await env.SITE.get(`work/travel/${f}.${i}`);
      if (!o) { st.bi = 0; await env.SITE.put(STATE, JSON.stringify(st)); return "觀光署：分段不見了，重做"; }
      out[f] = (out[f] || "") + (await o.text());
    }
    if ((out["totals.csv"] !== undefined && out["totals.csv"].split("\n").length < 30) || (out["inbound.csv"] !== undefined && out["inbound.csv"].length < 10000)
      || out["outports.csv"].length < 5000) throw new Error("觀光署：整理結果太少，保留舊資料");
    for (const f in out) await env.SITE.put(`data/travel/${f}`, out[f], { httpMetadata: { contentType: "text/csv; charset=utf-8" } });
    if (!st.only) st.changed = [];  // 只整理出國港口時，中途發現的新資料留著，下一次整份重做
    st.built = 2; st.bi = 0; st.only = "";
    await env.SITE.put(STATE, JSON.stringify(st));
    return "觀光署：網站資料已更新";
  }
  const r = await fetch(URL(n), { headers: { "user-agent": "taiwandata.info" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error(`觀光署 ${n} HTTP ${r.status}`);
  const buf = await r.arrayBuffer();
  if (buf.byteLength < 100) throw new Error(`觀光署 ${n} 檔案太小`);
  const h = await sha(buf);
  const key = `data/travel/raw/${n}.csv`;
  const old = await env.SITE.head(key);
  st.done.push(n);
  let msg = `觀光署 ${n}：沒變`;
  if (!old || (old.customMetadata || {}).sha !== h) {
    await env.SITE.put(key, buf, { httpMetadata: { contentType: "text/csv; charset=utf-8" }, customMetadata: { sha: h } });
    if (old) st.changed = [...new Set([...st.changed, n])];  // 第一次存原檔不算「有新資料」
    msg = `觀光署 ${n}：${old ? "有新資料" : "原檔已存"}（${buf.byteLength} bytes）`;
  }
  await env.SITE.put(STATE, JSON.stringify(st));
  return msg;
}
