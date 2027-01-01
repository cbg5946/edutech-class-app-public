// 키트: 퀴즈 대결(실시간 퀴즈). 학생은 QR·6자리 코드로 로그인 없이 들어와 문제마다 보기를 고른다(휴대폰 화면: features/quiz/join.js).
// 교사: 문제 세트 고르기(학년·과목별 저장, 지도서로 AI 초안) → 시작 → QR·코드 투영 → 승인 → 문제마다 제한 시간 → 정답·순위 → 시상대.
// 판 만들기·끝내기는 서버 함수(/api/qz-session), 진행(다음 문제·정답 공개)·승인·점수는 이 화면이 Firestore에 직접 쓴다. 설계: STAGE19.md
import { h, kids } from '../../core/ui.js';
import { sfx, soundButton } from '../../core/sfx.js';
import qrcode from '../../core/vendor/qrcode.js';
import {
  GRADES, SUBJECTS, SHAPES, scoreFor, publicQuestion, ranked, tally, toCsv, joinUrl, prettyJoinCode,
} from '../quiz/model.js';
import { mountEditor } from '../quiz/editor.js';
import { ask } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';

const LAST_KEY = 'kit.quiz.last';
const SVG = 'http://www.w3.org/2000/svg';
const COLORS = ['c0', 'c1', 'c2', 'c3'];

function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `-2 -2 ${n + 4} ${n + 4}`);
  svg.setAttribute('class', 'wc-qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '참여용 QR 코드');
  const bg = document.createElementNS(SVG, 'rect');
  for (const [k, v] of Object.entries({ x: -2, y: -2, width: n + 4, height: n + 4, fill: '#fff' })) bg.setAttribute(k, v);
  const path = document.createElementNS(SVG, 'path');
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  path.setAttribute('d', d);
  path.setAttribute('fill', '#000');
  svg.append(bg, path);
  return svg;
}

const download = (blob, name) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

async function api(ctx, body) {
  const res = await fetch('/api/qz-session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.auth.currentUser.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

const stripLocal = (q) => ({ type: q.type, text: q.text, choices: q.choices, answer: q.answer, sec: q.sec, explain: q.explain || '' });

function mount(el, ctx) {
  const { F, db } = ctx;
  let alive = true;
  const disarm = sfx.arm();
  const muteBtn = soundButton();
  let unsubs = [];
  const stop = () => { unsubs.forEach((u) => u()); unsubs = []; };
  const root = h('div', { class: 'qz' });
  el.append(root);
  const setsCol = () => F.collection(db, 'kits', 'quiz', 'sets');

  // ---------- 처음 화면: 문제 세트 목록 ----------
  function home() {
    stop();
    root.className = 'qz qz-home';
    let sets = [];
    const gradeF = h('select', { 'aria-label': '학년으로 거르기', 'data-test': 'qz-f-grade', onchange: draw }, h('option', { value: '' }, '모든 학년'), ...GRADES.map((g) => h('option', { value: String(g) }, `${g}학년`)));
    const subjF = h('select', { 'aria-label': '과목으로 거르기', 'data-test': 'qz-f-subject', onchange: draw }, h('option', { value: '' }, '모든 과목'), ...SUBJECTS.map((s) => h('option', { value: s }, s)));
    const auto = h('input', { type: 'checkbox', 'data-test': 'qz-auto' });
    const list = h('ul', { class: 'qz-sets', 'data-test': 'qz-sets' }, h('li', { class: 'muted' }, '불러오는 중…'));

    const visible = () => sets.filter((s) => (!gradeF.value || String(s.grade) === gradeF.value) && (!subjF.value || s.subject === subjF.value));
    const pk = createPicker({
      ctx, noun: '문제 세트', ids: () => visible().map((s) => s.id),
      message: (ids) => `문제 세트 ${ids.length}개를 지울까요? 되돌릴 수 없습니다.`,
      remove: async (ids) => { for (const id of ids) await F.deleteDoc(F.doc(db, 'kits', 'quiz', 'sets', id)); sets = sets.filter((x) => !ids.includes(x.id)); },
      reload: () => draw(),
    });
    async function begin(set) {
      try {
        const r = await api(ctx, { action: 'create', title: set.title, questions: set.questions, auto: auto.checked });
        live(r.qid);
      } catch (e) { ctx.reportError(e, '퀴즈 시작'); }
    }
    const edit = (set) => { stop(); root.className = 'qz qz-editing'; mountEditor(root, ctx, set, {
      onSave: async (data) => { await saveSet(data); home(); },
      onStart: async (data) => { const saved = await saveSet(data); await begin({ ...data, id: saved }); },
      onCancel: home,
    }); };
    async function saveSet(d) {
      const body = { title: d.title, grade: d.grade, subject: d.subject, unit: d.unit, questions: d.questions, updatedAt: F.serverTimestamp() };
      if (d.id) { await F.setDoc(F.doc(db, 'kits', 'quiz', 'sets', d.id), body, { merge: true }); return d.id; }
      const ref = await F.addDoc(setsCol(), { ...body, createdAt: F.serverTimestamp() });
      return ref.id;
    }
    function draw() {
      const rows = visible();
      pk.resetBoxes();
      list.replaceChildren(...rows.map((s) => h('li', { 'data-set': s.title },
        pk.box(s.id, s.title),
        h('div', { class: 'qz-set-main' }, h('strong', {}, s.title),
          h('span', { class: 'muted small' }, ` ${[s.grade ? `${s.grade}학년` : '', s.subject, s.unit].filter(Boolean).join(' · ')} · ${s.questions.length}문제`)),
        h('button', { type: 'button', class: 'btn primary small', 'data-test': 'qz-begin', onclick: () => begin(s) }, '시작'),
        h('button', { type: 'button', class: 'btn small', onclick: () => edit(s) }, '고치기'),
        h('button', { type: 'button', class: 'btn small', onclick: () => edit({ ...s, id: null, title: `${s.title} (복사)` }) }, '복사'),
        h('button', { type: 'button', class: 'btn ghost small danger', onclick: async () => {
          if (!(await ask(`"${s.title}" 문제 세트를 지울까요?`, { ok: '지우기', danger: true }))) return;
          try { await F.deleteDoc(F.doc(db, 'kits', 'quiz', 'sets', s.id)); sets = sets.filter((x) => x.id !== s.id); draw(); } catch (e) { ctx.reportError(e, '문제 세트 지우기'); }
        } }, '지우기'))));
      pk.sync();
      if (!rows.length) list.append(h('li', { class: 'muted' }, sets.length ? '조건에 맞는 문제 세트가 없습니다.' : '아직 문제 세트가 없습니다. "새 문제 세트"로 만들어 보세요.'));
    }
    root.replaceChildren(
      h('div', { class: 'qz-new' },
        h('div', { class: 'row' }, h('h2', {}, '퀴즈 대결'), h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'btn primary', 'data-test': 'qz-new', onclick: () => edit({ title: '', grade: 3, subject: '', unit: '', questions: [] }) }, '＋ 새 문제 세트')),
        h('div', { class: 'row' }, gradeF, subjF, h('label', { class: 'small' }, auto, ' 참여 자동 승인(승인 버튼 없이 바로 입장)')),
        pk.bar, list));
    F.getDocs(setsCol()).then((snap) => {
      if (!alive) return;
      sets = snap.docs.map((d) => ({ id: d.id, ...d.data(), questions: d.data().questions || [] }))
        .sort((a, b) => (b.updatedAt?.toMillis?.() ?? Infinity) - (a.updatedAt?.toMillis?.() ?? Infinity));
      draw();
    }).catch((e) => ctx.reportError(e, '문제 세트 읽기'));
  }

  // ---------- 진행 화면 ----------
  function live(qid) {
    stop();
    localStorage.setItem(LAST_KEY, qid);
    const sRef = F.doc(db, 'qzSessions', qid);
    let s = null;
    let quiz = [];                 // private/quiz: 정답 포함 문제(교사만 읽음)
    const members = new Map();     // uid → { nick, status }
    const scores = new Map();      // uid → { score, rank, pts, ok, right, last }
    let answers = [];              // 지금 문제의 답 [{ gid, c, at }]
    let ansIdx = -2;
    let ansUnsub = null;
    let endAt = 0;
    let tick = null;
    let busy = false;
    let present = false;
    let lastPend = 0;

    const stage = h('div', { class: 'qz-stage', 'data-test': 'qz-stage' });
    const alertBox = h('div', { class: 'wc-alert', 'data-test': 'qz-alert', hidden: true });   // 큰 화면에서도 보이는 "입장 대기" 알림(진행 중 늦게 들어온 학생)
    const joinBox = h('div', { class: 'wc-joinbox' });
    const pendBox = h('div', { class: 'wc-pending' });
    const board = h('div', { class: 'wc-manage qz-board' });
    const presentBtn = h('button', { type: 'button', class: 'btn', 'aria-label': '크게 보기', onclick: togglePresent }, '크게');
    const toolbar = h('div', { class: 'wc-tools row' }, presentBtn, muteBtn,
      h('button', { type: 'button', class: 'btn danger', 'data-test': 'qz-end', onclick: endSession }, '끝내기'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { stop(); clearInterval(tick); localStorage.removeItem(LAST_KEY); home(); } }, '← 목록(판은 계속됨)'));
    root.className = 'qz qz-live';
    root.replaceChildren(h('div', { class: 'wc-main' }, alertBox, stage, toolbar), h('aside', { class: 'wc-side' }, joinBox, pendBox, board));

    const approved = () => [...members.entries()].filter(([, m]) => m.status === 'approved');
    const curQ = () => (s && s.qIndex >= 0 ? quiz[s.qIndex] : null);
    const write = (patch) => F.updateDoc(sRef, patch).catch((e) => { ctx.reportError(e, '퀴즈 진행 저장'); throw e; });

    function togglePresent() {
      present = !present;
      root.classList.toggle('present', present);
      presentBtn.textContent = present ? '작게' : '크게';
      presentBtn.setAttribute('aria-label', present ? '작게 보기' : '크게 보기');
      if (present) root.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    const onFs = () => { if (!document.fullscreenElement && present) { present = false; root.classList.remove('present'); presentBtn.textContent = '크게'; } };
    document.addEventListener('fullscreenchange', onFs);
    async function endSession() {
      if (!(await ask('퀴즈를 끝낼까요? 코드가 닫히고 참여 기록·점수가 모두 지워집니다. 필요하면 먼저 CSV로 저장하세요.', { ok: '끝내기', danger: true }))) return;
      try { await api(ctx, { action: 'end', qid }); } catch (e) { ctx.reportError(e, '퀴즈 끝내기'); }
    }

    // ----- 진행 -----
    async function openQuestion(i) {
      if (busy) return;
      busy = true;
      try {
        const q = quiz[i];
        endAt = Date.now() + q.sec * 1000;   // 쓰기 전에 정한다(쓰는 순간 화면 갱신이 먼저 불린다)
        await write({ status: 'question', qIndex: i, qStart: F.serverTimestamp(), cur: publicQuestion(q), ans: null });
      } finally { busy = false; }
    }
    async function revealNow() {
      if (busy || s?.status !== 'question') return;
      busy = true;
      try {
        const i = s.qIndex;
        const q = quiz[i];
        await write({ status: 'reveal', ans: q.answer });
        await computeScores(i);
      } finally { busy = false; }
    }
    /** 점수 계산: 같은 문제를 다시 계산해도 두 번 더해지지 않게 last(마지막으로 계산한 문제)를 본다 */
    async function computeScores(i) {
      const q = quiz[i];
      const snap = await F.getDocs(F.query(F.collection(db, 'qzSessions', qid, 'answers'), F.where('i', '==', i)));
      const mine = new Map(snap.docs.map((d) => [d.data().gid, d.data()]));
      const startMs = s?.qStart?.toMillis?.() ?? 0;
      const rows = approved().map(([uid, m]) => {
        const prev = scores.get(uid) || { score: 0, right: 0 };
        const again = prev.last === i;
        const base = again ? prev.score - prev.pts : prev.score;
        const baseRight = again ? prev.right - (prev.ok ? 1 : 0) : prev.right;
        const a = mine.get(uid);
        const ok = !!a && a.c === q.answer;
        const pts = scoreFor(ok, (a?.at?.toMillis?.() ?? startMs) - startMs, q.sec);
        return { id: uid, nick: m.nick, score: base + pts, pts, ok, right: baseRight + (ok ? 1 : 0) };
      });
      const b = F.writeBatch(db);
      for (const r of ranked(rows)) b.set(F.doc(db, 'qzSessions', qid, 'scores', r.id), { score: r.score, rank: r.rank, pts: r.pts, ok: r.ok, right: r.right, last: i });
      await b.commit().catch((e) => { ctx.reportError(e, '점수 저장'); throw e; });
    }
    async function next() {
      if (!s || busy) return;
      if (s.qIndex + 1 < s.total) await openQuestion(s.qIndex + 1);
      else await write({ status: 'done' });
    }
    function startTick() {
      clearInterval(tick);
      tick = setInterval(() => {
        if (!alive || s?.status !== 'question') return clearInterval(tick);
        const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
        const t = stage.querySelector('[data-test="qz-time"]');
        if (t) t.textContent = String(left);
        if (left <= 0) revealNow();
      }, 250);
    }

    // ----- 그리기 -----
    const lead = () => ranked(approved().map(([uid, m]) => ({ id: uid, nick: m.nick, score: scores.get(uid)?.score ?? 0, right: scores.get(uid)?.right ?? 0 })));
    function drawStage() {
      if (!s) return;
      const q = curQ();
      const n = approved().length;
      if (s.status === 'lobby') {
        stage.replaceChildren(h('h2', { class: 'qz-bigtitle' }, s.title), h('p', { class: 'qz-lobby' }, `참여 ${n}명 · 문제 ${s.total}개`),
          h('p', { class: 'muted' }, '학생들이 QR이나 코드로 들어오면 승인해 주세요. 준비되면 시작!'),
          h('button', { type: 'button', class: 'btn primary big', 'data-test': 'qz-go', onclick: () => openQuestion(0) }, '퀴즈 시작'));
      } else if (s.status === 'question' && q) {
        const answered = new Set(answers.map((a) => a.gid)).size;
        stage.replaceChildren(
          h('div', { class: 'qz-top' }, h('span', { class: 'qz-no' }, `${s.qIndex + 1} / ${s.total}`),
            h('span', { class: 'qz-time', 'data-test': 'qz-time' }, String(Math.max(0, Math.ceil((endAt - Date.now()) / 1000))))),
          h('h2', { class: 'qz-bigq', 'data-test': 'qz-bigq' }, q.text),
          h('div', { class: `qz-choices teacher${q.type === 'ox' ? ' ox' : ''}` }, ...q.choices.map((c, k) => h('div', { class: `qz-choice ${COLORS[k]}` }, h('span', { class: 'qz-shape' }, q.type === 'ox' ? '' : SHAPES[k]), c))),
          h('p', { class: 'qz-stat', 'data-test': 'qz-answered' }, `${answered}/${n}명 답함`),
          h('button', { type: 'button', class: 'btn', 'data-test': 'qz-close-now', onclick: revealNow }, '지금 마감하고 정답 보기'));
      } else if (s.status === 'reveal' && q) {
        const counts = tally(answers, q.choices.length);
        const max = Math.max(1, ...counts);
        const top = lead().slice(0, 5);
        stage.replaceChildren(...kids(
          h('div', { class: 'qz-top' }, h('span', { class: 'qz-no' }, `${s.qIndex + 1} / ${s.total}`)),
          h('h2', { class: 'qz-bigq' }, q.text),
          h('div', { class: `qz-choices teacher${q.type === 'ox' ? ' ox' : ''}` }, ...q.choices.map((c, k) => h('div', { class: `qz-choice ${COLORS[k]}${k === q.answer ? ' right' : ' wrong'}`, 'data-right': k === q.answer ? '1' : '0' },
            h('span', { class: 'qz-shape' }, q.type === 'ox' ? '' : SHAPES[k]), c, h('b', { class: 'qz-cnt' }, `${counts[k]}명`),
            h('i', { class: 'qz-meter', style: `width:${(counts[k] / max) * 100}%` })))),
          q.explain ? h('p', { class: 'qz-explain', 'data-test': 'qz-explain' }, `${q.explain}`) : null,
          h('ol', { class: 'qz-top5', 'data-test': 'qz-top5' }, ...top.map((r) => h('li', {}, h('b', {}, `${r.rank}위`), ` ${r.nick} `, h('span', { class: 'muted' }, `${r.score}점`)))),
          h('button', { type: 'button', class: 'btn primary big', 'data-test': 'qz-next', onclick: next }, s.qIndex + 1 < s.total ? '다음 문제' : '결과 보기')));
      } else if (s.status === 'done') {
        const all = lead();
        const medal = ['1위', '2위', '3위'];
        stage.replaceChildren(h('h2', { class: 'qz-bigtitle' }, '결과'),
          h('div', { class: 'qz-podium', 'data-test': 'qz-podium' }, ...all.filter((r) => r.rank <= 3).slice(0, 6).map((r) => h('div', { class: `qz-pod p${r.rank}` }, h('span', {}, medal[r.rank - 1]), h('b', {}, r.nick), h('i', {}, `${r.score}점`)))),
          h('ol', { class: 'qz-top5' }, ...all.slice(0, 20).map((r) => h('li', {}, h('b', {}, `${r.rank}위`), ` ${r.nick} `, h('span', { class: 'muted' }, `${r.score}점 · ${r.right}문제`)))),
          h('button', { type: 'button', class: 'btn', 'data-test': 'qz-csv', onclick: () => download(new Blob([toCsv(all, s.title)], { type: 'text/csv;charset=utf-8' }), `quiz_${new Date().toISOString().slice(0, 10)}.csv`) }, 'CSV 저장'));
      }
    }
    function drawSession() {
      const done = s.status === 'done';
      joinBox.replaceChildren(...kids(
        h('p', { class: 'wc-badge', 'data-test': 'qz-status' }, done ? '끝남' : s.status === 'lobby' ? '입장 중' : '진행 중'),
        !done && s.code && h('div', { class: 'wc-qrwrap' }, qrSvg(joinUrl(location.origin, s.code))),
        !done && s.code && h('p', { class: 'wc-codeline' }, '코드 ', h('b', { class: 'wc-code', 'data-test': 'qz-code' }, prettyJoinCode(s.code))),
        !done && s.code && h('p', { class: 'wc-url muted small' }, `${location.host}/q`),
        !done && h('label', { class: 'wc-auto small' }, h('input', { type: 'checkbox', checked: !!s.auto, onchange: (e) => write({ auto: e.target.checked }) }), ' 자동 승인')));
      drawPending();
      drawStage();
    }
    function drawPending() {
      const pend = [...members.entries()].filter(([, m]) => m.status === 'pending');
      if (pend.length > lastPend) sfx.play('join', { minGap: 3000 });
      lastPend = pend.length;
      alertBox.hidden = !pend.length;
      alertBox.replaceChildren(...kids(pend.length > 0 && [
        h('span', {}, `입장 대기 ${pend.length}명: ${pend.slice(0, 4).map(([, m]) => m.nick).join(', ')}${pend.length > 4 ? ' …' : ''}`),
        h('button', { type: 'button', class: 'btn small primary', 'data-test': 'qz-alert-approve', onclick: () => approveAll(pend) }, '모두 승인')]));
      pendBox.replaceChildren(...kids(
        h('h3', {}, `승인 대기 ${pend.length}명`),
        pend.length > 1 && h('button', { type: 'button', class: 'btn primary', 'data-test': 'qz-approve-all', onclick: () => approveAll(pend) }, `모두 승인 (${pend.length})`),
        ...pend.map(([uid, m]) => h('div', { class: 'wc-pend-row' }, h('span', { class: 'wc-nick' }, m.nick),
          h('button', { type: 'button', class: 'btn small primary', onclick: () => setStatus(uid, 'approved') }, '승인'),
          h('button', { type: 'button', class: 'btn small danger', onclick: () => setStatus(uid, 'rejected') }, '거절'))),
        !pend.length && h('p', { class: 'muted small' }, '대기 중인 학생이 없어요.')));
      const ok = approved();
      board.replaceChildren(h('h3', {}, `참여 ${ok.length}명`),
        h('p', { class: 'small muted' }, ok.map(([, m]) => m.nick).join(', ') || '아직 없어요.'));
    }
    const setStatus = (uid, status) => F.updateDoc(F.doc(db, 'qzSessions', qid, 'members', uid), { status }).catch((e) => ctx.reportError(e, '승인 저장'));
    async function approveAll(pend) {
      const b = F.writeBatch(db);
      for (const [uid] of pend) b.update(F.doc(db, 'qzSessions', qid, 'members', uid), { status: 'approved' });
      await b.commit().catch((e) => ctx.reportError(e, '모두 승인'));
    }

    /** 지금 문제의 답을 실시간으로 받는다(문제가 바뀔 때마다 새로 구독) */
    function watchAnswers() {
      if (!s || s.qIndex === ansIdx) return;
      ansUnsub?.();
      ansIdx = s.qIndex;
      answers = [];
      if (ansIdx < 0) return;
      ansUnsub = F.onSnapshot(F.query(F.collection(db, 'qzSessions', qid, 'answers'), F.where('i', '==', ansIdx)), (snap) => {
        answers = snap.docs.map((d) => d.data());
        const n = approved().length;
        if (s?.status === 'question') {
          const t = stage.querySelector('[data-test="qz-answered"]');
          if (t) t.textContent = `${new Set(answers.map((a) => a.gid)).size}/${n}명 답함`;
          if (n > 0 && new Set(answers.map((a) => a.gid)).size >= n) revealNow();   // 모두 답했으면 바로 정답 공개
        }
      }, onErr('답 읽기'));
    }

    let recovered = false;
    // 판이 지워지면(끝내기) 읽기 규칙이 "권한 없음"으로 돌아온다 → 오류로 띄우지 않고 목록으로 돌아간다
    let leaving = false;
    const leave = () => { if (leaving) return; leaving = true; ctx.toast('끝난 퀴즈입니다.', { type: 'warn' }); localStorage.removeItem(LAST_KEY); stop(); clearInterval(tick); home(); };
    const onErr = (what) => (e) => (e.code === 'permission-denied' ? leave() : ctx.reportError(e, what));
    unsubs.push(F.onSnapshot(sRef, (snap) => {
      if (!snap.exists()) return leave();
      const prevStatus = s?.status;
      s = snap.data();
      watchAnswers();
      if (prevStatus != null && s.status !== prevStatus) sfx.play({ question: 'question', reveal: 'reveal', done: 'done' }[s.status]);
      if (s.status === 'question' && prevStatus !== 'question') {
        if (prevStatus == null) endAt = (s.qStart?.toMillis?.() ?? Date.now()) + (s.cur?.sec || 20) * 1000;   // 화면을 다시 열었을 때는 서버 시작 시각에서 이어 센다
        startTick();
      }
      if (!recovered && quiz.length) { recovered = true; if (s.status === 'reveal') computeScores(s.qIndex).catch(() => {}); }
      drawSession();
    }, onErr('퀴즈 읽기')));
    F.getDoc(F.doc(db, 'qzSessions', qid, 'private', 'quiz')).then((d) => {
      quiz = d.data()?.questions || [];
      if (s && !recovered) { recovered = true; if (s.status === 'reveal') computeScores(s.qIndex).catch(() => {}); }
      drawStage();
    }).catch((e) => onErr('문제 읽기')(e));
    unsubs.push(F.onSnapshot(F.collection(db, 'qzSessions', qid, 'members'), (snap) => {
      members.clear();
      snap.forEach((d) => members.set(d.id, d.data()));
      if (s) { drawPending(); drawStage(); }
    }, onErr('참여자 읽기')));
    unsubs.push(F.onSnapshot(F.collection(db, 'qzSessions', qid, 'scores'), (snap) => {
      scores.clear();
      snap.forEach((d) => scores.set(d.id, d.data()));
      if (s && s.status !== 'question') drawStage();
    }, onErr('점수 읽기')));
    unsubs.push(() => { document.removeEventListener('fullscreenchange', onFs); clearInterval(tick); ansUnsub?.(); });
  }

  const last = localStorage.getItem(LAST_KEY);
  if (last) live(last); else home();
  return () => { alive = false; stop(); disarm(); muteBtn.dispose(); };
}

export default {
  id: 'quiz',
  name: '퀴즈 대결',
  icon: 'bolt',
  roles: ['teacher'],
  kind: 'kit',
  category: '수업',
  mount,
};
