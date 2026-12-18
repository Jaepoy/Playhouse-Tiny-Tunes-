/* Service worker — Playhouse Tiny Tunes
   Network-first (so new uploads, new MP3s and new artwork show up right away),
   with a cache fallback so the game still opens when offline. */
const CACHE = 'playhouse-tiny-tunes-v4';
const CORE = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;      // never touch WebSocket bridges / other sites

  event.respondWith((async () => {
    try {
      const net = await fetch(req);
      if (net && net.status === 200 && net.type === 'basic') {
        const copy = net.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return net;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const index = await caches.match('./index.html');
        if (index) return index;
      }
      throw err;
    }
  })());
});
