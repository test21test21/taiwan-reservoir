// 房市：實價登錄季檔（plvr）分段計算。規則逐字照 2026-11-26 在瀏覽器算 data.json 的程式
// （/mnt/project-files/reservoir/housing/release/plvr_agg_original.js），數字和頁面上的一樣：
// - 交易標的含「建物」；主要用途含「住」或建物型態含 住宅|華廈|公寓|透天|套房
// - 預售屋（B 檔）「解約情形」有填就算解約，在排除備註之前計數
// - 備註含下面這些字的不算；件數和總額（總價元，含車位）用同一批
// - 單價＝(總價−車位總價)/((建物面積−車位面積)/3.30579)/10000，只收 面積>5、價>0、1<單價<400，四捨五入到 0.01 後取中位數
// 一次只處理檔案的一小段（Cloudflare 免費方案一次只有 10 ms），進度和中間結果存在 R2。
export const CO = { a: "臺北市", b: "臺中市", c: "基隆市", d: "臺南市", e: "高雄市", f: "新北市", g: "宜蘭縣", h: "桃園市", i: "嘉義市", j: "新竹縣", k: "苗栗縣", m: "南投縣", n: "彰化縣", o: "新竹市", p: "雲林縣", q: "嘉義縣", t: "屏東縣", u: "花蓮縣", v: "臺東縣", w: "金門縣", x: "澎湖縣", z: "連江縣" };
const EXCL = /親友|員工|特殊關係|瑕疵|急買急賣|債權|二親等|共有人|政府機關|法拍|含增建|頂樓加蓋/;
const RES = /住宅|華廈|公寓|透天|套房/;
const COLS = { tg: "交易標的", ty: "建物型態", use: "主要用途", area: "建物移轉總面積平方公尺", tp: "總價元", pa: "車位移轉總面積平方公尺", pp: "車位總價元", note: "備註", cx: "解約情形" };

export function newPart() { return { line: 0, I: null, n: 0, sum: 0, h: {}, cancel: 0 }; }

// 有引號的列（目前的檔案沒有）才用完整的 CSV 拆法
function cells(line) {
  if (!line.includes('"')) return line.split(",");
  const out = []; let f = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ",") { out.push(f); f = ""; } else f += c;
  }
  out.push(f);
  return out;
}

// 餵一段完整的列（以 \n 分隔）；kind 是 "a"（成屋）或 "b"（預售屋）
export function feed(P, text, kind) {
  const lines = text.split("\n");
  for (let raw of lines) {
    const ln = P.line++;
    if (raw.endsWith("\r")) raw = raw.slice(0, -1);
    if (ln === 0) { const h = cells(raw); P.I = Object.fromEntries(Object.entries(COLS).map(([k, v]) => [k, h.indexOf(v)])); continue; }
    if (ln === 1) continue;
    if (raw.length < 9 || !raw.includes("建物")) continue;  // 空行（欄位一定少於 10 個）、交易標的不含建物的列，不用拆
    const r = cells(raw);
    if (r.length < 10) continue;
    const I = P.I;
    if (!/建物/.test(r[I.tg] || "")) continue;
    if (!/住/.test(r[I.use] || "") && !RES.test(r[I.ty] || "")) continue;
    if (kind === "b" && I.cx >= 0 && (r[I.cx] || "").trim()) P.cancel++;
    if (EXCL.test(r[I.note] || "")) continue;
    const area = (+r[I.area] || 0) - (+r[I.pa] || 0), price = (+r[I.tp] || 0) - (+r[I.pp] || 0);
    P.n++; P.sum += (+r[I.tp] || 0);
    if (area > 5 && price > 0) {
      const u = price / (area / 3.30579) / 10000;
      if (u > 1 && u < 400) { const k = Math.round(u * 100); P.h[k] = (P.h[k] || 0) + 1; }
    }
  }
}

// 算完一個檔：分布改存成排好的 [單價×100, 筆數, …]（存讀都比較快）
export function flatHist(h) {
  const ks = Object.keys(h).map(Number).sort((x, y) => x - y), out = [];
  for (const k of ks) out.push(k, h[k]);
  return out;
}

// 中位數（和原本的 med() 一樣：偶數個取中間兩個的平均），沒有資料回 null；toFixed(1) 後轉成數字
// hists：每個是 flatHist() 的陣列或 { 單價×100: 筆數 }
export function median(hists) {
  const cnt = new Uint32Array(40001);  // 單價×100 只會在 101～39999（1<u<400）
  let tot = 0;
  for (const h of hists) {
    if (Array.isArray(h)) for (let i = 0; i < h.length; i += 2) { cnt[h[i]] += h[i + 1]; tot += h[i + 1]; }
    else for (const k in h) { const c = h[k]; cnt[+k] += c; tot += c; }
  }
  if (!tot) return null;
  const m = tot >> 1, want = tot % 2 ? [m] : [m - 1, m], got = [];
  let s = 0;
  for (let k = 0; k < cnt.length && got.length < want.length; k++) {
    if (!cnt[k]) continue;
    s += cnt[k];
    while (got.length < want.length && want[got.length] < s) got.push(k / 100);
  }
  const v = got.length === 1 ? got[0] : (got[0] + got[1]) / 2;
  return +v.toFixed(1);
}

// 頁面上沒有用到各行政區（2026-11-28 房市執行緒確認 v7 沒有 D.dist），所以不算。
