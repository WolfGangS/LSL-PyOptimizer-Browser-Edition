// Service worker: keeps every site asset (including the ~16 MB Python
// runtime) in Cache Storage so repeat visits load without touching the
// network.
//
// scripts/build.mjs fills in VERSION and MANIFEST ({ path: sha256 }) for
// each build. A new deploy therefore produces a byte-different sw.js, which
// the browser picks up and installs in the background. Unchanged files are
// copied from the previous version's cache instead of being re-downloaded.

const VERSION = __VERSION__;
const MANIFEST = __MANIFEST__;

const CACHE_PREFIX = 'lslopt-browser-';
const CACHE = CACHE_PREFIX + VERSION;
const HASH_HEADER = 'X-Asset-Hash';

const scope = new URL(self.registration.scope);
const urlFor = (path) => new URL(path, scope).href;

async function sha256(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Download one asset and check it is the exact file this build expects, so a
// half-propagated deploy can't be cached under the wrong version.
async function download(path, hash) {
  for (const mode of ['no-cache', 'reload']) {
    const res = await fetch(urlFor(path), { cache: mode });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    const body = await res.arrayBuffer();
    if ((await sha256(body)) !== hash) continue;
    const headers = new Headers(res.headers);
    headers.set(HASH_HEADER, hash);
    return new Response(body, { status: 200, statusText: 'OK', headers });
  }
  throw new Error(`${path}: content does not match this build`);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const previous = [];
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE) previous.push(await caches.open(name));
    }

    await Promise.all(Object.entries(MANIFEST).map(async ([path, hash]) => {
      const url = urlFor(path);
      if ((await cache.match(url))?.headers.get(HASH_HEADER) === hash) return;
      for (const old of previous) {
        const hit = await old.match(url);
        if (hit?.headers.get(HASH_HEADER) === hash) return cache.put(url, hit);
      }
      return cache.put(url, await download(path, hash));
    }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  let path = url.pathname.slice(scope.pathname.length);
  if (path === '' || path.endsWith('/')) path += 'index.html';
  if (!Object.hasOwn(MANIFEST, path)) return;

  event.respondWith((async () => {
    const hit = await caches.match(urlFor(path), { cacheName: CACHE });
    return hit ?? fetch(request);
  })());
});
