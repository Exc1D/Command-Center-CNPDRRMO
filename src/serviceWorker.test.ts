import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

type Listener = (event: any) => void;

// A small in-memory CacheStorage: keys keep insertion order like the real one.
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    const key = (request: { url: string } | string) => typeof request === 'string' ? new URL(request, 'https://app.test').href : request.url;
    return {
      match: async (request: { url: string } | string) => store.get(key(request))?.clone(),
      put: async (request: { url: string } | string, response: Response) => { store.delete(key(request)); store.set(key(request), response); },
      addAll: vi.fn(async () => {}),
      keys: async () => [...store.keys()].map(url => new Request(url)),
      delete: async (request: { url: string } | string) => store.delete(key(request)),
    };
  };
  return {
    stores,
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (request: { url: string } | string) => {
        for (const name of stores.keys()) {
          const hit = await (await open(name)).match(request);
          if (hit) return hit;
        }
        return undefined;
      },
    },
  };
}

function loadWorker(fetch: ReturnType<typeof vi.fn>, caches: object) {
  const listeners: Record<string, Listener> = {};
  runInNewContext(readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
    self: {
      addEventListener: (type: string, listener: Listener) => { listeners[type] = listener; },
      clients: { claim: vi.fn() },
      skipWaiting: vi.fn(),
      location: { origin: 'https://app.test' },
    },
    caches,
    fetch,
    URL,
    Request,
    Response,
    Promise,
  });
  const request = async (url: string, mode = 'cors') => {
    let response: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    listeners.fetch({ request: { url, method: 'GET', mode }, respondWith: (value: Promise<Response>) => { response = value; }, waitUntil: (value: Promise<unknown>) => pending.push(value) });
    const result = await response;
    await Promise.all(pending);
    return result;
  };
  return { listeners, request };
}

describe('service worker', () => {
  it('precaches the built JavaScript and CSS referenced by the app shell', async () => {
    const addAll = vi.fn().mockResolvedValue(undefined);
    const cache = { addAll, put: vi.fn().mockResolvedValue(undefined) };
    const html = '<script src="/assets/app-123.js"></script><link href="/assets/app-123.css">';
    const { listeners } = loadWorker(
      vi.fn().mockResolvedValue({ clone: () => ({ text: async () => html }) }),
      { open: vi.fn().mockResolvedValue(cache), keys: vi.fn().mockResolvedValue([]), delete: vi.fn() },
    );
    let completion = Promise.resolve();
    listeners.install({ waitUntil: (promise: Promise<unknown>) => { completion = Promise.resolve(promise).then(() => {}); } });
    await completion;

    expect(addAll).toHaveBeenCalledWith(['/PDRRMO.jpg', '/baranggays.geojson', '/assets/app-123.js', '/assets/app-123.css']);
  });

  it('serves reference files from the cache and refreshes them in the background', async () => {
    const { caches, stores } = fakeCaches();
    let version = 1;
    const fetch = vi.fn(async () => new Response(`boundaries v${version}`));
    const { request } = loadWorker(fetch, caches);

    expect(await (await request('https://app.test/reference/boundaries.geojson'))!.text()).toBe('boundaries v1');
    version = 2;
    // The cached copy answers at once while the new file is fetched for next time.
    expect(await (await request('https://app.test/reference/boundaries.geojson'))!.text()).toBe('boundaries v1');
    expect(await (await request('https://app.test/reference/boundaries.geojson'))!.text()).toBe('boundaries v2');
    expect([...stores.keys()]).toEqual(['cnpdrrmo-v3']);
  });

  it('keeps hashed build files cache-first', async () => {
    const { caches } = fakeCaches();
    const fetch = vi.fn(async () => new Response('bundle'));
    const { request } = loadWorker(fetch, caches);
    await request('https://app.test/assets/app-123.js');
    await request('https://app.test/assets/app-123.js');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps map tiles in their own capped cache and leaves the API alone', async () => {
    const { caches, stores } = fakeCaches();
    const fetch = vi.fn(async () => new Response('tile'));
    const { request, listeners } = loadWorker(fetch, caches);
    for (let index = 0; index < 605; index += 1) await request(`https://a.tile.openstreetmap.org/12/${index}/1.png`);
    const tiles = stores.get('cnpdrrmo-tiles-v3')!;
    expect(tiles.size).toBe(600);
    expect(tiles.has('https://a.tile.openstreetmap.org/12/0/1.png')).toBe(false);
    expect(tiles.has('https://a.tile.openstreetmap.org/12/604/1.png')).toBe(true);
    expect(stores.get('cnpdrrmo-v3')?.size ?? 0).toBe(0);

    let answered = false;
    listeners.fetch({ request: { url: 'https://app.test/api/hazards', method: 'GET', mode: 'cors' }, respondWith: () => { answered = true; } });
    expect(answered).toBe(false);
  });

  it('removes caches from older versions on activate', async () => {
    const { caches, stores } = fakeCaches();
    for (const name of ['cnpdrrmo-v2', 'cnpdrrmo-v3', 'cnpdrrmo-tiles-v3']) await caches.open(name);
    const { listeners } = loadWorker(vi.fn(), caches);
    let completion: Promise<unknown> = Promise.resolve();
    listeners.activate({ waitUntil: (promise: Promise<unknown>) => { completion = promise; } });
    await completion;
    expect([...stores.keys()]).toEqual(['cnpdrrmo-v3', 'cnpdrrmo-tiles-v3']);
  });
});
