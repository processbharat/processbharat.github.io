// Service worker: makes the app installable and lets it open without internet.
// App files: network first (updates arrive at once), cache as the fallback.
// Video engine (ffmpeg core from the CDN, pinned version) and fonts: cache first.

const CACHE = 'pb-app-v1';
const SHELL = [
  './', 'index.html', 'app.css', 'app.js', 'parse.js', 'plan.js', 'prompts.js', 'diorama.js', 'cutout.js',
  'export.js', 'store.js', 'demo.js', 'sfx.js', 'editor.js', 'styles.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png',
  '../studio/vendor/ffmpeg/index.js', '../studio/vendor/ffmpeg/classes.js', '../studio/vendor/ffmpeg/const.js',
  '../studio/vendor/ffmpeg/errors.js', '../studio/vendor/ffmpeg/types.js', '../studio/vendor/ffmpeg/utils.js',
  '../studio/vendor/ffmpeg/worker.js', '../studio/vendor/util/index.js', '../studio/vendor/util/const.js',
  '../studio/vendor/util/errors.js', '../studio/vendor/util/types.js',
];
const CACHE_FIRST = /(cdn\.jsdelivr\.net\/npm\/@ffmpeg\/core@|unpkg\.com\/@ffmpeg\/core@|fonts\.gstatic\.com|fonts\.googleapis\.com)/;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = req.url;
  if (CACHE_FIRST.test(url)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (new URL(url).origin !== self.location.origin) return;
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))));
});
