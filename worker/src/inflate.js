// 可以「做一段、存起來、下次接著做」的 deflate 解壓縮（RFC 1951）。
// 只在區塊交界停下來：下次要的只有「讀到第幾個 bit」和「最後 32 KB 的輸出」。
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function table(lens, n) {
  let m = 0;
  for (let i = 0; i < n; i++) if (lens[i] > m) m = lens[i];
  const cnt = new Uint16Array(16), next = new Uint16Array(16);
  for (let i = 0; i < n; i++) cnt[lens[i]]++;
  cnt[0] = 0;
  let code = 0;
  for (let b = 1; b <= 15; b++) { code = (code + cnt[b - 1]) << 1; next[b] = code; }
  const size = 1 << m, t = new Int32Array(size);
  for (let s = 0; s < n; s++) {
    const L = lens[s];
    if (!L) continue;
    let c = next[L]++, r = 0;
    for (let k = 0; k < L; k++) { r = (r << 1) | (c & 1); c >>= 1; }
    for (let j = r; j < size; j += 1 << L) t[j] = (s << 4) | L;
  }
  return { t, m, mask: size - 1 };
}
let FIXED;
function fixed() {
  if (!FIXED) {
    const l = new Uint8Array(288);
    for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
    const d = new Uint8Array(30).fill(5);
    FIXED = [table(l, 288), table(d, 30)];
  }
  return FIXED;
}

// src：deflate 原始資料；pos：{ bit, hdr, left }（從哪裡接著做；hdr＝目前區塊開頭，left＝未壓縮區塊還剩幾 byte）
// win：上次輸出的最後 32 KB；budget：這次大約要解多少 bytes（可以停在區塊中間）
// 回傳 { out（這次的新輸出）, pos, win, done }
export function inflateSome(src, pos, win, budget) {
  let ip = 0, bb = 0, bc = 0;
  const need = (n) => { while (bc < n) { bb |= (ip < src.length ? src[ip] : 0) << bc; ip++; bc += 8; } };
  const bits = (n) => { need(n); const v = bb & ((1 << n) - 1); bb >>>= n; bc -= n; return v; };
  const sym = (h) => { need(h.m); const e = h.t[bb & h.mask]; const L = e & 15; if (!L) throw new Error("inflate: 壞掉的資料"); bb >>>= L; bc -= L; return e >> 4; };
  const seek = (b) => { ip = b >>> 3; bb = 0; bc = 0; if (b & 7) bits(b & 7); };
  const at = () => ip * 8 - bc;
  // 讀區塊開頭：回傳 { last, type, lt, dt, left }
  const header = () => {
    const last = bits(1), type = bits(2);
    if (type === 0) {
      bb >>>= bc & 7; bc -= bc & 7;
      ip -= bc >> 3; bb = 0; bc = 0;
      const left = src[ip] | (src[ip + 1] << 8);
      ip += 4;
      return { last, type, left };
    }
    if (type === 1) { const [lt, dt] = fixed(); return { last, type, lt, dt }; }
    if (type !== 2) throw new Error("inflate: 不認識的區塊");
    const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4;
    const cl = new Uint8Array(19);
    for (let i = 0; i < hc; i++) cl[CLORD[i]] = bits(3);
    const ct = table(cl, 19);
    const lens = new Uint8Array(hl + hd);
    for (let i = 0; i < hl + hd;) {
      const s = sym(ct);
      if (s < 16) lens[i++] = s;
      else {
        let rep, v = 0;
        if (s === 16) { v = lens[i - 1]; rep = 3 + bits(2); }
        else if (s === 17) rep = 3 + bits(3);
        else rep = 11 + bits(7);
        while (rep--) lens[i++] = v;
      }
    }
    return { last, type, lt: table(lens.subarray(0, hl), hl), dt: table(lens.subarray(hl), hd) };
  };
  const w0 = win ? win.length : 0;
  let out = new Uint8Array(w0 + budget + 1024), op = w0;
  if (w0) out.set(win);
  const room = (n) => { if (op + n > out.length) { const o = new Uint8Array(Math.max(out.length * 2, op + n)); o.set(out.subarray(0, op)); out = o; } };
  let blk = null, hdr = -1, done = false;
  if (pos && pos.hdr >= 0) {  // 上次停在區塊中間：重讀區塊開頭，再跳回去
    seek(pos.hdr); hdr = pos.hdr; blk = header();
    if (blk.type === 0) blk.left = pos.left;
    seek(pos.bit);
  } else seek(pos ? pos.bit : 0);
  for (;;) {
    if (!blk) { hdr = at(); blk = header(); }
    if (blk.type === 0) {
      const n = Math.min(blk.left, budget - (op - w0) > 0 ? budget - (op - w0) : 0);
      room(n);
      out.set(src.subarray(ip, ip + n), op);
      op += n; ip += n; blk.left -= n;
      if (blk.left > 0) break;
    } else {
      let end = false;
      while (op - w0 < budget) {
        const s = sym(blk.lt);
        if (s < 256) { if (op >= out.length) room(1); out[op++] = s; continue; }
        if (s === 256) { end = true; break; }
        const li = s - 257, len = LBASE[li] + bits(LEXT[li]);
        const di = sym(blk.dt), dist = DBASE[di] + bits(DEXT[di]);
        if (dist > op) throw new Error("inflate: 距離超出範圍");
        room(len);
        for (let k = 0; k < len; k++, op++) out[op] = out[op - dist];
      }
      if (!end) break;
    }
    if (blk.last) { done = true; break; }
    blk = null;
    if (op - w0 >= budget) break;
  }
  const np = blk && !done ? { bit: at(), hdr, left: blk.left || 0 } : { bit: at(), hdr: -1, left: 0 };
  return { out: out.slice(w0, op), pos: np, win: out.slice(Math.max(0, op - 32768), op), done };
}

// ZIP（ODS）裡某個檔案的壓縮資料位置
export function zipEntry(buf, name) {
  const u = new Uint8Array(buf), dv = new DataView(buf);
  let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("zip: 找不到目錄");
  let p = dv.getUint32(e + 16, true);
  const n = dv.getUint16(e + 10, true), td = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    if (td.decode(u.subarray(p + 46, p + 46 + nl)) === name) {
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      return { method, start, csize, usize };
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error("zip: 沒有 " + name);
}
