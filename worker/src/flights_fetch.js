// 民航局「民航運輸統計」（scripts/fetch_flights.py 的 Worker 版）。
// 檔案是 ODS（壓縮的 XML，最大的解開有 5.7 MB），免費方案每次只能算 10 毫秒，所以拆很多次做：
// 1. 每天看一次 5 個檔案的版本（很小的 CSV）；有新版就把 ODS 原檔存進 R2 的 data/flights/raw/
// 2.（下一步）每 5 分鐘解一小段 XML，全部解完再整理成 CSV
const CAA = (id) => `https://www.caa.gov.tw/FileAtt.ashx?lang=1&id=${id}`;
export const SOURCES = { airports: 30683, segments: 30682, loadfactor: 30678, routes: 30680, routes_year: 34966 };
const STATE = "state/flights.json";
const UA = { "user-agent": "taiwandata.info" };

function splitCSVLine(line) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}

export async function updateFlights(env, read) {
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const so = await env.SITE.get(STATE);
  const st = so ? await so.json() : { checked: "", queue: [] };
  if (st.checked !== today) {
    const srcText = await read("data/flights/source.json");
    const seen = srcText ? JSON.parse(srcText) : {};
    const queue = [];
    for (const [kind, id] of Object.entries(SOURCES)) {
      const r = await fetch(CAA(id), { headers: UA, cf: { cacheTtl: 0 } });
      if (!r.ok) throw new Error(`民航局 ${kind} HTTP ${r.status}`);
      const row = splitCSVLine((await r.text()).replace(/^﻿/, "").split(/\r?\n/)[1] || "");
      const version = row[1], url = row[3];
      if (!version || !url) throw new Error(`民航局 ${kind} 版本表看不懂`);
      const raw = await env.SITE.head(`data/flights/raw/${kind}.ods`);
      const rawVer = raw && raw.customMetadata ? decodeURIComponent(raw.customMetadata.version || "") : "";
      if (seen[kind] !== version || rawVer !== version) queue.push({ kind, version, url, parse: seen[kind] !== version });
    }
    st.checked = today;
    st.queue = queue.concat(st.queue || []).filter((x, i, a) => a.findIndex((y) => y.kind === x.kind) === i);
    await env.SITE.put(STATE, JSON.stringify(st));
    return "民航局版本檢查：" + (queue.map((q) => q.kind + " " + q.version).join("、") || "都沒變");
  }
  const job = (st.queue || []).find((q) => !q.downloaded);
  if (job) {
    const r = await fetch(job.url, { headers: UA, cf: { cacheTtl: 0 } });
    if (!r.ok) throw new Error(`民航局 ${job.kind} 檔案 HTTP ${r.status}`);
    const buf = await r.arrayBuffer();
    await env.SITE.put(`data/flights/raw/${job.kind}.ods`, buf, {
      httpMetadata: { contentType: "application/vnd.oasis.opendocument.spreadsheet" },
      customMetadata: { version: encodeURIComponent(job.version) },
    });
    job.downloaded = true;
    if (!job.parse) st.queue = st.queue.filter((q) => q !== job);
    await env.SITE.put(STATE, JSON.stringify(st));
    return `民航局 ${job.kind} ${job.version} 原檔已存（${buf.byteLength} bytes）`;
  }
  return "民航局：沒有要做的事";
}
