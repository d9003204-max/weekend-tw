"use strict";
/* 車泊地圖 — 開啟即定位，列出附近車泊點。
   資料：data/spots.json（由 data/build.py 從車床天地公開地圖轉出），另合併使用者自建泊點（存於本機）。 */

const VERSION = "1.2.0";
const RELEASED = "2026-12-27";
const CHANGELOG = [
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
const FILTERS = [
  { k: "toilet", label: "廁所", icon: "toilet" }, { k: "water", label: "水源", icon: "water" }, { k: "shower", label: "淋浴", icon: "shower" },
  { k: "power", label: "電源", icon: "power" }, { k: "tent", label: "可搭帳", icon: "tent" }, { k: "canopy", label: "雨棚", icon: "umb" },
  { k: "free", label: "免費", icon: "coin", test: s => s.fee === 0 },
  { k: "hd", label: "假日特約", icon: "star", test: s => s.hd },
  { k: "sea", label: "海景", icon: "wave", test: s => s.view === "sea" },
  { k: "mountain", label: "山景/湖景", icon: "mtn", test: s => s.view === "mountain" || s.view === "lake" },
  { k: "h24", label: "24H", icon: "clock" }, { k: "pet", label: "寵物", icon: "paw" },
];
const VIEW_LABEL = { sea: "海景", mountain: "山景", lake: "湖景", city: "市區" };
const PAGE = 60;

const state = {
  spots: [], pos: null, posReal: false, cat: "all", filters: new Set(store.get("filters", [])),
  kind: store.get("kind", "stay"), region: store.get("region", "near"), town: store.get("town", ""), radius: +store.get("radius", 30), view: "list", q: "", shown: PAGE,
  favs: new Set(store.get("favs", [])), mine: store.get("mine", []), meta: {},
  acc: null, posTime: 0, locErr: "", center: null,
};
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
// 直線 300 m 內視為已在現場：路線服務會先繞到最近道路，開車距離反而失真
const near0 = d => state.posReal && d != null && d < 0.3;
function nearestCounty(p) {
  let best = null, bd = 1e9;
  for (const [c, [la, ln]] of Object.entries(CENTERS)) { const d = km(p, { lat: la, lng: ln }); if (d < bd) { bd = d; best = c; } }
  return best;
}
const fmtMin = t => t < 3600 ? `約 ${Math.max(1, Math.round(t / 60))} 分` : `約 ${Math.floor(t / 3600)} 時 ${Math.round(t % 3600 / 60)} 分`;

/* 開車距離：用 OSRM 公開路線服務一次查多個目的地；失敗時維持直線距離 */
async function fetchRoad(spots) {
  const key = posKey();
  if (!spots.length || roadBusy || roadFailKey === key || !navigator.onLine) return;
  roadBusy = true;
  try {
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
  } catch { roadFailKey = key; }
  roadBusy = false;
  if (posKey() === key) render();
}
const feeText = s => s.price || (s.fee === 0 ? "免費" : s.fee === 1 ? "收費" : "費用未註明");

/* ---------- 資料 ---------- */
// 把 spots.json 的精簡欄位轉成程式用的欄位
function norm(r) {
  return {
    id: r.id, name: r.n, lat: r.la, lng: r.ln, partner: !!r.p, type: r.k, county: r.c, town: r.t || "", region: COUNTY_OF[r.c] || "",
    note: r.d || "", tel: r.tel || "", addr: r.ad || "", fee: r.fee ?? null, view: r.v || null,
    toilet: !!r.toilet, water: !!r.water, shower: !!r.shower, power: !!r.power, h24: !!r.h24, pet: !!r.pet,
    also: r.also || [], tent: !!r.tent, canopy: !!r.canopy, fridge: !!r.fridge, food: !!r.food, stay: !!r.stay, wd: !!r.wd, hd: !!r.hd,
  };
}
function allSpots() { return state.spots.concat(state.mine.map(s => ({ ...s, also: s.also || [], mine: true }))); }
const byId = id => allSpots().find(x => x.id === id);

async function loadData() {
  try {
    const j = await (await fetch("data/spots.json")).json();
    state.spots = (j.spots || []).map(norm);
    state.meta = j;
    // 資料更新後 id 可能改變：依對照表搬移收藏
    const alias = j.alias || {};
    if ([...state.favs].some(id => alias[id])) {
      state.favs = new Set([...state.favs].map(id => alias[id] || id));
      store.set("favs", [...state.favs]);
    }
    return true;
  } catch { return false; }
}
function showLoadError() {
  $("#list").innerHTML = `<div class="empty">${ico("van")}<div><b>無法載入泊點資料</b><br>請確認網路連線後再試一次。</div><button class="btn pri" id="reload">${ico("gps")}重新載入</button></div>`;
  $("#reload").onclick = async () => { $("#reload").disabled = true; if (await loadData()) start(); else showLoadError(); };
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
  if (manual && state.region !== "near") { state.region = "near"; state.town = ""; syncControls(); }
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
  state.posReal = false; state.locErr = code; state.posTime = last?.t || 0;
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

/* ---------- 篩選 ---------- */
function baseFiltered() {
  const kinds = KINDS[state.kind]?.kinds;
  let list = allSpots();
  const extra = KINDS[state.kind]?.also;
  if (kinds) list = list.filter(s => s.mine || kinds.includes(s.type) || s.also.some(k => kinds.includes(k)) || (extra && extra(s)));
  for (const k of state.filters) { const f = FILTERS.find(x => x.k === k); if (f) list = list.filter(f.test || (s => s[k])); }
  const q = state.q.trim().toLowerCase();
  if (q) list = list.filter(s => (s.name + " " + s.county + " " + s.town + " " + s.type + " " + s.addr + " " + s.note).toLowerCase().includes(q));
  return list;
}
function filtered() {
  let list = baseFiltered();
  if (state.cat === "partner") list = list.filter(s => s.partner);
  else if (state.cat === "general") list = list.filter(s => !s.partner);
  else if (state.cat === "fav") list = list.filter(s => state.favs.has(s.id));
  list = list.map(s => ({ s, d: state.pos ? km(state.pos, s) : null }));
  let fallback = false;
  if (state.region === "near") {
    if (state.radius > 0 && !state.q && state.cat !== "fav") {
      const inR = list.filter(x => x.d <= state.radius);
      if (inR.length) list = inR; else { list.sort((a, b) => a.d - b.d); list = list.slice(0, 10); fallback = true; }
    }
  } else if (REGIONS[state.region]) list = list.filter(x => x.s.region === state.region);
  else if (state.region !== "all") list = list.filter(x => x.s.county === state.region && (!state.town || x.s.town === state.town));
  list.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
  return { list, fallback };
}
function counts() {
  const base = baseFiltered();
  const inArea = state.region === "near" || state.region === "all" ? base
    : base.filter(s => REGIONS[state.region] ? s.region === state.region : s.county === state.region && (!state.town || s.town === state.town));
  $("#n-all").textContent = inArea.length;
  $("#n-partner").textContent = inArea.filter(s => s.partner).length;
  $("#n-general").textContent = inArea.filter(s => !s.partner).length;
  $("#n-fav").textContent = state.favs.size || "";
}

/* ---------- 畫面 ---------- */
const badge = s => s.partner ? `<span class="badge p">${ico("star")}特約</span>` : `<span class="badge g">一般</span>`;
function amenHTML(s) {
  const on = FEATURES.filter(f => s[f.k]);
  return on.slice(0, 5).map(f => `<span class="am on">${ico(f.icon)}${f.label}</span>`).join("")
    + (on.length > 5 ? `<span class="am">+${on.length - 5}</span>` : "")
    + (s.fee === 0 ? `<span class="am on">${ico("coin")}免費</span>` : "")
    + (!on.length && s.fee !== 0 ? `<span class="am">設施未註明</span>` : "");
}

function render(refit) {
  counts();
  const { list, fallback } = filtered();
  const near = state.region === "near";
  const catName = { all: "車泊點", partner: "車床天地特約點", general: "一般泊點", fav: "收藏" }[state.cat];
  $("#sumTitle").textContent = state.cat === "fav" ? "我的收藏" : (near ? "附近的" : (state.region === "all" ? "全台" : state.region + (state.town ? " " + state.town : ""))) + catName;
  $("#sumSub").textContent = `${list.length} 處 · ${KINDS[state.kind].label}` + (near && state.radius && !fallback && !state.q && state.cat !== "fav" ? ` · 直線 ${state.radius} km 內` : "");

  let notice = "";
  if (state.center) notice = `<div class="notice">${ico("pin")}<span><b>以「${esc(state.center)}」為中心</b><br>距離從這個地點算起，不是你目前的位置。</span><button id="retryLoc">改用我的位置</button></div>`;
  else if (state.pos && !state.posReal && state.locErr) {
    const last = store.get("lastPos", null);
    notice = `<div class="notice warn">${ico("gps")}<span><b>距離不是從你目前的位置算的</b><br>${state.locErr === "denied" ? "定位未開啟，" : ""}目前以${last ? `上次定位位置（${ago(last.t) || "時間不明"}）` : "台北車站"}計算。</span>`
      + (state.locErr === "denied" ? `<button id="locHelp">如何開啟</button>` : `<button id="retryLoc">重新定位</button>`) + `</div>`;
  } else if (state.posReal && state.acc > 1500) notice = `<div class="notice">${ico("gps")}<span>定位精準度較低（±${(state.acc / 1000).toFixed(1)} km），距離可能有誤差。請開啟「精確位置」或到戶外再試。</span><button id="retryLoc">重新定位</button></div>`;
  if (fallback) notice += `<div class="notice">${ico("pin")}<span>${state.radius} km 內沒有符合條件的地點，以下為距離最近的 ${list.length} 處。</span></div>`;
  $("#notice").innerHTML = notice;
  $("#retryLoc")?.addEventListener("click", () => locate(true));
  $("#locHelp")?.addEventListener("click", openLocHelp);

  if (!list.length) {
    $("#list").innerHTML = `<div class="empty">${ico("van")}<div>${state.cat === "fav" ? "還沒有收藏，打開泊點後點「收藏」" : "找不到符合條件的地點"}</div>${state.cat === "fav" ? "" : `<button class="btn ghost" id="clearF">清除篩選條件</button>`}</div>`;
    $("#clearF")?.addEventListener("click", () => { state.filters.clear(); state.q = ""; $("#q").value = ""; state.cat = "all"; state.kind = "stay"; syncControls(); render(true); });
  } else {
    const page = list.slice(0, state.shown);
    const useRoad = state.posReal && state.cat !== "fav";
    const key = posKey();
    if (useRoad) {
      for (const x of page) { const v = road.get(key + "|" + x.s.id); x.r = v && !v.none ? v : null; x.tried = !!v; }
      // 已取得開車距離者依開車距離排序，避免「近的排後面」
      const sortKey = x => near0(x.d) ? x.d : (x.r?.d ?? x.d * 1.35);
      if (page.some(x => x.r)) page.sort((a, b) => sortKey(a) - sortKey(b));
    }
    $("#list").innerHTML = page.map(({ s, d, r }) => `
      <button class="card${s.partner ? " is-p" : ""}" data-id="${esc(s.id)}">
        <div class="dist">${near0(d) ? `<b>${fmtKm(d)}</b><span>${kmUnit(d)}</span><i>就在附近</i>`
          : r ? `<b>${fmtKm(r.d)}</b><span>${kmUnit(r.d)}·開車</span><i>${fmtMin(r.t)}</i>`
          : d != null ? `<b>${fmtKm(d)}</b><span>${kmUnit(d)}·直線</span>${state.posReal ? "" : `<i class="warn">${state.center ? "距活動場地" : "非目前位置"}</i>`}` : `<b>—</b>`}</div>
        <div class="body">
          <h3>${esc(s.name)}${state.favs.has(s.id) ? ` <svg class="ico fav"><use href="#i-star"/></svg>` : ""}</h3>
          <div class="meta">${badge(s)}<span class="badge u">${esc(KIND_LABEL[s.type] || s.type)}</span>${s.mine ? `<span class="badge u">我新增</span>` : ""}<span>${esc(s.county)}${s.town ? " " + esc(s.town) : ""}${s.view ? " · " + VIEW_LABEL[s.view] : ""}</span></div>
          <div class="amen">${amenHTML(s)}</div>
        </div>
      </button>`).join("")
      + (list.length > state.shown ? `<button class="btn ghost more" id="more">顯示更多（還有 ${list.length - state.shown} 處）</button>` : "");
    $("#more")?.addEventListener("click", () => { state.shown += PAGE; render(); });
    if (useRoad) fetchRoad(page.filter(x => !x.tried).map(x => x.s));
  }
  const src = state.meta.source || {};
  $("#foot").innerHTML = `資料整理自 <a href="${esc(src.partnerMap)}" target="_blank" rel="noopener">車床天地特約地圖</a>、<a href="${esc(src.allMap)}" target="_blank" rel="noopener">車床總圖</a> · 版本 ${esc(state.meta.version || "")}<br>${esc(state.meta.note || "")}`;
  if (state.view === "map") drawMarkers(list, refit);
}

function syncControls() {
  document.querySelectorAll("#seg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cat === state.cat));
  document.querySelectorAll("#chips .chip").forEach(b => b.setAttribute("aria-pressed", state.filters.has(b.dataset.k)));
  document.querySelectorAll(".views button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === state.view));
  $("#region").value = state.region; $("#radius").value = state.radius; $("#kind").value = state.kind;
  $("#radius").hidden = state.region !== "near";
  fillTowns();
  state.shown = PAGE;
  store.set("filters", [...state.filters]); store.set("region", state.region); store.set("radius", state.radius); store.set("kind", state.kind); store.set("town", state.town);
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

/* ---------- 地圖（canvas 繪製，數千點也順） ---------- */
let map, layer, meMarker;
function ensureMap() {
  if (map) return true;
  if (!window.L) return false;
  map = L.map("map", { preferCanvas: true }).setView([23.7, 121], 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on("contextmenu", e => openForm(null, e.latlng));
  return true;
}
function drawMarkers(list, refit) {
  if (!ensureMap()) { $("#map").innerHTML = `<div class="empty">地圖載入失敗，請檢查網路</div>`; return; }
  layer.clearLayers();
  const renderer = L.canvas({ padding: .5 });
  for (const { s } of list) {
    L.circleMarker([s.lat, s.lng], { renderer, radius: s.partner ? 7 : 5.5, weight: 2, color: "#fff", fillColor: s.partner ? "#e08a2c" : "#2f7d6d", fillOpacity: .95 })
      .bindTooltip(s.name, { direction: "top", offset: [0, -6] }).on("click", () => openDetail(s.id)).addTo(layer);
  }
  if (meMarker) meMarker.remove();
  if (state.pos) meMarker = L.marker([state.pos.lat, state.pos.lng], { icon: L.divIcon({ className: "", html: `<div class="me"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000, interactive: false }).addTo(map);
  map._list = list;
  if (refit) fitMap();
}
function fitMap() {
  if (!map) return;
  const list = map._list || [];
  if (state.region === "near" && state.pos) {
    const pts = list.slice(0, 40).map(({ s }) => [s.lat, s.lng]).concat([[state.pos.lat, state.pos.lng]]);
    pts.length > 1 ? map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 }) : map.setView(pts[0], 11);
  } else if (list.length) map.fitBounds(list.map(({ s }) => [s.lat, s.lng]), { padding: [30, 30], maxZoom: 13 });
}
function setView(v) {
  state.view = v;
  document.querySelectorAll(".views button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === v));
  $("#list").hidden = v !== "list"; $("#mapWrap").hidden = v !== "map";
  if (v === "map") { render(false); setTimeout(() => { map?.invalidateSize(); fitMap(); }, 60); }
}

/* ---------- 抽屜 ---------- */
let lastFocus;
function openSheet(html) {
  lastFocus = document.activeElement;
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
function closeSheet() { $("#scrim").classList.remove("on"); $("#sheet").classList.remove("on"); lastFocus?.focus?.(); }
const sheetHead = t => `<div class="sh-head"><h2>${t}</h2><button class="iconbtn close" data-close aria-label="關閉">${ico("x")}</button></div>`;

const WX = { 0: "晴", 1: "晴時多雲", 2: "多雲", 3: "陰", 45: "霧", 48: "霧", 51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 61: "小雨", 63: "中雨", 65: "大雨", 80: "陣雨", 81: "陣雨", 82: "強陣雨", 95: "雷雨", 96: "雷雨", 99: "雷雨" };
async function loadWeather(s) {
  const el = $("#wx"); if (!el) return;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lng}&current=temperature_2m,weather_code,wind_speed_10m&daily=sunset,sunrise,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTaipei&forecast_days=2`;
    const j = await (await fetch(u)).json();
    if ($("#wx") !== el) return;
    const t = d => d.slice(11, 16);
    el.innerHTML = `
      <div><b>${Math.round(j.current.temperature_2m)}°</b><span>${WX[j.current.weather_code] ?? "—"} · 風 ${Math.round(j.current.wind_speed_10m)} km/h</span></div>
      <div><b>${Math.round(j.daily.temperature_2m_min[1])}°</b><span>明晨低溫 · 降雨 ${j.daily.precipitation_probability_max[0] ?? "—"}%</span></div>
      <div><b>${t(j.daily.sunset[0])}</b><span>日落 · 日出 ${t(j.daily.sunrise[1])}</span></div>`;
  } catch { el.innerHTML = `<div class="dim">目前無法取得天氣資訊</div>`; }
}

function openDetail(id) {
  const s = byId(id); if (!s) return;
  const d = state.pos ? km(state.pos, s) : null;
  const fav = state.favs.has(s.id);
  const dest = `${s.lat},${s.lng}`;
  const gmap = `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
  const amap = `https://maps.apple.com/?daddr=${dest}&q=${encodeURIComponent(s.name)}`;
  const extras = EXTRAS.filter(x => s[x.k]).map(x => x.label);
  openSheet(`
    ${sheetHead(esc(s.name))}
    <div class="sh-sub">${badge(s)}<span class="badge u">${esc(KIND_LABEL[s.type] || s.type)}</span>${s.also.filter(k => KIND_LABEL[k] !== KIND_LABEL[s.type]).map(k => `<span class="badge u">${esc(KIND_LABEL[k] || k)}</span>`).join("")}${s.mine ? `<span class="badge u">我新增</span>` : ""}
      <span>${esc(s.county)}${s.town ? " " + esc(s.town) : ""}</span></div>
    ${d != null ? `<div class="distrow"><div><span>直線距離</span><b>${fmtKm(d)} ${kmUnit(d)}</b></div><div id="roadInfo"><span>開車</span><b>${state.posReal ? "計算中…" : "—"}</b></div></div>
      ${state.posReal ? "" : `<p class="dim warn-t">距離以${state.center ? `「${esc(state.center)}」` : store.get("lastPos", null) ? "上次定位位置" : "台北車站"}計算，非你目前的位置。</p>`}` : ""}
    ${s.partner && (s.wd || s.hd) ? `<div class="pdays">${ico("star")}<span>${[s.wd && "平日特約", s.hd && "假日特約"].filter(Boolean).join("．")}　入場前請先聯繫並報會員編號</span></div>` : ""}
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
    ${s.note ? `<div class="sec"><h4>${s.partner ? "特約內容" : "車友說明"}</h4><div class="desc">${linkify(s.note)}</div></div>` : ""}
    <div class="sec"><h4>今晚天氣</h4><div class="wx" id="wx"><div class="dim">載入中…</div></div></div>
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
  loadWeather(s);
  if (state.posReal) loadRoute(s);
}
async function loadRoute(s) {
  const el = $("#roadInfo"); if (!el) return;
  const cached = road.get(posKey() + "|" + s.id);
  const show = v => { if ($("#roadInfo") === el) el.innerHTML = v && v.d != null ? `<span>開車（路線估算）</span><b>${fmtKm(v.d)} ${kmUnit(v.d)} · ${fmtMin(v.t)}</b>` : `<span>開車</span><b>無法估算</b>`; };
  if (cached) return show(cached.none ? null : cached);
  try {
    const u = `https://router.project-osrm.org/route/v1/driving/${state.pos.lng.toFixed(5)},${state.pos.lat.toFixed(5)};${s.lng.toFixed(5)},${s.lat.toFixed(5)}?overview=false`;
    const j = await (await fetch(u)).json();
    if (j.code !== "Ok") throw 0;
    const v = { d: j.routes[0].distance / 1000, t: j.routes[0].duration };
    road.set(posKey() + "|" + s.id, v); show(v);
  } catch { show(null); }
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

function openSettings() {
  const src = state.meta.source || {};
  openSheet(`
    ${sheetHead("設定")}
    <button class="sec rowbtn" id="about"><span><b>關於車泊地圖</b><small>版本 ${VERSION} · 隱私與免責說明 · 更新紀錄</small></span>${ico("chev")}</button>
    <div class="sec"><h4>字型大小</h4>
      <div class="fsseg" role="group" aria-label="字型大小">${[["s", "小"], ["m", "中"], ["l", "大"]].map(([k, l]) => `<button data-fs="${k}" aria-pressed="${store.get("fs", "m") === k}">${l}</button>`).join("")}</div>
      <div class="fsprev"><b>蘇澳服務區</b><span>宜蘭 蘇澳鎮 · 廁所、水源、淋浴、電源 · 開車約 4 時 31 分</span></div></div>
    <div class="sec"><h4>外觀</h4>
      <select class="sel block" id="theme"><option value="auto">跟隨系統</option><option value="light">淺色</option><option value="dark">深色</option></select></div>
    <div class="sec"><h4>資料來源</h4>
      <div class="kv"><span>特約地圖</span><a href="${esc(src.partnerMap)}" target="_blank" rel="noopener"><b>車床天地特約</b></a></div>
      <div class="kv"><span>總圖</span><a href="${esc(src.allMap)}" target="_blank" rel="noopener"><b>車床總圖</b></a></div>
      <div class="kv"><span>官網</span><a href="${esc(src.site)}" target="_blank" rel="noopener"><b>bedincar.tw</b></a></div>
      <div class="kv"><span>社團</span><a href="${esc(src.group)}" target="_blank" rel="noopener"><b>景點、泊點、澡點</b></a></div>
      <div class="kv"><span>資料更新</span><b>${esc(state.meta.version || "—")} · ${state.spots.length} 筆</b></div>
      <p class="dim">每週自動從車床天地地圖更新。設施由說明文字自動判讀；特約內容可能已異動，入場前請向棧點確認。資料有誤請到<a href="${esc(src.group)}" target="_blank" rel="noopener">車床天地社團</a>回報。</p></div>
    <div class="sec"><h4>備份</h4>
      <p class="dim">自建泊點 ${state.mine.length} 處、收藏 ${state.favs.size} 處。</p>
      <div class="actions"><button class="btn ghost" id="exp">匯出備份</button><button class="btn ghost" id="imp">匯入備份</button></div></div>
    <input type="file" id="file" accept="application/json,.json" hidden>
    <p class="foot">地圖 © OpenStreetMap 貢獻者 · 天氣 Open-Meteo · 開車距離 OSRM</p>`);
  $("#about").onclick = openAbout;
  document.querySelectorAll(".fsseg button").forEach(b => b.onclick = () => {
    store.set("fs", b.dataset.fs); applyFs();
    document.querySelectorAll(".fsseg button").forEach(x => x.setAttribute("aria-pressed", x === b));
  });
  $("#theme").value = store.get("theme", "auto");
  $("#theme").onchange = e => { store.set("theme", e.target.value); applyTheme(); };
  $("#imp").onclick = () => $("#file").click();
  $("#exp").onclick = () => {
    const blob = new Blob([JSON.stringify({ app: "carcamp", exported: new Date().toISOString(), mine: state.mine, favs: [...state.favs] }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `車泊地圖備份-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#file").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (Array.isArray(j.mine)) state.mine = j.mine;
      if (Array.isArray(j.favs)) state.favs = new Set(j.favs);
      store.set("mine", state.mine); store.set("favs", [...state.favs]);
      toast("已匯入備份"); render(); openSettings();
    } catch { toast("檔案格式錯誤"); }
  };
}
function applyFs() {
  const f = store.get("fs", "m");
  if (f === "s" || f === "l") document.documentElement.dataset.fs = f; else document.documentElement.removeAttribute("data-fs");
  if (map) setTimeout(() => map.invalidateSize(), 50);
}
function applyTheme() {
  const t = store.get("theme", "auto");
  if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t;
}

function openAbout() {
  const src = state.meta.source || {};
  openSheet(`
    ${sheetHead("關於車泊地圖")}
    <div class="about-hero"><img src="icons/icon-192.png" alt="" width="64" height="64"><div><b>車泊地圖</b><span>版本 ${VERSION}（${RELEASED}）</span></div></div>
    <div class="actions first"><button class="btn ghost" id="shareApp">${ico("share")}分享給朋友</button><button class="btn ghost" id="checkUpd">${ico("gps")}檢查更新</button></div>
    <div class="sec"><h4>隱私</h4><ul class="plain">
      <li>不需註冊、沒有帳號，也不蒐集任何個人資料。</li>
      <li>你的位置只在手機上計算距離；查詢開車距離與天氣時，會把座標傳給 OSRM 與 Open-Meteo 公開服務，不含其他資訊。</li>
      <li>收藏、自建泊點與設定只存在這支手機的瀏覽器，清除網站資料會一併刪除，建議定期到設定「匯出備份」。</li></ul></div>
    <div class="sec"><h4>免責聲明</h4><ul class="plain">
      <li>泊點資料整理自<a href="${esc(src.partnerMap)}" target="_blank" rel="noopener">車床天地</a>公開地圖，著作權屬車床天地與原貢獻者；本 App 非車床天地官方產品。</li>
      <li>設施、收費、特約內容與是否允許過夜可能隨時異動，請以現場告示與棧點說明為準。</li>
      <li>開車距離為路線估算，實際請以導航為準。車泊請注意安全並遵守當地規定。</li></ul></div>
    <div class="sec"><h4>更新紀錄</h4>${CHANGELOG.map(([v, d, items]) => `<div class="log"><b>${v}</b><span>${d}</span><ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul></div>`).join("")}</div>
    <p class="foot">地圖 © OpenStreetMap 貢獻者 · 天氣 Open-Meteo · 開車距離 OSRM<br>鄉鎮界線 內政部（taiwan-atlas） · 地圖元件 Leaflet</p>`);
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
        <li>${ico("star")}<span><b>特約一眼看出</b>橘色為車床天地特約，附特約內容與電話</span></li>
        <li>${ico("toilet")}<span><b>設施篩選</b>廁所、水源、淋浴、電源、搭帳、雨棚</span></li>
        <li>${ico("map")}<span><b>到鄉鎮的地區分類</b>也能用地圖瀏覽、收藏、自建泊點</span></li>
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

let errShown = false;
addEventListener("error", e => {
  if (errShown || !e.message) return;
  errShown = true; console.error(e.error || e.message);
  toast("發生錯誤，若畫面異常請重新開啟 App");
});

// 網址參數：主畫面捷徑與分享連結（?cat=partner&kind=park、?spot=id）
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
  return q.get("spot");
}

let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2000); }

/* ---------- 初始化 ---------- */
function initControls() {
  $("#chips").innerHTML = FILTERS.map(f => `<button class="chip" data-k="${f.k}" aria-pressed="false">${ico(f.icon)}${f.label}</button>`).join("");
  $("#chips").onclick = e => { const b = e.target.closest(".chip"); if (!b) return; const k = b.dataset.k; state.filters.has(k) ? state.filters.delete(k) : state.filters.add(k); syncControls(); render(true); };
  $("#kind").innerHTML = Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
  $("#kind").onchange = e => { state.kind = e.target.value; syncControls(); render(true); };
  $("#region").innerHTML = `<option value="near">我附近</option><option value="all">全台</option>` +
    Object.entries(REGIONS).map(([r, cs]) => `<optgroup label="${r}"><option value="${r}">${r}全部</option>${cs.map(c => `<option value="${c}">${c}</option>`).join("")}</optgroup>`).join("");
  $("#region").onchange = e => { state.region = e.target.value; state.town = ""; syncControls(); render(true); };
  $("#town").onchange = e => { state.town = e.target.value; syncControls(); render(true); };
  $("#radius").onchange = e => { state.radius = +e.target.value; syncControls(); render(true); };
  $("#seg").onclick = e => { const b = e.target.closest("button"); if (!b) return; state.cat = b.dataset.cat; syncControls(); render(true); };
  document.querySelectorAll(".views button").forEach(b => b.onclick = () => setView(b.dataset.view));
  let qt; $("#q").oninput = e => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; state.shown = PAGE; render(true); }, 200); };
  $("#list").onclick = e => { const c = e.target.closest(".card"); if (c) openDetail(c.dataset.id); };
  $("#btnLocate").onclick = () => locate(true);
  $("#btnTips").onclick = openTips;
  $("#btnSettings").onclick = openSettings;
  $("#btnAdd").onclick = () => openForm(null);
  $("#scrim").onclick = closeSheet;
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
  syncControls();
}

let started = false;
function start() {
  if (started) return; started = true;
  const spotId = applyParams();
  const last = store.get("lastPos", null);
  state.pos = last ? { lat: last.lat, lng: last.lng } : { lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng };
  state.posTime = last?.t || 0;
  if (centerAt) { state.pos = { lat: centerAt.lat, lng: centerAt.lng }; state.center = centerAt.name; state.posReal = false; state.locErr = ""; state.posTime = 0; }
  syncControls(); render(true);
  document.body.classList.add("ready");
  if (centerAt) {
    // 網址參數先保留：第一次開啟時 Service Worker 接手會重新載入頁面，參數要還在
    $("#loc").className = "loc"; $("#locText").textContent = `${state.center} 附近`;
    $("#loc").title = `以「${state.center}」為中心，按重新定位改用你的位置`;
  }
  else if (spotId && byId(spotId)) { history.replaceState(null, "", location.pathname); openDetail(spotId); locate(false); }
  else if (!store.get("welcomed", null)) openWelcome();
  else locate(false);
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
