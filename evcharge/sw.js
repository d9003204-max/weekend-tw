// 找充電 Service Worker
// - App 外殼：網路優先，失敗時讀快取（收訊差也能打開、看到上次結果）
// - 地圖圖磚：快取優先，最多保留 TILE_MAX 張
// - 充電站資料、即時狀態：不經過快取，一律即時查詢
// - 新版本：先下載好，等使用者按「立即更新」才切換（頁面送 SKIP_WAITING）
const VERSION = "1.4.1";
const CACHE = "evcharge-" + VERSION;
const TILES = "evcharge-tiles";
const TILE_MAX = 500;
const SHELL = ["./", "index.html", `app.js?v=${VERSION}`, "manifest.webmanifest",
  "icons/icon-180.png", "icons/icon-192.png", "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css"];

self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("evcharge-") && k !== CACHE && k !== TILES).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("message", e => { if (e.data === "SKIP_WAITING") self.skipWaiting(); });

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - TILE_MAX; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("tile.openstreetmap.org")) {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone()).then(trimTiles);
      return r;
    }));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; })
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (req.mode === "navigate" ? caches.match("index.html") : Response.error()))
  );
});
