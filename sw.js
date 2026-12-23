const CACHE_NAME = 'homeorganizer-v15';
const PRECACHE = [
  './index.html',
  './manifest.json',
  './assets/icons/pwa/icon-32.png',
  './assets/icons/pwa/apple-touch-icon.png',
  './assets/icons/pwa/icon-192.png',
  './assets/icons/pwa/icon-512.png',
  './styles/design-system.css',
  './assets/fonts/dm-sans.woff2',
  './js/db/idb.js',
  './js/logic/recurrence.js',
  './js/logic/weekOverview.js',
  './js/logic/plannerCore.js',
  './js/logic/scheduler.js',
  './js/logic/statsEngine.js',
  './assets/icons/symbols.svg',
  './js/ui/dialogs.js',
  './js/ui/cardStack.js',
  './js/ui/listSwipe.js',
  './js/ui/app.js'
].map((path) => new URL(path, self.registration.scope).href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => /^homeorganizer-v\d+$/.test(k) && k !== CACHE_NAME).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    url.search = '';
    url.hash = '';
    if (url.href === self.registration.scope) url.pathname += 'index.html';
  }
  if (!PRECACHE.includes(url.href)) return;
  event.respondWith(
    caches.match(url.href, { cacheName: CACHE_NAME }).then((cached) => cached || fetch(request))
  );
});
