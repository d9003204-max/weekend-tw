// 網路優先，失敗時讀快取，讓 App 在山區、海邊收訊差時仍可開啟。
const CACHE = "carcamp-v4";
const SHELL = ["./", "index.html", "app.js?v=4", "data/spots.json", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png", "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("carcamp-") && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const cacheable = url.origin === location.origin || url.hostname.endsWith("tile.openstreetmap.org");
  if (!cacheable) return;
  e.respondWith(
    fetch(e.request).then(r => { if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: url.origin === location.origin }))
  );
});
