"use strict";
/* 車泊地圖 — 開啟即定位，列出附近車泊點；資料來自 data/spots.json，另合併使用者自建泊點與特約標記（存於本機）。 */

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ico = (id, cls = "ico") => `<svg class="${cls}"><use href="#i-${id}"/></svg>`;

/* ---------- 本機儲存（失敗時退回記憶體） ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem("cc_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("cc_" + k, JSON.stringify(v)); } catch {} },
};

const REGIONS = { 北部: ["基隆", "台北", "新北", "桃園", "新竹", "宜蘭"], 中部: ["苗栗", "台中", "彰化", "南投", "雲林"], 南部: ["嘉義", "台南", "高雄", "屏東"], 東部: ["花蓮", "台東"], 離島: ["澎湖", "金門", "馬祖"] };
const COUNTY_OF = Object.fromEntries(Object.entries(REGIONS).flatMap(([r, cs]) => cs.map(c => [c, r])));
// 縣市概略中心點，用於顯示「你在 OO 附近」
const CENTERS = { 基隆: [25.13, 121.74], 台北: [25.05, 121.55], 新北: [25.01, 121.46], 桃園: [24.95, 121.23], 新竹: [24.8, 121.0], 宜蘭: [24.7, 121.74], 苗栗: [24.52, 120.82], 台中: [24.15, 120.67], 彰化: [24.0, 120.5], 南投: [23.9, 120.9], 雲林: [23.7, 120.43], 嘉義: [23.45, 120.4], 台南: [23.0, 120.22], 高雄: [22.65, 120.35], 屏東: [22.55, 120.55], 花蓮: [23.85, 121.5], 台東: [22.85, 121.1], 澎湖: [23.57, 119.6], 金門: [24.44, 118.35], 馬祖: [26.16, 119.95] };
const DEFAULT_POS = { lat: 25.0478, lng: 121.5170, label: "台北車站（預設）" };

const FEATURES = [
  { k: "toilet", label: "廁所", icon: "toilet" },
  { k: "water", label: "水源", icon: "water" },
  { k: "shower", label: "淋浴", icon: "shower" },
  { k: "power", label: "電源", icon: "power" },
  { k: "h24", label: "24H", icon: "clock" },
  { k: "pet", label: "寵物", icon: "paw" },
];
const FILTERS = [
  ...FEATURES,
  { k: "free", label: "免費", icon: "coin", test: s => !s.fee },
  { k: "sea", label: "海景", icon: "wave", test: s => s.view === "sea" },
  { k: "mountain", label: "山景/湖景", icon: "mtn", test: s => s.view === "mountain" || s.view === "lake" },
];
const VIEW_LABEL = { sea: "海景", mountain: "山景", lake: "湖景", city: "市區" };

const state = {
  spots: [], pos: null, posReal: false, cat: "all", filters: new Set(store.get("filters", [])),
  region: store.get("region", "near"), radius: +store.get("radius", 50), view: "list", q: "",
  favs: new Set(store.get("favs", [])), partnerMarks: store.get("partnerMarks", {}), mine: store.get("mine", []),
  dataNote: "", dataVersion: "",
};

/* ---------- 距離 ---------- */
function km(a, b) {
  const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtKm = d => d < 1 ? `${Math.round(d * 1000)}` : d < 10 ? d.toFixed(1) : Math.round(d) + "";
const kmUnit = d => d < 1 ? "公尺" : "公里";
function nearestCounty(p) {
  let best = null, bd = 1e9;
  for (const [c, [la, ln]] of Object.entries(CENTERS)) { const d = km(p, { lat: la, lng: ln }); if (d < bd) { bd = d; best = c; } }
  return best;
}

/* ---------- 資料 ---------- */
const isPartner = s => s.id in state.partnerMarks ? state.partnerMarks[s.id] : !!s.partner;
function allSpots() {
  return [...state.spots, ...state.mine.map(s => ({ ...s, mine: true }))].map(s => ({ ...s, isPartner: isPartner(s) }));
}

async function loadData() {
  try {
    const r = await fetch("data/spots.json", { cache: "no-cache" });
    const j = await r.json();
    state.spots = j.spots || [];
    state.dataNote = j.note || ""; state.dataVersion = j.version || "";
  } catch (e) {
    state.spots = [];
    toast("無法載入泊點資料，請檢查網路");
  }
}

/* ---------- 定位 ---------- */
function locate(manual) {
  const el = $("#loc");
  el.className = "loc wait"; $("#locText").textContent = "定位中…";
  if (!("geolocation" in navigator)) return locFail("此裝置不支援定位");
  navigator.geolocation.getCurrentPosition(p => {
    state.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    state.posReal = true;
    store.set("lastPos", state.pos);
    const c = nearestCounty(state.pos);
    el.className = "loc"; $("#locText").textContent = `你在 ${c} 附近 · 精準度 ±${Math.round(p.coords.accuracy)} m`;
    if (manual && state.region !== "near") { state.region = "near"; $("#region").value = "near"; }
    render(); if (state.view === "map") fitMap();
    if (manual) toast("已更新位置");
  }, err => {
    locFail(err.code === 1 ? "未允許定位" : "定位逾時");
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}
function locFail(msg) {
  const last = store.get("lastPos", null);
  state.pos = last || { lat: DEFAULT_POS.lat, lng: DEFAULT_POS.lng };
  state.posReal = false;
  $("#loc").className = "loc err";
  $("#locText").textContent = `${msg} · 以${last ? "上次位置" : DEFAULT_POS.label}計算距離`;
  render();
}

/* ---------- 篩選與排序 ---------- */
function filtered() {
  const q = state.q.trim().toLowerCase();
  let list = allSpots().map(s => ({ ...s, d: state.pos ? km(state.pos, s) : null }));
  if (state.cat === "partner") list = list.filter(s => s.isPartner);
  else if (state.cat === "general") list = list.filter(s => !s.isPartner);
  else if (state.cat === "fav") list = list.filter(s => state.favs.has(s.id));
  for (const k of state.filters) {
    const f = FILTERS.find(x => x.k === k);
    if (f) list = list.filter(f.test || (s => s[k]));
  }
  if (q) list = list.filter(s => [s.name, s.county, s.region, s.type, s.note, VIEW_LABEL[s.view]].join(" ").toLowerCase().includes(q));
  let fallback = false;
  if (state.region === "near") {
    list.sort((a, b) => a.d - b.d);
    if (state.radius > 0 && !q && state.cat !== "fav") {
      const inR = list.filter(s => s.d <= state.radius);
      if (inR.length) list = inR; else { list = list.slice(0, 10); fallback = true; }
    }
  } else {
    if (REGIONS[state.region]) list = list.filter(s => s.region === state.region);
    else if (state.region !== "all") list = list.filter(s => s.county === state.region);
    list.sort((a, b) => (a.d ?? 0) - (b.d ?? 0));
  }
  return { list, fallback };
}

function counts() {
  const base = allSpots();
  $("#n-all").textContent = base.length;
  $("#n-partner").textContent = base.filter(s => s.isPartner).length;
  $("#n-general").textContent = base.filter(s => !s.isPartner).length;
  $("#n-fav").textContent = state.favs.size || "";
}

/* ---------- 畫面 ---------- */
function amenHTML(s) {
  return FEATURES.filter(f => s[f.k]).map(f => `<span class="am on">${ico(f.icon)}${f.label}</span>`).join("")
    + `<span class="am">${s.fee ? "收費" : "免費"}</span>`;
}
function catBadge(s) {
  return s.isPartner ? `<span class="badge p">${ico("star", "ico")}特約</span>` : `<span class="badge g">一般</span>`;
}

function render() {
  counts();
  const { list, fallback } = filtered();
  const near = state.region === "near";
  const catName = { all: "車泊點", partner: "車床天地特約點", general: "一般車泊點", fav: "收藏的泊點" }[state.cat];
  $("#sumTitle").textContent = near ? (state.cat === "fav" ? catName : `附近的${catName}`) : `${state.region === "all" ? "全台" : state.region}${catName}`;
  $("#sumSub").textContent = `${list.length} 處` + (near && state.radius && !fallback && !state.q && state.cat !== "fav" ? ` · ${state.radius} km 內` : "") + (near ? " · 依距離排序" : "");

  let notice = "";
  if (fallback) notice = `<div class="notice">${ico("pin")}<span>${state.radius} km 內沒有符合條件的泊點，以下為距離最近的 ${list.length} 處。</span></div>`;
  else if (state.pos && !state.posReal) notice = `<div class="notice">${ico("gps")}<span>尚未取得你的位置，距離以預設點計算。</span><button id="retryLoc">重新定位</button></div>`;
  if (state.cat === "partner" && !list.length) notice = `<div class="notice">${ico("star")}<span>目前沒有特約點資料。打開任一泊點，可在詳細頁開啟「車床天地特約」標記；或至設定匯入特約清單。</span></div>`;
  $("#notice").innerHTML = notice;
  $("#retryLoc")?.addEventListener("click", () => locate(true));

  if (!list.length) {
    $("#list").innerHTML = `<div class="empty">${ico("van")}<div>找不到符合條件的泊點</div><button class="btn ghost" id="clearF">清除篩選條件</button></div>`;
    $("#clearF").onclick = () => { state.filters.clear(); state.q = ""; $("#q").value = ""; state.cat = "all"; syncControls(); render(); };
  } else {
    $("#list").innerHTML = list.map(s => `
      <button class="card" data-id="${esc(s.id)}">
        <div class="dist">${s.d != null ? `<b>${fmtKm(s.d)}</b><span>${kmUnit(s.d)}</span>` : `<b>—</b>`}</div>
        <div class="body">
          <h3>${esc(s.name)} ${state.favs.has(s.id) ? `<svg class="ico fav" style="width:15px;height:15px;fill:currentColor"><use href="#i-star"/></svg>` : ""}</h3>
          <div class="meta">${catBadge(s)}${s.mine ? `<span class="badge u">我新增</span>` : ""}<span>${esc(s.county)} · ${esc(s.type)}${s.view ? " · " + VIEW_LABEL[s.view] : ""}</span></div>
          <div class="amen">${amenHTML(s)}</div>
        </div>
      </button>`).join("");
  }
  $("#foot").innerHTML = `資料版本 ${esc(state.dataVersion)} · 共 ${allSpots().length} 處泊點<br>${esc(state.dataNote)}`;
  if (state.view === "map") drawMarkers(list);
}

function syncControls() {
  document.querySelectorAll("#seg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.cat === state.cat));
  document.querySelectorAll("#chips .chip").forEach(b => b.setAttribute("aria-pressed", state.filters.has(b.dataset.k)));
  document.querySelectorAll(".views button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === state.view));
  $("#region").value = state.region; $("#radius").value = state.radius;
  $("#radius").disabled = state.region !== "near";
  store.set("filters", [...state.filters]); store.set("region", state.region); store.set("radius", state.radius);
}

/* ---------- 地圖 ---------- */
let map, layer, meMarker;
function ensureMap() {
  if (map || !window.L) return !!map;
  map = L.map("map", { zoomControl: true, attributionControl: true }).setView([23.7, 121], 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on("contextmenu", e => openForm(null, e.latlng));
  return true;
}
function drawMarkers(list) {
  if (!ensureMap()) { $("#map").innerHTML = `<div class="empty">地圖載入失敗，請檢查網路</div>`; return; }
  layer.clearLayers();
  for (const s of list) {
    const color = s.isPartner ? "#e08a2c" : "#2f7d6d";
    const icon = L.divIcon({ className: "", html: `<div class="pin" style="background:${color}"><i>${s.isPartner ? "★" : "P"}</i></div>`, iconSize: [26, 26], iconAnchor: [13, 26] });
    L.marker([s.lat, s.lng], { icon, title: s.name }).addTo(layer).on("click", () => openDetail(s.id));
  }
  if (state.pos) {
    if (meMarker) meMarker.remove();
    meMarker = L.marker([state.pos.lat, state.pos.lng], { icon: L.divIcon({ className: "", html: `<div class="me"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000 }).addTo(map);
  }
  map._lastList = list;
}
function fitMap() {
  if (!map) return;
  const list = map._lastList || [];
  const pts = list.map(s => [s.lat, s.lng]);
  if (state.pos && state.region === "near") pts.push([state.pos.lat, state.pos.lng]);
  if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30], maxZoom: 13 });
  else if (pts.length === 1) map.setView(pts[0], 12);
}
function setView(v) {
  state.view = v; syncControls();
  $("#list").hidden = v !== "list"; $("#mapWrap").hidden = v !== "map";
  if (v === "map") { render(); setTimeout(() => { map?.invalidateSize(); fitMap(); }, 50); }
}

/* ---------- 底部抽屜 ---------- */
function openSheet(html) {
  $("#sheetBody").innerHTML = html;
  $("#scrim").classList.add("on"); $("#sheet").classList.add("on"); $("#sheet").scrollTop = 0;
}
function closeSheet() { $("#scrim").classList.remove("on"); $("#sheet").classList.remove("on"); }

const WX = { 0: "晴", 1: "晴時多雲", 2: "多雲", 3: "陰", 45: "霧", 48: "霧", 51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 61: "小雨", 63: "中雨", 65: "大雨", 80: "陣雨", 81: "陣雨", 82: "強陣雨", 95: "雷雨", 96: "雷雨", 99: "雷雨" };
async function loadWeather(s) {
  const el = $("#wx"); if (!el) return;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lng}&current=temperature_2m,weather_code,wind_speed_10m&daily=sunset,sunrise,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTaipei&forecast_days=2`;
    const j = await (await fetch(u)).json();
    const t = d => d.slice(11, 16);
    el.innerHTML = `
      <div><b>${Math.round(j.current.temperature_2m)}°</b><span>${WX[j.current.weather_code] ?? "—"} · 風 ${Math.round(j.current.wind_speed_10m)} km/h</span></div>
      <div><b>${Math.round(j.daily.temperature_2m_min[1])}°</b><span>明晨低溫 · 降雨 ${j.daily.precipitation_probability_max[0] ?? "—"}%</span></div>
      <div><b>${t(j.daily.sunset[0])}</b><span>日落 · 日出 ${t(j.daily.sunrise[1])}</span></div>`;
  } catch { el.innerHTML = `<div style="grid-column:1/-1;color:var(--muted);font-size:13px">目前無法取得天氣資訊</div>`; }
}

function openDetail(id) {
  const s = allSpots().find(x => x.id === id); if (!s) return;
  const d = state.pos ? km(state.pos, s) : null;
  const fav = state.favs.has(s.id);
  const dest = `${s.lat},${s.lng}`;
  const gmap = s.mine ? `https://www.google.com/maps/dir/?api=1&destination=${dest}` : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(s.name + " " + s.county)}`;
  const amap = `https://maps.apple.com/?daddr=${dest}&q=${encodeURIComponent(s.name)}`;
  openSheet(`
    <div class="sh-head"><h2>${esc(s.name)}</h2><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sh-sub">${catBadge(s)}${s.mine ? `<span class="badge u">我新增</span>` : ""}<span>${esc(s.region)} · ${esc(s.county)} · ${esc(s.type)}</span>${d != null ? `<span>· 距離 ${fmtKm(d)} ${kmUnit(d)}${state.posReal ? "" : "（以預設點計）"}</span>` : ""}</div>
    <div class="actions" style="margin-top:0">
      <a class="btn pri wide" href="${gmap}" target="_blank" rel="noopener" style="text-decoration:none">${ico("nav")}Google 地圖導航</a>
      <a class="btn ghost" href="${amap}" target="_blank" rel="noopener" style="text-decoration:none">Apple 地圖</a>
      <button class="btn ghost" data-fav>${ico("star")}${fav ? "取消收藏" : "收藏"}</button>
    </div>
    <div class="sec"><h4>設施</h4><div class="grid">
      ${FEATURES.map(f => `<div class="cell ${s[f.k] ? "on" : "off"}">${ico(f.icon)}${f.label}</div>`).join("")}
      <div class="cell ${s.fee ? "" : "on"}">${ico("coin")}${s.fee ? "收費" : "免費"}</div>
      <div class="cell on">${ico(s.view === "sea" ? "wave" : "mtn")}${VIEW_LABEL[s.view] || "—"}</div>
    </div></div>
    ${s.note ? `<div class="sec"><h4>泊點說明</h4><div style="font-size:14.5px">${esc(s.note)}</div></div>` : ""}
    <div class="sec"><h4>今晚天氣（Open-Meteo）</h4><div class="wx" id="wx"><div style="grid-column:1/-1;color:var(--muted);font-size:13px">載入中…</div></div></div>
    <div class="sec">
      <div class="toggle"><span><b>車床天地特約</b><br><small style="color:var(--muted)">依官方公告手動標記，僅存在此裝置</small></span><input type="checkbox" class="sw" data-partner ${s.isPartner ? "checked" : ""} aria-label="標記為車床天地特約"></div>
    </div>
    <div class="sec"><h4>資訊</h4>
      <div class="kv"><span>收費</span><b>${esc(s.price || (s.fee ? "收費" : "免費"))}</b></div>
      <div class="kv"><span>座標</span><b style="font-family:var(--f-mono);font-size:13px">${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}</b></div>
      <div class="kv"><span>最後更新</span><b>${esc(s.updated || "—")}</b></div>
    </div>
    <div class="actions">
      <button class="btn ghost" data-share>${ico("share")}分享</button>
      <button class="btn ghost" data-copy>${ico("copy")}複製座標</button>
      ${s.mine ? `<button class="btn ghost" data-edit>編輯</button><button class="btn danger" data-del>刪除</button>` : ""}
    </div>`);
  const b = $("#sheetBody");
  b.querySelector("[data-close]").onclick = closeSheet;
  b.querySelector("[data-fav]").onclick = () => {
    fav ? state.favs.delete(s.id) : state.favs.add(s.id); store.set("favs", [...state.favs]);
    toast(fav ? "已取消收藏" : "已加入收藏"); render(); openDetail(s.id);
  };
  b.querySelector("[data-partner]").onchange = e => {
    if (s.mine) { const m = state.mine.find(x => x.id === s.id); m.partner = e.target.checked; store.set("mine", state.mine); }
    else { state.partnerMarks[s.id] = e.target.checked; store.set("partnerMarks", state.partnerMarks); }
    toast(e.target.checked ? "已標記為特約" : "已改為一般泊點"); render();
  };
  b.querySelector("[data-share]").onclick = async () => {
    const text = `${s.name}（${s.county}）\n${FEATURES.filter(f => s[f.k]).map(f => f.label).join("、") || "無設施"} · ${s.fee ? "收費" : "免費"}\nhttps://www.google.com/maps/search/?api=1&query=${dest}`;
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
}

/* ---------- 新增／編輯泊點 ---------- */
function openForm(s, latlng) {
  const v = s || { name: "", county: state.pos ? nearestCounty(state.pos) : "台北", type: "停車場", lat: latlng?.lat ?? state.pos?.lat ?? "", lng: latlng?.lng ?? state.pos?.lng ?? "", partner: false, fee: 0, view: "city", note: "" };
  const counties = Object.values(REGIONS).flat();
  openSheet(`
    <div class="sh-head"><h2>${s ? "編輯泊點" : "新增泊點"}</h2><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-close aria-label="關閉">${ico("x")}</button></div>
    <form class="form" id="spotForm">
      <label>名稱</label><input type="text" name="name" required value="${esc(v.name)}" placeholder="例：OO 漁港停車場">
      <div class="row">
        <div><label>縣市</label><select name="county">${counties.map(c => `<option ${c === v.county ? "selected" : ""}>${c}</option>`).join("")}</select></div>
        <div><label>類型</label><select name="type">${["停車場", "露營區", "服務區", "漁港", "海灘停車場", "景點停車場", "遊客中心", "公園停車場", "其他"].map(t => `<option ${t === v.type ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div class="row">
        <div><label>緯度</label><input type="number" step="any" name="lat" required value="${v.lat === "" ? "" : (+v.lat).toFixed(6)}"></div>
        <div><label>經度</label><input type="number" step="any" name="lng" required value="${v.lng === "" ? "" : (+v.lng).toFixed(6)}"></div>
      </div>
      <button type="button" class="btn ghost" id="useHere" style="margin-top:8px;width:100%">${ico("gps")}使用我目前的位置</button>
      <label>設施</label>
      <div class="checks">${FEATURES.map(f => `<label><input type="checkbox" name="${f.k}" ${v[f.k] ? "checked" : ""}>${ico(f.icon)}${f.label}</label>`).join("")}
        <label><input type="checkbox" name="fee" ${v.fee ? "checked" : ""}>${ico("coin")}收費</label>
        <label><input type="checkbox" name="partner" ${v.partner ? "checked" : ""}>${ico("star")}特約</label></div>
      <div class="row">
        <div><label>景觀</label><select name="view">${Object.entries(VIEW_LABEL).map(([k, l]) => `<option value="${k}" ${k === v.view ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div><label>收費說明</label><input type="text" name="price" value="${esc(v.price || "")}" placeholder="例：每晚 300 元"></div>
      </div>
      <label>說明</label><textarea name="note" rows="3" placeholder="路況、注意事項、附近補給…">${esc(v.note)}</textarea>
      <button class="btn pri" style="width:100%;margin-top:14px">儲存</button>
      <p style="font-size:12px;color:var(--muted);text-align:center">自建泊點只存在此裝置，可於設定匯出備份。</p>
    </form>`);
  const f = $("#spotForm");
  $("#sheetBody [data-close]").onclick = closeSheet;
  $("#useHere").onclick = () => {
    if (!state.posReal) { toast("尚未取得定位"); return; }
    f.lat.value = state.pos.lat.toFixed(6); f.lng.value = state.pos.lng.toFixed(6); f.county.value = nearestCounty(state.pos);
  };
  f.onsubmit = e => {
    e.preventDefault();
    const lat = +f.lat.value, lng = +f.lng.value;
    if (!(lat > 20 && lat < 27 && lng > 117 && lng < 123)) { toast("座標不在台灣範圍內"); return; }
    const o = { id: s?.id || "m" + Date.now().toString(36), name: f.name.value.trim(), county: f.county.value, region: COUNTY_OF[f.county.value], lat, lng, type: f.type.value,
      partner: f.partner.checked, fee: f.fee.checked ? 1 : 0, price: f.price.value.trim() || (f.fee.checked ? "收費" : "免費"), view: f.view.value, note: f.note.value.trim(), updated: new Date().toISOString().slice(0, 10) };
    FEATURES.forEach(x => o[x.k] = f[x.k].checked);
    const i = state.mine.findIndex(x => x.id === o.id);
    if (i >= 0) state.mine[i] = o; else state.mine.push(o);
    store.set("mine", state.mine); render(); openDetail(o.id); toast("已儲存");
  };
}

/* ---------- 守則與設定 ---------- */
function openTips() {
  openSheet(`
    <div class="sh-head"><h2>車泊守則</h2><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec tips"><ol>
      <li><b>只停車、不露營</b>：公共停車場與服務區請勿擺桌椅、搭天幕或炊煮。</li>
      <li><b>垃圾全部帶走</b>：不在廁所洗碗、不倒廢水。</li>
      <li><b>保持安靜</b>：22:00 後降低音量，關閉不必要的車燈。</li>
      <li><b>怠速有限度</b>：長時間怠速吹冷氣既擾民也有一氧化碳風險，建議使用駐車電源與窗網。</li>
      <li><b>注意安全</b>：避開河床、落石區與漲潮線；颱風、豪雨特報期間勿車泊。</li>
      <li><b>遵守現場告示</b>：禁止過夜或限時停車的地點，請另尋泊點。</li>
      <li><b>特約營區</b>：入場前先電話預約，並確認收費、淋浴與用電方式。</li>
    </ol></div>
    <div class="sec"><h4>緊急電話</h4>
      <div class="kv"><span>報案</span><a href="tel:110"><b>110</b></a></div>
      <div class="kv"><span>消防救護</span><a href="tel:119"><b>119</b></a></div>
      <div class="kv"><span>國道路況</span><a href="tel:1968"><b>1968</b></a></div>
    </div>`);
  $("#sheetBody [data-close]").onclick = closeSheet;
}

function openSettings() {
  const theme = store.get("theme", "auto");
  openSheet(`
    <div class="sh-head"><h2>設定</h2><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-close aria-label="關閉">${ico("x")}</button></div>
    <div class="sec"><h4>外觀</h4>
      <select class="sel" id="theme" style="width:100%"><option value="auto">跟隨系統</option><option value="light">淺色</option><option value="dark">深色</option></select></div>
    <div class="sec"><h4>車床天地特約清單</h4>
      <p style="margin:0 0 10px;font-size:13.5px;color:var(--muted)">已標記 ${allSpots().filter(s => s.isPartner).length} 處特約點。可匯入 JSON 清單（泊點名稱陣列，或含 name、lat、lng 的物件陣列），符合的泊點會標為特約，查無的則新增為自建泊點。</p>
      <div class="actions" style="margin-top:0"><button class="btn ghost" id="impPartner">匯入特約清單</button><button class="btn danger" id="clrPartner">清除特約標記</button></div></div>
    <div class="sec"><h4>備份</h4>
      <p style="margin:0 0 10px;font-size:13.5px;color:var(--muted)">自建泊點 ${state.mine.length} 處、收藏 ${state.favs.size} 處。</p>
      <div class="actions" style="margin-top:0"><button class="btn ghost" id="exp">匯出備份</button><button class="btn ghost" id="imp">匯入備份</button></div></div>
    <input type="file" id="file" accept="application/json,.json" hidden>
    <p class="foot">座標為概略位置，設施、收費與是否開放過夜請以現場告示為準。<br>地圖 © OpenStreetMap 貢獻者 · 天氣 Open-Meteo</p>`);
  $("#sheetBody [data-close]").onclick = closeSheet;
  $("#theme").value = theme;
  $("#theme").onchange = e => { store.set("theme", e.target.value); applyTheme(); };
  let mode = "";
  $("#impPartner").onclick = () => { mode = "partner"; $("#file").click(); };
  $("#imp").onclick = () => { mode = "backup"; $("#file").click(); };
  $("#clrPartner").onclick = () => { if (!confirm("清除所有特約標記？")) return; state.partnerMarks = {}; store.set("partnerMarks", {}); state.mine.forEach(m => m.partner = false); store.set("mine", state.mine); render(); openSettings(); toast("已清除"); };
  $("#exp").onclick = () => {
    const blob = new Blob([JSON.stringify({ app: "carcamp", exported: new Date().toISOString(), mine: state.mine, favs: [...state.favs], partnerMarks: state.partnerMarks }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `車泊地圖備份-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#file").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (mode === "backup") {
        if (Array.isArray(j.mine)) state.mine = j.mine;
        if (Array.isArray(j.favs)) state.favs = new Set(j.favs);
        if (j.partnerMarks) state.partnerMarks = j.partnerMarks;
        store.set("mine", state.mine); store.set("favs", [...state.favs]); store.set("partnerMarks", state.partnerMarks);
        toast("已匯入備份");
      } else {
        const arr = Array.isArray(j) ? j : j.spots || [];
        let hit = 0, added = 0;
        for (const it of arr) {
          const name = typeof it === "string" ? it : it.name;
          const m = state.spots.find(s => s.name === name || (it.lat && km(s, it) < 0.3));
          if (m) { state.partnerMarks[m.id] = true; hit++; }
          else if (it.lat && it.lng) {
            const county = it.county && COUNTY_OF[it.county] ? it.county : nearestCounty(it);
            state.mine.push({ id: "m" + Date.now().toString(36) + added, name, county, region: COUNTY_OF[county], lat: +it.lat, lng: +it.lng, type: it.type || "露營區", partner: true,
              fee: it.fee ?? 1, price: it.price || "請洽營區", view: it.view || "mountain", note: it.note || "", updated: new Date().toISOString().slice(0, 10),
              ...Object.fromEntries(FEATURES.map(f => [f.k, !!it[f.k]])) });
            added++;
          }
        }
        store.set("partnerMarks", state.partnerMarks); store.set("mine", state.mine);
        toast(`標記 ${hit} 處、新增 ${added} 處特約點`);
      }
      render(); openSettings();
    } catch { toast("檔案格式錯誤"); }
  };
}
function applyTheme() {
  const t = store.get("theme", "auto");
  if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t;
}

let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2000); }

/* ---------- 初始化 ---------- */
function initControls() {
  $("#chips").innerHTML = FILTERS.map(f => `<button class="chip" data-k="${f.k}" aria-pressed="false">${ico(f.icon)}${f.label}</button>`).join("");
  $("#chips").onclick = e => { const b = e.target.closest(".chip"); if (!b) return; const k = b.dataset.k; state.filters.has(k) ? state.filters.delete(k) : state.filters.add(k); syncControls(); render(); };
  $("#region").innerHTML = `<option value="near">我附近</option><option value="all">全台</option>` +
    Object.entries(REGIONS).map(([r, cs]) => `<optgroup label="${r}"><option value="${r}">${r}全部</option>${cs.map(c => `<option value="${c}">${c}</option>`).join("")}</optgroup>`).join("");
  $("#region").onchange = e => { state.region = e.target.value; syncControls(); render(); if (state.view === "map") fitMap(); };
  $("#radius").onchange = e => { state.radius = +e.target.value; syncControls(); render(); if (state.view === "map") fitMap(); };
  $("#seg").onclick = e => { const b = e.target.closest("button"); if (!b) return; state.cat = b.dataset.cat; syncControls(); render(); if (state.view === "map") fitMap(); };
  document.querySelectorAll(".views button").forEach(b => b.onclick = () => setView(b.dataset.view));
  let qt; $("#q").oninput = e => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; render(); }, 150); };
  $("#list").onclick = e => { const c = e.target.closest(".card"); if (c) openDetail(c.dataset.id); };
  $("#btnLocate").onclick = () => locate(true);
  $("#btnTips").onclick = openTips;
  $("#btnSettings").onclick = openSettings;
  $("#btnAdd").onclick = () => openForm(null);
  $("#scrim").onclick = closeSheet;
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });
  syncControls();
}

(async function init() {
  applyTheme();
  initControls();
  await loadData();
  render();
  locate(false);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
