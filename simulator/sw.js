const cachePrefix = 'ke3-simulator-shell-';
const cacheName = `${cachePrefix}3`;
const home = self.registration.scope;
const shell = new Set([
  './', './index.html', './simulator.css?v=1.0.11', './course-editor.css',
  './cues.js', './course-storage.js', './simulator.js?v=1.0.9', './light-dial.js',
  './course-editor.js', './web-app.js', './manifest.webmanifest',
  './assets/road-poster.jpg', './assets/wheel.png', './assets/dashboard-plate.png',
  './icons/app-180.png', './icons/app-192.png', './icons/app-512.png',
].map((path) => new URL(path, home).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll([...shell])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  const navigation = request.mode === 'navigate' && (url.href.split('?')[0] === home ||
    url.href.split('?')[0] === new URL('index.html', home).href);
  if (!navigation && !shell.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const key = navigation ? home : request;
    try {
      const response = await fetch(request);
      if (response.ok) {
        await cache.put(key, response.clone()).catch(() => {});
        return response;
      }
      return await cache.match(key) ?? response;
    } catch {
      return await cache.match(key) ?? Response.error();
    }
  })());
});
