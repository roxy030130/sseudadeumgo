// 오프라인에서도 앱이 열리게 화면 파일만 보관한다. 글과 사진은 Firestore 가 기기에 보관한다.
const CACHE = 'sseudam-3';
const SHELL = ['./', 'style.css', 'config.js', 'phrases.js', 'store.js', 'japanese.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/logo.webp'];
const LIBS = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sseudam-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const save = async (res) => {
    if (res.ok || res.type === 'opaque') (await caches.open(CACHE)).put(e.request, res.clone());
    return res;
  };
  if (url.origin === location.origin) {
    // 새 버전을 먼저 받고, 안 되면 보관해 둔 것을 쓴다.
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(save)
      .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
  } else if (LIBS.includes(url.host)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(save)));
  }
});
