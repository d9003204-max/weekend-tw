"use strict";
/* 車泊地圖 — 開啟即定位，列出附近車泊點。
   資料：data/spots.json（由 data/build.py 從車床天地公開地圖轉出），另合併使用者自建泊點（存於本機）。 */

const VERSION = "1.3.1";
const RELEASED = "2026-12-30";
const CHANGELOG = [
  ["1.3.1", "2026-12-30", ["修正：往上滑到「今晚睡哪？」附近時頂部列不停跳動"]],
  ["1.3.0", "2026-12-30", [
    "卡片重新設計：名稱與距離放大，只列最重要的設施",
    "依類型上色：特約棧點橘、一般泊點綠、澡點紫、住宿棕、餐飲店家紅，清單與地圖一致",
    "篩選收進「篩選」按鈕，已選條件顯示在清單上方，可一鍵移除",
    "地圖點選後下方出現卡片，左右滑看附近其他點",
    "夜間開車模式：暖色暗底、按鈕加大，地圖同步變暗（右上角月亮）",
    "「今晚睡哪？」一鍵推薦 3 處",
    "依政府行事曆判斷今晚是平日或假日，特約時段不適用的點會標灰",
    "收藏的地點改名、取消特約或被移除時提醒",
    "新加入的地點標示「新」，可篩選只看新點",
    "沿路找點：輸入目的地，列出路線兩側的泊點與澡點",
    "我的足跡：標記去過、評星、寫心得",
    "天氣警示：今晚低溫、降雨、強風、雷雨提醒",
    "往下捲動時頂部列自動縮小；搜尋鄉鎮可直接跳到該區；回到頂端按鈕",
  ]],
  ["1.2.0", "2026-12-27", ["可從「週末去哪玩」活動卡直接查活動場地附近的車泊點（?at=緯度,經度&n=名稱）"]],
  ["1.1.1", "2026-12-06", ["修正：開車距離不到 1 公里時單位誤顯示為「公里」", "直線 300 公尺內顯示「就在附近」"]],
  ["1.1.0", "2026-12-05", ["新增字型大小：小／中／大（設定 → 外觀），大字時自動調整排版"]],
  ["1.0.0", "2026-12-05", ["正式版：版本更新提示、關於與隱私說明、首次使用導覽", "泊點資料每週自動更新", "離線提示、資料載入失敗可重試、地圖圖磚快取上限", "主畫面捷徑：附近特約棧點、附近澡點"]],
  ["0.4", "2026-12-04", ["合併重複地點，收藏改用固定編號"]],
  ["0.3", "2026-12-03", ["地區細分到鄉鎮", "顯示開車距離與時間，標示定位狀態"]],
  ["0.2", "2026-12-03", ["改用車床天地特約地圖與車床總圖資料"]],
  ["0.1", "2026-12-03", ["初版：定位附近泊點、特約與設施篩選"]],
];

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ico = (id, cls = "ico") => `<svg class="${cls}"><use href="#i-${id}"/></svg>`;
const linkify = s => esc(s).replace(/https?:\/\/[^\s<>"']+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);

const store = {
  get(k, d) { try { const v = localStorage.getItem("cc_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("cc_" + k, JSON.stringify(v)); } catch {} },
};

const REGIONS = { 北部: ["基隆", "台北", "新北", "桃園", "新竹", "宜蘭"], 中部: ["苗栗", "台中", "彰化", "南投", "雲林"], 南部: ["嘉義", "台南", "高雄", "屏東"], 東部: ["花蓮", "台東"], 離島: ["澎湖", "金門", "馬祖"] };
const COUNTY_OF = Object.fromEntries(Object.entries(REGIONS).flatMap(([r, cs]) => cs.map(c => [c, r])));
const CENTERS = { 基隆: [25.13, 121.74], 台北: [25.05, 121.55], 新北: [25.01, 121.46], 桃園: [24.95, 121.23], 新竹: [24.8, 121.0], 宜蘭: [24.7, 121.74], 苗栗: [24.52, 120.82], 台中: [24.15, 120.67], 彰化: [24.0, 120.5], 南投: [23.9, 120.9], 雲林: [23.7, 120.43], 嘉義: [23.45, 120.4], 台南: [23.0, 120.22], 高雄: [22.65, 120.35], 屏東: [22.55, 120.55], 花蓮: [23.85, 121.5], 台東: [22.85, 121.1], 澎湖: [23.57, 119.6], 金門: [24.44, 118.35], 馬祖: [26.16, 119.95] };
const DEFAULT_POS = { lat: 25.0478, lng: 121.5170, label: "台北車站（預設）" };

// 類型分組：k 為資料中的類型
const KINDS = {
  stay: { label: "車泊與澡點", kinds: ["特約棧點", "泊點", "特約澡點", "澡點"] },
  park: { label: "只看可車泊", kinds: ["特約棧點", "泊點"] },
  bath: { label: "只看澡點", kinds: ["特約澡點", "澡點"], also: s => s.shower },
  lodge: { label: "住宿／露營區", kinds: ["特約住宿", "宿店/露營區"] },
  food: { label: "特約餐飲", kinds: ["特約餐飲"] },
  shop: { label: "特約店家", kinds: ["特約店家"] },
  any: { label: "全部類型", kinds: null },
};
const KIND_LABEL = { 特約棧點: "車泊棧點", 特約澡點: "澡點", 特約住宿: "住宿", 特約餐飲: "餐飲", 特約店家: "店家", 泊點: "泊點", 澡點: "澡點", "宿店/露營區": "宿店/露營區" };
const TYPE_TEXT = { 特約棧點: "特約棧點", 特約澡點: "特約澡點", 特約住宿: "特約住宿", 特約餐飲: "特約餐飲", 特約店家: "特約店家", 泊點: "一般泊點", 澡點: "澡點", "宿店/露營區": "住宿／露營區" };
// 類型顏色：清單色條與地圖點共用
const GROUPS = {
  pp: { label: "特約棧點", color: "#e08a2c" },
  gp: { label: "一般泊點", color: "#2f8f6f" },
  bath: { label: "澡點", color: "#7a5bc4" },
  lodge: { label: "住宿／露營區", color: "#9a6b3f" },
  shop: { label: "特約餐飲／店家", color: "#c4506a" },
};
const grp = s => /澡/.test(s.type) ? "bath" : /住宿|宿店/.test(s.type) ? "lodge" : /餐飲|店家/.test(s.type) ? "shop" : s.partner ? "pp" : "gp";

const FEATURES = [
  { k: "toilet", label: "廁所", icon: "toilet" },
  { k: "water", label: "水源", icon: "water" },
  { k: "shower", label: "淋浴", icon: "shower" },
  { k: "power", label: "電源", icon: "power" },
  { k: "tent", label: "可搭帳", icon: "tent" },
  { k: "canopy", label: "雨棚", icon: "umb" },
  { k: "h24", label: "24H", icon: "clock" },
  { k: "pet", label: "寵物", icon: "paw" },
];
const EXTRAS = [{ k: "fridge", label: "冰箱" }, { k: "food", label: "餐食" }, { k: "stay", label: "住宿" }];
const NEW_DAYS = 21;
const FILTERS = [
  { k: "toilet", label: "廁所", icon: "toilet", g: "am" }, { k: "water", label: "水源", icon: "water", g: "am" }, { k: "shower", label: "淋浴", icon: "shower", g: "am" },
  { k: "power", label: "電源", icon: "power", g: "am" }, { k: "tent", label: "可搭帳", icon: "tent", g: "am" }, { k: "canopy", label: "雨棚", icon: "umb", g: "am" },
  { k: "h24", label: "24H", icon: "clock", g: "am" }, { k: "pet", label: "寵物", icon: "paw", g: "am" },
  { k: "free", label: "免費", icon: "coin", test: s => s.fee === 0 },
  { k: "tn", label: "今晚特約適用", icon: "star", test: s => s.partner && !tonightBad(s) },
  { k: "new", label: "新加入", icon: "spark", test: s => isNew(s) },
  { k: "visited", label: "去過", icon: "check", test: s => !!state.visits[s.id] },
  { k: "sea", label: "海景", icon: "wave", test: s => s.view === "sea" },
  { k: "mountain", label: "山景/湖景", icon: "mtn", test: s => s.view === "mountain" || s.view === "lake" },
];
const fTest = f => f.test || (s => s[f.k]);
const VIEW_LABEL = { sea: "海景", mountain: "山景", lake: "湖景", city: "市區" };
const PAGE = 60;

const state = {
  spots: [], pos: null, posReal: false, cat: "all", filters: new Set(store.get("filters", []).filter(k => FILTERS.some(f => f.k === k))),
  kind: store.get("kind", "stay"), region: store.get("region", "near"), town: store.get("town", ""), radius: +store.get("radius", 30), view: "list", q: "", shown: PAGE,
  favs: new Set(store.get("favs", [])), mine: store.get("mine", []), meta: {}, visits: store.get("visits", {}),
  route: store.get("route", null), corr: +store.get("corr", 5),
  acc: null, posTime: 0, locErr: "", center: null,
};
if (state.region === "route" && !state.route) state.region = "near";
// 開車距離快取：key = 位置(約 100 m 格) + 泊點 id
const road = new Map();
let roadBusy = false, roadFailKey = "";
const posKey = () => state.pos ? `${state.pos.lat.toFixed(3)},${state.pos.lng.toFixed(3)}` : "";

/* ---------- 工具 ---------- */
function km(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const fmtKm = d => d < 1 ? `${Math.round(d * 1000)}` : d < 10 ? d.toFixed(1) : Math.round(d) + "";
const kmUnit = d => d < 1 ? "公尺" : "公里";
const kmText = d => `${fmtKm(d)} ${kmUnit(d)}`;
// 直線 300 m 內視為已在現場：路線服務會先繞到最近道路，開車距離反而失真
const near0 = d => state.posReal && d != null && d < 0.3;
function nearestCounty(p) {
  let best = null, bd = 1e9;
  for (const [c, [la, ln]] of Object.entries(CENTERS)) { const d = km(p, { lat: la, lng: ln }); if (d < bd) { bd = d; best = c; } }
  return best;
}
const fmtMin = t => t < 3600 ? `約 ${Math.max(1, Math.round(t / 60))} 分` : `約 ${Math.floor(t / 3600)} 時 ${Math.round(t % 3600 / 60)} 分`;
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/* ---------- 今晚：平日或假日 ---------- */
// 依政府行事曆（spots.json 的 cal）：隔天放假的晚上就是假日夜（週五、週六、連假前夕）
const DOW = "日一二三四五六";
function isOff(d) {
  const k = ymd(d), c = state.meta.cal || {};
  if ((c.off || []).includes(k)) return true;
  if ((c.work || []).includes(k)) return false;
  return d.getDay() === 0 || d.getDay() === 6;
}
function tonight(now = new Date()) {
  const base = new Date(now);
  if (now.getHours() < 5) base.setDate(base.getDate() - 1); // 凌晨仍算前一晚
  const tm = new Date(base); tm.setDate(tm.getDate() + 1);
  const holiday = isOff(tm);
  const longWk = holiday && tm.getDay() !== 0 && tm.getDay() !== 6; // 隔天是平日的國定假日或補假
  return { date: base, dow: base.getDay(), holiday, longWk, label: `週${DOW[base.getDay()]}・${holiday ? (longWk ? "連假" : "假日") : "平日"}` };
}
// 名稱中的特約時段，例：特約平日週日到週四、特約週五六
function partnerNights(s) {
  const m = s.name.match(/週([日一二三四五六])\s*[到至~～-]\s*週?([日一二三四五六])/);
  if (m) {
    const set = new Set(); let i = DOW.indexOf(m[1]); const b = DOW.indexOf(m[2]);
    for (let n = 0; n < 7; n++) { set.add(i); if (i === b) break; i = (i + 1) % 7; }
    return set;
  }
  const l = s.name.match(/(?:特約|僅)週([日一二三四五六]{2,3})/);
  return l ? new Set([...l[1]].map(c => DOW.indexOf(c))) : null;
}
let tnCache = null;
const T0 = () => tnCache || (tnCache = tonight());
function tonightBad(s) {
  if (!s.partner) return "";
  const T = T0();
  const nights = partnerNights(s);
  if (nights) {
    if (!nights.has(T.dow)) return `今晚（週${DOW[T.dow]}）不在特約時段`;
    if (T.longWk && !nights.has(5) && !nights.has(6)) return "今晚是連假，平日特約可能不適用";
    return "";
  }
  if (s.wd && !s.hd && T.holiday) return "今晚是假日，僅平日特約";
  if (s.hd && !s.wd && !T.holiday) return "今晚是平日，僅假日特約";
  return "";
}
setInterval(() => { tnCache = null; }, 10 * 60000);
function isNew(s) {
  if (!s.since) return false;
  return (Date.now() - new Date(s.since + "T00:00:00+08:00")) / 864e5 <= NEW_DAYS;
}

/* 開車距離：用 OSRM 公開路線服務一次查多個目的地 */
async function osrmTable(spots) {
  const key = posKey();
  for (let i = 0; i < spots.length; i += 60) {
    const chunk = spots.slice(i, i + 60);
    const coords = [[state.pos.lng, state.pos.lat], ...chunk.map(s => [s.lng, s.lat])].map(c => c[0].toFixed(5) + "," + c[1].toFixed(5)).join(";");
    const r = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=distance,duration`);
    const j = await r.json();
    if (j.code !== "Ok") throw new Error(j.code);
    chunk.forEach((s, k) => {
      const d = j.distances[0][k + 1], t = j.durations[0][k + 1];
      road.set(key + "|" + s.id, d != null ? { d: d / 1000, t } : { d: null, t: null, none: true });
    });
  }
}
async function fetchRoad(spots) {
  const key = posKey();
  if (!spots.length || roadBusy || roadFailKey === key || !navigator.onLine) return;
  roadBusy = true;
  try { await osrmTable(spots); } catch { roadFailKey = key; }
  roadBusy = false;
  if (posKey() === key) render();
}
const roadOf = s => { const v = road.get(posKey() + "|" + s.id); return v && !v.none ? v : null; };
const feeText = s => s.price || (s.fee === 0 ? "免費" : s.fee === 1 ? "收費" : "費用未註明");

/* ---------- 資料 ---------- */
// 把 spots.json 的精簡欄位轉成程式用的欄位
function norm(r) {
  return {
    id: r.id, name: r.n, lat: r.la, lng: r.ln, partner: !!r.p, type: r.k, county: r.c, town: r.t || "", region: COUNTY_OF[r.c] || "",
    note: r.d || "", tel: r.tel || "", addr: r.ad || "", fee: r.fee ?? null, view: r.v || null, since: r.since || "",
    toilet: !!r.toilet, water: !!r.water, shower: !!r.shower, power: !!r.power, h24: !!r.h24, pet: !!r.pet,
    also: r.also || [], tent: !!r.tent, canopy: !!r.canopy, fridge: !!r.fridge, food: !!r.food, stay: !!r.stay, wd: !!r.wd, hd: !!r.hd,
  };
}
let spotIndex = null;
function allSpots() { return state.spots.concat(state.mine.map(s => ({ ...s, also: s.also || [], mine: true }))); }
function byId(id) {
  if (!spotIndex) spotIndex = new Map(state.spots.map(s => [s.id, s]));
  const m = state.mine.find(x => x.id === id);
  return m ? { ...m, also: m.also || [], mine: true } : spotIndex.get(id);
}
let TOWNS = [];
function buildTownIndex() {
  const cnt = new Map();
  for (const s of state.spots) if (s.town) { const k = s.county + "|" + s.town; cnt.set(k, (cnt.get(k) || 0) + 1); }
  TOWNS = [...cnt].map(([k, n]) => { const [c, t] = k.split("|"); return { c, t, n }; });
}

async function loadData() {
  try {
    const j = await (await fetch("data/spots.json")).json();
    state.spots = (j.spots || []).map(norm);
    state.meta = j; spotIndex = null; tnCache = null;
    // 資料更新後 id 可能改變：依對照表搬移收藏與足跡
    const alias = j.alias || {};
    if ([...state.favs].some(id => alias[id])) {
      state.favs = new Set([...state.favs].map(id => alias[id] || id));
      store.set("favs", [...state.favs]);
    }
    if (Object.keys(state.visits).some(id => alias[id])) {
      state.visits = Object.fromEntries(Object.entries(state.visits).map(([id, v]) => [alias[id] || id, v]));
      store.set("visits", state.visits);
    }
    buildTownIndex();
    return true;
  } catch { return false; }
}
function showLoadError() {
  $("#list").innerHTML = `<div class="empty">${ico("van")}<div><b>無法載入泊點資料</b><br>請確認網路連線後再試一次。</div><button class="btn pri" id="reload">${ico("gps")}重新載入</button></div>`;
  $("#reload").onclick = async () => { $("#reload").disabled = true; if (await loadData()) start(); else showLoadError(); };
}

/* ---------- 收藏異動提醒 ---------- */
const favInfo = s => ({ n: s.name, p: s.partner ? 1 : 0, wd: s.wd ? 1 : 0, hd: s.hd ? 1 : 0, k: s.type });
const pdays = o => o.wd && o.hd ? "平日與假日" : o.wd ? "僅平日" : o.hd ? "僅假日" : "未註明";
function favChanges() {
  const snap = store.get("favsnap", null), ver = state.meta.version, alias = state.meta.alias || {};
  const changes = [];
  if (snap && snap.v !== ver) {
    for (const [oid, o] of Object.entries(snap.s || {})) {
      const id = alias[oid] || oid;
      if (!state.favs.has(id)) continue;
      const s = byId(id);
      if (!s) { changes.push({ id, name: o.n, gone: true, what: ["已從車床天地地圖移除"] }); continue; }
      const what = [];
      if (s.name !== o.n) what.push(`改名：${o.n} → ${s.name}`);
      if (o.p && !s.partner) what.push("已不是車床天地特約");
      if (!o.p && s.partner) what.push("新成為車床天地特約");
      if (o.p && s.partner && (o.wd !== (s.wd ? 1 : 0) || o.hd !== (s.hd ? 1 : 0))) what.push(`特約時段：${pdays(o)} → ${pdays(favInfo(s))}`);
      if (o.k !== s.type && !what.length) what.push(`類型：${o.k} → ${s.type}`);
      if (what.length) changes.push({ id, name: s.name, what });
    }
  }
  const cur = {};
  for (const id of state.favs) { const s = byId(id); if (s && !s.mine) cur[id] = favInfo(s); }
  store.set("favsnap", { v: ver, s: cur });
  return changes;
}
function openFavChanges(ch) {
  const gone = ch.filter(c => c.gone);
  openSheet(`
    ${sheetHead("收藏的地點有異動")}
    <p class="dim" style="margin-bottom:6px">車床天地地圖於 ${esc(state.meta.version)} 更新，你收藏的地點有以下變動：</p>
    ${ch.map(c => `<button class="sec rowbtn chg" ${c.gone ? "disabled" : `data-id="${esc(c.id)}"`}><span><b>${esc(c.name)}</b>${c.what.map(w => `<small class="${c.gone || /不是|移除/.test(w) ? "bad" : ""}">${esc(w)}</small>`).join("")}</span>${c.gone ? "" : ico("chev")}</button>`).join("")}
    <div class="actions">${gone.length ? `<button class="btn ghost" id="dropGone">移除已消失的 ${gone.length} 個收藏</button>` : ""}<button class="btn pri ${gone.length ? "" : "wide"}" id="chgOk">知道了</button></div>`);
  $$("#sheetBody .chg[data-id]").forEach(b => b.onclick = () => openDetail(b.dataset.id));
  $("#dropGone")?.addEventListener("click", () => { gone.forEach(c => state.favs.delete(c.id)); store.set("favs", [...state.favs]); render(); closeSheet(); toast("已移除"); });
  $("#chgOk").onclick = closeSheet;
}

/* ---------- 定位 ---------- */
let watchId = null;
function gotPos(p, manual) {
  const np = { lat: p.coords.latitude, lng: p.coords.longitude };
  const moved = !state.posReal || km(state.pos, np) > 0.2;
  if (state.center) { state.center = null; if (location.search.includes("at=")) history.replaceState(null, "", location.pathname); }
  state.pos = np; state.posReal = true; state.acc = p.coords.accuracy; state.posTime = Date.now(); state.locErr = "";
  store.set("lastPos", { ...np, t: state.posTime });
  $("#loc").className = "loc";
  $("#locText").textContent = `${nearestCounty(np)}附近 · ±${state.acc < 1000 ? Math.round(state.acc) + " m" : (state.acc / 1000).toFixed(1) + " km"}`;
  $("#loc").title = `你在 ${nearestCounty(np)} 附近，定位精準度 ±${Math.round(state.acc)} 公尺`;
  if (manual && state.region !== "near" && state.region !== "route") { state.region = "near"; state.town = ""; syncControls(); }
  if (moved || manual) render(true);
  if (manual) toast("已更新位置");
}
function locate(manual) {
  $("#loc").className = "loc wait"; $("#locText").textContent = "定位中…";
  if (!("geolocation" in navigator)) return locFail("unsupported");
  navigator.geolocation.getCurrentPosition(p => {
    gotPos(p, manual);
    // 持續追蹤：移動超過 200 m 才重算，邊開車邊看也會更新
    if (watchId == null) watchId = navigator.geolocation.watchPosition(q => gotPos(q, false), () => {}, { enableHighAccuracy: true, maximumAge: 30000 });
  }, err => locFail(err.code === 1 ? "denied" : "timeout"), { enableHighAccuracy: true, timeout: 15000, maximumAge: manual ? 0 : 30000 });
}
function locFail(code) {
  if (state.posReal) { $("#loc").className = "loc"; toast("無法更新位置，沿用目前位置"); return; }
  const last = store.get("lastPos", null);
  state.pos = last ? { lat: last.lat, lng: last.lng } : { lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng };
  state.posReal = false; state.locErr = code; state.posTime = last?.t || 0; state.center = null;
  const msg = { denied: "未允許定位", timeout: "定位逾時", unsupported: "此裝置不支援定位" }[code];
  $("#loc").className = "loc err";
  $("#locText").textContent = `${msg} · 距離以${last ? "上次位置" : "台北車站"}計算`;
  render(true);
}
function ago(t) {
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.round(m / 60)} 小時前` : `${Math.round(m / 1440)} 天前`;
}
function openLocHelp() {
  openSheet(`
    ${sheetHead("開啟定位")}
    <div class="sec tips"><p class="dim" style="margin-bottom:10px">iPhone 拒絕過一次後就不會再跳出詢問，請依序檢查：</p><ol>
      <li><b>定位服務</b>：設定 → 隱私權與安全性 → 定位服務 → 開啟；往下點「Safari 網站」→ 選「使用 App 期間」或「下次詢問」，並開啟「精確位置」。</li>
      <li><b>這個網站</b>：Safari 網址列左側選單 →「網站設定」→ 位置 →「允許」或「詢問」。</li>
      <li><b>Safari 整體</b>：設定 → App → Safari → 位置 →「允許」或「詢問」。</li>
      <li>回到本 App 按「重新定位」。若已加入主畫面，請先完全關閉 App 再開啟。</li>
    </ol></div>
    <div class="sec"><h4>Android（Chrome）</h4><div class="dim">網址列左側鎖頭 → 權限 → 位置 → 允許；並確認手機的「定位」已開啟。</div></div>
    <button class="btn pri block" id="helpRetry">${ico("gps")}重新定位</button>`);
  $("#helpRetry").onclick = () => { closeSheet(); locate(true); };
}
// 距離不是從目前位置算時，要說明以哪裡為準
const posWhere = () => state.center ? `「${state.center}」` : store.get("lastPos", null) ? "上次定位位置" : "台北車站";

/* ---------- 沿路找點 ---------- */
// 路線點投影到平面（公里），算每個泊點離路線多遠、在路線第幾公里處
const PX = (p, la0) => [p.lng * 111.32 * Math.cos(la0 * Math.PI / 180), p.lat * 110.57];
function routeInfo(p) {
  const R = state.route; if (!R) return null;
  const [px, py] = PX(p, R.la0);
  const [x0, y0, x1, y1] = R.bb;
  if (px < x0 - 15 || px > x1 + 15 || py < y0 - 15 || py > y1 + 15) return null;
  let best = 1e9, along = 0;
  for (let i = 0; i < R.xy.length - 1; i++) {
    const [ax, ay] = R.xy[i], [bx, by] = R.xy[i + 1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + t * dx - px, ey = ay + t * dy - py, d2 = ex * ex + ey * ey;
    if (d2 < best) { best = d2; along = R.cum[i] + t * Math.sqrt(L2); }
  }
  return { off: Math.sqrt(best), along };
}
function prepRoute(R) {
  R.la0 = R.pts[0][0];
  R.xy = R.pts.map(([la, ln]) => PX({ lat: la, lng: ln }, R.la0));
  R.cum = [0];
  for (let i = 1; i < R.xy.length; i++) R.cum.push(R.cum[i - 1] + Math.hypot(R.xy[i][0] - R.xy[i - 1][0], R.xy[i][1] - R.xy[i - 1][1]));
  const xs = R.xy.map(p => p[0]), ys = R.xy.map(p => p[1]);
  R.bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return R;
}
try { if (state.route) prepRoute(state.route); } catch { state.route = null; if (state.region === "route") state.region = "near"; }
function openRouteForm() {
  openSheet(`
    ${sheetHead("沿路找點")}
    <p class="dim">輸入目的地，列出從${state.posReal ? "你目前位置" : posWhere()}出發、路線兩側的泊點與澡點，依沿路順序排列。</p>
    <form class="rsearch" id="rForm"><input id="rQ" type="search" placeholder="目的地：例 礁溪、墾丁、合歡山" autocomplete="off" enterkeyhint="search"><button class="btn pri">${ico("search")}搜尋</button></form>
    <div id="rRes" class="rres"></div>
    ${state.route ? `<button class="btn ghost block" id="rEnd">${ico("x")}結束沿路模式（往 ${esc(state.route.name)}）</button>` : ""}
    <p class="dim small center" style="margin-top:12px">地名搜尋使用 OpenStreetMap Nominatim，路線由 OSRM 估算。</p>`);
  const q = $("#rQ"), res = $("#rRes");
  setTimeout(() => q.focus(), 80);
  const pick = list => {
    res.innerHTML = list.length ? list.map((x, i) => `<button class="rrow" data-i="${i}">${ico("pin")}<span><b>${esc(x.name)}</b><small>${esc(x.sub || "")}</small></span></button>`).join("") : (q.value.trim() ? `<p class="dim center">找不到「${esc(q.value)}」，換個寫法或按搜尋</p>` : "");
    res.querySelectorAll(".rrow").forEach(b => b.onclick = () => planRoute(list[+b.dataset.i]));
  };
  const local = v => {
    const k = v.trim().replace(/^臺/, "台"); if (!k) return [];
    const towns = TOWNS.filter(t => t.t.startsWith(k) || t.t.replace(/[鄉鎮市區]$/, "") === k || (t.c + t.t).includes(k)).slice(0, 4).map(t => {
      const pts = state.spots.filter(s => s.county === t.c && s.town === t.t);
      return { name: `${t.c} ${t.t}`, sub: "鄉鎮", lat: pts.reduce((a, s) => a + s.lat, 0) / pts.length, lng: pts.reduce((a, s) => a + s.lng, 0) / pts.length };
    });
    const spots = state.spots.filter(s => s.name.includes(k)).slice(0, 5).map(s => ({ name: s.name, sub: `${TYPE_TEXT[s.type] || s.type} · ${s.county} ${s.town}`, lat: s.lat, lng: s.lng }));
    return towns.concat(spots);
  };
  q.oninput = () => pick(local(q.value));
  $("#rForm").onsubmit = async e => {
    e.preventDefault();
    const v = q.value.trim(); if (!v) return;
    q.blur();
    const loc = local(v);
    res.innerHTML = `<p class="dim center">搜尋中…</p>`;
    let geo = [];
    try {
      const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=tw&limit=6&accept-language=zh-TW&q=${encodeURIComponent(v)}`)).json();
      geo = j.map(x => ({ name: x.name || x.display_name.split(",")[0], sub: x.display_name.split(",").slice(1, 4).join("、").trim(), lat: +x.lat, lng: +x.lon }));
    } catch { if (!loc.length) { res.innerHTML = `<p class="dim center">搜尋失敗，請確認網路連線</p>`; return; } }
    // 鄉鎮 → 地名搜尋結果 → 名稱相符的泊點
    pick(loc.filter(x => x.sub === "鄉鎮").concat(geo, loc.filter(x => x.sub !== "鄉鎮")).slice(0, 10));
  };
  $("#rEnd")?.addEventListener("click", () => { endRoute(); closeSheet(); });
}
async function planRoute(dest) {
  if (!state.pos) { toast("尚未取得位置"); return; }
  toast("規劃路線中…");
  try {
    const u = `https://router.project-osrm.org/route/v1/driving/${state.pos.lng.toFixed(5)},${state.pos.lat.toFixed(5)};${dest.lng.toFixed(5)},${dest.lat.toFixed(5)}?overview=full&geometries=geojson`;
    const j = await (await fetch(u)).json();
    if (j.code !== "Ok") throw 0;
    const rt = j.routes[0];
    // 路線點抽稀到約 300 m 一點，數千個泊點計算仍很快
    const pts = []; let last = null;
    for (const [ln, la] of rt.geometry.coordinates) {
      const p = { lat: la, lng: ln };
      if (!last || km(last, p) > 0.3) { pts.push([+la.toFixed(5), +ln.toFixed(5)]); last = p; }
    }
    const end = rt.geometry.coordinates.at(-1); pts.push([+end[1].toFixed(5), +end[0].toFixed(5)]);
    state.route = prepRoute({ name: dest.name, lat: dest.lat, lng: dest.lng, d: rt.distance / 1000, t: rt.duration, pts, made: Date.now() });
    const { la0, xy, cum, bb, ...save } = state.route; store.set("route", save);
    state.region = "route"; state.town = "";
    closeSheet(); syncControls(); render(true); window.scrollTo({ top: 0 });
    toast(`往 ${dest.name}：${kmText(state.route.d)}`);
  } catch { toast(navigator.onLine ? "無法規劃這條路線" : "離線中，無法規劃路線"); }
}
function endRoute() {
  state.route = null; store.set("route", null);
  if (state.region === "route") state.region = "near";
  syncControls(); render(true);
}

/* ---------- 篩選 ---------- */
function baseFiltered() {
  const kinds = KINDS[state.kind]?.kinds;
  let list = allSpots();
  const extra = KINDS[state.kind]?.also;
  if (kinds) list = list.filter(s => s.mine || kinds.includes(s.type) || s.also.some(k => kinds.includes(k)) || (extra && extra(s)));
  for (const k of state.filters) { const f = FILTERS.find(x => x.k === k); if (f) list = list.filter(fTest(f)); }
  const q = state.q.trim().toLowerCase().replace(/臺/g, "台");
  if (q) list = list.filter(s => (s.name + " " + s.county + " " + s.town + " " + s.type + " " + s.addr + " " + s.note).toLowerCase().includes(q));
  return list;
}
const inArea = s => REGIONS[state.region] ? s.region === state.region : s.county === state.region && (!state.town || s.town === state.town);
function filtered() {
  let list = baseFiltered();
  if (state.cat === "partner") list = list.filter(s => s.partner);
  else if (state.cat === "general") list = list.filter(s => !s.partner);
  else if (state.cat === "fav") list = list.filter(s => state.favs.has(s.id));
  list = list.map(s => ({ s, d: state.pos ? km(state.pos, s) : null }));
  let fallback = false, me = null;
  if (state.region === "route" && state.route && state.cat !== "fav") {
    // 已經開過的路段不列：用目前位置在路線上的位置判斷
    if (state.posReal) { const m = routeInfo(state.pos); if (m && m.off < 3) me = m; }
    const start = me ? me.along - 1 : -1;
    list = list.map(x => ({ ...x, ri: routeInfo(x.s) })).filter(x => x.ri && x.ri.off <= state.corr && x.ri.along >= start);
    list.sort((a, b) => a.ri.along - b.ri.along);
    return { list, fallback, me };
  }
  if (state.region === "near" || state.region === "route") {
    if (state.radius > 0 && !state.q && state.cat !== "fav") {
      const inR = list.filter(x => x.d <= state.radius);
      if (inR.length) list = inR; else { list.sort((a, b) => a.d - b.d); list = list.slice(0, 10); fallback = true; }
    }
  } else if (state.region !== "all") list = list.filter(x => inArea(x.s));
  list.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
  return { list, fallback, me };
}
function counts() {
  const base = baseFiltered();
  const area = ["near", "all", "route"].includes(state.region) ? base : base.filter(inArea);
  $("#n-all").textContent = area.length;
  $("#n-partner").textContent = area.filter(s => s.partner).length;
  $("#n-general").textContent = area.filter(s => !s.partner).length;
  $("#n-fav").textContent = state.favs.size || "";
}
const activeCount = () => state.filters.size + (state.kind !== "stay" ? 1 : 0);

/* ---------- 畫面 ---------- */
// 卡片只放最重要的設施，最多 4 個
const KEY_AM = [
  { k: "toilet", label: "廁所", icon: "toilet" }, { k: "water", label: "水", icon: "water" }, { k: "shower", label: "淋浴", icon: "shower" },
  { k: "free", label: "免費", icon: "coin", test: s => s.fee === 0 }, { k: "power", label: "電", icon: "power" }, { k: "canopy", label: "雨棚", icon: "umb" },
  { k: "tent", label: "搭帳", icon: "tent" }, { k: "h24", label: "24H", icon: "clock" }, { k: "pet", label: "寵物", icon: "paw" },
];
function keyAm(s, max = 4) {
  const on = KEY_AM.filter(a => (a.test ? a.test(s) : s[a.k]));
  if (!on.length) return `<span class="am none">設施未註明</span>`;
  return on.slice(0, max).map(a => `<span class="am">${ico(a.icon)}${a.label}</span>`).join("") + (on.length > max ? `<span class="am amore">+${on.length - max}</span>` : "");
}
function tagsHTML(s) {
  const v = state.visits[s.id];
  return (isNew(s) ? `<span class="tag new">新</span>` : "")
    + (v ? `<span class="tag vis">${ico("check")}去過${v.stars ? " " + "★".repeat(v.stars) : ""}</span>` : "")
    + (s.mine ? `<span class="tag">我新增</span>` : "");
}
const typeTag = s => `<span class="tl"><i></i>${esc(TYPE_TEXT[s.type] || s.type)}</span>`;
function cardHTML({ s, d, r, ri }, me) {
  const bad = tonightBad(s);
  let num, unit, how;
  if (ri) {
    const a = Math.max(0, ri.along - (me ? me.along : 0));
    num = fmtKm(a); unit = kmUnit(a); how = `${a < 0.5 ? "出發點附近" : (me ? "前方 " : "沿路第 ") + kmText(a)} · 離路線 ${kmText(ri.off)}`;
  } else if (near0(d)) { num = fmtKm(d); unit = kmUnit(d); how = `<em class="ok">就在附近</em>`; }
  else if (r) { num = fmtKm(r.d); unit = kmUnit(r.d); how = `開車 ${fmtMin(r.t)}`; }
  else if (d != null) { num = fmtKm(d); unit = kmUnit(d); how = state.posReal ? "直線距離" : `<em class="warn">${state.center ? "距活動場地" : "非目前位置"}</em>`; }
  else { num = "—"; unit = ""; how = ""; }
  return `
    <button class="card t-${grp(s)}${bad ? " dimmed" : ""}" data-id="${esc(s.id)}">
      <div class="c-top"><h3>${esc(s.name)}${state.favs.has(s.id) ? ` <svg class="ico fav"><use href="#i-star"/></svg>` : ""}</h3>
        <div class="c-dist"><b>${num}</b><span>${unit}</span></div></div>
      <div class="c-sub">${typeTag(s)}<span class="where">${esc(s.county)}${s.town ? " " + esc(s.town) : ""}</span><span class="how">${how}</span></div>
      ${bad ? `<div class="c-bad">${ico("moon")}${esc(bad)}</div>` : ""}
      <div class="c-am">${keyAm(s)}${tagsHTML(s)}</div>
    </button>`;
}

function render(refit) {
  counts();
  const { list, fallback, me } = filtered();
  const near = state.region === "near", rt = state.region === "route" && state.route;
  const catName = { all: "車泊點", partner: "車床天地特約點", general: "一般泊點", fav: "收藏" }[state.cat];
  $("#sumTitle").textContent = state.cat === "fav" ? "我的收藏" : rt ? `往 ${state.route.name} 沿路` : (near ? "附近的" : (state.region === "all" ? "全台" : state.region + (state.town ? " " + state.town : ""))) + (rt ? "" : catName);
  $("#sumSub").textContent = `${list.length} 處 · ${KINDS[state.kind].label}` + (rt ? ` · 路線兩側 ${state.corr} km` : near && state.radius && !fallback && !state.q && state.cat !== "fav" ? ` · 直線 ${state.radius} km 內` : "");

  let notice = "";
  if (rt) notice += `<div class="notice route">${ico("route")}<span><b>沿路：往 ${esc(state.route.name)}</b><br>全程 ${kmText(state.route.d)} · ${fmtMin(state.route.t)}${me && me.along > 1 ? ` · 已開 ${kmText(me.along)}` : ""}</span><span class="nbtns"><button id="rtEdit">改目的地</button><button id="rtEnd" class="sub">結束</button></span></div>`;
  if (state.center) notice += `<div class="notice">${ico("pin")}<span><b>以「${esc(state.center)}」為中心</b><br>距離從這個地點算起，不是你目前的位置。</span><button id="retryLoc">改用我的位置</button></div>`;
  else if (state.pos && !state.posReal && state.locErr) {
    const last = store.get("lastPos", null);
    notice += `<div class="notice warn">${ico("gps")}<span><b>距離不是從你目前的位置算的</b><br>${state.locErr === "denied" ? "定位未開啟，" : ""}目前以${last ? `上次定位位置（${ago(last.t) || "時間不明"}）` : "台北車站"}計算。</span>`
      + (state.locErr === "denied" ? `<button id="locHelp">如何開啟</button>` : `<button id="retryLoc">重新定位</button>`) + `</div>`;
  } else if (state.posReal && state.acc > 1500) notice += `<div class="notice">${ico("gps")}<span>定位精準度較低（±${(state.acc / 1000).toFixed(1)} km），距離可能有誤差。請開啟「精確位置」或到戶外再試。</span><button id="retryLoc">重新定位</button></div>`;
  if (fallback) notice += `<div class="notice">${ico("pin")}<span>${state.radius} km 內沒有符合條件的地點，以下為距離最近的 ${list.length} 處。</span></div>`;
  $("#notice").innerHTML = notice;
  $("#retryLoc")?.addEventListener("click", () => locate(true));
  $("#locHelp")?.addEventListener("click", openLocHelp);
  $("#rtEdit")?.addEventListener("click", openRouteForm);
  $("#rtEnd")?.addEventListener("click", endRoute);
  document.body.classList.toggle("routeview", !!rt);
  renderPills(); renderSuggest(); renderTonightBtn();

  if (!list.length) {
    $("#list").innerHTML = `<div class="empty">${ico("van")}<div>${state.cat === "fav" ? "還沒有收藏，打開泊點後點「收藏」" : rt ? `路線兩側 ${state.corr} km 內沒有符合條件的地點` : "找不到符合條件的地點"}</div>${state.cat === "fav" ? "" : `<button class="btn ghost" id="clearF">清除篩選條件</button>`}</div>`;
    $("#clearF")?.addEventListener("click", () => { state.filters.clear(); state.q = ""; $("#q").value = ""; state.cat = "all"; state.kind = "stay"; syncControls(); render(true); });
  } else {
    const page = list.slice(0, state.shown);
    const useRoad = state.posReal && state.cat !== "fav" && !rt;
    if (useRoad) {
      for (const x of page) { const v = road.get(posKey() + "|" + x.s.id); x.r = v && !v.none ? v : null; x.tried = !!v; }
      // 已取得開車距離者依開車距離排序，避免「近的排後面」
      const sortKey = x => near0(x.d) ? x.d : (x.r?.d ?? x.d * 1.35);
      if (page.some(x => x.r)) page.sort((a, b) => sortKey(a) - sortKey(b));
    }
    $("#list").innerHTML = page.map(x => cardHTML(x, me)).join("")
      + (list.length > state.shown ? `<button class="btn ghost more" id="more">顯示更多（還有 ${list.length - state.shown} 處）</button>` : "");
    $("#more")?.addEventListener("click", () => { state.shown += PAGE; render(); });
    if (useRoad) fetchRoad(page.filter(x => !x.tried).map(x => x.s));
  }
  const src = state.meta.source || {};
  $("#foot").innerHTML = `資料整理自 <a href="${esc(src.partnerMap)}" target="_blank" rel="noopener">車床天地特約地圖</a>、<a href="${esc(src.allMap)}" target="_blank" rel="noopener">車床總圖</a> · 版本 ${esc(state.meta.version || "")}<br>${esc(state.meta.note || "")}`;
  if (state.view === "map") drawMarkers(list, refit);
}

// 已選的篩選條件：顯示在清單上方，點一下即可移除
function renderPills() {
  const items = [];
  if (state.kind !== "stay") items.push({ t: KINDS[state.kind].label, rm: () => { state.kind = "stay"; } });
  for (const k of state.filters) { const f = FILTERS.find(x => x.k === k); if (f) items.push({ t: f.label, rm: () => state.filters.delete(k) }); }
  const el = $("#pills");
  el.hidden = !items.length;
  el.innerHTML = items.map((x, i) => `<button class="pill" data-i="${i}" aria-label="移除條件：${esc(x.t)}">${esc(x.t)}${ico("x")}</button>`).join("") + (items.length > 1 ? `<button class="pill clear" data-all>全部清除</button>` : "");
  el.onclick = e => {
    const b = e.target.closest(".pill"); if (!b) return;
    if (b.hasAttribute("data-all")) { state.filters.clear(); state.kind = "stay"; } else items[+b.dataset.i].rm();
    syncControls(); render(true);
  };
  const n = activeCount();
  $("#fcount").textContent = n || "";
  $("#btnFilter").classList.toggle("on", n > 0);
}
// 搜尋到縣市或鄉鎮名稱時，提供直接跳到該區
function renderSuggest() {
  const el = $("#suggest");
  const k = state.q.trim().replace(/^臺/, "台");
  if (!k) { el.innerHTML = ""; return; }
  const out = [];
  const c = Object.keys(COUNTY_OF).find(c => c === k.replace(/[縣市]$/, ""));
  if (c) out.push({ c, t: "", n: state.spots.filter(s => s.county === c).length });
  for (const t of TOWNS) if (t.t.startsWith(k) || t.t.replace(/[鄉鎮市區]$/, "") === k || (k.length >= 3 && (t.c + t.t).startsWith(k))) out.push(t);
  out.sort((a, b) => (b.t === "" ? 1e9 : b.n) - (a.t === "" ? 1e9 : a.n));
  el.innerHTML = out.slice(0, 4).map((t, i) => `<button class="sugg" data-i="${i}">${ico("pin")}<span>跳到 <b>${esc(t.c)}${t.t ? " " + esc(t.t) : " 全部"}</b></span><small>${t.n} 處</small></button>`).join("");
  el.onclick = e => {
    const b = e.target.closest(".sugg"); if (!b) return;
    const t = out[+b.dataset.i];
    state.region = t.c; state.town = t.t; state.q = ""; $("#q").value = "";
    syncControls(); render(true); window.scrollTo({ top: 0 });
  };
}
function renderTonightBtn() {
  const T = T0();
  $("#tnSub").textContent = `今晚是${T.holiday ? (T.longWk ? "連假" : "假日") : "平日"}（週${DOW[T.dow]}）· 依位置、設施與特約時段推薦 3 處`;
  $("#btnTonight").hidden = state.cat === "fav";
}

function syncControls() {
  $$("#seg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cat === state.cat));
  $$(".views button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === state.view));
  fillRegions();
  $("#region").value = state.region; $("#radius").value = state.radius; $("#corr").value = state.corr;
  $("#radius").hidden = state.region !== "near";
  $("#corr").hidden = state.region !== "route";
  fillTowns();
  state.shown = PAGE;
  store.set("filters", [...state.filters]); store.set("region", state.region); store.set("radius", state.radius); store.set("kind", state.kind); store.set("town", state.town); store.set("corr", state.corr);
}
function fillRegions() {
  const sel = $("#region");
  const rt = state.route ? `沿路：往 ${state.route.name.slice(0, 8)}` : "沿路找點…";
  if (sel.dataset.h === rt) return;
  sel.innerHTML = `<option value="near">我附近</option><option value="route">${esc(rt)}</option><option value="all">全台</option>` +
    Object.entries(REGIONS).map(([r, cs]) => `<optgroup label="${r}"><option value="${r}">${r}全部</option>${cs.map(c => `<option value="${c}">${c}</option>`).join("")}</optgroup>`).join("");
  sel.dataset.h = rt;
}
// 縣市選定後，列出該縣市有泊點的鄉鎮（依數量排序）
function fillTowns() {
  const sel = $("#town");
  const isCounty = !!COUNTY_OF[state.region];
  sel.hidden = !isCounty;
  if (!isCounty) { state.town = ""; return; }
  const cnt = {};
  for (const s of allSpots()) if (s.county === state.region && s.town) cnt[s.town] = (cnt[s.town] || 0) + 1;
  const towns = Object.keys(cnt).sort((a, b) => a.localeCompare(b, "zh-Hant-TW"));
  if (state.town && !cnt[state.town]) state.town = "";
  sel.innerHTML = `<option value="">全部鄉鎮</option>` + towns.map(t => `<option value="${esc(t)}">${esc(t)}（${cnt[t]}）</option>`).join("");
  sel.value = state.town;
}

/* ---------- 篩選面板 ---------- */
function openFilters() {
  const chip = f => `<button class="chip" data-k="${f.k}" aria-pressed="${state.filters.has(f.k)}">${ico(f.icon)}${f.label}</button>`;
  openSheet(`
    ${sheetHead("篩選")}
    <div class="sec"><h4>類型</h4><div class="opts">${Object.entries(KINDS).map(([k, v]) => `<button class="chip" data-kind="${k}" aria-pressed="${state.kind === k}">${v.label}</button>`).join("")}</div></div>
    <div class="sec"><h4>設施（需全部符合）</h4><div class="opts">${FILTERS.filter(f => f.g === "am").map(chip).join("")}</div></div>
    <div class="sec"><h4>其他條件</h4><div class="opts">${FILTERS.filter(f => !f.g).map(chip).join("")}</div>
      <p class="dim small" style="margin-top:10px">「今晚特約適用」依政府行事曆判斷今晚是平日或假日，再比對特約時段；「新加入」為近 ${NEW_DAYS} 天新出現在地圖上的地點。</p></div>
    <div class="fgo"><button class="btn ghost" id="fClear">清除</button><button class="btn pri" id="fGo"></button></div>`);
  const upd = () => {
    $$("#sheetBody [data-k]").forEach(b => b.setAttribute("aria-pressed", state.filters.has(b.dataset.k)));
    $$("#sheetBody [data-kind]").forEach(b => b.setAttribute("aria-pressed", state.kind === b.dataset.kind));
    $("#fGo").textContent = `顯示 ${filtered().list.length} 處`;
  };
  $("#sheetBody").onclick = e => {
    const b = e.target.closest("[data-k],[data-kind]"); if (!b) return;
    if (b.dataset.kind) state.kind = b.dataset.kind;
    else { const k = b.dataset.k; state.filters.has(k) ? state.filters.delete(k) : state.filters.add(k); }
    syncControls(); render(true); upd();
  };
  $("#fClear").onclick = () => { state.filters.clear(); state.kind = "stay"; syncControls(); render(true); upd(); };
  $("#fGo").onclick = closeSheet;
  upd();
}

/* ---------- 地圖（canvas 繪製，數千點也順） ---------- */
let map, layer, meMarker, hlMarker, routeLine;
function ensureMap() {
  if (map) return true;
  if (!window.L) return false;
  map = L.map("map", { preferCanvas: true }).setView([23.7, 121], 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on("contextmenu", e => openForm(null, e.latlng));
  map.on("click", hideCar);
  return true;
}
function drawMarkers(list, refit) {
  if (!ensureMap()) { $("#map").innerHTML = `<div class="empty">地圖載入失敗，請檢查網路</div>`; return; }
  layer.clearLayers();
  const renderer = L.canvas({ padding: .5 });
  // 特約畫在最上層
  const order = [...list].sort((a, b) => (a.s.partner ? 1 : 0) - (b.s.partner ? 1 : 0));
  for (const { s } of order) {
    const bad = tonightBad(s);
    L.circleMarker([s.lat, s.lng], { renderer, radius: s.partner ? 7.5 : 5.5, weight: s.partner ? 2.5 : 1.5, color: s.partner ? "#3a2207" : "#fff", fillColor: GROUPS[grp(s)].color, fillOpacity: bad ? .35 : .95, opacity: bad ? .5 : 1 })
      .bindTooltip(s.name, { direction: "top", offset: [0, -6] })
      .on("click", e => { L.DomEvent.stopPropagation(e); showCar(s.id); }).addTo(layer);
  }
  if (routeLine) { routeLine.remove(); routeLine = null; }
  if (state.region === "route" && state.route) routeLine = L.polyline(state.route.pts, { color: "#2f80ed", weight: 5, opacity: .6, interactive: false }).addTo(map);
  if (meMarker) meMarker.remove();
  if (state.pos) meMarker = L.marker([state.pos.lat, state.pos.lng], { icon: L.divIcon({ className: "", html: `<div class="me"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000, interactive: false }).addTo(map);
  map._list = list;
  if (refit) { fitMap(); hideCar(); }
}
function fitMap() {
  if (!map) return;
  const list = map._list || [];
  if (state.region === "route" && state.route) map.fitBounds(state.route.pts, { padding: [30, 30] });
  else if (state.region === "near" && state.pos) {
    const pts = list.slice(0, 40).map(({ s }) => [s.lat, s.lng]).concat([[state.pos.lat, state.pos.lng]]);
    pts.length > 1 ? map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 }) : map.setView(pts[0], 11);
  } else if (list.length) map.fitBounds(list.map(({ s }) => [s.lat, s.lng]), { padding: [30, 30], maxZoom: 13 });
}
// 地圖下方卡片：點選的地點排第一，往右是離它最近的其他地點
let carList = [], carIdx = 0;
function showCar(id) {
  const s0 = byId(id); if (!s0) return;
  carList = (map._list || []).map(x => x.s).filter(s => s.id !== id).map(s => ({ s, dd: km(s0, s) })).sort((a, b) => a.dd - b.dd).slice(0, 9).map(x => x.s);
  carList.unshift(s0);
  const el = $("#mcar");
  el.innerHTML = carList.map((s, i) => {
    const d = state.pos ? km(state.pos, s) : null, r = roadOf(s);
    const bad = tonightBad(s);
    return `<button class="mc t-${grp(s)}${bad ? " dimmed" : ""}" data-i="${i}"><span class="mc-n">${esc(s.name)}</span>
      <span class="mc-s">${typeTag(s)}${d != null ? `<b>${r ? kmText(r.d) + " · 開車" : kmText(d)}</b>` : ""}</span>
      <span class="c-am">${keyAm(s, 3)}${tagsHTML(s)}</span>${bad ? `<span class="c-bad">${esc(bad)}</span>` : ""}</button>`;
  }).join("");
  $("#mcarWrap").hidden = false; document.body.classList.add("carshow");
  el.scrollLeft = 0; carIdx = 0; hilite(s0, false);
}
function hideCar() { $("#mcarWrap").hidden = true; document.body.classList.remove("carshow"); if (hlMarker) { hlMarker.remove(); hlMarker = null; } }
function hilite(s, pan) {
  if (hlMarker) hlMarker.remove();
  hlMarker = L.circleMarker([s.lat, s.lng], { radius: 14, weight: 3, color: GROUPS[grp(s)].color, fill: false, interactive: false }).addTo(map);
  if (pan) map.panTo([s.lat, s.lng], { animate: true });
}
function initCar() {
  const el = $("#mcar");
  let t;
  el.addEventListener("scroll", () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const w = el.firstElementChild?.getBoundingClientRect().width || 1;
      const i = Math.max(0, Math.min(carList.length - 1, Math.round(el.scrollLeft / (w + 8))));
      if (i !== carIdx) { carIdx = i; hilite(carList[i], true); }
    }, 90);
  }, { passive: true });
  el.addEventListener("click", e => {
    const b = e.target.closest(".mc"); if (!b) return;
    const i = +b.dataset.i;
    if (i === carIdx) openDetail(carList[i].id);
    else b.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  });
  $("#mcarX").onclick = hideCar;
}
// 地圖高度：從地圖頂端到畫面底部，讓下方卡片看得到
function fitMapHeight() {
  const el = $("#map"); if (!el || $("#mapWrap").hidden) return;
  const top = el.getBoundingClientRect().top + scrollY;
  document.documentElement.style.setProperty("--maph", Math.max(320, innerHeight - top - 12) + "px");
  map?.invalidateSize();
}
addEventListener("resize", () => { if (state.view === "map") fitMapHeight(); });
function setView(v) {
  state.view = v;
  $$(".views button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === v));
  $("#list").hidden = v !== "list"; $("#mapWrap").hidden = v !== "map";
  document.body.classList.toggle("mapview", v === "map");
  if (v === "map") { render(false); fitMapHeight(); setTimeout(() => { map?.invalidateSize(); fitMap(); }, 60); }
  else hideCar();
}

/* ---------- 抽屜 ---------- */
let lastFocus;
function openSheet(html) {
  lastFocus = document.activeElement;
  $("#sheetBody").onclick = null;
  $("#sheetBody").innerHTML = html;
  $("#scrim").classList.add("on"); $("#sheet").classList.add("on"); $("#sheet").scrollTop = 0;
  const c = $("#sheetBody [data-close]");
  c?.addEventListener("click", closeSheet);
  setTimeout(() => c?.focus({ preventScroll: true }), 50);
}
// 在抽屜頂端往下滑可關閉
(() => {
  let y0 = null, dy = 0;
  const sh = () => $("#sheet");
  document.addEventListener("touchstart", e => {
    if (!sh().classList.contains("on") || !sh().contains(e.target) || sh().scrollTop > 0) return;
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0) { sh().style.transition = "none"; sh().style.transform = `translateY(${dy}px)`; }
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (y0 == null) return;
    sh().style.transition = ""; sh().style.transform = "";
    if (dy > 110) closeSheet();
    y0 = null;
  });
})();
function closeSheet() { $("#scrim").classList.remove("on"); $("#sheet").classList.remove("on"); lastFocus?.focus?.({ preventScroll: true }); }
const sheetHead = t => `<div class="sh-head"><h2>${t}</h2><button class="iconbtn close" data-close aria-label="關閉">${ico("x")}</button></div>`;

/* ---------- 天氣與警示 ---------- */
const WX = { 0: "晴", 1: "晴時多雲", 2: "多雲", 3: "陰", 45: "霧", 48: "霧", 51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 61: "小雨", 63: "中雨", 65: "大雨", 80: "陣雨", 81: "陣雨", 82: "強陣雨", 95: "雷雨", 96: "雷雨", 99: "雷雨" };
// 今晚 18:00 到隔天 07:00 的逐時預報，挑出車泊要注意的狀況
function wxWarnings(j) {
  const T = tonight(), a = ymd(T.date), nx = new Date(T.date); nx.setDate(nx.getDate() + 1); const b = ymd(nx);
  const h = j.hourly, idx = [];
  h.time.forEach((t, i) => { if ((t.startsWith(a) && t.slice(11) >= "18:00") || (t.startsWith(b) && t.slice(11) <= "07:00")) idx.push(i); });
  if (!idx.length) return { tmin: null, pop: null, list: [] };
  const tmin = Math.min(...idx.map(i => h.temperature_2m[i]));
  const pop = Math.max(...idx.map(i => h.precipitation_probability[i] ?? 0));
  const gust = Math.max(...idx.map(i => h.wind_gusts_10m[i] ?? 0));
  const storm = idx.some(i => h.weather_code[i] >= 95);
  const list = [];
  if (storm) list.push(["hi", "今晚可能有雷雨：避開空曠地、溪邊與大樹下"]);
  if (tmin <= 8) list.push(["hi", `今晚低溫 ${Math.round(tmin)}°：注意保暖，車內勿使用炭火或燃氣暖爐`]);
  else if (tmin <= 13) list.push(["mid", `今晚偏冷 ${Math.round(tmin)}°：準備保暖睡袋`]);
  if (pop >= 70) list.push(["hi", `今晚降雨機率 ${pop}%：避開河床、溪邊與低窪處`]);
  else if (pop >= 40) list.push(["mid", `今晚降雨機率 ${pop}%：記得帶雨具`]);
  if (gust >= 50) list.push(["hi", `陣風 ${Math.round(gust)} km/h：避開樹下與海邊空曠處，車頭朝向迎風面`]);
  else if (gust >= 35) list.push(["mid", `陣風 ${Math.round(gust)} km/h：收好遮陽棚與桌椅`]);
  return { tmin, pop, list };
}
async function loadWeather(s) {
  const el = $("#wx"); if (!el) return;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lng}&current=temperature_2m,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,wind_gusts_10m,weather_code&daily=sunset,sunrise&timezone=Asia%2FTaipei&forecast_days=3`;
    const j = await (await fetch(u)).json();
    if ($("#wx") !== el) return;
    const t = d => d.slice(11, 16);
    const w = wxWarnings(j);
    const di = new Date().getHours() < 5 ? 0 : 1; // 明早日出
    $("#wxw").innerHTML = w.list.length ? w.list.map(([lv, txt]) => `<div class="wxw ${lv}">${ico("alert")}<span>${esc(txt)}</span></div>`).join("") : `<div class="wxw ok">${ico("check")}<span>今晚天氣條件良好</span></div>`;
    el.innerHTML = `
      <div><b>${Math.round(j.current.temperature_2m)}°</b><span>現在${WX[j.current.weather_code] ?? ""} · 風 ${Math.round(j.current.wind_speed_10m)} km/h</span></div>
      <div><b>${w.tmin != null ? Math.round(w.tmin) + "°" : "—"}</b><span>今晚低溫 · 降雨 ${w.pop ?? "—"}%</span></div>
      <div><b>${t(j.daily.sunset[Math.max(0, di - 1)])}</b><span>日落 · 日出 ${t(j.daily.sunrise[di])}</span></div>`;
  } catch { el.innerHTML = `<div class="dim">目前無法取得天氣資訊</div>`; }
}

/* ---------- 詳細頁 ---------- */
function openDetail(id) {
  const s = byId(id); if (!s) return;
  const d = state.pos ? km(state.pos, s) : null;
  const fav = state.favs.has(s.id);
  const dest = `${s.lat},${s.lng}`;
  const gmap = `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
  const amap = `https://maps.apple.com/?daddr=${dest}&q=${encodeURIComponent(s.name)}`;
  const extras = EXTRAS.filter(x => s[x.k]).map(x => x.label);
  const bad = tonightBad(s), nights = s.partner ? partnerNights(s) : null;
  openSheet(`
    ${sheetHead(esc(s.name))}
    <div class="sh-sub t-${grp(s)}">${typeTag(s)}${s.also.filter(k => KIND_LABEL[k] !== KIND_LABEL[s.type]).map(k => `<span class="badge u">${esc(KIND_LABEL[k] || k)}</span>`).join("")}${tagsHTML(s)}${isNew(s) ? `<span class="dim small">${esc(s.since.slice(5).replace("-", "/"))} 加入</span>` : ""}
      <span>${esc(s.county)}${s.town ? " " + esc(s.town) : ""}</span></div>
    ${d != null ? `<div class="distrow"><div><span>直線距離</span><b>${kmText(d)}</b></div><div id="roadInfo"><span>開車</span><b>${state.posReal ? "計算中…" : "—"}</b></div></div>
      ${state.posReal ? "" : `<p class="dim warn-t">距離以${esc(posWhere())}計算，非你目前的位置。</p>`}` : ""}
    ${s.partner ? `<div class="pdays${bad ? " bad" : ""}">${ico(bad ? "alert" : "star")}<span><b>${bad ? esc(bad) : `今晚（${T0().label}）特約適用`}</b><br>特約時段：${nights ? "週" + [...nights].map(i => DOW[i]).join("、") + " 晚上" : esc(pdays(s))}　入場前請先聯繫並報會員編號</span></div>` : ""}
    <div class="actions first">
      <a class="btn pri wide" href="${gmap}" target="_blank" rel="noopener">${ico("nav")}Google 地圖導航</a>
      ${s.tel ? `<a class="btn ghost" href="tel:${esc(s.tel.replace(/[^\d+]/g, ""))}">${ico("phone")}撥打電話</a>` : `<a class="btn ghost" href="${amap}" target="_blank" rel="noopener">Apple 地圖</a>`}
      <button class="btn ghost" data-fav>${ico("star")}${fav ? "取消收藏" : "收藏"}</button>
    </div>
    <div class="sec"><h4>設施${s.partner ? "" : "（依說明判讀，未註明不代表沒有）"}</h4><div class="grid">
      ${FEATURES.map(f => `<div class="cell ${s[f.k] ? "on" : "off"}">${ico(f.icon)}${f.label}</div>`).join("")}
    </div>
    <div class="kvs">
      <div class="kv"><span>費用</span><b>${esc(feeText(s))}</b></div>
      ${extras.length ? `<div class="kv"><span>其他</span><b>${extras.join("、")}</b></div>` : ""}
      ${s.view ? `<div class="kv"><span>景觀</span><b>${VIEW_LABEL[s.view]}</b></div>` : ""}
      ${s.addr ? `<div class="kv"><span>地址</span><b>${esc(s.addr)}</b></div>` : ""}
      ${s.tel ? `<div class="kv"><span>電話</span><b><a href="tel:${esc(s.tel.replace(/[^\d+]/g, ""))}">${esc(s.tel)}</a></b></div>` : ""}
      <div class="kv"><span>座標</span><b class="mono">${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}</b></div>
    </div></div>
    <div class="sec"><h4>今晚天氣</h4><div id="wxw"></div><div class="wx" id="wx"><div class="dim">載入中…</div></div></div>
    ${s.note ? `<div class="sec"><h4>${s.partner ? "特約內容" : "車友說明"}</h4><div class="desc">${linkify(s.note)}</div></div>` : ""}
    <div class="sec visit" id="visitSec"></div>
    ${s.partner ? `<div class="sec rules"><h4>特約棧點通規（摘要）</h4><ul>
      <li>均需先聯繫，報會員編號、車號、姓名、電話</li><li>1 卡僅優惠 1 車或 1 帳；無卡、借卡視同無卡</li>
      <li>無故爽約列重大違規；廚餘禁倒馬桶</li><li>除另有議定，駐棧時間 15:00–隔日 12:00；連假與春節費用先談妥</li></ul></div>` : ""}
    <div class="actions">
      <button class="btn ghost" data-share>${ico("share")}分享</button>
      <button class="btn ghost" data-copy>${ico("copy")}複製座標</button>
      ${s.tel ? `<a class="btn ghost wide" href="${amap}" target="_blank" rel="noopener">Apple 地圖導航</a>` : ""}
      ${s.mine ? `<button class="btn ghost" data-edit>編輯</button><button class="btn danger" data-del>刪除</button>` : ""}
    </div>`);
  const b = $("#sheetBody");
  b.querySelector("[data-fav]").onclick = () => {
    fav ? state.favs.delete(s.id) : state.favs.add(s.id); store.set("favs", [...state.favs]);
    const snap = store.get("favsnap", { v: state.meta.version, s: {} });
    if (fav) delete snap.s[s.id]; else if (!s.mine) snap.s[s.id] = favInfo(s);
    store.set("favsnap", snap);
    toast(fav ? "已取消收藏" : "已加入收藏"); render(); openDetail(s.id);
  };
  b.querySelector("[data-share]").onclick = async () => {
    const link = location.href.split(/[?#]/)[0] + "?spot=" + encodeURIComponent(s.id);
    const text = `${s.name}（${s.county}${s.town ? s.town : ""}・${s.partner ? "車床天地特約" : "一般泊點"}）\n${FEATURES.filter(f => s[f.k]).map(f => f.label).join("、") || "設施未註明"}\n地圖：https://www.google.com/maps/search/?api=1&query=${dest}\n車泊地圖：${link}`;
    try { if (navigator.share) await navigator.share({ title: s.name, text }); else { await navigator.clipboard.writeText(text); toast("已複製分享內容"); } } catch {}
  };
  b.querySelector("[data-copy]").onclick = async () => { try { await navigator.clipboard.writeText(dest); toast("已複製座標"); } catch { toast(dest); } };
  b.querySelector("[data-edit]")?.addEventListener("click", () => openForm(s));
  b.querySelector("[data-del]")?.addEventListener("click", () => {
    if (!confirm(`確定刪除「${s.name}」？`)) return;
    state.mine = state.mine.filter(x => x.id !== s.id); store.set("mine", state.mine);
    state.favs.delete(s.id); store.set("favs", [...state.favs]); closeSheet(); render(); toast("已刪除");
  });
  renderVisit(s);
  loadWeather(s);
  if (state.posReal) loadRoute(s);
}
// 我的足跡：去過的日期、星等、心得（只存在這支手機）
function renderVisit(s) {
  const el = $("#visitSec"); if (!el) return;
  const v = state.visits[s.id];
  const save = () => { store.set("visits", state.visits); render(); };
  if (!v) {
    el.innerHTML = `<h4>我的足跡</h4><button class="btn ghost block" id="vAdd" style="margin-top:0">${ico("check")}標記去過</button>`;
    $("#vAdd").onclick = () => { state.visits[s.id] = { t: ymd(new Date()), stars: 0, note: "", n: s.name }; save(); renderVisit(s); toast("已記錄足跡"); };
    return;
  }
  el.innerHTML = `<h4>我的足跡</h4>
    <div class="vrow"><label>去過日期<input type="date" id="vDate" value="${esc(v.t)}"></label><button class="lnk" id="vDel">移除紀錄</button></div>
    <div class="stars" role="group" aria-label="評分">${[1, 2, 3, 4, 5].map(i => `<button data-st="${i}" aria-pressed="${i <= v.stars}" aria-label="${i} 星">★</button>`).join("")}<span class="dim small">${v.stars ? v.stars + " 星" : "點星星評分"}</span></div>
    <textarea id="vNote" rows="3" placeholder="心得：安靜程度、地面平不平、廁所狀況、附近補給…">${esc(v.note)}</textarea>
    <button class="btn ghost block" id="vSave">儲存心得</button>`;
  el.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { v.note = $("#vNote").value.trim(); v.stars = +b.dataset.st === v.stars ? 0 : +b.dataset.st; save(); renderVisit(s); });
  $("#vDate").onchange = e => { v.t = e.target.value || v.t; save(); };
  $("#vSave").onclick = () => { v.note = $("#vNote").value.trim(); save(); toast("已儲存心得"); };
  $("#vNote").onblur = () => { v.note = $("#vNote").value.trim(); store.set("visits", state.visits); };
  $("#vDel").onclick = () => { if (!confirm("移除這個地點的足跡紀錄？")) return; delete state.visits[s.id]; save(); renderVisit(s); };
}
async function loadRoute(s) {
  const el = $("#roadInfo"); if (!el) return;
  const cached = road.get(posKey() + "|" + s.id);
  const show = v => { if ($("#roadInfo") === el) el.innerHTML = v && v.d != null ? `<span>開車（路線估算）</span><b>${kmText(v.d)} · ${fmtMin(v.t)}</b>` : `<span>開車</span><b>無法估算</b>`; };
  if (cached) return show(cached.none ? null : cached);
  try {
    const u = `https://router.project-osrm.org/route/v1/driving/${state.pos.lng.toFixed(5)},${state.pos.lat.toFixed(5)};${s.lng.toFixed(5)},${s.lat.toFixed(5)}?overview=false`;
    const j = await (await fetch(u)).json();
    if (j.code !== "Ok") throw 0;
    const v = { d: j.routes[0].distance / 1000, t: j.routes[0].duration };
    road.set(posKey() + "|" + s.id, v); show(v);
  } catch { show(null); }
}

/* ---------- 今晚睡哪 ---------- */
function scoreSpot(x) {
  const s = x.s, why = [];
  let sc = 0;
  const am = [];
  if (s.toilet) { sc += 3; am.push("廁所"); }
  if (s.water) { sc += 2; am.push("水"); }
  if (s.shower) { sc += 2; am.push("淋浴"); }
  if (s.power) { sc += 1; am.push("電"); }
  if (s.canopy) { sc += 1; am.push("雨棚"); }
  if (am.length) why.push("有" + am.join("、"));
  if (s.partner) {
    const bad = tonightBad(s);
    if (bad) { sc -= 6; why.push(bad); } else { sc += 3; why.push("特約今晚適用"); }
  } else if (s.fee === 0) { sc += 1; why.push("免費"); }
  for (const k of state.filters) { const f = FILTERS.find(z => z.k === k && z.g === "am"); if (f) sc += fTest(f)(s) ? 2 : -2; }
  if (state.favs.has(s.id)) { sc += 2; why.push("你的收藏"); }
  const v = state.visits[s.id];
  if (v?.stars >= 4) { sc += 2; why.push(`你評 ${v.stars} 星`); } else if (v && v.stars && v.stars <= 2) sc -= 3;
  if (isNew(s)) why.push("新加入");
  const r = roadOf(s), dk = near0(x.d) ? x.d : r ? r.d : x.d * 1.35;
  sc -= dk / 8; // 每多開 8 公里扣 1 分
  return { ...x, r, sc, why };
}
async function openTonight() {
  const T = tonight();
  openSheet(`
    ${sheetHead("今晚睡哪？")}
    <p class="dim">今晚是<b>${T.label.replace("・", " ")}</b>。從${state.posReal ? "你附近" : posWhere() + "附近"}的可車泊地點，依設施、特約時段${state.filters.size ? "、你選的篩選條件" : ""}與開車距離挑出 3 處。</p>
    ${state.posReal || state.center ? "" : `<div class="notice warn">${ico("gps")}<span>目前沒有定位，推薦以${posWhere()}為準。</span></div>`}
    <div id="tnBody"><p class="dim center" style="padding:20px">挑選中…</p></div>`);
  const body = $("#tnBody");
  const park = ["特約棧點", "泊點"];
  const all = allSpots().filter(s => park.includes(s.type) || s.also.some(k => park.includes(k)));
  let cand = all.map(s => ({ s, d: km(state.pos, s) })).filter(x => x.d <= 60);
  if (cand.length < 5) cand = all.map(s => ({ s, d: km(state.pos, s) })).sort((a, b) => a.d - b.d).slice(0, 15);
  let ranked = cand.map(scoreSpot).sort((a, b) => b.sc - a.sc);
  // 前幾名查開車距離後重新排名
  if (state.posReal && navigator.onLine) {
    const need = ranked.slice(0, 15).map(x => x.s).filter(s => !road.has(posKey() + "|" + s.id));
    try { if (need.length) await osrmTable(need); } catch {}
    ranked = cand.map(scoreSpot).sort((a, b) => b.sc - a.sc);
  }
  if ($("#tnBody") !== body) return;
  const top = ranked.slice(0, 3);
  if (!top.length) { body.innerHTML = `<div class="empty">${ico("van")}<div>附近找不到可車泊的地點</div></div>`; return; }
  body.innerHTML = top.map((x, i) => `
    <div class="tn t-${grp(x.s)}">
      <div class="tn-h"><span class="rank">${i + 1}</span><div><b>${esc(x.s.name)}</b><span class="tn-s">${typeTag(x.s)}${esc(x.s.county)} ${esc(x.s.town)}</span></div></div>
      <ul>${[(near0(x.d) ? "就在附近" : x.r ? `開車 ${kmText(x.r.d)}，${fmtMin(x.r.t)}` : `直線 ${kmText(x.d)}`), ...x.why].map(w => `<li class="${/不在|僅|連假/.test(w) ? "bad" : ""}">${esc(w)}</li>`).join("")}</ul>
      <div class="actions"><a class="btn pri" href="https://www.google.com/maps/dir/?api=1&destination=${x.s.lat},${x.s.lng}" target="_blank" rel="noopener">${ico("nav")}導航</a><button class="btn ghost" data-id="${esc(x.s.id)}">看詳細</button></div>
    </div>`).join("") + `<p class="dim small center" style="margin-top:12px">特約點入場前請先聯繫；設施依說明判讀，以現場為準。</p>`;
  body.querySelectorAll("[data-id]").forEach(b => b.onclick = () => openDetail(b.dataset.id));
}

/* ---------- 新增／編輯自建泊點 ---------- */
function openForm(s, latlng) {
  const v = s || { name: "", county: state.pos ? nearestCounty(state.pos) : "台北", type: "泊點", lat: latlng?.lat ?? (state.posReal ? state.pos.lat : ""), lng: latlng?.lng ?? (state.posReal ? state.pos.lng : ""), partner: false, fee: null, view: null, note: "" };
  const counties = Object.values(REGIONS).flat();
  const types = ["泊點", "澡點", "宿店/露營區"];
  openSheet(`
    ${sheetHead(s ? "編輯泊點" : "新增泊點")}
    <form class="form" id="spotForm">
      <label>名稱</label><input type="text" name="name" required value="${esc(v.name)}" placeholder="例：OO 漁港停車場">
      <div class="row">
        <div><label>縣市</label><select name="county">${counties.map(c => `<option ${c === v.county ? "selected" : ""}>${c}</option>`).join("")}</select></div>
        <div><label>類型</label><select name="type">${types.map(t => `<option ${t === v.type ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div class="row">
        <div><label>緯度</label><input type="number" step="any" name="lat" required value="${v.lat === "" ? "" : (+v.lat).toFixed(6)}"></div>
        <div><label>經度</label><input type="number" step="any" name="lng" required value="${v.lng === "" ? "" : (+v.lng).toFixed(6)}"></div>
      </div>
      <button type="button" class="btn ghost block" id="useHere">${ico("gps")}使用我目前的位置</button>
      <label>設施</label>
      <div class="checks">${FEATURES.map(f => `<label><input type="checkbox" name="${f.k}" ${v[f.k] ? "checked" : ""}>${ico(f.icon)}${f.label}</label>`).join("")}</div>
      <div class="row">
        <div><label>費用</label><select name="fee"><option value="">未註明</option><option value="0" ${v.fee === 0 ? "selected" : ""}>免費</option><option value="1" ${v.fee === 1 ? "selected" : ""}>收費</option></select></div>
        <div><label>景觀</label><select name="view"><option value="">未註明</option>${Object.entries(VIEW_LABEL).map(([k, l]) => `<option value="${k}" ${k === v.view ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      </div>
      <label class="inline"><input type="checkbox" name="partner" ${v.partner ? "checked" : ""}> 車床天地特約</label>
      <label>說明</label><textarea name="note" rows="3" placeholder="路況、收費、注意事項、附近補給…">${esc(v.note)}</textarea>
      <button class="btn pri block">儲存</button>
      <p class="dim center">自建泊點只存在此裝置，可於設定匯出備份。</p>
    </form>`);
  const f = $("#spotForm");
  $("#useHere").onclick = () => {
    if (!state.posReal) { toast("尚未取得定位"); return; }
    f.lat.value = state.pos.lat.toFixed(6); f.lng.value = state.pos.lng.toFixed(6); f.county.value = nearestCounty(state.pos);
  };
  f.onsubmit = e => {
    e.preventDefault();
    const lat = +f.lat.value, lng = +f.lng.value;
    if (!(lat > 20 && lat < 27 && lng > 117 && lng < 123)) { toast("座標不在台灣範圍內"); return; }
    const o = { id: s?.id || "m" + Date.now().toString(36), name: f.name.value.trim(), county: f.county.value, region: COUNTY_OF[f.county.value], lat, lng, type: f.type.value,
      partner: f.partner.checked, fee: f.fee.value === "" ? null : +f.fee.value, view: f.view.value || null, note: f.note.value.trim(), tel: "", addr: "" };
    FEATURES.forEach(x => o[x.k] = f[x.k].checked);
    const i = state.mine.findIndex(x => x.id === o.id);
    if (i >= 0) state.mine[i] = o; else state.mine.push(o);
    store.set("mine", state.mine); render(); openDetail(o.id); toast("已儲存");
  };
}

/* ---------- 守則與設定 ---------- */
function openTips() {
  openSheet(`
    ${sheetHead("車泊守則")}
    <div class="sec tips"><ol>
      <li><b>只停車、不露營</b>：公共停車場與服務區請勿擺桌椅、搭天幕或炊煮。</li>
      <li><b>垃圾全部帶走</b>：不在廁所洗碗、不倒廢水，廚餘禁倒馬桶。</li>
      <li><b>保持安靜</b>：22:00 後降低音量，關閉不必要的車燈。</li>
      <li><b>怠速有限度</b>：長時間怠速吹冷氣既擾民也有一氧化碳風險，建議使用駐車電源與窗網。</li>
      <li><b>注意安全</b>：避開河床、落石區與漲潮線；颱風、豪雨特報期間勿車泊。</li>
      <li><b>遵守現場告示</b>：禁止過夜或限時停車的地點，請另尋泊點。</li>
      <li><b>特約棧點</b>：入場前先聯繫並報會員編號、車號、姓名、電話，查看特約內容；無故爽約會被列管。</li>
    </ol></div>
    <div class="sec"><h4>緊急電話</h4>
      <div class="kv"><span>報案</span><a href="tel:110"><b>110</b></a></div>
      <div class="kv"><span>消防救護</span><a href="tel:119"><b>119</b></a></div>
      <div class="kv"><span>國道路況</span><a href="tel:1968"><b>1968</b></a></div>
    </div>`);
}

const THEMES = [["auto", "跟隨系統"], ["light", "淺色"], ["dark", "深色"], ["night", "夜間開車"]];
function openSettings() {
  const src = state.meta.source || {};
  const nVisit = Object.keys(state.visits).length;
  openSheet(`
    ${sheetHead("設定")}
    <button class="sec rowbtn" id="about"><span><b>關於車泊地圖</b><small>版本 ${VERSION} · 隱私與免責說明 · 更新紀錄</small></span>${ico("chev")}</button>
    <button class="sec rowbtn" id="tips"><span><b>車泊守則與緊急電話</b><small>車泊禮儀、安全注意事項</small></span>${ico("chev")}</button>
    <div class="sec"><h4>外觀</h4>
      <div class="fsseg th" role="group" aria-label="外觀">${THEMES.map(([k, l]) => `<button data-th="${k}" aria-pressed="${store.get("theme", "auto") === k}">${l}</button>`).join("")}</div>
      <p class="dim small" style="margin-top:8px">夜間開車：暖色暗底、地圖變暗、按鈕加大，晚上找點不刺眼。右上角月亮可快速切換。</p></div>
    <div class="sec"><h4>字型大小</h4>
      <div class="fsseg" role="group" aria-label="字型大小">${[["s", "小"], ["m", "中"], ["l", "大"]].map(([k, l]) => `<button data-fs="${k}" aria-pressed="${store.get("fs", "m") === k}">${l}</button>`).join("")}</div>
      <div class="fsprev"><b>蘇澳服務區</b><span>宜蘭 蘇澳鎮 · 廁所、水源、淋浴、電源 · 開車約 4 時 31 分</span></div></div>
    <div class="sec"><h4>資料來源</h4>
      <div class="kv"><span>特約地圖</span><a href="${esc(src.partnerMap)}" target="_blank" rel="noopener"><b>車床天地特約</b></a></div>
      <div class="kv"><span>總圖</span><a href="${esc(src.allMap)}" target="_blank" rel="noopener"><b>車床總圖</b></a></div>
      <div class="kv"><span>官網</span><a href="${esc(src.site)}" target="_blank" rel="noopener"><b>bedincar.tw</b></a></div>
      <div class="kv"><span>社團</span><a href="${esc(src.group)}" target="_blank" rel="noopener"><b>景點、泊點、澡點</b></a></div>
      <div class="kv"><span>資料更新</span><b>${esc(state.meta.version || "—")} · ${state.spots.length} 筆</b></div>
      <div class="kv"><span>平日／假日</span><b>政府行政機關辦公日曆</b></div>
      <p class="dim">每週自動從車床天地地圖更新。設施由說明文字自動判讀；特約內容可能已異動，入場前請向棧點確認。資料有誤請到<a href="${esc(src.group)}" target="_blank" rel="noopener">車床天地社團</a>回報。</p></div>
    <div class="sec"><h4>備份</h4>
      <p class="dim">自建泊點 ${state.mine.length} 處、收藏 ${state.favs.size} 處、足跡 ${nVisit} 處。</p>
      <div class="actions"><button class="btn ghost" id="exp">匯出備份</button><button class="btn ghost" id="imp">匯入備份</button></div></div>
    <input type="file" id="file" accept="application/json,.json" hidden>
    <p class="foot">地圖 © OpenStreetMap 貢獻者 · 天氣 Open-Meteo · 開車距離 OSRM</p>`);
  $("#about").onclick = openAbout;
  $("#tips").onclick = openTips;
  $$(".fsseg [data-fs]").forEach(b => b.onclick = () => {
    store.set("fs", b.dataset.fs); applyFs();
    $$(".fsseg [data-fs]").forEach(x => x.setAttribute("aria-pressed", x === b));
  });
  $$(".fsseg [data-th]").forEach(b => b.onclick = () => {
    store.set("theme", b.dataset.th); applyTheme();
    $$(".fsseg [data-th]").forEach(x => x.setAttribute("aria-pressed", x === b));
  });
  $("#imp").onclick = () => $("#file").click();
  $("#exp").onclick = () => {
    const blob = new Blob([JSON.stringify({ app: "carcamp", exported: new Date().toISOString(), mine: state.mine, favs: [...state.favs], visits: state.visits }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `車泊地圖備份-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#file").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (Array.isArray(j.mine)) state.mine = j.mine;
      if (Array.isArray(j.favs)) state.favs = new Set(j.favs);
      if (j.visits && typeof j.visits === "object" && !Array.isArray(j.visits)) state.visits = j.visits;
      store.set("mine", state.mine); store.set("favs", [...state.favs]); store.set("visits", state.visits);
      toast("已匯入備份"); render(); openSettings();
    } catch { toast("檔案格式錯誤"); }
  };
}
function applyFs() {
  const f = store.get("fs", "m");
  if (f === "s" || f === "l") document.documentElement.dataset.fs = f; else document.documentElement.removeAttribute("data-fs");
  if (map) setTimeout(() => { map.invalidateSize(); fitMapHeight(); }, 50);
}
function applyTheme() {
  const t = store.get("theme", "auto");
  if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t;
  const m = $('meta[name="theme-color"]'); if (m) m.content = t === "night" ? "#140e0a" : t === "dark" ? "#1a2f28" : "#1f3d34";
  $("#btnNight")?.setAttribute("aria-pressed", t === "night");
}
function toggleNight() {
  const t = store.get("theme", "auto");
  if (t === "night") store.set("theme", store.get("themePrev", "auto"));
  else { store.set("themePrev", t); store.set("theme", "night"); }
  applyTheme();
  toast(store.get("theme") === "night" ? "夜間開車模式：開" : "夜間開車模式：關");
}

function openAbout() {
  const src = state.meta.source || {};
  openSheet(`
    ${sheetHead("關於車泊地圖")}
    <div class="about-hero"><img src="icons/icon-192.png" alt="" width="64" height="64"><div><b>車泊地圖</b><span>版本 ${VERSION}（${RELEASED}）</span></div></div>
    <div class="actions first"><button class="btn ghost" id="shareApp">${ico("share")}分享給朋友</button><button class="btn ghost" id="checkUpd">${ico("gps")}檢查更新</button></div>
    <div class="sec"><h4>隱私</h4><ul class="plain">
      <li>不需註冊、沒有帳號，也不蒐集任何個人資料。</li>
      <li>你的位置只在手機上計算距離；查詢開車距離、路線與天氣時，會把座標傳給 OSRM 與 Open-Meteo 公開服務；沿路找點按「搜尋」時，輸入的地名會傳給 OpenStreetMap Nominatim。不含其他資訊。</li>
      <li>收藏、足跡、自建泊點與設定只存在這支手機的瀏覽器，清除網站資料會一併刪除，建議定期到設定「匯出備份」。</li></ul></div>
    <div class="sec"><h4>免責聲明</h4><ul class="plain">
      <li>泊點資料整理自<a href="${esc(src.partnerMap)}" target="_blank" rel="noopener">車床天地</a>公開地圖，著作權屬車床天地與原貢獻者；本 App 非車床天地官方產品。</li>
      <li>設施、收費、特約內容與是否允許過夜可能隨時異動，請以現場告示與棧點說明為準。「今晚特約適用」由名稱標示與行事曆推算，僅供參考。</li>
      <li>開車距離為路線估算，實際請以導航為準。車泊請注意安全並遵守當地規定。</li></ul></div>
    <div class="sec"><h4>更新紀錄</h4>${CHANGELOG.map(([v, d, items]) => `<div class="log"><b>${v}</b><span>${d}</span><ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul></div>`).join("")}</div>
    <p class="foot">地圖 © OpenStreetMap 貢獻者 · 天氣 Open-Meteo · 開車距離 OSRM · 地名搜尋 Nominatim<br>鄉鎮界線 內政部（taiwan-atlas） · 行事曆 ruyut/TaiwanCalendar · 地圖元件 Leaflet</p>`);
  $("#shareApp").onclick = async () => {
    const url = location.href.split(/[?#]/)[0];
    try { if (navigator.share) await navigator.share({ title: "車泊地圖", text: "全台車泊點地圖：定位附近泊點，依車床天地特約、廁所、淋浴篩選", url }); else { await navigator.clipboard.writeText(url); toast("已複製網址"); } } catch {}
  };
  $("#checkUpd").onclick = async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) { toast("目前為最新版本"); return; }
    await reg.update().catch(() => {});
    setTimeout(() => { if (!reg.waiting && !reg.installing) toast(navigator.onLine ? "目前為最新版本" : "離線中，無法檢查"); }, 1500);
  };
}

function openWelcome() {
  openSheet(`
    <div class="welcome">
      <img src="icons/icon-192.png" alt="" width="72" height="72">
      <h2>歡迎使用車泊地圖</h2>
      <p class="dim">整理車床天地特約地圖與車床總圖，共 ${state.spots.length.toLocaleString()} 個地點。</p>
      <ul class="feat">
        <li>${ico("gps")}<span><b>開啟就找附近</b>依開車距離列出身邊的泊點與澡點</span></li>
        <li>${ico("moon")}<span><b>今晚睡哪？</b>一鍵推薦 3 處，自動判斷今晚特約是否適用</span></li>
        <li>${ico("star")}<span><b>顏色分類</b>橘＝特約棧點、綠＝一般泊點、紫＝澡點</span></li>
        <li>${ico("route")}<span><b>沿路找點</b>輸入目的地，列出路線兩側的泊點</span></li>
      </ul>
      <p class="dim small">下一步會詢問位置權限，請按「允許」。位置只用來計算距離。</p>
      <button class="btn pri block" id="welcomeGo">${ico("gps")}開始使用</button>
    </div>`);
  $("#welcomeGo").onclick = () => { store.set("welcomed", VERSION); closeSheet(); locate(true); };
}

// 新版本：背景下載完成後提示，按下才切換，避免使用到一半畫面突然重整
function setupUpdates() {
  if (!("serviceWorker" in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").then(reg => {
    const prompt = w => {
      if (!navigator.serviceWorker.controller) return;
      const b = $("#updbar"); b.hidden = false;
      $("#updGo").onclick = () => { $("#updGo").disabled = true; w.postMessage("SKIP_WAITING"); };
    };
    if (reg.waiting) prompt(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed") prompt(w); });
    });
    let last = Date.now();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - last > 30 * 60000) { last = Date.now(); reg.update().catch(() => {}); }
    });
  }).catch(() => {});
}

function setupOffline() {
  const upd = () => { $("#offbar").hidden = navigator.onLine; };
  addEventListener("online", () => { upd(); roadFailKey = ""; render(); });
  addEventListener("offline", upd);
  upd();
}

// 往下捲動時頂部列縮小、出現回到頂端
function setupScroll() {
  let lastY = scrollY;
  const top = $(".top"), wrap = $("#topwrap");
  // 墊高空間＝展開時的頂部列高度（縮小時維持不變，內容就不會移動）
  const setH = () => { if (!top.classList.contains("compact")) document.documentElement.style.setProperty("--toph", wrap.offsetHeight + "px"); };
  new ResizeObserver(setH).observe(wrap); setH();
  addEventListener("scroll", () => {
    const y = scrollY, c = top.classList.contains("compact");
    // 往下捲才縮小；要明顯往上滑（60px）或回到頂端附近才展開，手指小幅晃動不會來回切換
    if (!c && y > 200 && y > lastY + 10) { top.classList.add("compact"); lastY = y; }
    else if (c && (y < 80 || y < lastY - 60)) { top.classList.remove("compact"); lastY = y; }
    else if (c ? y > lastY : y < lastY) lastY = y;
    $("#toTop").hidden = y < 900;
  }, { passive: true });
  $("#toTop").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
}

let errShown = false;
addEventListener("error", e => {
  if (errShown || !e.message) return;
  errShown = true; console.error(e.error || e.message);
  toast("發生錯誤，若畫面異常請重新開啟 App");
});

// 網址參數：主畫面捷徑與分享連結（?cat=partner&kind=park、?spot=id、?tonight、?at=緯度,經度&n=名稱）
let centerAt = null;
function applyParams() {
  const q = new URLSearchParams(location.search);
  if (["all", "partner", "general", "fav"].includes(q.get("cat"))) state.cat = q.get("cat");
  if (KINDS[q.get("kind")]) state.kind = q.get("kind");
  if (q.has("cat") || q.has("kind")) { state.region = "near"; state.town = ""; }
  const at = (q.get("at") || "").split(",").map(Number);
  if (at.length === 2 && at.every(Number.isFinite) && Math.abs(at[0]) <= 90 && Math.abs(at[1]) <= 180) {
    centerAt = { lat: at[0], lng: at[1], name: (q.get("n") || "指定地點").slice(0, 40) };
    state.region = "near"; state.town = "";
  }
  return { spot: q.get("spot"), tonight: q.has("tonight") };
}

let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2000); }

/* ---------- 初始化 ---------- */
function initControls() {
  fillRegions();
  $("#btnFilter").onclick = openFilters;
  $("#region").onchange = e => {
    if (e.target.value === "route" && (!state.route || state.region === "route")) { e.target.value = state.region; openRouteForm(); return; }
    state.region = e.target.value; state.town = ""; syncControls(); render(true);
  };
  $("#town").onchange = e => { state.town = e.target.value; syncControls(); render(true); };
  $("#radius").onchange = e => { state.radius = +e.target.value; syncControls(); render(true); };
  $("#corr").onchange = e => { state.corr = +e.target.value; syncControls(); render(true); };
  $("#seg").onclick = e => { const b = e.target.closest("button"); if (!b) return; state.cat = b.dataset.cat; syncControls(); render(true); };
  $$(".views button").forEach(b => b.onclick = () => setView(b.dataset.view));
  let qt; $("#q").oninput = e => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; state.shown = PAGE; render(true); }, 200); };
  $("#list").onclick = e => { const c = e.target.closest(".card"); if (c) openDetail(c.dataset.id); };
  $("#btnLocate").onclick = () => locate(true);
  $("#btnNight").onclick = toggleNight;
  $("#btnSettings").onclick = openSettings;
  $("#btnAdd").onclick = () => openForm(null);
  $("#btnTonight").onclick = openTonight;
  $("#scrim").onclick = closeSheet;
  $("#legend").innerHTML = Object.values(GROUPS).map(g => `<span><i style="background:${g.color}"></i>${g.label}</span>`).join("") + `<span><i class="me-dot"></i>你的位置</span>`;
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
  initCar(); setupScroll();
  syncControls();
}

let started = false;
function start() {
  if (started) return; started = true;
  const p = applyParams();
  const last = store.get("lastPos", null);
  state.pos = last ? { lat: last.lat, lng: last.lng } : { lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng };
  state.posTime = last?.t || 0;
  if (centerAt) { state.pos = { lat: centerAt.lat, lng: centerAt.lng }; state.center = centerAt.name; state.posReal = false; state.locErr = ""; state.posTime = 0; }
  const ch = favChanges();
  syncControls(); render(true);
  document.body.classList.add("ready");
  if (p.tonight) history.replaceState(null, "", location.pathname);
  if (centerAt) {
    // 網址參數先保留：第一次開啟時 Service Worker 接手會重新載入頁面，參數要還在
    $("#loc").className = "loc"; $("#locText").textContent = `${state.center} 附近`;
    $("#loc").title = `以「${state.center}」為中心，按重新定位改用你的位置`;
  }
  else if (p.spot && byId(p.spot)) { history.replaceState(null, "", location.pathname); openDetail(p.spot); locate(false); }
  else if (!store.get("welcomed", null)) openWelcome();
  else {
    locate(false);
    if (ch.length) openFavChanges(ch);
    else if (p.tonight) setTimeout(openTonight, 400);
  }
}

(async function init() {
  applyTheme(); applyFs();
  initControls();
  setupOffline();
  setupUpdates();
  $("#ver").textContent = "v" + VERSION;
  if (await loadData()) start();
  else { document.body.classList.add("ready"); showLoadError(); }
})();
