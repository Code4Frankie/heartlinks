// The newest copy of a page always wins; the saved copy is only for when there is no connection.
const CACHE = 'heartlink-pages';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  // The API is on another address, so members' data never reaches this cache.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = new URL(request.url).pathname;
    try {
      const res = await fetch(request);
      if (res.status === 200 && !res.redirected) await cache.put(key, res.clone());
      return res;
    } catch (err) {
      const saved = await cache.match(key);
      if (saved) return saved;
      throw err;
    }
  })());
});
