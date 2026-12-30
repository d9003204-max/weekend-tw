/* 找充電 — 電動車充電站 PWA
 * 資料：交通部 TDX「綠色運輸－充電樁」（台灣各縣市＋國道服務區，含即時充電槍狀態）
 *      ＋ OpenStreetMap（Overpass API，全球可用，補足 TDX 沒有的站點）
 * 純前端、無後端；個人資料（我的車、收藏、充電紀錄、金鑰）只存在本機 localStorage。 */
"use strict";
const VERSION = "1.5.2";
const RELEASED = "2026-12-30";
const CHANGELOG = [
  ["1.5.2", "2026-12-30", "修正「官方資料已收錄」誤判：除了距離，槍頭種類、快慢充與功率也要相符才會提醒，慢充站不會再被當成你新增的快充站"],
  ["1.5.1", "2026-12-30", "自己新增的充電站，官方資料也收錄時會提醒，可一鍵刪除並改看官方資料"],
  ["1.5.0", "2026-12-29", "顯示充電費用：每個站列出每度／每分鐘價格（快充、慢充分開），可依「費用低」排序；試算充電費會自動帶入該站費率；自己新增的站也可以填費用"],
  ["1.4.2", "2026-12-09", "新增充電站時可以在上方輸入地址，地圖會移到那裡；也可以直接點地圖選位置，地址自動帶入"],
  ["1.4.1", "2026-12-09", "修正 TDX 充電站要等很久才出現：站點先列出，即時空槍數隨後補上"],
  ["1.4.0", "2026-12-08", "可以自己新增資料裡沒有的充電站（例如新開的 EVOASIS 超級綠洲），只存在自己的手機；車款新增 Foxtron Cavira（CCS2）"],
  ["1.3.0", "2026-12-08", "內建全台 TDX 充電站清單（約 3,300 站），不需金鑰就能看到；營運公司改以統一編號查詢經濟部商工登記的正式名稱，標示更準確"],
  ["1.2.2", "2026-12-08", "配合 TDX 免費會員每分鐘 5 次的限制，自動控制查詢頻率；先顯示其他來源的結果，TDX 查完再補上"],
  ["1.2.1", "2026-12-08", "排除 Gogoro 換電站、電動機車與手機充電站；新增區快充、恰吉先生、星舟快充、BEGIN 等業者名稱；台灣充電站資料主要來自 TDX，未設定金鑰時提示更明顯"],
  ["1.2.0", "2026-12-08", "修正有時查不到充電站：OpenStreetMap 改為同時向多個伺服器查詢、取最快回應，並支援網站內建的全台充電站資料；「適合我的車」不再隱藏沒有註明接頭的站；查不到時顯示是哪個資料來源出問題"],
  ["1.1.0", "2026-12-08", "民間業者的充電站一併列出並標註營運公司（Tesla、EVOASIS 源點、U-POWER、YES!來電、iCharging 等）；新增「營運商」篩選（可只看民營、公有或某一家）；可選用 Open Charge Map 補充更多民間充電站"],
  ["1.0.0", "2026-12-08", "第一版：開啟即定位、附近充電站依距離排序、TDX 即時空槍數、快充／慢充與接頭篩選、「適合我的車」、地圖、目的地搜尋、沿途充電站、充電時間與費用試算、充電紀錄與每月統計、收藏、字體五段可調、高對比、深色模式"],
];

/* ---------- 小工具 ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem("ev_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ev_" + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem("ev_" + k); } catch {} },
};
function meters(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// 點到線段距離（公尺，局部平面近似）
function segDist(p, a, b) {
  const k = 111320, cos = Math.cos(p.lat * Math.PI / 180);
  const ax = (a.lng - p.lng) * k * cos, ay = (a.lat - p.lat) * k, bx = (b.lng - p.lng) * k * cos, by = (b.lat - p.lat) * k;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
  return { d: Math.hypot(ax + t * dx, ay + t * dy), t };
}
const fmtDist = m => m < 1000 ? `${Math.round(m / 10) * 10 || Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const fmtMin = min => { min = Math.round(min); return min < 60 ? `${Math.max(1, min)} 分鐘` : `${Math.floor(min / 60)} 小時${min % 60 ? ` ${min % 60} 分` : ""}`; };
const hhmm = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const ymd = t => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
const money = n => "$" + Math.round(n).toLocaleString("zh-TW");
function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "剛剛"; const m = Math.round(s / 60);
  return m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.round(m / 60)} 小時前` : `${Math.round(m / 1440)} 天前`;
}
const txt = v => v == null ? "" : typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : (v.Zh_tw || v.ZhTw || v.zh_tw || v.Address || v.En || "").toString().trim();
let toastTimer;
function toast(msg, ms = 2400) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), ms);
}
async function fetchJSON(url, opt = {}, timeout = 20000) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { ...opt, signal: ctl.signal });
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(tm); }
}
const IC = {
  nav: '<path d="m3 11 18-8-8 18-2-8z"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  gps: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M15 8l2 2"/>',
  calc: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h4"/>',
  note: '<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  map: '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  swap: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h8"/>',
};
const ico = (n, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${IC[n]}</svg>`;

/* ---------- 接頭規格 ---------- */
const CT = {
  ccs1: { n: "CCS1", dc: true, d: "美規快充（台灣最常見的快充）" },
  ccs2: { n: "CCS2", dc: true, d: "歐規快充" },
  chademo: { n: "CHAdeMO", dc: true, d: "日規快充（如舊款 Nissan Leaf）" },
  tpc: { n: "Tesla TPC", dc: null, d: "特斯拉台灣規格（超充／目的地充電）" },
  j1772: { n: "J1772", dc: false, d: "美規慢充 Type 1（台灣最常見的慢充）" },
  type2: { n: "Type 2", dc: false, d: "歐規慢充" },
  other: { n: "其他", dc: null, d: "" },
};
const CT_ORDER = ["ccs1", "ccs2", "tpc", "chademo", "j1772", "type2"];
const TDX_CT = { 1: "ccs1", 2: "ccs2", 3: "chademo", 4: "tpc", 5: "j1772", 6: "type2" };
/* 營運公司：依站名、品牌欄位、營運商 App／網站連結辨識（依序比對，先比對充電網路，再比對車廠與加油站） */
const BRANDS = [
  [/tesla|特斯拉/i, "Tesla 特斯拉"], [/evoasis|源點/i, "EVOASIS 源點"], [/u-?power/i, "U-POWER"], [/yes!?\s*來電/i, "YES!來電"],
  [/icharging|旭電馳/i, "iCharging 旭電馳"], [/裕隆電能源/, "YES!來電"], [/區快充/, "區快充"], [/恰吉先生|mr\.?\s*charger/i, "恰吉先生"],
  [/星舟快充/, "星舟快充"], [/星洲快充/, "星洲快充"], [/\bbegin\b/i, "BEGIN"], [/city\s*charging/i, "City Charging"], [/特爾電力|\btail\b/i, "TAIL 特爾電力"],
  [/power\s*express|全國特急電/i, "Power Express 全國特急電"], [/zappoint/i, "Zappoint（Noodoe）"], [/evrun/i, "EVRun"], [/士林電機/, "士林電機"], [/遠傳|far\s*eastone/i, "遠傳電信"], [/evalue|拓連/i, "EVALUE 拓連"], [/noodoe/i, "Noodoe"], [/chargepoint/i, "ChargePoint"],
  [/shell\s*recharge/i, "Shell Recharge"], [/ionna/i, "IONNA"], [/華城/, "華城電機"], [/台達|delta\s*electronics/i, "台達電"],
  [/porsche|保時捷/i, "Porsche 保時捷"], [/\bbmw\b|寶馬/i, "BMW"], [/mercedes|benz|賓士/i, "Mercedes-Benz 賓士"], [/\baudi\b|奧迪/i, "Audi 奧迪"],
  [/volvo|富豪汽車/i, "Volvo"], [/hyundai|現代汽車/i, "Hyundai 現代"], [/\bkia\b|起亞/i, "Kia 起亞"], [/luxgen|納智捷/i, "Luxgen 納智捷"],
  [/lexus|凌志/i, "Lexus"], [/toyota|豐田/i, "Toyota 豐田"], [/nissan|日產/i, "Nissan 日產"], [/\bmg\s*(汽車|motor)|名爵/i, "MG"],
  [/中油|cpc\s*corp/i, "台灣中油"], [/台塑/, "台塑石化"], [/台電|taipower/i, "台電"],
];
const NOT_CAR = /gogoro|gostation|睿能|電池交換|換電|battery\s*swap|ionex|光陽|kymco|ez\s*swap|電動機車|機車充電|手機充電|mobile\s*phone|e-?bike|自行車|腳踏車|youbike/i;
function brandOf(...texts) {
  const t = texts.filter(Boolean).join(" ");
  if (!t) return "";
  for (const [re, name] of BRANDS) if (re.test(t)) return name;
  return "";
}
const isPrivate = x => x.isPublic === false || (!!x.company && !x.isPublic);
const companyLabel = x => x.company || ({ 1: "公辦民營（未註明公司）", 2: "公營", 3: "民營業者（未註明公司）" }[x.opType]) || (x.isPublic ? "公有" : "");
const OSM_CT = { type1_combo: "ccs1", type2_combo: "ccs2", chademo: "chademo", tesla_supercharger: "tpc", tesla_destination: "tpc", nacs: "tpc", type1: "j1772", type2: "type2", type2_cable: "type2" };

/* 常見車款：電池容量為約略的可用容量，僅供試算，可自行修改 */
const CARS = [
  ["Tesla Model 3 標準續航", 57.5, 11, 170], ["Tesla Model 3 長續航", 75, 11, 250], ["Tesla Model Y 標準續航", 60, 11, 170],
  ["Tesla Model Y 長續航", 75, 11, 250], ["Luxgen n7", 69, 11, 120], ["Hyundai IONIQ 5", 74, 11, 220], ["Hyundai IONIQ 6", 74, 11, 220],
  ["Kia EV6", 74, 11, 230], ["Kia EV9", 96, 11, 210], ["Nissan Leaf 40", 39, 6.6, 46], ["Nissan Leaf e+", 59, 6.6, 100],
  ["Toyota bZ4X", 71, 7, 150], ["BMW iX1", 64.7, 11, 130], ["BMW i4", 81, 11, 200], ["Mercedes-Benz EQA", 66.5, 11, 100],
  ["Volvo EX30", 64, 11, 150], ["Volvo XC40 Recharge", 79, 11, 200], ["Porsche Taycan", 89, 11, 270], ["Audi Q4 e-tron", 77, 11, 135],
  ["Škoda Enyaq", 77, 11, 135], ["MG4", 61.7, 6.6, 140], ["Mini Countryman E", 64.6, 11, 130], ["BYD Atto 3", 60.5, 7, 88],
  ["Foxtron Cavira", 82.7, 11, 175, ["ccs2", "type2"]],
];

/* ---------- 狀態 ---------- */
const DEFAULT_POS = { lat: 25.0478, lng: 121.5170, name: "台北車站" };
const RADII = [1000, 2000, 3000, 5000, 10000, 20000];
const settings = Object.assign({ theme: "auto", nav: "google", radius: 3000, showUnknown: true }, store.get("settings", {}));
const car = Object.assign({ name: "", cap: 60, conns: [], acKw: 11, dcKw: 150, price: 10, priceUnit: "kwh", kmPerKwh: 6 }, store.get("car", {}));
const state = {
  pos: null, posReal: false, acc: 0, posTime: 0, addr: "", locErr: "", perm: "unknown",
  dest: null, radius: settings.radius, userRadius: settings.radius, sort: store.get("sort", "dist"),
  filters: new Set(store.get("filters", [])),
  all: [], shown: [], loading: false, loadedAt: 0, center: null, loadCenter: null, fetchR: 0, err: "", autoExpanded: false, more: 0,
  tab: "List", sel: null, op: "",
  route: null,   // {from,to,line,samples,km,min,stations,corridor,dcOnly}
  mapRoute: false,
};
const center = () => state.dest || state.pos || DEFAULT_POS;
let map = null; // Leaflet 地圖（第一次切到地圖分頁才建立）

/* ---------- 字體大小（五段） ---------- */
const FS = [[1, "小", 14], [2, "標準", 16], [3, "大", 19], [4, "特大", 22], [5, "超大", 25]];
let fsLevel = store.get("fs", 2);
function setFs(n) {
  fsLevel = Math.max(1, Math.min(5, n));
  store.set("fs", fsLevel);
  if (fsLevel === 2) delete document.documentElement.dataset.fs; else document.documentElement.dataset.fs = fsLevel;
  map && setTimeout(() => map.invalidateSize(), 50);
}
setFs(fsLevel);
function fsPickerHTML() {
  return `<div class="fsrow" role="radiogroup" aria-label="字體大小">${FS.map(([n, l, px]) =>
    `<button data-fs="${n}" role="radio" aria-checked="${n === fsLevel}" class="${n === fsLevel ? "on" : ""}"><b style="font-size:${px + 4}px">字</b><small>${l}</small></button>`).join("")}</div>`;
}
function bindFsPicker(root, after) {
  root.querySelectorAll("[data-fs]").forEach(b => b.onclick = () => {
    setFs(+b.dataset.fs);
    root.querySelectorAll("[data-fs]").forEach(x => { const on = +x.dataset.fs === fsLevel; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
    after && after();
  });
}
function openFsSheet() {
  openSheet(`<div class="shead"><h2>字體大小</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec">${fsPickerHTML()}
      <div class="preview"><b>台北車站地下停車場充電站</b><br>快充 CCS1 · 120 kW · 剩 2 槍可用<br><span class="dim">距離 350 m · 步行約 5 分</span></div>
      <div class="row" style="margin-top:12px;gap:8px"><button class="btn" id="fsMinus" style="flex:1" aria-label="字體縮小">A－ 小一點</button><button class="btn" id="fsPlus" style="flex:1" aria-label="字體放大">A＋ 大一點</button></div>
    </div>
    <p class="dim" style="text-align:center">選好後直接關閉即可，下次開啟會記住</p>`);
  const sh = $("#sheet");
  bindFsPicker(sh);
  const re = () => sh.querySelectorAll("[data-fs]").forEach(x => x.classList.toggle("on", +x.dataset.fs === fsLevel));
  $("#fsMinus").onclick = () => { setFs(fsLevel - 1); re(); };
  $("#fsPlus").onclick = () => { setFs(fsLevel + 1); re(); };
}

/* ---------- 定位 ---------- */
let watchId = null, geoAt = null;
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function gotPos(p, manual) {
  const np = { lat: p.coords.latitude, lng: p.coords.longitude };
  const first = !state.posReal;
  state.pos = np; state.posReal = true; state.acc = p.coords.accuracy; state.posTime = Date.now(); state.locErr = "";
  store.set("lastPos", { ...np, t: state.posTime });
  $("#loc").className = "loc";
  showLoc(); updateMeOnMap();
  if (!state.dest) {
    if (manual || first || needReload(np)) load();
    else followPos();
  }
  if (first || manual || !geoAt || meters(geoAt, np) > 80) reverseGeocode(np);
  if (manual) toast("已更新目前位置");
}
function needReload(np) {
  const lc = state.loadCenter; if (!lc) return true;
  return meters(lc, np) > Math.max(400, state.radius * 0.3) || Date.now() - state.loadedAt > 15 * 60e3;
}
let followTimer = null;
function followPos() {
  if (followTimer) return;
  followTimer = setTimeout(() => {
    followTimer = null;
    if (state.dest || state.loading || !state.pos) return;
    state.center = { ...state.pos };
    state.all.forEach(x => x.d = meters(state.center, x));
    render(true);
  }, 800);
}
let manualPending = false;
function startWatch() {
  if (watchId != null) return;
  watchId = navigator.geolocation.watchPosition(p => { gotPos(p, manualPending); manualPending = false; }, err => {
    if (err.code === 1) { navigator.geolocation.clearWatch(watchId); watchId = null; locFail("denied"); return; }
    if (!state.posReal) locFail("timeout");
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
}
function locate(manual) {
  $("#loc").className = "loc wait";
  if (!state.posReal) $("#locAddr").textContent = "定位中…";
  if (!("geolocation" in navigator)) return locFail("unsupported");
  if (watchId == null) { manualPending = manual; startWatch(); return; }
  if (!manual) return;
  navigator.geolocation.getCurrentPosition(p => gotPos(p, true), () => locFail("timeout"), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}
async function checkPerm() {
  try {
    const st = await navigator.permissions.query({ name: "geolocation" });
    state.perm = st.state;
    st.onchange = () => { state.perm = st.state; if (st.state === "granted" && !state.posReal) locate(true); };
  } catch { state.perm = "unknown"; }
}
function locFail(code) {
  if (state.posReal) { $("#loc").className = "loc"; toast("無法更新位置，沿用剛才的位置"); return; }
  const last = store.get("lastPos", null);
  state.pos = last ? { lat: last.lat, lng: last.lng } : { lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng };
  state.posReal = false; state.locErr = code; state.posTime = last?.t || 0;
  $("#loc").className = "loc err";
  showLoc();
  if (!state.dest) load();
}
function showLoc() {
  const lbl = $("#locLbl"), addr = $("#locAddr");
  if (state.locErr) {
    lbl.textContent = ({ denied: "未允許定位", timeout: "定位逾時", unsupported: "不支援定位" }[state.locErr]) + " · 點這裡看怎麼開啟";
    addr.textContent = state.posTime ? `上次位置（${ago(state.posTime)}）` : `以${DEFAULT_POS.name}為中心`;
    return;
  }
  const acc = state.acc < 1000 ? `±${Math.round(state.acc)} m` : `±${(state.acc / 1000).toFixed(1)} km`;
  lbl.textContent = `目前位置 · 精準度 ${acc}`;
  addr.textContent = state.addr || `${state.pos.lat.toFixed(5)}, ${state.pos.lng.toFixed(5)}`;
}
let geoBusy = false;
async function reverseGeocode(p) {
  if (geoBusy) return; geoBusy = true;
  try {
    const a = await reverseAddr(p);
    if (a) { state.addr = a; geoAt = { ...p }; }
    if (!state.locErr) showLoc();
  } catch {} finally { geoBusy = false; }
}
// 座標 → 中文地址（Nominatim，失敗改 Photon）；查不到回傳空字串
async function reverseAddr(p) {
  let a = "";
  try {
    try {
      const j = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p.lat}&lon=${p.lng}&zoom=18&addressdetails=1&accept-language=zh-TW`, {}, 8000);
      const ad = j.address || {};
      const hn = ad.house_number ? ad.house_number + (/^\d+(-\d+)?$/.test(ad.house_number) ? "號" : "") : "";
      const out = [];
      for (const x of [ad.city || ad.county || ad.state, ad.suburb || ad.city_district || ad.town || ad.village, ad.road || ad.neighbourhood, hn]) if (x && !out.includes(x)) out.push(x);
      a = out.join("") || (j.display_name || "").split(",").slice(0, 3).reverse().join("");
    } catch {
      const j = await fetchJSON(`https://photon.komoot.io/reverse?lat=${p.lat}&lon=${p.lng}`, {}, 8000);
      const pr = j.features?.[0]?.properties || {};
      a = [pr.city || pr.county, pr.district, pr.street || pr.name].filter(Boolean).join("");
    }
  } catch {}
  return a;
}

/* ---------- 營業時間 ---------- */
const WD = { Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6, Su: 0 };
function isOpen(h, now = new Date()) {
  if (!h) return null;
  h = h.trim();
  if (/^24\/7$|24\s*小時|全天|24hr|00:00\s*[-~～至]\s*24:00/i.test(h)) return true;
  // TDX 文字常見「08:00~22:00」
  const simple = h.match(/^(\d{1,2}):(\d{2})\s*[-~～至]\s*(\d{1,2}):(\d{2})$/);
  if (simple) {
    const m = now.getHours() * 60 + now.getMinutes(), s = +simple[1] * 60 + +simple[2], e = +simple[3] * 60 + +simple[4];
    return e > s ? m >= s && m < e : m >= s || m < e;
  }
  try {
    let result = null;
    const day = now.getDay(), mins = now.getHours() * 60 + now.getMinutes();
    for (let rule of h.split(";")) {
      rule = rule.trim(); if (!rule) continue;
      const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?)+)?\s*(.*)$/);
      if (!m) return null;
      let days = null;
      if (m[1]) {
        days = new Set();
        for (const part of m[1].split(",")) {
          if (!part || part === "PH") continue;
          const [a, b] = part.split("-");
          if (!(a in WD)) return null;
          if (!b) days.add(WD[a]); else { let i = WD[a]; for (let k = 0; k < 7; k++) { days.add(i); if (i === WD[b]) break; i = (i + 1) % 7; } }
        }
      }
      const times = m[2].trim();
      if (/^(off|closed)$/.test(times)) { if (!days || days.has(day)) result = false; continue; }
      if (!times || times === "24/7") { if (!days || days.has(day)) result = true; continue; }
      if (!days || days.has(day)) {
        let open = false;
        for (const span of times.split(",")) {
          const t = span.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/);
          if (!t) return null;
          const s = +t[1] * 60 + +t[2], e = +t[3] * 60 + +t[4];
          if (e > s ? mins >= s && mins < e : mins >= s || mins < e) open = true;
        }
        result = open;
      }
    }
    return result;
  } catch { return null; }
}
const hoursZh = h => !h ? "" : h === "24/7" ? "24 小時" : h.replace(/Mo/g, "一").replace(/Tu/g, "二").replace(/We/g, "三").replace(/Th/g, "四").replace(/Fr/g, "五").replace(/Sa/g, "六").replace(/Su/g, "日").replace(/PH/g, "國定假日").replace(/off/g, "休息").replace(/;\s*/g, "；");

/* ---------- 資料：OpenStreetMap ---------- */
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
let overpassIdx = store.get("ovIdx", 0) % OVERPASS.length;
const osmCache = new Map();
async function overpass(area) {
  const q = `[out:json][timeout:30];nwr["amenity"="charging_station"]${area};out center tags qt;`;
  const hit = osmCache.get(q);
  if (hit && Date.now() - hit.t < 10 * 60e3) return hit.items;
  // 同時問兩個伺服器，取先回來的；都失敗再問另外兩個（公用伺服器常塞車）
  const ask = i => fetchJSON(OVERPASS[i], { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: "data=" + encodeURIComponent(q) }, 25000)
    .then(j => { if (j.remark && /runtime error|timed out/i.test(j.remark) && !(j.elements || []).length) throw new Error(j.remark); overpassIdx = i; store.set("ovIdx", i); return j; });
  const order = OVERPASS.map((_, k) => (overpassIdx + k) % OVERPASS.length);
  let j;
  try { j = await Promise.any(order.slice(0, 2).map(ask)); }
  catch { j = await Promise.any(order.slice(2).map(ask)).catch(() => { throw new Error("overpass"); }); }
  const items = (j.elements || []).map(osmItem).filter(Boolean);
  osmCache.set(q, { t: Date.now(), items });
  return items;
}
/* 網站內建的全台充電站資料（evcharge/data/osm.json，由 data/build.py 每週產生）；沒有這個檔案時改即時查詢 */
let staticOSM = null;
async function loadStaticOSM() {
  if (staticOSM !== null) return staticOSM;
  try {
    const j = await fetchJSON("data/osm.json", {}, 15000);
    const age = Date.now() - Date.parse(j.t || 0);
    staticOSM = j.elements?.length && age < 45 * 86400e3 ? { t: Date.parse(j.t), items: j.elements.map(e => osmItem({ type: e.i[0], id: e.i.slice(1), lat: e.y, lon: e.x, tags: e.g })).filter(Boolean) } : false;
  } catch { staticOSM = false; }
  return staticOSM;
}
/* ---------- 資料：Open Charge Map（選用，需免費金鑰；民間充電網路收錄較多） ---------- */
const OCM_CT = { 1: "j1772", 2: "chademo", 25: "type2", 1036: "type2", 32: "ccs1", 33: "ccs2", 27: "tpc", 30: "tpc" };
function ocmType(c) {
  if (OCM_CT[c.ConnectionTypeID]) return OCM_CT[c.ConnectionTypeID];
  const t = c.ConnectionType?.Title || "";
  return /CCS.*1|Type 1.*Combo|SAE.*Combo/i.test(t) ? "ccs1" : /CCS.*2|Type 2.*Combo/i.test(t) ? "ccs2" : /CHAdeMO/i.test(t) ? "chademo" : /Tesla/i.test(t) ? "tpc" : /J1772|Type 1/i.test(t) ? "j1772" : /Type 2|Mennekes/i.test(t) ? "type2" : "other";
}
const ocmCache = new Map();
async function fetchOCM(c, r) {
  const key = store.get("ocmKey", "");
  if (!key) return [];
  const url = `https://api.openchargemap.io/v3/poi/?output=json&compact=false&verbose=false&maxresults=300&latitude=${c.lat.toFixed(5)}&longitude=${c.lng.toFixed(5)}&distance=${(r / 1000).toFixed(1)}&distanceunit=KM&key=${encodeURIComponent(key)}`;
  const hit = ocmCache.get(url);
  if (hit && Date.now() - hit.t < 10 * 60e3) return hit.items;
  const j = await fetchJSON(url, {}, 20000);
  const items = (Array.isArray(j) ? j : []).map(ocmItem).filter(Boolean);
  ocmCache.set(url, { t: Date.now(), items });
  return items;
}
function ocmItem(p) {
  const a = p.AddressInfo || {};
  if (a.Latitude == null) return null;
  const group = {};
  for (const c of p.Connections || []) {
    const t = ocmType(c), dc = c.CurrentTypeID === 30 ? true : c.CurrentTypeID ? false : CT[t].dc ?? (c.PowerKW > 22);
    const k = `${t}|${dc}`;
    const g = group[k] ||= { t, dc, kw: null, n: 0 };
    g.n += c.Quantity || 1; if (c.PowerKW) g.kw = Math.max(g.kw || 0, c.PowerKW);
  }
  const conns = Object.values(group);
  const op = p.OperatorInfo?.Title && !/unknown/i.test(p.OperatorInfo.Title) ? p.OperatorInfo.Title : "";
  const usage = p.UsageType?.Title || "";
  const cost = p.UsageCost || "";
  return {
    id: `ocm:${p.ID}`, src: "ocm", name: a.Title || (op ? `${op} 充電站` : "充電站"), lat: a.Latitude, lng: a.Longitude, conns, total: conns.reduce((s, c) => s + c.n, 0) || p.NumberOfPoints || null,
    operator: op, company: brandOf(op, a.Title) || op, appUrl: p.OperatorInfo?.WebsiteURL || "", addr: [a.Town, a.AddressLine1].filter(Boolean).join(" "),
    hours: "", fee: /free|免費/i.test(cost) ? false : null, rate: cost, parkRate: "", phone: a.ContactTelephone1 || "", web: a.RelatedURL || "", floors: "",
    restrict: [/private/i.test(usage) ? "私人／限特定對象" : /membership/i.test(usage) ? "需加入會員" : "", p.StatusType?.IsOperational === false ? "可能已停用" : ""].filter(Boolean).join("、"),
    access: "", isPublic: null, pay: [], photos: [], note: a.AccessComments || "", live: null,
  };
}
async function fetchOSM(c, r) {
  if (inTaiwan(c)) {
    const st = await loadStaticOSM();
    if (st) { srcState.osm = "內建"; return st.items.filter(x => meters(c, x) <= r); }
  }
  const items = await overpass(`(around:${Math.round(r)},${c.lat.toFixed(6)},${c.lng.toFixed(6)})`);
  srcState.osm = "即時";
  return items;
}
const srcState = { osm: "" };
function osmItem(e) {
  const t = e.tags || {};
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (lat == null) return null;
  // 排除只給機車、自行車的充電站（電池交換站等）與手機充電站
  if (NOT_CAR.test([t.name, t.brand, t.operator, t.network, t.description].filter(Boolean).join(" ")) && !Object.keys(t).some(k => /^socket:(type1|type2|chademo|tesla|nacs)/.test(k))) return null;
  if (t.motorcar === "no" || ((t.scooter === "yes" || t.bicycle === "yes" || t.motorcycle === "yes") && t.motorcar !== "yes" && !Object.keys(t).some(k => /^socket:(type1|type2|chademo|tesla|nacs)/.test(k)))) return null;
  const conns = [];
  for (const k of Object.keys(t)) {
    const m = k.match(/^socket:([a-z0-9_]+)$/); if (!m) continue;
    const ct = OSM_CT[m[1]]; if (!ct) continue;
    const n = parseInt(t[k], 10) || 1;
    const kw = parseFloat((t[`socket:${m[1]}:output`] || "").replace(/[^\d.]/g, "")) || null;
    const dc = CT[ct].dc ?? (m[1] === "tesla_supercharger" ? true : m[1] === "tesla_destination" ? false : kw > 22);
    conns.push({ t: ct, dc, kw, n });
  }
  const brand = t.brand || t.network || "";
  const op = t.operator || "";
  const pubOp = /public|government|municipal/.test(t["operator:type"] || "") || /政府|市府|縣府|公所|交通局|停管|停車管理處|公有/.test(op);
  let name = t["name:zh-Hant"] || t["name:zh_TW"] || t.name || t["name:zh"] || "";
  if (!name) name = `${brand || op || ""}充電站`.trim() || "充電站";
  const fee = t.fee === "no" ? false : /^yes/.test(t.fee || "") ? true : null;
  const addr = [t["addr:city"], t["addr:district"], t["addr:street"], t["addr:housenumber"] ? t["addr:housenumber"] + (/^\d+$/.test(t["addr:housenumber"]) ? "號" : "") : ""].filter(Boolean).join("");
  const pay = Object.keys(t).filter(k => (k.startsWith("payment:") || k.startsWith("authentication:")) && t[k] === "yes").map(k => k.split(":")[1]);
  return {
    id: `osm:${e.type[0]}${e.id}`, src: "osm", name, lat, lng, conns, total: conns.reduce((s, c) => s + c.n, 0) || parseInt(t.capacity, 10) || null,
    operator: [brand, op].filter((x, i, a) => x && a.indexOf(x) === i).join(" / "), addr, hours: t.opening_hours || "",
    fee, rate: t.charge || t["charge:conditional"] || "", parkRate: t["parking:fee"] === "no" ? "停車免費" : "",
    phone: t.phone || t["contact:phone"] || "", web: t.website || t["contact:website"] || "", floors: t.level ? `${t.level} 樓` : "",
    restrict: t.access === "customers" ? "限顧客使用" : /^(private|no)$/.test(t.access || "") ? "私人／不開放" : "",
    access: t.access || "", isPublic: pubOp ? true : null, pay, photos: [], note: t.description || "", live: null,
    company: pubOp ? "" : brandOf(brand, op, t.name, t.website) || brand || op || "", appUrl: "",
  };
}

/* ---------- 資料：TDX 充電樁 ---------- */
const TDX = "https://tdx.transportdata.tw";
const CITIES = [
  ["Taipei", "臺北市", 25.0375, 121.5637], ["NewTaipei", "新北市", 25.012, 121.4657], ["Keelung", "基隆市", 25.1283, 121.7419],
  ["Taoyuan", "桃園市", 24.9937, 121.301], ["Hsinchu", "新竹市", 24.8138, 120.9675], ["HsinchuCounty", "新竹縣", 24.827, 121.0128],
  ["MiaoliCounty", "苗栗縣", 24.5602, 120.8214], ["Taichung", "臺中市", 24.1477, 120.6736], ["ChanghuaCounty", "彰化縣", 24.0809, 120.5385],
  ["NantouCounty", "南投縣", 23.9097, 120.6843], ["YunlinCounty", "雲林縣", 23.7092, 120.4313], ["Chiayi", "嘉義市", 23.4801, 120.4491],
  ["ChiayiCounty", "嘉義縣", 23.4518, 120.2555], ["Tainan", "臺南市", 22.9999, 120.227], ["Kaohsiung", "高雄市", 22.6273, 120.3014],
  ["PingtungCounty", "屏東縣", 22.6762, 120.4887], ["YilanCounty", "宜蘭縣", 24.757, 121.7533], ["HualienCounty", "花蓮縣", 23.9872, 121.6015],
  ["TaitungCounty", "臺東縣", 22.7583, 121.1444], ["PenghuCounty", "澎湖縣", 23.5655, 119.5793], ["KinmenCounty", "金門縣", 24.4321, 118.3171],
  ["LienchiangCounty", "連江縣", 26.1602, 119.9517],
];
const inTaiwan = c => c.lat > 21.7 && c.lat < 26.5 && c.lng > 118 && c.lng < 122.2;
function citiesFor(c, extra = 0) {
  if (!inTaiwan(c)) return [];
  const d = CITIES.map(x => [x, meters(c, { lat: x[2], lng: x[3] })]).sort((a, b) => a[1] - b[1]);
  return d.filter(([, m]) => m <= d[0][1] + 12000 + extra).slice(0, 3).map(([x]) => x[0]);
}
const tdx = { status: "idle", msg: "", base: {}, live: {} };
// 金鑰：本 App 自己的，或沿用同網站「找車位」已設定的
function tdxKeys() {
  const k = store.get("tdxKey", null); if (k && k.id && k.secret) return k;
  try { const p = JSON.parse(localStorage.getItem("pk_tdxKey")); if (p && p.id && p.secret) return { ...p, shared: true }; } catch {}
  return null;
}
async function tdxToken(force) {
  const k = tdxKeys(); if (!k) return null;
  const tok = store.get("tdxTok", null);
  if (!force && tok && tok.exp > Date.now() + 60e3 && tok.id === k.id) return tok.v;
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: k.id, client_secret: k.secret });
  const j = await fetchJSON(`${TDX}/auth/realms/TDXConnect/protocol/openid-connect/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }, 15000);
  store.set("tdxTok", { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, id: k.id });
  return j.access_token;
}
// TDX 基礎會員（免費）每支金鑰每分鐘最多 5 次：超過就排隊等待（找車位共用同一組金鑰時也一起計算）
const TDX_PER_MIN = 5;
async function tdxSlot() {
  for (;;) {
    let calls = [];
    try { calls = JSON.parse(localStorage.getItem("tdx_calls") || "[]").filter(t => Date.now() - t < 61e3); } catch {}
    if (calls.length < TDX_PER_MIN) { calls.push(Date.now()); localStorage.setItem("tdx_calls", JSON.stringify(calls)); return; }
    await new Promise(r => setTimeout(r, calls[0] + 61e3 - Date.now() + 200));
  }
}
async function tdxGet(path) {
  await tdxSlot();
  let tok = null;
  try { tok = await tdxToken(); } catch { const er = new Error("auth"); er.auth = true; throw er; }
  const go = t => fetchJSON(`${TDX}/api/basic/v1/EV/${path}${path.includes("?") ? "&" : "?"}%24format=JSON`, { headers: t ? { authorization: "Bearer " + t } : {} }, 30000);
  try { return await go(tok); }
  catch (e) { if (e.status === 401 && tok) return go(await tdxToken(true)); throw e; }
}
const tdxPath = code => code === "Freeway" ? "Freeway/ServiceArea" : `City/${code}`;
const arrOf = (j, k) => j?.[k] || (Array.isArray(j) ? j : []);
// 站點與充電槍基本資料：一天更新一次
async function tdxBase(code) {
  const mem = tdx.base[code];
  if (mem && Date.now() - mem.t < 12 * 3600e3) return mem;
  const cached = store.get("tdxB2_" + code, null);
  if (cached && Date.now() - cached.t < 86400e3) { tdx.base[code] = cached; return cached; }
  // 網站內建的 TDX 清單（不需金鑰）
  try {
    const st = await fetchJSON(`data/tdx/${code}.json`, {}, 15000);
    if (st?.stations?.length && Date.now() - st.t < 14 * 86400e3) { tdx.base[code] = st; return st; }
  } catch {}
  const sj = await tdxGet(`Station/${tdxPath(code)}`);
  const stations = arrOf(sj, "Stations").map(s => ({
    i: s.StationID, n: txt(s.StationName) || "充電站", y: +s.PositionLat, x: +s.PositionLon,
    a: txt(s.Location?.Address) || txt(s.Address), ds: txt(s.Description), op: s.OperationType, sp: s.Spaces, cp: s.ChargingPoints,
    c: (s.Connectors || []).map(c => [c.Type, c.Power, c.Quantity || 1]), h: txt(s.ServiceTime), pr: txt(s.ParkingRate), cr: txt(s.ChargingRate),
    f: txt(s.Floors), u: txt(s.UsageRestriction), ph: txt(s.Telephone), pu: (s.PhotoURLs || []).map(txt).filter(u => /^https?:/.test(u)).slice(0, 4),
    fw: txt(s.Location?.Freeway?.FreewayName || s.Location?.Freeway), oid: s.OperatorID || "",
  })).filter(s => s.y && s.x);
  // 每支充電槍的功率（PowerRating 例如「7KW」）與所屬站點，用來對應即時狀態
  const rec = { t: Date.now(), stations, conns: {} };
  tdx.base[code] = rec;
  saveBase(code, rec);
  return rec;
}
function saveBase(code, rec) {
  if (!store.set("tdxB2_" + code, rec)) {
    Object.keys(localStorage).filter(k => k.startsWith("ev_tdxB")).forEach(k => localStorage.removeItem(k));
    store.set("tdxB2_" + code, rec);
  }
}
// 充電槍清單（功率、營運商連結、對應即時狀態）：網站內建資料已包含；即時查詢時只在附近有站才查，節省免費會員每分鐘 5 次的額度
async function tdxConns(code) {
  const rec = tdx.base[code];
  if (!rec || rec.cx || Object.keys(rec.conns || {}).length) return;
  rec.cx = true;
  try {
    const cj = await tdxGet(`Connector/${tdxPath(code)}`);
    for (const c of arrOf(cj, "Connectors")) {
      if (!c.ConnectorID) continue;
      rec.conns[c.ConnectorID] = [c.StationID, c.Type, c.Power, parseFloat(String(c.PowerRating || "").replace(/[^\d.]/g, "")) || null];
      const url = [c.WebURL, c.iOSURL, c.AndroidURL].map(txt).find(u => /^https?:/.test(u));
      if (url) { const st = rec.stations.find(s => s.i === c.StationID && !s.ur); if (st) st.ur = url; }
    }
    saveBase(code, rec);
  } catch { rec.cx = false; }
}
// 即時充電槍狀態：1 閒置、2 使用中、3 故障
async function tdxLive(code, force) {
  const mem = tdx.live[code];
  if (!force && mem && Date.now() - mem.t < 55e3) return mem.map;
  if (force && mem && Date.now() - mem.t < 50e3) return mem.map;
  const j = await tdxGet(`ConnectorLiveStatus/${tdxPath(code)}`);
  const base = tdx.base[code];
  const map = {};
  for (const l of arrOf(j, "LiveStatuses")) {
    const bc = base?.conns?.[l.ConnectorID];
    const sid = bc?.[0] || l.StationID;
    if (!sid) continue;
    const m = map[sid] || (map[sid] = { list: [], t: 0 });
    const t = Date.parse(l.LastUpdateTime || "") || 0;
    m.list.push({ t: TDX_CT[l.ConnectorType ?? bc?.[1]] || "other", dc: (bc?.[2] ?? null) === 2 ? true : (bc?.[2] ?? null) === 1 ? false : null, kw: bc?.[3] || null, s: +l.ConnectorStatus || 0, pct: l.ChargedPercent ?? null });
    if (t > m.t) m.t = t;
  }
  tdx.live[code] = { t: Date.now(), map };
  return map;
}
// 營運商名稱（統一編號 → 商工登記公司名稱，由 data/build.py 產生）
let operatorsMap = {};
const operatorsReady = fetchJSON("data/operators.json", {}, 15000).then(j => { operatorsMap = j || {}; }).catch(() => {});
// 公司全名縮短：去掉「股份有限公司」「有限公司」「台灣分公司」、外商前綴
const shortCo = n => !n ? "" : n.replace(/^(英屬開曼群島商|英屬維京群島商|開曼群島商|薩摩亞商|香港商|新加坡商|美商|日商|德商|英商|法商|荷蘭商|韓商)/, "").replace(/(台灣|臺灣)?分公司$/, "").replace(/股份有限公司|有限公司/g, "").trim() || n;
function tdxItem(s, code, live) {
  // 接頭彙總：以站點資料的 Connectors 為主，補上充電槍清單裡的功率
  const kwBy = {};
  for (const [, c] of Object.entries(tdx.base[code]?.conns || {})) if (c[0] === s.i && c[3]) { const k = `${TDX_CT[c[1]] || "other"}|${c[2] === 2}`; kwBy[k] = Math.max(kwBy[k] || 0, c[3]); }
  const group = {};
  for (const [ty, pw, q] of s.c) {
    const t = TDX_CT[ty] || "other", dc = pw === 2 ? true : pw === 1 ? false : CT[t].dc ?? false;
    const k = `${t}|${dc}`;
    (group[k] ||= { t, dc, kw: kwBy[k] || null, n: 0 }).n += q;
  }
  if (!s.c.length && live) for (const l of live.list) { const k = `${l.t}|${!!l.dc}`; (group[k] ||= { t: l.t, dc: !!l.dc, kw: l.kw, n: 0 }).n++; }
  const conns = Object.values(group);
  return {
    id: `tdx:${code}:${s.i}`, src: "tdx", city: code, name: s.n, lat: s.y, lng: s.x, conns, total: conns.reduce((a, c) => a + c.n, 0) || s.cp || null,
    addr: s.a || (s.fw ? `國道 ${s.fw}` : ""), hours: s.h, fee: /免費/.test(s.cr) && !/元|\$/.test(s.cr) ? false : null,
    rate: s.cr, parkRate: s.pr, phone: s.ph, web: "", floors: s.f, restrict: s.u, access: "",
    isPublic: s.op === 1 || s.op === 2 ? true : s.op === 3 ? false : null, opType: s.op, pay: [], photos: s.pu, note: s.ds,
    spaces: s.sp, freeway: code === "Freeway", live: live ? { list: live.list, t: live.t || Date.now() } : null,
    company: brandOf(s.ur, s.n, s.ds, operatorsMap[s.oid]) || shortCo(operatorsMap[s.oid]), operator: operatorsMap[s.oid] || "", appUrl: s.ur || "",
  };
}
async function fetchTDXFor(codes, keep) {
  if (!tdxKeys() && store.get("tdxAnonFail", 0) > Date.now() - 3 * 3600e3) { tdx.status = "nokey"; tdx.msg = "未設定 TDX 金鑰"; return []; }
  await operatorsReady;
  const out = []; let ok = 0, lastErr = null;
  for (const code of codes) {
    try {
      const base = await tdxBase(code);
      const near = base.stations.filter(keep);
      // 即時狀態不在這裡等（免費會員每分鐘 5 次，排隊可能要一分鐘）：先列出站點，載入完成後再由 refreshLive 補上
      if (near.length) await tdxConns(code);
      const lm = tdx.live[code], live = lm && Date.now() - lm.t < 120e3 ? lm.map : {};
      for (const s of near) out.push(tdxItem(s, code, live[s.i]));
      ok++;
    } catch (e) { lastErr = e; }
  }
  if (ok) { tdx.status = "ok"; tdx.msg = tdxKeys() ? "TDX 已連線" : "TDX（未登入，次數有限）"; store.del("tdxAnonFail"); }
  else if (codes.length) {
    tdx.status = "err";
    tdx.msg = lastErr?.auth ? "TDX 金鑰驗證失敗，請到「更多」檢查" : lastErr?.status === 429 ? "TDX 今日查詢次數已達上限" : lastErr?.status === 401 || lastErr?.status === 403 ? "TDX 需要金鑰" : "TDX 暫時連不上";
    if (!tdxKeys()) store.set("tdxAnonFail", Date.now());
  }
  return out;
}
function fetchTDX(c, r) {
  if (!inTaiwan(c)) { tdx.status = "outside"; tdx.msg = "不在台灣，無即時資料"; return Promise.resolve([]); }
  const codes = citiesFor(c, r);
  // 國道服務區另成一組資料，一併查詢
  codes.push("Freeway");
  return fetchTDXFor(codes, s => meters(c, { lat: s.y, lng: s.x }) <= r);
}

/* 合併：同一站在 OSM 與 TDX 都有時，以 TDX 為主，補上 OSM 的品牌、營業時間、接頭功率 */
function merge(osm, tdxItems, ocm = []) {
  const res = [...tdxItems];
  const into = (o, pool) => {
    let best = null, bd = 1e9;
    for (const t of pool) { const d = meters(o, t); if (d < bd) { bd = d; best = t; } }
    return best && bd < 70 ? best : null;
  };
  for (const o of [...osm, ...ocm]) {
    const best = into(o, o.src === "ocm" ? res : tdxItems);
    if (best) {
      if (!best.company && o.company) best.company = o.company;
      if (!best.appUrl && o.appUrl) best.appUrl = o.appUrl;
      if (!best.rate && o.rate) best.rate = o.rate;
      if (!best.addr && o.addr) best.addr = o.addr;
      if (!best.operator) best.operator = o.operator;
      if (!best.hours) best.hours = o.hours;
      if (!best.web) best.web = o.web;
      if (!best.phone) best.phone = o.phone;
      if (best.fee == null) best.fee = o.fee;
      if (!best.pay.length) best.pay = o.pay;
      for (const c of best.conns) if (!c.kw) { const m = o.conns.find(x => x.t === c.t && x.kw); if (m) c.kw = m.kw; }
      if (!best.conns.length) { best.conns = o.conns; best.total = o.total; }
      continue;
    }
    res.push(o);
  }
  for (const x of res) finish(x);
  return res;
}
function finish(x) {
  x.hasDC = x.conns.some(c => c.dc); x.hasAC = x.conns.some(c => c.dc === false);
  x.maxKw = Math.max(0, ...x.conns.map(c => c.kw || 0), ...(x.live?.list || []).map(l => l.kw || 0)) || null;
  if (!x.hasDC && x.maxKw > 22) x.hasDC = true;
  return x;
}

/* ---------- 載入 ---------- */
let loadSeq = 0;
async function load(opts = {}) {
  const seq = ++loadSeq;
  const c = { ...center() };
  if (!opts.keepRadius) { state.radius = state.userRadius; state.autoExpanded = false; }
  state.loading = true; state.err = ""; state.center = c; state.more = 0;
  render();
  const r = state.radius;
  const tdxP = fetchTDX(c, r);
  const [o, oc] = await Promise.allSettled([fetchOSM(c, r), fetchOCM(c, r)]);
  if (seq !== loadSeq) return;
  const osm = o.status === "fulfilled" ? o.value : [], ocm = oc.status === "fulfilled" ? oc.value : [];
  // 先顯示 OpenStreetMap／Open Charge Map 的結果，TDX（可能因每分鐘次數限制要排隊）回來再補上
  let tdxDone = false;
  setTimeout(() => {
    if (tdxDone || seq !== loadSeq) return;
    state.all = markDup(merge(osm, [], ocm).concat(myNear(c, r))); state.all.forEach(x => x.d = meters(c, x));
    state.loading = false; state.tdxPending = true; render();
  }, 1500);
  const t = await Promise.allSettled([tdxP]).then(a => a[0]);
  tdxDone = true; state.tdxPending = false;
  if (seq !== loadSeq) return;
  const tdxs = t.status === "fulfilled" ? t.value : [];
  state.ocmErr = oc.status === "rejected";
  state.osmErr = o.status === "rejected";
  if (o.status === "rejected" && !tdxs.length && !ocm.length) state.err = navigator.onLine ? "充電站資料暫時連不上（OpenStreetMap 伺服器忙碌" + (tdx.status === "ok" ? "" : "，TDX 也" + (tdxKeys() ? "連不上" : "需要金鑰")) + "），請稍後按「重試」" : "目前離線，無法查詢";
  state.all = markDup(merge(osm, tdxs, ocm).concat(myNear(c, r)));
  state.all.forEach(x => x.d = meters(c, x));
  state.loading = false; state.loadedAt = Date.now(); state.loadCenter = c; state.fetchR = r;
  setTimeout(refreshLive, 50);
  if (!state.err) store.set("lastList", { t: state.loadedAt, c, r, all: state.all.slice(0, 150) });
  // 範圍內太少：自動擴大一次
  const near = state.all.filter(x => x.d <= r && visible(x)).length;
  const next = RADII.find(x => x > r);
  if (near < 3 && next && next <= 10000 && !state.err && !opts.noExpand) {
    state.radius = next; state.autoExpanded = true; syncControls();
    return load({ keepRadius: true });
  }
  render();
}
async function refreshLive() {
  if (state.loading || !state.all.some(x => x.src === "tdx") || document.hidden || !navigator.onLine) return;
  const codes = [...new Set(state.all.filter(x => x.src === "tdx").map(x => x.city))];
  for (const code of codes) {
    try {
      const live = await tdxLive(code, true);
      for (const x of state.all) if (x.city === code) { const sid = x.id.split(":").slice(2).join(":"); const l = live[sid]; if (l) x.live = { list: l.list, t: l.t || Date.now() }; }
    } catch {}
  }
  render(true);
}

/* ---------- 篩選與排序 ---------- */
// 依費用排序：換算成每度約多少錢（每分／每小時以該站功率估算），沒有費率的排最後
function priceKey(x) {
  const ri = rateInfo(x); if (!ri) return 1e6; if (ri.free) return 0;
  const f = state.filters, want = f.has("dc") && !f.has("ac") ? "dc" : f.has("ac") && !f.has("dc") ? "ac" : null;
  const p = (want ? ri[want] : null) ?? ri.best;
  if (ri.unit === "kwh") return p;
  const kw = Math.min(x.maxKw || (x.hasDC ? 60 : 7), x.hasDC ? car.dcKw : car.acKw) * (x.hasDC ? .7 : .9);
  return ri.unit === "min" ? p * 60 / kw : p / kw;
}
const fitsCar = x => car.conns.length && x.conns.some(c => car.conns.includes(c.t));
const visible = x => settings.showUnknown || x.conns.length || x.live;
function connOk(c) {
  const f = state.filters;
  if (f.has("mine") && car.conns.length && !car.conns.includes(c.t)) return false;
  if (f.has("dc") && !f.has("ac") && !c.dc) return false;
  if (f.has("ac") && !f.has("dc") && c.dc !== false) return false;
  return true;
}
// 即時狀態（依篩選條件只計算相關的槍）
function liveOf(x) {
  if (!x.live?.list?.length) return null;
  const list = x.live.list.filter(l => l.t === "other" || connOk({ t: l.t, dc: l.dc ?? CT[l.t]?.dc ?? null }));
  const use = list.length ? list : x.live.list;
  const r = { free: 0, busy: 0, fault: 0, total: use.length, t: x.live.t };
  for (const l of use) l.s === 1 ? r.free++ : l.s === 2 ? r.busy++ : l.s === 3 ? r.fault++ : 0;
  return r;
}
function filtered(list = state.all, ignoreRadius, opIgnore) {
  const f = state.filters, favs = store.get("favs", {});
  let out = list.filter(x => (ignoreRadius || x.d <= state.radius) && visible(x));
  if (f.has("mine") && car.conns.length) out = out.filter(x => !x.conns.length || fitsCar(x));
  if (f.has("dc") && !f.has("ac")) out = out.filter(x => x.hasDC);
  if (f.has("ac") && !f.has("dc")) out = out.filter(x => x.hasAC);
  if (f.has("avail")) out = out.filter(x => liveOf(x)?.free > 0);
  if (f.has("open")) out = out.filter(x => isOpen(x.hours) !== false);
  if (f.has("free")) out = out.filter(x => x.fee === false);
  if (f.has("public")) out = out.filter(x => x.isPublic);
  if (state.op && !opIgnore) out = out.filter(x => state.op === "_private" ? isPrivate(x) : state.op === "_public" ? x.isPublic : x.company === state.op);
  if (f.has("fav")) out = out.filter(x => favs[x.id]);
  const key = x => x.along ?? x.d;
  const by = {
    dist: (a, b) => key(a) - key(b),
    avail: (a, b) => (liveOf(b)?.free ?? -1) - (liveOf(a)?.free ?? -1) || key(a) - key(b),
    power: (a, b) => (b.maxKw || 0) - (a.maxKw || 0) || key(a) - key(b),
    price: (a, b) => priceKey(a) - priceKey(b) || key(a) - key(b),
  }[state.sort] || ((a, b) => key(a) - key(b));
  const penalty = x => { const l = liveOf(x); return (isOpen(x.hours) === false ? 2 : 0) + (l && l.free === 0 ? 1 : 0); };
  return out.sort((a, b) => penalty(a) - penalty(b) || by(a, b));
}

/* ---------- 充電費用：從費率文字整理出每度／每分／每小時價格 ---------- */
// TDX 的費率是各營運商自填的文字，例如「計度/固定/快充12元每度, 計度/固定/慢充 8 元每度」「計分/5 元每分」「計時/每30分鐘20元」
const N = "(\\d+(?:\\.\\d+)?)";
const RATE_RE = [
  ["kwh", new RegExp(`${N}度電?${N}元`, "g"), m => m[2] / m[1]],
  ["kwh", new RegExp(`${N}元\\/${N}度`, "g"), m => m[1] / m[2]],
  ["kwh", new RegExp(`${N}元(?:DC|AC)?(?:\\d+(?:\\.\\d+)?kW)?(?:\\/|每|一)?(?:每)?度`, "gi"), m => +m[1]],
  ["kwh", new RegExp(`(?:每|一)度電?${N}元`, "g"), m => +m[1]],
  ["kwh", new RegExp(`(?:\\$|NT\\$?)${N}(?:元)?\\/(?:度|kWh)`, "gi"), m => +m[1]],
  ["kwh", new RegExp(`${N}元\\/kWh`, "gi"), m => +m[1]],
  ["hr", new RegExp(`每半小時收?${N}元`, "g"), m => m[1] * 2],
  ["min", new RegExp(`每${N}分鐘?${N}元`, "g"), m => m[2] / m[1]],
  ["min", new RegExp(`${N}元(?:\\/|每)(?:每)?分`, "g"), m => +m[1]],
  ["min", new RegExp(`每分鐘?${N}元`, "g"), m => +m[1]],
  ["hr", new RegExp(`${N}元(?:\\/|每)${N}(?:小)?時`, "g"), m => m[1] / m[2]],
  ["hr", new RegExp(`${N}元(?:\\/|每)(?:每)?(?:小時|時)`, "g"), m => +m[1]],
  ["hr", new RegExp(`每小時${N}元`, "g"), m => +m[1]],
];
const RATE_MAX = { kwh: 40, min: 30, hr: 300 };
const rateCache = new Map();
function parseRate(text) {
  if (!text) return null;
  if (rateCache.has(text)) return rateCache.get(text);
  const r = { free: false, kwh: { dc: [], ac: [], any: [] }, min: { dc: [], ac: [], any: [] }, hr: { dc: [], ac: [], any: [] } };
  let zero = false;
  const t = text.replace(/\d{1,2}[:：]\d{2}/g, "").replace(/\s+/g, "").replace(/[：:](?=\d+元)/g, "");
  // 依逗號、分號分段，每段看是快充還是慢充
  let ctx = "any", prevPrice = false;
  for (const seg of t.split(/[,，;；、。]|(?=計[度分時])/)) {
    if (!seg || /久佔|佔位|占位|逾時|停車費/.test(seg)) continue; // 久佔費、停車費不算充電費
    // 「AC/計度/…」這種前綴單獨成段時，沿用到下一段；前一段已有價格才重設
    if (/超快充|快充|DC|直流/i.test(seg)) ctx = "dc"; else if (/慢充|AC|交流/i.test(seg)) ctx = "ac"; else if (/^計/.test(seg) && prevPrice) ctx = "any";
    prevPrice = /\d元/.test(seg);
    // 一段內同時有快充與慢充（「慢充8元每度/快充12元每度」）時，再細分
    const parts = /快充.*慢充|慢充.*快充/.test(seg) ? seg.split(/(?=超快充|快充|慢充)/) : [seg];
    for (const part of parts) {
      const c = /快充|DC|直流/i.test(part) ? "dc" : /慢充|AC|交流/i.test(part) ? "ac" : ctx;
      const used = [];
      const bare = /^計度/.test(part) ? "kwh" : /^計分/.test(part) ? "min" : null;
      for (const [u, re, f] of RATE_RE) {
        for (const m of part.matchAll(re)) {
          if (used.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
          const v = f(m);
          if (v === 0) zero = true;
          if (v > 0 && v <= RATE_MAX[u]) { r[u][c].push(Math.round(v * 100) / 100); used.push([m.index, m.index + m[0].length]); }
        }
      }
      // 「計度/尖峰/07:00-22:00 10元」沒寫單位：依開頭的計度／計分判斷
      if (bare && !used.length) for (const m of part.matchAll(new RegExp(`(?<![\\d:])${N}元`, "g"))) { const v = +m[1]; if (v > 0 && v <= RATE_MAX[bare]) r[bare][c].push(v); }
    }
  }
  const any = ["kwh", "min", "hr"].some(u => r[u].dc.length + r[u].ac.length + r[u].any.length);
  if (!any && (zero || /免費|不收費|免收|尚未收費/.test(t))) r.free = true;
  const out = any || r.free ? r : null;
  rateCache.set(text, out);
  return out;
}
const UNIT_ZH = { kwh: "元/度", min: "元/分", hr: "元/時" };
const fmtP = v => (Math.round(v * 10) / 10).toString();
const range = a => { const lo = Math.min(...a), hi = Math.max(...a); return lo === hi ? fmtP(lo) : `${fmtP(lo)}–${fmtP(hi)}`; };
// 給卡片與詳細頁用的簡短說明；want = "dc"／"ac" 時優先列出那一種
function rateInfo(x) {
  if (x.fee === false && !x.rate) return { short: "免費", lines: ["免費"], free: true, best: 0 };
  const r = parseRate(x.rate);
  if (!r) return null;
  if (r.free) return { short: "免費", lines: ["免費"], free: true, best: 0 };
  const lines = [];
  let short = "", best = null, unit = null, dcP = null, acP = null;
  for (const u of ["kwh", "min", "hr"]) {
    const g = r[u]; if (!g.dc.length && !g.ac.length && !g.any.length) continue;
    unit ||= u;
    const dc = g.dc.length ? g.dc : [], ac = g.ac.length ? g.ac : [], an = g.any;
    if (dc.length) lines.push(`快充 ${range(dc)} ${UNIT_ZH[u]}`);
    if (ac.length) lines.push(`慢充 ${range(ac)} ${UNIT_ZH[u]}`);
    if (an.length) lines.push(`${dc.length || ac.length ? "其他時段 " : ""}${range(an)} ${UNIT_ZH[u]}`);
    if (u === unit) {
      const all = [...dc, ...ac, ...an];
      short = dc.length && ac.length ? `快充 ${range(dc)}・慢充 ${range(ac)} ${UNIT_ZH[u]}` : `${range(all)} ${UNIT_ZH[u]}`;
      best = Math.min(...all);
      dcP = dc.length ? Math.min(...dc) : null; acP = ac.length ? Math.min(...ac) : null;
      if (!dcP && !acP) dcP = acP = Math.min(...an);
      else { if (!dcP && an.length) dcP = Math.min(...an); if (!acP && an.length) acP = Math.min(...an); }
    }
  }
  const multi = /尖峰|離峰|時段/.test(x.rate);
  return { short: short + (multi ? "（分時段）" : ""), lines, unit, best, dc: dcP, ac: acP, multi };
}

/* ---------- 畫面：卡片 ---------- */
function availCls(l) { if (!l) return "p"; if (l.free > 0) return l.free === 1 && l.total > 2 ? "warn" : "ok"; return l.fault === l.total ? "bad" : "warn"; }
function availBox(x) {
  const l = liveOf(x);
  if (l) {
    if (l.free > 0) return `<div class="avail ${availCls(l)}"><div class="n">${l.free}<small>/${l.total}</small></div><div class="u">槍可用</div></div>`;
    return `<div class="avail ${availCls(l)}"><div class="n">${l.fault === l.total ? "!" : "滿"}</div><div class="u">${l.fault === l.total ? "故障中" : "全部使用中"}</div></div>`;
  }
  return `<div class="avail p" title="這個充電站沒有提供即時狀態"><div class="n">${x.maxKw ? Math.round(x.maxKw) : "⚡"}${x.maxKw ? "<small>kW</small>" : ""}</div><div class="u">${x.total ? `${x.total} 槍 · ` : ""}無即時</div></div>`;
}
function connChips(x, full) {
  if (!x.conns.length) return `<span class="conn ac" style="background:var(--surface-2);color:var(--muted)">接頭未註明</span>`;
  const cs = [...x.conns].sort((a, b) => (b.dc ? 1 : 0) - (a.dc ? 1 : 0) || (b.kw || 0) - (a.kw || 0));
  return cs.map(c => {
    const fit = car.conns.includes(c.t);
    return `<span class="conn ${c.dc ? "dc" : "ac"}${fit ? " fit" : ""}" title="${fit ? "適合我的車" : ""}">${c.dc ? "快充" : "慢充"} ${esc(CT[c.t].n)}${c.kw ? ` <i>${Math.round(c.kw)}kW</i>` : ""}${full || c.n > 1 ? ` <i>×${c.n}</i>` : ""}</span>`;
  }).join("");
}
function tagsOf(x) {
  const t = [];
  const o = isOpen(x.hours);
  if (o === true) t.push(`<span class="tag g">營業中</span>`); else if (o === false) t.push(`<span class="tag r">休息中</span>`);
  if (x.fee === false) t.push(`<span class="tag g">免費</span>`);
  if (x.isPublic) t.push(`<span class="tag b">公有</span>`);
  else if (isPrivate(x)) t.push(`<span class="tag">民營</span>`);
  if (x.freeway) t.push(`<span class="tag b">國道服務區</span>`);
  if (x.restrict) t.push(`<span class="tag w">${esc(x.restrict.length > 12 ? x.restrict.slice(0, 12) + "…" : x.restrict)}</span>`);
  if (x.live) t.push(`<span class="tag g">即時</span>`);
  return t.join("");
}
function cardHTML(x, i) {
  const favs = store.get("favs", {});
  const sub = x.along != null ? `偏離 ${fmtDist(x.off)}` : state.dest ? "距目的地" : x.d < 1500 ? `步行 ${Math.max(1, Math.round(x.d * 1.3 / 75))} 分` : `開車約 ${Math.max(1, Math.round(x.d * 1.4 / 1000 / 30 * 60))} 分`;
  const main = x.along != null ? `<span class="along">沿途 ${fmtDist(x.along)}</span>` : fmtDist(x.d);
  return `<article class="card${state.sel === x.id ? " sel" : ""}" data-id="${esc(x.id)}" tabindex="0">
    ${i < 3 && x.along == null ? `<span class="rank">${i + 1}</span>` : ""}
    ${availBox(x)}
    <div class="cbody">
      <div class="ctitle"><span>${esc(x.name)}</span>${favs[x.id] ? `<span class="fav" aria-label="已收藏">★</span>` : ""}</div>
      ${companyLabel(x) ? `<div class="co">${x.company || x.opType === 3 ? "🏢" : "🏛"} ${esc(companyLabel(x))}</div>` : ""}
      <div class="meta">${x.addr ? `<span>${esc(x.addr)}</span>` : ""}</div>
      <div class="conns">${connChips(x)}</div>
      ${(() => { const ri = rateInfo(x); return ri ? `<div class="price${ri.free ? " free" : ""}">💲 ${esc(ri.short)}</div>` : ""; })()}
      <div class="tags">${x.dup ? `<span class="tag g">✓ 官方已收錄，可刪除這筆</span>` : x.src === "my" ? `<span class="tag">我新增的</span>` : ""}${tagsOf(x)}</div>
    </div>
    <div class="cside">
      <div class="dist">${main}<small>${sub}</small></div>
      <button class="go" data-go="${esc(x.id)}" aria-label="導航到 ${esc(x.name)}">${ico("nav")}</button>
    </div>
  </article>`;
}
function bindCards(root) {
  root.querySelectorAll(".card").forEach(el => {
    el.onclick = e => { const g = e.target.closest("[data-go]"); if (g) { e.stopPropagation(); openNav(findItem(g.dataset.go)); return; } openDetail(el.dataset.id); };
    el.onkeydown = e => { if (e.key === "Enter") openDetail(el.dataset.id); };
  });
}

/* ---------- 畫面：附近清單 ---------- */
function renderList() {
  const v = $("#vList");
  if (state.loading && !state.all.length) { v.innerHTML = '<div class="skel"></div>'.repeat(5); return; }
  const list = filtered(); state.shown = list;
  const notes = [];
  if (state.locErr === "denied" && !state.dest) notes.push(`<div class="note warn">${ico("info")}<div>未取得定位，距離以${state.posTime ? "上次位置" : DEFAULT_POS.name}計算。也可以在上方搜尋地點。</div><div class="acts"><button class="btn sm" data-act="lochelp">開啟定位</button></div></div>`);
  if (state.filters.has("mine") && !car.conns.length) notes.push(`<div class="note">${ico("info")}<div>還沒設定您的車使用哪種接頭，所以「適合我的車」暫時不會篩選。</div><div class="acts"><button class="btn sm pri" data-act="car">設定我的車</button></div></div>`);
  if (state.err) notes.push(`<div class="note warn">${ico("info")}<div>${esc(state.err)}</div><div class="acts"><button class="btn sm" data-act="retry">重試</button></div></div>`);
  if (state.autoExpanded) notes.push(`<div class="note">${ico("info")}<div>原本範圍內充電站太少，已自動擴大到 ${fmtDist(state.radius)}。</div></div>`);
  if ((tdx.status === "nokey" || (tdx.status === "err" && !tdxKeys())) && inTaiwan(center()) && !store.get("hideTdxTip", false))
    notes.push(`<div class="note warn">${ico("key")}<div><b>台灣大部分充電站資料來自交通部 TDX。</b>到「更多」填入免費的 TDX 金鑰（約 3 分鐘申請），就能看到更多充電站與即時空槍數。</div><div class="acts"><button class="btn sm pri" data-act="tdx">去設定</button><button class="btn sm" data-act="hidetdx">不再顯示</button></div></div>`);
  if (!list.length && !state.loading) {
    const hidden = state.all.filter(x => x.d <= state.radius).length;
    const opName = state.op === "_private" ? "民營" : state.op === "_public" ? "公有" : state.op;
    const nextR = RADII.find(r => r > state.radius);
    v.innerHTML = notes.join("") + `<div class="empty">${ico("bolt")}<h3>${hidden ? "沒有符合篩選條件的充電站" : "這附近找不到充電站資料"}</h3>
      <p>${hidden ? `範圍內有 ${hidden} 個充電站，但被篩選條件隱藏了${opName ? `（目前只看「${esc(opName)}」）` : ""}。` : "可以擴大範圍，或搜尋其他地點。"}</p>
      <p class="dim">資料來源狀態：OpenStreetMap ${state.osmErr ? "❌ 連不上" : srcState.osm ? `✅（${srcState.osm}）` : "—"} · TDX ${tdx.status === "ok" ? "✅" : tdx.status === "outside" ? "—" : `❌ ${esc(tdx.msg || "")}`}${store.get("ocmKey", "") ? ` · Open Charge Map ${state.ocmErr ? "❌" : "✅"}` : ""}</p>
      ${!hidden && !state.err ? `<div class="btns" style="max-width:380px;margin:12px auto 0"><button class="btn" data-act="retry">重試</button></div>` : ""}
      <div class="btns" style="max-width:380px;margin:16px auto 0">
        ${hidden ? `<button class="btn pri" data-act="clear">清除篩選</button>` : ""}
        ${nextR ? `<button class="btn ${hidden ? "" : "pri"}" data-act="wider">擴大到 ${fmtDist(nextR)}</button>` : ""}
        <a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent("電動車充電站")}/@${center().lat},${center().lng},14z">在 Google 地圖找</a>
      </div></div>`;
  } else {
    const max = 40 + state.more;
    v.innerHTML = notes.join("") + list.slice(0, max).map(cardHTML).join("") +
      (list.length > max ? `<button class="btn block" data-act="more">顯示更多（還有 ${list.length - max} 個）</button>` : "") +
      `<p class="dim" style="text-align:center;margin:14px 0 4px">綠色數字＝現在可用的充電槍；藍色＝最大功率（該站沒有即時資料）<br><span class="conn dc">快充 DC</span> <span class="conn ac">慢充 AC</span> 外框＝適合我的車<br>資料：交通部 TDX、© OpenStreetMap contributors · 實際狀況以現場為準</p>`;
  }
  bindCards(v);
  bindActs(v);
}
function bindActs(root) {
  root.querySelectorAll("[data-act]").forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === "lochelp") openLocHelp();
    else if (a === "car") switchTab("Car");
    else if (a === "retry") load();
    else if (a === "tdx") { switchTab("More"); setTimeout(() => $("#tdxSec")?.scrollIntoView({ behavior: "smooth" }), 60); }
    else if (a === "hidetdx") { store.set("hideTdxTip", true); renderList(); }
    else if (a === "clear") { state.filters.clear(); state.op = ""; saveFilters(); syncControls(); render(); }
    else if (a === "wider") setRadius(RADII.find(r => r > state.radius));
    else if (a === "more") { state.more += 40; renderList(); }
  });
}
function setStatus() {
  const s = $("#status");
  if (state.loading) { s.textContent = `搜尋${state.dest ? "目的地" : ""}附近的充電站…`; return; }
  if (state.tdxPending) { s.innerHTML = `<b>${state.shown.length}</b> 站 · 正在向交通部 TDX 查詢更多充電站…`; return; }
  const list = state.shown;
  const free = list.reduce((a, x) => a + (liveOf(x)?.free || 0), 0), live = list.filter(x => x.live).length;
  const parts = [`<b>${list.length}</b> 站`, `${fmtDist(state.radius)} 內`];
  if (live) parts.push(`<span class="live">即時 ${free} 槍可用</span>`);
  else if (tdx.status === "err" && inTaiwan(center())) parts.push(esc(tdx.msg));
  if (state.loadedAt) parts.push(`${hhmm(state.loadedAt)} 更新`);
  s.innerHTML = parts.join(" · ");
}
// 營運商選單：列出目前範圍內出現的公司與站數
function syncOps() {
  const sel = $("#opSel"); if (!sel) return;
  const base = filtered(state.all, false, true);
  const cnt = {};
  for (const x of base) if (x.company) cnt[x.company] = (cnt[x.company] || 0) + 1;
  const priv = base.filter(isPrivate).length, pub = base.filter(x => x.isPublic).length;
  const opts = [["", `全部營運商`], ["_private", `只看民營（${priv}）`], ["_public", `只看公有（${pub}）`], ...Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, `${k}（${n}）`])];
  if (state.op && !opts.some(o => o[0] === state.op)) opts.push([state.op, `${state.op}（0）`]);
  sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
  sel.value = state.op;
  sel.closest(".chip").classList.toggle("on", !!state.op);
}
function render(quiet) {
  renderList(); setStatus(); syncOps();
  if (map) renderMap(quiet);
}

/* ---------- 詳細資料 ---------- */
const findItem = id => state.all.find(x => x.id === id) || (id.startsWith("my:") ? myStations().find(x => x.id === id) : null) || state.route?.stations?.find(x => x.id === id) || store.get("favs", {})[id] || null;
function navUrl(x, app = settings.nav) {
  const ll = `${x.lat},${x.lng}`;
  if (app === "apple") return `https://maps.apple.com/?daddr=${ll}&dirflg=d&q=${encodeURIComponent(x.name || "")}`;
  if (app === "waze") return `https://waze.com/ul?ll=${ll}&navigate=yes`;
  return `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`;
}
function openNav(x) { if (x) window.open(navUrl(x), "_blank", "noopener"); }
const STATUS_ZH = { 1: ["可使用", "var(--ok)"], 2: ["使用中", "var(--warn)"], 3: ["故障", "var(--bad)"], 0: ["未知", "var(--na)"] };
function openDetail(id) {
  const x = findItem(id); if (!x) return;
  if (!x.hasDC && !x.hasAC && x.conns) finish(x);
  state.sel = id;
  const favs = store.get("favs", {}), l = liveOf(x);
  const me = state.pos && state.posReal ? meters(state.pos, x) : null;
  const dist = x.d ?? (state.pos ? meters(state.pos, x) : null);
  const o = isOpen(x.hours);
  // 每種接頭一列：規格、功率、數量、即時狀態
  const rows = x.conns.length ? [...x.conns].sort((a, b) => (b.dc ? 1 : 0) - (a.dc ? 1 : 0)).map(c => {
    const ls = (x.live?.list || []).filter(q => q.t === c.t && (q.dc == null || q.dc === c.dc));
    const fr = ls.filter(q => q.s === 1).length;
    const fit = car.conns.includes(c.t);
    return `<tr><td><span class="conn ${c.dc ? "dc" : "ac"}${fit ? " fit" : ""}">${c.dc ? "快充" : "慢充"} ${esc(CT[c.t].n)}</span>${fit ? ` <span class="dim">✓ 我的車</span>` : ""}<div class="dim" style="margin-top:3px">${c.kw ? `${Math.round(c.kw)} kW · ` : ""}${c.n} 槍</div></td>
      <td class="st">${ls.length ? `<span style="color:${fr ? "var(--ok)" : "var(--warn)"}">${fr} 可用</span><div class="dots" style="margin-top:4px">${ls.map(q => `<i style="background:${STATUS_ZH[q.s]?.[1] || "var(--na)"}" title="${STATUS_ZH[q.s]?.[0] || ""}"></i>`).join("")}</div>` : `<span class="dim">無即時</span>`}</td></tr>`;
  }).join("") : `<tr><td class="dim">這個站沒有註明接頭規格</td></tr>`;
  const kv = [];
  if (x.addr) kv.push(["地址", esc(x.addr)]);
  const ri = rateInfo(x);
  if (x.rate) kv.push(["充電費", `${ri && !ri.free ? `<b>${ri.lines.map(esc).join("<br>")}</b>${ri.multi ? `<br><span class="dim">依時段不同（尖峰／離峰）</span>` : ""}<br><span class="dim">${esc(x.rate)}</span>` : esc(x.rate)}`]);
  else if (x.fee === false) kv.push(["充電費", "免費"]);
  else kv.push(["充電費", `<span class="dim">沒有提供，請以營運商 App 或現場公告為準</span>`]);
  if (x.parkRate) kv.push(["停車費", esc(x.parkRate)]);
  if (x.hours) kv.push(["營業", `${esc(hoursZh(x.hours))}${o === true ? ' <span class="tag g">營業中</span>' : o === false ? ' <span class="tag r">休息中</span>' : ""}`]);
  if (x.floors) kv.push(["樓層", esc(x.floors)]);
  if (x.spaces) kv.push(["充電車位", `${x.spaces} 格`]);
  const co = companyLabel(x);
  if (co || x.operator) kv.push(["營運公司", `<b>${esc(co || x.operator)}</b>${x.operator && x.operator !== co && !co.includes(x.operator) ? `<br><span class="dim">${esc(x.operator)}</span>` : ""}${x.appUrl ? `<br><a href="${esc(x.appUrl)}" target="_blank" rel="noopener">開啟營運商 App／網站</a>` : ""}`]);
  if (x.opType) kv.push(["性質", { 1: "公辦民營", 2: "公辦公營", 3: "民營" }[x.opType] || ""]);
  if (x.restrict) kv.push(["使用限制", esc(x.restrict)]);
  if (x.pay?.length) kv.push(["付款／啟動", esc(x.pay.map(p => ({ cash: "現金", credit_cards: "信用卡", contactless: "感應支付", app: "App", membership_card: "會員卡", nfc: "NFC", easycard: "悠遊卡", ipass: "一卡通", none: "免認證", debit_cards: "金融卡", phone_call: "電話", short_message: "簡訊" }[p] || p)).join("、"))]);
  if (x.note) kv.push(["說明", esc(x.note)]);
  if (x.phone) kv.push(["電話", `<a href="tel:${esc(x.phone.replace(/[^\d+]/g, ""))}">${esc(x.phone)}</a>`]);
  if (x.web) kv.push(["網站", `<a href="${esc(x.web)}" target="_blank" rel="noopener">開啟</a>`]);
  openSheet(`
    <div class="shead"><h2>${esc(x.name)}</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    ${x.dup ? `<div class="sec notice"><b>✓ 官方資料已收錄這個站</b><div class="dim" style="margin:4px 0 10px">「${esc(x.dup.name)}」（${{ tdx: "交通部 TDX", osm: "OpenStreetMap", ocm: "Open Charge Map" }[x.dup.src]}，相距 ${x.dup.d} m）有即時空槍數與正式資料。確認是同一個站，就可以刪除自己新增的這筆。</div>
      <div class="btns"><button class="btn" id="dDupView">看官方資料</button><button class="btn pri" id="dDupDel">刪除我新增的</button></div></div>` : ""}
    <div class="sec">
      <div class="big">
        ${l ? `<div><div class="n" style="color:${l.free ? "var(--ok)" : l.fault === l.total ? "var(--bad)" : "var(--warn)"}">${l.free ? l.free : l.fault === l.total ? "故障" : "滿"}</div><div class="dim">${l.free ? `槍可用／共 ${l.total} 槍` : l.fault === l.total ? "全部故障" : `全部使用中（共 ${l.total} 槍）`}</div></div>`
            : `<div><div class="n" style="color:var(--brand)">${x.maxKw ? Math.round(x.maxKw) + '<span style="font-size:.5em">kW</span>' : "⚡"}</div><div class="dim">${x.maxKw ? "最大功率 · " : ""}無即時狀態</div></div>`}
        <div style="margin-left:auto;text-align:right">
          ${dist != null ? `<div class="dist" style="font-size:1.35rem">${fmtDist(dist)}</div>` : ""}
          <div class="dim">${x.along != null ? `沿途第 ${fmtDist(x.along)}，偏離路線 ${fmtDist(x.off)}` : state.dest ? "距目的地" : "直線距離"}</div>
          ${state.dest && me != null ? `<div class="dim">距你 ${fmtDist(me)}</div>` : ""}
        </div>
      </div>
      ${l ? `<div class="dim" style="margin-top:8px">即時狀態更新於 ${ago(l.t)}${l.fault ? ` · ${l.fault} 槍故障` : ""}</div>` : ""}
    </div>
    <div class="btns" style="margin-bottom:10px">
      <button class="btn pri" id="dNav">${ico("nav")}開始導航</button>
      <button class="btn" id="dFav">${ico("star")}${favs[x.id] ? "取消收藏" : "收藏"}</button>
    </div>
    <div class="sec"><h4>充電槍</h4><table class="ctable">${rows}</table></div>
    ${kv.length || tagsOf(x) ? `<div class="sec"><div class="tags" style="margin:0 0 ${kv.length ? 12 : 0}px">${tagsOf(x)}</div>${kv.length ? `<dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}</div>` : ""}
    ${x.photos?.length ? `<div class="sec"><h4>照片</h4>${x.photos.map(u => `<img src="${esc(u)}" alt="" loading="lazy" style="width:100%;border-radius:12px;margin-bottom:6px" onerror="this.remove()">`).join("")}</div>` : ""}
    <div class="btns" style="margin-bottom:10px">
      <button class="btn" id="dCalc">${ico("calc")}試算充電時間</button>
      <button class="btn" id="dLog">${ico("note")}記一筆充電</button>
    </div>
    <div class="sec"><h4>用其他 App 導航</h4><div class="btns">
      <a class="btn sm" target="_blank" rel="noopener" href="${navUrl(x, "google")}">Google 地圖</a>
      <a class="btn sm" target="_blank" rel="noopener" href="${navUrl(x, "apple")}">Apple 地圖</a>
      <a class="btn sm" target="_blank" rel="noopener" href="${navUrl(x, "waze")}">Waze</a>
      <a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${x.lat},${x.lng}">街景</a>
    </div></div>
    <div class="btns"><button class="btn" id="dShare">${ico("share")}分享</button><button class="btn" id="dMap">${ico("map")}在地圖上看</button></div>
    ${x.src === "my" ? `<div class="btns" style="margin-top:10px"><button class="btn" id="dEdit">${ico("note")}編輯</button><button class="btn danger" id="dDel">刪除</button></div>` : ""}
    <p class="dim" style="text-align:center;margin-top:12px">資料來源：${{ tdx: "交通部 TDX", osm: "OpenStreetMap", ocm: "Open Charge Map", my: "我自己新增（只存在這支手機）" }[x.src]} · 費率與狀態以現場為準</p>`);
  if (x.dup) {
    $("#dDupView").onclick = () => openDetail(x.dup.id);
    $("#dDupDel").onclick = () => { const to = x.dup.id; saveMy(myStations().filter(y => y.id !== x.id)); toast("已刪除，改看官方資料"); openDetail(to); };
  }
  if (x.src === "my") {
    $("#dEdit").onclick = () => openMyForm(x);
    $("#dDel").onclick = () => { if (!confirm(`刪除「${x.name}」？`)) return; saveMy(myStations().filter(y => y.id !== x.id)); closeSheet(); toast("已刪除"); };
  }
  $("#dNav").onclick = () => openNav(x);
  $("#dFav").onclick = () => { toggleFav(x); openDetail(id); };
  $("#dShare").onclick = () => share(x);
  $("#dMap").onclick = () => { closeSheet(); switchTab("Map"); setTimeout(() => { map.setView([x.lat, x.lng], 17); renderMap(true); }, 80); };
  $("#dCalc").onclick = () => { closeSheet(); const ri = rateInfo(x); calcFor = { kw: x.maxKw, name: x.name, dc: x.hasDC, price: ri ? (ri.free ? 0 : (x.hasDC ? ri.dc : ri.ac) ?? ri.best) : null, unit: ri?.unit || (ri?.free ? car.priceUnit : null) }; switchTab("Car"); setTimeout(() => $("#calcSec")?.scrollIntoView({ behavior: "smooth" }), 60); };
  $("#dLog").onclick = () => openLogForm({ name: x.name, id: x.id });
  if (map && state.tab === "Map") renderMap(true);
}
function toggleFav(x) {
  const favs = store.get("favs", {});
  if (favs[x.id]) { delete favs[x.id]; toast("已取消收藏"); }
  else { const { d, along, off, ...rest } = x; favs[x.id] = { ...rest, live: null, savedAt: Date.now() }; toast("已加入收藏"); }
  store.set("favs", favs);
  render(true);
}
async function share(x) {
  const url = `${location.origin}${location.pathname}?at=${x.lat.toFixed(6)},${x.lng.toFixed(6)}&n=${encodeURIComponent(x.name)}`;
  const text = `${x.name}${x.addr ? "\n" + x.addr : ""}\n導航：${navUrl(x, "google")}`;
  try { if (navigator.share) { await navigator.share({ title: x.name, text, url }); return; } } catch (e) { if (e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(text + "\n" + url); toast("已複製到剪貼簿"); } catch { toast("無法分享"); }
}

/* ---------- 底部面板 ---------- */
let sheetClose = null;
function openSheet(html, onClose) {
  const s = $("#sheet"), sc = $("#scrim");
  s.innerHTML = `<div class="grab"></div>` + html;
  s.hidden = false; sc.hidden = false;
  requestAnimationFrame(() => { s.classList.add("on"); sc.classList.add("on"); });
  s.scrollTop = 0;
  s.querySelectorAll("[data-close]").forEach(b => b.onclick = closeSheet);
  sheetClose = onClose || null;
  setTimeout(() => s.querySelector("[data-close]")?.focus({ preventScroll: true }), 260);
}
function closeSheet() {
  const s = $("#sheet"), sc = $("#scrim");
  if (s.hidden) return;
  s.classList.remove("on"); sc.classList.remove("on");
  setTimeout(() => { s.hidden = true; sc.hidden = true; }, 250);
  state.sel = null;
  const f = sheetClose; sheetClose = null; f && f();
  if (map) renderMap(true);
}
// 下拉關閉
(() => {
  let y0 = null;
  const s = () => $("#sheet");
  document.addEventListener("touchstart", e => { if (e.target.closest("#sheet") && s().scrollTop <= 0) y0 = e.touches[0].clientY; else y0 = null; }, { passive: true });
  document.addEventListener("touchend", e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 110) closeSheet(); y0 = null; }, { passive: true });
})();

/* ---------- 自己新增的充電站（只存在本機） ---------- */
const myStations = () => store.get("mine", []).map(x => finish({ ...x, conns: x.conns.map(c => ({ ...c })), src: "my", pay: [], photos: [], live: null }));
const myNear = (c, r) => myStations().filter(x => meters(c, x) <= r);
// 充電槍是否相符：至少一種接頭的種類、快慢充都相同，且功率（兩邊都有時）相差不到一倍；任一邊沒有接頭資料時回傳 null（無法判斷）
function connMatch(a, b) {
  if (!a.conns?.length || !b.conns?.length) return null;
  return a.conns.some(p => b.conns.some(q => p.t === q.t && !!p.dc === !!q.dc && (!p.kw || !q.kw || Math.max(p.kw, q.kw) < 2 * Math.min(p.kw, q.kw))));
}
// 自己新增的站，官方資料（TDX／OSM／OCM）也收錄了：80 m 內且營運公司不衝突，或 300 m 內且營運公司相同，
// 而且充電槍相符（沒有接頭資料時，營運公司必須相同）→ 提醒可以刪除
function markDup(list) {
  const off = list.filter(x => x.src !== "my");
  const co = x => (x.company || brandOf(x.name) || "").toLowerCase();
  for (const m of list) {
    if (m.src !== "my") continue;
    let best = null, bd = 1e9;
    for (const o of off) {
      const d = meters(m, o);
      const cm = co(m), cx = co(o), same = cm && cm === cx, clash = cm && cx && cm !== cx;
      const cn = connMatch(m, o);
      if (d < bd && ((d <= 80 && !clash) || (d <= 300 && same)) && (cn ?? same)) { bd = d; best = o; }
    }
    m.dup = best ? { id: best.id, name: best.name, d: Math.round(bd), src: best.src } : null;
    const dups = store.get("mineDup", {});
    if (best && dups[m.id] !== best.id) { dups[m.id] = best.id; store.set("mineDup", dups); setTimeout(() => toast(`「${m.name}」官方資料已收錄，可以刪除自己新增的那筆`), 1200); }
  }
  return list;
}
function saveMy(list) {
  store.set("mine", list.map(({ id, name, lat, lng, company, addr, hours, rate, note, conns }) => ({ id, name, lat, lng, company, addr, hours, rate, note, conns })));
  if (state.center) { state.all = markDup(state.all.filter(x => x.src !== "my").concat(myNear(state.center, state.fetchR || state.radius))); state.all.forEach(x => x.d = meters(state.center, x)); }
  render(true); if (state.tab === "More") renderMore();
}
// 第一步：在地圖上把十字對準充電站
function startAddMy(at) {
  closeSheet(); switchTab("Map");
  setTimeout(() => {
    if (at) map.setView([at.lat, at.lng], 18);
    else if (map.getZoom() < 17) map.setZoom(17);
    $("#vMap").classList.add("picking");
    $("#pickBar")?.remove();
    state.picking = true; state.pickAddr = null;
    $("#q").placeholder = "輸入充電站地址，地圖會移過去";
    $("#vMap").insertAdjacentHTML("beforeend", `<div class="crosshair" id="crosshair"></div><div class="pickbar" id="pickBar"><div>在上方輸入地址，或點地圖上的位置，讓紅色圖釘對準充電站</div><div class="btns"><button class="btn" id="pkNo">取消</button><button class="btn pri" id="pkOk">就是這裡</button></div></div>`);
    const end = () => { state.picking = false; $("#q").placeholder = "搜尋地點，找那附近的充電站"; $("#vMap").classList.remove("picking"); $("#pickBar")?.remove(); $("#crosshair")?.remove(); };
    $("#pkNo").onclick = end;
    $("#pkOk").onclick = () => {
      const c = map.getCenter(), p = { lat: c.lat, lng: c.lng }, pa = state.pickAddr;
      end();
      if (at?.id) return openMyForm({ ...at, lat: p.lat, lng: p.lng });
      openMyForm({ ...p, addr: pa && meters(pa, p) < 150 ? pa.text : "" });
    };
    if (!at) setTimeout(() => $("#q").focus(), 300);
  }, 120);
}
// 搜尋到地址：地圖移過去，並記下地址帶入表單
function pickGoto(p) {
  map.setView([p.lat, p.lng], 18);
  state.pickAddr = { lat: p.lat, lng: p.lng, text: (p.sub || p.name || "").replace(/\s+/g, "").replace(/(\d)$/, "$1號") };
  $("#q").value = "";
}
// 第二步：填資料
function openMyForm(x) {
  const old = x.id ? x : null;
  if (!old && !x.addr) reverseAddr(x).then(a => { const i = $("#myAddr"); if (a && i && !i.value) i.value = a; });
  const kwOf = (t, dc) => old?.conns.find(c => c.t === t && c.dc === dc);
  const rowsHTML = CT_ORDER.flatMap(t => [true, false].filter(dc => CT[t].dc == null || CT[t].dc === dc).map(dc => {
    const c = kwOf(t, dc);
    return `<div class="myconn" data-t="${t}" data-dc="${dc}"><label class="switch" style="margin:0"><span>${dc ? "快充" : "慢充"} ${esc(CT[t].n)}</span><input type="checkbox" ${c ? "checked" : ""}></label>
      <div class="mykw"><input type="number" inputmode="decimal" min="1" max="1000" placeholder="kW" value="${c?.kw || ""}" aria-label="${esc(CT[t].n)} 功率 kW"><span>kW ×</span><input type="number" inputmode="numeric" min="1" max="99" value="${c?.n || 1}" aria-label="${esc(CT[t].n)} 槍數"><span>槍</span></div></div>`;
  })).join("");
  const names = [...new Set(BRANDS.map(b => b[1]))];
  openSheet(`
    <div class="shead"><h2>${old ? "編輯" : "新增"}充電站</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <p class="dim" style="margin-top:0">只存在您的手機，不會上傳。位置：${x.lat.toFixed(5)}, ${x.lng.toFixed(5)}${old ? ` <button class="btn sm" id="myMove">重新選位置</button>` : ""}</p>
    <label class="field"><span>名稱 *</span><input id="myName" value="${esc(old?.name || "")}" placeholder="例如：EVOASIS 永康東橋八街超級綠洲"></label>
    <label class="field"><span>營運公司</span><input id="myCo" list="myCoList" value="${esc(old?.company || "")}" placeholder="例如：EVOASIS 源點"><datalist id="myCoList">${names.map(n => `<option value="${esc(n)}">`).join("")}</datalist></label>
    <div class="field"><span>充電槍（勾選有的種類，功率可不填）</span>${rowsHTML}</div>
    <label class="field"><span>地址</span><input id="myAddr" value="${esc(old?.addr || x.addr || "")}"></label>
    <label class="field"><span>營業時間</span><input id="myHours" value="${esc(old?.hours || "")}" placeholder="例如：24/7"></label>
    <label class="field"><span>充電費用</span><input id="myRate" value="${esc(old?.rate || "")}" placeholder="例如：快充每度 12 元、慢充每度 8 元"><small class="dim" id="myRateP"></small></label>
    <label class="field"><span>備註</span><input id="myNote" value="${esc(old?.note || "")}"></label>
    <div class="btns"><button class="btn" data-close>取消</button><button class="btn pri" id="mySave">儲存</button></div>`);
  const rp = () => { const ri = rateInfo({ rate: $("#myRate").value }); $("#myRateP").textContent = ri ? "會顯示為：" + ri.short : $("#myRate").value ? "看不懂這個寫法，會照原文顯示" : ""; };
  $("#myRate").addEventListener("input", rp); rp();
  $("#sheet").querySelectorAll(".myconn input[type=number]").forEach(i => i.addEventListener("input", () => { i.closest(".myconn").querySelector("input[type=checkbox]").checked = true; }));
  $("#myMove") && ($("#myMove").onclick = () => startAddMy(x));
  $("#mySave").onclick = () => {
    const name = $("#myName").value.trim();
    if (!name) { $("#myName").focus(); toast("請填名稱"); return; }
    const conns = [...$("#sheet").querySelectorAll(".myconn")].filter(r => r.querySelector("input[type=checkbox]").checked).map(r => {
      const [kw, n] = r.querySelectorAll("input[type=number]");
      return { t: r.dataset.t, dc: r.dataset.dc === "true", kw: parseFloat(kw.value) || null, n: Math.max(1, parseInt(n.value, 10) || 1) };
    });
    const v = (sel) => $(sel).value.trim();
    const item = { id: old?.id || `my:${Date.now().toString(36)}`, name, lat: x.lat, lng: x.lng, company: v("#myCo"), addr: v("#myAddr"), hours: v("#myHours"), rate: v("#myRate"), note: v("#myNote"), conns };
    const list = store.get("mine", []).filter(y => y.id !== item.id); list.push(item);
    saveMy(list); closeSheet(); toast(old ? "已更新" : "已新增"); setTimeout(() => openDetail(item.id), 300);
  };
}

/* ---------- 地圖 ---------- */
let layer = null, meMarker = null, destMarker = null, routeLine = null, mapMovedAt = null;
function initMap() {
  if (map) return;
  map = L.map("map", { zoomControl: false, attributionControl: true }).setView([center().lat, center().lng], 15);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on("moveend", () => {
    if (state.mapRoute) return;
    const c = map.getCenter();
    $("#searchHere").hidden = !(state.center && meters(state.center, { lat: c.lat, lng: c.lng }) > Math.max(400, state.radius * 0.5));
  });
  map.on("click", e => { if (state.picking) map.panTo(e.latlng); });
  map.on("contextmenu", e => state.picking ? map.panTo(e.latlng) : setDest({ lat: e.latlng.lat, lng: e.latlng.lng, name: "地圖上選的位置" }));
  updateMeOnMap();
}
function pinColor(x) {
  const l = liveOf(x);
  if (!l) return "#1f6fb8";
  if (l.free > 0) return "#1f9d55";
  return l.fault === l.total ? "#c0392b" : "#e08a00";
}
function renderMap(quiet) {
  if (!map) return;
  layer.clearLayers();
  if (routeLine) { routeLine.remove(); routeLine = null; }
  const routeMode = state.mapRoute && state.route;
  const list = routeMode ? filtered(state.route.stations, true) : (state.shown.length ? state.shown : filtered());
  for (const x of list.slice(0, 300)) {
    const l = liveOf(x);
    const label = l ? (l.free || (l.fault === l.total ? "!" : "滿")) : x.maxKw ? Math.round(x.maxKw) : "⚡";
    const sel = state.sel === x.id;
    const m = L.marker([x.lat, x.lng], { icon: L.divIcon({ className: "", html: `<div class="mpin${sel ? " sel" : ""}" style="background:${pinColor(x)}"><span>${label}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 34] }), zIndexOffset: sel ? 1000 : 0, title: x.name, keyboard: true });
    m.on("click", () => openDetail(x.id));
    layer.addLayer(m);
  }
  if (routeMode) {
    routeLine = L.polyline(state.route.line.map(p => [p.lat, p.lng]), { color: "#1f6fb8", weight: 5, opacity: .75 }).addTo(map);
    if (!quiet) map.fitBounds(routeLine.getBounds(), { padding: [30, 30] });
  } else if (!quiet && state.center) {
    const circle = L.circle([state.center.lat, state.center.lng], { radius: state.radius, color: "#1f6fb8", weight: 1, fillOpacity: .04, interactive: false });
    layer.addLayer(circle);
    // 縮放到最近的幾個站（加上自己的位置），站太少時才顯示整個搜尋範圍
    const pts = list.slice(0, 8).map(x => [x.lat, x.lng]);
    if (pts.length >= 2) { pts.push([state.center.lat, state.center.lng]); map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 17 }); }
    else map.fitBounds(circle.getBounds(), { padding: [10, 10] });
  } else if (state.center) {
    layer.addLayer(L.circle([state.center.lat, state.center.lng], { radius: state.radius, color: "#1f6fb8", weight: 1, fillOpacity: .04, interactive: false }));
  }
  if (destMarker) { destMarker.remove(); destMarker = null; }
  const dp = routeMode ? state.route.to : state.dest;
  if (dp) destMarker = L.marker([dp.lat, dp.lng], { icon: L.divIcon({ className: "", html: '<div class="dest-dot"></div>', iconSize: [30, 30], iconAnchor: [15, 30] }) }).addTo(map);
  $("#searchHere").hidden = true;
  $("#mapRouteBar")?.remove();
  if (routeMode) {
    const b = document.createElement("button");
    b.id = "mapRouteBar"; b.className = "here"; b.innerHTML = `${ico("x")}結束沿途模式，回到附近`;
    b.onclick = () => { state.mapRoute = false; renderMap(); };
    $("#vMap").appendChild(b);
  }
}
function updateMeOnMap() {
  if (!map || !state.pos || !state.posReal) return;
  const ll = [state.pos.lat, state.pos.lng];
  if (!meMarker) meMarker = L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), interactive: false, zIndexOffset: 2000 }).addTo(map);
  else meMarker.setLatLng(ll);
}

/* ---------- 搜尋地點（Photon，邊打邊提示） ---------- */
async function geocode(q) {
  const c = center();
  try {
    const j = await fetchJSON(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${c.lat}&lon=${c.lng}`, {}, 8000);
    return (j.features || []).map(f => {
      const p = f.properties || {};
      return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], name: p.name || p.street || q, sub: [p.city || p.county, p.district, p.street, p.housenumber].filter(Boolean).join(" ") };
    });
  } catch {
    const j = await fetchJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=zh-TW&q=${encodeURIComponent(q)}`, {}, 8000);
    return j.map(r => ({ lat: +r.lat, lng: +r.lon, name: r.name || r.display_name.split(",")[0], sub: r.display_name.split(",").slice(1, 4).join(" ") }));
  }
}
// 把搜尋框接上提示清單；onPick({lat,lng,name})
function attachSuggest(input, box, onPick, opts = {}) {
  let tm = null, seq = 0;
  const recents = () => store.get("recent", []);
  const show = items => {
    box.innerHTML = items.length ? items.map((r, i) => r.hd ? `<div class="hd">${esc(r.hd)}</div>` : `<button data-i="${i}">${r.icon || "📍"}<span><b>${esc(r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span></button>`).join("") : `<div class="hd">找不到這個地點</div>`;
    box.hidden = false;
    box.querySelectorAll("button").forEach(b => b.onmousedown = b.onclick = e => {
      e.preventDefault();
      const r = items[+b.dataset.i]; box.hidden = true; input.blur();
      if (r.act) return r.act();
      input.value = opts.keepText ? r.name : "";
      const rc = recents().filter(x => x.name !== r.name); rc.unshift({ lat: r.lat, lng: r.lng, name: r.name, sub: r.sub });
      store.set("recent", rc.slice(0, 8));
      onPick(r);
    });
  };
  const base = () => {
    const out = [];
    if (opts.here && state.posReal) out.push({ name: "我的位置", sub: state.addr, icon: "🎯", act: () => { input.value = "我的位置"; onPick({ ...state.pos, name: "我的位置", me: true }); } });
    const rc = recents(); if (rc.length) out.push({ hd: "最近搜尋" }, ...rc.map(r => ({ ...r, icon: "🕘" })));
    return out;
  };
  input.addEventListener("focus", () => { if (!input.value.trim() || opts.keepText) { const b = base(); if (b.length) show(b); } });
  input.addEventListener("blur", () => setTimeout(() => box.hidden = true, 150));
  input.addEventListener("input", () => {
    clearTimeout(tm);
    const q = input.value.trim();
    if (!q) { const b = base(); b.length ? show(b) : (box.hidden = true); return; }
    tm = setTimeout(async () => { const s = ++seq; try { const r = await geocode(q); if (s === seq) show(r); } catch {} }, 350);
  });
  input.addEventListener("keydown", async e => {
    if (e.key !== "Enter") return;
    e.preventDefault(); const q = input.value.trim(); if (!q) return;
    try { const r = await geocode(q); if (r[0]) { box.hidden = true; input.blur(); if (!opts.keepText) input.value = ""; else input.value = r[0].name; onPick(r[0]); } else toast("找不到這個地點"); } catch { toast("搜尋失敗，請稍後再試"); }
  });
}
function setDest(d) {
  state.dest = d;
  $("#dest").hidden = false; $("#destName").textContent = d.name;
  state.mapRoute = false;
  load();
  if (state.tab !== "List" && state.tab !== "Map") switchTab("List");
}
function clearDest() { state.dest = null; $("#dest").hidden = true; load(); }

/* ---------- 沿途充電站 ---------- */
let routeFrom = null, routeTo = null;
function renderRoute() {
  const v = $("#vRoute"), r = state.route;
  const rc = store.get("routeOpt", { corridor: 2000, dcOnly: true });
  v.innerHTML = `
    <div class="sec">
      <h3>${ico("route")} 沿途充電站</h3>
      <p class="dim" style="margin:-4px 0 10px">輸入出發地與目的地，列出路線附近的充電站，依沿途距離排序。</p>
      <div class="route">
        <div class="rline"><span class="dotc" style="background:#2b6cf0"></span><div class="search" style="margin:0;flex:1"><input id="rFrom" placeholder="出發地（預設我的位置）" value="${esc(routeFrom?.name || (state.posReal ? "我的位置" : ""))}" autocomplete="off"><div class="sugg" id="rFromS" hidden></div></div></div>
        <div class="rline"><span class="dotc" style="background:#e11d48"></span><div class="search" style="margin:0;flex:1"><input id="rTo" placeholder="要去哪裡？" value="${esc(routeTo?.name || "")}" autocomplete="off"><div class="sugg" id="rToS" hidden></div></div><button class="hbtn" id="rSwap" aria-label="出發地與目的地交換">${ico("swap")}</button></div>
      </div>
      <div class="row" style="margin-top:12px;flex-wrap:wrap">
        <label class="chip on"><span>路線兩側</span><select id="rCorr">${[1000, 2000, 5000].map(m => `<option value="${m}" ${rc.corridor === m ? "selected" : ""}>${m / 1000} km 內</option>`).join("")}</select></label>
        <button class="chip ${rc.dcOnly ? "on" : ""}" id="rDc">⚡ 只看快充</button>
        ${car.conns.length ? `<button class="chip ${rc.mine ? "on" : ""}" id="rMine">🚗 適合我的車</button>` : ""}
      </div>
      <button class="btn pri block" id="rGo" style="margin-top:12px">${ico("route")}查詢沿途充電站</button>
    </div>
    <div id="rOut">${r ? routeOutHTML() : `<div class="empty" style="padding:20px">${ico("route")}<p>長途旅行前先查好沿途哪裡可以充電</p></div>`}</div>`;
  attachSuggest($("#rFrom"), $("#rFromS"), p => routeFrom = p, { keepText: true, here: true });
  attachSuggest($("#rTo"), $("#rToS"), p => { routeTo = p; }, { keepText: true });
  $("#rSwap").onclick = () => { const f = routeFrom || (state.posReal ? { ...state.pos, name: "我的位置", me: true } : null); routeFrom = routeTo; routeTo = f; renderRoute(); };
  $("#rCorr").onchange = e => { rc.corridor = +e.target.value; store.set("routeOpt", rc); if (state.route) { state.route.stations = null; runRoute(); } };
  $("#rDc").onclick = () => { rc.dcOnly = !rc.dcOnly; store.set("routeOpt", rc); renderRoute(); };
  $("#rMine") && ($("#rMine").onclick = () => { rc.mine = !rc.mine; store.set("routeOpt", rc); renderRoute(); });
  $("#rGo").onclick = runRoute;
  bindCards(v);
  $("#rMap") && ($("#rMap").onclick = () => { state.mapRoute = true; switchTab("Map"); setTimeout(() => renderMap(), 80); });
  $("#rNav") && ($("#rNav").onclick = () => openNav(state.route.to));
}
function routeList() {
  const r = state.route, rc = store.get("routeOpt", { corridor: 2000, dcOnly: true });
  if (!r?.stations) return [];
  return r.stations.filter(x => x.off <= rc.corridor && visible(x) && (!rc.dcOnly || x.hasDC) && (!rc.mine || fitsCar(x))).sort((a, b) => a.along - b.along);
}
function routeOutHTML() {
  const r = state.route;
  if (r.loading) return '<div class="skel"></div>'.repeat(4);
  if (r.err) return `<div class="note warn">${ico("info")}<div>${esc(r.err)}</div></div>`;
  const list = routeList();
  // 依車子續航提示：每隔一段距離是否都有快充
  const range = car.cap * car.kmPerKwh;
  let gap = 0, prev = 0;
  for (const x of list) { gap = Math.max(gap, x.along - prev); prev = x.along; }
  gap = Math.max(gap, r.km * 1000 - prev);
  return `<div class="sec">
      <div class="row" style="justify-content:space-between;flex-wrap:wrap"><div><b style="font-size:1.15rem">${(r.km).toFixed(0)} km</b> · 約 ${fmtMin(r.min)}<div class="dim">${esc(r.from.name)} → ${esc(r.to.name)}</div></div><div class="row"><button class="btn sm" id="rMap">${ico("map")}地圖</button><button class="btn sm pri" id="rNav">${ico("nav")}導航</button></div></div>
      <div class="dim" style="margin-top:8px">沿途找到 <b>${list.length}</b> 站${list.length ? `，最長間隔 ${fmtDist(gap)}` : ""}${car.cap && car.kmPerKwh && list.length ? `（您的車滿電約可跑 ${Math.round(range * 0.8)} km，以 8 成估）` : ""}</div>
      ${r.km * 1000 > range * 0.8 && list.length === 0 ? `<div class="note warn" style="margin:8px 0 0">${ico("info")}<div>路程超過估計續航，但沿途找不到充電站，可放寬條件或改走其他路線。</div></div>` : ""}
    </div>` + (list.length ? list.slice(0, 80).map(cardHTML).join("") : `<div class="empty">${ico("bolt")}<h3>沿途沒有符合條件的充電站</h3><p>試試加大「路線兩側」範圍或取消「只看快充」。</p></div>`);
}
async function runRoute() {
  const rc = store.get("routeOpt", { corridor: 2000, dcOnly: true });
  const fromTxt = $("#rFrom")?.value.trim();
  let from = routeFrom && fromTxt === routeFrom.name ? routeFrom : null;
  if (!fromTxt || fromTxt === "我的位置") from = state.posReal ? { ...state.pos, name: "我的位置" } : null;
  if (!from && fromTxt) { try { from = (await geocode(fromTxt))[0]; } catch {} }
  let to = routeTo && $("#rTo")?.value.trim() === routeTo.name ? routeTo : null;
  const toTxt = $("#rTo")?.value.trim();
  if (!to && toTxt) { try { to = (await geocode(toTxt))[0]; } catch {} }
  if (!from) return toast(state.posReal ? "找不到出發地" : "請輸入出發地（目前沒有定位）");
  if (!to) return toast("請輸入目的地");
  routeFrom = from; routeTo = to;
  state.route = { from, to, loading: true };
  $("#rOut").innerHTML = routeOutHTML();
  try {
    const j = await fetchJSON(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`, {}, 20000);
    if (j.code !== "Ok" || !j.routes?.[0]) throw new Error("route");
    const rt = j.routes[0];
    const line = rt.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
    // 取樣：約每 1.5 km 一點，並記錄沿途累積距離
    const samples = [{ ...line[0], km: 0 }];
    let acc = 0, last = line[0];
    for (let i = 1; i < line.length; i++) {
      acc += meters(line[i - 1], line[i]);
      if (meters(last, line[i]) >= 1500 || i === line.length - 1) { samples.push({ ...line[i], km: acc }); last = line[i]; }
    }
    const corridor = 5000; // 一次抓最大範圍，之後切換寬度不必重抓
    // OSM：沿線查詢（點太多時分段）
    const osm = [];
    const chunk = 120;
    const st = samples.every(inTaiwan) ? await loadStaticOSM() : null;
    if (st) {
      const box = { s: Math.min(...samples.map(p => p.lat)) - .06, n: Math.max(...samples.map(p => p.lat)) + .06, w: Math.min(...samples.map(p => p.lng)) - .06, e: Math.max(...samples.map(p => p.lng)) + .06 };
      osm.push(...st.items.filter(x => x.lat > box.s && x.lat < box.n && x.lng > box.w && x.lng < box.e));
    }
    else for (let i = 0; i < samples.length; i += chunk - 1) {
      const part = samples.slice(i, i + chunk);
      if (part.length < 2) break;
      try { osm.push(...await overpass(`(around:${corridor},${part.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(",")})`)); } catch {}
    }
    const near = (p) => { let best = { d: 1e12, along: 0 }; for (let i = 1; i < samples.length; i++) { const s = segDist(p, samples[i - 1], samples[i]); if (s.d < best.d) best = { d: s.d, along: samples[i - 1].km + s.t * (samples[i].km - samples[i - 1].km) }; } return best; };
    let tdxs = [];
    if (samples.some(inTaiwan)) {
      const codes = new Set(["Freeway"]);
      for (let i = 0; i < samples.length; i += 6) citiesFor(samples[i]).forEach(c => codes.add(c));
      citiesFor(samples[samples.length - 1]).forEach(c => codes.add(c));
      const box = { s: Math.min(...samples.map(p => p.lat)) - .05, n: Math.max(...samples.map(p => p.lat)) + .05, w: Math.min(...samples.map(p => p.lng)) - .05, e: Math.max(...samples.map(p => p.lng)) + .05 };
      tdxs = await fetchTDXFor([...codes], s => s.y > box.s && s.y < box.n && s.x > box.w && s.x < box.e && near({ lat: s.y, lng: s.x }).d <= corridor);
    }
    const seen = new Set();
    const all = merge(osm.filter(o => !seen.has(o.id) && seen.add(o.id)), tdxs).concat(myStations().filter(x => near(x).d <= corridor)); markDup(all);
    for (const x of all) { const n = near(x); x.off = n.d; x.along = n.along; x.d = meters(from, x); }
    state.route = { from, to, line, samples, km: rt.distance / 1000, min: rt.duration / 60, stations: all.filter(x => x.off <= corridor) };
  } catch (e) {
    state.route = { from, to, err: navigator.onLine ? "查不到路線，請確認地點或稍後再試" : "目前離線，無法查詢路線" };
  }
  if (state.tab === "Route") renderRoute();
}

/* ---------- 我的車：設定、試算、充電紀錄 ---------- */
let calcFor = null;
function saveCar() { store.set("car", car); }
function renderCar() {
  const v = $("#vCar");
  const cf = calcFor || {};
  const calc = store.get("calc", { from: 20, to: 80, kw: cf.kw || (car.conns.some(c => CT[c].dc) ? 60 : 7), dc: cf.dc ?? true });
  if (cf.kw) { calc.kw = Math.round(cf.kw); calc.dc = !!cf.dc; }
  // 從充電站帶入費率（只用在這次試算，不改「我的車」預設費率）
  const price = cf.price != null ? cf.price : car.price, unit = cf.price != null ? cf.unit : car.priceUnit;
  v.innerHTML = `
    <div class="sec">
      <h3>🚗 我的車</h3>
      <label class="field"><span>車款（選一個常見車款會自動帶入電池容量，可再修改）</span>
        <select id="cModel"><option value="">— 自訂 —</option>${CARS.map(([n]) => `<option ${car.name === n ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      <div class="grid2">
        <label class="field"><span>電池容量（kWh）</span><input id="cCap" type="number" inputmode="decimal" min="5" max="250" step="0.1" value="${car.cap}"></label>
        <label class="field"><span>平均電耗（每度跑幾 km）</span><input id="cEff" type="number" inputmode="decimal" min="2" max="12" step="0.1" value="${car.kmPerKwh}"></label>
        <label class="field"><span>慢充上限（kW）</span><input id="cAc" type="number" inputmode="decimal" min="1" max="22" step="0.1" value="${car.acKw}"></label>
        <label class="field"><span>快充上限（kW）</span><input id="cDc" type="number" inputmode="decimal" min="10" max="400" step="1" value="${car.dcKw}"></label>
      </div>
      <div class="field"><span>我的車可以用的接頭（可複選；不確定可看充電口或車主手冊）</span>
        <div class="pick" id="cConns">${CT_ORDER.map(k => `<button data-c="${k}" class="${car.conns.includes(k) ? "on" : ""}" aria-pressed="${car.conns.includes(k)}">${CT[k].dc === true ? "⚡" : CT[k].dc === false ? "🔌" : "🅃"} ${CT[k].n}<small>${CT[k].d}</small></button>`).join("")}</div>
      </div>
      <div class="dim">設定接頭後，清單上適合您的接頭會加上外框，也可以用「🚗 適合我的車」只看能用的站。</div>
    </div>

    <div class="sec" id="calcSec">
      <h3>${ico("calc")} 充電試算${cf.name ? `<div class="dim" style="font-weight:400;margin-top:2px">${esc(cf.name)}</div>` : ""}</h3>
      <label class="field"><span>目前電量：<b id="vFrom">${calc.from}%</b></span><input type="range" id="kFrom" min="0" max="99" value="${calc.from}"></label>
      <label class="field"><span>充到：<b id="vTo">${calc.to}%</b></span><input type="range" id="kTo" min="1" max="100" value="${calc.to}"></label>
      <div class="field"><span>充電樁</span><div class="pick" id="kType"><button data-dc="1" class="${calc.dc ? "on" : ""}">⚡ 快充 DC</button><button data-dc="0" class="${!calc.dc ? "on" : ""}">🔌 慢充 AC</button></div></div>
      <div class="grid2">
        <label class="field"><span>充電樁功率（kW）</span><input id="kKw" type="number" inputmode="decimal" min="1" max="400" value="${calc.kw}"></label>
        <label class="field"><span>費率</span><div class="row"><input id="kPrice" type="number" inputmode="decimal" min="0" step="0.1" value="${price}" style="flex:1;min-width:0"><select id="kUnit" style="width:auto">${[["kwh", "元/度"], ["min", "元/分"], ["hr", "元/時"]].map(([k, l]) => `<option value="${k}" ${unit === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>${cf.price != null ? `<small class="dim">已帶入這個站的費率</small>` : ""}</label>
      </div>
      <div class="calcout" id="kOut"></div>
      <p class="dim" style="margin:10px 0 0">估算值：快充在電量高時會自動降速（約 80% 以上明顯變慢），實際時間依車款、電池溫度與充電站而定。</p>
    </div>

    <div class="sec" id="logSec">${logHTML()}</div>`;
  calcFor = null;
  let fromStation = cf.price != null;
  ["kPrice", "kUnit"].forEach(i => $("#" + i).addEventListener("input", () => { fromStation = false; }, true));
  const upd = () => {
    car.cap = +$("#cCap").value || car.cap; car.kmPerKwh = +$("#cEff").value || car.kmPerKwh;
    car.acKw = +$("#cAc").value || car.acKw; car.dcKw = +$("#cDc").value || car.dcKw;
    // 從充電站帶入的費率只用於這次試算；自己改過費率才存成預設
    calc.price = +$("#kPrice").value || 0; calc.unit = $("#kUnit").value;
    if (!fromStation) { car.price = calc.price; car.priceUnit = calc.unit; }
    saveCar();
    calc.from = +$("#kFrom").value; calc.to = +$("#kTo").value; calc.kw = +$("#kKw").value || calc.kw;
    if (calc.to <= calc.from) { calc.to = Math.min(100, calc.from + 1); $("#kTo").value = calc.to; }
    $("#vFrom").textContent = calc.from + "%"; $("#vTo").textContent = calc.to + "%";
    const { price: _p, unit: _u, ...keep } = calc; store.set("calc", keep);
    const r = estimate(calc);
    $("#kOut").innerHTML = `<div><b>${fmtMin(r.min)}</b><span>預估充電時間</span></div><div><b>${r.cost != null ? money(r.cost) : "—"}</b><span>預估費用</span></div>
      <div><b>${r.kwh.toFixed(1)}</b><span>充入電量（度）</span></div><div><b>${Math.round(r.km)}</b><span>約可多跑（km）</span></div>
      <div style="grid-column:1/-1;background:var(--surface-2)"><span>實際充電功率約 <b style="display:inline;font-size:1rem">${Math.round(r.avgKw)} kW</b>（受限於${r.limitBy}）· 約 ${hhmm(Date.now() + r.min * 60e3)} 充好</span></div>`;
  };
  $("#cModel").onchange = e => {
    const m = CARS.find(c => c[0] === e.target.value);
    car.name = e.target.value;
    if (m) { car.cap = m[1]; car.acKw = m[2]; car.dcKw = m[3]; $("#cCap").value = m[1]; $("#cAc").value = m[2]; $("#cDc").value = m[3]; }
    if (m?.[4]) { car.conns = [...m[4]]; $("#cConns").querySelectorAll("button").forEach(b => { const on = car.conns.includes(b.dataset.c); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }); }
    saveCar(); upd();
    if (m && !car.conns.length) toast("記得也選一下接頭規格喔");
  };
  ["cCap", "cEff", "cAc", "cDc", "kPrice", "kUnit", "kFrom", "kTo", "kKw"].forEach(i => $("#" + i).addEventListener("input", upd));
  $("#cConns").querySelectorAll("button").forEach(b => b.onclick = () => {
    const k = b.dataset.c, i = car.conns.indexOf(k);
    i >= 0 ? car.conns.splice(i, 1) : car.conns.push(k);
    b.classList.toggle("on", i < 0); b.setAttribute("aria-pressed", i < 0);
    saveCar(); syncControls(); render(true);
  });
  $("#kType").querySelectorAll("button").forEach(b => b.onclick = () => {
    calc.dc = b.dataset.dc === "1";
    $("#kType").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    if (calc.dc && calc.kw < 25) $("#kKw").value = 60; else if (!calc.dc && calc.kw > 22) $("#kKw").value = 7;
    upd();
  });
  upd();
  bindLog();
}
// 以 1% 為一步模擬：快充高電量降速，慢充接近充滿時略降；含充電損耗
function estimate(c) {
  const lim = c.dc ? car.dcKw : car.acKw;
  const peak = Math.max(0.5, Math.min(c.kw, lim || c.kw));
  const limitBy = (lim && lim < c.kw) ? "車子的上限" : "充電樁功率";
  const eff = c.dc ? 0.93 : 0.88;
  let min = 0, kwh = 0;
  for (let s = c.from; s < c.to; s++) {
    const f = c.dc ? (s < 50 ? 1 : s < 70 ? 0.8 : s < 80 ? 0.6 : s < 90 ? 0.38 : 0.2) : (s < 92 ? 1 : 0.6);
    const e = car.cap / 100;
    kwh += e;
    min += e / (peak * f) * 60;
  }
  const grid = kwh / eff;
  const price = c.price ?? car.price, unit = c.unit || car.priceUnit;
  const cost = price ? (unit === "kwh" ? grid * price : unit === "min" ? min * price : min / 60 * price) : null;
  return { min, kwh, grid, cost, km: kwh * car.kmPerKwh, avgKw: min ? kwh / (min / 60) : 0, limitBy };
}
function logHTML() {
  const logs = store.get("logs", []);
  const now = new Date(), mk = t => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth(); };
  const thisM = logs.filter(l => mk(l.t) === mk(now));
  const sum = a => a.reduce((s, l) => ({ kwh: s.kwh + (+l.kwh || 0), cost: s.cost + (+l.cost || 0) }), { kwh: 0, cost: 0 });
  const m = sum(thisM);
  return `<div class="row" style="justify-content:space-between;margin-bottom:10px"><h3 style="margin:0">${ico("note")} 充電紀錄</h3><button class="btn sm pri" id="logAdd">＋ 記一筆</button></div>
    <div class="sum"><div><b>${thisM.length}</b><span>本月次數</span></div><div><b>${m.kwh.toFixed(0)}</b><span>本月度數</span></div><div><b>${money(m.cost)}</b><span>本月花費</span></div></div>
    ${m.kwh ? `<div class="dim" style="margin:-4px 0 8px">本月平均每度 ${(m.cost / m.kwh).toFixed(1)} 元，約可行駛 ${Math.round(m.kwh * car.kmPerKwh)} km（每公里約 ${(m.cost / (m.kwh * car.kmPerKwh)).toFixed(2)} 元）</div>` : ""}
    ${logs.length ? logs.slice(0, 30).map((l, i) => `<div class="log"><div class="grow"><b>${esc(l.name || "充電")}</b><div class="dim">${ymd(l.t)} · ${(+l.kwh || 0).toFixed(1)} 度${l.note ? " · " + esc(l.note) : ""}</div></div><b>${money(+l.cost || 0)}</b><button class="x" data-del="${i}" aria-label="刪除這筆">${ico("trash")}</button></div>`).join("")
      + (logs.length ? `<div class="btns" style="margin-top:10px"><button class="btn sm" id="logCsv">匯出 CSV</button></div>` : "")
      : `<div class="dim">記下每次充電的度數與花費，自動算出每月統計。</div>`}`;
}
function bindLog() {
  const sec = $("#logSec"); if (!sec) return;
  $("#logAdd").onclick = () => openLogForm({});
  sec.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    if (!confirm("刪除這筆充電紀錄？")) return;
    const logs = store.get("logs", []); logs.splice(+b.dataset.del, 1); store.set("logs", logs);
    sec.innerHTML = logHTML(); bindLog();
  });
  $("#logCsv") && ($("#logCsv").onclick = () => {
    const rows = [["日期", "地點", "度數", "金額", "備註"], ...store.get("logs", []).map(l => [ymd(l.t), l.name, l.kwh, l.cost, l.note || ""])];
    const csv = "﻿" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "充電紀錄.csv"; a.click();
  });
}
function openLogForm(pre) {
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  openSheet(`<div class="shead"><h2>記一筆充電</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec">
      <label class="field"><span>地點</span><input id="lName" value="${esc(pre.name || "")}" placeholder="例如：家裡、公司、某某充電站"></label>
      <div class="grid2">
        <label class="field"><span>充了幾度（kWh）</span><input id="lKwh" type="number" inputmode="decimal" min="0" step="0.1"></label>
        <label class="field"><span>花了多少錢（元）</span><input id="lCost" type="number" inputmode="decimal" min="0" step="1"></label>
      </div>
      <div class="grid2">
        <label class="field"><span>日期</span><input id="lDate" type="date" value="${today}"></label>
        <label class="field"><span>備註（選填）</span><input id="lNote" placeholder="例如：快充 20→80%"></label>
      </div>
      <button class="btn pri block" id="lSave">儲存</button>
    </div>`);
  setTimeout(() => $("#lKwh")?.focus(), 300);
  $("#lSave").onclick = () => {
    const kwh = +$("#lKwh").value, cost = +$("#lCost").value;
    if (!kwh && !cost) return toast("請填度數或金額");
    const t = Date.parse($("#lDate").value + "T12:00:00") || Date.now();
    const logs = store.get("logs", []);
    logs.push({ t, name: $("#lName").value.trim(), kwh, cost, note: $("#lNote").value.trim(), sid: pre.id || "" });
    logs.sort((a, b) => b.t - a.t);
    store.set("logs", logs.slice(0, 500));
    closeSheet(); toast("已記錄");
    if (state.tab === "Car") { $("#logSec").innerHTML = logHTML(); bindLog(); }
  };
}

/* ---------- 更多：收藏、顯示設定、資料來源 ---------- */
function renderMore() {
  const v = $("#vMore");
  const favs = Object.values(store.get("favs", {})).map(x => ({ ...x, d: state.pos ? meters(state.pos, x) : 0 })).sort((a, b) => a.d - b.d);
  const k = store.get("tdxKey", null) || {}, kk = tdxKeys();
  v.innerHTML = `
    <div class="sec"><h3>★ 收藏的充電站</h3>${favs.length ? favs.map(x => `<div class="log" data-fid="${esc(x.id)}" style="cursor:pointer"><div class="grow"><b>${esc(x.name)}</b><div class="dim">${state.pos ? fmtDist(x.d) + " · " : ""}${esc(x.addr || "")}</div></div><button class="go" data-fgo="${esc(x.id)}" aria-label="導航">${ico("nav")}</button></div>`).join("") : `<div class="dim">在充電站詳細頁按「收藏」，常去的站就會出現在這裡。</div>`}</div>

    <div class="sec"><h3>＋ 我新增的充電站</h3>${myStations().length ? myStations().map(x => `<div class="log" data-fid="${esc(x.id)}" style="cursor:pointer"><div class="grow"><b>${esc(x.name)}</b><div class="dim">${esc([x.company, x.addr].filter(Boolean).join(" · "))}</div>${state.all.find(y => y.id === x.id)?.dup ? `<div style="color:var(--ok);font-weight:700;font-size:.85rem">✓ 官方已收錄，可刪除</div>` : ""}</div><button class="go" data-fgo="${esc(x.id)}" aria-label="導航">${ico("nav")}</button></div>`).join("") : `<div class="dim">資料裡找不到的站（例如新開的快充站），可以自己加進來。</div>`}
      <div class="btns" style="margin-top:10px"><button class="btn" id="sAddMy">＋ 新增充電站</button></div></div>

    <div class="sec"><h3>Aa 字體大小</h3>${fsPickerHTML()}<div class="preview">這是目前的字體大小，看起來舒服就可以了。</div></div>

    <div class="sec"><h3>顯示</h3>
      <div class="field"><span>外觀</span><div class="pick" id="sTheme">${[["auto", "跟隨系統"], ["light", "淺色"], ["dark", "深色"]].map(([k, l]) => `<button data-v="${k}" class="${settings.theme === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <label class="switch"><span>高對比（文字更清楚）</span><input type="checkbox" id="sContrast" ${store.get("contrast", false) ? "checked" : ""}></label>
      <label class="switch"><span>顯示沒有註明接頭的站</span><input type="checkbox" id="sUnknown" ${settings.showUnknown ? "checked" : ""}></label>
      <div class="field" style="margin-top:10px"><span>慣用導航 App</span><div class="pick" id="sNav">${[["google", "Google 地圖"], ["apple", "Apple 地圖"], ["waze", "Waze"]].map(([k, l]) => `<button data-v="${k}" class="${settings.nav === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="field"><span>預設搜尋範圍</span><div class="pick" id="sRad">${RADII.slice(0, 5).map(r => `<button data-v="${r}" class="${settings.radius === r ? "on" : ""}">${fmtDist(r)}</button>`).join("")}</div></div>
    </div>

    <div class="sec" id="tdxSec"><h3>${ico("key")} 即時空槍數（TDX 金鑰）</h3>
      <p class="dim" style="margin-top:0">交通部 TDX 提供台灣各縣市與國道服務區充電樁的即時狀態。申請免費的「基礎會員」即可（不用訂閱付費方案；免費會員每分鐘可查 5 次，App 會自動控制），，在「會員中心 → 資料服務 → API 金鑰」取得 Client Id 與 Client Secret 貼到下面。${kk?.shared ? "<br><b>目前沿用「找車位」App 的金鑰。</b>" : ""}</p>
      <label class="field"><span>Client Id</span><input id="tId" value="${esc(k.id || "")}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>Client Secret</span><input id="tSec" type="password" value="${esc(k.secret || "")}" autocomplete="off"></label>
      <div class="btns"><button class="btn pri" id="tSave">儲存並測試</button><a class="btn" href="https://tdx.transportdata.tw/register" target="_blank" rel="noopener">申請會員</a></div>
      <div class="dim" id="tMsg" style="margin-top:8px">${esc(tdx.msg || "")}</div>
    </div>

    <div class="sec" id="ocmSec"><h3>${ico("key")} 更多民間充電站（Open Charge Map，選用）</h3>
      <p class="dim" style="margin-top:0">Open Charge Map 是全球充電站資料庫，收錄許多民間充電網路，可補足其他來源沒有的站。免費註冊後在「My Profile → My Apps」建立 API Key 貼到下面。${state.ocmErr ? "<br><b>⚠️ 上次查詢失敗，請確認金鑰。</b>" : ""}</p>
      <label class="field"><span>API Key</span><input id="oKey" value="${esc(store.get("ocmKey", ""))}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <div class="btns"><button class="btn pri" id="oSave">儲存</button><a class="btn" href="https://openchargemap.org/site/develop/api" target="_blank" rel="noopener">申請金鑰</a></div>
    </div>

    <div class="sec tips"><h3>使用小技巧</h3><ul>
      <li>右上角 <b>Aa</b> 可以隨時調整字體大小。</li>
      <li>綠色數字是「現在可用的充電槍」，橘色「滿」代表全部有人在充。</li>
      <li>每個站都會標出 🏢 營運公司；篩選列的「營運商」可以只看民營、公有或某一家。</li>
      <li>在「我的車」選好接頭，按 <b>🚗 適合我的車</b> 只看能用的站。</li>
      <li>地圖上長按任一點，可以找那附近的充電站。</li>
      <li>資料裡沒有的站，按地圖右下角的 <b>＋</b> 就能自己新增。</li>
      <li>iPhone：Safari 分享 → 「加入主畫面」就能像 App 一樣使用；Android：Chrome 選單 → 「安裝應用程式」。</li>
    </ul></div>

    <div class="sec"><h3>資料來源與隱私</h3><div class="dim">
      充電站與即時狀態：交通部 TDX 運輸資料流通服務（政府資料開放授權）、© OpenStreetMap contributors（ODbL，<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">授權說明</a>）、Open Charge Map（選用，CC BY 4.0）。營運公司依站名、品牌與營運商連結辨識，可能有誤。地址搜尋：Nominatim、Photon；路線：OSRM；地圖：Leaflet。<br>
      沒有帳號與追蹤；查詢時會把大概位置送到上述服務。我的車、收藏、充電紀錄、金鑰只存在您的手機裡。<br>費率與狀態可能有延遲，請以現場為準。<br>本 App 為個人製作，與各充電營運商、車廠及資料提供單位無關；營運公司名稱僅用於標示該站的營運者，商標權屬各公司所有。</div>
      <div class="btns" style="margin-top:10px"><button class="btn sm" id="sGuide">重看新手引導</button><button class="btn sm danger" id="sReset">清除所有資料</button></div>
    </div>
    <p class="dim" style="text-align:center">找充電 v${VERSION}（${RELEASED}）<br>${esc(CHANGELOG[0][2])}</p>`;
  v.querySelectorAll("[data-fid]").forEach(el => el.onclick = e => { const g = e.target.closest("[data-fgo]"); if (g) return openNav(findItem(g.dataset.fgo)); openDetail(el.dataset.fid); });
  bindFsPicker(v);
  const pick = (id, fn) => $(id).querySelectorAll("button").forEach(b => b.onclick = () => { $(id).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); fn(b.dataset.v); });
  pick("#sTheme", t => { settings.theme = t; saveSettings(); applyTheme(); });
  pick("#sNav", n => { settings.nav = n; saveSettings(); });
  pick("#sRad", r => { settings.radius = +r; saveSettings(); setRadius(+r); });
  $("#sContrast").onchange = e => { store.set("contrast", e.target.checked); if (e.target.checked) document.documentElement.dataset.contrast = "1"; else delete document.documentElement.dataset.contrast; };
  $("#sUnknown").onchange = e => { settings.showUnknown = e.target.checked; saveSettings(); render(true); };
  $("#tSave").onclick = async () => {
    const id = $("#tId").value.trim(), secret = $("#tSec").value.trim();
    if (!id || !secret) { store.del("tdxKey"); store.del("tdxTok"); $("#tMsg").textContent = "已清除金鑰"; return; }
    store.set("tdxKey", { id, secret }); store.del("tdxTok"); store.del("tdxAnonFail");
    $("#tMsg").textContent = "測試中…";
    try { await tdxToken(true); $("#tMsg").textContent = "✅ 金鑰可以使用"; tdx.base = {}; load(); }
    catch { $("#tMsg").textContent = "❌ 驗證失敗，請確認 Client Id／Secret 是否正確"; }
  };
  $("#oSave").onclick = () => { const k = $("#oKey").value.trim(); k ? store.set("ocmKey", k) : store.del("ocmKey"); ocmCache.clear(); toast(k ? "已儲存，重新搜尋中" : "已移除金鑰"); load({ keepRadius: true }); };
  $("#sGuide").onclick = () => onboarding();
  $("#sAddMy").onclick = () => startAddMy();
  $("#sReset").onclick = () => {
    if (!confirm("清除我的車、收藏、充電紀錄、金鑰等所有資料？")) return;
    Object.keys(localStorage).filter(k => k.startsWith("ev_")).forEach(k => localStorage.removeItem(k));
    location.reload();
  };
}
function saveSettings() { store.set("settings", settings); }
function applyTheme() {
  if (settings.theme === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = settings.theme;
  store.set("theme", settings.theme);
  const dark = settings.theme === "dark" || (settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  $('meta[name="theme-color"]').content = dark ? "#132a3e" : "#e3f1fb";
}

/* ---------- 定位說明 ---------- */
function openLocHelp() {
  openSheet(`<div class="shead"><h2>開啟定位</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec tips"><h4>iPhone</h4><ol><li>打開「設定」→「隱私權與安全性」→「定位服務」，確認已開啟</li><li>往下找到「Safari 網站」（若已加入主畫面則找「找充電」），選「使用 App 期間」</li><li>「精確位置」打開，距離會更準</li><li>回到這裡按右上角 ◎ 重新定位</li></ol></div>
    <div class="sec tips"><h4>Android</h4><ol><li>下拉通知列，打開「定位」</li><li>Chrome 網址列左邊的圖示 →「權限」→「位置」選「允許」</li><li>回到這裡按右上角 ◎ 重新定位</li></ol></div>
    <button class="btn pri block" id="hRetry">${ico("gps")}重新定位</button>`);
  $("#hRetry").onclick = () => { closeSheet(); locate(true); };
}

/* ---------- 新手引導（第一次開啟） ---------- */
function onboarding() {
  openSheet(`<div class="shead"><h2>歡迎使用「找充電」⚡</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec"><h3>1. 字體要多大？</h3>${fsPickerHTML()}<div class="preview">附近充電站 · 剩 2 槍可用 · 350 m</div></div>
    <div class="sec"><h3>2. 您的車用哪種接頭？</h3><p class="dim" style="margin-top:0">可複選，之後也能在「我的車」修改。不確定可以先跳過。</p>
      <div class="pick" id="oConns">${CT_ORDER.map(k => `<button data-c="${k}" class="${car.conns.includes(k) ? "on" : ""}">${CT[k].dc === true ? "⚡" : CT[k].dc === false ? "🔌" : "🅃"} ${CT[k].n}<small>${CT[k].d}</small></button>`).join("")}</div></div>
    <button class="btn pri block" id="oGo" style="min-height:3.4rem;font-size:1.05rem">開始找充電站</button>`, () => store.set("onboarded", true));
  const sh = $("#sheet");
  bindFsPicker(sh);
  $("#oConns").querySelectorAll("button").forEach(b => b.onclick = () => {
    const k = b.dataset.c, i = car.conns.indexOf(k);
    i >= 0 ? car.conns.splice(i, 1) : car.conns.push(k);
    b.classList.toggle("on", i < 0); saveCar();
  });
  $("#oGo").onclick = () => {
    store.set("onboarded", true);
    if (car.conns.length && !state.filters.has("mine")) { state.filters.add("mine"); saveFilters(); }
    syncControls(); closeSheet(); render(true);
  };
}

/* ---------- 控制項 ---------- */
function saveFilters() { store.set("filters", [...state.filters]); }
function syncControls() {
  $$("#chips [data-f]").forEach(b => { const on = state.filters.has(b.dataset.f); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  const sel = $("#radius");
  if (![...sel.options].some(o => +o.value === state.radius)) sel.add(new Option(fmtDist(state.radius), state.radius));
  sel.value = state.radius; $("#sort").value = state.sort;
  $("#chipMine").textContent = car.conns.length ? `🚗 適合我的車（${car.conns.map(c => CT[c].n).join("、")}）` : "🚗 適合我的車";
}
function setRadius(r) {
  state.userRadius = r; state.radius = r; state.autoExpanded = false; syncControls();
  if (state.fetchR >= r && state.loadCenter && meters(state.loadCenter, center()) < 50) { state.more = 0; render(); }
  else load({ keepRadius: true, noExpand: true });
}
function switchTab(t) {
  state.tab = t;
  $$("#tabs button").forEach(b => { const on = b.dataset.t === t; b.classList.toggle("on", on); b.setAttribute("aria-current", on ? "page" : "false"); });
  for (const n of ["List", "Map", "Route", "Car", "More"]) $("#v" + n).hidden = n !== t;
  $("#bar").hidden = !(t === "List" || t === "Map");
  $("#searchWrap").hidden = !(t === "List" || t === "Map");
  if (t === "Map") { initMap(); setTimeout(() => { map.invalidateSize(); renderMap(); }, 30); }
  if (t === "Route") renderRoute();
  if (t === "Car") renderCar();
  if (t === "More") renderMore();
  $("#v" + t).scrollTop = 0;
}

/* ---------- 啟動 ---------- */
function init() {
  applyTheme();
  syncControls();
  $("#tabs").onclick = e => { const b = e.target.closest("button"); if (b) switchTab(b.dataset.t); };
  $("#chips").addEventListener("click", e => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    const f = b.dataset.f;
    if (f === "mine" && !car.conns.length) { toast("先在「我的車」選接頭規格"); switchTab("Car"); return; }
    state.filters.has(f) ? state.filters.delete(f) : state.filters.add(f);
    saveFilters(); syncControls(); state.more = 0; render();
  });
  $("#radius").onchange = e => setRadius(+e.target.value);
  $("#opSel").onchange = e => { state.op = e.target.value; state.more = 0; render(); };
  $("#sort").onchange = e => { state.sort = e.target.value; store.set("sort", state.sort); render(); };
  $("#refresh").onclick = () => { tdx.live = {}; osmCache.clear(); load({ keepRadius: true }); };
  $("#relocate").onclick = () => { if (state.dest) clearDest(); locate(true); };
  $("#fsBtn").onclick = openFsSheet;
  $("#locBtn").onclick = () => state.locErr ? openLocHelp() : state.dest ? clearDest() : locate(true);
  $("#destClear").onclick = clearDest;
  $("#scrim").onclick = closeSheet;
  $("#fabAdd").onclick = () => startAddMy();
  $("#fabMe").onclick = () => { if (state.mapRoute) { state.mapRoute = false; } if (state.dest) clearDest(); if (state.pos) map.setView([state.pos.lat, state.pos.lng], 15); locate(true); };
  $("#searchHere").onclick = () => { const c = map.getCenter(); setDest({ lat: c.lat, lng: c.lng, name: "地圖上的這個區域" }); };
  attachSuggest($("#q"), $("#sugg"), p => state.picking ? pickGoto(p) : setDest(p));
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
  const net = () => { $("#offline").hidden = navigator.onLine; };
  addEventListener("online", () => { net(); load({ keepRadius: true }); }); addEventListener("offline", net); net();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && state.loadedAt && Date.now() - state.loadedAt > 60e3) refreshLive(); });
  setInterval(refreshLive, 60e3);
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);

  // 先顯示上次的結果（離線也能看）
  const last = store.get("lastList", null);
  if (last && Date.now() - last.t < 7 * 86400e3) { state.all = last.all.map(finish); state.center = last.c; state.loadedAt = last.t; state.all.forEach(x => x.d = meters(last.c, x)); render(); }
  else render();

  const sp = new URLSearchParams(location.search);
  const at = sp.get("at")?.split(",").map(Number);
  if (at && at.length === 2 && at.every(Number.isFinite)) setDest({ lat: at[0], lng: at[1], name: sp.get("n") || "分享的位置" });
  const tab = { map: "Map", route: "Route", car: "Car", more: "More" }[sp.get("tab")];
  if (tab) switchTab(tab);
  checkPerm().then(() => { if (state.perm === "denied") locFail("denied"); else locate(false); });
  if (!store.get("onboarded", false)) setTimeout(onboarding, 400);
  registerSW();
}
function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("sw.js").then(reg => {
    const ask = w => { $("#upd").hidden = false; $("#updBtn").onclick = () => w.postMessage("SKIP_WAITING"); };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener("updatefound", () => { const w = reg.installing; w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); }); });
    setInterval(() => reg.update().catch(() => {}), 30 * 60e3);
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
}

init();
