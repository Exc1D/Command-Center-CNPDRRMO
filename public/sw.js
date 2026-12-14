// Bump VERSION when the caching rules change; activate deletes caches from older versions.
const VERSION = 'v3';
const CACHE = `cnpdrrmo-${VERSION}`;
const TILE_CACHE = `cnpdrrmo-tiles-${VERSION}`;
// ponytail: about 600 tiles (~15 MB) covers a few working areas; raise it if field devices need wider offline maps.
const TILE_LIMIT = 600;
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

const isTile = url => TILE_HOSTS.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));

// Drops the oldest tiles (cache keys keep insertion order) once the tile cache is over its limit.
async function trimTiles() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - TILE_LIMIT)).map(key => cache.delete(key)));
}

// Hashed build files never change under the same name, and map tiles change rarely: serve from the cache first.
function cacheFirst(event, cacheName, afterStore) {
  return caches.open(cacheName).then(cache => cache.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok || response.type === 'opaque') {
      event.waitUntil(cache.put(event.request, response.clone()).then(afterStore).catch(() => {}));
    }
    return response;
  }))).catch(() => Response.error());
}

// Reference GeoJSON, the logo and other files keep their names when updated: answer from the cache
// at once, then refresh the copy in the background so the next load sees the new file.
function staleWhileRevalidate(event) {
  return caches.open(CACHE).then(cache => cache.match(event.request).then(cached => {
    const network = fetch(event.request).then(response => {
      if (response.ok || response.type === 'opaque') return cache.put(event.request, response.clone()).then(() => response);
      return response;
    });
    if (cached) {
      event.waitUntil(network.catch(() => {}));
      return cached;
    }
    return network;
  })).catch(() => Response.error());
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
  if (isTile(url)) return event.respondWith(cacheFirst(event, TILE_CACHE, trimTiles));
  if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) return event.respondWith(cacheFirst(event, CACHE));
  event.respondWith(staleWhileRevalidate(event));
});
