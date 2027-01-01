// 워드클라우드 참여 화면(학생·휴대폰). 로그인 없이 접속 코드 + 내 번호만으로 들어온다. 주소: /w 또는 /w?c=123456 (QR)
// 흐름: 코드·번호 입력 → 서버 함수가 참여 신청을 만들고 임시 토큰을 준다 → 교사가 승인하면 단어 입력 → 단어는 Firestore에 바로 저장(빠르게).
import { A, Au, F } from '../../core/fb.js';
import { initFirebase } from '../../core/config.js';
import { h } from '../../core/ui.js';
import { normWord, normNumber, numberLabel, isBad, CODE_RE, WORD_MAX } from './model.js';
import { ask } from '../../core/ask.js';

const root = document.getElementById('app');
const qs = new URLSearchParams(location.search);
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 32);
const store = {
  get: (k) => { try { return localStorage.getItem(`wc.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`wc.${k}`, v); } catch { /* 저장 불가(사생활 보호 모드)면 건너뜀 */ } },
};
const device = store.get('device') || rand();
store.set('device', device);

let leaveCode = null;   // 들어와 있는 동안의 접속 코드. 있으면 화면 아래에 "나가기"를 보여 준다
const screen = (...kids) => root.replaceChildren(h('div', { class: 'wc-card' }, h('h1', { class: 'wc-title' }, '워드클라우드'), ...kids.filter(Boolean),
  leaveCode && h('button', { type: 'button', class: 'btn ghost small wc-leave', 'data-test': 'wc-leave', onclick: () => leave(leaveCode) }, '나가기 (다른 코드로 들어가기)')));
const say = (text, cls = '') => h('p', { class: `wc-msg ${cls}`, role: 'status' }, text);

let fb = null;
let unsubs = [];
const stopAll = () => { unsubs.forEach((u) => u()); unsubs = []; };

async function join(code, number) {
  const res = await fetch('/api/wc-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, number, device }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || '들어가지 못했어요.'), { reason: body.code });
  await Au.setPersistence(fb.auth, Au.browserLocalPersistence);
  await Au.signInWithCustomToken(fb.auth, body.token);
  return body;
}

/** 나가기: 서버에서 이 기기의 참여 기록·번호를 지우고, 이 기기에 저장된 번호·로그인을 잊은 뒤 처음 화면으로 */
async function leave(code) {
  if (!(await ask('나갈까요? 번호가 지워지고, 다른 코드나 번호로 다시 들어올 수 있어요.', { ok: '나가기' }))) return;
  try { await fetch('/api/wc-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'leave', code, device }) }); } catch { /* 못 알려도 이 기기에서는 나간다 */ }
  store.set(`me.${code}`, '');
  store.set('code', '');
  stopAll();   // 로그아웃으로 읽기 권한이 사라지기 전에 구독부터 끊는다
  try { await Au.signOut(fb.auth); } catch { /* 이미 로그아웃 */ }
  formScreen();
}

function formScreen(code = '', msg = '', number = '') {
  stopAll();
  leaveCode = null;
  const codeIn = h('input', { class: 'wc-code', inputMode: 'numeric', autocomplete: 'off', maxLength: '7', placeholder: '6자리 코드', 'aria-label': '접속 코드', value: code });
  const nickIn = h('input', { class: 'wc-nick', inputMode: 'numeric', autocomplete: 'off', maxLength: '2', placeholder: '내 번호 (1~99)', 'aria-label': '내 번호', value: number });
  const err = say(msg, 'err');
  const go = h('button', { type: 'button', class: 'btn primary big', onclick: submit }, '들어가기');
  async function submit() {
    const c = codeIn.value.replace(/\D/g, '');
    const n = normNumber(nickIn.value);
    if (!CODE_RE.test(c)) return void (err.textContent = '코드 6자리를 입력하세요.');
    if (!n) return void (err.textContent = '내 번호를 입력하세요.');
    go.disabled = true;
    err.textContent = '';
    try {
      const r = await join(c, n);
      store.set('code', c);
      store.set(`me.${c}`, String(r.nick));
      live(r.wid, c);
    } catch (e) {
      go.disabled = false;
      err.textContent = e.message;
    }
  }
  for (const i of [codeIn, nickIn]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  screen(h('p', { class: 'wc-help' }, '선생님 화면의 코드를 입력하세요.'), codeIn, nickIn, err, go);
  (code ? nickIn : codeIn).focus();
}

/** 승인 기다림 → 단어 입력 → 마감·종료 화면을 세션·내 참여 문서에 맞춰 바꾼다 */
function live(wid, code) {
  stopAll();
  leaveCode = code;
  const uid = fb.auth.currentUser.uid;
  let session = null;
  let me = null;
  const sentKey = `sent.${wid}`;
  let sent = Number(store.get(sentKey)) || 0;

  const draw = () => {
    if (!session || !me) return;
    if (session.status === 'ended') return screen(say('활동이 끝났어요. 참여해 줘서 고마워요!'));
    if (me.status === 'rejected') {
      return screen(say('선생님이 이 번호를 받지 않았어요. 번호를 확인하고 다시 신청해 보세요.', 'err'),
        h('button', { type: 'button', class: 'btn primary big', onclick: () => formScreen(code, '', '') }, '번호 다시 쓰기'));
    }
    if (me.status === 'pending') {
      return screen(h('p', { class: 'wc-q' }, session.question), say(`${me.nick}, 선생님이 승인하면 시작해요. 잠깐만 기다려 주세요…`));
    }
    if (session.status === 'lobby') {
      return screen(h('p', { class: 'wc-q' }, session.question), h('p', { class: 'wc-who' }, `내 번호: ${me.nick}`),
        say('입장했어요! 선생님이 시작하면 단어를 낼 수 있어요. 화면을 켜 둔 채로 기다려 주세요.'));
    }
    form();
  };

  const input = h('input', { class: 'wc-word', autocomplete: 'off', maxLength: String(WORD_MAX), placeholder: '단어를 써 보세요', 'aria-label': '단어' });
  const msg = say('');
  const btn = h('button', { type: 'button', class: 'btn primary big', onclick: send }, '보내기');
  const left = h('p', { class: 'wc-left' });
  function form() {
    const closed = session.status !== 'open';
    const remain = Math.max(0, session.max - sent);
    left.textContent = closed ? '' : `남은 횟수 ${remain}번`;
    input.disabled = btn.disabled = closed || remain === 0;
    if (closed) msg.textContent = '마감되었어요. 참여해 줘서 고마워요!';
    else if (remain === 0) msg.textContent = '모두 보냈어요. 선생님 화면을 봐요!';
    if (!root.contains(input)) {
      screen(h('p', { class: 'wc-q' }, session.question), h('p', { class: 'wc-who' }, `내 번호: ${me.nick}`), input, msg, btn, left);
      if (!input.disabled) input.focus();
    }
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });

  async function send() {
    const text = normWord(input.value);
    if (!text) return void (msg.textContent = '단어를 입력하세요.');
    if (isBad(text)) return void (msg.textContent = '쓸 수 없는 말이에요. 다른 단어를 써 주세요.');
    if (session.status !== 'open' || sent >= session.max) return;
    btn.disabled = true;
    msg.textContent = '';
    // 칸 번호 0..max-1을 차례로 쓴다. 이미 쓴 칸(기록이 지워진 기기)이면 다음 칸으로 넘어간다.
    let ok = false;
    for (let i = sent; i < session.max && !ok; i++) {
      try {
        await F.setDoc(F.doc(fb.db, `wcSessions/${wid}/words/${uid}_${i}`), { gid: uid, text, at: F.serverTimestamp() });
        ok = true;
        sent = i + 1;
        store.set(sentKey, String(sent));
      } catch (e) {
        if (e.code !== 'permission-denied') { msg.textContent = '보내지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.'; break; }
        if (session.status !== 'open') break;
        sent = i + 1;   // 이미 쓴 칸일 수 있다 → 다음 칸
      }
    }
    if (ok) {
      input.value = '';
      msg.textContent = '보냈어요! ✓';
    } else if (!msg.textContent) msg.textContent = '지금은 보낼 수 없어요.';
    form();
    if (!input.disabled) input.focus();
  }

  const onErr = () => formScreen(code, '연결이 끊겼어요. 다시 들어가 주세요.');
  unsubs.push(F.onSnapshot(F.doc(fb.db, `wcSessions/${wid}`), (s) => { session = s.data(); draw(); }, onErr));
  unsubs.push(F.onSnapshot(F.doc(fb.db, `wcSessions/${wid}/members/${uid}`), (s) => { me = s.data(); draw(); }, onErr));
}

async function start() {
  try {
    fb = await initFirebase('wc');
  } catch (e) {
    return screen(say(e.message, 'err'));
  }
  const code = (qs.get('c') || '').replace(/\D/g, '');
  const saved = store.get(`me.${code}`);
  if (CODE_RE.test(code) && saved) {
    // 같은 기기에 이 코드로 들어간 기록이 있다 → 조용히 이어 들어가지 않고 먼저 물어본다(번호가 서버에 남아 있어서 새로 쓴 번호는 무시되기 때문)
    leaveCode = null;
    return screen(h('p', { class: 'wc-help' }, `이 기기에서 ${saved}으로 들어간 적이 있어요.`),
      h('button', { type: 'button', class: 'btn primary big', 'data-test': 'wc-resume', onclick: async () => {
        try { const r = await join(code, parseInt(saved, 10)); live(r.wid, code); } catch (e) { formScreen(code, e.message, ''); }
      } }, `${saved}으로 이어서 하기`),
      h('button', { type: 'button', class: 'btn big', 'data-test': 'wc-fresh', onclick: async () => {
        try { await fetch('/api/wc-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'leave', code, device }) }); } catch { /* 못 알려도 새로 시작 */ }
        store.set(`me.${code}`, '');
        formScreen(code);
      } }, '다른 번호로 새로 들어가기'));
  }
  formScreen(CODE_RE.test(code) ? code : '');
}
start();
