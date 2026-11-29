// 出生死亡頁（scripts/build_births.py 的 page_body、map_box、picker、page_data…）的 JS 版，輸出和 Python 逐字相同。
// 瀏覽器端用：讀 R2 的 data/births/monthly.csv，重畫 .wrap 和 bd-data。
import { bb, ja, ko, en } from "./consts.json";
const C = { bb, ja, ko, en };
import { fmt, esc as e, pyround, splitCSV } from "./py.js";
import { S, setLang, n, pct, ymLabel, signed, short, xlabels, box, linesChart, W, H, L, T, B } from "./charts.js";

export { setLang };
const { MON, PREFIX, COUNTIES, ISLANDS, REGIONS, REGIONS_EN, REGIONS_KO } = C.bb;
const SLUG = Object.fromEntries(COUNTIES);
const SITE = "https://taiwandata.info";
const tr = (zh, en, ja, ko) => (S.EN ? en : S.JA ? ja : S.KO ? ko : zh);
const f1 = (x) => fmt(x, ".1f");

function cname(c) {
  if (S.JA) return c === "全台" ? "台湾全体" : C.ja.COUNTIES[c] ?? c;
  if (S.KO) return c === "全台" ? "대만 전체" : C.ko.COUNTIES[c] ?? c;
  if (!S.EN) return c;
  return c === "全台" ? "All Taiwan" : c === "連江縣" ? "Matsu" : C.en.COUNTIES[c] ?? c;
}
const births = (a) => a[0] + a[1];
const deaths = (a) => a[2] + a[3];
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ym = (y, m) => `${y}-${String(m).padStart(2, "0")}`;

// 回傳 { data: {縣市: {月份: [出生男, 出生女, 死亡男, 死亡女]}}（含 "全台"）, pop: {縣市: {月份: 人口}} }
export function load(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((x) => x);
  const head = splitCSV(lines[0]);
  const ix = (k) => head.indexOf(k);
  const iM = ix("month"), iC = ix("county"), iP = ix("population");
  const iv = ["births_m", "births_f", "deaths_m", "deaths_f"].map(ix);
  const data = {}, pop = {};
  for (let li = 1; li < lines.length; li++) {
    const r = splitCSV(lines[li]);
    const c = r[iC].replace(/台/g, "臺"), mo = r[iM];
    const v = iv.map((i) => parseInt(r[i], 10));
    for (const key of [c, "全台"]) {
      const dd = (data[key] ||= {});
      const a = (dd[mo] ||= [0, 0, 0, 0]);
      for (let i = 0; i < 4; i++) a[i] += v[i];
    }
    if (iP >= 0 && r[iP]) (pop[c] ||= {})[mo] = parseInt(r[iP], 10);
  }
  return { data, pop };
}

function rightScale(neg, pos, nint) {
  for (let ex = 0; ex < 8; ex++) {
    for (const m of [1, 2, 2.5, 5]) {
      const st = m * 10 ** ex;
      if (nint * st >= 10000 && st % 1000) continue;
      const up = pos ? Math.ceil(pos / st) : 0, down = neg ? Math.ceil(neg / st) : 0;
      if (up + down <= nint) return [st, nint - down];
    }
  }
  return [Math.max(neg, pos, 1), 0];
}

function niceScale5(lo, hi) {
  // nice_scale(0, hi, ticks=5, zero=True)
  lo = 0;
  const span = (hi - lo) || hi || 1;
  const raw = span / 5;
  const mag = 10 ** (String(Math.trunc(raw)).length - 1);
  let step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((v) => v >= raw);
  if (Math.max(Math.abs(lo), Math.abs(hi)) >= 10000) step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((s) => s * 1000).find((v) => v >= step);
  lo = Math.floor(lo / step) * step;
  hi = -Math.floor(-hi / step) * step;
  if (hi === lo) hi = lo + step;
  return [lo, hi, step];
}

function bdChart(months, b, d, labels, tips) {
  const ni = b.map((x, i) => x - d[i]);
  const [lo, hi, step] = niceScale5(0, Math.max(...b, ...d));
  const nint = Math.max(1, pyround((hi - lo) / step));
  const [st2, j] = rightScale(-Math.min(...ni, 0), Math.max(...ni, 0), nint);
  const hi2 = j * st2, lo2 = hi2 - nint * st2;
  const k = Math.max(1, months.length - 1);
  const PR = W - 50;
  const X = (i) => L + 6 + (PR - L - 12) * i / k;
  const Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  const Y2 = (v) => T + (H - T - B) * (hi2 - v) / (hi2 - lo2);
  const wan = hi >= 10000, wan2 = Math.max(Math.abs(lo2), Math.abs(hi2)) >= 10000;
  let svg = "";
  for (let i = 0; i <= nint; i++) {
    const g = lo + i * step, g2 = lo2 + i * st2, y = Y(g);
    svg += `<line x1="${L}" x2="${PR}" y1="${f1(y)}" y2="${f1(y)}" class="${g2 === 0 ? "z" : "g"}"/>`
      + `<text x="${L - 5}" y="${f1(y + 4)}" text-anchor="end">${short(g, wan)}</text>`
      + `<text x="${PR + 5}" y="${f1(y + 4)}" class="rax">${signed(g2, wan2)}</text>`;
  }
  const slot = k ? X(1) - X(0) : PR - L;
  const bw = Math.max(2, slot * 0.66);
  svg += ni.map((v, i) => `<rect x="${f1(X(i) - bw / 2)}" y="${f1(Math.min(Y2(0), Y2(v)))}" width="${f1(bw)}" height="${f1(Math.abs(Y2(v) - Y2(0)))}" class="bar ni"/>`).join("");
  for (const [cls, ser] of [["b", b], ["d", d]]) {
    svg += `<path d="${ser.map((v, i) => `${i === 0 ? "M" : "L"}${f1(X(i))},${f1(Y(v))}`).join(" ")}" class="line ${cls}"/>`;
    svg += `<circle cx="${f1(X(k))}" cy="${f1(Y(ser[ser.length - 1]))}" r="4" class="dot ${cls}"/>`;
  }
  svg += xlabels(X, labels);
  svg += tips.map((t, i) => `<rect x="${f1(X(i) - slot / 2)}" y="${T}" width="${f1(slot)}" height="${H - T - B}" class="hit" tabindex="0" data-tip="${e(t)}"/>`).join("");
  return svg;
}

function pageBody(name, d) {
  const months = Object.keys(d).sort();
  const last = months[months.length - 1];
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const get = (mm) => d[mm] || [0, 0, 0, 0];
  const a = get(last), la = d[ym(y - 1, m)] || null;
  const ytd = (yy) => {
    const rows = [];
    for (let i = 1; i <= m; i++) if (has(d, ym(yy, i))) rows.push(d[ym(yy, i)]);
    return rows.length ? [0, 1, 2, 3].map((j) => rows.reduce((s, r) => s + r[j], 0)) : null;
  };
  function duo(a, la, cmp, cmpNi) {
    const one = (key, cls, v, before, sex) => {
      const yoy = `<div class="yoy"${before ? "" : " hidden"}>${tr("比", "", "", "")}${cmp} <b class="j-yoy">${pct(v, before)}</b></div>`;
      return `<div class="j-${cls}"><div class="k"><i style="background:var(--${cls})"></i>${key}</div>`
        + `<div class="v"><span class="j-v">${n(v)}</span><small>${tr("人", "", "人", "명")}</small></div>`
        + `<div class="sex"><span><i style="background:var(--male)"></i>${tr("男", "Male", "男", "남")} <span class="j-m">${n(sex[0])}</span></span>`
        + `<span><i style="background:var(--female)"></i>${tr("女", "Female", "女", "여")} <span class="j-f">${n(sex[1])}</span></span></div>${yoy}</div>`;
    };
    const v = births(a) - deaths(a), pv = la ? births(la) - deaths(la) : null;
    const ni = `<div class="j-ni"><div class="k"><i style="background:var(--ni)"></i>${tr("自然增減", "Natural change", "自然増減", "자연 증감")}</div>`
      + `<div class="v"><span class="j-v">${signed(v)}</span><small>${tr("人", "", "人", "명")}</small></div>`
      + `<div class="sex">${tr("出生減死亡", "Births − deaths", "出生－死亡", "출생−사망")}</div>`
      + `<div class="yoy"${pv !== null ? "" : " hidden"}>${cmpNi} <b class="j-yoy">${pv !== null ? signed(pv) : ""}</b></div></div>`;
    return `<div class="duo">${one(tr("出生", "Births", "出生", "출생"), "birth", births(a), la && births(la), a.slice(0, 2))}`
      + `${one(tr("死亡", "Deaths", "死亡", "사망"), "death", deaths(a), la && deaths(la), a.slice(2, 4))}${ni}</div>`;
  }
  const where = name === "全台" ? "" : cname(name) + (S.JA ? "の" : " ");
  const pick = months.slice(-36).reverse();
  const opts = pick.map((mm) => `<option value="${mm}"${mm === last ? " selected" : ""}>${ymLabel(mm)}</option>`).join("");
  const hero = duo(a, la, tr("去年同月", "YoY", "前年同月比", "전년 동월 대비"), tr("去年同月", "Same month last year", "前年同月", "전년 동월"));
  const top = [`<section class="box" id="mbox"><h2 class="mhead"><select id="mpick" aria-label="${tr("選月份", "Choose month", "月を選択", "월 선택")}">${opts}</select></h2>${hero}</section>`];
  const cy = ytd(y), ly = ytd(y - 1);
  if (m > 1 && cy) {
    top.push(`<section class="box"><h2>${tr("今年累計", `${y} YTD (Jan–${MON[m - 1]})`, `${y}年1～${m}月の累計`, `${y}년 1~${m}월 누계`)}</h2>`
      + `${duo(cy, ly, tr("去年同期", "YoY", "前年同期比", "전년 동기 대비"), tr("去年同期", "Same period last year", "前年同期", "전년 동기"))}</section>`);
  }
  const hoverTip = tr("滑過或點圖看每月數字", "Hover or tap the chart to see each month", "グラフにカーソルを合わせるかタップすると、各月の数値を表示", "그래프에 마우스를 올리거나 탭하면 월별 수치를 볼 수 있습니다");
  function yoyChart(title, fn, cls, word, fm = n, lead = "", zero = false) {
    const yrs = [y, y - 1, y - 2].filter((yy) => [...Array(12)].some((_, i) => has(d, ym(yy, i + 1))));
    const Y0 = { b: "birth-ln", d: "death", g: "ni" };
    const cs = ["y0", "y1", "y2"];
    const series = yrs.map((yy, ix) => [cs[ix], [...Array(12)].map((_, i) => (has(d, ym(yy, i + 1)) ? fn(d[ym(yy, i + 1)]) : null))]);
    const legend = '<p class="legend">' + yrs.map((yy, ix) => `<span class="k ${cs[ix]}"></span>${yy}${tr(" 年", "", "年", "년")}`).join("") + "</p>";
    const tips = [];
    for (let i = 1; i <= 12; i++) {
      const parts = yrs.filter((yy) => has(d, ym(yy, i))).map((yy) => `${yy}${tr(" 年 ", ": ", "年 ", "년: ")}${fm(fn(d[ym(yy, i)]))}`);
      tips.push(tr(`${i} 月${word}：`, `${MON[i - 1]} ${word}: `, `${i}月の${word}：`, `${i}월 ${word}: `) + parts.join(tr("、", ", ", "、", ", ")));
    }
    const labels = [...Array(12)].map((_, j) => { const i = j + 1; return [i - 1, tr(`${i}月`, MON[i - 1], `${i}月`, `${i}월`), tr(String(i), MON[i - 1][0], String(i), String(i))]; });
    return box(title, (lead ? `<p class="lead">${lead}</p>` : "") + legend, linesChart(12, series.slice().reverse(), labels, tips, false, null, zero),
      tr(`${where}${title}折線圖`, `${where}${title}`, `${where}${title}の折れ線グラフ`, `${where}${title} 꺾은선 그래프`), hoverTip)
      .replace('<section class="box">', `<section class="box" style="--y0:var(--${Y0[cls]})">`);  // 今年那條線用這張圖的顏色，去年、前年灰
  }
  const out = [];
  const recent = months.slice(-12);
  const bs = recent.map((mm) => births(get(mm))), ds = recent.map((mm) => deaths(get(mm)));
  const nis = bs.map((x, i) => x - ds[i]);
  const tips = recent.map((mm, i) => {
    const x = bs[i], z = ds[i];
    return tr(`${ymLabel(mm)}：出生 ${n(x)}、死亡 ${n(z)}、自然增減 ${signed(x - z)}`,
      `${ymLabel(mm)}: ${n(x)} births, ${n(z)} deaths, natural change ${signed(x - z)}`,
      `${ymLabel(mm)}：出生 ${n(x)}、死亡 ${n(z)}、自然増減 ${signed(x - z)}`,
      `${ymLabel(mm)}: 출생 ${n(x)}, 사망 ${n(z)}, 자연 증감 ${signed(x - z)}`);
  });
  const ticks = recent.map((mm, i) => {
    const mo = parseInt(mm.slice(5), 10);
    return [i, tr(`${mo}月`, MON[mo - 1], `${mo}月`, `${mo}월`), tr(String(mo), MON[mo - 1][0], String(mo), String(mo))];
  });
  const svg = bdChart(recent, bs, ds, ticks, tips);
  const gap = nis[nis.length - 1], negs = nis.filter((v) => v < 0).length, K = nis.length;
  const lastL = ymLabel(last);
  const first = gap < 0
    ? tr(`${lastL}死亡比出生多 <b>${n(-gap)}</b> 人`, `In ${lastL}, deaths exceeded births by <b>${n(-gap)}</b>`, `${lastL}は死亡が出生を <b>${n(-gap)}</b>人上回りました`, `${lastL}에는 사망이 출생보다 <b>${n(-gap)}</b>명 많았습니다`)
    : gap > 0
      ? tr(`${lastL}出生比死亡多 <b>${n(gap)}</b> 人`, `In ${lastL}, births exceeded deaths by <b>${n(gap)}</b>`, `${lastL}は出生が死亡を <b>${n(gap)}</b>人上回りました`, `${lastL}에는 출생이 사망보다 <b>${n(gap)}</b>명 많았습니다`)
      : tr(`${lastL}出生和死亡一樣多`, `In ${lastL}, births and deaths were equal`, `${lastL}は出生と死亡が同数でした`, `${lastL}에는 출생과 사망이 같았습니다`);
  const rest = negs === K
    ? tr(`，最近 ${K} 個月每個月都是死亡比較多。`, `; deaths have outnumbered births in every one of the last ${K} months.`, `。直近${K}か月はすべての月で死亡が出生を上回っています。`, `. 최근 ${K}개월 동안 매달 사망이 출생보다 많았습니다.`)
    : tr(`，最近 ${K} 個月有 ${negs} 個月死亡比出生多。`, `; deaths outnumbered births in ${negs} of the last ${K} months.`, `。直近${K}か月のうち${negs}か月で死亡が出生を上回りました。`, `. 최근 ${K}개월 중 ${negs}개월은 사망이 출생보다 많았습니다.`);
  const R = recent.length;
  out.push(box(
    tr(`出生與死亡：最近 ${R} 個月`, `Births and deaths: last ${R} months`, `出生と死亡：直近${R}か月`, `출생과 사망: 최근 ${R}개월`),
    `<p class="lead">${first}${rest}</p>`
    + `<p class="legend"><span class="li"><span class="k b"></span>${tr("出生", "Births", "出生", "출생")}</span><span class="li"><span class="k d"></span>${tr("死亡", "Deaths", "死亡", "사망")}</span>`
    + `<span class="li"><i class="sq" style="background:var(--ni)"></i>${tr("自然增減（出生減死亡，右軸）", "Natural change (births − deaths, right axis)", "自然増減（出生－死亡、右軸）", "자연 증감(출생−사망, 오른쪽 축)")}</span></p>`,
    svg,
    tr(`${where}最近 ${R} 個月每月出生、死亡人數折線圖，以及自然增減長條圖`, `${where}monthly births and deaths, last ${R} months, with natural change as bars`, `${where}直近${R}か月の月別出生数・死亡数の折れ線グラフと自然増減の棒グラフ`, `${where}최근 ${R}개월 월별 출생·사망 꺾은선 그래프와 자연 증감 막대그래프`),
    hoverTip));
  if (cy) {
    const g1 = births(cy) - deaths(cy);
    const g0 = ly ? births(ly) - deaths(ly) : null;
    const span = tr(m > 1 ? `${y} 年 1～${m} 月` : `${y} 年 1 月`, m > 1 ? `Jan–${MON[m - 1]} ${y}` : `Jan ${y}`,
      m > 1 ? `${y}年1～${m}月` : `${y}年1月`, m > 1 ? `${y}년 1~${m}월` : `${y}년 1월`);
    const gp = (v) => (v < 0
      ? tr(`死亡比出生多 <b>${n(-v)}</b> 人`, `deaths exceeded births by <b>${n(-v)}</b>`, `死亡が出生を <b>${n(-v)}</b>人上回り`, `사망이 출생보다 <b>${n(-v)}</b>명 많았고`)
      : v > 0
        ? tr(`出生比死亡多 <b>${n(v)}</b> 人`, `births exceeded deaths by <b>${n(v)}</b>`, `出生が死亡を <b>${n(v)}</b>人上回り`, `출생이 사망보다 <b>${n(v)}</b>명 많았고`)
        : tr("出生和死亡一樣多", "births and deaths were equal", "出生と死亡が同数とな", "출생과 사망이 같았고"));
    let lead;
    if (S.EN) lead = `${span}: ${gp(g1)}` + (g0 !== null ? ` (same period last year: ${gp(g0)}).` : ".");
    else if (S.JA) lead = `${span}は${gp(g1)}` + (g0 !== null ? `ました（前年同期は${gp(g0)}ました）。` : "ました。");
    else if (S.KO) lead = `${span}에는 ${gp(g1)}` + (g0 !== null ? `, 전년 동기에는 ${gp(g0).slice(0, -1)}습니다.` : "");
    else lead = `${span}${gp(g1)}` + (g0 !== null ? `；去年同期${gp(g0)}。` : "。");
    lead = lead.replaceAll("많았고습니다", "많았습니다");
    if (S.KO && g0 === null) lead = lead.endsWith("고") ? lead.slice(0, -1) + "습니다." : lead;
    out.push(yoyChart(tr("每月自然增減：跟前兩年比", "Monthly natural change vs the past two years", "月別自然増減：過去2年との比較", "월별 자연 증감: 최근 2년과 비교"),
      (r) => births(r) - deaths(r), "g", tr("自然增減", "natural change", "自然増減", "자연 증감"), signed, lead, true));
  }
  out.push(yoyChart(tr("每月出生：跟前兩年比", "Monthly births vs the past two years", "月別出生数：過去2年との比較", "월별 출생아 수: 최근 2년과 비교"), births, "b", tr("出生", "births", "出生数", "출생아 수")));
  out.push(yoyChart(tr("每月死亡：跟前兩年比", "Monthly deaths vs the past two years", "月別死亡数：過去2年との比較", "월별 사망자 수: 최근 2년과 비교"), deaths, "d", tr("死亡", "deaths", "死亡数", "사망자 수")));
  return { top, out, last, a, cy };
}

function countyTable(data, last, current, prefix) {
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const rows = COUNTIES.map(([c, slug]) => {
    const dd = data[c] || {};
    const t = [0, 1, 2, 3].map((j) => { let s = 0; for (let i = 1; i <= m; i++) if (has(dd, ym(y, i))) s += dd[ym(y, i)][j]; return s; });
    return [c, slug, births(t), deaths(t)];
  });
  const span = m > 1 ? tr(`${y} 年 1～${m} 月`, `Jan–${MON[m - 1]} ${y}`, `${y}年1～${m}月`, `${y}년 1~${m}월`) : ymLabel(last);
  const body = rows.slice().sort((p, q) => q[2] - p[2]).map(([c, slug, b, dd]) =>
    `<tr${c === current ? ' class="me"' : ""}><td><a href="${prefix}${slug}/">${e(cname(c))}</a></td><td class="n">${n(b)}</td><td class="n">${n(dd)}</td>`
    + `<td class="n${b < dd ? " neg" : ""}">${b >= dd ? "+" : "−"}${n(Math.abs(b - dd))}</td></tr>`).join("");
  return `<p class="note">${tr(`${span}累計，依出生人數排序。`, `${span} total, sorted by births.`, `${span}の累計、出生数の多い順。`, `${span} 누계, 출생아 수가 많은 순.`)}</p><table class="tw">`
    + `<tr><th>${tr("縣市", "County", "県・市", "시·현")}</th><th class="n">${tr("出生", "Births", "出生", "출생")}</th><th class="n">${tr("死亡", "Deaths", "死亡", "사망")}</th>`
    + `<th class="n">${tr("出生減死亡", "Births − deaths", "出生－死亡", "출생−사망")}</th></tr>${body}</table>`;
}

function mapBox(shapes, data, last, current, prefix) {
  const paths = Object.entries(shapes.counties).filter(([c]) => has(SLUG, c)).map(([c, d]) =>
    `<path d="${d}" data-c="${c}" data-n="${cname(c)}" data-u="${prefix}${SLUG[c]}/" tabindex="0"${c === current ? ' class="me"' : ""}/>`).join("");
  const isl = ISLANDS.map(([c, yy]) =>
    `<rect x="24" y="${yy}" width="170" height="90" rx="12" class="isl${c === current ? " me" : ""}" data-c="${c}" `
    + `data-n="${cname(c)}" data-u="${prefix}${SLUG[c]}/" tabindex="0"/><text x="109" y="${yy + 53}" text-anchor="middle">${tr(c.slice(0, 2), cname(c), c.slice(0, 2), C.ko.ISLAND_SHORT[c])}</text>`).join("");
  const seg = `<div class="seg" role="group" aria-label="${tr("地圖顯示", "Map shows", "地図の表示", "지도 표시")}">`
    + `<button type="button" data-k="b" aria-pressed="true">${tr("出生率", "Birth rate", "出生率", "출생률")}</button>`
    + `<button type="button" data-k="d" aria-pressed="false">${tr("死亡率", "Death rate", "死亡率", "사망률")}</button>`
    + `<button type="button" data-k="g" aria-pressed="false">${tr("自然增加率", "Natural increase", "自然増加率", "자연증가율")}</button></div>`;
  return `<section class="box mapbox"><h2>${tr("各縣市地圖（", "By county (", "県・市別の地図（", "시·현별 지도(")}<span class="j-mapmonth">${ymLabel(last)}</span>${tr("）", ")", "）", ")")}</h2>${seg}`
    + `<p class="tip" id="maptip">${tr("滑過或點縣市看數字，再點一次進入該縣市", "Hover or tap a county for its numbers; tap again to open it", "県・市にカーソルを合わせるかタップすると数値を表示、もう一度タップでその県・市のページへ", "시·현에 마우스를 올리거나 탭하면 수치가 나오고, 한 번 더 탭하면 해당 시·현 페이지로 이동합니다")}</p>`
    + `<svg class="tmap" viewBox="0 0 ${shapes.width} ${shapes.height}" role="img" aria-label="${tr("各縣市出生、死亡人數地圖", "Map of births and deaths by county", "県・市別の出生数・死亡数の地図", "시·현별 출생·사망 지도")}">`
    + `${paths}${isl}</svg><div class="mleg" id="mapleg"></div>`
    + `<details><summary>${tr("看各縣市數字", "Numbers by county", "県・市別の数値を見る", "시·현별 수치 보기")}</summary>${countyTable(data, last, current, prefix)}</details></section>`;
}

function picker(current, prefix) {
  const a = (c, url) => `<a href="${url}"${c === current ? ' class="on" aria-current="page"' : ""}>${cname(c)}</a>`;
  const groups = `<div class="g">${a("全台", prefix || "./")}</div>` + REGIONS.map(([r, cs]) =>
    `<h4>${tr(r, REGIONS_EN[r], r, REGIONS_KO[r])}</h4><div class="g">` + cs.map((c) => a(c, `${prefix}${SLUG[c]}/`)).join("") + "</div>").join("");
  return `<div class="pick"><button type="button" id="pickbtn" aria-expanded="false" aria-controls="pickpanel">`
    + `${cname(current)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><small>${tr("換縣市", "Change county", "県・市を変更", "시·현 변경")}</small></button>`
    + `<nav class="pickpanel" id="pickpanel" aria-label="${tr("選縣市", "Choose county", "県・市を選択", "시·현 선택")}" hidden>${groups}</nav></div>`;
}

export function pageData(data, pop, name) {
  const months = Object.keys(data["全台"]).sort().slice(-48);
  const pack = (dd) => months.map((mm) => (dd[mm] === undefined ? null : dd[mm]));
  const c = {}, p = {};
  for (const [k] of COUNTIES) c[k] = pack(data[k] || {});
  for (const [k] of COUNTIES) p[k] = months.map((mm) => (pop[k] && pop[k][mm] !== undefined ? pop[k][mm] : null));
  return JSON.stringify({ m: months, t: pack(data[name]), c, p });
}

// 回傳 { title, desc, url, wrap（<div class="wrap">…</div>）, json（bd-data） }
export function page(shapes, data, pop, name, slug) {
  const { top, out: blocks, last, a, cy } = pageBody(name, data[name]);
  const y = parseInt(last.slice(0, 4), 10), m = parseInt(last.slice(5), 10);
  const path = `births/${slug ? slug + "/" : ""}`;
  const url = `${SITE}/${PREFIX[S.LANG]}${path}`;
  const L_ = ymLabel(last);
  let title, desc, foot, where;
  if (S.EN) {
    where = name === "全台" ? "Taiwan" : `${cname(name)}, Taiwan`;
    title = `${where} Births and Deaths, ${L_}: ${n(births(a))} Births, ${n(deaths(a))} Deaths | Taiwan Vital Statistics`;
    desc = `Taiwan vital statistics from the Ministry of the Interior: ${where} recorded ${n(births(a))} births and ${n(deaths(a))} deaths `
      + `in ${L_}.` + (cy ? ` Jan–${MON[m - 1]} ${y}: ${n(births(cy))} births, ${n(deaths(cy))} deaths.` : "")
      + " Natural change (births minus deaths), comparison with the past two years, and a county map.";
    foot = "<div>Source: Department of Household Registration, Ministry of the Interior, open data (monthly births and deaths "
      + "by village, added up here by county and for all of Taiwan). Figures are by month of registration, not the month "
      + "of birth or death. Checked daily; usually published early in the following month.</div>\n"
      + "    <div>An independent site, not affiliated with the government. All figures come from government open data.</div>";
  } else if (S.JA) {
    where = name === "全台" ? "台湾" : `台湾・${cname(name)}`;
    title = `${where}の出生数・死亡数：${L_}は出生 ${n(births(a))}人、死亡 ${n(deaths(a))}人｜台湾の人口動態統計`;
    desc = `内政部戸政司の最新統計：${L_}の${where}の出生数は ${n(births(a))}人、死亡数は ${n(deaths(a))}人。`
      + (cy ? `${y}年1～${m}月の累計は出生 ${n(births(cy))}人、死亡 ${n(deaths(cy))}人。` : "")
      + "自然増減（出生－死亡）、過去2年との比較、県・市別の地図。";
    foot = "<div>出典：内政部戸政司オープンデータ「動態資料統計表」（村里別の毎月の出生数・死亡数を、本サイトで県・市別と台湾全体に集計）。"
      + "数値は戸籍登録の月によるもので、実際に出生・死亡した月ではありません。毎日確認しており、通常は翌月上旬に前月分が発表されます。</div>\n"
      + `    <div>${C.ja.FOOT}</div>`;
  } else if (S.KO) {
    where = name === "全台" ? "대만" : `대만 ${cname(name)}`;
    title = `${where} 출생·사망자 수: ${L_} 출생 ${n(births(a))}명, 사망 ${n(deaths(a))}명 | 대만 인구 동태 통계`;
    desc = `내정부 호정사 최신 통계: ${L_} ${where}의 출생아 수는 ${n(births(a))}명, 사망자 수는 ${n(deaths(a))}명.`
      + (cy ? ` ${y}년 1~${m}월 누계는 출생 ${n(births(cy))}명, 사망 ${n(deaths(cy))}명.` : "")
      + " 자연 증감(출생−사망), 최근 2년과의 비교, 시·현별 지도.";
    foot = "<div>출처: 내정부 호정사 공공데이터 「동태자료통계표」(촌리별 월간 출생·사망자 수를 이 사이트에서 시·현별과 대만 전체로 합산). "
      + "수치는 호적 등록 월 기준이며 실제 출생·사망 월이 아닙니다. 매일 확인하며, 보통 다음 달 초에 전월분이 발표됩니다.</div>\n"
      + `    <div>${C.ko.FOOT}</div>`;
  } else {
    where = name === "全台" ? "台灣" : name;
    title = `${where}出生與死亡人數：${L_}出生 ${n(births(a))} 人、死亡 ${n(deaths(a))} 人｜Taiwan Data 台灣數據`;
    desc = `內政部戶政司最新統計：${L_}${name === "全台" ? "全台" : name}出生 ${n(births(a))} 人、`
      + `死亡 ${n(deaths(a))} 人。` + (cy ? `${y} 年 1～${m} 月累計出生 ${n(births(cy))} 人、死亡 ${n(deaths(cy))} 人。` : "")
      + "自然增減（出生減死亡）、跟前兩年比較、各縣市地圖。";
    foot = "<div>資料來源：內政部戶政司開放資料「動態資料統計表」（各村里每月出生、死亡數，本站加總成縣市與全台）。"
      + "數字依戶籍登記月份計算，不是實際出生或死亡的月份；每天檢查一次，通常每月上旬公布上個月。</div>\n"
      + "    <div>本站為個人經營，非政府網站；所有數據皆來自政府開放資料。</div>";
  }
  const prefix = slug ? "../" : "";
  const extra = mapBox(shapes, data, last, name, prefix);
  const wrap = `<div class="wrap">
  ${picker(name, prefix)}
  <div class="top">${top.join("")}</div>
  <div class="grid">${extra}${blocks.join("")}</div>
  <footer>
    ${foot}
  </footer>
</div>`;
  return { title, desc, url, wrap, json: pageData(data, pop, name) };
}

export const SLUGS = SLUG;
export const JS = C.bb.JS;
