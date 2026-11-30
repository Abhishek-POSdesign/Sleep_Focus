/* NightShift Audio Service Worker — Cache-First offline shell + safe optional MP3 caching + Range support */

const CACHE_NAME = 'nightshift-audio-v4';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './audio-engine.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

const OPTIONAL_AUDIO = [
  './audio/sleep-drone.mp3',
  './audio/sleep-piano.mp3',
  './audio/focus-alpha.mp3',
  './audio/focus-beta.mp3',
  './audio/loop-rain.mp3',
  './audio/loop-ocean.mp3'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(CORE_ASSETS);

      // Cache optional MP3s individually so missing files never break installation
      await Promise.all(
        OPTIONAL_AUDIO.map(async (url) => {
          try {
            const res = await fetch(url);
            if (res.ok) {
              await cache.put(url, res);
            }
          } catch (_) {}
        })
      );

      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

async function handleRangeResponse(cachedResponse, rangeHeader) {
  const buffer = await cachedResponse.arrayBuffer();
  const match = /^bytes=(\d+)-(\d+)?/.exec(rangeHeader);
  if (!match) return cachedResponse;

  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), buffer.byteLength - 1) : buffer.byteLength - 1;
  const slice = buffer.slice(start, end + 1);

  const headers = new Headers(cachedResponse.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${buffer.byteLength}`);
  headers.set('Content-Length', String(slice.byteLength));
  headers.set('Accept-Ranges', 'bytes');

  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers
  });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  const isMediaOrIcon =
    url.pathname.endsWith('.mp3') ||
    url.pathname.endsWith('.png') ||
    event.request.destination === 'audio';

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // Media & icons: Cache-First with HTTP Range slicing for reliable offline playback
      if (isMediaOrIcon) {
        const cached = await cache.match(event.request, { ignoreSearch: true });
        if (cached) {
          const rangeHeader = event.request.headers.get('range');
          return rangeHeader ? handleRangeResponse(cached, rangeHeader) : cached;
        }
        try {
          const net = await fetch(event.request);
          if (net && net.ok && url.origin === self.location.origin) {
            cache.put(event.request, net.clone()).catch(() => {});
          }
          return net;
        } catch (_) {
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      }

      // App shell (HTML/CSS/JS/manifest): Network-First when online, instant Cache fallback offline
      try {
        const networkRes = await fetch(event.request);
        if (networkRes && networkRes.ok && url.origin === self.location.origin) {
          cache.put(event.request, networkRes.clone()).catch(() => {});
        }
        return networkRes;
      } catch (_) {
        const cached = await cache.match(event.request, { ignoreSearch: true });
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          const fallback = await cache.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    })()
  );
});
