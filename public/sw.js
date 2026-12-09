// Offline copy. Network first: online, nothing changes (every read is fetched fresh and the answer is saved);
// without a connection, the last saved answer is used and marked with X-From-Cache so the page can say so.
// Only reads are handled. Writes go straight to the network; the page itself keeps shopping-list changes in a queue (js/queue.js) when they fail.
const CACHE = 'pantry-v1';

// The files the page needs to open at all, saved on install so even a first visit works offline afterwards.
const SHELL = ['./', 'css/app.css', 'js/app.js', 'js/i18n.js', 'js/recipeparse.js', 'js/amount.js', 'js/queue.js', 'favicon.svg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => { try { await (await caches.open(CACHE)).addAll(SHELL); } catch { /* saved as they are used instead */ } await self.skipWaiting(); })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || /\/api\/(rev|export)$/.test(url.pathname)) return;   // polling and the full backup export are never saved
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) { const c = await caches.open(CACHE); await c.put(req, res.clone()); }
      return res;
    } catch (err) {
      const hit = await caches.match(req);
      if (!hit) throw err;
      const headers = new Headers(hit.headers);
      headers.set('X-From-Cache', '1');
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
  })());
});
