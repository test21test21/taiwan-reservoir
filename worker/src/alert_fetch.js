// 水利署水情燈號（scripts/fetch_reservoirs.py 的 update_alert 的 Worker 版）。
// 官網只有一張燈號圖和發布日期：日期或圖檔名稱變了，才下載圖、判讀各縣市燈號，寫進 R2 的 data/alert.json 和 data/alert-map.png。
const ALERT_PAGE = "https://www.wra.gov.tw/EarlyWarning.aspx?n=18804&sms=9114";
const MAP_SIZE = [480, 568];
const COUNTY_SEEDS = {
  "基隆市": [386, 42], "臺北市": [362, 45], "新北市": [345, 80], "桃園市": [300, 60], "新竹市": [272, 97],
  "新竹縣": [300, 120], "苗栗縣": [250, 140], "臺中市": [240, 185], "彰化縣": [200, 230], "南投縣": [280, 250],
  "雲林縣": [190, 270], "嘉義市": [206, 306], "嘉義縣": [240, 320], "臺南市": [180, 360], "高雄市": [250, 380],
  "屏東縣": [230, 460], "宜蘭縣": [400, 110], "花蓮縣": [350, 250], "臺東縣": [290, 420],
  "澎湖縣": [65, 333], "金門縣": [85, 178], "連江縣": [32, 82],
};

async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

// 解 8-bit RGB/RGBA/調色盤、非交錯的 PNG；只解到第 maxY 列（種子點以下不用）。回傳 [寬, 高, 每列 RGBA]
export async function pngPixels(data, maxY = Infinity) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (sig.some((v, i) => data[i] !== v)) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 8, w = 0, h = 0, bpp = 4, ctype = 6, plte = null, trns = null;
  const idat = [];
  while (pos + 8 <= data.length) {
    const n = dv.getUint32(pos);
    const typ = String.fromCharCode(...data.subarray(pos + 4, pos + 8));
    const chunk = data.subarray(pos + 8, pos + 8 + n);
    if (typ === "IHDR") {
      w = dv.getUint32(pos + 8); h = dv.getUint32(pos + 12);
      const depth = chunk[8], interlace = chunk[12];
      ctype = chunk[9];
      if (depth !== 8 || ![2, 3, 6].includes(ctype) || interlace) return null;
      bpp = { 6: 4, 2: 3, 3: 1 }[ctype];
    } else if (typ === "PLTE") plte = chunk;
    else if (typ === "tRNS") trns = chunk;
    else if (typ === "IDAT") idat.push(chunk);
    pos += 12 + n;
  }
  const total = idat.reduce((s, c) => s + c.length, 0), all = new Uint8Array(total);
  let o = 0;
  for (const c of idat) { all.set(c, o); o += c.length; }
  const raw = await inflate(all);
  const stride = w * bpp, rows = [];
  let prev = new Uint8Array(stride), i = 0;
  for (let yy = 0; yy < Math.min(h, maxY + 1); yy++) {
    const f = raw[i], line = raw.subarray(i + 1, i + 1 + stride);  // 直接在解壓後的陣列上還原（每列各自獨立的一段）
    i += 1 + stride;
    if (f === 1) for (let x = bpp; x < stride; x++) line[x] = (line[x] + line[x - bpp]) & 255;
    else if (f === 2) for (let x = 0; x < stride; x++) line[x] = (line[x] + prev[x]) & 255;
    else if (f === 3) {
      for (let x = 0; x < bpp; x++) line[x] = (line[x] + (prev[x] >> 1)) & 255;
      for (let x = bpp; x < stride; x++) line[x] = (line[x] + ((line[x - bpp] + prev[x]) >> 1)) & 255;
    } else if (f === 4) {
      for (let x = 0; x < bpp; x++) line[x] = (line[x] + prev[x]) & 255;
      for (let x = bpp; x < stride; x++) {
        const a = line[x - bpp], b = prev[x], c = prev[x - bpp];
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    prev = line;
    rows.push(line);
  }
  // 轉成 RGBA（只在讀像素時轉）
  const px = (yy, xx) => {
    const L = rows[yy];
    if (ctype === 6) return [L[xx * 4], L[xx * 4 + 1], L[xx * 4 + 2], L[xx * 4 + 3]];
    if (ctype === 2) return [L[xx * 3], L[xx * 3 + 1], L[xx * 3 + 2], 255];
    const k = L[xx];
    return [plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2], trns && k < trns.length ? trns[k] : 255];
  };
  return [w, h, px];
}

function hue(r, g, b) {  // colorsys.rgb_to_hsv 的色相（0～1）
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn, rc = (mx - r) / d, gc = (mx - g) / d, bc = (mx - b) / d;
  let h = r === mx ? bc - gc : g === mx ? 2 + rc - bc : 4 + gc - rc;
  h = h / 6;
  return h - Math.floor(h);
}
function lightOf(r, g, b, a) {
  if (a < 128 || Math.max(r, g, b) - Math.min(r, g, b) < 60) return "N";
  const h = hue(r / 255, g / 255, b / 255) * 360;
  if (h < 15 || h >= 330) return "R";
  if (h < 40) return "O";
  if (h < 70) return "Y";
  if (h < 170) return "G";
  return "N";
}

export async function countyLights(img) {
  const maxY = Math.max(...Object.values(COUNTY_SEEDS).map((s) => s[1])) + 2;
  const p = await pngPixels(img, maxY);
  if (!p || p[0] !== MAP_SIZE[0] || p[1] !== MAP_SIZE[1]) return null;
  const px = p[2], out = {};
  for (const [name, [x, y]] of Object.entries(COUNTY_SEEDS)) {
    const votes = {};
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const [r, g, b, a] = px(y + dy, x + dx);
      if (a >= 128 && Math.min(r, g, b) < 100 && Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
      const k = lightOf(r, g, b, a);
      votes[k] = (votes[k] || 0) + 1;
    }
    let best = null;
    for (const k in votes) if (best === null || votes[k] > votes[best]) best = k;  // 和 Python max() 一樣：同票取先出現的
    out[name] = best;
  }
  return out;
}

// 分兩步，避免一次用掉太多 CPU（免費方案 10 毫秒）：
// 第 1 步（每 3 小時）：看官網日期和圖檔名；變了就存圖、先寫 alert.json（counties 先留空、標記待判讀）。
// 第 2 步（下一次排程）：從 R2 讀圖判讀各縣市燈號；失敗 3 次就放棄（網頁照樣顯示官方圖）。
export async function updateAlert(env, read, checkSite) {
  const oldText = await read("data/alert.json");
  let old = null;
  try { old = oldText ? JSON.parse(oldText) : null; } catch (e) { old = null; }
  if (old && old.pending) {
    if ((old.tries || 0) >= 3) { delete old.pending; delete old.tries; await putJSON(env, old); return "燈號判讀放棄（只顯示官方圖）"; }
    old.tries = (old.tries || 0) + 1;
    await putJSON(env, old);  // 先記一次嘗試：萬一這次 CPU 超過被中斷，下次也知道試過幾次
    const o = await env.SITE.get("data/alert-map.png");
    const counties = o ? await countyLights(new Uint8Array(await o.arrayBuffer())) : null;
    delete old.pending; delete old.tries;
    old.counties = counties;
    old.any_alert = counties === null ? null : Object.values(counties).some((v) => v !== "N" && v !== null);
    await putJSON(env, old);
    return "燈號判讀完成：" + old.published + (old.any_alert ? "（有縣市亮燈）" : "");
  }
  if (!checkSite) return "燈號：這次不檢查官網";
  const r = await fetch(ALERT_PAGE, { headers: { "user-agent": "reservoir-site/0.1" }, cf: { cacheTtl: 0 } });
  if (!r.ok) throw new Error("水利署 HTTP " + r.status);
  const page = await r.text();
  const m = /src="([^"]*EarlyWarningMap_[^"]+)"/.exec(page);
  const d = /現行水情燈號發布日期[\s\S]*?(\d{2,3})年(\d{1,2})月(\d{1,2})日/.exec(page);
  if (!m) throw new Error("官網找不到燈號圖");
  const imageUrl = m[1].replace(/&amp;/g, "&");
  const published = d ? `${String(+d[1] + 1911).padStart(4, "0")}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}` : null;
  const file = (u) => (u || "").split("?")[0];
  if (old && old.published === published && file(old.image_url) === file(imageUrl)) return "燈號沒變：" + published;
  let local = null, pending = false;
  try {
    const ir = await fetch(imageUrl, { headers: { "user-agent": "reservoir-site/0.1" } });
    if (!ir.ok) throw new Error("HTTP " + ir.status);
    await env.SITE.put("data/alert-map.png", await ir.arrayBuffer(), { httpMetadata: { contentType: "image/png" } });
    local = "data/alert-map.png";
    pending = true;
  } catch (e) {
    console.log("燈號圖下載失敗，改用官方網址：", String(e));
  }
  const doc = { published, image_url: imageUrl, local_image: local, any_alert: null, counties: null, source_url: ALERT_PAGE };
  if (pending) doc.pending = true;
  await putJSON(env, doc);
  return "燈號有新圖：" + published + "（下一次排程判讀各縣市）";
}
const putJSON = (env, doc) => env.SITE.put("data/alert.json", JSON.stringify(doc, null, 1), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
