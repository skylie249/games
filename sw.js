// 방과후 오락실 서비스 워커
// - index.html(페이지 이동): 네트워크 우선 → 새 게임·NEW 표시가 바로 반영된다. 오프라인이면 캐시로 연다
// - 아이콘·manifest 등 같은 출처 파일: 캐시 우선
// - Google Fonts: 캐시를 먼저 쓰고 뒤에서 새로 받아 둔다
// 파일 구성이 바뀌면 VERSION을 올린다
const VERSION = 'momo-v5';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 페이지 이동은 네트워크 우선
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          // 페이지마다 자기 주소로 저장한다(admin.html이 오락실 첫 화면 캐시를 덮어쓰지 않게)
          if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(url.pathname === '/' ? './index.html' : req, copy)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  // 글꼴은 캐시 먼저, 뒤에서 갱신
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(VERSION).then(async c => {
        const hit = await c.match(req);
        const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }).catch(() => hit);
        return hit || net;
      })
    );
    return;
  }

  // 놀이 시간 스크립트는 항상 새로 받는다(제한 시간 등 설정이 바로 반영되도록)
  if (url.origin === self.location.origin && url.pathname.endsWith('/playtime.js')) {
    e.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }

  // 같은 출처 정적 파일은 캐시 우선
  if (url.origin === self.location.origin) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
  }
  // 다른 출처(각 게임 사이트 등)는 건드리지 않는다
});
