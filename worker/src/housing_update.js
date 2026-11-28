// 房市頁自動更新：Cloudflare 免費方案每次只有 10 毫秒，所以拆成很多小步，每 2 分鐘做一步，進度存在 R2 的 state/housing/。
// 資料來源（都是政府公開資料，不用帳號、不換 User-Agent、不繞路）：
// - 內政部實價登錄季檔：住宅交易件數、單價中位數、總額、預售屋解約（連續 5 季）
// - 內政部實價登錄 預售屋建案 ZIP：各縣市逐月備查戶數
// - 內政部統計處 內政統計查詢網：建物所有權第一次登記、買賣、繼承、贈與（逐月加總成季）
// - 財政部 賦稅收入初步統計：房地合一稅、契稅（逐月）
// - 內政部統計處 內政統計查詢網：建照、開工、使照的住宅類樓地板面積（逐月加總成季，換算成坪）
// - 中央銀行：購置住宅貸款、建築貸款餘額（全國，逐月，取季底）
// 不動產資訊平台擋外部主機，不繞過；新建餘屋只有它有，所以頁面拿掉（Shane 2026-11-28 說好）。
// 抓不到、格式變了、數字突然少很多：一律不採用，網站維持上一版。
// 頁面：拿目前的房市頁（R2 shell/，或 state/housing/tpl/ 的新版）當模板，只換 const D=… 那一行和「資料時間」幾格。
// 還沒上線（沒有 state/housing/live）時只寫到 state/housing/out/，網站看不到。
import { CO, newPart, feed, median, flatHist } from "./housing_plvr.js";
import { zipList, unzipText, bcCount, bcEntries, bcBuild } from "./housing_bc.js";
import { statisURL, statisParse, REG } from "./housing_statis.js";
import { MOF_LIST, mofList, mofRelease, odsRows, hlParse, deedParse } from "./housing_mof.js";
import { grab, RAW, HOUSING_HOSTS } from "./housing_grab.js";
import { PERMIT, permitURL, permitParse, CBC_URL, cbcParse, permitAssemble } from "./housing_permit.js";
import { fmt } from "./py.js";

export const S = "state/housing/";
const JOB = S + "job.json", LIVE = S + "live", STATUS = "data/status/housing.json";
const CH = 196608;          // 實價登錄每次讀 192 KB（實測 3 毫秒左右）
const BC_BUDGET = 450000;   // 預售備查每次解開約 450 KB
const LANGS = ["", "en/", "jp/", "kr/"];
const KINDS = ["a", "b"];
const CODES = Object.keys(CO);

// ---------- 日期與季別 ----------
const tw = (now) => new Date(now + 8 * 3600e3);  // 台灣時間（用 UTC 的欄位讀）
export const seasonLabel = (s) => (+s.slice(0, 3) + 1911) + " Q" + s.slice(-1);
const prevSeason = (s) => { const y = +s.slice(0, 3), q = +s.slice(-1); return q > 1 ? y + "S" + (q - 1) : (y - 1) + "S4"; };
// 季檔在季末後的下一個 11 日（官方第二次發布）之後才算齊
export function seasonsFor(now, n = 5) {
  const d = tw(now);
  let y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) + 1;  // 本季
  q--; if (!q) { q = 4; y--; }  // 上一季
  const ready = new Date(Date.UTC(q === 4 ? y + 1 : y, q === 4 ? 0 : q * 3, 11));
  let s = (y - 1911) + "S" + q;
  if (d < ready) s = prevSeason(s);
  const out = [s];
  while (out.length < n) out.unshift(prevSeason(out[0]));
  return out;
}
// 這一輪的代號：每月 1、2、11、12、21、22 日台灣時間 8 點後各一輪（官方 1、11、21 日更新；隔天再看一次，以免官方晚發）
export function cycleOf(now) {
  const d = tw(now);
  if (d.getUTCHours() < 8) d.setUTCDate(d.getUTCDate() - 1);
  const day = d.getUTCDate();
  const start = [22, 21, 12, 11, 2, 1].find((x) => x <= day);
  return { id: d.toISOString().slice(0, 8) + String(start).padStart(2, "0"), full: start === 1 };
}
const qLabel = (y, q) => y + " Q" + q;
const qPrev = (lb) => { let y = +lb.slice(0, 4), q = +lb.slice(-1) - 1; if (!q) { q = 4; y--; } return qLabel(y, q); };
const qNext = (lb) => { let y = +lb.slice(0, 4), q = +lb.slice(-1) + 1; if (q > 4) { q = 1; y++; } return qLabel(y, q); };

// ---------- R2 小工具 ----------
const getJSON = async (env, k) => { const o = await env.SITE.get(k); return o ? o.json() : null; };
const putJSON = (env, k, v, pub) => env.SITE.put(k, JSON.stringify(v), pub ? { httpMetadata: { contentType: "application/json; charset=utf-8" } } : undefined);
const rawKey = (s, c, k) => `plvr/${s}/${c}_${k}.csv`;
const partKey = (s, c, k) => S + `p/${s}/${c}_${k}.json`;
const sumKey = (s, k) => S + `s/${s}_${k}.json`;

// 只連這幾個政府網站；不跟著轉址
async function getText(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOUSING_HOSTS.has(u.hostname)) throw new Error("不在允許的網站清單：" + u.hostname);
  const r = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: "manual" });
  const t = await r.text();
  if (!r.ok) throw new Error(`${u.hostname} HTTP ${r.status}`);
  if (/Request Rejected/.test(t.slice(0, 500))) throw new Error(u.hostname + " 擋掉了");
  return t;
}
async function getBuf(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOUSING_HOSTS.has(u.hostname)) throw new Error("不在允許的網站清單：" + u.hostname);
  const r = await fetch(url, { signal: AbortSignal.timeout(60000), redirect: "manual" });
  const b = await r.arrayBuffer();
  if (!r.ok) throw new Error(`${u.hostname} HTTP ${r.status}`);
  return b;
}

// ---------- 模板（目前的房市頁）和裡面的 D ----------
async function template(env, L) {
  const o = (await env.SITE.get(S + "tpl/" + L + "index.html")) || (await env.SITE.get("shell/" + L + "housing/index.html"));
  return o ? o.text() : null;
}
const D_LINE = /^const D=(.*);\s*$/m;
export function baseD(html) {
  const m = D_LINE.exec(html || "");
  if (!m) throw new Error("房市頁模板裡找不到 const D=");
  return JSON.parse(m[1]);
}

// ---------- 排工作 ----------
function plan(st, now, prevSeasons) {
  const c = cycleOf(now), seasons = seasonsFor(now);
  const changed = !prevSeasons || seasons.join() !== prevSeasons.join();
  const full = c.full || changed || !st.cycle;
  const latest = seasons[seasons.length - 1];
  const todo = [];
  // 最新一季先做完、先更新頁面；較舊的季再補
  for (const k of KINDS) for (const cc of CODES) todo.push({ t: "dl", s: latest, c: cc, k });
  todo.push({ t: "sum", s: latest, k: "a" }, { t: "sum", s: latest, k: "b" });
  todo.push({ t: "mof" }, { t: "reg" }, ...Object.keys(PERMIT).map((k) => ({ t: "perm", k })), { t: "cbc" });
  if (full || !st.bcEtag) todo.push({ t: "bc" });
  todo.push({ t: "build" });
  for (const s of seasons.slice(0, -1)) {
    for (const k of full ? KINDS : ["b"]) for (const cc of CODES) todo.push({ t: "dl", s, c: cc, k });
    for (const k of full ? KINDS : ["b"]) todo.push({ t: "sum", s, k });
  }
  todo.push({ t: "build" }, { t: "clean" });
  return { cycle: c.id, seasons, todo };
}

// ---------- 一步 ----------
export async function housingStep(env, now = Date.now()) {
  const st = (await getJSON(env, JOB)) || { todo: [], err: [] };
  if (st.busy && now - st.busy < 100e3) return "房市：上一步還在做";
  if (!st.todo.length) {
    const c = cycleOf(now);
    if (c.id === st.cycle) return (await idle(env, st, now)) || "房市：這一輪做完了（" + st.cycle + "）";
    Object.assign(st, plan(st, now, st.seasons));
  }
  // 先挑這一步要做的工作；連續 3 次做到一半就斷掉（例如超過計算時間），就放棄那一項
  let nj = 1;
  while (nj < 3 && st.todo[0].t === "dl" && st.todo[nj] && st.todo[nj].t === "dl") nj++;  // 下載一次做 3 個（大多在等網路）
  if (st.todo[0].t !== "dl") nj = 1;
  for (const t of st.todo.slice(0, nj)) t.run = (t.run || 0) + 1;
  const dead = st.todo.slice(0, nj).filter((t) => t.run > 3);
  if (dead.length) {
    st.todo = st.todo.filter((t) => !dead.includes(t));
    st.err = [...dead.map((t) => ({ at: new Date(now).toISOString(), m: name(t) + "：一直中斷，放棄" })), ...(st.err || [])].slice(0, 20);
    await putJSON(env, JOB, st);
    return "房市：放棄 " + dead.map(name).join("、");
  }
  st.busy = now;
  await putJSON(env, JOB, st);
  const jobs = st.todo.splice(0, nj);
  const msgs = [];
  for (const t of jobs) {
    try {
      const r = await run(env, st, t);
      msgs.push(r.msg);
      delete t.run;
      if (r.again) st.todo.unshift(t);  // 還沒做完，下次接著做
      if (r.next) st.todo.unshift(...r.next);
    } catch (e) {
      delete t.run;
      t.tries = (t.tries || 0) + 1;
      const m = name(t) + "：" + String(e).slice(0, 160);
      msgs.push("失敗 " + m);
      if (t.tries < 4) st.todo.push(t);  // 排到最後重試
      else st.err = [{ at: new Date(now).toISOString(), m }, ...(st.err || [])].slice(0, 20);
    }
  }
  delete st.busy;
  await putJSON(env, JOB, st);
  if (!st.todo.length) await status(env, st);
  return "房市：" + msgs.join("；") + `（剩 ${st.todo.length} 步）`;
}

const name = (t) => [t.t, t.s, t.c, t.k, t.q, t.ym, t.kind].filter(Boolean).join(" ");

async function run(env, st, t) {
  switch (t.t) {
    case "dl": return dl(env, t);
    case "parse": return parse(env, t);
    case "sum": return sum(env, t);
    case "bc": return bc(env, st);
    case "bcp": return bcp(env, st, t);
    case "reg": return reg(env, st);
    case "regq": return regq(env, t);
    case "mof": return mof(env);
    case "mofr": return mofr(env, t);
    case "ods": return ods(env, t);
    case "perm": return perm(env, t);
    case "cbc": return cbc(env);
    case "build": return build(env, st);
    case "render": return render(env, t);
    case "clean": return clean(env, st);
  }
  throw new Error("不認得的工作 " + t.t);
}

// 下載一個季檔進 R2；內容和上次算過的一樣（R2 的 etag＝內容的 MD5）就不用重算
async function dl(env, t) {
  const url = `https://plvr.land.moi.gov.tw/DownloadSeason?season=${t.s}&fileName=${t.c}_lvr_land_${t.k}.csv`;
  const g = await grab(env, url, rawKey(t.s, t.c, t.k), 30e6);
  if (!g.ok) throw new Error(`實價登錄 HTTP ${g.status}${g.rejected ? "（擋掉）" : ""}`);
  if (/html/i.test(g.ct) && g.bytes > 2000) throw new Error("實價登錄回了網頁不是 CSV（" + g.bytes + " bytes）");
  const ph = await env.SITE.head(partKey(t.s, t.c, t.k));
  if (ph && ph.customMetadata && ph.customMetadata.etag === g.etag && ph.customMetadata.done === "1")
    return { msg: `${t.s}${t.c}${t.k} 沒變` };
  return { msg: `${t.s}${t.c}${t.k} 新檔 ${g.bytes}`, next: [{ t: "parse", s: t.s, c: t.c, k: t.k }] };
}

async function parse(env, t) {
  const rk = RAW + rawKey(t.s, t.c, t.k), pk = partKey(t.s, t.c, t.k);
  const [rh, po] = await Promise.all([env.SITE.head(rk), env.SITE.get(pk)]);
  if (!rh) throw new Error("原檔不見了");
  let P = po ? await po.json() : null;
  if (!P || P.etag !== rh.etag || P.done) P = { ...newPart(), etag: rh.etag, pos: 0, size: rh.size };
  const len = Math.min(CH, P.size - P.pos);
  const o = await env.SITE.get(rk, { range: { offset: P.pos, length: len } });
  if (!o || o.etag !== P.etag) return { msg: "原檔剛換新，重算", again: true };
  const u8 = new Uint8Array(await o.arrayBuffer());
  const last = P.pos + u8.length >= P.size;
  let end = u8.length;
  if (!last) { end = u8.lastIndexOf(10) + 1; if (end <= 0) throw new Error("一列超過 192 KB"); }
  const text = new TextDecoder().decode(u8.subarray(0, end));
  feed(P, last ? text : text.slice(0, -1), t.k);
  P.pos += end;
  if (last) { P.done = true; P.u = median([P.h]); P.hs = flatHist(P.h); delete P.h; }
  await env.SITE.put(pk, JSON.stringify(P), { customMetadata: { etag: P.etag, done: P.done ? "1" : "0" } });
  return { msg: `${t.s}${t.c}${t.k} ${Math.round(P.pos / P.size * 100)}%`, again: !last };
}

// 一季、成屋或預售屋：22 縣市的件數、中位數、總額、解約，和全國（全部縣市合起來取中位數）
async function sum(env, t) {
  const parts = await Promise.all(CODES.map((c) => getJSON(env, partKey(t.s, c, t.k))));
  const miss = CODES.filter((c, i) => !parts[i] || !parts[i].done);
  if (miss.length) throw new Error("還沒算完：" + miss.join(""));
  const out = { s: t.s, k: t.k, c: {}, nat: null };
  let n = 0, total = 0, cancel = 0;
  CODES.forEach((c, i) => {
    const P = parts[i];
    out.c[CO[c]] = { n: P.n, u: P.u, sum: P.sum, cancel: P.cancel };
    n += P.n; total += P.sum; cancel += P.cancel;
  });
  out.nat = { n, u: median(parts.map((P) => P.hs)), sum: total, cancel };
  // 防呆：和這一季上次的結果比，全國件數少了 3 成以上、或原本有成交的縣市變 0，就不採用
  const old = await getJSON(env, sumKey(t.s, t.k));
  if (old) {
    if (n < old.nat.n * 0.7) throw new Error(`件數 ${n} 比上次 ${old.nat.n} 少太多，不採用`);
    const zero = Object.keys(out.c).filter((c) => old.c[c] && old.c[c].n >= 30 && out.c[c].n === 0);
    if (zero.length) throw new Error("這些縣市變成 0，不採用：" + zero.join("、"));
  }
  if (t.k === "a" && n < 1000) throw new Error(`全國成屋只有 ${n} 件，不像完整的一季`);
  await putJSON(env, sumKey(t.s, t.k), out);
  return { msg: `${t.s}${t.k} 合計 ${n} 件、中位數 ${out.nat.u}` };
}

// 預售屋建案 ZIP：每月 1 日更新
async function bc(env, st) {
  const g = await grab(env, "https://plvr.land.moi.gov.tw/Download?type=zip&PayType=saleremark&fileName=lvr_buildcasecsv.zip", "bc/lvr_buildcasecsv.zip", 30e6);
  if (!g.ok) throw new Error(`預售建案 ZIP HTTP ${g.status}`);
  if (g.etag === st.bcEtag && await env.SITE.head(S + "bc.json")) return { msg: "預售建案 ZIP 沒變" };
  await putJSON(env, S + "bc_work.json", { etag: g.etag, by: {} });
  return { msg: "預售建案 ZIP 新檔 " + g.bytes, next: [{ t: "bcp", i: 0 }] };
}
async function bcp(env, st, t) {
  const [zo, w] = await Promise.all([env.SITE.get(RAW + "bc/lvr_buildcasecsv.zip"), getJSON(env, S + "bc_work.json")]);
  if (!zo || !w || zo.etag !== w.etag) throw new Error("ZIP 換了，重來");
  const buf = await zo.arrayBuffer();
  const list = bcEntries(zipList(buf));
  if (list.length < 20) throw new Error("ZIP 裡縣市不齊（" + list.length + "）");
  let i = t.i, used = 0;
  while (i < list.length && (used === 0 || used + list[i].usize <= BC_BUDGET)) {
    w.by[CO[list[i].name[0]]] = bcCount(await unzipText(buf, list[i]));
    used += list[i].usize; i++;
  }
  if (i < list.length) { await putJSON(env, S + "bc_work.json", w); t.i = i; return { msg: `預售建案 ${i}/${list.length}`, again: true }; }
  const base = baseD(await template(env, ""));
  const r = bcBuild(w.by, base.counties);
  const nat = r.bcM["全國"], bt = r.bcMonths.indexOf(r.bcTo);
  if (!(nat[bt] > 0)) throw new Error("預售建案：最近一個月全國是 0，不採用");
  await putJSON(env, S + "bc.json", r);
  await env.SITE.delete(S + "bc_work.json");
  st.bcEtag = w.etag;
  return { msg: `預售建案 ${r.bcFrom}～${r.bcTo}` };
}

// 內政統計：最近 9 個完整的季，加上下一季（看出來了沒）；已經有的只重抓最近 2 季
async function reg(env) {
  const R = (await getJSON(env, S + "reg.json")) || {};
  const done = Object.keys(R).filter((q) => R[q].full).sort();
  const next = [];
  if (!done.length) {
    const d = new Date(); let lb = qLabel(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) + 1);
    for (let i = 0; i < 11; i++) { next.push({ t: "regq", q: lb }); lb = qPrev(lb); }
  } else {
    const last = done[done.length - 1];
    for (const q of [qPrev(last), last, qNext(last)]) next.push({ t: "regq", q });
    let lb = last;
    for (let i = 0; i < 9; i++, lb = qPrev(lb)) if (!R[lb] || !R[lb].full) next.push({ t: "regq", q: lb });
  }
  return { msg: "內政統計：查 " + next.length + " 季", next };
}
async function regq(env, t) {
  const p = statisParse(await getText(statisURL(t.q)));
  const R = (await getJSON(env, S + "reg.json")) || {};
  if (!p.months.size) return { msg: `內政統計 ${t.q} 還沒有資料` };
  const full = p.months.size === 3;
  if (full && !(p.v["全國"] && p.v["全國"]["4.1.3"] > 1000)) throw new Error(`內政統計 ${t.q}：全國買賣棟數不合理，不採用`);
  if (full && Object.keys(p.v).length < 23) throw new Error(`內政統計 ${t.q}：縣市不齊（${Object.keys(p.v).length}）`);
  R[t.q] = { full, v: p.v };
  await putJSON(env, S + "reg.json", R);
  return { msg: `內政統計 ${t.q}${full ? "" : "（還不完整）"}` };
}

// 財政部：最新一期，和還沒有的前一期
async function mof(env) {
  const list = mofList(await getText(MOF_LIST));
  if (!list.length) throw new Error("財政部列表頁找不到賦稅收入初步統計");
  const T = (await getJSON(env, S + "tax.json")) || { months: {} };
  const next = list.slice(0, 2).filter((x) => !(T.months[x.ym] && T.months[x.ym].hl && T.months[x.ym].deed)).map((x) => ({ t: "mofr", ym: x.ym, url: x.url }));
  return { msg: "財政部最新 " + list[0].ym + (next.length ? "，要抓 " + next.map((x) => x.ym).join("、") : "，已經有了"), next };
}
async function mofr(env, t) {
  const u = mofRelease(await getText(t.url), t.ym);
  return { msg: "財政部 " + t.ym + " 附件", next: [{ t: "ods", ym: t.ym, kind: "hl", url: u.hl }, { t: "ods", ym: t.ym, kind: "deed", url: u.deed }] };
}
async function ods(env, t) {
  const rows = await odsRows(await getBuf(t.url));
  const base = baseD(await template(env, ""));
  const v = t.kind === "hl" ? hlParse(rows, base.counties) : deedParse(rows);
  const T = (await getJSON(env, S + "tax.json")) || { months: {} };
  (T.months[t.ym] ||= {})[t.kind] = v;
  await putJSON(env, S + "tax.json", T);
  return { msg: `財政部 ${t.ym} ${t.kind === "hl" ? "房地合一" : "契稅"}` };
}

// 建照、開工、使照：一次抓最近 11 季的逐月資料（約 130 KB）
async function perm(env, t) {
  const p = permitParse(await getText(permitURL(t.k, Date.now())));
  const full = Object.keys(p.q).filter((q) => p.n[q] === 3).sort();
  if (full.length < 9) throw new Error(`內政統計 ${t.k}：完整的季只有 ${full.length} 季，不採用`);
  for (const q of full) {
    if (!(p.q[q]["全國"] > 1e5)) throw new Error(`內政統計 ${t.k} ${q}：全國住宅面積不合理，不採用`);
    if (Object.keys(p.q[q]).length < 23) throw new Error(`內政統計 ${t.k} ${q}：縣市不齊（${Object.keys(p.q[q]).length}）`);
  }
  const P = (await getJSON(env, S + "permit.json")) || {};
  P[t.k] = p;
  await putJSON(env, S + "permit.json", P);
  return { msg: `內政統計 ${t.k} 到 ${full[full.length - 1]}` };
}
// 房貸、建築貸款：中央銀行逐月（百萬元）
async function cbc(env) {
  const C = cbcParse(await getText(CBC_URL));
  const ms = Object.keys(C).sort(), last = ms[ms.length - 1];
  if (!last || !(C[last][0] > 5e6 && C[last][1] > 1e6)) throw new Error("央行：最新月份的房貸或建築貸款不合理，不採用");
  const prev = await getJSON(env, S + "cbc.json");
  if (prev && prev[last] && Math.abs(C[last][0] / prev[last][0] - 1) > 0.1) throw new Error(`央行 ${last}：房貸和上一版差太多，不採用`);
  await putJSON(env, S + "cbc.json", C);
  return { msg: "央行房貸到 " + last };
}

// ---------- 組 data.json ----------
// 從模板的 D 補上第一次執行前就有的稅收月份（之後每月往後接）
function seedTax(T, base, html) {
  const m = /id="asof-tax">(\d{4})\D+(\d{1,2})\D/.exec(html || "");
  if (!m || !base.taxM || !base.hl) return;
  let y = +m[1], mo = +m[2];
  for (let i = base.taxM.length - 1; i >= 0; i--) {
    const ym = y + "-" + String(mo).padStart(2, "0");
    if (+base.taxM[i].replace(/\D/g, "") !== mo) return;  // 月份對不上就不補
    if (!T.months[ym]) T.months[ym] = { hl: Object.fromEntries(Object.entries(base.hl).map(([c, a]) => [c, a[i]])), deed: base.deed[i], seed: true };
    if (--mo === 0) { mo = 12; y--; }
  }
}
export function assemble(base, sums, seasons, bcR, R, T, P, C) {
  const D = { ...base };
  delete D.dist; delete D.bcNat; delete D.bc;
  const cs = base.counties;
  D.txSeasons = seasons.map(seasonLabel);
  D.tx = {}; D.cancel = {};
  for (const c of [...cs, "全國"]) {
    const g = (s, k) => (c === "全國" ? sums[s][k].nat : sums[s][k].c[c]) || { n: 0, u: null, sum: 0, cancel: 0 };
    const o = { A: [], Au: [], B: [], Bu: [] };
    if (c === "全國") { o.Atot = []; o.Btot = []; }
    for (const s of seasons) {
      const a = g(s, "a"), b = g(s, "b");
      o.A.push(a.n); o.Au.push(a.u); o.B.push(b.n); o.Bu.push(b.u);
      if (c === "全國") { o.Atot.push(Math.round(a.sum / 1e8)); o.Btot.push(Math.round(b.sum / 1e8)); }
    }
    D.tx[c] = o;
    D.cancel[c] = seasons.map((s) => g(s, "b").cancel);
  }
  if (bcR) Object.assign(D, bcR);
  // 移轉、第一次登記：最近 9 個完整的季（自己的季別 D.regQ）
  const qs = Object.keys(R || {}).filter((q) => R[q].full).sort().slice(-9);
  if (qs.length === 9) {
    D.pip = { ...base.pip };
    for (const k of Object.keys(REG)) D.pip[k] = Object.fromEntries(["全國", ...cs].map((c) => [c, qs.map((q) => (R[q].v[c] ? R[q].v[c][k] : 0))]));
    D.regQ = qs;
  }
  // 稅收：最近 7 個月
  const ms = Object.keys((T && T.months) || {}).filter((ym) => T.months[ym].hl && T.months[ym].deed).sort().slice(-7);
  if (ms.length === 7) {
    D.taxM = ms.map((ym) => +ym.slice(5) + "月");
    D.hl = Object.fromEntries(Object.keys(T.months[ms[6]].hl).map((c) => [c, ms.map((ym) => T.months[ym].hl[c] || [0, null])]));
    D.deed = ms.map((ym) => T.months[ym].deed);
    D.taxYM = ms[6];
  }
  return permitAssemble(D, P, C, cs);
}

async function build(env, st) {
  const html = await template(env, "");
  const base = baseD(html);
  // 每一季要成屋、預售屋兩份都算好才用；最新一季還沒算好（或不合理）就用前面 5 季
  const all = [...st.seasons];
  const sums = {};
  await Promise.all(all.flatMap((s) => KINDS.map(async (k) => { (sums[s] ||= {})[k] = await getJSON(env, sumKey(s, k)); })));
  let ok = all.filter((s) => sums[s].a && sums[s].b);
  if (ok.length < 5) {  // 補前一季（例如新的一季還沒齊）
    const p = prevSeason(all[0]);
    const [a, b] = await Promise.all(KINDS.map((k) => getJSON(env, sumKey(p, k))));
    if (a && b) { sums[p] = { a, b }; ok = [p, ...ok]; }
  }
  if (ok.length < 5) throw new Error("能用的季別不到 5 季：" + ok.join(","));
  const seasons = ok.slice(-5);
  const T = (await getJSON(env, S + "tax.json")) || { months: {} };
  seedTax(T, base, html);
  await putJSON(env, S + "tax.json", T);
  const [bcR, R, P, C] = await Promise.all(["bc.json", "reg.json", "permit.json", "cbc.json"].map((k) => getJSON(env, S + k)));
  const D = assemble(base, sums, seasons, bcR, R, T, P, C);
  // 防呆：和上一版比，同一季全國成屋件數少 3 成以上就不採用
  const prev = await getJSON(env, S + "out/data.json");
  if (prev && prev.tx && prev.txSeasons) for (const [i, lb] of D.txSeasons.entries()) {
    const j = prev.txSeasons.indexOf(lb);
    if (j >= 0 && D.tx["全國"].A[i] < prev.tx["全國"].A[j] * 0.7) throw new Error(`${lb} 全國件數 ${D.tx["全國"].A[i]} 比上一版 ${prev.tx["全國"].A[j]} 少太多，不採用`);
  }
  await putJSON(env, S + "out/data.json", D);
  st.built = new Date().toISOString();
  return { msg: "data.json 組好（" + D.txSeasons.join("、") + "）", next: [{ t: "render" }] };
}

// ---------- 畫頁 ----------
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ASOF = {
  "": { tx: (q) => q + " 申報", ym: (y, m) => `${y} 年 ${m} 月` },
  "en/": { tx: (q) => q + " filings", ym: (y, m) => `${MON[m - 1]} ${y}` },
  "jp/": { tx: (q) => q + " 申告分", ym: (y, m) => `${y}年${m}月` },
  "kr/": { tx: (q) => q + " 신고분", ym: (y, m) => `${y}년 ${m}월` },
};
// 搜尋結果的說明（scripts/build_housing.py describe() 的 JS 版，輸出逐字相同）
const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
export function describe(D, L) {
  const t = D.tx["全國"], q = D.txSeasons[D.txSeasons.length - 1];
  const a = t.A[t.A.length - 1], b = t.B[t.B.length - 1], n = a + b;
  const u = (t.Au[t.Au.length - 1] * a + t.Bu[t.Bu.length - 1] * b) / n, u1 = fmt(u, ".1f"), comma = (x) => fmt(x, ",d");
  if (L === "en/") return `Latest official figures on Taiwan's housing market: ${comma(n)} home sales across Taiwan in ${q}, median price NT$${fmt(u * 10000, ",.0f")} per ping. Existing and presale prices, presale filings and cancellations, building permits, mortgages and housing taxes, by city and county.`;
  if (L === "jp/") return `台湾の住宅市場の最新公式統計：${q} の全国住宅取引 ${comma(n)} 件、価格の中央値は1坪 ${u1} 万台湾ドル。既存住宅とプレセールの価格、プレセール届出と解約、建築許可、住宅ローン、住宅関連税収を県市別に表示。`;
  if (L === "kr/") return `대만 주택시장 최신 공식 통계: ${q} 전국 주택 거래 ${comma(n)}건, 평당 가격 중앙값 ${u1}만 NT$. 기존 주택과 분양 가격, 분양 신고와 해약, 건축 허가, 주택담보대출, 주택 관련 세수를 시·현별로 볼 수 있습니다.`;
  return `台灣房市最新官方數字：${q} 全國住宅交易 ${comma(n)} 件，單價中位數每坪 ${u1} 萬元。成屋與預售屋單價、預售備查與解約、建照開工使照、房貸與房屋稅收，各縣市都能切換。`;
}

export function renderPage(html, D, L) {
  const f = ASOF[L], ym = (s) => f.ym(+s.slice(0, 4), +s.slice(5, 7));
  const { taxYM, loanYM, ...pub } = D;
  if (!D_LINE.test(html)) throw new Error("模板裡找不到 const D=");
  let out = html.replace(D_LINE, () => "const D=" + JSON.stringify(pub).replace(/</g, "\\u003c") + ";");
  const cell = (id, text) => { out = out.replace(new RegExp(`(<td id="asof-${id}">)[^<]*(</td>)`), (m, a, b) => a + text + b); };
  cell("tx", f.tx(D.txSeasons[D.txSeasons.length - 1]));
  if (D.bcMonths) cell("bc", ym(D.bcMonths[D.bcMonths.length - 1]));
  if (D.regQ) cell("reg", D.regQ[D.regQ.length - 1]);
  if (taxYM) cell("tax", ym(taxYM));
  if (D.pipQ) cell("permit", D.pipQ[D.pipQ.length - 1]);
  if (loanYM) cell("loan", ym(loanYM));
  const desc = esc(describe(D, L));
  out = out.replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*(")/g, (m, a, b) => a + desc + b);
  return out;
}
async function render(env) {
  const D = await getJSON(env, S + "out/data.json");
  const live = !!(await env.SITE.head(LIVE));
  const done = [];
  for (const L of LANGS) {
    const html = await template(env, L);
    if (!html) continue;
    const page = renderPage(html, D, L);
    const puts = [env.SITE.put(S + "out/" + L + "index.html", page, { httpMetadata: { contentType: "text/html; charset=utf-8" } })];
    if (live) puts.push(env.SITE.put("pages/" + L + "housing/index.html", page, { httpMetadata: { contentType: "text/html; charset=utf-8" } }));
    await Promise.all(puts);
    done.push(L || "zh/");
  }
  return { msg: "房市頁畫好 " + done.join(" ") + (live ? "（已上線）" : "（還沒上線，只存在 state/housing/out/）") };
}

// 換季後刪掉不用的舊季原檔和中間結果
async function clean(env, st) {
  let n = 0;
  for (const pre of [RAW + "plvr/", S + "p/"]) {
    const l = await env.SITE.list({ prefix: pre, delimiter: "/" });
    for (const p of l.delimitedPrefixes || []) {
      const s = p.slice(pre.length, -1);
      if (st.seasons.includes(s) || s === prevSeason(st.seasons[0])) continue;
      const objs = await env.SITE.list({ prefix: p, limit: 1000 });
      if (objs.objects.length) { await env.SITE.delete(objs.objects.map((o) => o.key)); n += objs.objects.length; }
    }
  }
  return { msg: "清掉舊季檔案 " + n + " 個" };
}

// 沒事做的時候：上線後，模板（房市頁）換新版了，就照新模板重畫
async function idle(env, st, now) {
  if (tw(now).getUTCMinutes() % 10 >= 2 || !(await env.SITE.head(LIVE)) || !(await env.SITE.head(S + "out/data.json"))) return null;
  for (const L of LANGS) {
    const [pg, a, b] = await Promise.all([env.SITE.head("pages/" + L + "housing/index.html"), env.SITE.head(S + "tpl/" + L + "index.html"), env.SITE.head("shell/" + L + "housing/index.html")]);
    const src = a || b;
    if (src && (!pg || src.uploaded > pg.uploaded)) { const r = await render(env); return "房市：模板換新，" + r.msg; }
  }
  return null;
}

async function status(env, st) {
  const D = await getJSON(env, S + "out/data.json");
  await putJSON(env, STATUS, {
    cycle: st.cycle, built: st.built || null, seasons: D ? D.txSeasons : null,
    bc: D && D.bcMonths ? D.bcMonths[D.bcMonths.length - 1] : null, reg: D && D.regQ ? D.regQ[D.regQ.length - 1] : null,
    tax: D ? D.taxYM || null : null, permit: D && D.pipQ ? D.pipQ[D.pipQ.length - 1] : null, loan: D ? D.loanYM || null : null, errors: (st.err || []).slice(0, 5).map((e) => e.at + " " + e.m),
  }, true);
}

export const LIVE_KEY = LIVE;
