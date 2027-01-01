// 키트: 빠른 투표. 교사가 질문과 보기(2~4개)를 내면 학생이 QR·6자리 코드로 로그인 없이 들어와 한 번 투표하고, 막대가 실시간으로 자란다.
// 학생 화면: features/poll/join.js (/v). 투표 만들기·끝내기·지우기는 서버 함수(/api/poll-session), 마감은 이 화면이 Firestore에 직접 쓴다.
// 이름·번호를 받지 않는다(익명). 효과음·켜짐/꺼짐은 공통 core/sfx.js.
import { h, kids } from '../../core/ui.js';
import qrcode from '../../core/vendor/qrcode.js';
import { ask } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';
import { sfx, soundButton } from '../../core/sfx.js';
import {
  QUESTION_MAX, OPTION_MAX, OPTIONS_MIN, OPTIONS_MAX, PRESETS, cleanOptions, tally, toCsv, joinUrl, prettyJoinCode,
} from '../poll/model.js';

const SVG = 'http://www.w3.org/2000/svg';
const LAST_KEY = 'poll.last';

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
  const res = await fetch('/api/poll-session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.auth.currentUser.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

function mount(el, ctx) {
  const { F, db } = ctx;
  let alive = true;
  let unsubs = [];
  const stop = () => { unsubs.forEach((u) => u()); unsubs = []; };
  const root = h('div', { class: 'wc pl' });
  el.append(root);

  // ---------- 처음 화면: 새로 시작 / 이전 투표 ----------
  function home() {
    stop();
    root.className = 'wc pl wc-home';
    const q = h('input', { class: 'wc-qin', maxLength: String(QUESTION_MAX), placeholder: '질문 (예: 오늘 급식 어땠어요?)', 'aria-label': '질문', 'data-test': 'poll-question' });
    const opts = Array.from({ length: OPTIONS_MAX }, (_, i) => h('input', {
      class: 'pl-optin', maxLength: String(OPTION_MAX), 'aria-label': `보기 ${i + 1}`, 'data-test': `poll-opt${i}`,
      placeholder: i < OPTIONS_MIN ? `보기 ${i + 1}` : `보기 ${i + 1} (없어도 돼요)`,
    }));
    const fill = (list) => opts.forEach((o, i) => { o.value = list[i] || ''; });
    const presets = h('div', { class: 'row pl-presets' }, h('span', { class: 'muted small' }, '바로 채우기'),
      ...PRESETS.map((p) => h('button', { type: 'button', class: 'btn small', onclick: () => fill(p.options) }, p.name)));
    const msg = h('p', { class: 'wc-msg err', role: 'status' });
    const go = h('button', { type: 'button', class: 'btn primary big', 'data-test': 'poll-start', onclick: start }, '투표 시작');
    const list = h('ul', { class: 'wc-past' }, h('li', { class: 'muted' }, '불러오는 중…'));
    let past = [];
    const pk = createPicker({
      ctx, noun: '투표', ids: () => past.map((s) => s.id),
      message: (ids) => `투표 ${ids.length}개를 지울까요? 결과도 함께 지워집니다. 되돌릴 수 없습니다.`,
      remove: async (ids) => { for (const id of ids) await api(ctx, { action: 'delete', wid: id }); },
      reload: () => home(),
    });
    async function start() {
      sfx.wake();
      msg.textContent = '';
      if (!q.value.trim()) { msg.textContent = '질문을 쓰세요.'; return void q.focus(); }
      const options = cleanOptions(opts.map((o) => o.value));
      if (!options) { msg.textContent = '서로 다른 보기를 2개 이상 쓰세요.'; return void opts[0].focus(); }
      go.disabled = true;
      try {
        const r = await api(ctx, { action: 'create', question: q.value, options });
        sfx.play('question');
        live(r.wid, true);
      } catch (e) { go.disabled = false; ctx.reportError(e, '빠른 투표 시작'); }
    }
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') opts[0].focus(); });
    for (const o of opts) o.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
    root.replaceChildren(
      h('div', { class: 'wc-new' },
        h('h2', {}, '빠른 투표'),
        q, presets,
        h('div', { class: 'pl-optgrid' }, ...opts),
        msg, h('div', { class: 'row' }, go, soundButton())),
      h('details', { class: 'wc-more', open: true }, h('summary', {}, '이전 투표 (30일 보관)'), pk.bar, list));
    q.focus();
    F.getDocs(F.query(F.collection(db, 'pollSessions'), F.where('ownerUid', '==', ctx.user.uid))).then((snap) => {
      if (!alive) return;
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
      past = rows;
      list.replaceChildren(...rows.map((s) => h('li', {},
        pk.box(s.id, s.question),
        h('button', { type: 'button', class: 'btn ghost', 'data-sid': s.id, onclick: () => live(s.id) }, s.question),
        h('span', { class: 'muted small' }, s.status === 'ended' ? ' 끝남' : s.status === 'closed' ? ' 마감' : ' 진행 중'),
        h('button', { type: 'button', class: 'btn ghost small danger', onclick: async () => {
          if (!(await ask(`"${s.question}" 투표를 지울까요? 결과도 함께 지워집니다.`, { ok: '지우기', danger: true }))) return;
          try { await api(ctx, { action: 'delete', wid: s.id }); home(); } catch (e) { ctx.reportError(e, '투표 지우기'); }
        } }, '지우기'))));
      pk.sync();
      if (!rows.length) list.append(h('li', { class: 'muted' }, '아직 없습니다.'));
    }).catch((e) => ctx.reportError(e, '이전 투표 읽기'));
  }

  // ---------- 진행 화면 ----------
  function live(wid) {
    stop();
    localStorage.setItem(LAST_KEY, wid);
    const sRef = F.doc(db, 'pollSessions', wid);
    let s = null;
    const votes = new Map();   // uid → { choice }
    let present = false;
    let hideBars = false;      // 결과 가리기(투표하는 동안 친구 눈치를 안 보게). 마감하면 자동으로 보인다
    let ready = false;         // 처음 한 번 읽어 온 뒤부터 소리를 낸다

    const title = h('h2', { class: 'wc-question', 'data-test': 'poll-q' });
    const bars = h('div', { class: 'pl-bars', 'data-test': 'poll-bars' });
    const stat = h('p', { class: 'wc-stat', 'data-test': 'poll-stat' });
    const joinBox = h('div', { class: 'wc-joinbox' });
    const closeBtn = h('button', { type: 'button', class: 'btn big', 'data-test': 'poll-close', onclick: toggleClose }, '마감');
    const hideBtn = h('button', { type: 'button', class: 'btn', 'data-test': 'poll-hide', onclick: () => { hideBars = !hideBars; draw(); } });
    const presentBtn = h('button', { type: 'button', class: 'btn', 'aria-label': '크게 보기', 'data-test': 'poll-present', onclick: togglePresent }, '크게');
    const toolbar = h('div', { class: 'wc-tools row' },
      closeBtn, hideBtn, presentBtn, soundButton(),
      h('button', { type: 'button', class: 'btn', 'data-test': 'poll-csv', onclick: exportCsv }, 'CSV 저장'),
      h('button', { type: 'button', class: 'btn danger', 'data-test': 'poll-end', onclick: endSession }, '끝내기'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { stop(); localStorage.removeItem(LAST_KEY); home(); } }, '← 목록'));

    root.className = 'wc pl wc-live';
    root.replaceChildren(
      h('div', { class: 'wc-main' }, title, bars, stat, toolbar),
      h('aside', { class: 'wc-side' }, joinBox));

    const rows = () => tally(s?.options || [], [...votes.values()]);
    const showBars = () => !hideBars || s?.status !== 'open';

    async function toggleClose() {
      if (!s || s.status === 'ended') return;
      sfx.wake();
      const next = s.status === 'open' ? 'closed' : 'open';
      try { await F.updateDoc(sRef, { status: next }); sfx.play(next === 'closed' ? 'reveal' : 'question'); } catch (e) { ctx.reportError(e, '마감 저장'); }
    }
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
      if (!(await ask('투표를 끝낼까요? 코드가 닫힙니다. 결과는 남아 이전 투표에서 볼 수 있어요.', { ok: '끝내기', danger: true }))) return;
      try { await api(ctx, { action: 'end', wid }); } catch (e) { ctx.reportError(e, '투표 끝내기'); }
    }
    function exportCsv() {
      download(new Blob([toCsv(rows(), s?.question)], { type: 'text/csv;charset=utf-8' }), `poll_${new Date().toISOString().slice(0, 10)}.csv`);
    }

    function draw() {
      if (!s) return;
      title.textContent = s.question;
      const open = s.status === 'open';
      const ended = s.status === 'ended';
      closeBtn.textContent = open ? '마감' : '다시 열기';
      closeBtn.classList.toggle('primary', open);
      closeBtn.disabled = ended;
      hideBtn.textContent = hideBars ? '결과 보이기' : '결과 가리기';
      hideBtn.setAttribute('aria-pressed', String(hideBars));
      hideBtn.disabled = ended;
      root.dataset.status = s.status;
      const r = rows();
      const total = r.reduce((a, b) => a + b.count, 0);
      const show = showBars();
      const top = Math.max(1, ...r.map((x) => x.count));
      bars.replaceChildren(...r.map((x) => h('div', { class: `pl-row pl-c${x.index}${show && !open && x.top ? ' top' : ''}`, 'data-opt': x.text, 'data-count': String(x.count) },
        h('div', { class: 'pl-label' }, x.text),
        h('div', { class: 'pl-track' }, h('div', { class: 'pl-fill', style: `width:${show ? Math.round((x.count / top) * 100) : 0}%` })),
        h('div', { class: 'pl-num' }, show ? `${x.count}표 · ${x.pct}%` : '?'))));
      stat.textContent = `투표 ${total}명${hideBars && open ? ' · 결과를 가리는 중(마감하면 보여요)' : ''}`;
      joinBox.replaceChildren(...kids(
        h('p', { class: `wc-badge ${open ? '' : s.status}`, 'data-test': 'poll-status' }, ended ? '끝남' : open ? '투표 받는 중' : '마감됨 — 더 낼 수 없어요'),
        !ended && s.code && h('div', { class: 'wc-qrwrap' }, qrSvg(joinUrl(location.origin, s.code))),
        !ended && s.code && h('p', { class: 'wc-codeline' }, '코드 ', h('b', { class: 'wc-code', 'data-test': 'poll-code' }, prettyJoinCode(s.code))),
        !ended && s.code && h('p', { class: 'wc-url muted small' }, `${location.host}/v`)));
    }

    unsubs.push(F.onSnapshot(sRef, (snap) => {
      if (!snap.exists()) { ctx.toast('지워진 투표입니다.', { type: 'warn' }); return home(); }
      s = snap.data();
      draw();
    }, (e) => ctx.reportError(e, '투표 읽기')));
    unsubs.push(F.onSnapshot(F.collection(db, 'pollSessions', wid, 'votes'), (snap) => {
      let added = 0;
      for (const c of snap.docChanges()) {
        if (c.type === 'removed') votes.delete(c.doc.id);
        else { votes.set(c.doc.id, { choice: c.doc.data().choice }); if (c.type === 'added') added += 1; }
      }
      if (ready && added) sfx.play('up', { minGap: 150 });   // 한꺼번에 들어와도 소리는 잘게 나눠 한 번만
      ready = true;
      draw();
    }, (e) => ctx.reportError(e, '표 읽기')));
    unsubs.push(() => document.removeEventListener('fullscreenchange', onFs));
  }

  const last = localStorage.getItem(LAST_KEY);
  if (last) live(last); else home();
  return () => { alive = false; stop(); };
}

export default {
  id: 'poll',
  name: '빠른 투표',
  icon: 'clipboard',
  roles: ['teacher'],
  kind: 'kit',
  category: '수업',
  mount,
};
