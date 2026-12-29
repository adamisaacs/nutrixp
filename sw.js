const CACHE_NAME = 'nutrixp-pwa-v0.9.23';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './styles/base.css?v=0.9.23',
  './styles/tabs.css?v=0.9.23',
  './styles/modals.css?v=0.9.23',
  './js/constants.js',
  './js/store.js',
  './js/photos.js',
  './js/sync.js',
  './js/nutrition.js',
  './js/recommend.js',
  './js/modals.js',
  './js/profile.js',
  './js/settings.js',
  './js/foods.js',
  './js/pantry.js',
  './js/daily.js',
  './js/trends.js',
  './js/analysis.js',
  './js/spending.js',
  './js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        ASSETS.map(url => fetch(new Request(url, { cache: 'reload' })).then(res => res.ok ? cache.put(url, res) : null).catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  // Never intercept cross-origin APIs (Iconify, Cloudflare Worker, etc.)
  if (reqUrl.origin !== self.location.origin) return;

  const req = new Request(event.request, { cache: 'no-cache' });
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then(cached => {
        if (cached) return cached;
        return event.request.mode === 'navigate' ? caches.match('./index.html') : new Response('', { status: 504 });
      }))
  );
});
