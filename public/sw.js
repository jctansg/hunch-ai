/*
 * Hunch AI service worker.
 *
 * The site is fully static, so the worker only keeps the core pages and
 * assets available offline: network-first for same-origin requests with a
 * cached fallback. Network-first means a fresh deployment can never get stuck
 * behind an older cached script, style or page; the cache is only used when
 * the network fails. AI requests and the contact form go to other origins and
 * are never cached or intercepted.
 */
const CACHE = 'hunch-ai-v3';
const CORE = [
  './',
  './manifest.webmanifest',
  './favicon.svg',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './og-image.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/**
 * Fetch from the network first and cache only successful responses. When the
 * network is unavailable, fall back to the cache (and for navigations to the
 * app shell at './').
 * @param {Request} request
 * @param {string} [fallback]
 * @returns {Promise<Response>}
 */
async function networkFirst(request, fallback) {
  try {
    const res = await fetch(request);
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
    }
    return res;
  } catch (err) {
    const hit = await caches.match(request);
    if (hit) return hit;
    if (fallback) {
      const shell = await caches.match(fallback);
      if (shell) return shell;
    }
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept Vite's dev modules (the worker is only registered in
  // production builds, but skip them anyway so a stale registration cannot
  // serve old source files during development).
  if (
    url.pathname.includes('/src/') ||
    url.pathname.includes('/@vite/') ||
    url.pathname.includes('/@id/') ||
    url.pathname.includes('/node_modules/')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, './'));
    return;
  }

  event.respondWith(networkFirst(request));
});
