// 웹 푸시 알림 받기(서비스 워커). 앱을 열지 않아도 공지 알림이 뜬다. STAGE8.md.
// Firebase 코드를 쓰지 않고 표준 push 이벤트만 쓴다. 서버(notice-push)가 보내는 data: { title, body, url, nid }.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { const p = e.data ? e.data.json() : {}; d = p.data || p; } catch { /* 글자만 온 경우 */ }
  // 앱이 꺼져 있거나 다른 앱을 보고 있어도(백그라운드) 이 서비스 워커가 깨어나 시스템 알림을 띄운다.
  // 아이폰은 알림을 띄우지 않으면 푸시 권한이 취소되므로 항상 띄운다.
  e.waitUntil(self.registration.showNotification(d.title || '새 공지', {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: d.nid || 'notice',
    renotify: true,                     // 같은 공지의 다시 알림도 소리·진동이 나게
    vibrate: [120, 60, 120],
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) { await c.focus(); if ('navigate' in c) await c.navigate(url).catch(() => {}); return; }
    }
    await self.clients.openWindow(url);
  })());
});
