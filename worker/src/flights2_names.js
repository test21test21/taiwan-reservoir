// 航班頁（2026-12 新版）：航點、航空公司、台灣機場的各語言名稱（伺服器用；嵌進網頁，瀏覽器換月份時也用得到）
import { en, ja, ko } from "./consts_fl.json";

export function names(lang) {
  const ap = {};
  for (const [c, [zh, e]] of Object.entries(en.AIRPORTS)) ap[c] = lang === "en" ? e : lang === "ja" ? ja.AIRPORTS[c] || zh : lang === "ko" ? ko.AIRPORTS[c] || zh : zh;
  const T = lang === "en" ? en : lang === "ja" ? ja : lang === "ko" ? ko : null;
  return { d: T ? { ...T.DESTS } : {}, a: T ? { ...T.AIRLINES } : {}, ap };
}
