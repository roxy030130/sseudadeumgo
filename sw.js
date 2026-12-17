// 오프라인에서도 앱이 열리게 화면 파일만 보관한다. 글과 사진은 Firestore 가 기기에 보관한다.
const CACHE = 'sseudam-4';
const SHELL = ['./', 'style.css', 'config.js', 'phrases.js', 'store.js', 'japanese.js', 'alarm.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/logo.webp'];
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

// 휴대폰 알림 받기
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* 내용이 없어도 알림은 띄워야 한다 */ }
  e.waitUntil(self.registration.showNotification(m.title || '쓰다듬고', {
    body: m.body || '새 소식이 있어요', tag: m.tag, icon: 'icons/icon-192.png', data: { url: m.url || '#/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hash = /^#\//.test(e.notification.data?.url) ? e.notification.data.url : '#/';
  const url = new URL(hash, self.registration.scope).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    open.postMessage({ go: hash });
  })());
});
