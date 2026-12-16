const CACHE = 'cnpdrrmo-v3';
// Map tiles live in their own cache so they can be capped without touching the app itself (C14).
// Only tiles someone has already viewed are kept; the OSM tile policy forbids bulk prefetching.
const TILE_CACHE = 'cnpdrrmo-tiles-v1';
const TILE_LIMIT = 1500;
const TILE_HOSTS = ['tile.openstreetmap.org', 'tile.opentopomap.org', 'server.arcgisonline.com'];
const SHELL = ['/PDRRMO.jpg', '/baranggays.geojson'];

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([caches.open(CACHE), fetch('/')]).then(async ([cache, response]) => {
    const html = await response.clone().text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1]).filter(url => url.startsWith('/assets/'));
    await cache.put('/', response);
    await cache.addAll([...SHELL, ...assets]);
  }));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE && key !== TILE_CACHE).map(key => caches.delete(key)))));
  self.clients.claim();
});

// Oldest first: cache keys keep insertion order, so trimming from the front drops the tiles stored longest ago.
let trimming = null;
function trimTiles() {
  trimming ??= caches.open(TILE_CACHE).then(async cache => {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - TILE_LIMIT)).map(key => cache.delete(key)));
  }).finally(() => { trimming = null; });
  return trimming;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      caches.open(CACHE).then(cache => cache.put('/', response.clone()));
      return response;
    }).catch(() => caches.match('/').then(response => response || Response.error())));
    return;
  }
  if (TILE_HOSTS.some(host => url.hostname.endsWith(host))) {
    // Network first while online keeps tiles fresh; the saved copy is the offline fallback.
    event.respondWith(caches.open(TILE_CACHE).then(cache => fetch(request).then(response => {
      if (response.ok || response.type === 'opaque') { cache.put(request, response.clone()).then(trimTiles, () => {}); }
      return response;
    }).catch(() => cache.match(request, { ignoreVary: true }).then(cached => cached || Response.error()))));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok || response.type === 'opaque') caches.open(CACHE).then(cache => cache.put(request, response.clone()));
    return response;
  }).catch(() => Response.error())));
});
