"""把車床天地的 Google 我的地圖（KML）轉成 App 用的 data/spots.json。

用法：
  python3 data/build.py            # 從 Google 我的地圖下載最新 KML 後轉檔
  python3 data/build.py a.kml b.kml  # 用已下載的 KML（特約地圖、車床總圖）轉檔
  鄉鎮界線自動從 npm 下載 taiwan-atlas；離線時可設 TOWNS_JSON=towns-10t.json

資料來源（車床天地公開地圖）：
  特約地圖 https://lihi.cc/0gOg6  -> mid=1Jdztdx0GIv_EwgYF2yxc1qtJQec
  車床總圖 https://lihi.cc/PFepV  -> mid=1Q3JWYBEf6JQC8M4ei6cEojTesjg
"""
import hashlib, html, io, json, math, re, sys, tarfile, urllib.request, datetime, os, xml.etree.ElementTree as ET

PARTNER_MID = "1Jdztdx0GIv_EwgYF2yxc1qtJQec"
ALL_MID = "1Q3JWYBEf6JQC8M4ei6cEojTesjg"
K = "{http://www.opengis.net/kml/2.2}"
# 總圖中要收進 App 的圖層 -> 一般泊點的類型
GENERAL_FOLDERS = {"泊點": "泊點", "澡點(參考)": "澡點", "宿店 - 露營區 - 注意點": "宿店/露營區"}

REGIONS = {"北部": ["基隆", "台北", "新北", "桃園", "新竹", "宜蘭"], "中部": ["苗栗", "台中", "彰化", "南投", "雲林"],
           "南部": ["嘉義", "台南", "高雄", "屏東"], "東部": ["花蓮", "台東"], "離島": ["澎湖", "金門", "馬祖"]}
REGION_OF = {c: r for r, cs in REGIONS.items() for c in cs}
# 縣市參考點（狹長縣市給多點），地址查不到縣市時取最近者
REF = {
 "基隆": [(25.13, 121.74)], "台北": [(25.05, 121.55), (25.13, 121.53)], "新北": [(25.01, 121.46), (25.17, 121.45), (25.1, 121.85), (24.87, 121.55), (25.25, 121.62)],
 "桃園": [(24.95, 121.23), (24.78, 121.35), (25.05, 121.12)], "新竹": [(24.8, 120.97), (24.7, 121.15), (24.55, 121.25)],
 "宜蘭": [(24.75, 121.75), (24.6, 121.85), (24.5, 121.5), (24.45, 121.75)], "苗栗": [(24.56, 120.82), (24.4, 120.68), (24.45, 121.0), (24.65, 120.9)],
 "台中": [(24.15, 120.67), (24.25, 120.55), (24.25, 121.1), (24.3, 120.8)], "彰化": [(24.08, 120.54), (23.9, 120.4), (23.95, 120.57)],
 "南投": [(23.9, 120.68), (23.9, 120.95), (24.05, 121.15), (23.6, 120.85), (23.75, 121.05)], "雲林": [(23.7, 120.43), (23.7, 120.2), (23.6, 120.6)],
 "嘉義": [(23.48, 120.45), (23.45, 120.2), (23.5, 120.75), (23.35, 120.6)], "台南": [(23.0, 120.2), (23.2, 120.15), (23.15, 120.45), (23.05, 120.5)],
 "高雄": [(22.63, 120.31), (22.85, 120.3), (23.0, 120.65), (23.15, 120.8), (22.85, 120.5)],
 "屏東": [(22.67, 120.49), (22.4, 120.6), (22.0, 120.75), (22.2, 120.85), (22.55, 120.65)],
 "花蓮": [(23.98, 121.6), (23.7, 121.45), (23.35, 121.35), (24.2, 121.55), (23.5, 121.45)],
 "台東": [(22.75, 121.13), (23.1, 121.2), (22.4, 120.9), (22.6, 121.0), (23.25, 121.35), (22.05, 121.55)],
 "澎湖": [(23.57, 119.6)], "金門": [(24.44, 118.35)], "馬祖": [(26.16, 119.95)],
}
COUNTY_RE = re.compile(r"(基隆|臺北|台北|新北|桃園|新竹|宜蘭|苗栗|臺中|台中|彰化|南投|雲林|嘉義|臺南|台南|高雄|屏東|花蓮|臺東|台東|澎湖|金門|連江|馬祖)[縣市]")


def km(a, b):
    r = math.pi / 180
    h = math.sin((b[0] - a[0]) * r / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin((b[1] - a[1]) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


# ---------- 鄉鎮界線（內政部 1:1 萬，taiwan-atlas TopoJSON） ----------
ATLAS_URL = "https://registry.npmjs.org/taiwan-atlas/-/taiwan-atlas-2021.9.20.tgz"


class Towns:
    """點落在哪個鄉鎮市區：先做多邊形判斷，落在海上（漁港、海灘常見）則取最近的鄉鎮邊界。"""

    def __init__(self, topo):
        sx, sy = topo["transform"]["scale"]; tx, ty = topo["transform"]["translate"]
        arcs = []
        for arc in topo["arcs"]:
            x = y = 0; pts = []
            for dx, dy in arc:
                x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
            arcs.append(pts)
        def ring(idx):
            out = []
            for i in idx:
                a = arcs[i] if i >= 0 else arcs[~i][::-1]
                out.extend(a if not out else a[1:])
            return out
        self.items = []
        for g in topo["objects"]["towns"]["geometries"]:
            polys = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
            rings = [[ring(r) for r in poly] for poly in polys]
            xs = [p[0] for poly in rings for p in poly[0]]; ys = [p[1] for poly in rings for p in poly[0]]
            pr = g["properties"]
            county = pr["COUNTYNAME"]
            town = pr["TOWNNAME"]
            if county in ("嘉義市", "新竹市"): town = county  # 與同名縣合併顯示，市區不再細分
            c = county.replace("臺", "台").rstrip("縣市").replace("連江", "馬祖")
            self.items.append((c, town, (min(xs), min(ys), max(xs), max(ys)), rings))

    @staticmethod
    def _inside(x, y, ring):
        c = False; j = len(ring) - 1
        for i in range(len(ring)):
            xi, yi = ring[i]; xj, yj = ring[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
            j = i
        return c

    def lookup(self, lat, lng):
        for c, t, (x0, y0, x1, y1), rings in self.items:
            if x0 <= lng <= x1 and y0 <= lat <= y1:
                for poly in rings:
                    if self._inside(lng, lat, poly[0]) and not any(self._inside(lng, lat, h) for h in poly[1:]):
                        return c, t, True
        best, bd = None, 1e9
        for c, t, (x0, y0, x1, y1), rings in self.items:
            if x0 - .3 <= lng <= x1 + .3 and y0 - .3 <= lat <= y1 + .3:
                for poly in rings:
                    for x, y in poly[0][::3]:
                        d = (x - lng) ** 2 + (y - lat) ** 2
                        if d < bd: bd, best = d, (c, t)
        return (best[0], best[1], False) if best else (None, None, False)


def load_towns(path=None):
    if path:
        return Towns(json.load(open(path, encoding="utf-8")))
    with urllib.request.urlopen(ATLAS_URL, timeout=120) as r:
        tf = tarfile.open(fileobj=io.BytesIO(r.read()))
        return Towns(json.load(tf.extractfile("package/towns-10t.json")))


def county_of(lat, lng, text):
    m = COUNTY_RE.search(text)
    if m:
        c = m.group(1).replace("臺", "台").replace("連江", "馬祖")
        if c in REGION_OF and min(km((lat, lng), p) for p in REF[c]) < 80:
            return c
    return min(REF, key=lambda c: min(km((lat, lng), p) for p in REF[c]))


def clean(s):
    s = re.sub(r"<img[^>]*>", "", s or "")
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    s = re.sub(r"[ \t　]+\n", "\n", s)
    s = re.sub(r"\n(\.?\s*\n)+", "\n", s)
    return s.strip()


PHONE_RE = re.compile(r"(?<!\d)(09\d{2}[- ]?\d{3}[- ]?\d{3}|0\d{1,2}[- ]\d{3,4}[- ]?\d{3,4})(?!\d)")
ADDR_RE = re.compile(r"(?:\d{3,5}\s?)?(?:" + COUNTY_RE.pattern + r")[^\n]{2,40}?號")


def has(text, pat, neg=None):
    return bool(re.search(pat, text)) and not (neg and re.search(neg, text))


def amen_from_text(t):
    return dict(
        toilet=has(t, r"廁所|厕所|水廁|洗手間|化妝室|公廁"),
        water=has(t, r"水源|自來水|水龍頭|洗手台|取水|水廁|飲水"),
        shower=has(t, r"淋浴|洗澡|沐浴|浴室|熱水澡|冲澡|沖澡|澡"),
        power=has(t, r"小電|供電|用電|插座|電源|有電|插電|充電樁|充電椿", r"無電|沒電|不供電|不提供電|沒有電"),
        h24=has(t, r"24\s*(小時|H|h|hr)"),
        pet=has(t, r"寵物|毛孩|狗狗", r"(禁止|不可|不開放|謝絕|不得)[^\n]{0,4}(寵物|毛孩)|寵物[^\n]{0,4}(禁止|不可|謝絕)"),
    )


def view_of(name, t):
    # 名稱優先；地名中的「山」（中山、鳳山…）容易誤判，山景只認明確字詞
    n = re.sub(r"(中山|鳳山|岡山|旗山|山路|山區|山莊路)", "", name)
    if re.search(r"海|港|灘|灣|燈塔|漁|七星潭", n): return "sea"
    if re.search(r"湖|潭|水庫|埤", n): return "lake"
    if re.search(r"山$|嶺|林道|部落|山莊|登山|森林|茶園|高山|農場|神木|雲海", n): return "mountain"
    d = t[:300]
    if re.search(r"海景|海邊|看海|海灘|面海|海岸", d): return "sea"
    if re.search(r"湖景|湖邊|湖畔|水庫", d): return "lake"
    if re.search(r"山景|雲海|高山|山上|海拔|星空", d): return "mountain"
    return None


def fee_of(t):
    if re.search(r"免費|不收費|免收費", t): return 0
    if re.search(r"\d+\s*元|收費|清潔費|油香|隨喜", t): return 1
    return None


def placemarks(root):
    for fo in root.iter(K + "Folder"):
        fname = fo.find(K + "name").text
        for p in fo.findall(K + "Placemark"):
            c = p.find(".//" + K + "coordinates")
            if c is None: continue
            lng, lat = map(float, c.text.strip().split(",")[:2])
            if not (21.8 < lat < 26.5 and 118 < lng < 122.2): continue  # 排除海外特約
            d = p.find(K + "description")
            yield fname, (p.find(K + "name").text or "").strip(), lat, lng, d.text if d is not None else ""


def build(partner_kml, all_kml, towns=None):
    out, seen = [], set()
    # ---------- 特約 ----------
    for _, name, lat, lng, raw in placemarks(ET.parse(partner_kml).getroot()):
        t = clean(raw)
        main = re.split(r"-=-=-\s*以上為特約內容|\(\(\(\s*棧點通規", t)[0].strip()
        tags = set(re.findall(r"v\s*(特約平日|特約假日|車宿|淋浴|搭帳|餐食|住宿|雨棚|冰箱|專案特約|觀星|玩水|釣魚|溫泉|步道|充電椿)", main))
        if "車宿" in tags: kind = "特約棧點"
        elif "淋浴" in tags: kind = "特約澡點"
        elif "住宿" in tags: kind = "特約住宿"
        elif "餐食" in tags or re.search(r"餐|美食|小吃|咖啡|早餐|麵", name): kind = "特約餐飲"
        else: kind = "特約店家"
        a = amen_from_text(main)
        if kind == "特約棧點":
            a["toilet"] = a["water"] = True  # 棧點通規：棧點提供水廁
        a["shower"] = a["shower"] or "淋浴" in tags
        a["power"] = a["power"] or "充電椿" in tags
        s = dict(n=name, la=round(lat, 6), ln=round(lng, 6), p=1, k=kind, d=main[:1500], **{k: 1 for k, v in a.items() if v})
        for tg, key in [("搭帳", "tent"), ("雨棚", "canopy"), ("冰箱", "fridge"), ("餐食", "food"), ("住宿", "stay"), ("特約平日", "wd"), ("特約假日", "hd")]:
            if tg in tags: s[key] = 1
        out.append((s, t))
        seen.add((name, round(lat, 4), round(lng, 4)))
    # ---------- 一般（總圖） ----------
    for folder, name, lat, lng, raw in placemarks(ET.parse(all_kml).getroot()):
        if folder not in GENERAL_FOLDERS or (name, round(lat, 4), round(lng, 4)) in seen: continue
        t = clean(raw)
        t = re.sub(r"^(緯度|經度|熱水|update):[^\n]*\n?", "", t, flags=re.M)
        t = re.sub(r"^memo:\s*", "", t, flags=re.M).strip()
        kind = GENERAL_FOLDERS[folder]
        a = amen_from_text(name + "\n" + t)
        if kind == "澡點": a["shower"] = True
        s = dict(n=name, la=round(lat, 6), ln=round(lng, 6), p=0, k=kind, d=t[:800], **{k: 1 for k, v in a.items() if v})
        out.append((s, t))
    # ---------- 共同欄位 ----------
    spots = []
    for i, (s, full) in enumerate(out, 1):
        c, t, _ = towns.lookup(s["la"], s["ln"]) if towns else (None, None, False)
        if not c or c not in REGION_OF:
            c, t = county_of(s["la"], s["ln"], full + " " + s["n"]), None
        s.update(id=f"{'p' if s['p'] else 'g'}{i:04d}", c=c)
        if t: s["t"] = t
        ph = PHONE_RE.findall(full)
        if ph: s["tel"] = ph[0].replace(" ", "-")
        ad = ADDR_RE.search(full)
        if ad: s["ad"] = ad.group(0).strip()
        f = fee_of(full)
        if s["p"] and f is None: f = 1
        if f is not None: s["fee"] = f
        v = view_of(s["n"], s["d"])
        if v: s["v"] = v
        if not s["d"]: del s["d"]
        spots.append(s)
    spots = dedupe(spots)
    for s in spots:  # 穩定 id：同名同座標每次轉檔都相同，收藏不會錯位
        s["id"] = ("p" if s["p"] else "g") + hashlib.sha1(f'{s["n"]}|{s["la"]:.5f}|{s["ln"]:.5f}'.encode()).hexdigest()[:8]
    return spots


# ---------- 合併重複 ----------
# 同一地點常同時出現在「泊點」「澡點」「宿店」圖層，或特約與總圖各一筆：名稱相同（去掉括號說明）且相距 500 m 內就合併
RANK = {"特約棧點": 0, "特約澡點": 1, "特約住宿": 1, "特約餐飲": 1, "特約店家": 1, "泊點": 2, "宿店/露營區": 3, "澡點": 4}
FLAGS = ("toilet", "water", "shower", "power", "h24", "pet", "tent", "canopy", "fridge", "food", "stay", "wd", "hd")


def name_key(n):
    n = re.sub(r"【[^】]*】", "", n)
    n = re.split(r"[\(（]", n)[0]
    return re.sub(r"[\s\-_.,，、·]", "", n).replace("臺", "台").replace("停车场", "停車場").lower()


def dedupe(spots):
    groups, out = {}, []
    for s in spots:
        groups.setdefault(name_key(s["n"]), []).append(s)
    merged = 0
    for g in groups.values():
        g.sort(key=lambda x: RANK.get(x["k"], 9))
        keep = []
        for s in g:
            host = next((h for h in keep if km((h["la"], h["ln"]), (s["la"], s["ln"])) < 0.5), None)
            if not host:
                keep.append(s); continue
            merged += 1
            for f in FLAGS:
                if s.get(f): host[f] = 1
            if s["k"] in ("澡點", "特約澡點"): host["shower"] = 1
            for f in ("tel", "ad", "v", "t"):
                if f not in host and f in s: host[f] = s[f]
            if "fee" not in host and "fee" in s: host["fee"] = s["fee"]
            if s.get("d") and s["d"] not in host.get("d", ""):
                host["d"] = (host.get("d", "") + "\n\n" + s["d"]).strip()[:2000]
            host.setdefault("also", []).append(s["k"])
        out.extend(keep)
    print("合併重複:", merged)
    for s in out:
        if "also" in s: s["also"] = sorted(set(s["also"]) - {s["k"]})
        if not s.get("also"): s.pop("also", None)
    return out


def fetch_calendar(years):
    """政府行政機關辦公日曆（ruyut/TaiwanCalendar）：只記下例外日，
    off＝平日放假（國定假日、補假），work＝週末補班。App 用來判斷今晚是平日還是假日。"""
    off, work = [], []
    for y in years:
        url = f"https://raw.githubusercontent.com/ruyut/TaiwanCalendar/master/data/{y}.json"
        try:
            with urllib.request.urlopen(url, timeout=60) as r: days = json.load(r)
        except Exception as e:
            print("行事曆略過:", y, e); continue
        for d in days:
            ds = f"{d['date'][:4]}-{d['date'][4:6]}-{d['date'][6:]}"
            weekend = datetime.date.fromisoformat(ds).weekday() >= 5
            if d["isHoliday"] and not weekend: off.append(ds)
            elif not d["isHoliday"] and weekend: work.append(ds)
    return {"off": off, "work": work}


def fetch(mid, path):
    url = f"https://www.google.com/maps/d/kml?mid={mid}&forcekml=1"
    with urllib.request.urlopen(url, timeout=120) as r, open(path, "wb") as f:
        f.write(r.read())
    return path


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    towns = load_towns(os.environ.get("TOWNS_JSON"))
    if len(sys.argv) == 3:
        pk, ak = sys.argv[1], sys.argv[2]
    else:
        import tempfile
        tmp = tempfile.mkdtemp()
        pk, ak = fetch(PARTNER_MID, os.path.join(tmp, "partner.kml")), fetch(ALL_MID, os.path.join(tmp, "all.kml"))
    spots = build(pk, ak, towns)
    # 舊版 id（流水號）對照新 id，讓 App 把使用者原本的收藏搬過來
    alias, old_path = {}, os.path.join(here, "spots.json")
    if os.path.exists(old_path):
        try:
            new_by = {}
            for s in spots: new_by.setdefault(name_key(s["n"]), []).append(s)
            for o in json.load(open(old_path, encoding="utf-8")).get("spots", []):
                cand = [s for s in new_by.get(name_key(o["n"]), []) if km((s["la"], s["ln"]), (o["la"], o["ln"])) < 0.5]
                if cand and cand[0]["id"] != o["id"]: alias[o["id"]] = cand[0]["id"]
            old = json.load(open(old_path, encoding="utf-8")).get("alias", {})
            for k, v in old.items(): alias.setdefault(k, alias.get(v, v))
        except Exception as e:
            print("alias 略過:", e)
    # since：第一次出現在資料中的日期，App 據此標示「新」。改名（有 alias）的沿用舊日期
    today = datetime.date.today().isoformat()
    if os.path.exists(old_path):
        try:
            old_spots = {o["id"]: o for o in json.load(open(old_path, encoding="utf-8")).get("spots", [])}
            renamed = {}
            for o_id, n_id in alias.items():
                if o_id in old_spots: renamed[n_id] = old_spots[o_id]
            for s in spots:
                o = old_spots.get(s["id"]) or renamed.get(s["id"])
                if o is None: s["since"] = today
                elif o.get("since"): s["since"] = o["since"]
        except Exception as e:
            print("since 略過:", e)
    y = datetime.date.today().year
    cal = fetch_calendar([y, y + 1])
    data = {
        "version": today,
        "source": {"name": "車床天地", "partnerMap": "https://lihi.cc/0gOg6", "allMap": "https://lihi.cc/PFepV",
                   "site": "https://bedincar.tw/", "group": "https://facebook.com/groups/bedincar/"},
        "note": "資料整理自車床天地公開地圖，設施由說明文字自動判讀，實際情況與特約內容請以現場及官方公告為準。",
        "spots": spots,
        "alias": alias,
        "cal": cal,
    }
    old = {}
    if os.path.exists(old_path):
        try: old = json.load(open(old_path, encoding="utf-8"))
        except Exception: old = {}
    # 安全檢查：地圖若暫時異常（筆數驟減）就不覆蓋，避免自動更新把資料清空
    if old.get("spots") and len(spots) < 0.8 * len(old["spots"]) and os.environ.get("FORCE") != "1":
        sys.exit(f"新資料只有 {len(spots)} 筆，比原本 {len(old['spots'])} 筆少超過 20%，不更新（確認無誤可設 FORCE=1）")
    if old.get("spots") == spots:
        print("泊點資料沒有變化，維持版本", old.get("version"))
        data["version"] = old.get("version", data["version"])
        data["alias"] = old.get("alias", alias)
    if not cal["off"] and old.get("cal"): data["cal"] = old["cal"]  # 行事曆抓不到時沿用舊的
    with open(old_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    from collections import Counter
    print(len(spots), Counter(s["k"] for s in spots).most_common(), Counter(s["c"] for s in spots).most_common())
    print("無鄉鎮:", sum(1 for s in spots if "t" not in s), "鄉鎮數:", len({(s["c"], s.get("t")) for s in spots}))
