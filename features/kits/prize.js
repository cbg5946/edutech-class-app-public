// 경품뽑기: 남은 수량에 비례해 경품을 뽑고, 뽑힌 만큼 수량을 줄인다. 뽑기 방식 5가지는 보이는 모습만 다르고 계산은 같다. STAGE23.md
// 서버에 보내지 않고 이 기기의 localStorage만 쓴다. 학생은 번호로만 다룬다(이름·별명 칸을 만들지 않는다).
import { h, kids, keepView } from '../../core/ui.js';
import { ask } from '../../core/ask.js';
import { iconEl } from '../../core/icons.js';
import { secureRandomInt } from './draw.js';

export const KEY = 'kit.prize.v1';
export const MAX_ITEMS = 20;
export const MAX_QTY = 99;
export const MAX_LIMIT = 10;
export const NAME_MAX = 14;
export const EGG_TAPS = 4;
const MISS_ID = 'miss';

export const MODES = [
  { id: 'capsule', name: '캡슐 뽑기', icon: 'capsule', todo: '손잡이를 누르세요' },
  { id: 'cards', name: '카드 뒤집기', icon: 'cards', todo: '카드 한 장을 고르세요' },
  { id: 'chest', name: '보물상자', icon: 'chest', todo: '상자 하나를 고르세요' },
  { id: 'balloon', name: '풍선 터뜨리기', icon: 'balloon', todo: '풍선 하나를 누르세요' },
  { id: 'egg', name: '알 부화', icon: 'egg', todo: '알을 두드리세요' },
];
/** 등급은 색이 아니라 글자와 별 개수로 구분한다 */
export const GRADES = [{ id: 'basic', name: '보통', stars: 0 }, { id: 'good', name: '좋음', stars: 1 }, { id: 'special', name: '특별', stars: 2 }];
export const PRIZE_ICONS = [
  ['gift', '선물'], ['pencil', '연필'], ['star', '별'], ['heart', '하트'], ['ticket', '이용권'], ['candy', '사탕'], ['book', '책'], ['chair', '자리'],
  ['ball', '공'], ['music', '음악'], ['palette', '미술'], ['puzzle', '퍼즐'], ['leaf', '식물'], ['trophy', '트로피'], ['camera', '사진'], ['timer', '시간'],
];

// ── 계산(화면 없음, tests/prize.test.mjs) ──
const clamp = (n, lo, hi, or = lo) => { const v = Math.trunc(Number(n)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or; };
const oneOf = (list, id) => (list.some((x) => x.id === id) ? id : list[0].id);
export const cleanName = (s) => String(s ?? '').trim().slice(0, NAME_MAX);

function cleanItem(x) {
  const miss = x?.id === MISS_ID;
  return {
    id: String(x?.id ?? ''), name: miss ? '꽝' : cleanName(x?.name), miss, qty: clamp(x?.qty, 0, MAX_QTY),
    icon: miss ? 'leaf' : PRIZE_ICONS.some(([i]) => i === x?.icon) ? x.icon : 'gift', grade: miss ? 'basic' : oneOf(GRADES, x?.grade),
  };
}

/** 저장된 값을 안전한 모양으로. 깨졌거나 없으면 처음 상태(경품 없음, 꽝 5개, 1인 1회) */
export function cleanState(v) {
  const raw = Array.isArray(v?.items) ? v.items.map(cleanItem) : [];
  const seen = new Set();
  const prizes = raw.filter((x) => !x.miss && x.id && !seen.has(x.id) && seen.add(x.id)).slice(0, MAX_ITEMS);
  return {
    items: [...prizes, raw.find((x) => x.miss) || cleanItem({ id: MISS_ID, qty: 5 })],
    limit: clamp(v?.limit, 1, MAX_LIMIT),
    extra: Object.fromEntries(Object.entries(v?.extra || {}).map(([k, n]) => [k, clamp(n, 0, 99)]).filter(([, n]) => n > 0)),
    mode: oneOf(MODES, v?.mode), board: v?.board !== false, calm: !!v?.calm, muted: !!v?.muted,
    log: (Array.isArray(v?.log) ? v.log : []).filter((r) => r && r.sid && r.item).map((r) => ({ at: Number(r.at) || 0, sid: String(r.sid), number: Number(r.number) || 0, item: cleanItem(r.item) })),
  };
}

export const total = (items) => items.reduce((a, x) => a + x.qty, 0);
/** 꽝을 뺀 경품이 몇 개 남았나. 0이면 뽑기를 멈춘다 */
export const prizesLeft = (items) => total(items.filter((x) => !x.miss));
export const used = (st, sid) => st.log.filter((r) => r.sid === sid).length;
export const turnsLeft = (st, sid) => Math.max(0, st.limit + (st.extra[sid] || 0) - used(st, sid));

/** 뽑힐 확률 글자. 어림한 값이 0%나 100%로 보이지 않게 한다 */
export function chance(qty, all) {
  if (!all || !qty) return '0%';
  if (qty === all) return '100%';
  const p = (qty / all) * 100;
  return `${Number(Math.min(99.9, Math.max(0.1, p)).toFixed(p < 10 || p > 99 ? 1 : 0))}%`;
}

/** 남은 수량만큼의 표를 한 통에 넣고 하나를 꺼낸다. 0개인 것은 나오지 않는다 */
export function pickItem(items, rng = secureRandomInt) {
  let n = rng(total(items));
  for (const x of items) { if (n < x.qty) return x; n -= x.qty; }
  return null;
}

/** 한 번 뽑기: 고르기·수량 줄이기·기록을 한꺼번에 한 새 상태. 뽑을 수 없으면 이유만 돌려준다 */
export function drawOne(st, student, { rng = secureRandomInt, now = Date.now() } = {}) {
  if (!prizesLeft(st.items)) return { error: 'empty' };
  if (!turnsLeft(st, student.sid)) return { error: 'limit' };
  const item = pickItem(st.items, rng);
  const row = { at: now, sid: student.sid, number: student.number, item: { ...item, qty: 0 } };
  return { row, state: { ...st, items: st.items.map((x) => (x.id === item.id ? { ...x, qty: x.qty - 1 } : x)), log: [...st.log, row] } };
}

/** 직전 뽑기 1건 취소: 기록을 빼면 횟수가 돌아오고, 수량도 1 늘린다. 그사이 지운 경품이면 1개로 되살린다 */
export function undoLast(st) {
  const row = st.log.at(-1);
  if (!row) return st;
  const has = st.items.some((x) => x.id === row.item.id);
  const back = has ? st.items.map((x) => (x.id === row.item.id ? { ...x, qty: Math.min(MAX_QTY, x.qty + 1) } : x)) : [{ ...row.item, qty: 1 }, ...st.items];
  return { ...st, items: back, log: st.log.slice(0, -1) };
}

/** 기록과 한 번 더 허용한 것을 지운다. 경품과 남은 수량은 그대로 */
export const clearLog = (st) => ({ ...st, log: [], extra: {} });

const when = (at) => { const d = new Date(at); const p = (n) => String(n).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
/** 표 프로그램에 붙여넣을 수 있는 글(칸은 탭으로 나눔), 뽑은 순서대로 */
export const logText = (log) => ['시각\t번호\t결과', ...log.map((r) => `${when(r.at)}\t${r.number}번\t${r.item.name}`)].join('\n');

const read = () => { try { return cleanState(JSON.parse(localStorage.getItem(KEY))); } catch { return cleanState(null); } };
/** 새 학년 초기화(core/termend.js)가 부른다: 이 기기에 남은 학생 번호를 지운다 */
export function clearSavedLog() {
  try { if (localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(clearLog(read()))); } catch { /* 저장소를 못 쓰면 지울 것도 없다 */ }
}

// ── 그림: 이 파일에 적어 둔 SVG 글만 쓴다(입력한 글은 넣지 않는다) ──
function art(viewBox, cls, body) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('class', `pz-art ${cls}`);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = body;
  return s;
}
const ball = (x, y, r, c) => `<g transform="translate(${x} ${y})"><path class="pz-f${c}" d="M${-r} 0a${r} ${r} 0 0 1 ${2 * r} 0z"/><path class="pz-paper" d="M${-r} 0a${r} ${r} 0 0 0 ${2 * r} 0z"/><circle class="pz-line" r="${r}"/><path class="pz-line" d="M${-r} 0h${2 * r}"/></g>`;
const capsuleArt = () => art('0 0 240 300', 'pz-capsule', `
  <circle class="pz-glass" cx="120" cy="100" r="86"/>
  <g class="pz-balls">${[[70, 150, 0], [104, 162, 1], [140, 162, 2], [172, 148, 0], [84, 120, 2], [120, 128, 0], [156, 118, 1], [102, 92, 1], [138, 90, 2]].map(([x, y, c]) => ball(x, y, 18, c)).join('')}</g>
  <path class="pz-body" d="M44 176h152l14 112H30z"/><path class="pz-line" d="M36 176h168"/>
  <g class="pz-knob"><circle class="pz-paper" cx="96" cy="228" r="26"/><circle class="pz-line" cx="96" cy="228" r="26"/><rect class="pz-f1" x="90" y="206" width="12" height="44"/><rect class="pz-line" x="90" y="206" width="12" height="44"/></g>
  <path class="pz-hole" d="M144 214h40v44h-40z"/>
  <g class="pz-out"><g class="pz-top"><path class="pz-f1" d="M142 262a22 22 0 0 1 44 0z"/><path class="pz-line" d="M142 262a22 22 0 0 1 44 0z"/></g><path class="pz-paper" d="M142 262a22 22 0 0 0 44 0z"/><path class="pz-line" d="M142 262a22 22 0 0 0 44 0z"/></g>`);
const chestArt = () => art('0 0 140 130', 'pz-chest', `
  <g class="pz-rays"><path class="pz-ray" d="M70 40V6M46 44L30 16M94 44l16-28M28 56L8 40M112 56l20-16"/></g>
  <path class="pz-body" d="M16 66h108v54H16z"/><path class="pz-line" d="M16 66h108v54H16zM36 66v54M104 66v54"/>
  <g class="pz-lid"><path class="pz-f1" d="M16 66V52a22 22 0 0 1 22-22h64a22 22 0 0 1 22 22v14z"/><path class="pz-line" d="M16 66V52a22 22 0 0 1 22-22h64a22 22 0 0 1 22 22v14zM36 30v36M104 30v36"/></g>
  <g class="pz-lock"><rect class="pz-paper" x="60" y="58" width="20" height="22"/><rect class="pz-line" x="60" y="58" width="20" height="22"/><path class="pz-line" d="M70 66v6"/></g>`);
const balloonArt = (c) => art('0 0 90 160', 'pz-balloon', `
  <g class="pz-skin"><path class="pz-f${c}" d="M45 104C18 92 8 66 8 46a37 37 0 0 1 74 0c0 20-10 46-37 58z"/><path class="pz-line" d="M45 104C18 92 8 66 8 46a37 37 0 0 1 74 0c0 20-10 46-37 58zM39 112h12l-6-8zM45 112c-8 14 8 24 0 44"/><path class="pz-line" d="M24 44a22 22 0 0 1 14-20"/></g>
  <g class="pz-burst"><path class="pz-ray" d="M45 30V8M26 38L10 22M64 38l16-16M20 58H2M70 58h18M28 74L14 88M62 74l14 14"/></g>
  <g class="pz-note"><rect class="pz-paper" x="27" y="44" width="36" height="28"/><path class="pz-line" d="M27 44h36v28H27zM34 53h22M34 62h14"/></g>`);
const ZIG = 'L147 126L124 150L100 128L76 150L53 126';
const eggArt = () => art('0 0 200 245', 'pz-egg', `
  <g class="pz-low"><path class="pz-f3" d="M30 140L53 126L76 150L100 128L124 150L147 126L170 140C170 196 140 228 100 228S30 196 30 140z"/><path class="pz-line pz-edge" d="M30 140L53 126L76 150L100 128L124 150L147 126L170 140"/><path class="pz-line" d="M30 140C30 196 60 228 100 228S170 196 170 140"/></g>
  <g class="pz-up"><path class="pz-f3" d="M30 140C30 70 70 20 100 20S170 70 170 140${ZIG}z"/><path class="pz-line pz-edge" d="M170 140${ZIG}L30 140"/><path class="pz-line" d="M30 140C30 70 70 20 100 20S170 70 170 140"/><path class="pz-spot" d="M72 74a9 9 0 1 0 .1 0zM126 58a7 7 0 1 0 .1 0zM112 100a6 6 0 1 0 .1 0z"/></g>
  <path class="pz-line pz-crack" data-k="1" d="M100 128L76 150L53 126"/><path class="pz-line pz-crack" data-k="2" d="M100 128L124 150L147 126L170 140M53 126L30 140"/><path class="pz-line pz-crack" data-k="3" d="M100 128L92 104L104 88M124 150L132 172L122 188"/>`);

function mount(el, ctx) {
  document.head.append(h('link', { rel: 'stylesheet', href: new URL('./prize.css', import.meta.url).href, 'data-prize': '' }));
  let st = read();
  let tab = prizesLeft(st.items) ? 'draw' : 'setup';
  let students = null;   // 명단을 읽기 전에는 null
  let who = null;        // 지금 차례인 학생
  let busy = false;      // 연출 중에는 화면을 바꾸거나 다시 뽑지 못한다
  let alive = true;
  let ac = null;
  let taps = 0;
  const timers = new Set();
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => st.calm || still.matches;
  const wait = (ms) => new Promise((ok) => { const t = setTimeout(() => { timers.delete(t); ok(); }, calm() ? 0 : ms); timers.add(t); });
  let saveFailed = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); saveFailed = false; } catch { saveFailed = true; } };
  const set = (next) => { st = next; save(); };
  const say = (text) => { status.textContent = text; };

  // ── 소리(룰렛과 같은 방식: 소리 파일 없이 만든다) ──
  const wake = () => {
    if (!ac && (window.AudioContext || window.webkitAudioContext)) ac = new (window.AudioContext || window.webkitAudioContext)();
    ac?.resume?.();
  };
  function note(freq, at, len, type = 'sine', vol = 0.22, to = freq) {
    if (st.muted || !ac) return;
    const t = ac.currentTime + at;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + len + 0.02);
  }
  const sound = {
    rattle: () => { for (let i = 0; i < 7; i++) note(220 + (i % 3) * 60, i * 0.12, 0.06, 'square', 0.06); },
    roll: () => note(420, 0, 0.5, 'triangle', 0.16, 160),
    flip: () => note(500, 0, 0.12, 'triangle', 0.16, 900),
    creak: () => note(150, 0, 0.45, 'sawtooth', 0.07, 320),
    pop: () => { note(900, 0, 0.09, 'square', 0.2, 90); note(180, 0.02, 0.12, 'triangle', 0.2, 60); },
    crack: () => note(1300, 0, 0.05, 'square', 0.1, 500),
    win: (grade) => [523, 659, 784, 1047, ...(grade === 'special' ? [1319, 1568] : [])].forEach((f, i) => note(f, i * 0.13, 0.4, 'triangle', 0.26)),
    miss: () => { note(392, 0, 0.25, 'triangle', 0.18); note(330, 0.2, 0.35, 'triangle', 0.18); },
  };

  // ── 뼈대 ──
  const TABS = [['setup', '준비'], ['draw', '뽑기'], ['log', '기록']];
  const tabBtns = TABS.map(([id, name]) => h('button', { type: 'button', class: 'btn pz-tab', 'data-tab': id, onclick: () => openTab(id) }, name));
  const soundBtn = h('button', { type: 'button', class: 'btn ghost', 'data-test': 'pz-mute', onclick: () => { set({ ...st, muted: !st.muted }); drawBar(); } });
  const fullBtn = h('button', { type: 'button', class: 'btn ghost pz-full', onclick: () => {
    if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
    else root.requestFullscreen?.().catch(() => {});
  } });
  const status = h('p', { class: 'pz-status', role: 'status', 'data-test': 'pz-status' });
  const body = h('div', { class: 'pz-body' });
  const root = h('div', { class: 'pz' }, h('div', { class: 'row pz-bar' }, h('div', { class: 'row pz-tabs', role: 'group', 'aria-label': '화면' }, tabBtns), h('span', { class: 'spacer' }), soundBtn, fullBtn), status, body);
  el.append(root);

  function drawBar() {
    for (const b of tabBtns) { const on = b.dataset.tab === tab; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = busy; }
    soundBtn.replaceChildren(iconEl(st.muted ? 'volume-off' : 'volume', 20), st.muted ? ' 소리 꺼짐' : ' 소리 켜짐');
    fullBtn.replaceChildren(iconEl('expand', 20), document.fullscreenElement === root ? ' 전체 화면 끝내기' : ' 전체 화면');
  }
  function openTab(id) { if (busy) return; tab = id; who = null; say(''); draw(); }
  function draw() {
    drawBar();
    root.classList.toggle('calm', calm());
    body.replaceChildren(...kids(tab === 'setup' ? setupView() : tab === 'log' ? logView() : drawView()));
    if (saveFailed) say('이 기기에 저장하지 못했습니다. 창을 닫으면 지금 내용이 사라집니다.');
  }
  const redraw = (e) => keepView(draw, e?.currentTarget);

  // ── 준비 ──
  const editItem = (id, patch) => set({ ...st, items: st.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const addItems = (list) => {
    const miss = st.items.find((x) => x.miss);
    const base = Date.now().toString(36);
    const more = list.map((x, i) => cleanItem({ id: `p${base}${i}${secureRandomInt(1e6)}`, qty: 1, ...x }));
    set({ ...st, items: [...st.items.filter((x) => !x.miss), ...more, miss] });
  };
  function stepper(name, get, put, lo, hi) {
    const num = h('input', { type: 'number', inputmode: 'numeric', min: String(lo), max: String(hi), value: String(get()), class: 'pz-num', 'aria-label': name });
    const down = h('button', { type: 'button', class: 'btn pz-step', 'aria-label': `${name} 줄이기` }, iconEl('minus', 18));
    const up = h('button', { type: 'button', class: 'btn pz-step', 'aria-label': `${name} 늘리기` }, iconEl('plus', 18));
    const sync = () => { num.value = String(get()); down.disabled = get() <= lo; up.disabled = get() >= hi; };
    const go = (v) => { put(clamp(v, lo, hi, get())); sync(); };
    down.addEventListener('click', () => go(get() - 1));
    up.addEventListener('click', () => go(get() + 1));
    num.addEventListener('change', () => go(num.value === '' ? get() : num.value));
    sync();
    return h('div', { class: 'pz-stepper', role: 'group', 'aria-label': name }, down, num, up);
  }
  const itemOf = (id) => st.items.find((x) => x.id === id);

  function setupView() {
    const pct = new Map();
    const note2 = h('p', { class: 'muted small', 'data-test': 'pz-total' });
    const sync = () => {
      const all = total(st.items);
      for (const [id, s] of pct) s.textContent = chance(itemOf(id)?.qty, all);
      const left = prizesLeft(st.items);
      note2.textContent = left ? `경품 ${left}개, 꽝 ${itemOf(MISS_ID).qty}개. 뽑힐 확률은 남은 수량에 비례하고, 뽑힐 때마다 1개씩 줄어듭니다.` : '경품을 1개 이상 넣으면 뽑을 수 있습니다.';
      start.disabled = !left;
    };
    const start = h('button', { type: 'button', class: 'btn primary big', 'data-test': 'pz-start', onclick: () => openTab('draw') }, '뽑기 시작');
    const row = (x) => {
      const label = () => itemOf(x.id)?.name || '새 경품';
      const p = h('span', { class: 'pz-pct', 'data-test': 'pz-pct' });
      pct.set(x.id, p);
      const qty = stepper(`${label()} 수량`, () => itemOf(x.id)?.qty ?? 0, (v) => { editItem(x.id, { qty: v }); sync(); }, 0, MAX_QTY);
      if (x.miss) return h('li', { class: 'pz-row', 'data-id': x.id }, h('span', { class: 'pz-ico' }, iconEl(x.icon, 24)), h('b', { class: 'pz-name' }, '꽝'), h('span', { class: 'muted small pz-missnote' }, '0개로 하면 꽝 없이 뽑습니다'), qty, p, h('span', { class: 'pz-del' }));
      const ico = h('span', { class: 'pz-ico' }, iconEl(x.icon, 24));
      return h('li', { class: 'pz-row', 'data-id': x.id }, ico,
        h('input', { type: 'text', class: 'pz-name', maxlength: String(NAME_MAX), value: x.name, placeholder: '경품 이름', 'aria-label': '경품 이름', autocomplete: 'off', oninput: (e) => editItem(x.id, { name: cleanName(e.target.value) }) }),
        h('select', { class: 'pz-sel', 'aria-label': `${label()} 그림`, onchange: (e) => { editItem(x.id, { icon: e.target.value }); ico.replaceChildren(iconEl(e.target.value, 24)); } }, PRIZE_ICONS.map(([id, n]) => h('option', { value: id, selected: id === x.icon }, n))),
        h('select', { class: 'pz-sel', 'aria-label': `${label()} 등급`, onchange: (e) => editItem(x.id, { grade: e.target.value }) }, GRADES.map((g) => h('option', { value: g.id, selected: g.id === x.grade }, g.name))),
        qty, p,
        h('button', { type: 'button', class: 'btn ghost pz-del', 'aria-label': `${label()} 지우기`, onclick: async (e) => {
          const b = e.currentTarget;
          if (itemOf(x.id)?.name && !(await ask(`"${label()}"을(를) 경품에서 뺄까요?`, { ok: '빼기', danger: true }))) return;
          set({ ...st, items: st.items.filter((y) => y.id !== x.id) });
          keepView(draw, b);
        } }, iconEl('close', 18)));
    };
    const prizes = st.items.filter((x) => !x.miss);
    const list = h('ul', { class: 'pz-list', 'data-test': 'pz-list' }, st.items.map(row));
    const add = h('button', { type: 'button', class: 'btn', disabled: prizes.length >= MAX_ITEMS, onclick: (e) => {
      addItems([{}]); redraw(e);
      body.querySelector('.pz-row:nth-last-child(2) input.pz-name')?.focus();
    } }, '＋ 경품 넣기');
    const sample = prizes.length ? null : h('button', { type: 'button', class: 'btn ghost', onclick: (e) => {
      addItems([{ name: '연필', icon: 'pencil', qty: 6 }, { name: '스티커', icon: 'star', qty: 12 }, { name: '자리 선택권', icon: 'chair', qty: 2, grade: 'special' }]); redraw(e);
    } }, '예시 넣어 보기');
    const check = (key, text, flip = false) => h('label', { class: 'pz-opt' }, h('input', { type: 'checkbox', checked: st[key] !== flip, onchange: (e) => { set({ ...st, [key]: e.target.checked !== flip }); root.classList.toggle('calm', calm()); } }), ` ${text}`);
    const modes = h('div', { class: 'pz-modes', role: 'group', 'aria-label': '뽑기 방식' }, MODES.map((m) => h('button', { type: 'button', class: `btn pz-mode${st.mode === m.id ? ' on' : ''}`, 'data-mode': m.id, 'aria-pressed': String(st.mode === m.id), onclick: (e) => { set({ ...st, mode: m.id }); redraw(e); } }, iconEl(m.icon, 24), m.name)));
    const view = h('div', { class: 'pz-setup' },
      h('section', { class: 'pz-sec' }, h('h3', {}, '경품과 남은 수량'), list, h('div', { class: 'row wrap' }, add, sample), note2),
      h('section', { class: 'pz-sec' }, start, h('h3', {}, '뽑기 방식'), modes,
        h('h3', {}, '설정'),
        h('div', { class: 'row pz-limit' }, h('span', {}, '한 사람이 뽑는 횟수'), stepper('한 사람이 뽑는 횟수', () => st.limit, (v) => set({ ...st, limit: v }), 1, MAX_LIMIT)),
        check('board', '남은 경품과 확률 보여 주기'), check('calm', '움직이는 효과 쓰기', true)));
    sync();
    return view;
  }

  // ── 뽑기 ──
  const undoBtn = () => {
    const last = st.log.at(-1);
    return h('button', { type: 'button', class: 'btn', disabled: !last, 'data-test': 'pz-undo', onclick: async (e) => {
      const b = e.currentTarget;
      if (!(await ask(`${last.number}번이 뽑은 "${last.item.name}"을(를) 취소할까요? 수량과 뽑은 횟수도 되돌아갑니다.`, { ok: '취소하기' })) || !alive || st.log.at(-1) !== last) return;
      set(undoLast(st));
      keepView(draw, b);
      say(`${last.number}번의 뽑기를 취소했습니다.`);
    } }, '직전 뽑기 되돌리기');
  };

  function boardView() {
    if (!st.board) return null;
    const all = total(st.items);
    return h('aside', { class: 'pz-board', 'data-test': 'pz-board', 'aria-label': '남은 경품' }, h('h3', {}, '남은 경품'),
      h('ul', {}, st.items.filter((x) => x.miss ? x.qty : x.name || x.qty).map((x) => h('li', { class: x.qty ? '' : 'gone', 'data-id': x.id },
        iconEl(x.icon, 22), h('span', { class: 'pz-bname' }, x.name || '경품', stars(x.grade)), h('b', {}, x.qty ? `${x.qty}개` : '끝'), h('span', { class: 'pz-pct' }, x.qty ? chance(x.qty, all) : '')))));
  }
  const gradeOf = (id) => GRADES.find((g) => g.id === id) || GRADES[0];
  const stars = (id) => { const g = gradeOf(id); return g.stars ? h('span', { class: 'pz-grade' }, Array.from({ length: g.stars }, () => iconEl('star', 14)), g.name) : null; };

  function drawView() {
    const board = boardView();
    const wrap = (...x) => h('div', { class: `pz-draw${board ? '' : ' solo'}` }, h('div', { class: 'pz-main' }, kids(...x)), board);
    const msg = (text, btn) => wrap(h('div', { class: 'pz-empty', 'data-test': 'pz-empty' }, h('p', {}, text), btn), st.log.length ? h('div', { class: 'row pz-foot' }, undoBtn()) : null);
    if (!prizesLeft(st.items)) return msg(st.log.length ? '경품이 모두 나갔습니다.' : '아직 넣은 경품이 없습니다.', h('button', { type: 'button', class: 'btn primary', onclick: () => openTab('setup') }, st.log.length ? '경품 더 넣기' : '경품 넣으러 가기'));
    if (!students) return msg('학생 명단을 불러오는 중…');
    if (!students.length) return msg('학생 명단이 비어 있습니다. 학급 앱의 설정에서 명단을 먼저 만드세요.');
    if (!who) {
      return wrap(h('h2', { class: 'pz-turn' }, '몇 번이 뽑을까요?'),
        h('div', { class: 'pz-nums', 'data-test': 'pz-nums' }, students.map((s) => {
          const left = turnsLeft(st, s.sid);
          return h('button', { type: 'button', class: `btn pz-no${left ? '' : ' done'}`, 'data-sid': s.sid, 'aria-label': `${s.number}번${left ? '' : ' 이미 뽑음'}`, onclick: () => choose(s) }, h('b', {}, String(s.number)), left ? null : h('span', { class: 'small' }, iconEl('check', 14), '뽑음'));
        })), h('div', { class: 'row pz-foot' }, undoBtn()));
    }
    const m = MODES.find((x) => x.id === st.mode);
    taps = 0;
    return wrap(h('h2', { class: 'pz-turn', 'data-test': 'pz-turn' }, h('b', {}, `${who.number}번`), ' 차례'),
      h('div', { class: 'pz-stage', 'data-mode': m.id }, choices(m.id)),
      h('div', { class: 'row wrap pz-foot' }, h('p', { class: 'pz-todo' }, m.todo), h('button', { type: 'button', class: 'btn', 'data-test': 'pz-back', onclick: () => { if (busy) return; who = null; draw(); } }, '번호 다시 고르기')));
  }

  async function choose(s) {
    if (busy) return;
    if (!turnsLeft(st, s.sid)) {
      if (!(await ask(`${s.number}번은 이미 ${used(st, s.sid)}번 뽑았습니다. 한 번 더 뽑게 할까요?`, { ok: '한 번 더' })) || !alive || busy) return;
      set({ ...st, extra: { ...st.extra, [s.sid]: (st.extra[s.sid] || 0) + 1 } });
    }
    who = s;
    say('');
    draw();
    body.querySelector('.pz-pick')?.focus({ preventScroll: true });
  }

  /** 뽑기 방식마다 누를 것들. 무엇을 눌러도 확률은 같다 */
  function choices(mode) {
    const btn = (label, inner, i = 0) => h('button', { type: 'button', class: `pz-pick pz-p-${mode}`, 'aria-label': label, style: `--i:${i}`, onclick: (e) => press(e.currentTarget) }, inner);
    if (mode === 'capsule') return [btn('손잡이 누르기', capsuleArt())];
    if (mode === 'egg') return [btn('알 두드리기', eggArt())];
    if (mode === 'chest') return [1, 2, 3].map((n) => btn(`상자 ${n}`, chestArt(), n));
    if (mode === 'balloon') return [0, 1, 2, 3, 4].map((n) => btn(`풍선 ${n + 1}`, balloonArt([1, 0, 2, 1, 0][n]), n));
    const n = Math.min(12, Math.max(2, total(st.items)));
    const list = Array.from({ length: n }, (_, i) => btn(`카드 ${i + 1}`, h('span', { class: 'pz-flip' }, h('span', { class: 'pz-back' }, iconEl('gift', 40)), h('span', { class: 'pz-front' })), i));
    const cols = n <= 6 ? n : Math.ceil(n / 2);
    return [h('div', { class: 'pz-cards', style: `--cols:${cols};--rows:${Math.ceil(n / cols)}` }, list)];
  }

  async function press(b) {
    if (busy || !who) return;
    wake();
    const mode = st.mode;
    if (mode === 'egg' && ++taps < EGG_TAPS) {
      b.dataset.k = String(taps);
      sound.crack();
      b.classList.remove('hit');
      void b.offsetWidth;   // 같은 흔들림을 다시 시작하게
      b.classList.add('hit');
      return;
    }
    busy = true;   // 여기부터 결과를 보여 줄 때까지 다른 누름은 받지 않는다
    const me = who;
    const r = drawOne(st, me);
    if (r.error) { busy = false; who = null; draw(); return; }
    set(r.state);   // 연출 전에 저장한다: 도중에 창을 닫아도 결과가 한 번만 남는다
    drawBar();
    root.classList.add('busy');
    b.classList.add('go');
    const item = r.row.item;
    if (mode === 'capsule') { sound.rattle(); await wait(950); b.classList.add('roll'); sound.roll(); await wait(750); b.classList.add('open'); sound.flip(); await wait(550); }
    else if (mode === 'cards') { b.querySelector('.pz-front').replaceChildren(iconEl(item.icon, 40), h('span', {}, item.name || '경품')); sound.flip(); await wait(1100); }
    else if (mode === 'chest') { await wait(500); b.classList.add('open'); sound.creak(); await wait(900); }
    else if (mode === 'balloon') { await wait(350); b.classList.add('open'); sound.pop(); await wait(950); }
    else { b.dataset.k = String(EGG_TAPS); b.classList.add('open'); sound.crack(); await wait(900); }
    if (!alive) return;
    showResult(me, item);
  }

  function showResult(me, item) {
    const done = () => {
      pop.remove();
      busy = false;
      who = null;
      root.classList.remove('busy');
      draw();
      body.querySelector(`[data-sid="${me.sid}"]`)?.focus({ preventScroll: true });
    };
    const ok = h('button', { type: 'button', class: 'btn primary big', disabled: true, onclick: done }, '확인');   // 이어 누르던 손이 결과를 바로 닫지 않게 잠깐 뒤에 켠다
    const bits = item.miss || calm() ? [] : Array.from({ length: item.grade === 'special' ? 36 : 20 }, (_, i) => h('i', { class: `pz-bit c${i % 3}`, style: `--x:${secureRandomInt(100)};--d:${secureRandomInt(60) / 100}s;--r:${secureRandomInt(360)}deg` }));
    const pop = h('div', { class: 'pz-pop', role: 'dialog', 'aria-modal': 'true', 'aria-label': '뽑기 결과', 'data-test': 'pz-pop' }, h('div', { class: 'pz-bits', 'aria-hidden': 'true' }, bits),
      h('div', { class: `pz-popbox${item.miss ? ' miss' : ''}` }, h('p', { class: 'pz-who' }, `${me.number}번`), h('span', { class: 'pz-big' }, iconEl(item.icon, 96)),
        h('p', { class: 'pz-res', 'data-test': 'pz-result' }, item.name || '경품'), item.miss ? h('p', {}, '다음 기회에 다시 만나요') : stars(item.grade), ok));
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); if (!ok.disabled) done(); }
      if (e.key === 'Tab') e.preventDefault();   // 누를 것은 '확인' 하나뿐
    });
    root.append(pop);
    pop.tabIndex = -1;
    pop.focus();
    const t = setTimeout(() => { timers.delete(t); ok.disabled = false; ok.focus(); }, 500);
    timers.add(t);
    if (item.miss) sound.miss(); else sound.win(item.grade);
  }

  // ── 기록 ──
  function logView() {
    const copy = h('button', { type: 'button', class: 'btn', disabled: !st.log.length, onclick: async () => {
      try { await navigator.clipboard.writeText(logText(st.log)); say('기록을 복사했습니다. 표 프로그램이나 메모에 붙여넣을 수 있습니다.'); } catch { say('복사하지 못했습니다. 아래 기록을 직접 골라 복사해 주세요.'); }
    } }, '기록 복사');
    const clear = h('button', { type: 'button', class: 'btn ghost danger', disabled: !st.log.length, onclick: async (e) => {
      const b = e.currentTarget;
      if (!(await ask(`뽑기 기록 ${st.log.length}개를 모두 지울까요? 모든 번호가 다시 뽑을 수 있게 됩니다. 남은 경품 수량은 그대로입니다. 되돌릴 수 없습니다.`, { ok: '모두 지우기', danger: true }))) return;
      set(clearLog(st));
      keepView(draw, b);
      say('기록을 지웠습니다.');
    } }, '기록 초기화');
    return h('div', { class: 'pz-log' }, h('div', { class: 'row wrap' }, undoBtn(), copy, clear),
      st.log.length ? h('ol', { class: 'pz-loglist', 'data-test': 'pz-log' }, [...st.log].reverse().map((r) => h('li', {}, h('b', {}, `${r.number}번`), iconEl(r.item.icon, 20), h('span', {}, r.item.name || '경품', stars(r.item.grade)), h('span', { class: 'muted small' }, when(r.at))))) : h('p', { class: 'muted' }, '아직 뽑은 기록이 없습니다.'),
      h('p', { class: 'muted small' }, '기록은 이 기기에만 남습니다. 다른 컴퓨터에서는 보이지 않습니다.'));
  }

  const onFull = () => { root.classList.toggle('full', document.fullscreenElement === root); drawBar(); };
  const onStore = (e) => { if (e.key !== KEY || busy) return; st = read(); who = null; draw(); };   // 다른 창에서 바꾸면(새 학년 초기화 등) 따라간다
  document.addEventListener('fullscreenchange', onFull);
  window.addEventListener('storage', onStore);
  draw();
  ctx.roster().then((list) => {
    if (!alive) return;
    students = list.filter((s) => s.active !== false);
    if (tab === 'draw' && !busy) draw();
  }).catch((e) => { students = []; ctx.reportError(e, '명단 불러오기'); if (alive && tab === 'draw') draw(); });

  return () => {
    alive = false;
    for (const t of timers) clearTimeout(t);
    document.removeEventListener('fullscreenchange', onFull);
    window.removeEventListener('storage', onStore);
    document.querySelector('link[data-prize]')?.remove();
    ac?.close?.();
  };
}

export default {
  id: 'prize',
  name: '경품뽑기',
  icon: 'gift',
  roles: ['teacher'],
  kind: 'kit',
  category: '학급운영',
  mount,
};
