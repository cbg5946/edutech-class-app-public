// 출제 범위 고르기: 출판사별 진도표(data/pacing/*.json, /api/pacing으로 받음, STAGE31)에서 교과서를 고르고 단원·차시를 체크해 범위를 만든다.
// 시험 구성(build.js)과 시험 결과의 문항 생성 지침(results.js)에서 쓴다. 계산은 model.js(pacingUnits·buildScope).
import { h } from '../../core/ui.js';
import { download } from '../../core/backup.js';
import { listMis } from './data.js';
import { SHARED_ORIGIN } from './sharedcrit.js';
import { requestBox } from './reqbox.js';
import { pacingUnits, buildScope, scopeGuide, pickedFromScope, cleanScope, booksFor, bookLabel, pickBook, itemRequest, requestProblem, REQ_DIFF, REQ_COG, REQ_DIFF_PRESETS, REQ_COG_PRESETS, REQ_LIMIT, misForRequest } from './model.js';

let cache = null;
const files = new Map();
let authCtx = null;
let lastWhy = '';   // 못 받은 까닭: 'need-code'(코드 없음) · 'bad-code'(코드가 틀림) · 'net'(연결 문제)
const CODE_KEY = 'pacingCode';
const TTL = 24 * 3600 * 1000;   // 목록은 하루에 한 번만 서버에 확인한다(서버 함수 호출을 아끼려고)
export const getPacingCode = () => { try { return localStorage.getItem(CODE_KEY) || ''; } catch { return ''; } };
export function setPacingCode(code) {
  try { if (code) localStorage.setItem(CODE_KEY, code); else localStorage.removeItem(CODE_KEY); } catch { /* 저장 못 해도 이번엔 그대로 */ }
  cache = null; files.clear();
}
export const pacingWhy = () => lastWhy;
const readLocal = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const writeLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 자리가 모자라면 저장 없이 쓴다 */ } };

/** 진도표 파일 하나 받기(서버 함수 /api/pacing). 내 사이트(운영자는 로그인으로) → 안 되면 운영자 사이트(교사용 코드). 못 받으면 null */
async function pull(name, fetchFn = fetch) {
  const tries = [];
  let token = '';
  try { token = await authCtx?.user?.getIdToken(); } catch { /* 토큰 없이 */ }
  const here = typeof location !== 'undefined' ? location.origin : '';
  if (token) tries.push([`/api/pacing?f=${name}`, { headers: { authorization: `Bearer ${token}` } }]);
  const code = getPacingCode();
  if (code && here !== SHARED_ORIGIN) tries.push([`${SHARED_ORIGIN}/api/pacing?f=${name}&c=${encodeURIComponent(code)}`, {}]);
  if (!tries.length) { lastWhy = 'need-code'; return null; }
  lastWhy = 'net';
  for (const [u, opt] of tries) {
    try {
      const r = await fetchFn(u, opt);
      if (r.ok) { lastWhy = ''; return await r.json(); }
      const why = (await r.json().catch(() => ({}))).code;
      if (why === 'bad-code') lastWhy = why;
    } catch { /* 다음 주소 */ }
  }
  return null;
}

/** 교과서 목록(index.json)을 읽는다. 받은 것은 이 기기에 저장해 하루 동안은 다시 묻지 않는다. 읽지 못하면 null(pacingWhy로 까닭) */
export async function loadPacing(ctx = null) {
  if (ctx) authCtx = ctx;
  if (cache) return cache;
  const saved = readLocal('pacingIndex');
  if (saved?.doc && Date.now() - saved.at < TTL) { cache = saved.doc; return cache; }
  const doc = await pull('index');
  if (doc?.books) { cache = doc; writeLocal('pacingIndex', { at: Date.now(), doc }); return cache; }
  if (saved?.doc) { cache = saved.doc; return cache; }   // 연결이 안 될 때는 지난번에 받은 것으로
  return null;
}
/** 교과서 하나의 진도표(출판사 파일). 목록의 v가 같으면 이 기기에 저장된 것을 쓴다. 읽지 못하면 null */
export async function loadBook(book) {
  if (!book?.file) return null;
  if (!files.has(book.file)) {
    const name = book.file.replace(/\.json$/, '');
    const key = `pacingFile:${name}`;
    const v = cache?.v ?? 0;
    files.set(book.file, (async () => {
      const saved = readLocal(key);
      if (saved?.doc && saved.v === v) return saved.doc;
      const doc = await pull(name);
      if (doc?.data) { writeLocal(key, { v, doc }); return doc; }
      return saved?.doc || null;
    })());
  }
  const d = await files.get(book.file);
  if (!d) files.delete(book.file);
  return d;
}

/** 진도표를 못 받았을 때 보여 주는 안내. 교사용 코드를 넣으면 받아 오고, 받으면 onGot을 부른다 */
export function pacingNeeded(onGot) {
  const why = lastWhy;
  const msg = why === 'bad-code' ? '교사용 코드가 맞지 않습니다. 다시 확인해 넣어 주세요.'
    : why === 'need-code' ? '출판사 진도표는 운영자 선생님께 받은 교사용 코드를 넣으면 받아 옵니다. 코드는 한 번만 넣으면 됩니다.'
      : '진도표를 받지 못했습니다. 인터넷 연결을 확인하고, 교사용 코드를 넣었다면 맞는지 확인해 주세요.';
  const input = h('input', { type: 'text', 'aria-label': '교사용 코드', placeholder: '교사용 코드', value: getPacingCode(), autocomplete: 'off', maxlength: '60' });
  const state = h('span', { class: 'muted small', role: 'status' });
  const btn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    const code = input.value.trim();
    if (!code) { state.textContent = '코드를 넣어 주세요.'; return; }
    btn.disabled = true; state.textContent = '받는 중…';
    setPacingCode(code);
    const ix = await loadPacing();
    btn.disabled = false;
    if (ix) onGot(ix); else { state.textContent = lastWhy === 'bad-code' ? '코드가 맞지 않습니다.' : '받지 못했습니다. 연결을 확인해 주세요.'; }
  } }, '진도표 받기');
  return h('div', { class: 'pacing-need', id: 'pacing-need' }, h('p', { class: 'muted small' }, msg), h('div', { class: 'row' }, input, btn, state));
}
/** 설정의 우리 반 학년·교과서(settings/app). 읽지 못하거나 안 정했으면 빈 값 */
export async function loadClassBooks(ctx) {
  try {
    const s = (await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'))).data() || {};
    return { grade: Number(s.grade) || null, textbooks: s.textbooks || {} };
  } catch { return { grade: null, textbooks: {} }; }
}

/**
 * 범위 고르기 칸. pick: { subject, grade, semester }(semester는 null이면 1·2학기 모두).
 * 반환: { el, scope(): 지금 고른 범위, guide(): edutech-scope 객체|null, set(pick) }
 * saved(시험에 저장된 범위)가 있고 같은 교과·학년·학기면 그것을 먼저 보여 준다. 아니면 storeKey로 이 브라우저에 기억한 것.
 */
export function scopePicker({ pacing, pick, storeKey = '', saved = null, onChange = () => {} }) {
  let doc = pacing;   // 고른 교과서의 진도표 파일(없으면 null)
  let cur = { ...pick };
  let units = [];
  let picked = new Set();
  const box = h('div', { class: 'scope-box', id: 'scope-box' });
  const sum = h('p', { class: 'muted small', id: 'scope-sum', 'aria-live': 'polite' });
  const memKey = () => `scope:${storeKey}:${cur.publisher || ''}:${cur.book || cur.subject}:${cur.grade}:${cur.semester ?? 'x'}`;
  const save = () => { if (storeKey) try { localStorage.setItem(memKey(), JSON.stringify([...picked])); } catch { /* 저장 못 해도 동작 */ } };
  const load = () => { try { return new Set(JSON.parse(localStorage.getItem(memKey()) || '[]')); } catch { return new Set(); } };
  const ids = (u) => (u.lessons?.length ? u.lessons.map((_, i) => `${u.key}/${i}`) : [`${u.key}/-`]);

  function summary() {
    const s = buildScope(units, picked);
    const n = s.units.reduce((a, u) => a + u.lessons.length, 0);
    sum.textContent = n ? `고른 차시 ${n}개${s.pages ? ` · 교과서 ${s.pages}쪽` : ''}` : '고른 차시가 없습니다. 고르지 않으면 범위 지정 없이 만듭니다.';
  }
  function change() { save(); summary(); onChange(); }

  function draw() {
    units = doc && cur.book ? pacingUnits(doc, cur.book, cur.grade, cur.semester) : [];
    const same = saved && saved.subject === cur.subject && saved.grade === cur.grade && (saved.semester ?? null) === (cur.semester ?? null) && (saved.publisher || '') === (cur.publisher || '') && (saved.book || '') === (cur.book || '');
    picked = same ? pickedFromScope(units, saved) : load();
    box.replaceChildren(...(units.length ? units.map((u) => {
      const all = ids(u);
      const head = h('input', { type: 'checkbox', 'aria-label': `${u.name} 전체`, checked: all.every((i) => picked.has(i)) });
      const boxes = all.map((id) => h('input', { type: 'checkbox', 'data-id': id, checked: picked.has(id) }));
      head.addEventListener('change', () => { all.forEach((id) => (head.checked ? picked.add(id) : picked.delete(id))); boxes.forEach((b) => { b.checked = head.checked; }); change(); });
      boxes.forEach((b) => b.addEventListener('change', () => { if (b.checked) picked.add(b.dataset.id); else picked.delete(b.dataset.id); head.checked = all.every((i) => picked.has(i)); change(); }));
      const label = (u.semester ? `${u.semester}학기 ` : '') + (/^\d+$/.test(u.no) ? `${u.no}단원 ` : `${u.no} `) + u.name;
      return h('details', { class: 'scope-unit' },
        h('summary', {}, h('label', { onclick: (e) => e.stopPropagation() }, head, ' ', label)),
        h('ul', { class: 'scope-lessons' }, (u.lessons?.length ? u.lessons : [[u.name, u.page || '']]).map((l, i) =>
          h('li', {}, h('label', {}, boxes[i], ` ${l[0]}`, l[1] ? h('span', { class: 'muted small' }, ` (${l[1]}쪽)`) : null)))));
    }) : [h('p', { class: 'muted small' }, cur.book ? '이 교과서·학년·학기의 진도표가 없습니다.' : '교과서를 고르면 단원과 차시가 나옵니다.')]));
    summary();
  }
  draw();
  return {
    el: h('div', { class: 'scope-picker' }, box, sum),
    scope: () => buildScope(units, picked),
    guide: () => { const s = buildScope(units, picked); return s.units.length ? scopeGuide(cur, s) : null; },
    set(p, newDoc) { cur = { ...cur, ...p }; if (newDoc !== undefined) doc = newDoc; draw(); },
    pick: () => ({ ...cur }),
  };
}

/**
 * 교과·학년·학기 고르기 + 차시 고르기. 시험 구성·응시 분석 화면이 같이 쓴다.
 * 반환: scopePicker 결과 + { el(선택칸과 목록), stored(): 시험에 저장할 모양(cleanScope) 또는 null }
 */
export function scopeEditor({ pacing, pick, storeKey = '', saved = null, classBooks = null, onChange = () => {} }) {
  const index = pacing;   // loadPacing() 결과(교과서 목록)
  const st = saved?.subject ? { subject: saved.subject, grade: saved.grade, semester: saved.semester ?? null, publisher: saved.publisher || '', book: saved.book || '' } : { ...pick };
  // 저장된 범위에 교과서가 없으면(교과서 구분 전에 만든 시험) 우리 반 교과서로 시작하되, 저장된 범위는 고를 때까지 그대로 둔다
  if (!st.book) {
    const mine = pickBook(index, st.subject, st.grade, classBooks?.textbooks?.[st.subject]);
    if (mine) { st.publisher = mine.publisher; st.book = mine.key; }
  }
  const picker = scopePicker({ pacing: null, pick: st, storeKey, saved, onChange });
  const bookSel = h('select', { 'aria-label': '교과서', id: 'scope-book' });
  const note = h('p', { class: 'muted small', id: 'scope-note' });
  const find = () => (index?.books || []).find((b) => b.subject === st.subject && b.publisher === st.publisher && b.key === st.book && b.grades.includes(Number(st.grade)));
  async function refresh() {
    const list = booksFor(index, st.subject, st.grade);
    if (st.book && !find()) {   // 학년을 바꿔 그 교과서가 없으면 같은 출판사의 다른 저자, 없으면 비움
      const alt = pickBook(index, st.subject, st.grade, { publisher: st.publisher, key: st.book });
      st.publisher = alt?.publisher || ''; st.book = alt?.key || '';
    }
    bookSel.replaceChildren(h('option', { value: '' }, '(교과서 고르기)'), ...list.map((b) => h('option', { value: `${b.publisher}|${b.key}`, selected: b.publisher === st.publisher && b.key === st.book }, bookLabel(b))));
    const bk = find();
    const hasOld = saved?.units?.length && !saved.book;
    note.textContent = !bk
      ? `${hasOld ? '저장된 범위는 그대로 유지됩니다. ' : ''}교과서를 고르면 단원과 차시가 나옵니다. 설정 탭에서 우리 반 교과서를 정해 두면 자동으로 골라집니다.`
      : '';
    picker.set({ ...st }, bk ? await loadBook(bk) : null);
  }
  const sel = (key, label, opts) => h('label', { class: 'block small' }, label, ' ', h('select', { 'aria-label': label, onchange: (e) => {
    const v = e.currentTarget.value; st[key] = key === 'subject' ? v : v === '' ? null : Number(v);
    if (/^영어/.test(st.subject)) st.semester = null; else if (st.semester == null) st.semester = 1;
    if (key === 'subject') { const mine = pickBook(index, st.subject, st.grade, classBooks?.textbooks?.[st.subject]); st.publisher = mine?.publisher || ''; st.book = mine?.key || ''; }
    refresh();   // 교과만 바꿔서는 저장하지 않는다(차시를 고를 때 저장)
  } }, opts.map(([v, t]) => h('option', { value: String(v), selected: String(st[key] ?? '') === String(v) }, t))));
  bookSel.addEventListener('change', () => {
    const [p, ...k] = bookSel.value.split('|'); st.publisher = bookSel.value ? p : ''; st.book = bookSel.value ? k.join('|') : '';
    refresh();
  });
  const el = h('div', { class: 'scope-editor' },
    h('div', { class: 'row' },
      sel('subject', '교과', ['국어', '수학', '사회', '과학', '영어'].map((v) => [v, v])),
      sel('grade', '학년', [3, 4, 5, 6].map((v) => [v, `${v}학년`])),
      sel('semester', '학기', [[1, '1학기'], [2, '2학기']]),
      h('label', { class: 'block small' }, '교과서', ' ', bookSel)),
    note, picker.el);
  refresh();
  return { ...picker, el, ready: refresh, stored: () => cleanScope(picker.pick(), picker.scope()) };
}

/**
 * 문항 만들기 요청문: 드롭다운으로 조건을 고르고, 고른 출제 범위와 합쳐 스킬에 붙여넣을 글 하나를 복사한다.
 * 계산·문구는 model.js의 itemRequest. 고른 값은 이 브라우저에 기억한다.
 */
export function requestForm(ctx, picker, { getMis = null } = {}) {
  const KEY = 'itemreq:v1';
  let st = { items: 10, diffP: 'base', diff: [10, 20, 40, 20, 10], cogP: 'base', cog: [30, 40, 30], figures: 0, exam: true, pdf: true, minutes: 30, wrong: '', misPick: [] };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* 기억한 값이 깨졌으면 기본값 */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 저장 못 해도 동작 */ } };
  const selEls = {};
  const sel = (id, label, opts, val, on) => h('label', { class: 'block small' }, label, ' ',
    (selEls[id] = h('select', { id, 'aria-label': label, onchange: (e) => { on(e.currentTarget.value); keep(); } }, opts.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(val) }, t)))));
  const range = (a, b, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
  const num = (id, label, val, on) => h('label', { class: 'small' }, label, ' ', h('input', { id, type: 'number', min: 0, max: 100, value: String(val), style: 'width:4.5em', onchange: (e) => { on(Number(e.currentTarget.value)); keep(); } }));

  const itemsOpts = [...new Set([5, 8, 10, 12, 15, 20, 25, 30, st.items])].sort((a, b) => a - b).map((n) => [n, `${n}문항`]);
  const diffBox = h('div', { class: 'row', id: 'rq-diff-box' });
  const cogBox = h('div', { class: 'row', id: 'rq-cog-box' });
  const sumNote = h('p', { class: 'muted small', id: 'rq-note', 'aria-live': 'polite' });
  function drawDirect() {
    // 비율 칸은 늘 보인다. 프리셋은 시작값, 숫자를 고치면 드롭다운이 '직접 입력'으로 바뀐다. 칸은 한 번만 만들고 값만 바꾼다(고치던 칸이 사라지며 뒤늦게 변경으로 잡히지 않게)
    const edit = (key, pKey, selId) => (i) => (v) => { st[key][i] = v; st[pKey] = 'custom'; if (selEls[selId]) selEls[selId].value = 'custom'; note(); };
    if (!diffBox.firstChild) {
      diffBox.replaceChildren(...REQ_DIFF.map(([, t], i) => num(`rq-diff-${i}`, `${t}%`, st.diff[i], edit('diff', 'diffP', 'rq-diffp')(i))));
      cogBox.replaceChildren(...REQ_COG.map(([, t], i) => num(`rq-cog-${i}`, `${t}%`, st.cog[i], edit('cog', 'cogP', 'rq-cogp')(i))));
    }
    diffBox.querySelectorAll('input').forEach((el, i) => { el.value = String(st.diff[i]); });
    cogBox.querySelectorAll('input').forEach((el, i) => { el.value = String(st.cog[i]); });
    note();
  }
  function note() {
    const sum = (a) => a.reduce((t, v) => t + Number(v || 0), 0);
    const d = sum(st.diff), c = sum(st.cog);
    sumNote.textContent = `난이도 합 ${d}%, 인지 수준 합 ${c}%${d === 100 && c === 100 ? '' : ' (둘 다 100이어야 요청문을 만들 수 있습니다)'}`;
  }
  const figOpts = () => [...new Set([0, Math.round(st.items * 0.3), Math.round(st.items * 0.5), st.figures])].filter((n) => n <= st.items).sort((a, b) => a - b).map((n) => [n, n === 0 ? '없음' : `${n}문항 이상`]);
  const figSel = h('span', { id: 'rq-fig-wrap' });
  const drawFig = () => figSel.replaceChildren(sel('rq-figures', '그림 문항', figOpts(), st.figures, (v) => { st.figures = Number(v); }));
  const minSel = h('span', { id: 'rq-min-wrap' });
  const drawMin = () => { minSel.hidden = !st.exam; };
  drawFig(); drawMin(); drawDirect();

  const wrong = h('textarea', { id: 'rq-wrong', rows: 2, maxlength: REQ_LIMIT.wrong, placeholder: '예: 분모가 클수록 큰 분수라고 생각한다 (선택)', style: 'width:100%', oninput: (e) => { st.wrong = e.currentTarget.value; keep(); } });
  wrong.value = st.wrong || '';

  // 오개념 사전에서 고르기: 고른 교과·학년에 맞는 것만. 열 때 그린다
  let misAll = null;
  const misList = h('div', { id: 'rq-mis-list', class: 'small' });
  const misBox = h('details', { id: 'rq-mis', class: 'scope-wrap' }, h('summary', {}, '오개념 사전에서 고르기(선택)'), misList);
  async function drawMis() {
    if (!getMis) return;
    if (!misAll) { try { misAll = await getMis(); } catch { misAll = []; } }
    const pk = picker.pick();
    const list = misForRequest(misAll, pk.subject, pk.grade);
    misList.replaceChildren(...(list.length ? list.map((m) => h('label', { class: 'block' },
      h('input', { type: 'checkbox', 'data-code': m.code, checked: st.misPick.includes(m.code), onchange: (e) => {
        st.misPick = e.currentTarget.checked ? [...new Set([...st.misPick, m.code])] : st.misPick.filter((c) => c !== m.code); keep();
      } }), ` ${m.code} ${m.name}`, m.unit ? h('span', { class: 'muted' }, ` (${m.unit})`) : null)) : [h('p', { class: 'muted' }, `${pk.subject} ${pk.grade}학년 오개념이 사전에 없습니다. 아래에 직접 쓰세요.`)]));
  }
  misBox.addEventListener('toggle', () => { if (misBox.open) drawMis(); });
  if (!getMis) misBox.hidden = true;

  const build = () => {
    const guide = picker.guide();
    if (!guide) { ctx.toast('차시를 하나 이상 고르세요.', { type: 'warn' }); return null; }
    // 고른 오개념(코드 이름)과 직접 쓴 글을 합친다
    const pk = picker.pick();
    const picked = (misAll ? misForRequest(misAll, pk.subject, pk.grade) : []).filter((m) => st.misPick.includes(m.code)).map((m) => `${m.code} ${m.name}`);
    const o = { ...st, wrong: [picked.join(', '), st.wrong.trim()].filter(Boolean).join(' / ') };
    const bad = requestProblem(o);
    if (bad) { ctx.toast(bad, { type: 'warn' }); return null; }
    return itemRequest(o, guide);
  };
  return h('div', { class: 'scope-wrap', id: 'rq-form' },
    h('p', { class: 'small' }, h('strong', {}, '문항 만들기 요청문')),
    h('p', { class: 'muted small' }, '위에서 고른 출제 범위와 아래 조건을 한 글로 묶어 복사합니다. Claude의 "단원-평가-문항-개발" 스킬 대화에 붙여넣으면 되묻지 않고 바로 만듭니다.'),
    h('div', { class: 'row' },
      sel('rq-items', '문항 수', itemsOpts, st.items, (v) => { st.items = Number(v); st.figures = Math.min(st.figures, st.items); drawFig(); }),
      sel('rq-diffp', '난이도', [...Object.entries(REQ_DIFF_PRESETS).map(([k, [t]]) => [k, t]), ['custom', '직접 입력']], st.diffP, (v) => { st.diffP = v; if (v !== 'custom') st.diff = [...REQ_DIFF_PRESETS[v][1]]; drawDirect(); }),
      sel('rq-cogp', '인지 수준', [...Object.entries(REQ_COG_PRESETS).map(([k, [t]]) => [k, t]), ['custom', '직접 입력']], st.cogP, (v) => { st.cogP = v; if (v !== 'custom') st.cog = [...REQ_COG_PRESETS[v][1]]; drawDirect(); }),
      figSel,
      sel('rq-exam', '시험', [[1, '함께 만들기'], [0, '문항만']], st.exam ? 1 : 0, (v) => { st.exam = v === '1'; drawMin(); }),
      sel('rq-pdf', '결과 파일', [[1, 'JSON과 PDF 3개'], [0, 'JSON만']], st.pdf ? 1 : 0, (v) => { st.pdf = v === '1'; }),
      h('span', { id: 'rq-min-holder' }, (() => { minSel.append(sel('rq-minutes', '제한 시간', [...new Set([20, 30, 40, 45, 60, st.minutes])].sort((a, b) => a - b).map((n) => [n, `${n}분`]), st.minutes, (v) => { st.minutes = Number(v); })); return minSel; })())),
    diffBox, cogBox, sumNote,
    misBox,
    h('label', { class: 'block small' }, '학생들에게 자주 보이는 오류(직접 쓰기, 선택)', wrong),
    requestBox(ctx, { id: 'rq', build, fileName: 'item-request.txt', copied: '요청문을 복사했습니다. Claude 문항 만들기 스킬 대화에 붙여넣으세요.' }).el);
}

/** 문항 가져오기 화면용: 시험 없이 범위부터 고르고 요청문을 만든다. 처음 열 때 진도표를 읽는다 */
export function requestPanel(ctx, { saved = null } = {}) {
  const body = h('div', { id: 'rqp-body' }, h('p', { class: 'muted small' }, '불러오는 중…'));
  let done = false;
  const box = h('details', { class: 'scope-wrap', id: 'rqp' }, h('summary', {}, h('strong', {}, '문항 만들기 요청문 (Claude에게 보낼 글)')), body);
  box.addEventListener('toggle', async () => {
    if (!box.open || done) return;
    done = true;
    try {
      const pacing = await loadPacing(ctx);
      if (!pacing) { body.replaceChildren(pacingNeeded(() => { done = false; box.dispatchEvent(new Event('toggle')); })); done = false; return; }
      const cb = await loadClassBooks(ctx);
      const editor = scopeEditor({ pacing, classBooks: cb, pick: { subject: '수학', grade: cb.grade || 3, semester: 1 }, storeKey: 'request', saved: typeof saved === 'function' ? saved() : saved });
      body.replaceChildren(h('p', { class: 'muted small' }, '교과·교과서·차시를 고르고 조건을 정하면, 스킬에 붙여넣을 글을 만듭니다. 시험에는 저장되지 않습니다.'), editor.el, requestForm(ctx, editor, { getMis: () => listMis(ctx) }));
    } catch (e) { done = false; ctx.reportError(e, '요청문 준비'); }
  });
  return box;
}

/**
 * 시험 구성 화면용: 위 "출제 범위"에서 고른 범위(picker)를 그대로 쓰는 요청문 칸. 누른 줄 바로 아래로 열린다.
 * getPicker(): 범위 고르기 칸(진도표를 읽기 전에는 null). 범위는 따로 고르지 않고 위 칸을 쓴다.
 */
export function requestHere(ctx, getPicker, { onPickScope = () => {} } = {}) {
  const body = h('div', { id: 'rqh-body' });
  const box = h('details', { class: 'scope-wrap', id: 'rqh' }, h('summary', {}, h('strong', {}, '문항 만들기 요청문 (Claude에게 보낼 글)')), body);
  let form = null, pk = null;
  const line = h('p', { class: 'small', id: 'rqh-range', 'aria-live': 'polite' });
  const draw = () => {
    const picker = getPicker();
    if (!picker) { body.replaceChildren(h('p', { class: 'muted small' }, '교과 진도표를 불러오는 중이거나 읽지 못했습니다.')); form = null; return; }
    if (!form || pk !== picker) { pk = picker; form = requestForm(ctx, picker, { getMis: () => listMis(ctx) }); body.replaceChildren(line, form); }
    const g = picker.guide();
    const n = g ? g.units.reduce((t, u) => t + u.lessons.length, 0) : 0;
    line.replaceChildren(g ? `출제 범위: ${g.subject} ${g.grade}학년${g.semester ? ` ${g.semester}학기` : ''} ${g.book || ''} · ${n}개 차시(교과서 ${g.pages || '-'}쪽) ` : '출제 범위: 아직 고르지 않았습니다. ', h('button', { type: 'button', class: 'btn small ghost', id: 'rqh-scope', onclick: onPickScope }, '범위 고르기·바꾸기'));
  };
  let timer = null;
  box.addEventListener('toggle', () => {   // 열려 있는 동안 위 칸에서 범위를 바꾸면 안내 줄이 따라 바뀐다(조건 입력은 건드리지 않음)
    clearInterval(timer);
    if (box.open) { draw(); timer = setInterval(() => { if (!box.isConnected) return clearInterval(timer); if (form) draw(); }, 600); }
  });
  return box;
}
