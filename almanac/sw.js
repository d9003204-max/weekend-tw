// 農民曆 Service Worker
// - 全部推算在手機上完成，不需網路；App 外殼快取後可離線使用
// - 網路優先（拿到新版就更新快取），離線時讀快取
// - 新版本：先下載好，等使用者按「立即更新」才切換（頁面送 SKIP_WAITING）
const VERSION = "1.1.0";
const CACHE = "almanac-" + VERSION;
const SHELL = ["./", "index.html", `xieji.js?v=${VERSION}`, `engine.js?v=${VERSION}`, `app.js?v=${VERSION}`, "manifest.webmanifest",
  "icons/icon-180.png", "icons/icon-192.png", "icons/favicon-32.png"];

self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("almanac-") && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("message", e => { if (e.data === "SKIP_WAITING") self.skipWaiting(); });
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; })
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (req.mode === "navigate" ? caches.match("index.html") : Response.error()))
  );
});
