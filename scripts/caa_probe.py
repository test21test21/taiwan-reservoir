# 暫時用：看民航局年度檔（2024、2025 每月載客率）和各類別清單（只印出來，不存任何東西）
import io, re, ssl, urllib.request, zipfile, html
CAA = "https://www.caa.gov.tw/FileAtt.ashx?lang=1&id={}"
ctx = ssl.create_default_context()
def get(u, n=2):
    err = None
    for i in range(n):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"user-agent": "taiwandata.info"}), timeout=60, context=ctx) as r:
                return r.status, r.headers.get("content-type"), r.headers.get("content-disposition"), r.read()
        except Exception as e:
            err = e
    return None, None, None, str(err).encode()
def rows_of(x, name):
    m = re.search(r'<table:table table:name="%s".*?</table:table>' % re.escape(name), x, re.S)
    if not m: return []
    out = []
    for r in re.findall(r'<table:table-row[^>]*>(.*?)</table:table-row>', m.group(0), re.S):
        cells = []
        for attrs, body in re.findall(r'<table:table-cell([^>]*?)(?:/>|>(.*?)</table:table-cell>)', r, re.S):
            rep = re.search(r'number-columns-repeated="(\d+)"', attrs)
            cells += [html.unescape(re.sub(r'<[^>]+>', '', body or '')).strip()] * min(int(rep.group(1)) if rep else 1, 3)
        out.append(cells)
    return out
for i in [39674, 39675, 36782, 36783, 39671, 39672]:
    s, ct, cd, b = get(CAA.format(i))
    print("FILE", i, s, ct, (cd or "")[:120], len(b), b[:4])
    if b[:2] == b"PK":
        try:
            x = zipfile.ZipFile(io.BytesIO(b)).read("content.xml").decode()
        except Exception as e:
            print("  not ods", e); continue
        names = re.findall(r'<table:table table:name="([^"]+)"', x)
        print("  sheets", names)
        for nm in names:
            rs = rows_of(x, nm)
            title = [c for r in rs[:8] for c in r if c][:4]
            print("  ==", nm, title)
            blk = -1
            for r in rs:
                a = (r[0] if r else "") or ""
                if a == "月別": blk += 1
                if re.match(r'^(9|10)月$', a): print("   ", blk, r[:13])
# 各類別清單頁的標題（找 表36 按航線分 有沒有每月存檔）
for a in range(1726, 1760):
    u = f"https://www.caa.gov.tw/Article.aspx?a={a}&lang=1"
    s, ct, cd, b = get(u, 1)
    t = b.decode("utf-8", "replace")
    tt = re.search(r'<title>(.*?)</title>', t, re.S)
    h = re.findall(r'<h[23][^>]*>(.*?)</h[23]>', t, re.S)
    labs = re.findall(r'\d+-\s*(\d{2,3}年[^\s<\[]*)', re.sub(r'<[^>]+>', ' ', t))
    ids = re.findall(r'FileAtt\.ashx\?lang=1&(?:amp;)?id=(\d+)', t)
    print("CAT", a, s, len(b), (tt.group(1).strip()[:60] if tt else ""), "|", [re.sub(r'<[^>]+>|\s+', '', x)[:40] for x in h][:3], "|", labs[:6], "| n", len(ids), ids[:3])
