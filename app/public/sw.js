/* 星芽岛 Service Worker template.
 * `scripts/build-sw.mjs` replaces the two placeholders at build time with the
 * current version and the complete precache list. All URLs are resolved
 * against the registration scope so the app works at
 * https://<user>.github.io/<repo>/ as well as at a domain root.
 */
const VERSION = "__BUILD_VERSION__";
const PRECACHE = __PRECACHE_MANIFEST__;
const CACHE_PREFIX = "xingya-shell-";
const CACHE_NAME = CACHE_PREFIX + VERSION;

const scopeUrl = new URL(self.registration.scope);
const resolve = (path) => new URL(path, scopeUrl).href;
const INDEX_URL = resolve("index.html");

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // cache: "reload" bypasses the HTTP cache so a new build never precaches
      // stale mixed assets.
      await cache.addAll(PRECACHE.map((path) => new Request(resolve(path), { cache: "reload" })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Navigations always get the cached app shell; the app uses in-memory state
  // navigation, so every route is index.html. Unknown documents fall back to
  // the same shell (no server-side routing required).
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const shell = await cache.match(INDEX_URL);
        if (shell) return shell;
        try {
          return await fetch(request);
        } catch {
          return new Response("星芽岛暂时无法离线打开，请连接网络后再试。", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
    return;
  }

  // Static assets: cache-first from the versioned precache, then network.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        return new Response("离线状态下暂时无法获取这个资源。", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
    })(),
  );
});
