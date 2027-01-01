// 빠른 투표 참여 화면(학생·휴대폰). 로그인·번호 없이 접속 코드만으로 들어온다. 주소: /v 또는 /v?c=123456 (QR)
// 흐름: 코드 입력(QR이면 자동) → 서버 함수가 임시 토큰을 준다 → 보기를 누르면 표가 Firestore에 바로 저장(한 번만).
import { Au, F } from '../../core/fb.js';
import { initFirebase } from '../../core/config.js';
import { h } from '../../core/ui.js';
import { CODE_RE } from './model.js';
import { createSfx, soundButton } from '../../core/sfx.js';
import { iconEl } from '../../core/icons.js';

const root = document.getElementById('app');
const qs = new URLSearchParams(location.search);
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 32);
const store = {
  get: (k) => { try { return localStorage.getItem(`poll.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`poll.${k}`, v); } catch { /* 저장 불가(사생활 보호 모드)면 건너뜀 */ } },
};
const device = store.get('device') || rand();
store.set('device', device);

const sfx = createSfx({ defaultMuted: true });   // 학생 기기는 소리를 꺼 둔 채 시작(수업 중 갑자기 울리지 않게). 켜면 이 기기가 기억한다
sfx.arm();   // 첫 누름에 소리 장치를 깨운다
const screen = (...kids) => root.replaceChildren(h('div', { class: 'wc-card' }, h('h1', { class: 'wc-title' }, '빠른 투표'), ...kids.filter(Boolean)));
const say = (text, cls = '') => h('p', { class: `wc-msg ${cls}`, role: 'status' }, text);

let fb = null;
let unsubs = [];
const stopAll = () => { unsubs.forEach((u) => u()); unsubs = []; };

async function join(code) {
  const res = await fetch('/api/poll-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, device }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || '들어가지 못했어요.'), { reason: body.code });
  await Au.setPersistence(fb.auth, Au.browserLocalPersistence);
  await Au.signInWithCustomToken(fb.auth, body.token);
  return body;
}

function formScreen(code = '', msg = '') {
  stopAll();
  const codeIn = h('input', { class: 'wc-code', inputMode: 'numeric', autocomplete: 'off', maxLength: '7', placeholder: '6자리 코드', 'aria-label': '접속 코드', value: code });
  const err = say(msg, 'err');
  const go = h('button', { type: 'button', class: 'btn primary big', onclick: submit }, '들어가기');
  async function submit() {
    sfx.wake();
    const c = codeIn.value.replace(/\D/g, '');
    if (!CODE_RE.test(c)) return void (err.textContent = '코드 6자리를 입력하세요.');
    go.disabled = true;
    err.textContent = '';
    try { const r = await join(c); live(r.wid, c); } catch (e) { go.disabled = false; err.textContent = e.message; }
  }
  codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  screen(h('p', { class: 'wc-help' }, '선생님 화면의 코드를 입력하세요.'), codeIn, err, go);
  codeIn.focus();
}

/** 세션과 내 표를 보면서 화면을 바꾼다: 투표하기 → 투표 완료 → 마감·종료 */
function live(wid, code) {
  stopAll();
  const uid = fb.auth.currentUser.uid;
  let session = null;
  let mine = undefined;   // undefined = 아직 모름, null = 안 냄, 숫자 = 낸 보기 번호
  let sending = false;
  const msg = say('');

  async function vote(i) {
    if (sending || mine != null || session.status !== 'open') return;
    sending = true;
    msg.textContent = '';
    sfx.wake();
    try {
      await F.setDoc(F.doc(fb.db, `pollSessions/${wid}/votes/${uid}`), { choice: i, at: F.serverTimestamp() });
      mine = i;
      sfx.play('done');
    } catch (e) {
      msg.className = 'wc-msg err';
      msg.textContent = e.code === 'permission-denied' ? '지금은 낼 수 없어요. 마감되었거나 이미 투표했어요.' : '보내지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.';
    }
    sending = false;
    draw();
  }

  function draw() {
    if (!session || mine === undefined) return;
    if (session.status === 'ended') return screen(say('투표가 끝났어요. 참여해 줘서 고마워요!'));
    const q = h('p', { class: 'wc-q', 'data-test': 'poll-q' }, session.question);
    if (mine != null) {
      return screen(q, h('p', { class: 'pl-done', 'data-test': 'poll-done' }, iconEl('check', 22), ` 투표했어요: ${session.options[mine]}`),
        say(session.status === 'open' ? '결과는 선생님 화면에서 봐요!' : '마감되었어요. 참여해 줘서 고마워요!'), soundButton(sfx));
    }
    if (session.status !== 'open') return screen(q, say('마감되었어요. 투표하지 못했어요.'));
    screen(q, h('div', { class: 'pl-choices', role: 'group', 'aria-label': '보기' },
      ...session.options.map((t, i) => h('button', { type: 'button', class: `btn pl-opt pl-c${i}`, 'data-choice': String(i), onclick: () => vote(i) }, t))),
    msg, soundButton(sfx));
  }

  const onErr = () => formScreen(code, '연결이 끊겼어요. 다시 들어가 주세요.');
  unsubs.push(F.onSnapshot(F.doc(fb.db, `pollSessions/${wid}`), (s) => { session = s.data(); draw(); }, onErr));
  unsubs.push(F.onSnapshot(F.doc(fb.db, `pollSessions/${wid}/votes/${uid}`), (s) => { mine = s.exists() ? s.data().choice : null; draw(); }, onErr));
}

async function start() {
  try { fb = await initFirebase('poll'); } catch (e) { return screen(say(e.message, 'err')); }
  const code = (qs.get('c') || '').replace(/\D/g, '');
  if (CODE_RE.test(code)) {
    // QR로 들어오면 코드 입력 없이 바로 들어간다(번호를 받지 않으므로 물을 것이 없다)
    screen(say('들어가는 중…'));
    try { const r = await join(code); return live(r.wid, code); } catch (e) { return formScreen(code, e.message); }
  }
  formScreen('');
}
start();
