// 키트: 룰렛. 항목(가중치)으로 원판을 나누고, 돌리기 전에 crypto 난수로 당첨 항목을 먼저 정한 뒤
// 화살표가 그 칸 안(경계선 제외)에서 멈추도록 각도를 계산한다. Firestore에 저장하지 않고 localStorage만 쓴다.
import { h, keepView } from '../../core/ui.js';
import { ask } from '../../core/ask.js';
import { iconEl } from '../../core/icons.js';

export const MAX_ITEMS = 60;
export const MAX_LEN = 30;
export const MAX_WEIGHT = 1000;
export const PALETTE = 13;
export const MIN_MS = 3000;
export const MAX_MS = 4000;
const TWO32 = 2 ** 32;

/** 0 이상 1 미만의 난수. Math.random() 대신 crypto (Uint32 값 ÷ 2^32) */
export function rand01(cryptoObj = globalThis.crypto) {
  const buf = new Uint32Array(1);
  cryptoObj.getRandomValues(buf);
  return buf[0] / TWO32;
}

/** 붙여넣은 글을 줄 단위 항목으로. 빈 줄은 버리고 앞뒤 공백을 지운다. */
export function parseLines(text) {
  return String(text ?? '').split(/\r?\n/).map((s) => s.trim().slice(0, MAX_LEN)).filter(Boolean);
}

/** 가중치: 0보다 큰 수만 인정. 아니면 fallback */
export function cleanWeight(v, fallback = 1) {
  const n = typeof v === 'string' ? Number(v.trim()) : Number(v);
  if (!Number.isFinite(n) || n <= 0 || (typeof v === 'string' && !v.trim())) return fallback;
  return Math.min(n, MAX_WEIGHT);
}

/** −/＋ 버튼을 한 번 눌렀을 때의 가중치. 1씩 바뀌고 1 아래로는 내려가지 않는다(예전에 넣은 소수는 다음 정수로) */
export function stepWeight(w, dir) {
  if (dir > 0) return Math.min(MAX_WEIGHT, Math.floor(w) + 1);
  return w <= 1 ? w : Math.max(1, Math.ceil(w) - 1);
}

/** 뽑힐 확률(%). 정수로 보이되 0%가 되지는 않게 */
export function share(weight, total) {
  const p = (weight / total) * 100;
  return p < 1 ? '1% 미만' : `${Math.round(p)}%`;
}

/** 가중치 비율대로 칸 각도를 나눈다. 위(화살표)에서 시계 방향, 단위 도(°). */
export function wedges(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  return weights.map((w) => {
    const start = (acc / total) * 360;
    acc += w;
    return { start, end: (acc / total) * 360 };
  });
}

/** 가중치를 반영해 당첨 칸 번호를 정한다. r: 0 이상 1 미만 */
export function pickIndex(weights, r) {
  const total = weights.reduce((a, b) => a + b, 0);
  const x = r * total;
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i];
    if (x < acc) return i;
  }
  return weights.length - 1;   // 부동소수점 오차 대비
}

/** 칸 안에서 멈출 위치(원판 기준 각도). 양쪽 끝 margin 비율은 비워 경계선을 피한다. r: 0 이상 1 미만 */
export function stopInWedge(wedge, r, margin = 0.15) {
  const width = wedge.end - wedge.start;
  return wedge.start + width * (margin + (1 - 2 * margin) * r);
}

/** 화살표(위)가 원판의 target 각도를 가리키도록 하는 최종 회전각(°, 시계 방향). 현재 각도에서 spins바퀴 이상 더 돈다. */
export function finalRotation(current, target, spins) {
  const mod = (x) => ((x % 360) + 360) % 360;
  const extra = mod(-target - current);
  return current + Math.max(0, Math.floor(spins)) * 360 + extra;
}

/** 회전각 rotation일 때 화살표가 가리키는 칸 번호 */
export function wedgeAt(list, rotation) {
  const a = (((-rotation) % 360) + 360) % 360;
  const i = list.findIndex((w) => a >= w.start && a < w.end);
  return i < 0 ? list.length - 1 : i;
}

/** 칸 색 번호. 이웃 칸과 같지 않게, 마지막 칸이 첫 칸과 맞닿을 때도 다르게 */
export function colorIndex(i, n, palette = PALETTE) {
  if (i === n - 1 && n > 1 && i % palette === 0) return 1;
  return i % palette;
}

const mod360 = (x) => ((x % 360) + 360) % 360;
const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const k of kids) e.append(k);
  return e;
};
const pt = (r, deg) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)];
const fix = (n) => Number(n.toFixed(3));

const KEY = 'kit.roulette.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

function mount(el) {
  document.head.append(h('link', { rel: 'stylesheet', href: new URL('./roulette.css', import.meta.url).href, 'data-roulette': '' }));
  const saved = load();
  let seq = 0;
  const newId = () => `r${++seq}`;
  const st = {
    items: (Array.isArray(saved.items) ? saved.items : []).slice(0, MAX_ITEMS)
      .map((x) => ({ id: newId(), text: String(x.text ?? '').slice(0, MAX_LEN), weight: cleanWeight(x.weight), out: !!x.out }))
      .filter((x) => x.text),
    exclude: !!saved.exclude,
    muted: !!saved.muted,
    history: (Array.isArray(saved.history) ? saved.history : []).slice(0, 100),
    rotation: 0,
    spinning: false,
  };
  let ac = null;
  let raf = 0;
  let alive = true;
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        items: st.items.map(({ text, weight, out }) => ({ text, weight, out })),
        exclude: st.exclude, muted: st.muted, history: st.history,
      }));
    } catch { /* 저장 공간이 없으면 건너뜀 */ }
  };
  const active = () => st.items.filter((x) => !x.out);

  // ── 소리 ──
  const ensureAudio = () => {
    if (!ac && (window.AudioContext || window.webkitAudioContext)) ac = new (window.AudioContext || window.webkitAudioContext)();
    ac?.resume?.();
  };
  function note(freq, at, len, type = 'sine', vol = 0.25) {
    const t = ac.currentTime + at;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + len + 0.02);
  }
  const tickSound = () => { if (!st.muted && ac) note(700 + Math.random() * 0, 0, 0.05, 'square', 0.08); };
  const winSound = () => { if (!st.muted && ac) [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.14, 0.4, 'triangle', 0.3)); };

  // ── 화면 뼈대 ──
  const wheelG = sv('g', { 'data-test': 'roulette-wheel' });
  const svg = sv('svg', { viewBox: '-112 -112 224 224', class: 'rl-svg', role: 'img', 'aria-label': '룰렛 원판' },
    wheelG,
    sv('path', { d: 'M0 -84 L-9 -108 L9 -108 Z', class: 'rl-pointer' }));
  const empty = h('div', { class: 'rl-empty' }, '항목을 2개 이상 넣으세요');
  const spinBtn = h('button', { type: 'button', class: 'btn primary big rl-spin', 'data-test': 'roulette-spin', onclick: () => spin() }, '돌리기');
  const hint = h('div', { class: 'rl-hint muted', 'aria-live': 'polite' });
  const stage = h('div', { class: 'rl-stage' }, h('div', { class: 'rl-wheelbox' }, svg, empty), h('div', { class: 'rl-spinrow' }, spinBtn, hint));

  const addBox = h('textarea', { rows: '3', class: 'rl-add', 'aria-label': '항목 붙여넣기', placeholder: '한 줄에 항목 하나씩\n(여러 줄을 한 번에 붙여넣을 수 있어요)' });
  const addBtn = h('button', { type: 'button', class: 'btn', onclick: (e) => keepView(() => addItems(), e.currentTarget) }, '항목 추가');
  addBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addItems(); } });
  const list = h('ul', { class: 'rl-list', 'data-test': 'roulette-list' });
  const excludeIn = h('input', { type: 'checkbox', checked: st.exclude, onchange: () => { st.exclude = excludeIn.checked; save(); } });
  const resetBtn = h('button', { type: 'button', class: 'btn small', onclick: (e) => keepView(() => { for (const x of st.items) x.out = false; save(); renderAll(); }, e.currentTarget) }, '제외 초기화');
  const clearItemsBtn = h('button', { type: 'button', class: 'btn small ghost danger', onclick: async (e) => {
    const b = e.currentTarget;
    if (!st.items.length || !(await ask(`항목 ${st.items.length}개를 모두 지울까요? 되돌릴 수 없습니다.`, { ok: '모두 지우기', danger: true }))) return;
    keepView(() => { st.items = []; save(); renderAll(); }, b);
  } }, '항목 모두 지우기');
  const histList = h('ol', { class: 'rl-history', 'data-test': 'roulette-history' });
  const histClear = h('button', { type: 'button', class: 'btn small ghost danger', onclick: async (e) => {
    const b = e.currentTarget;
    if (!st.history.length || !(await ask('뽑은 기록을 모두 지울까요? 되돌릴 수 없습니다.', { ok: '모두 지우기', danger: true }))) return;
    keepView(() => { st.history = []; save(); renderHistory(); }, b);
  } }, '기록 전체 삭제');
  const soundBtn = h('button', { type: 'button', class: 'btn ghost', 'data-test': 'roulette-mute', onclick: () => { st.muted = !st.muted; save(); renderBar(); } });
  const fsBtn = h('button', { type: 'button', class: 'btn ghost', onclick: () => toggleFull() });

  const fields = h('fieldset', { class: 'rl-fields' },
    h('h3', { class: 'rl-h' }, '항목'),
    addBox, h('div', { class: 'row' }, addBtn, clearItemsBtn),
    h('p', { class: 'rl-help muted' }, '−/＋로 가중치를 바꾸면 원판의 칸 크기와 뽑힐 확률(%)이 바로 바뀝니다.'),
    list,
    h('label', { class: 'rl-opt' }, excludeIn, ' 당첨된 항목은 다음 회전에서 빼기'),
    h('div', { class: 'row' }, resetBtn),
    h('h3', { class: 'rl-h' }, '결과 기록'),
    histList, h('div', { class: 'row' }, histClear));
  const panel = h('aside', { class: 'rl-panel' }, h('div', { class: 'row rl-tools' }, soundBtn, fsBtn), fields);
  const root = h('div', { class: 'rl' }, stage, panel);
  el.append(root);

  // ── 그리기 ──
  function renderBar() {
    soundBtn.replaceChildren(iconEl(st.muted ? 'volume-off' : 'volume', 20), st.muted ? ' 소리 꺼짐' : ' 소리 켜짐');
    soundBtn.setAttribute('aria-pressed', String(st.muted));
    const full = document.fullscreenElement === root;
    fsBtn.replaceChildren(iconEl('expand', 20), full ? ' 전체 화면 끝내기' : ' 전체 화면');
  }

  function renderWheel() {
    const act = active();
    const ws = act.map((x) => x.weight);
    const ok = act.length >= 2;
    empty.hidden = ok;
    svg.style.visibility = ok ? '' : 'hidden';   // 빈 원판의 바늘이 안내 글자와 겹치지 않게
    wheelG.replaceChildren();
    if (ok) {
      const total = ws.reduce((a, b) => a + b, 0);
      const list2 = wedges(ws);
      act.forEach((x, i) => {
        const { start, end } = list2[i];
        const [x0, y0] = pt(100, start);
        const [x1, y1] = pt(100, end);
        const big = end - start > 180 ? 1 : 0;
        const c = colorIndex(i, act.length);
        wheelG.append(sv('path', { d: `M0 0 L${fix(x0)} ${fix(y0)} A100 100 0 ${big} 1 ${fix(x1)} ${fix(y1)} Z`, class: `rl-w rl-c${c}` }));
        const mid = (start + end) / 2;
        const arc = ((end - start) * Math.PI / 180) * 62;           // 반지름 62 지점의 호 길이
        const size = Math.max(3.2, Math.min(8.5, arc * 0.62));
        const maxChars = Math.max(2, Math.floor(70 / (size * 0.9)));
        const t = x.text.length > maxChars ? `${x.text.slice(0, maxChars - 1)}…` : x.text;
        wheelG.append(sv('text', {
          class: `rl-t rl-tc${c}`, 'font-size': fix(size), x: 92, y: fix(size * 0.35), 'text-anchor': 'end',
          transform: `rotate(${fix(mid - 90)})`,
        }, document.createTextNode(t)));
      });
      void total;
    }
    wheelG.append(sv('circle', { r: 100, class: 'rl-rim' }), sv('circle', { r: 9, class: 'rl-hub' }));
    wheelG.setAttribute('transform', `rotate(${fix(mod360(st.rotation))})`);
    paintRows(act);
    updateSpin();
  }

  // 목록 줄의 색 표시와 확률을 원판과 맞춘다(목록을 다시 그리지 않아 누르던 버튼과 스크롤이 그대로 있다)
  const rowParts = new Map();   // 항목 id → { sw, pct }
  function paintRows(act) {
    const total = act.reduce((a, x) => a + x.weight, 0);
    for (const [id, { sw, pct }] of rowParts) {
      const i = act.findIndex((x) => x.id === id);
      sw.setAttribute('class', i < 0 ? 'rl-c-none' : `rl-c${colorIndex(i, act.length)}`);
      pct.textContent = i < 0 ? '' : share(act[i].weight, total);
    }
  }

  function updateSpin() {
    const n = active().length;
    spinBtn.disabled = st.spinning || n < 2;
    spinBtn.textContent = st.spinning ? '도는 중…' : '돌리기';
    hint.textContent = n >= 2 ? '' : (st.items.length >= 2 ? '제외된 항목이 있어요. 제외 초기화를 누르세요.' : '');
    fields.disabled = st.spinning;
  }

  function renderList() {
    rowParts.clear();
    const rows = st.items.map((x) => {
      const t = h('input', { type: 'text', class: 'rl-text', value: x.text, maxlength: String(MAX_LEN), 'aria-label': '항목 이름', 'data-id': x.id });
      const num = h('span', { class: 'rl-num', 'aria-live': 'polite', 'data-test': 'roulette-weight' });
      const step = (dir) => { x.weight = stepWeight(x.weight, dir); save(); drawNum(); renderWheel(); };
      const down = h('button', { type: 'button', class: 'btn rl-step', 'aria-label': `${x.text} 가중치 내리기`, onclick: () => step(-1) }, iconEl('minus', 18));
      const up = h('button', { type: 'button', class: 'btn rl-step', 'aria-label': `${x.text} 가중치 올리기`, onclick: () => step(1) }, iconEl('plus', 18));
      const drawNum = () => { num.textContent = String(x.weight); down.disabled = x.weight <= 1; up.disabled = x.weight >= MAX_WEIGHT; };
      drawNum();
      const sw = sv('rect', { width: 14, height: 14 });
      const pct = h('span', { class: 'rl-pct' });
      rowParts.set(x.id, { sw, pct });
      t.addEventListener('input', () => { x.text = t.value; renderWheel(); });
      t.addEventListener('change', () => {
        x.text = t.value.trim();
        if (!x.text) { st.items = st.items.filter((y) => y !== x); save(); renderAll(); return; }
        save(); renderWheel();
      });
      const del = h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${x.text} 삭제`, onclick: (e) => keepView(() => { st.items = st.items.filter((y) => y !== x); save(); renderAll(); }, e.currentTarget) }, iconEl('close', 18));
      return h('li', { class: `rl-row${x.out ? ' out' : ''}`, 'data-id': x.id },
        sv('svg', { viewBox: '0 0 14 14', class: 'rl-sw', 'aria-hidden': 'true' }, sw), t,
        h('div', { class: 'rl-wl', role: 'group', 'aria-label': `${x.text} 가중치` }, down, num, up),
        x.out ? h('span', { class: 'rl-badge' }, '제외') : pct, del);
    });
    list.replaceChildren(...rows);
    if (!rows.length) list.append(h('li', { class: 'muted rl-none' }, '아직 항목이 없습니다.'));
  }

  const fmt = (ts) => new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  function renderHistory() {
    histList.replaceChildren(...st.history.map((r) => h('li', {}, h('b', {}, r.text), ` · ${fmt(r.at)}`)));
    if (!st.history.length) histList.append(h('li', { class: 'muted rl-none' }, '아직 기록이 없습니다.'));
    histClear.disabled = !st.history.length || st.spinning;
  }

  function renderAll() { renderList(); renderWheel(); renderHistory(); renderBar(); }

  function addItems() {
    const lines = parseLines(addBox.value);
    if (!lines.length) return;
    const room = MAX_ITEMS - st.items.length;
    for (const text of lines.slice(0, Math.max(0, room))) st.items.push({ id: newId(), text, weight: 1, out: false });
    addBox.value = '';
    if (lines.length > room) hint.textContent = `항목은 최대 ${MAX_ITEMS}개까지 넣을 수 있어요.`;
    save();
    renderAll();
  }

  // ── 돌리기 ──
  function spin() {
    if (st.spinning) return;
    const act = active();
    if (act.length < 2) return;
    ensureAudio();
    const ws = act.map((x) => x.weight);
    const ws2 = wedges(ws);
    // 1) 회전 전에 당첨 항목을 먼저 정한다  2) 그 칸 안쪽(경계 제외)의 멈출 위치를 정한다  3) 거기서 멈추는 각도를 계산한다
    const winIdx = pickIndex(ws, rand01());
    const target = stopInWedge(ws2[winIdx], rand01());
    const spins = 4 + Math.floor(rand01() * 3);
    const from = mod360(st.rotation);
    const to = finalRotation(from, target, spins);
    const dur = MIN_MS + rand01() * (MAX_MS - MIN_MS);
    const winner = act[winIdx];
    st.spinning = true;
    updateSpin();
    renderHistory();
    const t0 = performance.now();
    let lastIdx = wedgeAt(ws2, from);
    let lastTick = 0;
    const frame = (now) => {
      if (!alive) return;
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - (1 - p) ** 3;              // 처음엔 빠르게, 끝으로 갈수록 천천히
      st.rotation = from + (to - from) * e;
      wheelG.setAttribute('transform', `rotate(${fix(mod360(st.rotation))})`);
      const idx = wedgeAt(ws2, st.rotation);
      if (idx !== lastIdx) { lastIdx = idx; if (now - lastTick > 35) { lastTick = now; tickSound(); } }
      if (p < 1) { raf = requestAnimationFrame(frame); return; }
      st.rotation = mod360(to);
      finish(winner);
    };
    raf = requestAnimationFrame(frame);
  }

  function finish(winner) {
    st.spinning = false;
    st.history.unshift({ text: winner.text, at: Date.now() });
    st.history = st.history.slice(0, 100);
    if (st.exclude) winner.out = true;
    save();
    renderAll();
    winSound();
    showPopup(winner.text);
  }

  function showPopup(text) {
    const close = () => { pop.remove(); spinBtn.focus({ preventScroll: true }); };
    const ok = h('button', { type: 'button', class: 'btn primary big', onclick: close }, '확인');
    const pop = h('div', { class: 'rl-pop', role: 'dialog', 'aria-modal': 'true', 'aria-label': '당첨 결과', 'data-test': 'roulette-pop' },
      h('div', { class: 'rl-pop-box' },
        h('div', { class: 'rl-pop-label' }, '당첨'),
        h('div', { class: 'rl-pop-text', 'data-test': 'roulette-result' }, text),
        ok));
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    root.append(pop);
    ok.focus();
  }

  // ── 전체 화면 ──
  function toggleFull() {
    if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
    else root.requestFullscreen?.().catch(() => {});
  }
  const onFs = () => { root.classList.toggle('full', document.fullscreenElement === root); renderBar(); };
  document.addEventListener('fullscreenchange', onFs);

  renderAll();

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    document.removeEventListener('fullscreenchange', onFs);
    document.querySelector('link[data-roulette]')?.remove();
    ac?.close?.();
  };
}

export default {
  id: 'roulette',
  name: '룰렛',
  icon: 'roulette',
  roles: ['teacher'],
  kind: 'kit',
  category: '수업',
  mount,
};
