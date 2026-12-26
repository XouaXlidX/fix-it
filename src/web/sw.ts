// @ts-nocheck: plain JavaScript, copied as is to dist/sw.js by vite.config.ts.
// Keeps the app's screens available on a weak network. Shop data is never cached here.
const CACHE = 'fixit-shell-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const keep = async (res) => { if (res.ok) (await caches.open(CACHE)).put(e.request, res.clone()); return res; };
  e.respondWith(url.pathname.startsWith('/assets/')
    ? caches.match(e.request).then((hit) => hit || fetch(e.request).then(keep))
    : fetch(e.request).then(keep).catch(async () => (await caches.match(e.request)) || Response.error()));
});
