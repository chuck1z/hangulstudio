// Keeps edge-tts audio in this browser so it plays instantly and offline.
// Two caches: "kept" holds audio the learner downloaded for saved words and
// examples, with no limit; "played" holds anything else played, oldest out.
const KEPT = 'hs-audio-kept';
const PLAYED = 'hs-audio-played';
const MAX_PLAYED = 800;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname !== '/api/tts') return;
  event.respondWith(audio(event.request, url));
});

// Media elements ask for byte ranges, and Safari will not play a full reply to a range request.
async function respond(response, request) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) return response;
  const body = await response.blob();
  const start = range[1] ? Number(range[1]) : Math.max(0, body.size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), body.size - 1) : body.size - 1;
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': 'audio/mpeg', 'Content-Range': `bytes ${start}-${end}/${body.size}`, 'Content-Length': String(end - start + 1) },
  });
}

async function audio(request, url) {
  // The cache key ignores headers, so a range request and a plain one share it.
  const key = url.href;
  const hit = (await caches.match(key, { cacheName: KEPT })) || (await caches.match(key, { cacheName: PLAYED }));
  if (hit) return respond(hit, request);

  const response = await fetch(key);
  if (response.ok && (response.headers.get('content-type') || '').startsWith('audio/')) {
    const cache = await caches.open(PLAYED);
    await cache.put(key, response.clone());
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_PLAYED)).map((k) => cache.delete(k)));
  }
  return respond(response, request);
}
