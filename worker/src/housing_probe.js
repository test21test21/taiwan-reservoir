// 房市自動更新前的實測：Worker 從 Cloudflare 機房連不連得到內政部實價登錄、不動產資訊平台、財政部。
// 每次只送幾個很小的請求（各網站首頁或最小的檔案，最多讀 8 KB 就停），結果記在 data/status/housing_probe.json（保留最近 72 次）。
// 不換 User-Agent、不繞路：照一般程式下載公開資料的方式連，連不到就照實記下來。
const TARGETS = [
  ["plvr", "https://plvr.land.moi.gov.tw/DownloadSeason?season=115S3&fileName=c_lvr_land_b.csv"],  // 基隆預售屋，最小的檔
  ["pip", "https://pip.moi.gov.tw/Publicize/Info/E3030"],
  ["mof", "https://www.mof.gov.tw/"],
  ["mofsvc", "https://service.mof.gov.tw/robots.txt"],
  ["plvrzip", "https://plvr.land.moi.gov.tw/Download?type=zip&PayType=saleremark&fileName=lvr_buildcasecsv.zip"],  // 預售屋建案備查（只讀前 8 KB）
  // 不動產資訊平台擋掉時的官方替代來源：內政統計查詢網（建物登記逐月）、中央銀行（房貸、建築貸款餘額）
  ["statis", "https://statis.moi.gov.tw/micst/webMain.aspx?sys=220&kind=21&type=1&funid=c0510302&cycle=41&outmode=12&utf=1&compmode=0&outkind=3&fldlst=11&codspc0=0,2,3,2,6,1,9,1,12,1,15,16,&codspc1=0,14,&ym=11501&ymt=11502"],
  ["cbc", "https://www.cbc.gov.tw/tw/cp-526-1078-7BD41-1.html"],
];
const KEY = "data/status/housing_probe.json";

async function one(url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), redirect: "manual" });
    let bytes = 0, head = "";
    if (r.body) {
      const rd = r.body.getReader();
      const dec = new TextDecoder();
      while (bytes < 8192) {
        const { done, value } = await rd.read();
        if (done) break;
        if (bytes < 200) head += dec.decode(value.slice(0, 200 - bytes), { stream: true });
        bytes += value.byteLength;
      }
      rd.cancel().catch(() => {});
    }
    return { status: r.status, ms: Date.now() - t0, ct: (r.headers.get("content-type") || "").slice(0, 60), bytes, head: head.replace(/\s+/g, " ").slice(0, 120) };
  } catch (e) {
    return { error: String(e).slice(0, 120), ms: Date.now() - t0 };
  }
}

async function where() {
  try {
    const t = await (await fetch("https://www.cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(5000) })).text();
    const g = (k) => ((new RegExp("^" + k + "=(.*)$", "m").exec(t) || [])[1] || "?");
    return { colo: g("colo"), loc: g("loc") };
  } catch { return { colo: "?", loc: "?" }; }
}

export async function housingProbe(env, via) {
  const [w, ...res] = await Promise.all([where(), ...TARGETS.map(([, u]) => one(u))]);
  const run = { t: new Date().toISOString(), via, ...w, r: Object.fromEntries(TARGETS.map(([k], i) => [k, res[i]])) };
  const o = await env.SITE.get(KEY);
  const st = o ? await o.json() : { runs: [] };
  st.runs = [run, ...(st.runs || [])].slice(0, 72);
  await env.SITE.put(KEY, JSON.stringify(st), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
  return run;
}
