/* NightShift Audio Service Worker — Cache-First offline shell + safe optional MP3 caching + Range support */

const CACHE_NAME = 'nightshift-audio-v5';
// Large music files have their own cache, so app updates do not download them again.
// Change this name if one of these files changes.
const MUSIC_CACHE = 'nightshift-music-v1';
const LONG_AUDIO = ['./audio/sleep-deep.mp3'];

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
      await Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== MUSIC_CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

async function handleRangeResponse(cachedResponse, rangeHeader) {
  const match = /^bytes=(\d+)-(\d+)?/.exec(rangeHeader);
  if (!match) return cachedResponse;

  // A blob slice does not copy the whole file into memory for every request
  const blob = await cachedResponse.blob();
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1;
  const slice = blob.slice(start, end + 1);

  const headers = new Headers(cachedResponse.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${blob.size}`);
  headers.set('Content-Length', String(slice.size));
  headers.set('Accept-Ranges', 'bytes');

  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers
  });
}

// Sent by the page: save the long tracks without holding up app installation.
// The page may ask more than once, so only one download runs at a time.
let savingLongAudio = null;

async function saveLongAudio() {
  const cache = await caches.open(MUSIC_CACHE);
  for (const url of LONG_AUDIO) {
    if (await cache.match(url, { ignoreVary: true })) continue;
    try {
      await cache.add(url);
    } catch (_) {}
  }
}

self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'cache-long-audio') return;
  if (!savingLongAudio) savingLongAudio = saveLongAudio().finally(() => { savingLongAudio = null; });
  event.waitUntil(savingLongAudio);
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  const isLongAudio = LONG_AUDIO.some((path) => url.pathname.endsWith(path.slice(1)));
  const isMediaOrIcon =
    url.pathname.endsWith('.mp3') ||
    url.pathname.endsWith('.png') ||
    event.request.destination === 'audio';

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // Media & icons: Cache-First with HTTP Range slicing for reliable offline playback
      if (isMediaOrIcon) {
        // ignoreVary: audio elements send other headers than the request that saved the file
        const cached = await caches.match(event.request, { ignoreSearch: true, ignoreVary: true });
        if (cached) {
          const rangeHeader = event.request.headers.get('range');
          return rangeHeader ? handleRangeResponse(cached, rangeHeader) : cached;
        }
        try {
          const net = await fetch(event.request);
          if (net && net.status === 200 && !isLongAudio && url.origin === self.location.origin) {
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
