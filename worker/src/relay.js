// 水庫：水利署從 2026-11-27 起擋掉所有雲端機房的連線（官網、防災資訊網、開放資料都擋），排程抓不到。
// 改由台灣讀者的瀏覽器幫忙：讀者打開本站任何一頁、而且水庫資料超過 75 分鐘沒更新時，
// 瀏覽器在背景向水利署讀公開資料（水利署開放別的網站這樣讀），把官方數字交回這裡。
// 防灌假資料：只收台灣連線；格式、數值、時間都檢查；同一筆數字要兩個不同的連線交回一模一樣才採用，
// 和上一次差太多（例如一小時內蓄水率跳 20 個百分點）要三個不同的連線一致才採用；
// 同一個連線 10 分鐘最多交一次；不存任何 IP，只存加鹽雜湊。水利署恢復開放時，原本的排程會自己接手。
import { build, parseInfo, readText, save, addBackfill, missingDays, MISSING_KEY, twNow, SAMEDAY, sameDayDates } from "./reservoir.js";

const SUB = "state/wra/sub/";      // 每個連線（雜湊）最近一次交回的資料，留 24 小時
const SALT_KEY = "state/wra/salt";
const ROWS_KEY = "state/wra/rows.json";  // 已核對過的官方原始列（每座水庫最新的）
const STALE = 75 * 60e3;           // 資料超過 75 分鐘沒更新，才請讀者幫忙（排程正常時每小時 10 分會更新）
const MIN_GAP = 10 * 60e3;         // 同一個連線 10 分鐘最多交一次
const PEERS = 6 * 3600e3;          // 交叉核對：看最近 6 小時內別的連線交的
const MAX_BODY = 200000;
let memo = { t: 0, v: null };      // 同一個 Worker 執行個體 60 秒內不重讀 R2

// 現在要不要請讀者幫忙、要補哪幾天
export async function relayState(env) {
  if (memo.v && Date.now() - memo.t < 60e3) return memo.v;
  const today = twNow().date;
  const [lat, miss, sd] = await Promise.all([env.SITE.head("data/latest.json"), env.SITE.get(MISSING_KEY), env.SITE.get(SAMEDAY + today.slice(5) + ".json")]);
  // 資料時間：新版存檔時記在 customMetadata；舊檔沒有就用上傳時間
  const g = lat && lat.customMetadata && Date.parse(lat.customMetadata.generated_at);
  const age = lat ? Date.now() - (g || lat.uploaded.getTime()) : Infinity;
  let back = [];
  if (miss) { try { back = JSON.parse(await miss.text()); } catch { back = []; } }
  else {  // 第一次：從 history.csv 算一次缺哪幾天
    const h = await readText(env, "data/history.csv", "/data/history.csv").catch(() => "");
    if (h) { back = missingDays(h, twNow().date); await env.SITE.put(MISSING_KEY, JSON.stringify(back)); }
  }
  // 歷年同日：今天和往年同一天，還沒有的年份（今年的要等水利署早上發布，沒拿到前會一直問）
  let have = {};
  if (sd) { try { have = await sd.json(); } catch { have = {}; } }
  // 往年：有任何一座就算有了（兩位讀者交回的是同一份，通常一次就齊）；
  // 今年：水利署早上才陸續發布，要和去年差不多座數（少 2 座以內）才算齊，傍晚 6 點後有就好（有些水庫當天沒資料）
  const count = {};
  for (const o of Object.values(have)) for (const y of Object.keys(o || {})) count[y] = (count[y] || 0) + 1;
  const ty = today.slice(0, 4), ly = String(+ty - 1), hour = +twNow().iso.slice(11, 13);
  const done = (y) => (y === ty ? (count[y] || 0) >= 1 && ((count[y] || 0) >= (count[ly] || 0) - 2 || hour >= 18) : (count[y] || 0) >= 1);
  const years = sameDayDates(today).filter((d) => !done(d.slice(0, 4)));
  memo = { t: Date.now(), v: { need: age > STALE, back: back.slice(-31), years } };
  return memo.v;
}

// 台灣讀者、資料又舊了（或今天的歷年同日還沒補齊）：在網頁尾端加一行小程式（國外讀者、都齊了時什麼都不加）
export async function relayTag(request, env, res) {
  if (request.method !== "GET" || res.status !== 200) return res;
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  if ((request.cf || {}).country !== "TW") return res;
  const path = new URL(request.url).pathname;
  if (path.startsWith("/__shell/") || path.startsWith("/data/")) return res;
  let st;
  try { st = await relayState(env); } catch { return res; }
  if (!st.need && !st.years.length) return res;
  // data-h：要讀逐時、每日資料（資料舊了才要）；data-back：要讀官方歷史的日子（缺的日子＋歷年同日）
  const dates = [...(st.need ? st.back : []), ...st.years];
  const tag = '<script src="/data/wra/relay.js?v=2" data-back="' + dates.join(",") + '"' + (st.need ? ' data-h="1"' : "") + " async></script>";
  // 有些頁（水庫總覽、各水庫頁）沒有 <body> 標籤：沒遇到 body 就加在整份網頁最後面
  let done = false;
  return new HTMLRewriter()
    .on("body", { element(el) { done = true; el.append(tag, { html: true }); } })
    .onDocument({ end(end) { if (!done) end.append(tag, { html: true }); } })
    .transform(res);
}

// ---------- 檢查讀者交回的資料 ----------
const ID = /^\d{5}$/;
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NUM = /^(-?\d{1,7}(\.\d{1,20})?)?$/;  // 空字串也可以（水利署常留空）
const NAME = /^[\p{L}\p{N}]{0,16}$/u;
const STATUS = /^[\p{L}\p{N} -]{0,12}$/u;
const tw = (s) => Date.parse(s + "+08:00");
const isStr = (v) => typeof v === "string" && v.length <= 40;
function okRow(r, n, checks) {
  if (!Array.isArray(r) || r.length !== n || !r.every(isStr)) return false;
  return checks.every(([i, re]) => re.test(r[i]));
}
// 逐時：[代碼, 觀測時間, 有效蓄水量, 水位, 進流量, 出流量, 集水區雨量, 狀態]
// 觀測時間一定是整點（水利署逐時資料都是），也不能在未來（防有人用未來時間卡住更新），最多容許時鐘差 15 分鐘
const HOUR = /:00:00$/;
const okH = (r, now) => okRow(r, 8, [[0, ID], [1, TS], [1, HOUR], [2, NUM], [3, NUM], [4, NUM], [5, NUM], [6, NUM], [7, STATUS]]) && tw(r[1]) > now - 50 * 3600e3 && tw(r[1]) < now + 15 * 60e3;
// 每日：[代碼, 日期時間, 名稱, 有效容量, 進流, 出流, 總出流, 雨量, 呆水位, 滿水位]
const okD = (r, now) => okRow(r, 10, [[0, ID], [1, TS], [2, NAME], [3, NUM], [4, NUM], [5, NUM], [6, NUM], [7, NUM], [8, NUM], [9, NUM]]) && tw(r[1]) > now - 10 * 864e5 && tw(r[1]) < now + 15 * 60e3;
// 補歷史：[代碼, 日期, 蓄水量, 蓄水率(0~1), 水位, 名稱]
const okB = (r, back) => okRow(r, 6, [[0, ID], [1, DATE], [2, NUM], [3, NUM], [4, NUM], [5, NAME]]) && back.has(r[1]);

async function ipKey(env, request) {
  let ip = request.headers.get("cf-connecting-ip") || "";
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":");  // IPv6 同一戶常換尾碼：用前 64 位元
  let salt = await env.SITE.get(SALT_KEY).then((o) => (o ? o.text() : null));
  if (!salt) { salt = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join(""); await env.SITE.put(SALT_KEY, salt); }
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|" + ip)));
  return [...d.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function relaySubmit(request, env) {
  if ((request.cf || {}).country !== "TW") return json({ ok: false, why: "not-tw" }, 403);
  const len = +(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return json({ ok: false, why: "too-big" }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ ok: false, why: "too-big" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ ok: false, why: "bad-json" }, 400); }
  const now = Date.now();
  const st = await relayState(env);
  const back = new Set([...st.back, ...st.years]);
  const ys = new Set(st.years);
  const h = Array.isArray(body.h) ? body.h.slice(0, 600).filter((r) => okH(r, now)) : [];
  const d = Array.isArray(body.d) ? body.d.slice(0, 200).filter((r) => okD(r, now)) : [];
  const b = Array.isArray(body.b) ? body.b.slice(0, 900).filter((r) => okB(r, back)) : [];
  if (!h.length && !b.length) return json({ ok: false, why: "empty" }, 400);

  const me = await ipKey(env, request);
  const mine = await env.SITE.head(SUB + me);
  if (mine && now - mine.uploaded.getTime() < MIN_GAP) return json({ ok: false, why: "slow-down" }, 429);
  await env.SITE.put(SUB + me, JSON.stringify({ h, d, b }));

  // 交叉核對：別的連線最近交過一模一樣的列，才算數
  const list = await env.SITE.list({ prefix: SUB, limit: 1000 });
  const peers = list.objects.filter((o) => o.key !== SUB + me && now - o.uploaded.getTime() < PEERS)
    .sort((x, y) => y.uploaded - x.uploaded).slice(0, 12);
  const seen = new Map();  // 每一列：有幾個別的連線交過一模一樣的
  for (const o of await Promise.all(peers.map((p) => env.SITE.get(p.key).then((x) => (x ? x.json() : null)).catch(() => null)))) {
    if (!o) continue;
    const mine1 = new Set();
    for (const k of ["h", "d", "b"]) for (const r of o[k] || []) mine1.add(k + JSON.stringify(r));
    for (const x of mine1) seen.set(x, (seen.get(x) || 0) + 1);
  }
  const n = (k, r) => seen.get(k + JSON.stringify(r)) || 0;
  const ch = h.filter((r) => n("h", r) >= 1);
  const cd = d.filter((r) => n("d", r) >= 1);
  const cb = b.filter((r) => n("b", r) >= 1);
  if (!ch.length && !cb.length) return json({ ok: true, confirmed: 0 });
  const r = await apply(env, ch, cd, cb, (row) => n("h", row) >= 2, ys);
  return json({ ok: true, confirmed: ch.length + cb.length, ...r });
}

// ---------- 把核對過的官方數字存起來（和排程抓到時存法相同） ----------
const H_KEYS = ["reservoiridentifier", "observationtime", "effectivewaterstoragecapacity", "waterlevel", "inflowdischarge", "totaloutflow", "accumulaterainfallincatchment", "statustype"];
const D_KEYS = ["reservoiridentifier", "datetime", "reservoirname", "capacity", "inflow", "outflow", "outflowtotal", "basinrainfall", "dwl", "nwlmax"];
const obj = (keys, r) => Object.fromEntries(keys.map((k, i) => [k, r[i]]));
const num = (s) => (s === "" || s === undefined ? null : Number(s));

// 蓄水率一次最多變多少才不必多一個人核對：15 個百分點，再加上每過一天 30 個百分點（颱風天一天漲幾十個百分點也追得上）
const maxJump = (hours) => 15 + 30 * Math.max(0, hours) / 24;

// 讀者交回時只做輕的部分（檢查、記下來），重的存檔留給下一分鐘的排程做：
// Cloudflare 免費方案每次只給 10 毫秒運算，把兩件事分開，每次都在限制內（本機量：交回 2～5 毫秒、存檔 4～7 毫秒）
const PENDING = "state/wra/pending";
async function apply(env, ch, cd, cb, strong, ys = new Set()) {
  const [prevTxt, rowsTxt] = await Promise.all([
    readText(env, "data/latest.json", "/data/latest.json"),
    env.SITE.get(ROWS_KEY).then((o) => (o ? o.text() : "{}")),
  ]);
  const prevById = Object.fromEntries((JSON.parse(prevTxt).reservoirs || []).map((x) => [x.id, x]));
  const rows = Object.assign({ h: {}, d: {}, back: [] }, JSON.parse(rowsTxt));
  // 每日：有效容量是固定的，和之前差超過 5% 不收（防假資料）
  for (const r of cd) {
    const p = prevById[r[0]], cap = num(r[3]);
    if (p && p.capacity && cap && Math.abs(cap - p.capacity) / p.capacity > 0.05) continue;
    const old = rows.d[r[0]];
    if (!old || tw(r[1]) >= tw(old[1])) rows.d[r[0]] = r;
  }
  // 逐時：每座水庫留最新的三筆（build 會挑最新「有蓄水量」的那筆）；蓄水量不能超過容量 35%（阿公店非防汛期常在 120% 上下）；
  // 和前一個整點比，蓄水率跳太多要第三個人核對（比的是前一個整點，所以就算有人灌進假數字，真的數字一到還是蓋得回來）
  let newer = 0;
  for (const r of [...ch].sort((a, b) => tw(a[1]) - tw(b[1]))) {
    const cap = num((rows.d[r[0]] || [])[3]) || (prevById[r[0]] || {}).capacity;
    const s = num(r[2]), t = tw(r[1]), p0 = prevById[r[0]];
    if (s !== null && cap && s > cap * 1.35) continue;
    const stored = rows.h[r[0]] || [];
    const same = stored.find((x) => x[1] === r[1]);
    if (same && JSON.stringify(same) === JSON.stringify(r)) continue;  // 已經有了
    const before = stored.filter((x) => tw(x[1]) < t && num(x[2]) !== null).sort((a, b) => tw(b[1]) - tw(a[1]))[0];
    let base = null;
    if (before && cap) base = [num(before[2]) / cap * 100, tw(before[1])];
    else if (p0 && p0.percent != null && p0.observed_at && Date.parse(p0.observed_at) < t) base = [p0.percent, Date.parse(p0.observed_at)];
    if (base && !(base[0] >= 0 && base[0] <= 135)) base = null;  // 上一次本身就是官方錯的數字（例如儲水沃 614292%）：不拿來比
    if (s !== null && cap && base && !strong(r) && Math.abs(s / cap * 100 - base[0]) > maxJump((t - base[1]) / 3600e3)) continue;
    const list = stored.filter((x) => x[1] !== r[1]);
    list.push(r); list.sort((a, b) => tw(b[1]) - tw(a[1]));
    rows.h[r[0]] = list.slice(0, 3);
    if (!p0 || !p0.observed_at || t >= Date.parse(p0.observed_at)) newer++;
  }
  // 補歷史：蓄水量÷蓄水率要接近這座水庫的有效容量（差 25% 以內；阿公店防汛期和非防汛期容量不同，差 19%），對不上的不收；
  // 官方蓄水率寫 100%（滿了、官方封頂）時沒辦法這樣比，只檢查蓄水量不超過容量 35%
  const have = new Set(rows.back.map((x) => x.date + x.id));
  const all = cb.map((r) => ({ id: r[0], date: r[1], storage: num(r[2]), rate: num(r[3]), level: num(r[4]), name: r[5], capacity: (prevById[r[0]] || {}).capacity || null }))
    .filter((x) => x.storage > 0 && x.rate > 0 && x.rate <= 1.05)
    .filter((x) => !x.capacity || (x.rate >= 0.999 ? x.storage <= x.capacity * 1.35 : Math.abs(x.storage / x.rate - x.capacity) / x.capacity <= 0.25 && x.storage <= x.capacity * 1.3));
  const back = all.filter((x) => !ys.has(x.date) && !have.has(x.date + x.id));
  const years = await saveYears(env, all.filter((x) => ys.has(x.date)));
  rows.back.push(...back);
  await env.SITE.put(ROWS_KEY, JSON.stringify(rows));
  if (!newer && !back.length) return { staged: false, years };
  await env.SITE.put(PENDING, new Date().toISOString());
  return { staged: true, newer, backfill: back.length, years };
}

// 歷年同日：核對過的官方數字直接存進當天的小檔（官方蓄水率 × 100）；網頁排程看到檔案變了就重畫
async function saveYears(env, list) {
  if (!list.length) return 0;
  const byMd = {};
  for (const x of list) (byMd[x.date.slice(5)] = byMd[x.date.slice(5)] || []).push(x);
  let n = 0;
  for (const [md, xs] of Object.entries(byMd)) {
    const k = SAMEDAY + md + ".json";
    const o = await env.SITE.get(k);
    let doc = {};
    if (o) { try { doc = await o.json(); } catch { doc = {}; } }
    for (const x of xs) {
      const y = x.date.slice(0, 4), v = Math.round(x.rate * 1e6) / 1e4;  // 蓄水率（%），小數 4 位，顯示時再四捨五入到 1 位
      if ((doc[x.id] || {})[y] === v) continue;
      (doc[x.id] = doc[x.id] || {})[y] = v; n++;
    }
    if (n) await env.SITE.put(k, JSON.stringify(doc), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
  }
  if (n) memo = { t: 0, v: null };
  return n;
}

// 每分鐘的排程：有讀者交回、已核對好的新數字，就存成網站用的檔案（和原本排程抓到時存法相同）
export async function relayFlush(env) {
  if (!(await env.SITE.head(PENDING))) return null;
  const [infoTxt, history, prevTxt, rowsTxt] = await Promise.all([
    readText(env, "data/reservoir_info.json", "/data/reservoir_info.json"),
    readText(env, "data/history.csv", "/data/history.csv"),
    readText(env, "data/latest.json", "/data/latest.json"),
    env.SITE.get(ROWS_KEY).then((o) => (o ? o.text() : "{}")),
  ]);
  await env.SITE.delete(PENDING);
  const prevById = Object.fromEntries((JSON.parse(prevTxt).reservoirs || []).map((x) => [x.id, x]));
  const rows = Object.assign({ h: {}, d: {}, back: [] }, JSON.parse(rowsTxt));
  const back = rows.back;
  const res = build(Object.values(rows.d).map((r) => obj(D_KEYS, r)), Object.values(rows.h).flat().map((r) => obj(H_KEYS, r)), parseInfo(infoTxt));
  // 每座水庫用觀測時間比較新的那筆；這次沒有核對到的水庫沿用上一次的數字（觀測時間照實顯示）
  const byId = { ...prevById };
  for (const x of res) {
    const p = prevById[x.id];
    if (!p) byId[x.id] = x;
    else if (x.observed_at && (!p.observed_at || Date.parse(x.observed_at) >= Date.parse(p.observed_at))) byId[x.id] = x;
    else if (!x.observed_at && !p.observed_at && x.daily_date && (!p.daily_date || x.daily_date >= p.daily_date)) byId[x.id] = x;  // 只有每日資料的小水庫（澎湖等）
  }
  const merged = Object.values(byId);
  merged.sort((a, b) => (a.name === null) - (b.name === null) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // history.csv 今天這一列：這次沒更新到、上一次又是一天以前的水庫不寫（不把舊數字當成今天的）
  const fresh = (x) => !!x.observed_at && Date.now() - Date.parse(x.observed_at) < 24 * 3600e3;
  const out = await save(env, merged, history, infoTxt, back.length ? (hs) => addBackfill(hs, back) : null,
    (x) => byId[x.id] !== prevById[x.id] || fresh(x));
  rows.back = [];
  await env.SITE.put(ROWS_KEY, JSON.stringify(rows));
  memo = { t: 0, v: null };
  // 狀態檔：記下是讀者幫忙更新的
  const sk = "data/status/reservoir.json";
  const so = await env.SITE.get(sk);
  const s = so ? await so.json() : {};
  s.relay_ok = new Date().toISOString(); s.data_time = out.generated_at; s.relay_backfill = back.length;
  await env.SITE.put(sk, JSON.stringify(s), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
  return { ...out, backfill: back.length };
}

// 每小時清掉 24 小時前的交回資料
export async function relayCleanup(env) {
  const list = await env.SITE.list({ prefix: SUB, limit: 1000 });
  const old = list.objects.filter((o) => Date.now() - o.uploaded.getTime() > 24 * 3600e3).map((o) => o.key);
  if (old.length) await env.SITE.delete(old);
  return old.length;
}
