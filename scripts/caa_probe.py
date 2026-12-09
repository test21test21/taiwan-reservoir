# 暫時用：看民航局 114 年（2025）表32 最終版和其他年度檔在哪裡、有什麼（只印出來，不存任何東西）
import csv, io, re, ssl, urllib.request, zipfile, html
CAA = "https://www.caa.gov.tw/FileAtt.ashx?lang=1&id={}"
ctx = ssl.create_default_context()
def get(u, n=3):
    for i in range(n):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={"user-agent": "taiwandata.info"}), timeout=60, context=ctx) as r:
                return r.status, r.read()
        except Exception as e:
            err = e
    return None, str(err).encode()
def pointer(i):
    s, b = get(CAA.format(i))
    if s != 200: print(i, "HTTP", s, b[:200]); return None
    rows = list(csv.reader(io.StringIO(b.decode("utf-8-sig", "replace"), newline="")))
    print(i, rows[:2])
    return rows[1] if len(rows) > 1 else None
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
for i in [39671, 39674, 39662, 39665, 30678, 30680, 34966]:
    try:
        row = pointer(i)
    except Exception as e:
        print(i, "ERR", e); continue
    if i in (39671, 39674) and row and len(row) > 3:
        s, b = get(row[3])
        print("  ods", s, len(b))
        if s == 200:
            x = zipfile.ZipFile(io.BytesIO(b)).read("content.xml").decode()
            names = re.findall(r'<table:table table:name="([^"]+)"', x)
            print("  sheets", names)
            for nm in names[:8]:
                rs = rows_of(x, nm)
                title = [c for r in rs[:8] for c in r if c][:4]
                print("  ==", nm, title)
                for r in rs:
                    if r and re.match(r'^\d{1,2}月$|^月別$|^合計$|^總計$', r[0] or ""):
                        print("   ", r[:13])
# 年度檔清單頁：找 113 年（2024）各表的最終版
for u in ["https://www.caa.gov.tw/Article.aspx?a=1742&lang=1", "https://www.caa.gov.tw/Article.aspx?a=1736&lang=1",
          "https://www.caa.gov.tw/Article.aspx?a=_1742&lang=1", "https://www.caa.gov.tw/Article.aspx?a=1743&lang=1"]:
    s, b = get(u, 1)
    t = b.decode("utf-8", "replace")
    print("PAGE", u, s, len(b))
    for m in re.finditer(r'FileAtt\.ashx\?lang=1&(?:amp;)?id=(\d+)', t):
        ctxt = re.sub(r'<[^>]+>', ' ', t[max(0, m.start() - 400):m.start()])
        ctxt = re.sub(r'\s+', ' ', html.unescape(ctxt))[-120:]
        print("  id", m.group(1), "|", ctxt)
