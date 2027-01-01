// 키트 창(k.html) 전용 서비스 워커. 인터넷에 닿지 않을 때만 core/offline.js가 저장해 둔 파일로 키트를 연다. STAGE22.md.
// 인터넷이 되면 아무것도 바꾸지 않는다(늘 새 파일). 범위가 /k.html이라 다른 화면과 푸시 알림(push-sw.js)에는 관여하지 않는다.
const WAIT_MS = 4000;             // 와이파이는 잡혔는데 답이 없을 때 기다리는 시간
const CONFIG = '/api/config';
const savedClients = new Map();   // 저장본으로 연 창 → 저장소. 그 창의 파일은 끝까지 같은 저장본에서 준다(새 파일과 섞이면 깨진다)

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

/** 다 받은 저장본 가운데 가장 새것 */
async function savedBox() {
  const names = (await caches.keys()).filter((n) => n.startsWith('kits-')).sort().reverse();
  for (const n of names) {
    const box = await caches.open(n);
    if (await box.match(CONFIG)) return box;
  }
  return null;
}

async function openKit(e) {
  const net = fetch(e.request);
  const fromNet = await Promise.race([net.catch(() => null), new Promise((ok) => setTimeout(ok, WAIT_MS, null))]);
  if (fromNet && fromNet.status < 500) return fromNet;
  const box = await savedBox();
  if (!box) return net;
  savedClients.set(e.resultingClientId, box);
  return box.match('/k.html');
}

self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') { e.respondWith(openKit(e)); return; }
  const box = savedClients.get(e.clientId);
  if (!box || e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // 글꼴은 저장하지 않는다. 빈 글꼴 파일을 바로 주어 화면이 기다리지 않게 한다(기기 글꼴로 보인다)
  if (url.hostname === 'fonts.googleapis.com') { e.respondWith(new Response('', { headers: { 'content-type': 'text/css' } })); return; }
  if (url.origin !== self.location.origin && url.hostname !== 'www.gstatic.com') return;   // Firestore·로그인 요청은 그대로
  e.respondWith(box.match(e.request.url).then((r) => r || fetch(e.request)));
});
