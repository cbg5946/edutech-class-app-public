// 실시간 퀴즈 참여 화면(학생·휴대폰). 로그인 없이 접속 코드 + 내 번호만으로 들어온다. 주소: /q 또는 /q?c=123456 (QR)
// 흐름: 코드·번호 → 서버 함수가 참여 신청·임시 토큰 → 교사 승인 → 문제마다 보기 고르기(Firestore에 바로 저장) → 정답·점수·순위 보기.
// 정답은 학생 기기에 오지 않는다(교사가 정답을 공개할 때 번호만 올라온다). 설계: STAGE19.md
import { Au, F } from '../../core/fb.js';
import { initFirebase } from '../../core/config.js';
import { h } from '../../core/ui.js';
import { normNumber } from '../wordcloud/model.js';
import { SHAPES } from './model.js';
import { ask } from '../../core/ask.js';

const root = document.getElementById('app');
const qs = new URLSearchParams(location.search);
const CODE_RE = /^[0-9]{6}$/;
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 32);
const store = {
  get: (k) => { try { return localStorage.getItem(`qz.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`qz.${k}`, v); } catch { /* 저장 불가(사생활 보호 모드)면 건너뜀 */ } },
};
const device = store.get('device') || rand();
store.set('device', device);

let leaveCode = null;   // 들어와 있는 동안의 접속 코드. 있으면 화면 아래에 "나가기"를 보여 준다
const screen = (...kids) => root.replaceChildren(h('div', { class: 'qz-card' }, h('h1', { class: 'qz-title' }, '퀴즈 대결'), ...kids.filter(Boolean),
  leaveCode && h('button', { type: 'button', class: 'btn ghost small qz-leave', 'data-test': 'qz-leave', onclick: () => leave(leaveCode) }, '나가기 (다른 코드로 들어가기)')));
const say = (text, cls = '') => h('p', { class: `qz-msg ${cls}`, role: 'status' }, text);

let fb = null;
let unsubs = [];
let tick = null;
const stopAll = () => { unsubs.forEach((u) => u()); unsubs = []; clearInterval(tick); tick = null; };

async function join(code, number) {
  const res = await fetch('/api/qz-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, number, device }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || '들어가지 못했어요.'), { reason: body.code });
  await Au.setPersistence(fb.auth, Au.browserLocalPersistence);
  await Au.signInWithCustomToken(fb.auth, body.token);
  return body;
}

/** 나가기: 서버에서 이 기기의 참여 기록·번호를 지우고, 이 기기에 저장된 번호·로그인을 잊은 뒤 처음 화면으로 */
async function leave(code) {
  if (!(await ask('나갈까요? 번호가 지워지고, 다른 코드나 번호로 다시 들어올 수 있어요.', { ok: '나가기' }))) return;
  try { await fetch('/api/qz-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'leave', code, device }) }); } catch { /* 못 알려도 이 기기에서는 나간다 */ }
  store.set(`me.${code}`, '');
  store.set('code', '');
  stopAll();   // 로그아웃으로 읽기 권한이 사라지기 전에 구독부터 끊는다
  try { await Au.signOut(fb.auth); } catch { /* 이미 로그아웃 */ }
  formScreen();
}

function formScreen(code = '', msg = '', number = '') {
  stopAll();
  leaveCode = null;
  const codeIn = h('input', { class: 'qz-code', inputMode: 'numeric', autocomplete: 'off', maxLength: '7', placeholder: '6자리 코드', 'aria-label': '접속 코드', value: code });
  const nickIn = h('input', { class: 'qz-nick', inputMode: 'numeric', autocomplete: 'off', maxLength: '2', placeholder: '내 번호 (1~99)', 'aria-label': '내 번호', value: number });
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
      live(r.qid, c);
    } catch (e) {
      go.disabled = false;
      err.textContent = e.message;
    }
  }
  for (const i of [codeIn, nickIn]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  screen(h('p', { class: 'qz-help' }, '선생님 화면의 코드를 입력하세요.'), codeIn, nickIn, err, go);
  (code ? nickIn : codeIn).focus();
}

function live(qid, code) {
  stopAll();
  leaveCode = code;
  const uid = fb.auth.currentUser.uid;
  let s = null;          // 판(세션) 문서
  let me = null;         // 내 참여 문서
  let sc = null;         // 내 점수 문서
  let gone = false;
  let shown = -2;        // 지금 화면에 그린 문제 번호
  let deadline = 0;
  const ansKey = (i) => `ans.${qid}.${i}`;
  const chosen = (i) => { const v = store.get(ansKey(i)); return v == null || v === '' ? null : Number(v); };

  function draw() {
    if (gone) return screen(say('퀴즈가 끝났어요. 참여해 줘서 고마워요!'));
    if (!s || !me) return;
    if (me.status === 'rejected') {
      return screen(say('선생님이 이 번호를 받지 않았어요. 번호를 확인하고 다시 신청해 보세요.', 'err'),
        h('button', { type: 'button', class: 'btn primary big', onclick: () => formScreen(code, '', '') }, '번호 다시 쓰기'));
    }
    if (me.status === 'pending') return screen(h('p', { class: 'qz-q' }, s.title), say(`${me.nick}, 선생님이 승인하면 시작해요. 잠깐만 기다려 주세요…`));
    const total = s.total;
    if (s.status === 'lobby') return screen(h('p', { class: 'qz-q' }, s.title), h('p', { class: 'qz-who' }, `내 번호: ${me.nick}`), say('곧 시작해요. 화면을 켜 둔 채로 기다려 주세요!'));
    if (s.status === 'question') return question(total);
    if (s.status === 'reveal') return reveal(total);
    return done();
  }

  function question(total) {
    const i = s.qIndex;
    const c = s.cur;
    if (!c) return;
    if (shown !== i) { shown = i; deadline = Date.now() + c.sec * 1000; }
    const mine = chosen(i);
    const bar = h('div', { class: 'qz-bar' }, h('i', { 'data-test': 'qz-bar' }));
    const msg = say(mine != null ? '답을 냈어요! 결과를 기다려요…' : '');
    const btns = c.choices.map((t, k) => h('button', {
      type: 'button', class: `qz-choice c${k}${mine === k ? ' picked' : ''}${c.type === 'ox' ? ' ox' : ''}`, 'data-choice': String(k), disabled: mine != null,
      onclick: () => pick(k, btns, msg),
    }, h('span', { class: 'qz-shape' }, c.type === 'ox' ? '' : SHAPES[k]), t));
    screen(h('p', { class: 'qz-count' }, `${i + 1} / ${total}`), bar, h('p', { class: 'qz-q', 'data-test': 'qz-qtext' }, c.text), h('div', { class: `qz-choices${c.type === 'ox' ? ' ox' : ''}` }, ...btns), msg);
    const fill = bar.firstChild;
    clearInterval(tick);
    const upd = () => {
      const left = Math.max(0, deadline - Date.now());
      fill.style.width = `${(left / (c.sec * 1000)) * 100}%`;
      if (left === 0) clearInterval(tick);
    };
    tick = setInterval(upd, 150);
    upd();
  }

  async function pick(k, btns, msg) {
    const i = s.qIndex;
    if (s.status !== 'question' || chosen(i) != null) return;
    btns.forEach((b) => { b.disabled = true; });
    btns[k].classList.add('picked');
    store.set(ansKey(i), String(k));
    msg.textContent = '답을 냈어요! 결과를 기다려요…';
    try {
      await F.setDoc(F.doc(fb.db, `qzSessions/${qid}/answers/${uid}_${i}`), { gid: uid, i, c: k, at: F.serverTimestamp() });
    } catch (e) {
      msg.textContent = e.code === 'permission-denied' ? '시간이 끝나서 답을 받지 못했어요.' : '보내지 못했어요. 인터넷을 확인해 주세요.';
      if (e.code !== 'permission-denied') { store.set(ansKey(i), ''); btns.forEach((b) => { b.disabled = false; b.classList.remove('picked'); }); }
    }
  }

  function reveal(total) {
    clearInterval(tick);
    const i = s.qIndex;
    const q = s.cur;
    const mine = chosen(i);
    if (!sc || sc.last !== i) return screen(h('p', { class: 'qz-count' }, `${i + 1} / ${total}`), say('결과를 계산하고 있어요…'));
    const right = sc.ok;
    const head = right ? '정답!' : mine == null || Number.isNaN(mine) ? '시간이 지났어요' : '아쉬워요';
    screen(
      h('p', { class: 'qz-count' }, `${i + 1} / ${total}`),
      h('p', { class: `qz-result ${right ? 'ok' : 'no'}`, 'data-test': 'qz-result' }, head),
      h('p', { class: 'qz-pts' }, right ? `+${sc.pts}점` : '+0점'),
      !right && q && s.ans != null && h('p', { class: 'qz-ans' }, `정답: ${q.choices[s.ans]}`),
      h('p', { class: 'qz-total' }, `내 점수 ${sc.score}점 · ${sc.rank}위`),
      say('다음 문제를 기다려요…'));
  }

  function done() {
    clearInterval(tick);
    if (!sc) return screen(say('결과를 불러오고 있어요…'));
    screen(h('p', { class: 'qz-result ok' }, '끝났어요!'), h('p', { class: 'qz-total', 'data-test': 'qz-final' }, `${me.nick} ${sc.rank}위 · ${sc.score}점`),
      h('p', { class: 'qz-pts' }, `맞힌 문제 ${sc.right}개`), say('참여해 줘서 고마워요!'));
  }

  const onErr = () => formScreen(code, '연결이 끊겼어요. 다시 들어가 주세요.');
  unsubs.push(F.onSnapshot(F.doc(fb.db, `qzSessions/${qid}`), (d) => {
    if (!d.exists()) { gone = true; return draw(); }
    s = d.data();
    draw();
  }, onErr));
  unsubs.push(F.onSnapshot(F.doc(fb.db, `qzSessions/${qid}/members/${uid}`), (d) => { me = d.data(); draw(); }, onErr));
  unsubs.push(F.onSnapshot(F.doc(fb.db, `qzSessions/${qid}/scores/${uid}`), (d) => { sc = d.exists() ? d.data() : null; if (s?.status !== 'question') draw(); }, () => {}));
}

async function start() {
  try {
    fb = await initFirebase('qz');
  } catch (e) {
    return screen(say(e.message, 'err'));
  }
  const code = (qs.get('c') || '').replace(/\D/g, '');
  const saved = store.get(`me.${code}`);
  if (CODE_RE.test(code) && saved) {
    // 같은 기기에 이 코드로 들어간 기록이 있다 → 조용히 이어 들어가지 않고 먼저 물어본다(번호가 서버에 남아 있어서 새로 쓴 번호는 무시되기 때문)
    leaveCode = null;
    return screen(h('p', { class: 'qz-help' }, `이 기기에서 ${saved}으로 들어간 적이 있어요.`),
      h('button', { type: 'button', class: 'btn primary big', 'data-test': 'qz-resume', onclick: async () => {
        try { const r = await join(code, parseInt(saved, 10)); live(r.qid, code); } catch (e) { formScreen(code, e.message, ''); }
      } }, `${saved}으로 이어서 하기`),
      h('button', { type: 'button', class: 'btn big', 'data-test': 'qz-fresh', onclick: async () => {
        try { await fetch('/api/qz-join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'leave', code, device }) }); } catch { /* 못 알려도 새로 시작 */ }
        store.set(`me.${code}`, '');
        formScreen(code);
      } }, '다른 번호로 새로 들어가기'));
  }
  formScreen(CODE_RE.test(code) ? code : '');
}
start();
