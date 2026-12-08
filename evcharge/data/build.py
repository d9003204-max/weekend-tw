"""整理全台電動車充電站，產生 App 內建資料（每週由 GitHub Actions 執行）。

輸出：
  evcharge/data/osm.json           OpenStreetMap 全台充電站（不需金鑰）；此檔為 OSM 衍生資料庫，
                                   依 ODbL 1.0 授權釋出（© OpenStreetMap contributors）
  evcharge/data/tdx/{縣市}.json     交通部 TDX 充電站與充電槍清單（需設定 TDX_CLIENT_ID／TDX_CLIENT_SECRET，未設定就略過）

App 讀這些檔案就能列出附近充電站，不必每次即時查詢 Overpass（常塞車逾時）；
TDX 的即時空槍數仍由 App 即時查詢。

用法：python3 evcharge/data/build.py
"""
import json, os, sys, time, urllib.error, urllib.parse, urllib.request, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "weekend-tw-evcharge-build/1.0"}

OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
# 台灣本島＋澎湖、金門、馬祖（以國界區域查詢，避免框到對岸）
QUERY = '[out:json][timeout:180];area["ISO3166-1"="TW"][admin_level=2]->.tw;nwr["amenity"="charging_station"](area.tw);out center tags qt;'
KEEP = ("name", "brand", "network", "operator", "operator:type", "capacity", "fee", "charge", "opening_hours", "access",
        "motorcar", "scooter", "bicycle", "motorcycle", "phone", "contact:phone", "website", "contact:website", "level",
        "description", "parking:fee")
KEEP_PREFIX = ("name:", "socket:", "addr:", "payment:", "authentication:", "charge:")

CITIES = ["Taipei", "NewTaipei", "Keelung", "Taoyuan", "Hsinchu", "HsinchuCounty", "MiaoliCounty", "Taichung", "ChanghuaCounty",
          "NantouCounty", "YunlinCounty", "Chiayi", "ChiayiCounty", "Tainan", "Kaohsiung", "PingtungCounty", "YilanCounty",
          "HualienCounty", "TaitungCounty", "PenghuCounty", "KinmenCounty", "LienchiangCounty", "Freeway"]
TDX = "https://tdx.transportdata.tw"


def get_json(url, data=None, headers=None, timeout=200):
    req = urllib.request.Request(url, data=data, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


# ---------- OpenStreetMap ----------
def build_osm():
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    last = None
    for attempt in range(2):
        for url in OVERPASS:
            try:
                print("Overpass:", url, flush=True)
                j = get_json(url, data=body, headers={"Content-Type": "application/x-www-form-urlencoded"})
                els = j.get("elements") or []
                if els:
                    return els
                last = "empty"
            except Exception as e:  # 換下一個鏡像
                last = e
                print("  失敗：", e, flush=True)
        time.sleep(30)
    raise SystemExit(f"Overpass 全部失敗：{last}")


def slim(e):
    lat = e.get("lat", (e.get("center") or {}).get("lat"))
    lon = e.get("lon", (e.get("center") or {}).get("lon"))
    if lat is None:
        return None
    t = e.get("tags") or {}
    tags = {k: v for k, v in t.items() if k in KEEP or k.startswith(KEEP_PREFIX)}
    return {"i": e["type"][0] + str(e["id"]), "y": round(lat, 6), "x": round(lon, 6), "g": tags}


# ---------- TDX（選用） ----------
def txt(v):
    if v is None:
        return ""
    if isinstance(v, (str, int, float)):
        return str(v).strip()
    if isinstance(v, dict):
        return str(v.get("Zh_tw") or v.get("Address") or v.get("En") or "").strip()
    return ""


def tdx_token():
    cid, sec = os.environ.get("TDX_CLIENT_ID"), os.environ.get("TDX_CLIENT_SECRET")
    if not cid or not sec:
        return None
    body = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": cid, "client_secret": sec}).encode()
    j = get_json(f"{TDX}/auth/realms/TDXConnect/protocol/openid-connect/token", data=body,
                 headers={"Content-Type": "application/x-www-form-urlencoded"}, timeout=30)
    return j["access_token"]


# TDX 基礎會員（免費）每支金鑰每分鐘最多 5 次：每次呼叫間隔 13 秒
_last_call = [0.0]


def tdx_get(tok, path):
    url = f"{TDX}/api/basic/v1/EV/{path}?%24format=JSON"
    for attempt in range(3):
        wait = _last_call[0] + 13 - time.time()
        if wait > 0:
            time.sleep(wait)
        _last_call[0] = time.time()
        try:
            return get_json(url, headers={"authorization": "Bearer " + tok} if tok else {}, timeout=120)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(61); continue
            raise
    raise RuntimeError("TDX 429")


def arr(j, k):
    return j.get(k, []) if isinstance(j, dict) else (j if isinstance(j, list) else [])


def num(v):
    try:
        return float("".join(ch for ch in str(v) if ch.isdigit() or ch == ".")) or None
    except ValueError:
        return None


def build_tdx_city(tok, code):
    """與 app.js 的 tdxBase() 輸出相同格式。"""
    path = "Freeway/ServiceArea" if code == "Freeway" else f"City/{code}"
    stations = []
    for s in arr(tdx_get(tok, f"Station/{path}"), "Stations"):
        try:
            y, x = float(s.get("PositionLat") or 0), float(s.get("PositionLon") or 0)
        except (TypeError, ValueError):
            continue
        if not y or not x:
            continue
        loc = s.get("Location") or {}
        fw = loc.get("Freeway") if isinstance(loc, dict) else None
        stations.append({
            "i": s.get("StationID"), "n": txt(s.get("StationName")) or "充電站", "y": y, "x": x,
            "a": txt(loc.get("Address") if isinstance(loc, dict) else "") or txt(s.get("Address")), "ds": txt(s.get("Description")),
            "op": s.get("OperationType"), "sp": s.get("Spaces"), "cp": s.get("ChargingPoints"),
            "c": [[c.get("Type"), c.get("Power"), c.get("Quantity") or 1] for c in (s.get("Connectors") or [])],
            "h": txt(s.get("ServiceTime")), "pr": txt(s.get("ParkingRate")), "cr": txt(s.get("ChargingRate")),
            "f": txt(s.get("Floors")), "u": txt(s.get("UsageRestriction")), "ph": txt(s.get("Telephone")),
            "pu": [u for u in (txt(p) for p in (s.get("PhotoURLs") or [])) if u.startswith("http")][:4],
            "fw": txt((fw or {}).get("FreewayName") if isinstance(fw, dict) else fw), "oid": s.get("OperatorID") or "",
        })
    by_id = {s["i"]: s for s in stations}
    conns = {}
    try:
        for c in arr(tdx_get(tok, f"Connector/{path}"), "Connectors"):
            cid = c.get("ConnectorID")
            if not cid:
                continue
            conns[cid] = [c.get("StationID"), c.get("Type"), c.get("Power"), num(c.get("PowerRating"))]
            url = next((u for u in (txt(c.get(k)) for k in ("WebURL", "iOSURL", "AndroidURL")) if u.startswith("http")), "")
            st = by_id.get(c.get("StationID"))
            if url and st is not None and not st.get("ur"):
                st["ur"] = url
    except Exception as e:
        print(f"  {code} 充電槍清單失敗：{e}", flush=True)
    return {"t": int(time.time() * 1000), "stations": stations, "conns": conns}


def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def main():
    out = os.path.join(HERE, "osm.json")
    prev = 0
    if os.path.exists(out):
        try:
            prev = json.load(open(out, encoding="utf-8")).get("n", 0)
        except Exception:
            prev = 0
    items = [x for x in (slim(e) for e in build_osm()) if x]
    items.sort(key=lambda x: x["i"])
    if prev and len(items) < prev * 0.8:
        raise SystemExit(f"筆數從 {prev} 驟減到 {len(items)}，可能是查詢不完整，不更新")
    write(out, {"t": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "n": len(items),
               "license": "Open Database License (ODbL) 1.0 — https://opendatacommons.org/licenses/odbl/1-0/",
               "attribution": "© OpenStreetMap contributors — https://www.openstreetmap.org/copyright", "elements": items})
    print(f"OSM：{len(items)} 站", flush=True)

    tok = None
    try:
        tok = tdx_token()
    except Exception as e:
        print("TDX 金鑰驗證失敗：", e, flush=True)
    if not tok:
        print("未設定 TDX_CLIENT_ID／TDX_CLIENT_SECRET，改用未登入查詢（次數有限，可能失敗）", flush=True)
    fails = 0
    for code in CITIES:
        try:
            rec = build_tdx_city(tok, code)
            if rec["stations"]:
                write(os.path.join(HERE, "tdx", f"{code}.json"), rec)
            print(f"TDX {code}：{len(rec['stations'])} 站、{len(rec['conns'])} 槍", flush=True)
        except urllib.error.HTTPError as e:
            print(f"TDX {code} 失敗：HTTP {e.code}", flush=True)
            fails += 1
            if not tok and e.code in (401, 403, 429) and fails >= 2:
                print("未登入查詢被拒，請在 repo Secrets 設定 TDX 金鑰", flush=True)
                break
        except Exception as e:
            print(f"TDX {code} 失敗：{e}", flush=True)


if __name__ == "__main__":
    main()
