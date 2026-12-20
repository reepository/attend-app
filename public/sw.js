const STATIC_CACHE = 'attend-static-v2';
const MODEL_CACHE = 'attend-models-v1';
const PAGE_CACHE = 'attend-pages-v1';

const PRECACHE_URLS = [
  '/favicon.ico',
  '/favicon.svg',
  '/favicon-96x96.png',
  '/apple-touch-icon.png',
  '/web-app-manifest-192x192.png',
  '/web-app-manifest-512x512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const allowed = new Set([STATIC_CACHE, MODEL_CACHE, PAGE_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !allowed.has(k)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API calls in the Service Worker (IndexedDB handles offline face cache & punch queue)
  if (url.pathname.startsWith('/api/')) return;

  // 1. Cache-first for ML face models (/models/*) — large immutable weights needed for offline kiosk boot
  if (url.pathname.startsWith('/models/')) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // 2. Cache-first for immutable Next.js static bundles and app icons
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/favicon') ||
    url.pathname === '/apple-touch-icon.png' ||
    url.pathname.startsWith('/web-app-manifest-')
  ) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // 3. Network-first with cache fallback for Kiosk & Personal Check-In pages so tablets boot offline
  if (request.mode === 'navigate' && url.pathname.startsWith('/check-in/')) {
    event.respondWith(
      caches.open(PAGE_CACHE).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cached = await cache.match(request);
          if (cached) return cached;
          throw new Error('Offline and kiosk page not yet cached');
        }
      })
    );
  }
});

