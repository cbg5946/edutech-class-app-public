// 키트: 워드클라우드. 학생은 QR·6자리 코드로 로그인 없이 들어와 단어를 낸다(휴대폰 화면: features/wordcloud/join.js).
// 교사: 질문 입력 → 시작 → QR·코드 투영 → 참여 승인 → 구름이 실시간으로 커진다 → 마감 → PNG·CSV 저장.
// 세션 만들기·끝내기·지우기는 서버 함수(/api/wc-session), 승인·마감·숨기기·합치기는 이 화면이 Firestore에 직접 쓴다.
import { h, kids } from '../../core/ui.js';
import { sfx, soundButton } from '../../core/sfx.js';
import qrcode from '../../core/vendor/qrcode.js';
import { ask } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';
import {
  MAX_PER_MIN, MAX_PER_MAX, MAX_PER_DEFAULT, QUESTION_MAX, normWord, aggregate, layoutCloud, toCsv, joinUrl, prettyJoinCode, darkOf,
} from '../wordcloud/model.js';

const FONT = '"Pretendard Variable", Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
const LAST_KEY = 'kit.wordcloud.last';
const SVG = 'http://www.w3.org/2000/svg';

let measureCtx = null;
export function measure(text, size) {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = `700 ${size}px ${FONT}`;
  return Math.ceil(measureCtx.measureText(text).width) + 4;
}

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
  const res = await fetch('/api/wc-session', {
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
  const disarm = sfx.arm();
  const muteBtn = soundButton();
  let unsubs = [];
  const stop = () => { unsubs.forEach((u) => u()); unsubs = []; };
  const root = h('div', { class: 'wc' });
  el.append(root);

  // ---------- 처음 화면: 새로 시작 / 이전 세션 ----------
  function home() {
    stop();
    root.className = 'wc wc-home';
    const q = h('input', { class: 'wc-qin', maxLength: String(QUESTION_MAX), placeholder: '질문 (예: 오늘 기분을 한 단어로?)', 'aria-label': '질문', 'data-test': 'wc-question' });
    const max = h('select', { 'aria-label': '1인당 낼 수 있는 단어 수', 'data-test': 'wc-max' },
      ...Array.from({ length: MAX_PER_MAX - MAX_PER_MIN + 1 }, (_, i) => h('option', { value: String(i + MAX_PER_MIN), selected: i + MAX_PER_MIN === MAX_PER_DEFAULT }, `${i + MAX_PER_MIN}개`)));
    const auto = h('input', { type: 'checkbox', 'data-test': 'wc-auto' });
    const go = h('button', { type: 'button', class: 'btn primary big', 'data-test': 'wc-start', onclick: start }, '시작하기');
    const list = h('ul', { class: 'wc-past' }, h('li', { class: 'muted' }, '불러오는 중…'));
    let past = [];
    const pk = createPicker({
      ctx, noun: '활동', ids: () => past.map((s) => s.id),
      message: (ids) => `활동 ${ids.length}개를 지울까요? 단어도 함께 지워집니다. 되돌릴 수 없습니다.`,
      remove: async (ids) => { for (const id of ids) await api(ctx, { action: 'delete', wid: id }); },
      reload: () => home(),
    });
    async function start() {
      if (!q.value.trim()) return void q.focus();
      go.disabled = true;
      try {
        const r = await api(ctx, { action: 'create', question: q.value, max: Number(max.value), auto: auto.checked });
        live(r.wid);
      } catch (e) { go.disabled = false; ctx.reportError(e, '워드클라우드 시작'); }
    }
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
    root.replaceChildren(
      h('div', { class: 'wc-new' },
        h('h2', {}, '워드클라우드'),
        q,
        h('div', { class: 'row' }, h('label', {}, '1인당 ', max), h('label', {}, auto, ' 참여 자동 승인(승인 버튼 없이 바로 입장)')),
        go),
      h('details', { class: 'wc-more', open: true }, h('summary', {}, '이전 활동 (30일 보관)'), pk.bar, list));
    q.focus();
    F.getDocs(F.query(F.collection(db, 'wcSessions'), F.where('ownerUid', '==', ctx.user.uid))).then((snap) => {
      if (!alive) return;
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
      past = rows;
      list.replaceChildren(...rows.map((s) => h('li', {},
        pk.box(s.id, s.question),
        h('button', { type: 'button', class: 'btn ghost', 'data-sid': s.id, onclick: () => live(s.id) }, s.question),
        h('span', { class: 'muted small' }, s.status === 'ended' ? ' 끝남' : s.status === 'closed' ? ' 마감' : ' 진행 중'),
        h('button', { type: 'button', class: 'btn ghost small danger', onclick: async () => {
          if (!(await ask(`"${s.question}" 활동을 지울까요? 단어도 함께 지워집니다.`, { ok: '지우기', danger: true }))) return;
          try { await api(ctx, { action: 'delete', wid: s.id }); home(); } catch (e) { ctx.reportError(e, '활동 지우기'); }
        } }, '지우기'))));
      pk.sync();
      if (!rows.length) list.append(h('li', { class: 'muted' }, '아직 없습니다.'));
    }).catch((e) => ctx.reportError(e, '이전 활동 읽기'));
  }

  // ---------- 진행 화면 ----------
  function live(wid) {
    stop();
    localStorage.setItem(LAST_KEY, wid);
    const sRef = F.doc(db, 'wcSessions', wid);
    let s = null;
    const words = new Map();     // id → { text, gid }
    const members = new Map();   // uid → { nick, status }
    let layout = [];
    let lastPend = 0;
    let agg = { items: [], hiddenItems: [], badItems: [] };
    let timer = null;
    let present = false;

    const title = h('h2', { class: 'wc-question', 'data-test': 'wc-q' });
    const stage = h('div', { class: 'wc-stage' });
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'wc-svg');
    svg.setAttribute('data-test', 'wc-cloud');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '워드클라우드');
    const empty = h('p', { class: 'wc-empty' }, '학생들이 단어를 내면 여기에 나타나요');
    stage.append(svg, empty);
    const stat = h('p', { class: 'wc-stat', 'data-test': 'wc-stat' });
    const joinBox = h('div', { class: 'wc-joinbox' });
    const pendBox = h('div', { class: 'wc-pending' });
    const manage = h('div', { class: 'wc-manage' });
    const closeBtn = h('button', { type: 'button', class: 'btn big', 'data-test': 'wc-close', onclick: toggleClose }, '마감');
    const alertBox = h('div', { class: 'wc-alert', 'data-test': 'wc-alert', hidden: true });   // 큰 화면에서도 보이는 "입장 대기" 알림
    const presentBtn = h('button', { type: 'button', class: 'btn', 'aria-label': '크게 보기', 'data-test': 'wc-present', onclick: togglePresent }, '크게');
    const toolbar = h('div', { class: 'wc-tools row' },
      closeBtn, presentBtn, muteBtn,
      h('button', { type: 'button', class: 'btn', 'data-test': 'wc-png', onclick: exportPng }, 'PNG 저장'),
      h('button', { type: 'button', class: 'btn', 'data-test': 'wc-csv', onclick: exportCsv }, 'CSV 저장'),
      h('button', { type: 'button', class: 'btn danger', 'data-test': 'wc-end', onclick: endSession }, '끝내기'),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { stop(); localStorage.removeItem(LAST_KEY); home(); } }, '← 목록'));

    root.className = 'wc wc-live';
    root.replaceChildren(
      h('div', { class: 'wc-main' }, alertBox, title, stage, stat, toolbar),
      h('aside', { class: 'wc-side' }, joinBox, pendBox, manage));

    const writeSession = (patch) => F.updateDoc(sRef, patch).catch((e) => ctx.reportError(e, '워드클라우드 설정 저장'));

    // 입장 중(lobby) → 시작(open) → 마감(closed) ↔ 다시 열기(open)
    async function toggleClose() {
      if (!s || s.status === 'ended') return;
      if (s.status === 'open') sfx.play('close');
      await writeSession({ status: s.status === 'open' ? 'closed' : 'open' });
    }
    function togglePresent() {
      present = !present;
      root.classList.toggle('present', present);
      presentBtn.textContent = present ? '작게' : '크게';
      presentBtn.setAttribute('aria-label', present ? '작게 보기' : '크게 보기');
      if (present) root.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      scheduleDraw(0);
    }
    const onFs = () => { if (!document.fullscreenElement && present) { present = false; root.classList.remove('present'); presentBtn.textContent = '크게'; scheduleDraw(0); } };
    document.addEventListener('fullscreenchange', onFs);
    async function endSession() {
      if (!(await ask('활동을 끝낼까요? 코드가 닫히고 참여 기록(번호)이 지워집니다. 구름은 남아 이전 활동에서 볼 수 있어요.', { ok: '끝내기', danger: true }))) return;
      try { await api(ctx, { action: 'end', wid }); } catch (e) { ctx.reportError(e, '활동 끝내기'); }
    }

    // ----- 그리기 (단어가 많이 올 때를 위해 0.4초에 한 번만) -----
    function scheduleDraw(ms = 400) {
      if (timer) return;
      timer = setTimeout(() => { timer = null; if (alive) draw(); }, ms);
    }
    function sizeOf() {
      const r = stage.getBoundingClientRect();
      return { W: Math.max(200, Math.floor(r.width)), H: Math.max(150, Math.floor(r.height)) };
    }
    function compute() {
      const list = [...words.values()];
      agg = aggregate(list, { hidden: s?.hidden, allowed: s?.allowed, merges: s?.merges });
      const { W, H } = sizeOf();
      layout = layoutCloud(agg.items.slice(0, 120), W, H, measure);
      return { W, H };
    }
    function draw() {
      if (!s) return;
      const { W, H } = compute();
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.replaceChildren(...layout.map((it) => {
        const t = document.createElementNS(SVG, 'text');
        t.setAttribute('x', it.x + 2);
        t.setAttribute('y', it.y + it.size * 0.95);
        t.setAttribute('font-size', it.size);
        t.setAttribute('font-weight', '700');
        t.setAttribute('fill', it.color);
        t.style.setProperty('--wd', darkOf(it.color));   // 밤 테마 색
        t.setAttribute('data-word', it.text);
        t.setAttribute('data-count', it.count);
        t.textContent = it.text;
        return t;
      }));
      empty.hidden = agg.items.length > 0;
      empty.textContent = s.status === 'lobby' ? '학생들이 들어오면 승인한 뒤, 아래 "시작"을 눌러 주세요' : '학생들이 단어를 내면 여기에 나타나요';
      const ok = [...members.values()].filter((m) => m.status === 'approved').length;
      const total = [...words.values()].length;
      stat.textContent = `참여 ${ok}명 · 단어 ${total}개`;
      drawManage();
    }

    function drawSession() {
      title.textContent = s.question;
      const closed = s.status === 'closed';
      const ended = s.status === 'ended';
      const lobby = s.status === 'lobby';
      closeBtn.textContent = lobby ? '시작' : closed ? '다시 열기' : '마감';
      closeBtn.classList.toggle('primary', lobby || (!closed && !ended));
      closeBtn.disabled = ended;
      root.dataset.status = s.status;
      stage.classList.toggle('closed', closed || ended);
      const badge = ended ? '끝남' : lobby ? '입장 중 — 승인한 뒤 "시작"을 누르세요' : closed ? '마감됨 — 학생이 더 낼 수 없어요' : '받는 중';
      joinBox.replaceChildren(...kids(
        h('p', { class: `wc-badge ${s.status}`, 'data-test': 'wc-status' }, badge),
        !ended && s.code && h('div', { class: 'wc-qrwrap' }, qrSvg(joinUrl(location.origin, s.code))),
        !ended && s.code && h('p', { class: 'wc-codeline' }, '코드 ', h('b', { class: 'wc-code', 'data-test': 'wc-code' }, prettyJoinCode(s.code))),
        !ended && s.code && h('p', { class: 'wc-url muted small' }, `${location.host}/w`),
        !ended && h('label', { class: 'wc-auto small' },
          h('input', { type: 'checkbox', checked: !!s.auto, onchange: (e) => writeSession({ auto: e.target.checked }) }), ' 자동 승인')));
      drawPending();
    }

    function drawPending() {
      const pend = [...members.entries()].filter(([, m]) => m.status === 'pending');
      if (pend.length > lastPend) sfx.play('join', { minGap: 3000 });   // 단어가 올 때마다는 울리지 않는다(학생이 많으면 시끄럽고 수업을 방해함)
      lastPend = pend.length;
      // 활동 중 늦게 들어온 학생도 큰 화면에서 바로 승인할 수 있게, 대기자가 있으면 위쪽에 알림 띠를 띄운다
      alertBox.hidden = !pend.length;
      alertBox.replaceChildren(...kids(pend.length > 0 && [
        h('span', {}, `입장 대기 ${pend.length}명: ${pend.slice(0, 4).map(([, m]) => m.nick).join(', ')}${pend.length > 4 ? ' …' : ''}`),
        h('button', { type: 'button', class: 'btn small primary', 'data-test': 'wc-alert-approve', onclick: () => approveAll(pend) }, '모두 승인')]));
      pendBox.replaceChildren(...kids(
        h('h3', {}, `승인 대기 ${pend.length}명`),
        pend.length > 1 && h('button', { type: 'button', class: 'btn primary', 'data-test': 'wc-approve-all', onclick: () => approveAll(pend) }, `모두 승인 (${pend.length})`),
        ...pend.map(([uid, m]) => h('div', { class: 'wc-pend-row' },
          h('span', { class: 'wc-nick' }, m.nick),
          h('button', { type: 'button', class: 'btn small primary', 'data-approve': m.nick, onclick: () => setStatus(uid, 'approved') }, '승인'),
          h('button', { type: 'button', class: 'btn small danger', 'data-reject': m.nick, onclick: () => setStatus(uid, 'rejected') }, '거절'))),
        !pend.length && h('p', { class: 'muted small' }, '대기 중인 학생이 없어요.')));
    }
    const setStatus = (uid, status) => F.updateDoc(F.doc(db, 'wcSessions', wid, 'members', uid), { status }).catch((e) => ctx.reportError(e, '승인 저장'));
    async function approveAll(pend) {
      const b = F.writeBatch(db);
      for (const [uid] of pend) b.update(F.doc(db, 'wcSessions', wid, 'members', uid), { status: 'approved' });
      await b.commit().catch((e) => ctx.reportError(e, '모두 승인'));
    }

    // ----- 단어 관리: 숨기기·합치기·허용 -----
    const nicksOf = (item) => {
      const names = [...words.values()].filter((w) => (item.from?.has(w.text) || w.text === item.text) && w.gid).map((w) => members.get(w.gid)?.nick).filter(Boolean);
      return [...new Set(names)].join(', ');
    };
    function drawManage() {
      const addTo = (key, text) => writeSession({ [key]: [...new Set([...(s[key] || []), text])] });
      const removeFrom = (key, text) => writeSession({ [key]: (s[key] || []).filter((x) => x !== text) });
      const row = (it, ...btns) => h('li', { 'data-word-row': it.text },
        h('span', { class: 'wc-w', title: nicksOf(it) }, `${it.text} `, h('i', {}, `×${it.count}`)), ...btns);
      const others = (it) => agg.items.filter((x) => x.text !== it.text);
      const mergeSel = (it) => h('select', { class: 'wc-merge', 'aria-label': `${it.text} 합치기`, onchange: (e) => {
        if (!e.target.value) return;
        writeSession({ merges: [...(s.merges || []).filter((m) => m.f !== it.text), { f: it.text, t: e.target.value }] });
      } }, h('option', { value: '' }, '합치기…'), ...others(it).map((o) => h('option', { value: o.text }, `→ ${o.text}`)));
      manage.replaceChildren(...kids(
        h('h3', {}, '단어 관리'),
        h('ul', { class: 'wc-words' },
          ...agg.items.map((it) => row(it,
            others(it).length ? mergeSel(it) : null,
            h('button', { type: 'button', class: 'btn small', 'data-hide': it.text, onclick: () => addTo('hidden', it.text) }, '숨기기'))),
          !agg.items.length && h('li', { class: 'muted small' }, '아직 단어가 없어요.')),
        agg.badItems.length > 0 && h('details', { open: true }, h('summary', {}, `자동으로 가린 단어 ${agg.badItems.length}`),
          h('ul', { class: 'wc-words' }, ...agg.badItems.map((it) => row(it,
            h('button', { type: 'button', class: 'btn small', onclick: () => addTo('allowed', it.text) }, '허용'),
            h('button', { type: 'button', class: 'btn small', onclick: () => addTo('hidden', it.text) }, '숨김 고정'))))),
        agg.hiddenItems.length > 0 && h('details', {}, h('summary', {}, `숨긴 단어 ${agg.hiddenItems.length}`),
          h('ul', { class: 'wc-words' }, ...agg.hiddenItems.map((it) => row(it,
            h('button', { type: 'button', class: 'btn small', onclick: () => removeFrom('hidden', it.text) }, '되살리기'))))),
        (s.merges || []).length > 0 && h('details', {}, h('summary', {}, `합친 단어 ${s.merges.length}`),
          h('ul', { class: 'wc-words' }, ...s.merges.map((m) => h('li', {}, h('span', { class: 'wc-w' }, `${m.f} → ${m.t}`),
            h('button', { type: 'button', class: 'btn small', onclick: () => writeSession({ merges: s.merges.filter((x) => x !== m) }) }, '풀기')))))));
    }

    // ----- 저장 -----
    function exportCsv() {
      download(new Blob([toCsv(agg.items, s?.question)], { type: 'text/csv;charset=utf-8' }), `wordcloud_${new Date().toISOString().slice(0, 10)}.csv`);
    }
    function exportPng() {
      const W = 1600; const H = 900; const top = 120;
      const items = layoutCloud(agg.items, W, H - top, measure);
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#1f2328'; g.font = `700 44px ${FONT}`; g.textBaseline = 'alphabetic';
      g.fillText(s?.question || '', 40, 80, W - 80);
      for (const it of items) {
        g.fillStyle = it.color; g.font = `700 ${it.size}px ${FONT}`;
        g.fillText(it.text, it.x + 2, top + it.y + it.size * 0.95);
      }
      cv.toBlob((b) => b && download(b, `wordcloud_${new Date().toISOString().slice(0, 10)}.png`));
    }

    unsubs.push(F.onSnapshot(sRef, (snap) => {
      if (!snap.exists()) { ctx.toast('지워진 활동입니다.', { type: 'warn' }); return home(); }
      s = snap.data();
      drawSession();
      scheduleDraw(0);
    }, (e) => ctx.reportError(e, '활동 읽기')));
    unsubs.push(F.onSnapshot(F.collection(db, 'wcSessions', wid, 'members'), (snap) => {
      members.clear();
      snap.forEach((d) => members.set(d.id, d.data()));
      if (s) { drawPending(); scheduleDraw(); }
    }, (e) => ctx.reportError(e, '참여자 읽기')));
    unsubs.push(F.onSnapshot(F.collection(db, 'wcSessions', wid, 'words'), (snap) => {
      for (const c of snap.docChanges()) {
        if (c.type === 'removed') words.delete(c.doc.id);
        else { const d = c.doc.data(); words.set(c.doc.id, { text: normWord(d.text), gid: d.gid }); }
      }
      scheduleDraw();
    }, (e) => ctx.reportError(e, '단어 읽기')));
    const onResize = () => scheduleDraw(150);
    window.addEventListener('resize', onResize);
    unsubs.push(() => { window.removeEventListener('resize', onResize); document.removeEventListener('fullscreenchange', onFs); clearTimeout(timer); timer = null; });
  }

  const last = localStorage.getItem(LAST_KEY);
  if (last) live(last); else home();
  return () => { alive = false; stop(); disarm(); muteBtn.dispose(); };
}

export default {
  id: 'wordcloud',
  name: '워드클라우드',
  icon: 'cloud',
  roles: ['teacher'],
  kind: 'kit',
  category: '수업',
  mount,
};
