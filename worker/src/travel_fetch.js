// 觀光署「觀光統計」開放資料（scripts/fetch_travel.py 的 Worker 版）：6 個 CSV，一年更新一次。
// 每天輪流檢查（每次排程抓 1 個），內容變了就把原檔存進 R2 的 data/travel/raw/，之後再整理成網站用的 CSV。
const URL = (n) => `https://stat.taiwan.net.tw/data/opendata/${n}`;
export const TRAVEL_IDS = [7, 1, 12, 17, 6, 13];
const STATE = "state/travel.json";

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
  if (n === undefined) return "觀光署：今天都檢查過了" + (st.changed.length ? "（待整理：" + st.changed.join(",") + "）" : "");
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
