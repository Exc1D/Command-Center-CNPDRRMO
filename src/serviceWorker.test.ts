import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

describe('service worker shell', () => {
  it('precaches the built JavaScript and CSS referenced by the app shell', async () => {
    let install: ((event: { waitUntil(promise: Promise<unknown>): void }) => void) | undefined;
    const addAll = vi.fn().mockResolvedValue(undefined);
    const cache = { addAll, put: vi.fn().mockResolvedValue(undefined) };
    const html = '<script src="/assets/app-123.js"></script><link href="/assets/app-123.css">';
    runInNewContext(readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
      self: {
        addEventListener: (type: string, listener: typeof install) => { if (type === 'install') install = listener; },
        clients: { claim: vi.fn() },
        skipWaiting: vi.fn(),
      },
      caches: { open: vi.fn().mockResolvedValue(cache), keys: vi.fn().mockResolvedValue([]), delete: vi.fn() },
      fetch: vi.fn().mockResolvedValue({ clone: () => ({ text: async () => html }) }),
      URL,
      Response,
      Promise,
    });
    let completion = Promise.resolve();
    install?.({ waitUntil: promise => { completion = Promise.resolve(promise); } });
    await completion;

    expect(addAll).toHaveBeenCalledWith(['/PDRRMO.jpg', '/baranggays.geojson', '/assets/app-123.js', '/assets/app-123.css']);
  });
});

describe('service worker map tiles (C14)', () => {
  function load(fetchImpl: () => Promise<unknown>, stored: string[]) {
    const listeners: Record<string, (event: any) => void> = {};
    const keys = stored.map(url => ({ url }));
    const tiles = {
      put: vi.fn(async (request: { url: string }) => { keys.push({ url: request.url }); }),
      keys: vi.fn(async () => [...keys]),
      delete: vi.fn(async (key: { url: string }) => { keys.splice(keys.indexOf(key), 1); return true; }),
      match: vi.fn(async (request: { url: string }) => stored.includes(request.url) ? 'saved tile' : undefined),
    };
    runInNewContext(readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
      self: { addEventListener: (type: string, listener: (event: any) => void) => { listeners[type] = listener; }, clients: { claim: vi.fn() }, skipWaiting: vi.fn() },
      caches: { open: vi.fn(async () => tiles), keys: vi.fn(async () => []), delete: vi.fn(), match: vi.fn() },
      fetch: vi.fn(fetchImpl), URL, Response, Promise, Math,
    });
    const request = (url: string) => ({ url, method: 'GET', mode: 'no-cors' });
    const respond = async (url: string) => { let result: Promise<unknown> = Promise.resolve(); listeners.fetch({ request: request(url), respondWith: (p: Promise<unknown>) => { result = p; } }); return result; };
    return { respond, keys, tiles };
  }

  it('keeps at most 1,500 viewed tiles, dropping the oldest first', async () => {
    const stored = Array.from({ length: 1500 }, (_, i) => `https://a.tile.openstreetmap.org/14/${i}/1.png`);
    const { respond, keys } = load(async () => ({ ok: true, type: 'cors', clone() { return this; } }), stored);
    await respond('https://a.tile.openstreetmap.org/14/9999/1.png');
    await new Promise(resolve => setTimeout(resolve, 0));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(keys).toHaveLength(1500);
    expect(keys[0].url).toBe('https://a.tile.openstreetmap.org/14/1/1.png');
    expect(keys.at(-1)?.url).toBe('https://a.tile.openstreetmap.org/14/9999/1.png');
  });

  it('serves a saved tile when the network is down', async () => {
    const { respond } = load(async () => { throw new Error('offline'); }, ['https://a.tile.openstreetmap.org/14/1/1.png']);
    expect(await respond('https://a.tile.openstreetmap.org/14/1/1.png')).toBe('saved tile');
  });
});
