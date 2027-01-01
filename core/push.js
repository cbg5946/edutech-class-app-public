// 학부모 기기 푸시 알림 켜기·끄기 (사용자가 버튼을 누른 직후에 불러야 권한 창이 뜬다). STAGE8.md.
// 알림 주소(토큰)는 서버(/api/push-register)에 맡기고, 이 기기에서는 같은 주소를 끌 때 쓰려고만 기억한다.
import { loadMessaging } from './fb.js';
import { friendlyPushError } from './pushhelp.js';

const KEY = 'pushToken';

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** 'off-config'(서버에 키 없음) | 'unsupported' | 'needs-install'(아이폰: 홈 화면에 추가 먼저) | 'denied' | 'on' | 'off' */
export function pushState(ctx) {
  if (!ctx.cfg?.fcmVapidKey) return 'off-config';
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem(KEY) ? 'on' : 'off';
}

async function call(ctx, body) {
  const res = await fetch(ctx.role === 'teacher' ? '/api/teacher-push' : '/api/push-register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `알림 등록 실패 (HTTP ${res.status})`), { code: `push/${res.status}` });
  return out;
}

export async function enablePush(ctx) {
  const state = pushState(ctx);
  if (state === 'needs-install') throw new Error('아이폰은 Safari에서 공유(□↑) → "홈 화면에 추가"를 한 뒤, 홈 화면의 아이콘으로 열어서 켜야 합니다.');
  if (state === 'unsupported' || state === 'off-config') throw new Error('이 기기·브라우저에서는 알림을 켤 수 없습니다.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw Object.assign(new Error(perm === 'denied'
      ? '알림이 차단되어 있습니다. 아래 "허용 방법"을 따라 이 사이트의 알림을 허용해 주세요.'
      : '알림 허용 창이 닫혔거나 주소창에서 조용히 막혔습니다. 아래 "허용 방법"을 확인해 주세요.'), { code: `push/${perm}` });
  }
  let token;
  try {
    const reg = await navigator.serviceWorker.register('/push-sw.js');
    await navigator.serviceWorker.ready;
    const M = await loadMessaging();
    if (!(await M.isSupported())) throw new Error('이 브라우저는 푸시 알림을 지원하지 않습니다.');
    const get = () => M.getToken(M.getMessaging(ctx.app || undefined), { vapidKey: ctx.cfg.fcmVapidKey, serviceWorkerRegistration: reg });
    try { token = await get(); } catch (e) {
      // 처음 한 번 "no active Service Worker"가 나는 경우가 있어 잠깐 기다렸다 한 번만 다시 해 본다
      if (!/service worker/i.test(String(e?.message))) throw e;
      await new Promise((r) => setTimeout(r, 1500));
      token = await get();
    }
  } catch (e) {
    if (/지원하지 않습니다/.test(String(e?.message))) throw e;
    const f = friendlyPushError(e);
    throw Object.assign(new Error(f.message), { code: f.code, cause: e });
  }
  if (!token) throw new Error('알림 주소를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
  await call(ctx, { action: 'register', token });
  localStorage.setItem(KEY, token);
  return true;
}

export async function disablePush(ctx) {
  const token = localStorage.getItem(KEY);
  localStorage.removeItem(KEY);
  if (token) await call(ctx, { action: 'unregister', token }).catch(() => {});
  try {
    const M = await loadMessaging();
    await M.deleteToken(M.getMessaging(ctx.app || undefined));
  } catch { /* 이미 없으면 무시 */ }
}


const REFRESH_KEY = 'pushRefreshedAt';
const WEEK = 7 * 864e5;
/**
 * 알림을 켜 둔 기기의 주소(토큰)를 일주일에 한 번 새로 받아 둔다(브라우저가 주소를 바꾸면 알림이 끊기므로).
 * 학부모 화면을 열 때 조용히 부른다. 실패해도 화면에는 알리지 않는다.
 */
export async function refreshPush(ctx, now = Date.now()) {
  if (pushState(ctx) !== 'on') return false;
  if (now - Number(localStorage.getItem(REFRESH_KEY) || 0) < WEEK) return false;
  const old = localStorage.getItem(KEY);
  try {
    const reg = await navigator.serviceWorker.register('/push-sw.js');
    await navigator.serviceWorker.ready;
    const M = await loadMessaging();
    const token = await M.getToken(M.getMessaging(ctx.app || undefined), { vapidKey: ctx.cfg.fcmVapidKey, serviceWorkerRegistration: reg });
    if (token) {
      await call(ctx, { action: 'register', token });
      if (old && old !== token) await call(ctx, { action: 'unregister', token: old }).catch(() => {});
      localStorage.setItem(KEY, token);
    }
    localStorage.setItem(REFRESH_KEY, String(now));
    return true;
  } catch { return false; }
}

/** 이 보호자의 알림 기기로 테스트 알림(서버가 delay초 기다렸다 보냄). 결과 { sent, failed, devices } */
export async function sendTestPush(ctx, delay = 5) {
  const res = await fetch('/api/push-test', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
    body: JSON.stringify({ delay }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `테스트 알림 실패 (HTTP ${res.status})`), { code: `push/${res.status}` });
  return out;
}
