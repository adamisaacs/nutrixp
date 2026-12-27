const CACHE_NAME = 'nutrixp-pwa-v0.7.2';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './styles/base.css',
  './styles/tabs.css',
  './styles/modals.css',
  './js/constants.js',
  './js/store.js',
  './js/profile.js',
  './js/achievements.js',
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
  const req = new URL(event.request.url).origin === self.location.origin
    ? new Request(event.request, { cache: 'no-cache' })
    : event.request;
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then(cached => cached || caches.match('./index.html')))
  );
});
