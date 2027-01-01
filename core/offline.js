// 인터넷이 끊겨도 열리는 키트. 교사가 로그인하면 아래 파일을 이 기기에 한 벌 저장해 두고, 키트 창(k.html)이 인터넷에 닿지 않을 때만
// kit-sw.js가 그 저장본을 내준다. 인터넷이 되면 늘 새 파일을 쓴다. 학생·학부모 화면과 교사의 다른 화면은 저장하지 않는다. STAGE22.md.

/** 인터넷 없이 되는 키트. 자리(저장된 자리표)·워드클라우드·퀴즈(학생 참여)는 인터넷이 필요해 넣지 않는다 */
export const OFFLINE_KITS = ['timer', 'draw', 'roulette', 'scoreboard', 'prize'];

/** 키트 창이 쓰는 파일 전부. 빠진 것이 있으면 tests/offline.test.mjs가 알려 준다 */
export const FILES = [
  'k.html', 'styles/base.css', 'styles/design.css', 'core/themeboot.js', 'core/guard.js',
  ...['accounts', 'ask', 'audience', 'auth', 'backup', 'config', 'dirty', 'errors', 'fb', 'icons', 'kitentry', 'kitrun', 'loadmore', 'lock', 'offline', 'picklist', 'privacymodel', 'qr', 'roster', 'sfx', 'router', 'theme', 'ui'].map((n) => `core/${n}.js`),
  'core/vendor/qrcode.js',
  ...OFFLINE_KITS.map((n) => `features/kits/${n}.js`), 'features/kits/roulette.css', 'features/kits/prize.css',
].map((p) => `/${p}`);
const SDK = ['app', 'auth', 'firestore'];

const PREFIX = 'kits-';            // 저장소 이름 = kits-{저장한 시각}
const CONFIG = '/api/config';      // 맨 마지막에 넣는다. 이것이 있어야 다 받은 저장본이다(kit-sw.js도 같은 이름을 쓴다)
const FRESH_MS = 6 * 3600e3;
const TEACHER = 'kitTeacher';

export const canKeepKits = () => 'serviceWorker' in navigator && 'caches' in window;

/** 가장 최근 저장 시각(없으면 0) */
export const savedAt = (names) => Math.max(0, ...names.filter((n) => n.startsWith(PREFIX)).map((n) => Number(n.slice(PREFIX.length)) || 0));

/** 저장본을 새로 받는다. 6시간 안에 빠짐없이 받았으면 그대로 둔다. 하나라도 못 받으면 예전 저장본을 지킨다(새것과 옛것이 섞이지 않게 통째로 바꾼다) */
export async function keepKits(cfg, sdkVersion, { now = Date.now() } = {}) {
  if (!canKeepKits()) return false;
  await navigator.serviceWorker.register('/kit-sw.js', { scope: '/k.html' });   // 이 범위라서 다른 화면과 푸시 알림(push-sw.js)에는 관여하지 않는다
  const urls = [...FILES, ...SDK.map((n) => `https://www.gstatic.com/firebasejs/${sdkVersion}/firebase-${n}.js`)];
  const last = savedAt(await caches.keys());
  if (now - last < FRESH_MS) {
    const box = await caches.open(PREFIX + last);
    if ((await Promise.all([...urls, CONFIG].map((u) => box.match(u)))).every(Boolean)) return false;   // 새 배포로 파일이 늘었으면 6시간을 기다리지 않고 새로 받는다
  }
  const got = await Promise.all(urls.map(async (url) => {
    const res = await fetch(url, url.startsWith('/') ? { cache: 'no-cache' } : {});
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return [url, new Response(await res.blob(), { headers: { 'content-type': res.headers.get('content-type') } })];
  }));
  const name = PREFIX + now;
  const box = await caches.open(name);
  try {
    for (const [url, res] of got) await box.put(url, res);
    await box.put(CONFIG, new Response(JSON.stringify({ ...cfg, saved: true }), { headers: { 'content-type': 'application/json' } }));
  } catch (e) { await caches.delete(name); throw e; }   // 저장 공간 부족 등
  for (const n of await caches.keys()) if (n.startsWith(PREFIX) && n !== name) await caches.delete(n);
  return true;
}

// ----- 이 기기의 교사 표시와 번호 목록(제비뽑기용). 번호와 활성 여부만 남기고, 로그아웃하면 지운다 -----
export function rememberTeacher(uid, roster) {
  try { localStorage.setItem(TEACHER, JSON.stringify({ uid, roster: roster.map(({ sid, number, active }) => ({ sid, number, active })) })); } catch { /* 저장 공간이 없으면 오프라인 제비뽑기만 못 쓴다 */ }
}
export function savedTeacher() {
  try { const v = JSON.parse(localStorage.getItem(TEACHER)); return v?.uid && Array.isArray(v.roster) ? v : null; } catch { return null; }
}
export const forgetTeacher = () => localStorage.removeItem(TEACHER);
