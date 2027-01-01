// 교사 화면 잠금: 정한 시간 동안 움직임·입력이 없으면 잠그고, PIN(4~6자리 숫자)으로 푼다. 사이드바의 🔒 버튼으로 바로 잠글 수도 있다.
// 설정: lockPrefs/{교사 uid} = { pinHash, minutes, updatedAt }. PIN 원문은 저장하지 않는다(uid를 섞은 SHA-256).
// 잠긴 상태는 이 기기(localStorage)에 기억해 새로고침해도 잠겨 있다. 화면 가리개이며 보안 경계는 아니다(실제 보호는 로그인·규칙).
import { iconEl } from './icons.js';
import { h } from './ui.js';
import { track } from './errors.js';

export const MINUTE_CHOICES = [0, 1, 3, 5, 10, 15, 30, 60];
export const DEFAULT_MINUTES = 10;
const EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
const lockedKey = (uid) => `locked:${uid}`;

// ----- 순수 함수 (tests/unit.test.mjs) -----
export const validPin = (pin) => /^[0-9]{4,6}$/.test(String(pin ?? ''));
export async function pinHash(uid, pin) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${uid}:${pin}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** 저장된 값 → 실제로 쓸 분(PIN이 없으면 자동 잠금 끔) */
export function effectiveMinutes(prefs) {
  if (!prefs?.pinHash) return 0;
  const m = Number(prefs.minutes ?? DEFAULT_MINUTES);
  return MINUTE_CHOICES.includes(m) ? m : DEFAULT_MINUTES;
}

// ----- 저장 -----
export async function loadLockPrefs(ctx) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'lockPrefs', ctx.user.uid));
  return s.data() || {};
}
export async function saveLockPrefs(ctx, patch) {
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'lockPrefs', ctx.user.uid), { ...patch, updatedAt: ctx.F.serverTimestamp() }, { merge: true });
  Object.assign(state.prefs, patch);
  restartTimer();
}

// ----- 실행 -----
/** 가림막은 <dialog>의 맨 위 층에 띄운다. div로 덮으면 이미 열린 대화창(일정 창 등)이 그 위에 남아 내용이 보이고 PIN도 못 넣는다 */
function curtain(attrs, ...body) { return h('dialog', { class: 'lock-screen', ...attrs }, ...body); }

const state = { ctx: null, prefs: {}, timer: null, last: 0, overlay: null, stop: null, onLogout: null, auto: true };

function restartTimer() {
  clearInterval(state.timer);
  state.timer = null;
  const min = effectiveMinutes(state.prefs);
  if (!min || !state.ctx || !state.auto) return;
  state.last = Date.now();
  // 1초마다 검사: 잠자기·탭 전환 뒤에도 지난 시간을 바로 반영한다
  state.timer = setInterval(() => { if (!state.overlay && Date.now() - state.last >= min * 60e3) lockNow('자동'); }, 1000);
}

/** 교사 로그인 뒤 한 번. onLogout: 잠금 화면의 "로그아웃" */
/** auto:false = 움직임이 없어도 자동으로 잠그지 않는다(프로젝터에 띄워 둔 키트 창. 버튼·다른 창에서 잠근 것은 그대로 따른다) */
export async function startLock(ctx, { onLogout, auto = true } = {}) {
  stopLock();
  state.auto = auto;
  state.ctx = ctx;
  state.onLogout = onLogout;
  state.stop = new AbortController();
  for (const ev of EVENTS) window.addEventListener(ev, () => { state.last = Date.now(); }, { passive: true, capture: true, signal: state.stop.signal });
  if (localStorage.getItem(lockedKey(ctx.user.uid))) showOverlay();
  const { signal } = state.stop;
  try { state.prefs = await loadLockPrefs(ctx); } catch (e) {
    // 인터넷이 끊긴 채 열린 키트 창: 오류를 띄우지 않고, 연결되면 다시 읽는다
    if (!ctx.cfg?.saved) ctx.reportError(e, '잠금 설정 읽기');
    window.addEventListener('online', async () => { if (await pinReady(ctx) && !signal.aborted) restartTimer(); }, { signal });
  }
  restartTimer();
}

export function stopLock() {
  clearInterval(state.timer);
  state.timer = null;
  state.stop?.abort();
  state.stop = null;
  state.overlay?.remove();
  state.overlay = null;
  state.ctx = null;
}

export const hasPin = () => !!state.prefs.pinHash;

/** PIN이 정해져 있는가(아직 못 읽었으면 읽어 본다) */
export async function pinReady(ctx) {
  if (!state.prefs.pinHash) { try { Object.assign(state.prefs, await loadLockPrefs(ctx)); } catch { /* 읽기 실패는 없는 것으로 */ } }
  return !!state.prefs.pinHash;
}

/** 민감한 화면을 열기 전에 PIN을 한 번 더 묻는다. 맞으면 true, 취소하면 false. 화면 잠금과 같은 PIN을 쓴다. */
export async function confirmPin(ctx, message = 'PIN을 입력하세요') {
  if (!(await pinReady(ctx))) return false;
  return new Promise((resolve) => {
    const pin = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '6', autocomplete: 'off', id: 'pin-confirm-input', 'aria-label': 'PIN', placeholder: 'PIN 4~6자리' });
    const msg = h('p', { class: 'warn-text', role: 'status' });
    const done = (ok) => { overlay.remove(); resolve(ok); };
    const form = h('form', { class: 'lock-form', onsubmit: async (e) => {
      e.preventDefault();
      if (!validPin(pin.value)) { msg.textContent = '숫자 4~6자리를 넣으세요.'; return; }
      if ((await pinHash(ctx.user.uid, pin.value)) !== state.prefs.pinHash) { msg.textContent = 'PIN이 맞지 않습니다.'; pin.value = ''; return; }
      done(true);
    } }, pin, h('button', { type: 'submit', class: 'btn primary big', id: 'pin-confirm-ok' }, '확인'), msg);
    const overlay = curtain({ id: 'pin-confirm', 'aria-label': 'PIN 확인', onclose: () => done(false) },
      h('div', { class: 'lock-box card' }, h('div', { class: 'lock-icon', 'aria-hidden': 'true' }, iconEl('key', 48)), h('h1', {}, message), form,
        h('button', { type: 'button', class: 'btn ghost small', id: 'pin-confirm-cancel', onclick: () => done(false) }, '취소')));
    document.body.append(overlay);
    overlay.showModal();
    setTimeout(() => pin.focus(), 0);
  });
}

/** 🔒 버튼·자동 잠금. PIN이 없으면 설정으로 안내한다. */
export function lockNow(why = '버튼') {
  const ctx = state.ctx;
  if (!ctx) return false;
  if (!hasPin()) {
    ctx.toast('먼저 설정에서 잠금 PIN을 정하세요.', { type: 'warn', ms: 4000 });
    location.hash = '#/settings';
    return false;
  }
  localStorage.setItem(lockedKey(ctx.user.uid), '1');
  track(`화면 잠금(${why})`);
  showOverlay();
  return true;
}

function showOverlay() {
  if (state.overlay) return;
  const ctx = state.ctx;
  const pin = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '6', autocomplete: 'off', 'aria-label': '잠금 PIN', placeholder: 'PIN 4~6자리' });
  const msg = h('p', { class: 'warn-text', role: 'status' });
  const form = h('form', { class: 'lock-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!validPin(pin.value)) { msg.textContent = '숫자 4~6자리를 넣으세요.'; return; }
    if (!(await pinReady(ctx))) { msg.textContent = '인터넷이 끊겨 PIN을 확인할 수 없습니다. 열려 있는 학급 앱 창에서 잠금을 풀거나, 연결된 뒤 다시 눌러 주세요.'; return; }
    if ((await pinHash(ctx.user.uid, pin.value)) !== state.prefs.pinHash) {
      msg.textContent = 'PIN이 맞지 않습니다.';
      pin.value = '';
      return;
    }
    localStorage.removeItem(lockedKey(ctx.user.uid));
    state.overlay?.remove();
    state.overlay = null;
    state.last = Date.now();
    document.body.classList.remove('locked');
    track('잠금 해제');
  } }, pin, h('button', { type: 'submit', class: 'btn primary big' }, '풀기'), msg);
  const overlay = state.overlay = curtain({ id: 'lock-screen', 'aria-label': '화면 잠김',
    oncancel: (e) => e.preventDefault(),
    onclose: () => { if (state.overlay === overlay) overlay.showModal(); } },
    h('div', { class: 'lock-box card' },
      h('div', { class: 'lock-icon', 'aria-hidden': 'true' }, iconEl('lock', 48)),
      h('h1', {}, '화면이 잠겼습니다'),
      form,
      h('button', { type: 'button', class: 'btn ghost small', onclick: () => {
        // PIN을 잊었을 때: 로그아웃 후 Google로 다시 로그인하면 풀린다
        localStorage.removeItem(lockedKey(ctx.user.uid));
        state.onLogout?.();
      } }, 'PIN을 잊었어요(로그아웃)')));
  document.body.append(overlay);
  overlay.showModal();   // Esc로 닫혀도(브라우저가 두 번째 Esc는 막지 못하게 함) onclose에서 다시 띄운다
  document.body.classList.add('locked');
  setTimeout(() => pin.focus(), 0);
}

/** 설정 화면 카드 */
export function lockSettingsCard(ctx) {
  const minutes = h('select', { 'aria-label': '자동 잠금 시간', id: 'lock-minutes' },
    MINUTE_CHOICES.map((m) => h('option', { value: String(m) }, m ? `${m}분` : '끄기')));
  const pin1 = h('input', { type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', 'aria-label': '새 PIN', placeholder: '숫자 4~6자리' });
  const pin2 = h('input', { type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', 'aria-label': '새 PIN 확인', placeholder: '한 번 더' });
  const status = h('p', { class: 'muted small', id: 'lock-status' });
  const draw = (p) => {
    minutes.value = String(MINUTE_CHOICES.includes(Number(p.minutes ?? DEFAULT_MINUTES)) ? Number(p.minutes ?? DEFAULT_MINUTES) : DEFAULT_MINUTES);
    status.textContent = p.pinHash ? `PIN이 정해져 있습니다. ${effectiveMinutes(p) ? `${effectiveMinutes(p)}분 동안 움직임·입력이 없으면 잠깁니다.` : '자동 잠금은 꺼져 있습니다(버튼으로만 잠금).'}` : 'PIN이 없어 잠금을 쓸 수 없습니다. PIN을 먼저 정하세요.';
  };
  loadLockPrefs(ctx).then((p) => { Object.assign(state.prefs, p); draw(p); }).catch((e) => ctx.reportError(e, '잠금 설정 읽기'));
  const savePin = h('button', { type: 'button', class: 'btn', id: 'lock-save-pin', onclick: async () => {
    if (!validPin(pin1.value)) return ctx.toast('PIN은 숫자 4~6자리입니다.', { type: 'warn' });
    if (pin1.value !== pin2.value) return ctx.toast('두 PIN이 다릅니다.', { type: 'warn' });
    try {
      await saveLockPrefs(ctx, { pinHash: await pinHash(ctx.user.uid, pin1.value), minutes: Number(minutes.value) });
      pin1.value = ''; pin2.value = '';
      draw(state.prefs);
      ctx.toast('PIN을 저장했습니다.');
    } catch (e) { ctx.reportError(e, 'PIN 저장'); }
  } }, 'PIN 저장');
  minutes.addEventListener('change', async () => {
    try { await saveLockPrefs(ctx, { minutes: Number(minutes.value) }); draw(state.prefs); ctx.toast('자동 잠금 시간을 저장했습니다.'); } catch (e) { ctx.reportError(e, '잠금 시간 저장'); }
  });
  return h('section', { class: 'card', id: 'lock-settings' }, h('h2', {}, '화면 잠금'),
    h('p', { class: 'muted small' }, '교사 화면만 잠깁니다. 잠기면 PIN으로 풉니다. PIN을 잊으면 잠금 화면에서 로그아웃 후 Google로 다시 로그인하세요.'),
    h('label', { class: 'block' }, '자동 잠금', minutes),
    h('div', { class: 'row wrap' }, h('label', {}, '새 PIN ', pin1), h('label', {}, '확인 ', pin2), savePin),
    status);
}
