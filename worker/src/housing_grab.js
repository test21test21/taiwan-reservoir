// 房市：把官方公開檔案原封不動抓進 R2 的 raw/housing/（不公開），之後再分段解析。
// 只准抓下面這幾個政府網站；不換 User-Agent、不繞路，連不到就照實回報。
export const HOUSING_HOSTS = new Set([
  "plvr.land.moi.gov.tw",   // 內政部實價登錄
  "statis.moi.gov.tw",      // 內政統計查詢網
  "opdadm.moi.gov.tw",      // 內政部開放資料下載
  "www.mof.gov.tw",         // 財政部新聞稿
  "service.mof.gov.tw",     // 財政部新聞稿附件
  "www.cbc.gov.tw",         // 中央銀行
  "www.jcic.org.tw",        // 金融聯合徵信中心（金管會；data.gov.tw 21944、170262 的官方下載點）
  "pip.moi.gov.tw",         // 內政部不動產資訊平台（目前擋外部主機）
]);
export const RAW = "raw/housing/";

export async function grab(env, url, key, maxBytes = 40e6) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOUSING_HOSTS.has(u.hostname)) throw new Error("不在允許的網站清單：" + u.hostname);
  if (!/^[a-z0-9_.\/-]+$/i.test(key) || key.includes("..")) throw new Error("bad key");
  const t0 = Date.now();
  let r, at = url;
  for (let hop = 0; ; hop++) {  // 轉址也只准轉到清單裡的網站
    r = await fetch(at, { signal: AbortSignal.timeout(90000), redirect: "manual" });
    const loc = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (!loc) break;
    const nx = new URL(loc, at);
    if (hop >= 3 || nx.protocol !== "https:" || !HOUSING_HOSTS.has(nx.hostname)) throw new Error("轉址到不允許的地方：" + nx.hostname);
    await r.body?.cancel();
    at = nx.href;
  }
  const ct = r.headers.get("content-type") || "";
  const buf = await r.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new Error("檔案太大：" + buf.byteLength);
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(300, buf.byteLength)));
  const rejected = /Request Rejected/.test(head);
  const obj = r.ok && !rejected ? await env.SITE.put(RAW + key, buf, { customMetadata: { url, ct, at: new Date().toISOString() } }) : null;
  return { key, status: r.status, ok: r.ok && !rejected, rejected, ct: ct.slice(0, 60), bytes: buf.byteLength, ms: Date.now() - t0, etag: obj ? obj.etag : undefined, head: rejected || !r.ok ? head.slice(0, 200) : undefined };
}
