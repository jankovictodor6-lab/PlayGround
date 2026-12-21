const CACHE_NAME = 'mini-restaurante-3d-v17';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/config.js',
  './js/game.js',
  './js/models.js',
  './js/city.js',
  './js/cloud.js',
  './js/scene.js',
  './js/mesh.js',
  './js/sound.js',
  './js/textures.js',
  './js/characters.js',
  './js/i18n.js',
  './js/expansion.js'
];
const THREE_CDN_PREFIX = 'https://cdn.jsdelivr.net/npm/three@0.160.0/';
const THREE_MODULES = [
  `${THREE_CDN_PREFIX}build/three.module.js`,
  `${THREE_CDN_PREFIX}examples/jsm/environments/RoomEnvironment.js`,
  `${THREE_CDN_PREFIX}examples/jsm/utils/BufferGeometryUtils.js`
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all([
        cache.addAll(APP_SHELL),
        // Precache the imported engine modules when online; the app shell still installs if CDN is unavailable.
        cache.addAll(THREE_MODULES).catch(() => {})
      ]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('mini-restaurante-3d-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
      );
      return;
    }

    // Network-first keeps deployed updates visible immediately; the cache is
    // only a fallback for offline play or a slow connection.
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      }).catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }

  // Cache only the Three.js CDN modules. Supabase requests always stay network-only.
  if (url.href.startsWith(THREE_CDN_PREFIX)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const update = fetch(request).then((response) => {
          if (response.ok || response.type === 'opaque') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        }).catch(() => cached);
        return cached || update;
      })
    );
  }
});
