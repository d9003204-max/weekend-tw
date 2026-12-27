/* 找車位 — 附近停車場 PWA
 * 資料：OpenStreetMap（Overpass API，全球可用）＋ 交通部 TDX 即時剩餘車位（台灣各縣市，選用）
 * 純前端、無後端；個人資料（收藏、停車位置、金鑰）只存在本機 localStorage。 */
"use strict";
const VERSION = "1.4.2";
const RELEASED = "2026-12-27";
const CHANGELOG = [
  ["1.4.2", "2026-12-27", "從「週末去哪玩」進來時，左下方有「‹ 週末去哪玩」可返回"],
  ["1.4.1", "2026-12-10", "修正：伺服器忙碌時找不到停車場。放寬查詢時間、全部失敗會再試一輪，並改用手機裡附近的舊資料或備用來源先顯示，30 秒後自動重試；忙碌時不再誤顯示「這附近沒有資料」"],
  ["1.4.0", "2026-12-09", "加速：打開 App 先用上次位置與手機裡存的資料立即顯示；走過的地區存 14 天；多台伺服器同時查、誰快用誰；停車場與即時車位分開顯示，不必等全部完成"],
  ["1.3.1", "2026-12-08", "修正：移動到不同地區時停車場清單不會更新。改為與上次搜尋地點比較，走超過約 200～600 m 自動重新搜尋，小幅移動也即時更新距離與排序；從背景回到 App 會重新定位；自動擴大的範圍不再帶到下一個地區；地址隨移動更新"],
  ["1.3.0", "2026-12-07", "開啟 App 自動定位，每次開啟最多只要求一次定位（重新定位、記錄停車都沿用）；手機設定為每次詢問時，提示如何改成「允許」；設定頁新增定位狀態"],
  ["1.2.1", "2026-12-07", "圖示檔案改名，讓 iPhone 與瀏覽器一定會抓到新圖示"],
  ["1.2.0", "2026-12-07", "改為清爽的薄荷綠淺色配色、文字對比更清楚；新圖示；調整字體大小時版面不會跑掉（大字體在小螢幕上卡片自動改為上下排列）"],
  ["1.1.0", "2026-12-07", "改為沉穩的炭黑配色；標頭新增「Aa」字體大小（小／中／大）；沒有即時車位的停車場改為灰色並標示「無即時資料」；未具名停車場標示清楚"],
  ["1.0.0", "2026-12-07", "第一版：定位、附近停車場依距離排序、即時剩餘車位（TDX）、篩選、地圖、目的地搜尋、我的車（位置／照片／計時）、收藏"],
];

/* ---------- 小工具 ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem("pk_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("pk_" + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem("pk_" + k); } catch {} },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
function meters(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function bearing(a, b) {
  const toR = Math.PI / 180, y = Math.sin((b.lng - a.lng) * toR) * Math.cos(b.lat * toR);
  const x = Math.cos(a.lat * toR) * Math.sin(b.lat * toR) - Math.sin(a.lat * toR) * Math.cos(b.lat * toR) * Math.cos((b.lng - a.lng) * toR);
  return (Math.atan2(y, x) / toR + 360) % 360;
}
const DIRS = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
const dirName = deg => DIRS[Math.round(deg / 45) % 8];
const fmtDist = m => m < 1000 ? `${Math.round(m / 10) * 10 || Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const walkMin = m => Math.max(1, Math.round(m * 1.3 / 75));           // 繞路係數 1.3、步行 75 m/分
const fmtMin = s => { const m = Math.round(s / 60); return m < 60 ? `${Math.max(1, m)} 分` : `${Math.floor(m / 60)} 時 ${m % 60} 分`; };
const hhmm = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "剛剛"; const m = Math.round(s / 60);
  return m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.round(m / 60)} 小時前` : `${Math.round(m / 1440)} 天前`;
}
function dur(ms) {
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60);
  return h ? `${h} 小時 ${m % 60} 分` : `${m} 分鐘`;
}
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
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  car: '<path d="M5 17h14M6 17v2M18 17v2M4 13l2-6h12l2 6v4H4z"/><circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m9 21 2-6 3 3v3M7 12l3-4 4 1 2 4 3 1M10 8l-1 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  cam: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  map: '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  gps: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  p: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M15 8l2 2"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
};
const ico = (n, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24">${IC[n]}</svg>`;

/* ---------- 狀態 ---------- */
const DEFAULT_POS = { lat: 25.0478, lng: 121.5170, name: "台北車站" };
const RADII = [300, 500, 1000, 2000, 5000];
const settings = Object.assign({ theme: "auto", fs: "m", nav: "google", drive: true, showPrivate: false, radius: 500 }, store.get("settings", {}));
const state = {
  pos: null, posReal: false, acc: 0, posTime: 0, addr: "", locErr: "",
  dest: null,                         // {lat,lng,name} 目的地模式
  veh: store.get("veh", "car"), radius: settings.radius, userRadius: settings.radius, sort: store.get("sort", "dist"),
  filters: new Set(store.get("filters", [])),
  osm: [], tdx: [], all: [], shown: [], usedRadius: 0, loading: false, loadedAt: 0, center: null, err: "",
  drive: new Map(), driveFor: "", more: 0,
  tab: "List", sel: null,
};
const center = () => state.dest || state.pos || DEFAULT_POS;

/* ---------- 定位 ---------- */
let watchId = null;
let geoAt = null;          // 上次查地址的位置
function gotPos(p, manual) {
  const np = { lat: p.coords.latitude, lng: p.coords.longitude };
  const first = !state.posReal;
  state.pos = np; state.posReal = true; state.acc = p.coords.accuracy; state.posTime = Date.now(); state.locErr = "";
  store.set("lastPos", { ...np, t: state.posTime });
  $("#loc").className = "loc";
  showLoc();
  updateMeOnMap();
  if (!state.dest) {
    if (manual || needReload(np)) load();
    else followPos(np);
  }
  if (first || manual || !geoAt || meters(geoAt, np) > 60) reverseGeocode(np);
  if (state.tab === "Car") renderCar();
  if (manual) toast("已更新目前位置");
}
// 離上次搜尋中心多遠就重新搜尋：已抓的資料範圍（fetchR）還涵蓋目前搜尋圈就不必重抓，最多走 600 m 一定重抓
function needReload(np) {
  const lc = state.loadCenter; if (!lc) return true;
  const slack = Math.max(0, (state.fetchR || state.radius) - state.radius);
  return meters(lc, np) > Math.min(600, Math.max(200, slack * 0.8)) || Date.now() - (state.loadStarted || state.loadedAt || 0) > 15 * 60e3;
}
// 小幅移動：以目前位置重算距離與排序（不重新下載），最多每 3 秒重畫一次
let followTimer = null;
function followPos(np) {
  if (followTimer) return;
  followTimer = setTimeout(() => {
    followTimer = null;
    if (state.dest || state.loading || !state.pos) return;
    state.center = { ...state.pos };
    state.all.forEach(x => x.d = meters(state.center, x));
    render(true);
  }, state.all.length ? 600 : 0);
}
let lastFix = null, lastFixAt = 0, fixWaiters = [], manualPending = false;
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const GEO_OPT = { enableHighAccuracy: true, maximumAge: 60000, timeout: 20000 };
function startWatch() {
  if (watchId != null) return;
  watchId = navigator.geolocation.watchPosition(p => {
    lastFix = p; lastFixAt = Date.now();
    const w = fixWaiters; fixWaiters = [];
    if (w.length) w.forEach(f => f(p));
    else { gotPos(p, manualPending); manualPending = false; }
  }, err => {
    if (err.code === 1) { navigator.geolocation.clearWatch(watchId); watchId = null; manualPending = false; locFail("denied"); return; }
    if (!state.posReal) locFail("timeout");
  }, GEO_OPT);
}
function nextFix(ms) {
  return new Promise(res => {
    const f = p => { clearTimeout(t); res(p); };
    const t = setTimeout(() => { fixWaiters = fixWaiters.filter(x => x !== f); res(null); }, ms);
    fixWaiters.push(f);
  });
}
// 取得目前位置：優先用剛收到的定位，避免再呼叫一次定位（iPhone 每呼叫一次都可能再問一次）
async function freshFix(maxAge, wait) {
  if (lastFix && Date.now() - lastFixAt < maxAge) return lastFix;
  if (watchId != null) { const p = await nextFix(wait); if (p) return p; }
  return new Promise(res => navigator.geolocation.getCurrentPosition(q => { lastFix = q; lastFixAt = Date.now(); res(q); }, () => res(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
}
async function locate(manual) {
  $("#loc").className = "loc wait";
  if (!state.posReal) $("#locAddr").textContent = "定位中…";
  if (!("geolocation" in navigator)) return locFail("unsupported");
  if (watchId == null) { manualPending = manual; startWatch(); return; }
  if (!manual) return;
  const p = await freshFix(8000, 6000);
  if (p) gotPos(p, true); else locFail("timeout");
}
// 回到前景：重新啟動定位監聽（背景時 iPhone 會暫停定位），拿到新位置後由 gotPos 判斷是否換了地區
function resumeLocate() {
  if (!("geolocation" in navigator) || state.perm === "denied" || state.locErr === "denied") return;
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  $("#loc").className = "loc wait";
  startWatch();
  setTimeout(() => { if ($("#loc").className === "loc wait" && state.posReal) $("#loc").className = "loc"; }, 15000);
}
// 查詢權限狀態（不會跳出詢問）：已允許就直接定位；每次都會詢問的 iPhone，提示改成「允許」
async function checkPerm() {
  try {
    const st = await navigator.permissions.query({ name: "geolocation" });
    state.perm = st.state;
    if (st.state === "prompt") store.set("askCount", store.get("askCount", 0) + 1);
    st.onchange = () => {
      state.perm = st.state;
      if (st.state === "granted" && !state.posReal) locate(true);
      if (state.tab === "More") renderMore();
    };
  } catch { state.perm = "unknown"; if (IS_IOS) store.set("askCount", store.get("askCount", 0) + 1); }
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
    const msg = { denied: "未允許定位", timeout: "定位逾時", unsupported: "不支援定位" }[state.locErr];
    lbl.innerHTML = `${msg} · 點這裡看如何開啟`;
    addr.textContent = state.posTime ? `上次位置（${ago(state.posTime)}）` : `以${DEFAULT_POS.name}為中心`;
    return;
  }
  const acc = state.acc < 1000 ? `±${Math.round(state.acc)} m` : `±${(state.acc / 1000).toFixed(1)} km`;
  lbl.innerHTML = `目前位置 · 精準度 ${acc}${state.acc > 300 ? " ⚠️" : ""}`;
  addr.textContent = state.addr || `${state.pos.lat.toFixed(5)}, ${state.pos.lng.toFixed(5)}`;
}

/* 地址（反查）：Nominatim 為主、Photon 備援；同一點不重查 */
let geoBusy = false;
async function reverseGeocode(p) {
  if (geoBusy) return; geoBusy = true;
  const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  const cache = store.get("geoCache", {});
  try {
    if (cache[key]) { state.addr = cache[key]; geoAt = { ...p }; }
    else {
      let a = "";
      try {
        const j = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p.lat}&lon=${p.lng}&zoom=18&addressdetails=1&accept-language=zh-TW`, {}, 8000);
        a = fmtAddr(j.address || {}) || (j.display_name || "").split(",").slice(0, 3).reverse().join("");
      } catch {
        const j = await fetchJSON(`https://photon.komoot.io/reverse?lat=${p.lat}&lon=${p.lng}`, {}, 8000);
        const pr = j.features?.[0]?.properties || {};
        a = [pr.city || pr.county, pr.district, pr.street || pr.name, pr.housenumber ? pr.housenumber + (/^\d+$/.test(pr.housenumber) ? "號" : "") : ""].filter(Boolean).join("");
      }
      if (a) {
        state.addr = a; cache[key] = a; geoAt = { ...p };
        const ks = Object.keys(cache); if (ks.length > 60) delete cache[ks[0]];
        store.set("geoCache", cache);
      }
    }
    if (!state.locErr) showLoc();
  } catch {} finally { geoBusy = false; }
}
function fmtAddr(a) {
  const hn = a.house_number ? a.house_number + (/^\d+(-\d+)?$/.test(a.house_number) ? "號" : "") : "";
  const parts = [a.city || a.county || a.state, a.suburb || a.city_district || a.town || a.village, a.road || a.pedestrian || a.neighbourhood, hn];
  const out = [];
  for (const x of parts) if (x && !out.includes(x)) out.push(x);
  return out.join("");
}

/* ---------- 資料：OpenStreetMap（Overpass） ---------- */
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
let overpassIdx = store.get("ovIdx", 0) % OVERPASS.length;
const AREA_TTL = 14 * 86400e3;   // 停車場位置很少變動：存 14 天
const AREA_FRESH = 12 * 3600e3;  // 超過 12 小時就在背景偷偷更新
const AREA_PAD = 300;            // 多抓 300 m，稍微移動不必重抓
function areaFind(c, need, kind) {
  let best = null;
  for (const e of store.get("areas", [])) {
    if (e.k !== kind || Date.now() - e.t > AREA_TTL) continue;
    if (meters(e.c, c) + need <= e.r && (!best || e.t > best.t)) best = e;
  }
  return best;
}
function areaSave(c, r, kind, items) {
  let list = store.get("areas", []).filter(e => !(e.k === kind && meters(e.c, c) + e.r <= r) && Date.now() - e.t < AREA_TTL);
  list.unshift({ k: kind, c: { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5) }, r, t: Date.now(), items });
  list = list.slice(0, 10);
  while (list.length && !store.set("areas", list)) list.pop();   // 空間不足就丟掉最舊的
}
// 同時問多台伺服器：第一台 2.5 秒沒回應就加問下一台，誰先回來用誰
function overpassFetch(q) {
  return new Promise((resolve, reject) => {
    const order = OVERPASS.map((_, i) => (overpassIdx + i) % OVERPASS.length);
    const ctls = []; let done = false, fails = 0, started = 0, hedge = null;
    const finish = () => { done = true; clearInterval(hedge); ctls.forEach(c => c.abort()); };
    const startNext = () => {
      if (done || started >= order.length) return;
      const idx = order[started++], ctl = new AbortController(); ctls.push(ctl);
      const tm = setTimeout(() => ctl.abort(), 25000);
      fetch(OVERPASS[idx], { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body: "data=" + encodeURIComponent(q), signal: ctl.signal })
        .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(j => {
          clearTimeout(tm);
          if (done) return;
          if (!(j.elements || []).length && /error|timed out/i.test(j.remark || "")) throw new Error("overpass busy");
          if (idx !== overpassIdx) { overpassIdx = idx; store.set("ovIdx", idx); }
          finish(); resolve(j);
        })
        .catch(e => { clearTimeout(tm); if (done) return; if (++fails >= order.length) { finish(); reject(e); } else startNext(); });
    };
    startNext();
    hedge = setInterval(startNext, 3000);
  });
}
async function fetchOSM(c, need, veh, ev, opt = {}) {
  const kind = veh + (ev ? "+ev" : "");
  if (!opt.force) {
    const e = areaFind(c, need, kind);
    if (e) return { items: e.items, t: e.t, cover: e.r - meters(e.c, c) };
  }
  const r = Math.round(need + AREA_PAD);
  const a = `(around:${r},${c.lat.toFixed(5)},${c.lng.toFixed(5)})`;
  const parts = veh === "moto"
    ? [`nwr["amenity"="motorcycle_parking"]${a};`, `nwr["amenity"="parking"]["motorcycle"~"yes|designated"]${a};`]
    : [`nwr["amenity"="parking"]${a};`, ...(ev ? [`nwr["amenity"="charging_station"]${a};`] : [])];
  const q = `[out:json][timeout:25];(${parts.join("")});out center tags qt;`;
  let j;
  try { j = await overpassFetch(q); }
  catch (e1) {
    try { await sleep(2000); j = await overpassFetch(q); }        // 再試一輪
    catch (e2) {
      const fb = await osmFallback(c, need, veh, kind);
      if (fb) return fb;
      throw e2;
    }
  }
  const items = (j.elements || []).map(osmItem).filter(Boolean);
  areaSave(c, r, kind, items);
  return { items, t: Date.now(), cover: r };
}
// 備援：(a) 手機裡和這裡有重疊的舊資料（不限新舊）(b) Photon 搜尋有名稱的停車場
async function osmFallback(c, need, veh, kind) {
  let best = null, bestGap = Infinity;
  for (const e of store.get("areas", [])) {
    if (e.k !== kind) continue;
    const gap = meters(e.c, c) + need - e.r;          // <0 代表完全涵蓋
    if (meters(e.c, c) < e.r && gap < bestGap) { best = e; bestGap = gap; }
  }
  if (best) return { items: best.items, t: best.t, cover: Math.max(0, best.r - meters(best.c, c)), partial: "cache" };
  try {
    const tag = veh === "moto" ? "amenity:motorcycle_parking" : "amenity:parking";
    const j = await fetchJSON(`https://photon.komoot.io/reverse?lat=${c.lat}&lon=${c.lng}&radius=${(need / 1000).toFixed(1)}&limit=50&osm_tag=${tag}`, {}, 12000);
    const items = (j.features || []).map(f => {
      const pr = f.properties || {}, [lng, lat] = f.geometry?.coordinates || [];
      if (lat == null || !pr.osm_id) return null;
      const type = { N: "node", W: "way", R: "relation" }[pr.osm_type] || "node";
      const tags = { amenity: veh === "moto" ? "motorcycle_parking" : "parking", name: pr.name || "", "addr:street": pr.street || "", "addr:housenumber": pr.housenumber || "", "addr:district": pr.district || "" };
      return osmItem({ type, id: pr.osm_id, lat, lon: lng, tags });
    }).filter(Boolean);
    if (items.length) return { items, t: Date.now(), cover: need, partial: "photon" };
  } catch {}
  return null;
}
const PTYPE = { underground: "地下", "multi-storey": "立體", surface: "平面", street_side: "路邊", lane: "路邊", on_kerb: "路邊", half_on_kerb: "路邊", rooftop: "頂樓", carports: "車棚", garage_boxes: "車庫", layby: "路邊", sheds: "車棚" };
function osmItem(e) {
  const t = e.tags || {};
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (lat == null) return null;
  const kind = t.amenity === "charging_station" ? "charge" : t.amenity === "motorcycle_parking" ? "moto" : "car";
  const ptype = t.parking || (t.amenity === "parking" && t.building === "parking" ? "multi-storey" : "") || "";
  const access = t.access || "";
  const num = v => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
  const capCharging = num(t["capacity:charging"]) ?? (kind === "charge" ? num(t.capacity) ?? 1 : null);
  const opType = t["operator:type"] || "";
  const isPublic = /public|government|municipal/.test(opType) || /政府|市府|區公所|交通局|停管|停車管理|公所|國有|公有|鄉公所|鎮公所/.test(t.operator || "") ? true : null;
  let name = t["name:zh-Hant"] || t["name:zh_TW"] || t.name || t["name:zh"] || "";
  const street = t["addr:street"] || "";
  const generic = !name;
  if (!name) {
    const base = kind === "charge" ? "充電站" : kind === "moto" ? "機車停車區" : (PTYPE[ptype] ? `${PTYPE[ptype]}停車${/路邊/.test(PTYPE[ptype]) ? "格" : "場"}` : "停車場") + "（未具名）";
    name = access === "customers" && t.operator ? `${t.operator} 顧客停車場` : t.operator && kind !== "car" ? `${t.operator} ${base}` : (street ? base.replace("（未具名）", `（${street}）`) : base);
  }
  const fee = t.fee === "no" ? false : /^(yes|interval)/.test(t.fee || "") ? true : null;
  const addr = [t["addr:city"], t["addr:district"], street, t["addr:housenumber"] ? t["addr:housenumber"] + (/^\d+$/.test(t["addr:housenumber"]) ? "號" : "") : ""].filter(Boolean).join("");
  return {
    id: `osm:${e.type[0]}${e.id}`, src: "osm", name, generic, lat, lng, kind, ptype, access,
    fee, feeText: t.charge || t["parking:fee"] || t["fee:conditional"] || "",
    hours: t.opening_hours || "", cap: num(t.capacity), capDisabled: num(t["capacity:disabled"]), capCharging,
    capMoto: num(t["capacity:motorcycle"]),
    operator: t.operator || "", isPublic, addr, phone: t.phone || t["contact:phone"] || "", web: t.website || t["contact:website"] || "",
    maxheight: t.maxheight || "", covered: t.covered === "yes" || /underground|multi-storey|rooftop|garage/.test(ptype) || t.building === "parking",
    payment: Object.keys(t).filter(k => k.startsWith("payment:") && t[k] === "yes").map(k => k.slice(8)),
    socket: Object.keys(t).filter(k => /^socket:[^:]+$/.test(k)).map(k => k.slice(7)),
    note: t.description || t.note || "",
  };
}

/* ---------- 資料：TDX 即時剩餘車位 ---------- */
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
function citiesFor(c) {
  if (!inTaiwan(c)) return [];
  const d = CITIES.map(x => [x, meters(c, { lat: x[2], lng: x[3] })]).sort((a, b) => a[1] - b[1]);
  return d.filter(([, m]) => m <= d[0][1] + 12000).slice(0, 3).map(([x]) => x);
}
const tdx = { status: "idle", msg: "", parks: {}, avail: {}, anon: false };
function tdxKeys() { const k = store.get("tdxKey", null); return k && k.id && k.secret ? k : null; }
async function tdxToken(force) {
  const k = tdxKeys(); if (!k) return null;
  const tok = store.get("tdxTok", null);
  if (!force && tok && tok.exp > Date.now() + 60e3 && tok.id === k.id) return tok.v;
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: k.id, client_secret: k.secret });
  const j = await fetchJSON(`${TDX}/auth/realms/TDXConnect/protocol/openid-connect/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }, 15000);
  store.set("tdxTok", { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, id: k.id });
  return j.access_token;
}
async function tdxGet(path) {
  let tok = null;
  try { tok = await tdxToken(); } catch (e) { const er = new Error("auth"); er.auth = true; throw er; }
  const go = t => fetchJSON(TDX + path, { headers: t ? { authorization: "Bearer " + t } : {} }, 25000);
  try { return await go(tok); }
  catch (e) {
    if (e.status === 401 && tok) return go(await tdxToken(true));
    throw e;
  }
}
async function tdxParks(code) {
  const mem = tdx.parks[code];
  if (mem && Date.now() - mem.t < 6 * 3600e3) return mem.list;
  const cached = store.get("tdxP_" + code, null);
  if (cached && Date.now() - cached.t < 3 * 86400e3) { tdx.parks[code] = cached; return cached.list; }
  const j = await tdxGet(`/api/basic/v1/Parking/OffStreet/CarPark/City/${code}?%24format=JSON`);
  const arr = j.CarParks || (Array.isArray(j) ? j : []);
  const list = arr.map(p => ({
    i: p.CarParkID, n: p.CarParkName?.Zh_tw || p.CarParkName?.En || p.CarParkID,
    y: +p.CarParkPosition?.PositionLat, x: +p.CarParkPosition?.PositionLon,
    a: p.Address || "", f: p.FareDescription || "", ph: p.Telephone || p.EmergencyPhone || "",
    d: p.Description || "", pub: p.IsPublic, h: p.ServiceTime || p.OpenTime || "",
  })).filter(p => p.y && p.x);
  const rec = { t: Date.now(), list };
  tdx.parks[code] = rec;
  if (!store.set("tdxP_" + code, rec)) { // 空間不足就清掉其他縣市的快取
    Object.keys(localStorage).filter(k => k.startsWith("pk_tdxP_")).forEach(k => localStorage.removeItem(k));
    store.set("tdxP_" + code, rec);
  }
  return list;
}
async function tdxAvail(code, force) {
  const mem = tdx.avail[code];
  if (!force && mem && Date.now() - mem.t < 55e3) return mem.map;
  const j = await tdxGet(`/api/basic/v1/Parking/OffStreet/ParkingAvailability/City/${code}?%24format=JSON`);
  const arr = j.ParkingAvailabilities || (Array.isArray(j) ? j : []);
  const map = {};
  for (const a of arr) {
    const sp = {};
    for (const s of a.Availabilities || []) sp[s.SpaceType] = { total: s.NumberOfSpaces, n: s.AvailableSpaces };
    map[a.CarParkID] = { total: a.TotalSpaces, n: a.AvailableSpaces, sp, full: a.FullStatus, svc: a.ServiceStatus, t: Date.parse(a.DataCollectTime || a.SrcUpdateTime || "") || Date.now() };
  }
  tdx.avail[code] = { t: Date.now(), map };
  return map;
}
async function fetchTDX(c, r, onPartial) {
  const cs = citiesFor(c);
  if (!cs.length) { tdx.status = "outside"; tdx.msg = "不在台灣，無即時車位資料"; return []; }
  if (!tdxKeys() && store.get("tdxAnonFail", 0) > Date.now() - 3 * 3600e3) { tdx.status = "nokey"; tdx.msg = "未設定 TDX 金鑰"; return []; }
  let lastErr = null;
  const res = await Promise.allSettled(cs.map(async ([code, zh]) => ({ code, zh, near: (await tdxParks(code)).filter(p => meters(c, { lat: p.y, lng: p.x }) <= r) })));
  const ok = res.filter(x => x.status === "fulfilled").map(x => x.value);
  res.forEach(x => { if (x.status === "rejected") lastErr = x.reason; });
  if (!ok.length) {
    tdx.status = "err";
    tdx.msg = lastErr?.auth ? "TDX 金鑰驗證失敗，請檢查設定" : lastErr?.status === 429 ? "TDX 今日查詢次數已達上限" : lastErr?.status === 401 || lastErr?.status === 403 ? "TDX 需要金鑰" : "TDX 暫時連不上";
    if (!tdxKeys()) store.set("tdxAnonFail", Date.now());
    return [];
  }
  tdx.status = "ok"; tdx.msg = tdxKeys() ? "TDX 已連線" : "TDX（未登入，次數有限）"; store.del("tdxAnonFail");
  const fresh = code => tdx.avail[code] && Date.now() - tdx.avail[code].t < 55e3;
  const build = pending => ok.flatMap(({ code, zh, near }) => near.map(p => {
    const it = tdxItem(p, code, zh, tdx.avail[code]?.map?.[p.i]);
    if (pending && !fresh(code)) it.avPending = true;
    return it;
  }));
  const need = ok.filter(x => x.near.length);
  if (onPartial && need.some(x => !fresh(x.code))) onPartial(build(true));
  await Promise.allSettled(need.map(x => tdxAvail(x.code).catch(e => { lastErr = e; })));
  return build(false);
}
const SPACE = { car: 1, moto: 2, disabled: 5, ev: 7 }; // TDX 車位類型
function tdxItem(p, code, zh, av) {
  const name = p.n;
  const covered = /地下|立體|大樓|室內|塔|機械/.test(name + p.d);
  return {
    id: `tdx:${code}:${p.i}`, src: "tdx", tdxId: p.i, city: code, cityZh: zh, name, generic: false,
    lat: p.y, lng: p.x, kind: "car", ptype: /地下/.test(name) ? "underground" : /立體|塔/.test(name) ? "multi-storey" : /路邊/.test(name) ? "street_side" : "",
    access: "", fee: /免費/.test(p.f) && !/(收費|元|\$)/.test(p.f.replace(/免費[^，。,；;]*/g, "")) ? false : p.f ? true : null,
    feeText: p.f, hours: p.h, cap: null, capDisabled: null, capCharging: null, capMoto: null, operator: "",
    isPublic: p.pub === 1 || p.pub === true ? true : /公有|市立|公營/.test(name) ? true : null,
    addr: p.a, phone: p.ph, web: "", maxheight: "", covered, payment: [], socket: [], note: p.d, av: av || null,
  };
}
function availOf(it) {
  // 回傳 {n,total,t} 或 null；n<0 代表場方未提供
  const av = it.av; if (!av) return null;
  const sp = av.sp || {};
  const pick = state.veh === "moto" ? sp[SPACE.moto] : (sp[SPACE.car] && sp[SPACE.car].total > 0 ? sp[SPACE.car] : { total: av.total, n: av.n });
  if (!pick || pick.n == null || pick.n < 0 || !(pick.total > 0 || pick.n > 0)) return null;
  return { n: pick.n, total: pick.total, t: av.t };
}
const hasSpace = (it, type) => !!(it.av?.sp?.[type]?.total > 0);

/* 合併：同一個停車場在 OSM 與 TDX 各一筆時，以 TDX 為主並補上 OSM 的屬性 */
function merge(osm, tdxItems) {
  const res = [...tdxItems];
  const norm = s => s.replace(/[\s（）()停車場臺台]/g, "");
  for (const o of osm) {
    let best = null, bd = 1e9;
    for (const t of tdxItems) {
      const d = meters(o, t);
      if (d < bd) { bd = d; best = t; }
    }
    if (best && (bd < 50 || (bd < 130 && (o.generic || norm(best.name).includes(norm(o.name)) || norm(o.name).includes(norm(best.name)))))) {
      for (const k of ["ptype", "hours", "maxheight", "cap", "capDisabled", "capCharging", "capMoto", "operator", "web"]) if (!best[k] && o[k]) best[k] = o[k];
      if (best.fee == null) best.fee = o.fee;
      if (o.covered) best.covered = true;
      if (!best.isPublic && o.isPublic) best.isPublic = true;
      best.payment = o.payment; best.socket = o.socket;
      continue;
    }
    res.push(o);
  }
  return res;
}

/* ---------- 營業時間（opening_hours 常見寫法） ---------- */
const WD = { Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6, Su: 0 };
function isOpen(h, now = new Date()) {
  if (!h) return null;
  h = h.trim();
  if (/^24\/7$|^24小時|全天|24hr/i.test(h)) return true;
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
      const yesterday = (day + 6) % 7;
      if (/^off$|^closed$/.test(times)) { if (!days || days.has(day)) result = false; continue; }
      if (!times || times === "24/7") { if (!days || days.has(day)) result = true; continue; }
      if (!days || days.has(day) || days.has(yesterday)) {
        let open = false;
        for (const span of times.split(",")) {
          const t = span.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/);
          if (!t) return null;
          const s = +t[1] * 60 + +t[2], e = +t[3] * 60 + +t[4];
          const today = !days || days.has(day), yd = !days || days.has(yesterday);
          if (e > s) { if (today && mins >= s && mins < e) open = true; }
          else { if ((today && mins >= s) || (yd && mins < e)) open = true; } // 跨午夜
        }
        if (!days || days.has(day)) result = open; else if (open) result = true;
      }
    }
    return result ?? (/^((Mo|Tu|We|Th|Fr|Sa|Su)[-,]?)+/.test(h) ? false : null);
  } catch { return null; }
}
function hoursZh(h) {
  if (!h) return "";
  if (h === "24/7") return "24 小時";
  return h.replace(/Mo/g, "一").replace(/Tu/g, "二").replace(/We/g, "三").replace(/Th/g, "四").replace(/Fr/g, "五").replace(/Sa/g, "六").replace(/Su/g, "日").replace(/PH/g, "國定假日").replace(/off/g, "休息").replace(/;\s*/g, "；");
}

/* ---------- 載入 ---------- */
let loadSeq = 0;
async function load(opts = {}) {
  const seq = ++loadSeq;
  const c = { ...center() };
  const ev = state.filters.has("ev") && state.veh === "car";
  if (!opts.retry) retryCount = 0;
  const prevOsm = state.loadCenter && meters(state.loadCenter, c) < 300 ? state.osm || [] : [];   // 同一區剛才的資料，失敗時保留
  state.radius = state.userRadius; state.autoExpanded = false; syncControls();
  state.loading = true; state.err = ""; state.loadCenter = { ...c }; state.loadStarted = Date.now(); state.more = 0;
  state.center = c;
  state.all.forEach(x => x.d = meters(c, x));      // 舊資料先以新位置重算，不在範圍內的自然不顯示
  if (!opts.quiet) render(true);
  const need = Math.max(state.radius, 1000);
  let osm = null, tdxItems = null, osmErr = null, cover = need + AREA_PAD, first = true, partial = null;
  clearTimeout(retryTimer); state.partial = null;
  const priv = x => settings.showPrivate || !/^(private|no)$/.test(x.access);
  const apply = () => {
    if (seq !== loadSeq) return;
    let t = tdxItems || [];
    if (state.veh === "moto") t = t.filter(x => hasSpace(x, SPACE.moto) || /機車/.test(x.name));
    state.osm = osm || (osmErr ? prevOsm : []); state.tdx = t;
    state.all = merge(state.osm, t).map(x => ({ ...x, d: meters(c, x) }));
    state.fetchR = cover;
    render(!first); first = false;
  };
  const pO = fetchOSM(c, need, state.veh, ev, { force: opts.force }).then(r => {
    osm = r.items; cover = r.cover; partial = r.partial || null; apply();
    if (!partial && !opts.force && Date.now() - r.t > AREA_FRESH)   // 用手機裡的舊資料先顯示，背景更新
      fetchOSM(c, need, state.veh, ev, { force: true }).then(r2 => { if (seq === loadSeq) { osm = r2.items; cover = r2.cover; apply(); } }).catch(() => {});
  }, e => { osmErr = e; if (prevOsm.length) apply(); });
  const pT = fetchTDX(c, need + AREA_PAD, part => { tdxItems = part; apply(); }).then(v => { tdxItems = v; apply(); }, () => {});
  await Promise.allSettled([pO, pT]);
  if (seq !== loadSeq) return;
  // 範圍內太少：自動放大（必要時抓 5 km）
  let ds = state.all.filter(priv).map(x => x.d).sort((a, b) => a - b);
  if (ds.filter(d => d <= state.radius).length < 3 && !osmErr && !partial) {
    let r = ds.length >= 3 ? RADII.find(r => r >= ds[2] && r > state.radius && r <= cover) : null;
    if (!r) {
      const [o5, t5] = await Promise.allSettled([fetchOSM(c, 5000, state.veh, ev), fetchTDX(c, 5300)]);
      if (seq !== loadSeq) return;
      if (o5.status === "fulfilled") { osm = o5.value.items; cover = o5.value.cover; }
      if (t5.status === "fulfilled") tdxItems = t5.value;
      apply();
      ds = state.all.filter(priv).map(x => x.d).sort((a, b) => a - b);
      r = ds.length >= 3 ? RADII.find(r => r >= ds[2] && r > state.radius) || 5000 : ds.length ? 5000 : null;
    }
    if (r) { state.radius = r; state.autoExpanded = true; syncControls(); }
  }
  state.loading = false; state.loadedAt = Date.now();
  if (osmErr && !state.all.length) state.err = navigator.onLine ? "停車場資料伺服器暫時忙碌" : "目前離線";
  state.partial = osmErr && state.all.length ? (prevOsm.length ? "prev" : "tdx") : partial;
  if ((osmErr || partial) && navigator.onLine) scheduleRetry(seq);
  if (!state.err && !state.partial) store.set("last", { c, veh: state.veh, t: state.loadedAt, all: state.all.slice(0, 300), fetchR: cover });
  render(!first);
  if (settings.drive && state.posReal && !state.dest) driveTimes();
}
// 伺服器忙碌：30 秒後自動重試（App 在前景時），最多 5 次
let retryTimer = null, retryCount = 0;
function scheduleRetry(seq) {
  if (retryCount >= 5) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    if (seq !== loadSeq) return;
    if (document.hidden) { retryTimer = setTimeout(() => scheduleRetry(seq), 5000); return; }
    retryCount++; load({ quiet: true, force: true, retry: true });
  }, 30000);
}
async function refreshAvail() {
  if (document.hidden || state.loading || !state.all.some(x => x.src === "tdx")) return;
  const codes = [...new Set(state.all.filter(x => x.src === "tdx").map(x => x.city))];
  let changed = false;
  for (const code of codes) {
    try {
      const map = await tdxAvail(code, true);
      for (const it of state.all) if (it.city === code && map[it.tdxId]) { it.av = map[it.tdxId]; changed = true; }
    } catch {}
  }
  if (changed) { state.loadedAt = Date.now(); render(true); }
}

/* 開車時間：OSRM table，一次最多 60 個 */
async function driveTimes() {
  const o = state.pos; if (!o) return;
  const cand = filtered().slice(0, 60).filter(x => !state.drive.has(dKey(x)));
  if (!cand.length) return;
  const coords = [o, ...cand].map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(";");
  try {
    const j = await fetchJSON(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration,distance`, {}, 15000);
    if (j.code !== "Ok") return;
    cand.forEach((x, i) => { const s = j.durations?.[0]?.[i + 1], m = j.distances?.[0]?.[i + 1]; if (s != null) state.drive.set(dKey(x), { s, m }); });
    render(true);
  } catch {}
}
const dKey = x => `${x.id}@${state.pos.lat.toFixed(3)},${state.pos.lng.toFixed(3)}`;
const driveOf = x => state.posReal && !state.dest && state.pos ? state.drive.get(dKey(x)) : null;

/* ---------- 篩選與排序 ---------- */
function filtered() {
  const f = state.filters;
  let list = state.all.filter(x => x.d <= state.radius);
  if (!settings.showPrivate) list = list.filter(x => !/^(private|no)$/.test(x.access));
  if (state.veh === "car" && !f.has("ev")) list = list.filter(x => x.kind !== "charge");
  if (f.has("avail")) list = list.filter(x => { const a = availOf(x); return a && a.n > 0; });
  if (f.has("free")) list = list.filter(x => x.fee === false);
  if (f.has("open")) list = list.filter(x => isOpen(x.hours) !== false);
  if (f.has("covered")) list = list.filter(x => x.covered);
  if (f.has("ev")) list = list.filter(x => x.kind === "charge" || x.capCharging > 0 || hasSpace(x, SPACE.ev));
  if (f.has("disabled")) list = list.filter(x => x.capDisabled > 0 || hasSpace(x, SPACE.disabled) || /disabled|wheelchair/.test(x.note));
  if (f.has("public")) list = list.filter(x => x.isPublic);
  const by = {
    dist: (a, b) => a.d - b.d,
    drive: (a, b) => (driveOf(a)?.s ?? 1e9 + a.d) - (driveOf(b)?.s ?? 1e9 + b.d),
    avail: (a, b) => (availOf(b)?.n ?? -1) - (availOf(a)?.n ?? -1) || a.d - b.d,
    free: (a, b) => (a.fee === false ? 0 : a.fee == null ? 1 : 2) - (b.fee === false ? 0 : b.fee == null ? 1 : 2) || a.d - b.d,
  }[state.sort] || ((a, b) => a.d - b.d);
  // 已知客滿、已知休息的排到後面（距離排序時仍保持相對順序）
  const penalty = x => (isOpen(x.hours) === false ? 2 : 0) + (availOf(x)?.n === 0 ? 1 : 0);
  return list.sort((a, b) => penalty(a) - penalty(b) || by(a, b));
}

/* ---------- 畫面：清單 ---------- */
function availCls(a) {
  if (!a) return "p";
  if (a.n === 0) return "bad";
  const ratio = a.total ? a.n / a.total : 1;
  return a.n <= 5 || ratio < 0.1 ? "warn" : "ok";
}
function availBox(x) {
  const a = availOf(x);
  if (x.kind === "charge") return `<div class="avail p"><div class="n">⚡</div><div class="u">充電站</div></div>`;
  if (!a && x.avPending) return `<div class="avail p"><div class="n">…</div><div class="u">即時車位<br>讀取中</div></div>`;
  if (a) return `<div class="avail ${availCls(a)}"><div class="n">${a.n === 0 ? "滿" : a.n}</div><div class="u">${a.n === 0 ? "客滿" : "剩餘車位"}</div></div>`;
  const cap = state.veh === "moto" ? x.capMoto ?? x.cap : x.cap;
  return `<div class="avail p" title="這個停車場沒有提供即時剩餘車位"><div class="n">P</div><div class="u">${cap ? `共 ${cap} 格<br>` : ""}無即時資料</div></div>`;
}
function tagsOf(x, full) {
  const t = [];
  const o = isOpen(x.hours);
  if (o === true) t.push(`<span class="tag g">營業中</span>`);
  else if (o === false) t.push(`<span class="tag r">休息中</span>`);
  if (x.fee === false) t.push(`<span class="tag g">免費</span>`);
  else if (x.fee === true) t.push(`<span class="tag">收費</span>`);
  if (PTYPE[x.ptype] && (full || availOf(x))) t.push(`<span class="tag">${PTYPE[x.ptype]}</span>`);
  else if (x.covered && !PTYPE[x.ptype]) t.push(`<span class="tag">室內</span>`);
  if (x.isPublic) t.push(`<span class="tag b">公有</span>`);
  if (x.capCharging > 0 || hasSpace(x, SPACE.ev)) t.push(`<span class="tag b">⚡ 充電</span>`);
  if (x.capDisabled > 0 || hasSpace(x, SPACE.disabled)) t.push(`<span class="tag">♿</span>`);
  if (x.access === "customers") t.push(`<span class="tag w">限顧客</span>`);
  if (/^(private|no)$/.test(x.access)) t.push(`<span class="tag r">私人</span>`);
  if (x.maxheight) t.push(`<span class="tag w">限高 ${esc(x.maxheight)}</span>`);
  if (x.src === "tdx" && availOf(x)) t.push(`<span class="tag g">即時</span>`);
  return t.join("");
}
function cardHTML(x, i) {
  const dr = driveOf(x);
  const favs = store.get("favs", {});
  const fee = x.feeText ? `<span>${esc(x.feeText.length > 26 ? x.feeText.slice(0, 26) + "…" : x.feeText)}</span>` : "";
  const sub = state.dest ? `距目的地` : dr ? `開車 ${fmtMin(dr.s)}` : `步行 ${walkMin(x.d)} 分`;
  return `<article class="card${state.sel === x.id ? " sel" : ""}" data-id="${esc(x.id)}">
    ${i < 3 ? `<span class="rank">${i + 1}</span>` : ""}
    ${availBox(x)}
    <div class="cbody">
      <div class="ctitle"><span>${esc(x.name)}</span>${favs[x.id] ? `<span class="fav">★</span>` : ""}</div>
      <div class="meta">${x.addr ? `<span>${esc(x.addr)}</span>` : ""}${fee}</div>
      <div class="tags">${tagsOf(x)}</div>
    </div>
    <div class="cside">
      <div class="dist">${fmtDist(x.d)}<small>${sub}</small></div>
      <button class="go" data-go="${esc(x.id)}" aria-label="導航到 ${esc(x.name)}">${ico("nav")}</button>
    </div>
  </article>`;
}
function renderList() {
  const v = $("#vList");
  const list = filtered(); state.shown = list;
  if (state.loading && !list.length) { v.innerHTML = '<div class="skel"></div>'.repeat(5); return; }
  const notes = [];
  if (state.locErr === "denied" && !state.dest) notes.push(`<div class="note warn">${ico("info")}<div>未取得定位，距離以${state.posTime ? "上次位置" : DEFAULT_POS.name}計算。<br>也可以在上方搜尋地點。</div><button class="btn sm" id="nHelp">開啟定位</button></div>`);
  else if (state.posReal && state.acc > 500 && !state.dest) notes.push(`<div class="note">${ico("info")}<div>定位精準度較差（±${fmtDist(state.acc)}），距離可能有誤差。到戶外或開啟 Wi‑Fi 會更準。</div></div>`);
  if (state.posReal && !state.dest && state.perm !== "granted" && store.get("askCount", 0) >= 2 && !store.get("hideAskTip", false))
    notes.push(`<div class="note">${ico("gps")}<div><b>每次打開都要按「允許」？</b><br>設定一次，之後開啟就自動定位。</div><div style="display:flex;flex-direction:column;gap:6px;margin-left:auto"><button class="btn sm pri" id="nAsk">怎麼設定</button><button class="btn sm" id="nAskX">不再顯示</button></div></div>`);
  if (state.partial && !state.err) notes.push(`<div class="note warn">${ico("info")}<div>停車場資料伺服器暫時忙碌，${{ cache: "先顯示之前存在手機裡的資料", photon: "先顯示備用來源（只有具名的停車場）", tdx: "先顯示有即時車位的停車場", prev: "先保留剛才的結果" }[state.partial]}。${retryCount < 5 ? "30 秒後會自動再試。" : ""}</div><button class="btn sm" id="nRetry">重試</button></div>`);
  if (state.autoExpanded) notes.push(`<div class="note">${ico("info")}<div>原本範圍內停車場太少，已自動擴大到 ${fmtDist(state.radius)}。</div></div>`);
  if ((tdx.status === "nokey" || (tdx.status === "err" && !tdxKeys())) && inTaiwan(center()) && !store.get("hideTdxTip", false) && state.veh === "car")
    notes.push(`<div class="note">${ico("key")}<div>想看<b>即時剩餘車位</b>？到「設定」填入免費的 TDX 金鑰（約 3 分鐘申請）。</div><button class="btn sm" id="nTdx">設定</button></div>`);
  if (!list.length && !state.loading && state.err) {
    v.innerHTML = notes.join("") + `<div class="empty">${ico("p")}<h3>${esc(state.err)}</h3>
      <p>${navigator.onLine ? `不是附近沒有停車場，而是免費的地圖資料伺服器現在太忙。${retryCount < 5 ? "App 會在 30 秒後自動再試，" : ""}也可以按「重試」或先用 Google 地圖。` : "連上網路後會自動更新。"}</p>
      <div class="btns" style="max-width:360px;margin:16px auto 0">
        <button class="btn pri" id="eRetry">${ico("gps")}重試</button>
        <a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent("停車場")}/@${center().lat},${center().lng},16z">在 Google 地圖找</a>
      </div></div>`;
    $("#eRetry").onclick = () => load({ force: true });
    return;
  }
  if (!list.length && !state.loading) {
    const anyHidden = state.all.filter(x => x.d <= state.radius).length;
    const nextR = RADII.find(r => r > state.radius);
    v.innerHTML = notes.join("") + `<div class="empty">${ico("p")}<h3>${anyHidden ? "沒有符合篩選條件的停車場" : "這附近找不到停車場資料"}</h3>
      <p>${anyHidden ? `範圍內有 ${anyHidden} 個停車場，但被篩選條件隱藏了。` : "OpenStreetMap 在這一帶的資料可能還不完整。"}</p>
      <div class="btns" style="max-width:360px;margin:16px auto 0">
        ${anyHidden ? `<button class="btn pri" id="eClear">清除篩選</button>` : ""}
        ${nextR ? `<button class="btn ${anyHidden ? "" : "pri"}" id="eWider">擴大到 ${fmtDist(nextR)}</button>` : ""}
        <a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent("停車場")}/@${center().lat},${center().lng},16z">在 Google 地圖找</a>
      </div></div>`;
  } else {
    const max = 40 + state.more;
    v.innerHTML = notes.join("") + list.slice(0, max).map(cardHTML).join("") +
      (list.length > max ? `<button class="btn block" id="more">顯示更多（還有 ${list.length - max} 個）</button>` : "") +
      `<p class="dim" style="text-align:center;margin:14px 0 4px">綠／橘／紅數字＝即時剩餘車位；灰色 <b>P</b>＝該停車場沒有提供即時車位<br>資料：OpenStreetMap 貢獻者${state.all.some(x => x.src === "tdx") ? "、交通部 TDX" : ""}<br>實際收費與車位以現場為準</p>`;
  }
  $("#nHelp") && ($("#nHelp").onclick = () => openLocHelp());
  $("#nAsk") && ($("#nAsk").onclick = () => openLocHelp(true));
  $("#nAskX") && ($("#nAskX").onclick = () => { store.set("hideAskTip", true); renderList(); });
  $("#nRetry") && ($("#nRetry").onclick = () => load({ force: true }));
  $("#nTdx") && ($("#nTdx").onclick = () => { switchTab("More"); setTimeout(() => $("#tdxSec")?.scrollIntoView({ behavior: "smooth" }), 50); });
  $("#eClear") && ($("#eClear").onclick = () => { state.filters.clear(); syncControls(); saveFilters(); render(); });
  $("#eWider") && ($("#eWider").onclick = () => setRadius(RADII.find(r => r > state.radius)));
  $("#more") && ($("#more").onclick = () => { state.more += 40; renderList(); });
}
function setStatus() {
  const s = $("#status");
  if (!state.loading && state.err && !state.shown.length) { s.innerHTML = `${esc(state.err)} · 稍後自動重試`; return; }
  if (state.loading && !state.shown.length) { s.innerHTML = `搜尋${state.dest ? "目的地" : ""}附近的停車場…`; return; }
  if (state.loading) { s.innerHTML = `<b>${state.shown.length}</b> 個停車場 · ${fmtDist(state.radius)} 內 · 更新中…`; return; }
  const list = state.shown;
  const live = list.filter(x => availOf(x)).length;
  const parts = [`<b>${list.length}</b> 個停車場`, `${fmtDist(state.radius)} 內`];
  if (live) parts.push(`<span class="live">即時 ${live}</span>`);
  else if (tdx.status === "err" && inTaiwan(center())) parts.push(esc(tdx.msg));
  if (state.loadedAt) parts.push(`更新 ${hhmm(state.loadedAt)}`);
  s.innerHTML = parts.join(" · ");
}
function render(quiet) {
  renderList(); setStatus();
  if (map) renderMap(quiet);
  if (state.tab === "Fav") renderFav();
}

/* ---------- 詳細資料 ---------- */
const findItem = id => state.all.find(x => x.id === id) || store.get("favs", {})[id] || null;
function navUrl(x, app = settings.nav, mode = "d") {
  const ll = `${x.lat},${x.lng}`;
  if (app === "apple") return `https://maps.apple.com/?daddr=${ll}&dirflg=${mode === "w" ? "w" : "d"}&q=${encodeURIComponent(x.name || "")}`;
  if (app === "waze") return `https://waze.com/ul?ll=${ll}&navigate=yes`;
  return `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=${mode === "w" ? "walking" : "driving"}`;
}
function openNav(x) { window.open(navUrl(x), "_blank", "noopener"); }
function openDetail(id) {
  const x = findItem(id); if (!x) return;
  state.sel = id;
  const a = availOf(x), dr = driveOf(x), favs = store.get("favs", {});
  const me = state.pos && state.posReal ? meters(state.pos, x) : null;
  const o = isOpen(x.hours);
  const pct = a && a.total ? Math.min(100, Math.round(a.n / a.total * 100)) : 0;
  const colors = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", p: "var(--brand)" };
  const rows = [];
  if (x.addr) rows.push(["地址", esc(x.addr)]);
  if (x.feeText || x.fee != null) rows.push(["收費", x.feeText ? esc(x.feeText) : x.fee ? "收費（金額未註明）" : "免費"]);
  if (x.hours) rows.push(["營業", `${esc(hoursZh(x.hours))}${o === true ? ' <span class="tag g">營業中</span>' : o === false ? ' <span class="tag r">休息中</span>' : ""}`]);
  if (PTYPE[x.ptype]) rows.push(["類型", PTYPE[x.ptype] + "停車"]);
  const cap = [x.cap && `共 ${x.cap} 格`, x.capMoto && `機車 ${x.capMoto} 格`, x.capDisabled && `身障 ${x.capDisabled} 格`, x.capCharging && `充電 ${x.capCharging} 格`].filter(Boolean);
  if (cap.length) rows.push(["車位", cap.join("、")]);
  if (x.maxheight) rows.push(["限高", esc(x.maxheight)]);
  if (x.operator) rows.push(["經營", esc(x.operator)]);
  if (x.access === "customers") rows.push(["開放", "限顧客使用"]);
  else if (/^(private|no)$/.test(x.access)) rows.push(["開放", "私人／不開放"]);
  if (x.payment?.length) rows.push(["付款", esc(x.payment.map(p => ({ cash: "現金", coins: "硬幣", credit_cards: "信用卡", contactless: "感應支付", easycard: "悠遊卡", ipass: "一卡通", app: "App", mobile_phone: "手機" }[p] || p)).join("、"))]);
  if (x.socket?.length) rows.push(["插座", esc(x.socket.join("、"))]);
  if (x.note) rows.push(["備註", esc(x.note)]);
  if (x.phone) rows.push(["電話", `<a href="tel:${esc(x.phone.replace(/[^\d+]/g, ""))}">${esc(x.phone)}</a>`]);
  if (x.web) rows.push(["網站", `<a href="${esc(x.web)}" target="_blank" rel="noopener">開啟</a>`]);
  const spaces = x.av?.sp ? Object.entries(x.av.sp).filter(([, s]) => s.total > 0 && s.n >= 0).map(([k, s]) => `${{ 1: "汽車", 2: "機車", 5: "身障", 6: "婦幼", 7: "電動車" }[k] || "類型" + k} ${s.n}/${s.total}`) : [];
  openSheet(`
    <div class="shead"><h2>${esc(x.name)}</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec">
      <div class="bigavail">
        ${a ? `<div><div class="n" style="color:${colors[availCls(a)]}">${a.n === 0 ? "客滿" : a.n}</div><div class="dim">${a.n === 0 ? "" : "剩餘車位"}${a.total ? `／共 ${a.total}` : ""}</div></div>`
            : `<div><div class="n" style="color:var(--brand)">${x.kind === "charge" ? "⚡" : "P"}</div><div class="dim">${x.src === "tdx" ? "暫無即時車位" : "無即時車位資料"}</div></div>`}
        <div style="margin-left:auto;text-align:right">
          <div class="dist" style="font-size:1.4rem">${fmtDist(x.d ?? meters(center(), x))}</div>
          <div class="dim">${state.dest ? `距目的地，步行約 ${walkMin(x.d ?? 0)} 分` : dr ? `開車 ${fmtMin(dr.s)}（${fmtDist(dr.m)}）` : `步行約 ${walkMin(x.d ?? 0)} 分`}</div>
          ${state.dest && me != null ? `<div class="dim">距你 ${fmtDist(me)}</div>` : ""}
        </div>
      </div>
      ${a && a.total ? `<div class="meter"><i style="width:${pct}%;background:${colors[availCls(a)]}"></i></div><div class="dim" style="margin-top:6px">${spaces.length > 1 ? esc(spaces.join("　")) + " · " : ""}更新於 ${ago(a.t)}</div>` : ""}
    </div>
    <div class="btns" style="margin-bottom:10px">
      <button class="btn pri" id="dNav">${ico("nav")}開始導航</button>
      <button class="btn" id="dPark">${ico("car")}我停這裡</button>
    </div>
    <div class="sec"><div class="tags" style="margin:0 0 ${rows.length ? 12 : 0}px">${tagsOf(x, true)}</div>${rows.length ? `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>` : '<div class="dim">這個停車場沒有更多資料</div>'}</div>
    <div class="sec"><h4>用其他 App 導航</h4><div class="btns">
      <a class="btn sm" href="${navUrl(x, "google")}" target="_blank" rel="noopener">Google 地圖</a>
      <a class="btn sm" href="${navUrl(x, "apple")}" target="_blank" rel="noopener">Apple 地圖</a>
      <a class="btn sm" href="${navUrl(x, "waze")}" target="_blank" rel="noopener">Waze</a>
      <a class="btn sm" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${x.lat},${x.lng}" target="_blank" rel="noopener">街景看入口</a>
    </div></div>
    <div class="btns">
      <button class="btn" id="dFav">${ico("star")}${favs[x.id] ? "取消收藏" : "收藏"}</button>
      <button class="btn" id="dMap">${ico("map")}在地圖上看</button>
      <button class="btn" id="dShare">${ico("share")}分享</button>
    </div>
    <p class="dim" style="margin-top:12px">資料來源：${x.src === "tdx" ? "交通部 TDX 運輸資料流通服務" : `<a href="https://www.openstreetmap.org/${{ n: "node", w: "way", r: "relation" }[x.id[4]]}/${x.id.slice(5)}" target="_blank" rel="noopener">OpenStreetMap</a>（資料有誤可直接到 OSM 修正）`}。收費與車位以現場公告為準。</p>`);
  $("#dNav").onclick = () => openNav(x);
  $("#dPark").onclick = () => { closeSheet(); parkHere(x); };
  $("#dFav").onclick = () => { toggleFav(x); openDetail(id); };
  $("#dMap").onclick = () => { closeSheet(); switchTab("Map"); setTimeout(() => { map.setView([x.lat, x.lng], 18); renderMap(true); }, 60); };
  $("#dShare").onclick = () => share(`${x.name}${a ? `（剩 ${a.n} 位）` : ""}`, `${x.name}\n${x.addr || ""}\n${x.feeText ? "收費：" + x.feeText + "\n" : ""}https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`);
  highlightCard();
}
function highlightCard() { $$(".card").forEach(c => c.classList.toggle("sel", c.dataset.id === state.sel)); if (map) renderMap(true); }
function toggleFav(x) {
  const favs = store.get("favs", {});
  if (favs[x.id]) { delete favs[x.id]; toast("已取消收藏"); }
  else {
    const { d, av, ...snap } = x; favs[x.id] = { ...snap, savedAt: Date.now() }; toast("已加入收藏");
  }
  store.set("favs", favs); render(true);
}
async function share(title, text) {
  try {
    if (navigator.share) { await navigator.share({ title, text }); return; }
    await navigator.clipboard.writeText(text); toast("已複製，可以貼給朋友");
  } catch {}
}

/* ---------- 面板 ---------- */
function openSheet(html) {
  const sh = $("#sheet"), sc = $("#scrim");
  sh.innerHTML = `<div class="grab"></div>` + html;
  if (sh.hidden) { history.pushState({ sheet: 1 }, ""); }
  sh.hidden = sc.hidden = false;
  requestAnimationFrame(() => { sh.classList.add("on"); sc.classList.add("on"); });
  sh.scrollTop = 0;
  sh.querySelectorAll("[data-close]").forEach(b => b.onclick = () => closeSheet());
}
function closeSheet(fromPop) {
  const sh = $("#sheet"), sc = $("#scrim");
  if (sh.hidden) return;
  sh.classList.remove("on"); sc.classList.remove("on");
  setTimeout(() => { sh.hidden = sc.hidden = true; sh.innerHTML = ""; }, 220);
  if (state.sel) { state.sel = null; highlightCard(); }
  if (!fromPop && history.state?.sheet) history.back();
}
window.addEventListener("popstate", () => closeSheet(true));
// 下滑關閉
(() => {
  let y0 = null;
  const sh = document.getElementById("sheet");
  sh.addEventListener("touchstart", e => { y0 = sh.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  sh.addEventListener("touchmove", e => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy > 0) sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
  sh.addEventListener("touchend", e => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; sh.style.transform = ""; if (dy > 110) closeSheet(); y0 = null; });
})();

function openLocHelp(always) {
  openSheet(`
    <div class="shead"><h2>${always ? "開啟時自動定位，不再詢問" : "開啟定位"}</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <p class="dim" style="margin:0 2px 10px">是否每次詢問位置是由手機決定的，網頁本身無法關掉。照下面設定一次，之後打開 App 就會直接定位。</p>
    <div class="sec tips"><h4>iPhone（Safari、加到主畫面的 App）</h4><ol>
      <li><b>Safari 位置改成「允許」</b>：設定 → App → Safari → 位置 → 選「<b>允許</b>」。<br><span class="dim">（iOS 17 以前：設定 → Safari → 位置）預設是「詢問」，所以才會每次都問。</span></li>
      <li><b>定位服務</b>：設定 → 隱私權與安全性 → 定位服務 → 開啟；往下點「Safari 網站」→ 選「<b>使用 App 期間</b>」，並開啟「精確位置」。</li>
      <li><b>只想允許這個網站</b>：用 Safari 打開本網站 → 網址列左側「ᴀA」→「網站設定」→ 位置 →「<b>允許</b>」。</li>
      <li>完全關閉 App（從下往上滑、把 App 往上滑掉）再打開。</li>
    </ol></div>
    <div class="sec tips"><h4>Android（Chrome）</h4><ol>
      <li>詢問時選「<b>使用應用程式時</b>」或「允許」，不要選「僅限這一次」。</li>
      <li>已經選錯：網址列左側圖示 → 權限 → 位置 →「允許」；並確認手機的「定位」已開啟。</li>
    </ol></div>
    <p class="dim" style="margin:0 2px 12px">少數 iOS 版本基於隱私仍可能偶爾再問一次，這是 iPhone 的限制。App 每次打開最多只會要求一次定位，重新定位、記錄停車都會沿用。</p>
    ${always ? "" : `<div class="sec"><h4>不想開定位？</h4><div class="dim">在上方搜尋框輸入地址或地標，一樣可以找附近停車場；也可以在地圖上長按任一點。</div></div>`}
    <button class="btn pri block" id="helpRetry">${ico("gps")}${always ? "設定好了，重新定位" : "重新定位"}</button>`);
  $("#helpRetry").onclick = () => { closeSheet(); locate(true); };
}

/* ---------- 地圖 ---------- */
let map = null, layer = null, meMarker = null, accCircle = null, carMarker = null, destMarker = null, rangeCircle = null;
function initMap() {
  if (map || !window.L) return;
  const c = center();
  map = L.map("map", { zoomControl: false, attributionControl: true }).setView([c.lat, c.lng], 16);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on("moveend", () => {
    if (!state.center) return;
    const mc = map.getCenter();
    const far = meters(state.center, { lat: mc.lat, lng: mc.lng }) > Math.max(200, state.radius * 0.35);
    $("#searchHere").hidden = !far;
  });
  map.on("contextmenu", e => setDest({ lat: e.latlng.lat, lng: e.latlng.lng, name: "地圖上選的位置" }, true));
  renderMap();
}
function pinIcon(x, sel) {
  const a = availOf(x), cls = availCls(a);
  const closed = isOpen(x.hours) === false;
  const bg = closed ? "var(--na)" : { ok: "#23824f", warn: "#c27a12", bad: "#c03f33", p: "#5f7d79" }[cls];
  const label = x.kind === "charge" ? "⚡" : a ? (a.n === 0 ? "滿" : a.n > 999 ? "999" : a.n) : "P";
  const s = sel ? 42 : 34;
  return L.divIcon({ className: "", html: `<div class="mpin${sel ? " sel" : ""}" style="background:${bg}"><span>${label}</span></div>`, iconSize: [s, s], iconAnchor: [s / 2, Math.round(s * 1.2)] });
}
let mapNeedsFit = false;
function renderMap(quiet) {
  if (!map) return;
  if (!quiet && state.tab !== "Map") { mapNeedsFit = true; quiet = true; }
  layer.clearLayers();
  const c = state.center || center();
  if (rangeCircle) rangeCircle.remove();
  rangeCircle = L.circle([c.lat, c.lng], { radius: state.radius, color: "#23877b", weight: 1.5, fillOpacity: .05, dashArray: "5 6", interactive: false }).addTo(map);
  const list = state.shown.slice(0, 250);
  for (const x of list) {
    const sel = state.sel === x.id;
    L.marker([x.lat, x.lng], { icon: pinIcon(x, sel), zIndexOffset: sel ? 1000 : availOf(x) ? 200 : 0, title: x.name, keyboard: false })
      .on("click", () => openDetail(x.id)).addTo(layer);
  }
  if (destMarker) { destMarker.remove(); destMarker = null; }
  if (state.dest) destMarker = L.marker([state.dest.lat, state.dest.lng], { icon: L.divIcon({ className: "", html: '<div class="dest-dot"></div>', iconSize: [30, 30], iconAnchor: [15, 36] }), zIndexOffset: 1500, interactive: false }).addTo(map);
  updateMeOnMap(); updateCarOnMap();
  if (!quiet) {
    const pts = list.slice(0, 12).map(x => [x.lat, x.lng]); pts.push([c.lat, c.lng]);
    if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 }); else map.setView([c.lat, c.lng], 16);
    $("#searchHere").hidden = true;
  }
}
function updateMeOnMap() {
  if (!map || !state.pos) return;
  const ll = [state.pos.lat, state.pos.lng];
  if (!meMarker) {
    meMarker = L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 2000, interactive: false }).addTo(map);
    accCircle = L.circle(ll, { radius: state.acc || 0, color: "#2b6cf0", weight: 0, fillOpacity: .12, interactive: false }).addTo(map);
  } else { meMarker.setLatLng(ll); accCircle.setLatLng(ll).setRadius(state.posReal ? state.acc : 0); }
}
function updateCarOnMap() {
  if (!map) return;
  const car = store.get("car", null);
  if (carMarker) { carMarker.remove(); carMarker = null; }
  $("#fabCar").hidden = !car;
  if (car) carMarker = L.marker([car.lat, car.lng], { icon: L.divIcon({ className: "", html: `<div class="car-dot">${ico("car")}</div>`, iconSize: [36, 36], iconAnchor: [18, 18] }), zIndexOffset: 1800 }).on("click", () => switchTab("Car")).addTo(map);
}

/* ---------- 目的地搜尋 ---------- */
let suggTimer = null, suggSeq = 0;
function recentDest() { return store.get("recent", []); }
function showSugg(items, head) {
  const box = $("#sugg");
  if (!items.length) { box.hidden = true; return; }
  box.innerHTML = (head ? `<div class="hd">${head}</div>` : "") + items.map((s, i) => `<button data-i="${i}">${ico(s.icon || "pin")}<div><b>${esc(s.name)}</b>${s.sub ? `<small>${esc(s.sub)}</small>` : ""}</div></button>`).join("");
  box.hidden = false;
  box.querySelectorAll("button").forEach(b => b.onmousedown = b.ontouchstart = ev => { ev.preventDefault(); pickSugg(items[+b.dataset.i]); });
}
function pickSugg(s) {
  $("#sugg").hidden = true; $("#q").blur(); $("#q").value = "";
  if (s.action === "me") { clearDest(); return; }
  setDest({ lat: s.lat, lng: s.lng, name: s.name });
}
function defaultSugg() {
  const r = recentDest().map(x => ({ ...x, icon: "clock", sub: "最近搜尋" }));
  const items = [];
  if (state.dest) items.push({ name: "回到我目前的位置", icon: "gps", action: "me" });
  const car = store.get("car", null);
  if (car) items.push({ name: "我的車附近", sub: car.note || car.lotName || "停車位置", lat: car.lat, lng: car.lng, icon: "car" });
  showSugg([...items, ...r]);
}
async function searchPlaces(q, final) {
  const seq = ++suggSeq;
  const c = state.pos || DEFAULT_POS;
  let res = [];
  try {
    const j = await fetchJSON(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7&lat=${c.lat}&lon=${c.lng}`, {}, 8000);
    res = (j.features || []).map(f => {
      const p = f.properties || {};
      const sub = [p.city || p.county || p.state, p.district, p.street, p.housenumber].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" ");
      return { name: p.name || [p.street, p.housenumber].filter(Boolean).join(" ") || sub, sub: sub + (p.country && p.country !== "臺灣" && p.country !== "Taiwan" ? ` · ${p.country}` : ""), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    });
  } catch {}
  if (!res.length && final) {
    try {
      const j = await fetchJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=zh-TW&q=${encodeURIComponent(q)}&viewbox=${c.lng - 1},${c.lat + 1},${c.lng + 1},${c.lat - 1}`, {}, 10000);
      res = j.map(r => ({ name: r.name || r.display_name.split(",")[0], sub: r.display_name.split(",").slice(1, 4).reverse().join(" "), lat: +r.lat, lng: +r.lon }));
    } catch {}
  }
  // 座標直接輸入：25.033,121.565
  const m = q.match(/^\s*(-?\d{1,2}\.\d+)\s*[,，\s]\s*(-?\d{1,3}\.\d+)\s*$/);
  if (m) res.unshift({ name: `座標 ${m[1]}, ${m[2]}`, lat: +m[1], lng: +m[2] });
  if (seq !== suggSeq) return;
  if (final && res.length) { pickSugg(res[0]); return; }
  showSugg(res);
  if (!res.length && final) toast("找不到這個地點，換個關鍵字試試");
}
function setDest(d, fromMap) {
  state.dest = { lat: d.lat, lng: d.lng, name: d.name };
  if (!fromMap) {
    const r = recentDest().filter(x => x.name !== d.name); r.unshift({ name: d.name, lat: d.lat, lng: d.lng }); store.set("recent", r.slice(0, 8));
  }
  $("#dest").hidden = false; $("#destName").textContent = d.name;
  $("#destClear").textContent = state.pos ? "回到我附近" : "清除";
  state.radius = state.userRadius = settings.radius; state.autoExpanded = false; syncControls();
  load();
  if (state.tab !== "Map" && state.tab !== "List") switchTab("List");
}
function clearDest() {
  state.dest = null; $("#dest").hidden = true; state.radius = state.userRadius = settings.radius; state.autoExpanded = false; syncControls();
  load();
}

/* ---------- 我的車 ---------- */
let carTick = null;
function parkHere(lot) {
  const save = (lat, lng, acc) => {
    const old = store.get("car", null);
    const car = { lat, lng, acc, t: Date.now(), note: old && Date.now() - old.t < 120e3 ? old.note : "", photo: null, lotId: lot?.id || null, lotName: lot?.name || "", meterEnd: null };
    store.set("car", car);
    toast("已記下停車位置 🚗");
    switchTab("Car");
  };
  if (lot) return save(lot.lat, lot.lng, 0);
  if (!("geolocation" in navigator)) return toast("此裝置不支援定位");
  if (!(lastFix && Date.now() - lastFixAt < 20000 && lastFix.coords.accuracy <= 100)) toast("取得目前位置中…");
  freshFix(20000, 8000).then(p => {
    if (p) save(p.coords.latitude, p.coords.longitude, p.coords.accuracy);
    else if (state.pos && state.posReal) save(state.pos.lat, state.pos.lng, state.acc);
    else toast("無法定位，請開啟定位後再試");
  });
}
function renderCar() {
  const v = $("#vCar");
  const car = store.get("car", null);
  $("#carDot").hidden = !car;
  clearInterval(carTick);
  if (!car) {
    const hist = store.get("carHist", []);
    v.innerHTML = `<div class="carhero">
        <div class="row" style="gap:14px"><div class="arrow">${ico("car")}</div><div><div style="font-weight:800;font-size:1.25rem">記住我的車停在哪</div><div class="sub">停好車按一下，回來時帶你走回車旁</div></div></div>
        <button class="btn pri block" style="margin-top:14px" id="cSave">${ico("pin")}記錄目前位置</button>
      </div>
      <div class="sec tips"><h4>小技巧</h4><ul>
        <li>在地下室收訊差？在入口處先按一次，再補拍柱子編號照片。</li>
        <li>停車場詳細頁的「我停這裡」會直接用停車場位置。</li>
        <li>可設定停車計時，快到時間會提醒（App 需保持開啟）。</li></ul></div>
      ${hist.length ? `<div class="sec"><h4>最近停車紀錄</h4>${hist.map(h => `<div class="switch"><div><b>${esc(h.lotName || h.note || "停車位置")}</b><div class="dim">${new Date(h.t).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · 停了 ${dur(h.end - h.t)}</div></div><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${h.lat},${h.lng}">${ico("map")}</a></div>`).join("")}</div>` : ""}`;
    $("#cSave").onclick = () => parkHere(null);
    return;
  }
  const draw = () => {
    const me = state.posReal ? state.pos : null;
    const d = me ? meters(me, car) : null, b = me ? bearing(me, car) : 0;
    const left = car.meterEnd ? car.meterEnd - Date.now() : null;
    const hero = $("#carHero");
    if (!hero) return;
    hero.querySelector(".big").textContent = d == null ? "—" : d < 15 ? "就在附近" : fmtDist(d);
    hero.querySelector(".sub1").textContent = d == null ? "需要定位才能算距離" : d < 15 ? "看看四周吧！" : `往${dirName(b)}方向 · 步行約 ${walkMin(d)} 分`;
    hero.querySelector(".arrow svg").style.transform = `rotate(${b - (heading ?? 0)}deg)`;
    $("#cElapsed").textContent = dur(Date.now() - car.t);
    if (left != null) {
      const t = $("#cTimer");
      const abs = Math.abs(left), m = Math.floor(abs / 60000), s = Math.floor(abs % 60000 / 1000);
      t.textContent = `${left < 0 ? "已超過 " : ""}${Math.floor(m / 60) ? Math.floor(m / 60) + ":" : ""}${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      t.classList.toggle("over", left < 0);
    }
  };
  v.innerHTML = `<div class="carhero" id="carHero">
      <div class="row" style="gap:14px">
        <div class="arrow" aria-hidden="true">${ico("up")}</div>
        <div style="min-width:0"><div class="sub">我的車距離</div><div class="big">—</div><div class="sub sub1"></div></div>
      </div>
      <div class="btns" style="margin-top:14px">
        <a class="btn pri" target="_blank" rel="noopener" href="${navUrl(car, settings.nav === "waze" ? "google" : settings.nav, "w")}">${ico("walk")}走回車子</a>
        <button class="btn" id="cMap">${ico("map")}地圖</button>
      </div>
    </div>
    <div class="sec">
      <dl class="kv">
        ${car.lotName ? `<dt>停車場</dt><dd>${esc(car.lotName)}</dd>` : ""}
        <dt>停車時間</dt><dd>${new Date(car.t).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}（已停 <b id="cElapsed"></b>）</dd>
        ${car.acc > 50 ? `<dt>精準度</dt><dd>±${Math.round(car.acc)} m（記錄時訊號較差）</dd>` : ""}
      </dl>
    </div>
    <div class="sec">
      <h4>停車計時</h4>
      ${car.meterEnd ? `<div class="row"><div class="timer" id="cTimer"></div><div class="dim" style="flex:1">到 ${hhmm(car.meterEnd)} 為止</div><button class="btn sm" id="cTimerOff">取消</button></div>`
        : `<div class="row" style="flex-wrap:wrap">${[30, 60, 90, 120, 180].map(m => `<button class="btn sm" data-min="${m}">${m < 60 ? m + " 分" : m / 60 + " 小時"}</button>`).join("")}<button class="btn sm" data-min="custom">自訂</button></div><div class="dim" style="margin-top:8px">${ico("bell")} 到期前 10 分鐘與到期時提醒（App 需保持開啟或在背景）</div>`}
    </div>
    <div class="sec">
      <h4>樓層／車位號碼／備註</h4>
      <input id="cNote" class="field" style="width:100%;border:1px solid var(--line);background:var(--surface-2);border-radius:12px;padding:11px 12px;margin:0" maxlength="80" placeholder="例如：B2 藍色區 C-27" value="${esc(car.note)}">
      ${car.photo ? `<img class="photo" src="${car.photo}" alt="停車位置照片">` : ""}
      <label class="btn block" style="margin-top:10px">${ico("cam")}${car.photo ? "重拍照片" : "拍下柱子／車位編號"}<input type="file" accept="image/*" capture="environment" id="cPhoto" hidden></label>
    </div>
    <div class="btns">
      <button class="btn" id="cShare">${ico("share")}分享位置</button>
      <button class="btn" id="cNearby">${ico("p")}更新位置</button>
      <button class="btn danger" id="cDone">${ico("trash")}已取車</button>
    </div>`;
  draw(); carTick = setInterval(draw, 1000);
  $("#cMap").onclick = () => { switchTab("Map"); setTimeout(() => map.setView([car.lat, car.lng], 18), 60); };
  $("#cNote").onchange = e => { const c = store.get("car"); c.note = e.target.value.trim(); store.set("car", c); toast("已儲存"); };
  $("#cPhoto").onchange = e => { const f = e.target.files[0]; if (f) savePhoto(f); };
  $("#cShare").onclick = () => share("我的車停在這裡", `我的車停在這裡${car.note ? `（${car.note}）` : ""}\nhttps://www.google.com/maps/search/?api=1&query=${car.lat},${car.lng}`);
  $("#cNearby").onclick = () => { if (confirm("用目前位置覆蓋停車位置？")) parkHere(null); };
  $("#cDone").onclick = () => {
    const c = store.get("car");
    const h = store.get("carHist", []); h.unshift({ lat: c.lat, lng: c.lng, t: c.t, end: Date.now(), note: c.note, lotName: c.lotName }); store.set("carHist", h.slice(0, 10));
    store.del("car"); toast("已清除，路上小心！"); renderCar(); updateCarOnMap();
  };
  $("#cTimerOff") && ($("#cTimerOff").onclick = () => { const c = store.get("car"); c.meterEnd = null; c.warned = 0; store.set("car", c); renderCar(); });
  $$("[data-min]").forEach(b => b.onclick = async () => {
    let m = b.dataset.min;
    if (m === "custom") { m = prompt("計時幾分鐘？", "45"); if (!m || !(+m > 0)) return; }
    const c = store.get("car"); c.meterEnd = Date.now() + +m * 60000; c.warned = 0; store.set("car", c);
    if ("Notification" in window && Notification.permission === "default") { try { await Notification.requestPermission(); } catch {} }
    toast(`已設定 ${m} 分鐘計時`); renderCar();
  });
}
function savePhoto(file) {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const s = Math.min(1, 900 / Math.max(img.width, img.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    const c = store.get("car");
    let q = .7, data = cv.toDataURL("image/jpeg", q);
    while (data.length > 400e3 && q > .3) { q -= .15; data = cv.toDataURL("image/jpeg", q); }
    c.photo = data;
    if (!store.set("car", c)) { c.photo = null; store.set("car", c); toast("手機儲存空間不足，照片未儲存"); }
    else toast("照片已儲存");
    renderCar();
  };
  img.src = url;
}
// 計時提醒（每 20 秒檢查）
async function notify(title, body) {
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  toast(`${title}：${body}`, 6000);
  if ("Notification" in window && Notification.permission === "granted") {
    try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) reg.showNotification(title, { body, icon: "icons/icon-192-v2.png", tag: "meter" }); else new Notification(title, { body }); } catch {}
  }
}
setInterval(() => {
  const c = store.get("car", null); if (!c?.meterEnd) return;
  const left = c.meterEnd - Date.now();
  if (left <= 10 * 60e3 && left > 0 && !(c.warned >= 1)) { c.warned = 1; store.set("car", c); notify("停車快到時間", `剩下 ${Math.ceil(left / 60000)} 分鐘`); }
  if (left <= 0 && !(c.warned >= 2)) { c.warned = 2; store.set("car", c); notify("停車時間到了", c.lotName || c.note || "記得去移車或補繳"); }
}, 20000);
// 指南針：讓「我的車」箭頭指向正確方向（支援的手機）
let heading = null;
function onOrient(e) {
  const h = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
  if (h != null) heading = h;
}
function enableCompass() {
  if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
    DeviceOrientationEvent.requestPermission().then(r => { if (r === "granted") addEventListener("deviceorientation", onOrient); }).catch(() => {});
  } else {
    addEventListener("deviceorientationabsolute", onOrient); addEventListener("deviceorientation", onOrient);
  }
}

/* ---------- 收藏 ---------- */
function renderFav() {
  const v = $("#vFav");
  const favs = Object.values(store.get("favs", {}));
  if (!favs.length) { v.innerHTML = `<div class="empty">${ico("star")}<h3>還沒有收藏</h3><p>常去的停車場（公司、家附近、常逛的商圈）按「收藏」，之後一鍵查看與導航。</p></div>`; return; }
  const from = state.posReal ? state.pos : center();
  const live = new Map(state.all.map(x => [x.id, x]));
  const list = favs.map(f => ({ ...(live.get(f.id) || f), d: meters(from, f) })).sort((a, b) => a.d - b.d);
  v.innerHTML = `<p class="dim" style="margin:2px 4px 10px">依距離${state.posReal ? "你" : "目前中心"}遠近排序</p>` + list.map((x, i) => cardHTML(x, 99)).join("");
}

/* ---------- 設定 ---------- */
function renderMore() {
  const v = $("#vMore");
  const k = tdxKeys();
  v.innerHTML = `
    <div class="sec"><h4>顯示</h4>
      <div class="switch"><span>外觀</span><div class="seg" id="sTheme">${[["auto", "自動"], ["light", "淺色"], ["dark", "深色"]].map(([a, b]) => `<button data-v="${a}" class="${settings.theme === a ? "on" : ""}">${b}</button>`).join("")}</div></div>
      <div class="switch"><span>字體大小</span><div class="seg" id="sFs">${[["s", "小"], ["m", "中"], ["l", "大"]].map(([a, b]) => `<button data-v="${a}" class="${settings.fs === a ? "on" : ""}">${b}</button>`).join("")}</div></div>
    </div>
    <div class="sec"><h4>定位</h4>
      <div class="switch"><span>定位權限</span><b>${{ granted: "已允許", prompt: "每次詢問", denied: "已拒絕" }[state.perm] || (state.posReal ? "已取得位置" : "未取得")}</b></div>
      <p class="dim" style="margin:8px 0 10px">開啟 App 時會自動定位；設定成「允許」後就不會每次詢問。</p>
      <button class="btn block" id="sLoc">${ico("gps")}設定成開啟時自動定位</button>
    </div>
    <div class="sec"><h4>搜尋</h4>
      <div class="switch"><span>預設範圍</span><select id="sRadius" style="border:1px solid var(--line);background:var(--surface);border-radius:10px;padding:6px 8px">${RADII.map(r => `<option value="${r}" ${settings.radius === r ? "selected" : ""}>${fmtDist(r)}</option>`).join("")}</select></div>
      <div class="switch"><span>導航 App</span><div class="seg" id="sNav">${[["google", "Google"], ["apple", "Apple"], ["waze", "Waze"]].map(([a, b]) => `<button data-v="${a}" class="${settings.nav === a ? "on" : ""}">${b}</button>`).join("")}</div></div>
      <label class="switch"><span>估算開車時間<br><small class="dim">用 OSRM 路網計算，可依開車時間排序</small></span><input type="checkbox" id="sDrive" ${settings.drive ? "checked" : ""}></label>
      <label class="switch"><span>顯示私人／不開放的停車場</span><input type="checkbox" id="sPriv" ${settings.showPrivate ? "checked" : ""}></label>
    </div>
    <div class="sec" id="tdxSec"><h4>${ico("key")} 即時剩餘車位（交通部 TDX）</h4>
      <p class="dim" style="margin-top:0">狀態：<b>${esc(tdx.msg || (k ? "已設定金鑰" : "未設定金鑰"))}</b></p>
      <p class="dim">TDX 提供全台各縣市公有與民營停車場的即時剩餘車位。免費申請會員後，到「會員中心 → 資料服務 → API 金鑰」取得 Client Id 與 Client Secret 貼在下面即可。金鑰只存在這支手機。</p>
      <label class="field"><span>Client Id</span><input id="tId" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(k?.id || "")}"></label>
      <label class="field"><span>Client Secret</span><input id="tSecret" type="password" autocomplete="off" value="${esc(k?.secret || "")}"></label>
      <div class="btns"><button class="btn pri" id="tSave">儲存並測試</button><a class="btn" href="https://tdx.transportdata.tw/register" target="_blank" rel="noopener">免費申請</a>${k ? `<button class="btn danger" id="tDel">移除金鑰</button>` : ""}</div>
    </div>
    <div class="sec"><h4>其他</h4>
      <div class="btns">
        <button class="btn" id="sShare">${ico("share")}分享這個 App</button>
        <button class="btn" id="sInstall">${ico("info")}加到主畫面</button>
        <button class="btn" id="sClear">${ico("trash")}清除快取資料</button>
      </div>
    </div>
    <div class="sec"><h4>關於</h4>
      <p class="dim" style="margin-top:0">找車位 v${VERSION}（${RELEASED}）</p>
      <p class="dim">停車場位置來自 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 貢獻者</a>（ODbL），即時車位來自交通部 TDX 運輸資料流通服務；地址查詢使用 Nominatim／Photon，開車時間使用 OSRM。收費、營業時間與車位數以現場公告為準。</p>
      <p class="dim"><b>隱私</b>：沒有帳號、沒有追蹤。查詢時會把你的大概位置傳給上述資料服務以取得附近資料；收藏、停車位置、照片與金鑰只存在這支手機。</p>
      <details><summary class="dim">更新紀錄</summary>${CHANGELOG.map(([v, d, t]) => `<p class="dim"><b>v${v}</b>（${d}）${esc(t)}</p>`).join("")}</details>
    </div>`;
  const seg = (id, key, after) => $$(`#${id} button`).forEach(b => b.onclick = () => { settings[key] = b.dataset.v; saveSettings(); after?.(); renderMore(); });
  seg("sTheme", "theme", applyLook); seg("sFs", "fs", applyLook); seg("sNav", "nav");
  $("#sLoc").onclick = () => openLocHelp(true);
  $("#sRadius").onchange = e => { settings.radius = +e.target.value; saveSettings(); setRadius(settings.radius); };
  $("#sDrive").onchange = e => { settings.drive = e.target.checked; saveSettings(); if (settings.drive) driveTimes(); render(true); };
  $("#sPriv").onchange = e => { settings.showPrivate = e.target.checked; saveSettings(); render(true); };
  $("#tSave").onclick = async () => {
    const id = $("#tId").value.trim(), secret = $("#tSecret").value.trim();
    if (!id || !secret) return toast("請填入 Client Id 與 Client Secret");
    store.set("tdxKey", { id, secret }); store.del("tdxTok"); store.del("tdxAnonFail");
    toast("測試連線中…");
    try { await tdxToken(true); toast("TDX 連線成功 ✅"); store.set("hideTdxTip", true); load(); }
    catch { tdx.status = "err"; tdx.msg = "TDX 金鑰驗證失敗，請檢查是否貼錯"; toast(tdx.msg, 4000); }
    renderMore();
  };
  $("#tDel") && ($("#tDel").onclick = () => { store.del("tdxKey"); store.del("tdxTok"); tdx.msg = ""; toast("已移除金鑰"); renderMore(); });
  $("#sShare").onclick = () => share("找車位", `找車位：開啟就定位，附近停車場依距離排序，還有即時剩餘車位\n${location.origin}${location.pathname}`);
  $("#sInstall").onclick = () => {
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
    openSheet(`<div class="shead"><h2>加到主畫面</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
      <div class="sec tips"><h4>iPhone（Safari）</h4><ol><li>點下方工具列的「分享」按鈕</li><li>選「加入主畫面」</li><li>之後從主畫面打開，就像一般 App</li></ol></div>
      <div class="sec tips"><h4>Android（Chrome）</h4><ol><li>點右上角「⋮」</li><li>選「安裝應用程式」或「加到主畫面」</li></ol></div>`);
  };
  $("#sClear").onclick = () => {
    Object.keys(localStorage).filter(k => /^pk_(tdxP_|geoCache|last|tdxTok|ovIdx|areas)/.test(k)).forEach(k => localStorage.removeItem(k));
    tdx.parks = {}; tdx.avail = {}; toast("已清除快取（收藏與停車位置保留）"); load();
  };
}
function openFontSize() {
  openSheet(`<div class="shead"><h2>字體大小</h2><button class="x" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="btns" style="grid-template-columns:repeat(3,1fr)">${[["s", "小", 14], ["m", "中", 16], ["l", "大", 19]].map(([v, n, px]) =>
      `<button class="btn ${settings.fs === v ? "pri" : ""}" data-fs="${v}" style="height:auto;padding:14px 6px;flex-direction:column;gap:4px"><span style="font-size:${Math.round(px * 1.4)}px;line-height:1">Aa</span><span style="font-size:${px}px">${n}</span></button>`).join("")}</div>
    <p class="dim" style="margin:12px 2px 0">也可以在「設定」裡調整。</p>`);
  $$("#sheet [data-fs]").forEach(b => b.onclick = () => { settings.fs = b.dataset.fs; saveSettings(); applyLook(); openFontSize(); if (state.tab === "More") renderMore(); });
}
function saveSettings() { store.set("settings", settings); }
function applyLook() {
  const r = document.documentElement;
  if (settings.theme === "auto") delete r.dataset.theme; else r.dataset.theme = settings.theme;
  if (settings.fs === "m") delete r.dataset.fs; else r.dataset.fs = settings.fs;
  store.set("theme", settings.theme); store.set("fs", settings.fs);
  const dark = settings.theme === "dark" || (settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]').content = dark ? "#16302c" : "#e4f4ee";
}

/* ---------- 分頁與控制項 ---------- */
function switchTab(t) {
  state.tab = t;
  $$("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
  ["List", "Map", "Car", "Fav", "More"].forEach(n => $("#v" + n).hidden = n !== t);
  $("#bar").hidden = !(t === "List" || t === "Map");
  if (t === "Map") {
    const fresh = !map; initMap();
    setTimeout(() => { if (!map) return; map.invalidateSize(); if (mapNeedsFit && !fresh) { mapNeedsFit = false; renderMap(false); } }, 30);
  }
  if (t === "Car") { renderCar(); enableCompass(); } else clearInterval(carTick);
  if (t === "Fav") renderFav();
  if (t === "More") renderMore();
  const u = new URL(location.href); if (t === "List") u.searchParams.delete("tab"); else u.searchParams.set("tab", t.toLowerCase()); history.replaceState(history.state, "", u);
}
function syncControls() {
  $$("#veh button").forEach(b => b.classList.toggle("on", b.dataset.v === state.veh));
  const rs = $("#radius");
  if (![...rs.options].some(o => +o.value === state.radius)) state.radius = 500;
  rs.value = state.radius; $("#sort").value = state.sort;
  $("#sort").parentElement.classList.toggle("on", state.sort !== "dist");
  $$(".chip[data-f]").forEach(b => b.classList.toggle("on", state.filters.has(b.dataset.f)));
  $('.chip[data-f="ev"]').hidden = state.veh === "moto";
}
function saveFilters() { store.set("filters", [...state.filters]); }
function setRadius(r) {
  state.radius = state.userRadius = r; state.autoExpanded = false; syncControls();
  const c = center();
  if (state.loadCenter && meters(state.loadCenter, c) + r <= (state.fetchR || 0)) { state.center = { ...c }; state.all.forEach(x => x.d = meters(c, x)); render(); }
  else load();
}

/* ---------- 啟動 ---------- */
let deferredInstall = null;
function init() {
  applyLook(); syncControls();
  // 先顯示上次的結果，定位完成再更新（離線時也有東西看）
  const last = store.get("last", null);
  const lp = store.get("lastPos", null);
  if (lp) state.pos = { lat: lp.lat, lng: lp.lng };
  if (last && last.veh === state.veh && Date.now() - last.t < 7 * 86400e3) {
    state.center = last.c; state.loadCenter = { ...last.c }; state.loadedAt = 0; state.all = last.all.map(x => ({ ...x, d: meters(last.c, x), av: Date.now() - last.t < 10 * 60e3 ? x.av : null })); state.loadedAt = last.t; state.fetchR = last.fetchR;
    render();
  } else renderList();

  $$("#tabs button").forEach(b => b.onclick = () => switchTab(b.dataset.t));
  $("#fsBtn").onclick = openFontSize;
  $("#relocate").onclick = () => { if (state.dest) clearDest(); locate(true); };
  $("#locBtn").onclick = () => {
    if (state.locErr) return openLocHelp();
    if (state.dest) return clearDest();
    switchTab("Map"); setTimeout(() => state.pos && map.setView([state.pos.lat, state.pos.lng], 17), 60);
  };
  $("#destClear").onclick = clearDest;
  $$("#veh button").forEach(b => b.onclick = () => { if (state.veh === b.dataset.v) return; state.veh = b.dataset.v; store.set("veh", state.veh); if (state.veh === "moto") state.filters.delete("ev"); syncControls(); load(); });
  $("#radius").onchange = e => setRadius(+e.target.value);
  $("#sort").onchange = e => { state.sort = e.target.value; store.set("sort", state.sort); syncControls(); if (state.sort === "drive") { if (!state.posReal || state.dest) toast("開車時間需要目前位置（目的地模式不適用）"); else if (!settings.drive) { settings.drive = true; saveSettings(); } driveTimes(); } render(true); };
  $$(".chip[data-f]").forEach(b => b.onclick = () => {
    const f = b.dataset.f; state.filters.has(f) ? state.filters.delete(f) : state.filters.add(f);
    saveFilters(); syncControls();
    if (f === "ev") load({ quiet: true }); else render(true);
    if (f === "avail" && state.filters.has("avail") && !state.all.some(x => availOf(x))) toast("這一帶目前沒有即時車位資料");
  });
  $("#refresh").onclick = () => load({ force: true });
  $("#vList").addEventListener("click", e => {
    const go = e.target.closest("[data-go]"); if (go) { e.stopPropagation(); const x = findItem(go.dataset.go); if (x) openNav(x); return; }
    const c = e.target.closest(".card"); if (c) openDetail(c.dataset.id);
  });
  $("#vFav").addEventListener("click", e => {
    const go = e.target.closest("[data-go]"); if (go) { e.stopPropagation(); const x = findItem(go.dataset.go); if (x) openNav(x); return; }
    const c = e.target.closest(".card"); if (c) openDetail(c.dataset.id);
  });
  $("#scrim").onclick = () => closeSheet();
  $("#fabMe").onclick = () => { if (state.pos) map.setView([state.pos.lat, state.pos.lng], 17); if (!state.posReal) locate(true); };
  $("#fabCar").onclick = () => { const c = store.get("car"); if (c) map.setView([c.lat, c.lng], 18); };
  $("#searchHere").onclick = () => { const c = map.getCenter(); setDest({ lat: c.lat, lng: c.lng, name: "地圖上選的區域" }, true); };

  const q = $("#q");
  q.addEventListener("focus", () => { if (!q.value.trim()) defaultSugg(); });
  q.addEventListener("blur", () => setTimeout(() => $("#sugg").hidden = true, 150));
  q.addEventListener("input", () => {
    clearTimeout(suggTimer);
    const v = q.value.trim();
    if (v.length < 2) { suggSeq++; if (!v) defaultSugg(); else $("#sugg").hidden = true; return; }
    suggTimer = setTimeout(() => searchPlaces(v, false), 350);
  });
  q.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(suggTimer); const v = q.value.trim(); if (v) searchPlaces(v, true); } if (e.key === "Escape") q.blur(); });

  window.addEventListener("online", () => { $("#offline").hidden = true; if (state.err) load(); });
  window.addEventListener("offline", () => { $("#offline").hidden = false; });
  $("#offline").hidden = navigator.onLine;
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 20e3) resumeLocate();
    if (!document.hidden && state.loadedAt && Date.now() - state.loadedAt > 60e3) refreshAvail();
    if (!document.hidden && state.tab === "Car") renderCar();
  });
  window.addEventListener("pageshow", e => { if (e.persisted) resumeLocate(); });
  setInterval(refreshAvail, 60e3);
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; });
  $("#carDot").hidden = !store.get("car", null);

  // 網址參數：?tab=car、?park=1（直接記錄停車）、?at=lat,lng&n=名稱（分享的目的地）
  const sp = new URLSearchParams(location.search);
  const at = sp.get("at")?.split(",").map(Number);
  if (at && at.length === 2 && at.every(Number.isFinite)) setDest({ lat: at[0], lng: at[1], name: sp.get("n") || "分享的位置" });
  const tab = { map: "Map", car: "Car", fav: "Fav", more: "More" }[sp.get("tab")];
  if (tab) switchTab(tab);
  // 不等 GPS：上次位置在 6 小時內、或手機裡已有那一區的資料，就先搜尋（GPS 到了若在附近就不必重抓）
  if (lp && !state.dest && !(last && Date.now() - last.t < 15 * 60e3 && meters(last.c, lp) < 200)) {
    if (Date.now() - (lp.t || 0) < 6 * 3600e3 || areaFind(lp, Math.max(state.radius, 1000), state.veh)) load();
  }
  checkPerm().then(() => { if (state.perm === "denied") locFail("denied"); else locate(false); });
  if (sp.get("park") === "1") setTimeout(() => { if (!store.get("car", null)) parkHere(null); else switchTab("Car"); }, 600);
  registerSW();
}

/* Service Worker：新版本背景下載，按「立即更新」才切換 */
function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("sw.js").then(reg => {
    const ask = w => { $("#upd").hidden = false; $("#updBtn").onclick = () => w.postMessage("SKIP_WAITING"); };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); });
    });
    setInterval(() => reg.update().catch(() => {}), 30 * 60e3);
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
}

init();
