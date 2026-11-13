#!/usr/bin/env python3
"""把 Python 網站程式裡的固定文字、顏色、翻譯表匯出成 worker/src/consts.json，Worker 直接用，不用手抄。"""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_power as bp, build_births as bb, i18n_ja, i18n_ko, i18n_en, theme  # noqa: E402

out = {
    "bb": {k: getattr(bb, k) for k in ("W", "H", "L", "R", "T", "B", "MON", "PREFIX", "COUNTIES", "JS", "ISLANDS", "REGIONS", "REGIONS_EN", "REGIONS_KO")},
    "power": {k: getattr(bp, k) for k in ("FUELS", "RENEW", "FUELS_KO", "LIGHTS", "LIGHTS_KO", "PLANTS_EN", "PLANTS_KO", "JA_TXT", "KO_TXT", "CSS", "JS", "WEEK", "WEEK_JA", "WEEK_KO", "WEEK_EN")},
    "ja": {"FOOT": i18n_ja.FOOT, "COUNTIES": i18n_ja.COUNTIES},
    "ko": {"FOOT": i18n_ko.FOOT, "COUNTIES": i18n_ko.COUNTIES, "ISLAND_SHORT": i18n_ko.ISLAND_SHORT},
    "en": {"COUNTIES": i18n_en.COUNTIES},
}
def conv(o):
    if isinstance(o, (set, frozenset)): return sorted(o)
    raise TypeError(type(o))
(ROOT / "worker/src/consts.json").write_text(json.dumps(out, ensure_ascii=False, default=conv), encoding="utf-8")
print("ok", (ROOT / "worker/src/consts.json").stat().st_size)

# 各水庫小頁（build_pages.reservoir_page）用的表
import build_pages as bpg  # noqa: E402
res = {k: getattr(bpg, k) for k in ("ISLAND_COUNTY", "TANK", "LIGHTS", "INFO_FIELDS", "CHART_MIN_DAYS", "FOOT", "MON")}
for name, m in (("en", i18n_en), ("ja", i18n_ja), ("ko", i18n_ko)):
    res[name] = {k: getattr(m, k) for k in ("RESERVOIRS", "REGIONS", "COUNTIES", "LIGHTS", "DAM_TYPES", "PURPOSES")}
(ROOT / "worker/src/consts_res.json").write_text(json.dumps(res, ensure_ascii=False, default=conv), encoding="utf-8")
print("ok", (ROOT / "worker/src/consts_res.json").stat().st_size)
