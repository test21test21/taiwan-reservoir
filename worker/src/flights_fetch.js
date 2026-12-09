// 民航局「民航運輸統計」（scripts/fetch_flights.py 的 Worker 版）。
// 檔案是 ODS（壓縮的 XML，最大的解開有 5.7 MB），免費方案每次只能算 10 毫秒，所以拆很多次做：
// 1. 每天看一次 5 個檔案的版本（很小的 CSV）；有新版就把 ODS 原檔存進 R2 的 data/flights/raw/
// 2.（下一步）每 5 分鐘解一小段 XML，全部解完再整理成 CSV
const CAA = (id) => `https://www.caa.gov.tw/FileAtt.ashx?lang=1&id=${id}`;
export const SOURCES = { airports: 30683, segments: 30682, loadfactor: 30678, routes: 30680, routes_year: 34966 };
const STATE = "state/flights.json";
import { inflateSome, zipEntry } from "./inflate.js";
import { scan } from "./ods_rows.js";
import { parse, mergeCSV, FIELDS, ROUTE_FIELDS, feedRoutes } from "./flights_parse.js";
const BUDGET = 60000;  // 每次大約解壓 60 KB（10 毫秒內做得完）
const W = (kind) => `work/flights/${kind}/`;
const UA = { "user-agent": "taiwandata.info" };
// 舊年度檔（2026-12 航班新版要比去年、前年同月）：民航局「歷史資料」裡固定的檔案，每個只抓一次，做完就刪原檔。
// 表32（各機場、各月載客率）用年度定案檔；表36（航點×航空公司）用每月檔，2024-01～2026-07
// （2026-08 以後每月的新檔本來就會存下來）。編號是民航局網站上的檔案編號；整理時會核對檔案裡寫的年月，對不上就不用。
// 第三欄 1：檔案已經有了也重新整理一次（2026-08～10 原本少了台南機場那一頁，改成看分頁標題後補上）。
const ARCH_LF = [["2025", 39674], ["2024", 36782]];
const ARCH_RT = [["2025-10", 39139], ["2024-10", 36286], ["2026-10", 42041, 1], ["2025-09", 38950], ["2024-09", 35973], ["2026-09", 41804, 1],
  ["2025-08", 38722], ["2024-08", 35855], ["2026-08", 41543, 1],
  ["2025-11", 39469], ["2024-11", 36605], ["2025-12", 39677], ["2024-12", 36785],
  ["2026-07", 41341], ["2025-07", 38558], ["2024-07", 35580], ["2026-06", 41125], ["2025-06", 38334], ["2024-06", 35390],
  ["2026-05", 40942], ["2025-05", 38175], ["2024-05", 35161], ["2026-04", 40667], ["2025-04", 38005], ["2024-04", 34902],
  ["2026-03", 40503], ["2025-03", 37526], ["2024-03", 34676], ["2026-02", 40307], ["2025-02", 37344], ["2024-02", 34359],
  ["2026-01", 40069], ["2025-01", 37069], ["2024-01", 34216]];
const ROUTES_INDEX = "data/flights/routes/index.json";  // 有哪些月份的航線檔（網頁「統計期間」選單用）
// 下一個要補的舊檔；已經有的月份直接記成做完
async function nextArchive(env, st) {
  st.arch ||= [];
  for (const [y, id] of ARCH_LF) {
    const kind = "arch_lf_" + y;
    if (!st.arch.includes(kind)) return { kind, version: "arch", url: CAA(id), parse: true, downloaded: false, parser: "loadfactor", year: y };
  }
  for (const [m, id, again] of ARCH_RT) {
    const kind = "arch_rt_" + m;
    if (st.arch.includes(kind)) continue;
    if (!again && await env.SITE.head(`data/flights/routes/${m}.csv`)) { st.arch.push(kind); continue; }
    return { kind, version: "arch", url: CAA(id), parse: true, downloaded: false, parser: "routes", period: m };
  }
  return null;
}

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
      // done：Worker 自己整理過的檔案（第一次會把現有版本也整理一遍，確認結果和網站上的一樣）
      const parse = seen[kind] !== version || !(st.done || []).includes(kind);
      if (parse || rawVer !== version) queue.push({ kind, version, url, parse, downloaded: rawVer === version });
    }
    st.checked = today;
    // 同一個檔案、同一版已經在做：保留進度；版本不同就用新的
    const prev = st.queue || [];
    st.queue = queue.map((q) => prev.find((p) => p.kind === q.kind && p.version === q.version) || q)
      .concat(prev.filter((p) => !queue.some((q) => q.kind === p.kind)));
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
  const pj = (st.queue || []).find((q) => q.downloaded && q.parse);
  if (pj) {
    // 同一步連續失敗（例如超過 CPU 被中斷）5 次就放棄這個檔案，等下個月新版，不要一直卡住
    if ((pj.tries || 0) >= 5) {
      st.queue = st.queue.filter((q) => q !== pj);
      if (pj.parser) st.arch = [...new Set([...(st.arch || []), pj.kind])];  // 舊檔：放棄這個月，不再重試
      await env.SITE.put(STATE, JSON.stringify(st));
      throw new Error(`民航局 ${pj.kind}：整理一直失敗，先放棄（網站沿用舊資料）`);
    }
    pj.tries = (pj.tries || 0) + 1;
    await env.SITE.put(STATE, JSON.stringify(st));
    const msg = pj.inflated ? await finish(env, read, pj) : await step(env, pj);
    pj.tries = 0;
    if (pj.finished) {
      st.queue = st.queue.filter((q) => q !== pj);
      if (pj.parser) st.arch = [...new Set([...(st.arch || []), pj.kind])];
      else st.done = [...new Set([...(st.done || []), pj.kind])];
    }
    await env.SITE.put(STATE, JSON.stringify(st));
    return msg;
  }
  // 沒別的事：補一個舊年度檔（一次一個）
  const next = await nextArchive(env, st);
  if (next) {
    st.queue = [...(st.queue || []), next];
    await env.SITE.put(STATE, JSON.stringify(st));
    return `民航局舊檔：接著補 ${next.kind}`;
  }
  return "民航局：沒有要做的事";
}

// 解壓一段 content.xml，把完整的列存成 work/flights/<kind>/p<n>.json
async function step(env, job) {
  const raw = await env.SITE.get(`data/flights/raw/${job.kind}.ods`);
  if (!raw) { job.downloaded = false; return `民航局 ${job.kind}：原檔不見了，重抓`; }
  const buf = await raw.arrayBuffer();
  const e = zipEntry(buf, "content.xml");
  const src = new Uint8Array(buf, e.start, e.csize);
  const [wo, co] = job.pos ? await Promise.all([env.SITE.get(W(job.kind) + "win"), env.SITE.get(W(job.kind) + "carry")]) : [null, null];
  const win = wo ? new Uint8Array(await wo.arrayBuffer()) : null;
  const carry = co ? new Uint8Array(await co.arrayBuffer()) : new Uint8Array(0);
  let r;
  if (e.method === 0) {  // 沒壓縮：直接切
    const from = job.pos ? job.pos.bit >>> 3 : 0, to = Math.min(src.length, from + BUDGET);
    r = { out: src.slice(from, to), pos: { bit: to * 8, hdr: -1, left: 0 }, win: null, done: to >= src.length };
  } else r = inflateSome(src, job.pos, win, BUDGET);
  const bytes = new Uint8Array(carry.length + r.out.length);
  bytes.set(carry); bytes.set(r.out, carry.length);
  let cut = bytes.length;
  if (!r.done) { cut = bytes.lastIndexOf(0x3c); if (cut < 0) cut = 0; }
  const { items, rest } = scan(new TextDecoder().decode(bytes.subarray(0, cut)));
  const n = job.parts || 0;
  let part = items;
  if (!((job.parser || job.kind) in FIELDS)) { part = []; job.rs ||= {}; feedRoutes(job.rs, items, r.done, part); }  // 航線表很大：邊解邊整理
  // 航線表後面的表用不到：讀到下一個表就停，不用整個檔解完
  const done = r.done || !!(job.rs && job.rs.stop);
  const puts = [env.SITE.put(W(job.kind) + `p${n}.json`, JSON.stringify(part))];
  if (!done) {
    const re = new TextEncoder().encode(rest), tail = bytes.subarray(cut);
    const c2 = new Uint8Array(re.length + tail.length);
    c2.set(re); c2.set(tail, re.length);
    puts.push(env.SITE.put(W(job.kind) + "carry", c2));
    if (r.win) puts.push(env.SITE.put(W(job.kind) + "win", r.win));
  }
  await Promise.all(puts);
  job.parts = n + 1; job.pos = r.pos; job.out = (job.out || 0) + r.out.length;
  if (done) job.inflated = true;
  return `民航局 ${job.kind}：解開第 ${n + 1} 段（共 ${job.out} bytes${done ? "，解完了" : ""}）`;
}

// 全部解完：照分頁整理成網站用的 CSV，併進舊資料
async function finish(env, read, job) {
  const parts = await Promise.all(Array.from({ length: job.parts }, (_, i) => env.SITE.get(W(job.kind) + `p${i}.json`).then((o) => (o ? o.text() : null))));
  if (parts.some((p) => p === null)) { Object.assign(job, { pos: null, parts: 0, out: 0, inflated: false, rs: null }); return `民航局 ${job.kind}：分段不見了，重解`; }
  const puts = [];
  const kind = job.parser || job.kind;
  if (kind in FIELDS) {
    const sheets = new Map();
    let rows = null;
    for (const p of parts) for (const x of JSON.parse(p)) {
      if (typeof x === "string") { rows = []; sheets.set(x, rows); } else if (rows) rows.push(x);
    }
    let res = parse(kind, sheets);
    if (job.year) res = res.filter((r) => r.month.startsWith(job.year + "-"));  // 舊年度檔：只收檔案該有的那一年
    if (res.length < 10) throw new Error(`民航局 ${job.kind}：整理結果太少，保留舊資料`);
    const [fields, key] = FIELDS[kind];
    puts.push([`data/flights/${kind}.csv`, mergeCSV(await read(`data/flights/${kind}.csv`), res, fields, key), "text/csv; charset=utf-8"]);
  } else {
    const periods = new Map();
    for (const p of parts) for (const [k, line] of JSON.parse(p)) { if (!periods.has(k)) periods.set(k, []); periods.get(k).push(line); }
    if (job.period) for (const k of [...periods.keys()]) if (k !== job.period) periods.delete(k);  // 舊月份檔：年月要對
    if (!periods.size) {
      if (!job.period) throw new Error(`民航局 ${job.kind}：找不到航線資料，保留舊資料`);
      await cleanup(env, job);
      return `民航局 ${job.kind}：檔案裡的年月對不上，不用這個檔`;
    }
    const head = ROUTE_FIELDS.join(",") + "\r\n";
    for (const [p, ls] of periods) puts.push([`data/flights/routes/${p}.csv`, head + ls.join("\r\n") + "\r\n", "text/csv; charset=utf-8"]);
    puts.push([ROUTES_INDEX, await routesIndex(env, read, [...periods.keys()]), "application/json"]);
    const through = Object.entries((job.rs && job.rs.through) || {});
    if (through.length) {
      const t = await read("data/flights/routes/ytd.json");
      const old = t ? JSON.parse(t) : {};
      for (const [k, v] of through) old[k] = v;
      puts.push(["data/flights/routes/ytd.json", JSON.stringify(old, null, 1) + "\n", "application/json"]);
    }
  }
  if (!job.parser) {  // 舊年度檔不記進 source.json（那是每天檢查的 5 個檔）
    const st = await read("data/flights/source.json");
    const seen = st ? JSON.parse(st) : {};
    seen[job.kind] = job.version;
    puts.push(["data/flights/source.json", JSON.stringify(seen, null, 1) + "\n", "application/json"]);
  }
  await Promise.all(puts.map(([k, v, ct]) => env.SITE.put(k, v, { httpMetadata: { contentType: ct } })));
  await cleanup(env, job);
  return `民航局 ${job.kind} ${job.version}：網站資料已更新（${puts.length} 個檔案）`;
}
async function cleanup(env, job) {
  const old = await env.SITE.list({ prefix: W(job.kind) });
  if (old.objects.length) await env.SITE.delete(old.objects.map((o) => o.key));
  if (job.parser) await env.SITE.delete(`data/flights/raw/${job.kind}.ods`);  // 舊年度檔的原檔用完就刪
  job.finished = true;
}
// 航線檔月份清單：第一次建立時把 R2 裡已經有的月份都列進去
async function routesIndex(env, read, add) {
  const t = await read(ROUTES_INDEX);
  let months = t ? JSON.parse(t).months : null;
  if (!months) {
    months = [];
    let cur;
    do {
      const l = await env.SITE.list({ prefix: "data/flights/routes/", cursor: cur });
      for (const o of l.objects) { const m = o.key.match(/routes\/(\d{4}-\d{2})\.csv$/); if (m) months.push(m[1]); }
      cur = l.truncated ? l.cursor : undefined;
    } while (cur);
  }
  months = [...new Set([...months, ...add.filter((k) => /^\d{4}-\d{2}$/.test(k))])].sort();
  return JSON.stringify({ months }) + "\n";
}
