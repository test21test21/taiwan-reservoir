// 旅客那一節的英日韓名稱（2026-12-12 翻譯審查報告，Shane「1 1」：全站一起改）。
// 選單在每一頁的靜態頁殼裡（三種語言約 300 頁），與其每頁重傳，送出網頁時把選單那一項和旅客頁上方的頁名換掉。
// 首頁和旅客頁的頁殼也已經改好，這裡再換一次結果一樣。中文不動。
export const TOUR_NAME = { en: "Taiwan Travel", jp: "台湾の出入国", kr: "대만 입출국 통계" };

export function navTag(request, res) {
  if (request.method !== "GET" || res.status !== 200) return res;
  if (!(res.headers.get("content-type") || "").includes("text/html")) return res;
  const path = new URL(request.url).pathname;
  const m = path.match(/^\/(en|jp|kr)\//);
  if (!m) return res;
  const name = TOUR_NAME[m[1]];
  const rw = new HTMLRewriter().on(`.sitemenu a[href="/${m[1]}/tourism/"]`, { element(e) { e.setInnerContent(name); } });
  if (path === `/${m[1]}/tourism/`) rw.on(".sitesection", { element(e) { e.setInnerContent(name); } });
  return rw.transform(res);
}
