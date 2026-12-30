/* sw.js — 인터넷 없이도 앱이 열리게 앱 파일을 기기에 담아 둠 (사진은 여기 없음, IndexedDB에 있음)
   앱을 고치면 CACHE 이름의 버전을 올려야 새 파일로 바뀐다. */
const CACHE = 'photoist-4cut-v1.1.0';
const FILES = ['./', './index.html', './style.css?v=1.1.0', './store.js?v=1.1.0', './frames.js?v=1.1.0', './app.js?v=1.1.0', './video.js?v=1.1.0', './manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  // 이 앱의 예전 버전 저장분만 지움 (같은 주소의 다른 앱 것은 안 건드림)
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('photoist-4cut-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // 글꼴 등 바깥 파일은 그냥 인터넷으로
  // 먼저 인터넷에서 새로 받고, 안 되면 기기에 담아 둔 것 사용
  e.respondWith(fetch(e.request).then(r => { if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match('./index.html'))));
});
