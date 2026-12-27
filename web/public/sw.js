// Service worker: opens the app without a network, and shows wicket alerts.
// The scorecard itself is saved by the app (src/live/offline.ts); API answers are never cached here.
const CACHE = "krikbuzz-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        // Written by the build: every file the app needs. Not there in development.
        const files = await (await fetch("/precache.json", { cache: "no-store" })).json();
        await cache.addAll(files);
      } catch {
        // Development server: files are cached as they are used.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

const isAppFile = (path) => path.startsWith("/assets/") || /\.(svg|png|webmanifest)$/.test(path);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;

  const page = request.mode === "navigate";
  if (!page && !isAppFile(url.pathname)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Built files have a new name whenever they change, so the saved copy is always right.
      if (url.pathname.startsWith("/assets/")) {
        const saved = await cache.match(request);
        if (saved) return saved;
      }
      // The page: the network first, so updates arrive; the saved copy when offline.
      const key = page ? "/" : request;
      try {
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(key, fresh.clone());
        return fresh;
      } catch (err) {
        const saved = await cache.match(key);
        if (saved) return saved;
        throw err;
      }
    })(),
  );
});

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || "Krikbuzz Live", {
      body: data.body,
      tag: data.tag,
      renotify: Boolean(data.tag),
      icon: "/icon-192.png",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      return open ? open.focus() : self.clients.openWindow(event.notification.data.url);
    })(),
  );
});
