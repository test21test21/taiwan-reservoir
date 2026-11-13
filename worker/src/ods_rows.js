// ODS 的 content.xml 一段一段讀：找出「分頁開始」和「完整的一列」，和 fetch_flights.py read_ods() 取值方式相同。
// 輸出 items：字串＝新分頁的名稱，陣列＝一列的儲存格文字；rest＝還沒讀完的尾巴（下次接上）。
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unent = (s) => s.indexOf("&") < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
const attr = (a, name) => { const m = a.match(new RegExp("(?:^|\\s)" + name + '\\s*=\\s*"([^"]*)"')); return m ? unent(m[1]) : null; };
// Python str.strip() 的空白
const strip = (s) => s.replace(/^[\s\u001c-\u001f\u0085]+|[\s\u001c-\u001f\u0085]+$/g, "");

const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:[^>"]|"[^"]*")*?)(\/?)>|([^<]+)/g;
function cells(inner) {
  const row = [];
  let depth = 0, cur = null;
  TAG.lastIndex = 0;
  for (let m; (m = TAG.exec(inner));) {
    if (m[5] !== undefined) { if (cur && depth > 0) cur.text += m[5]; continue; }
    const close = m[1] === "/", name = m[2], self = m[4] === "/";
    if (close) {
      depth--;
      if (depth === 0 && cur) { push(row, cur); cur = null; }
      continue;
    }
    if (depth === 0) {
      if (name === "table:table-cell" || name === "table:covered-table-cell") {
        cur = { a: m[3], text: "" };
        if (self) { push(row, cur); cur = null; continue; }
      } else cur = null;
    }
    if (!self) depth++;
  }
  while (row.length && row[row.length - 1] === "") row.pop();
  return row;
}
function push(row, c) {
  const n = parseInt(attr(c.a, "table:number-columns-repeated") || "1", 10);
  const v = strip(attr(c.a, "office:value") || unent(c.text));
  for (let i = 0; i < Math.min(n, 80); i++) row.push(v);
}

const EV = /<table:table\s((?:[^>"]|"[^"]*")*)>|<table:table-row\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/g;
export function scan(text) {
  const items = [];
  let end = 0;
  EV.lastIndex = 0;
  for (let m; (m = EV.exec(text));) {
    if (m[1] !== undefined) {
      if (m[1].endsWith("/")) continue;  // 空分頁
      items.push(attr(m[1], "table:name") || "");
    } else items.push(m[3] === undefined ? [] : cells(m[3]));
    end = EV.lastIndex;
  }
  return { items, rest: text.slice(end) };  // 還沒結束的列（或分頁開頭）留到下次
}
