// 키트: 타이머(카운트다운) / 스톱워치. 시작 시각과 현재 시각의 차이로 계산해 백그라운드에서도 정확하다.
// Firestore에 저장하지 않는다. 마지막 설정 시간만 localStorage, 도는 중인 시간은 sessionStorage(새로고침 대비).
import { h } from '../../core/ui.js';

export const formatTime = (ms) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/** state: { mode: 'down'|'up', durationMs, startedAt: number|null, elapsedMs } */
export function elapsed(state, now) {
  return state.elapsedMs + (state.startedAt != null ? now - state.startedAt : 0);
}
export function remaining(state, now) {
  return Math.max(0, state.durationMs - elapsed(state, now));
}

/** 새로고침 전 상태 → 이어 갈 상태. 없거나 이미 끝났거나 12시간이 넘었으면 null */
export function restoreRun(raw, now) {
  let r;
  try { r = JSON.parse(raw); } catch { return null; }
  if (!r || !['down', 'up'].includes(r.mode)) return null;
  const startedAt = r.startedAt === null ? null : Number(r.startedAt);
  const s = { mode: r.mode, durationMs: Number(r.durationMs), baseMs: Number(r.baseMs), startedAt, elapsedMs: Number(r.elapsedMs) };
  if (![s.durationMs, s.baseMs, s.elapsedMs, startedAt ?? 0].every((v) => Number.isFinite(v) && v >= 0) || startedAt > now) return null;
  const e = elapsed(s, now);
  if (e <= 0 || e > 12 * 3600e3 || (s.mode === 'down' && remaining(s, now) <= 0)) return null;
  return s;
}

const LAST_KEY = 'kit.timer.lastMs';
const RUN_KEY = 'kit.timer.run';   // sessionStorage: 이 창에서만. 새로고침하면 이어 가고, 새로 연 창은 처음부터
const VIEW_KEY = 'kit.timer.view';
export const VIEWS = [
  { id: 'digit', name: '숫자' },
  { id: 'pie', name: '원그래프' },
  { id: 'glass', name: '모래시계' },
  { id: 'ring', name: '고리' },
  { id: 'light', name: '신호등' },
];

/** 신호등: 남은 시간이 1/3 이하면 노랑, 10초 이하면 빨강, 그 밖에는 초록. */
export function lightColor(msLeft, totalMs) {
  if (msLeft <= 10000) return 'red';
  if (totalMs > 0 && msLeft / totalMs <= 1 / 3) return 'yellow';
  return 'green';
}

/** 남은 비율(0~1)을 12시 방향에서 시계 방향으로 채운 부채꼴 경로(SVG, 반지름 r, 중심 cx,cy). */
export function pieWedge(frac, cx = 50, cy = 50, r = 46) {
  const f = Math.min(1, Math.max(0, frac));
  if (f <= 0) return '';
  if (f >= 0.9999) return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  const a = f * 2 * Math.PI;
  const x = (cx + r * Math.sin(a)).toFixed(2);
  const y = (cy - r * Math.cos(a)).toFixed(2);
  return `M${cx} ${cy}L${cx} ${cy - r}A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x} ${y}z`;
}

/** 모래시계: 위·아래 모래 높이(각 방 높이 40 기준). */
export function glassSand(frac) {
  const f = Math.min(1, Math.max(0, frac));
  return { top: 40 * f, bottom: 40 * (1 - f) };
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...kids) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
}
const MAX_MS = 99 * 60 * 1000 + 59 * 1000;

function beep(ac, times = 3) {
  if (!ac) return;
  for (let i = 0; i < times; i++) {
    const t = ac.currentTime + i * 0.45;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + 0.32);
  }
}

/** 카운트다운 마지막 5초: 초가 바뀔 때마다 작은 똑 소리 */
export const tickSecond = (ms) => (ms > 0 && ms <= 5000 ? Math.ceil(ms / 1000) : 0);
function tick1(ac) {
  if (!ac) return;
  const t = ac.currentTime;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = 'triangle';
  o.frequency.value = 660;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + 0.14);
}

function mount(el) {
  const doc = document;
  const st = {
    mode: 'down',
    durationMs: Math.min(MAX_MS, Number(localStorage.getItem(LAST_KEY)) || 5 * 60 * 1000),
    startedAt: null,
    elapsedMs: 0,
    finished: false,
  };
  st.baseMs = st.durationMs;   // 초기화하면 돌아갈 시간(도는 중 +1분은 여기에 더하지 않는다)
  Object.assign(st, restoreRun(sessionStorage.getItem(RUN_KEY), Date.now()));
  const keepRun = () => {
    if (st.finished || (st.startedAt == null && !st.elapsedMs)) sessionStorage.removeItem(RUN_KEY);
    else sessionStorage.setItem(RUN_KEY, JSON.stringify({ mode: st.mode, durationMs: st.durationMs, baseMs: st.baseMs, startedAt: st.startedAt, elapsedMs: st.elapsedMs }));
  };
  let sound = true;
  let ac = null;
  let wake = null;
  let tick = null;
  let lastTickSec = 0;

  const display = h('div', { class: 'timer-display', 'aria-live': 'off', 'data-test': 'timer-display' });
  const bar = h('div', { class: 'timer-bar' }, h('div', { class: 'timer-bar-fill' }));
  let view = localStorage.getItem(VIEW_KEY);
  if (!VIEWS.some((v) => v.id === view)) view = 'digit';
  const pieWedgeEl = svg('path', { class: 'tv-red' });
  const pie = svg('svg', { class: 'timer-vis', viewBox: '0 0 100 100', role: 'img', 'aria-hidden': 'true' },
    svg('circle', { class: 'tv-track', cx: 50, cy: 50, r: 46 }), pieWedgeEl,
    svg('circle', { class: 'tv-line', cx: 50, cy: 50, r: 46 }));
  const ringArc = svg('circle', { class: 'tv-ring', cx: 50, cy: 50, r: 40, pathLength: 100, transform: 'rotate(-90 50 50)' });
  const ring = svg('svg', { class: 'timer-vis', viewBox: '0 0 100 100', role: 'img', 'aria-hidden': 'true' },
    svg('circle', { class: 'tv-ringtrack', cx: 50, cy: 50, r: 40 }), ringArc);
  const lamps = { red: svg('circle', { class: 'tv-lamp red', cx: 50, cy: 22, r: 14 }), yellow: svg('circle', { class: 'tv-lamp yellow', cx: 50, cy: 50, r: 14 }), green: svg('circle', { class: 'tv-lamp green', cx: 50, cy: 78, r: 14 }) };
  const light = svg('svg', { class: 'timer-vis light', viewBox: '27 0 46 100', role: 'img', 'aria-hidden': 'true' },
    svg('rect', { class: 'tv-box', x: 30, y: 2, width: 40, height: 96 }), lamps.red, lamps.yellow, lamps.green);
  const glassPath = 'M22 6H78V14Q78 34 54 50Q78 66 78 86V94H22V86Q22 66 46 50Q22 34 22 14Z';
  const topSand = svg('rect', { class: 'tv-sand', x: 20, width: 60 });
  const botSand = svg('rect', { class: 'tv-sand', x: 20, width: 60 });
  const stream = svg('rect', { class: 'tv-sand tv-stream', x: 49, width: 2 });
  const glass = svg('svg', { class: 'timer-vis glass', viewBox: '0 0 100 100', role: 'img', 'aria-hidden': 'true' },
    svg('clipPath', { id: 'tv-clip' }, svg('path', { d: glassPath })),
    svg('g', { 'clip-path': 'url(#tv-clip)' }, topSand, botSand, stream),
    svg('path', { class: 'tv-line', d: glassPath }),
    svg('rect', { class: 'tv-cap', x: 16, y: 2, width: 68, height: 5 }),
    svg('rect', { class: 'tv-cap', x: 16, y: 93, width: 68, height: 5 }));
  const viewRow = h('div', { class: 'row seg-group views', role: 'group', 'aria-label': '모양' },
    ...VIEWS.map((v) => h('button', { type: 'button', class: 'seg', 'data-view': v.id, onclick: () => { view = v.id; localStorage.setItem(VIEW_KEY, view); draw(); } }, v.name)));
  const minIn = h('input', { type: 'number', min: '0', max: '99', 'aria-label': '분' });
  const secIn = h('input', { type: 'number', min: '0', max: '59', 'aria-label': '초' });
  const startBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => toggleRun() }, '시작');
  const resetBtn = h('button', { type: 'button', class: 'btn big', onclick: () => reset() }, '초기화');
  const soundBtn = h('button', { type: 'button', class: 'btn big', onclick: () => {
    if (needTap()) wakeSound();
    else sound = !sound;
    draw();
  } }, '');
  const plusBtn = h('button', { type: 'button', class: 'btn big', 'data-test': 'timer-plus', onclick: () => {
    st.durationMs = Math.min(MAX_MS, st.durationMs + 60000);
    keepRun(); draw();
  } }, '+1분');
  const modeDown = h('button', { type: 'button', class: 'seg', onclick: () => setMode('down') }, '타이머');
  const modeUp = h('button', { type: 'button', class: 'seg', onclick: () => setMode('up') }, '스톱워치');
  const presets = h('div', { class: 'row presets' },
    ...[1, 3, 5, 10].map((m) => h('button', { type: 'button', class: 'btn', onclick: () => setDuration(m * 60000) }, `${m}분`)),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => setDuration(st.durationMs - 60000) }, '−1분'),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => setDuration(st.durationMs + 60000) }, '+1분'));
  const setRow = h('div', { class: 'row setter' }, minIn, h('span', {}, '분'), secIn, h('span', {}, '초'));

  for (const inp of [minIn, secIn]) {
    inp.addEventListener('change', () => {
      const m = Math.min(99, Math.max(0, Math.trunc(Number(minIn.value) || 0)));
      const s = Math.min(59, Math.max(0, Math.trunc(Number(secIn.value) || 0)));
      setDuration((m * 60 + s) * 1000);
    });
  }

  el.append(h('div', { class: 'timer' },
    h('div', { class: 'row seg-group' }, modeDown, modeUp),
    viewRow, pie, glass, ring, light, display, bar,
    h('div', { class: 'row controls' }, startBtn, resetBtn, plusBtn, soundBtn),
    presets, setRow));

  const running = () => st.startedAt != null;
  // 소리 장치는 사용자가 누른 순간에만 깨울 수 있다. 새로고침한 뒤에는 한 번 눌러야 끝날 때 소리가 난다
  const needTap = () => sound && running() && st.mode === 'down' && !ac;
  function wakeSound() {
    if (!ac && (window.AudioContext || window.webkitAudioContext)) ac = new (window.AudioContext || window.webkitAudioContext)();
    ac?.resume?.();
  }

  function setMode(mode) {
    if (running()) return;
    st.mode = mode;
    reset();
  }
  function setDuration(ms) {
    if (running()) return;
    st.durationMs = Math.min(MAX_MS, Math.max(0, ms));
    st.baseMs = st.durationMs;
    localStorage.setItem(LAST_KEY, String(st.durationMs));
    st.elapsedMs = 0;
    st.finished = false;
    keepRun();
    draw();
  }
  async function lockScreen(on) {
    try {
      if (on && !wake && navigator.wakeLock) wake = await navigator.wakeLock.request('screen');
      if (!on && wake) { await wake.release(); wake = null; }
    } catch { /* 지원하지 않거나 거부됨 */ }
  }
  function toggleRun() {
    if (running()) {
      st.elapsedMs = elapsed(st, Date.now());
      st.startedAt = null;
      lockScreen(false);
    } else {
      if (st.mode === 'down' && remaining(st, Date.now()) <= 0) return;
      wakeSound();
      st.startedAt = Date.now();
      st.finished = false;
      lockScreen(true);
    }
    keepRun(); draw();
  }
  function reset() {
    st.durationMs = st.baseMs;
    st.startedAt = null;
    st.elapsedMs = 0;
    st.finished = false;
    lockScreen(false);
    keepRun(); draw();
  }

  function draw() {
    const now = Date.now();
    const isDown = st.mode === 'down';
    const ms = isDown ? remaining(st, now) : elapsed(st, now);
    if (isDown && running() && ms <= 0) {
      st.startedAt = null;
      st.elapsedMs = st.durationMs;
      st.finished = true;
      keepRun();
      lockScreen(false);
      if (sound) beep(ac);
    }
    if (isDown && running()) {
      const ts = tickSecond(ms);
      if (ts && ts !== lastTickSec && sound) tick1(ac);
      lastTickSec = ts;
    } else lastTickSec = 0;
    display.textContent = isDown ? formatTime(ms) : formatTime(Math.floor(ms / 1000) * 1000);
    el.classList.toggle('warn', isDown && running() && ms <= 10000);
    el.classList.toggle('done', st.finished);
    const frac = isDown && st.durationMs ? ms / st.durationMs : 0;
    const shape = isDown ? view : 'digit'; // 스톱워치는 숫자만
    viewRow.hidden = !isDown;
    viewRow.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    el.dataset.view = shape;
    pie.toggleAttribute('hidden', shape !== 'pie');
    glass.toggleAttribute('hidden', shape !== 'glass');
    ring.toggleAttribute('hidden', shape !== 'ring');
    light.toggleAttribute('hidden', shape !== 'light');
    ringArc.setAttribute('stroke-dasharray', `${(frac * 100).toFixed(2)} 100`);
    const lc = lightColor(ms, st.durationMs);
    for (const [k, n] of Object.entries(lamps)) n.classList.toggle('on', k === lc);
    bar.hidden = !isDown || shape !== 'digit';
    bar.firstChild.style.width = `${frac * 100}%`;
    pieWedgeEl.setAttribute('d', pieWedge(frac));
    const sand = glassSand(frac);
    topSand.setAttribute('y', 50 - sand.top); topSand.setAttribute('height', sand.top);
    botSand.setAttribute('y', 90 - sand.bottom); botSand.setAttribute('height', sand.bottom);
    stream.setAttribute('y', 50); stream.setAttribute('height', running() && frac > 0 ? 40 - sand.bottom : 0);
    startBtn.textContent = running() ? '일시정지' : (st.elapsedMs > 0 && !st.finished ? '다시 시작' : '시작');
    modeDown.classList.toggle('on', isDown);
    modeUp.classList.toggle('on', !isDown);
    // 도는 동안(또는 끝난 뒤)에는 시간 설정 줄을 접어 그림과 숫자를 크게 보인다
    const compact = isDown && (running() || st.elapsedMs > 0);
    el.classList.toggle('compact', compact);
    plusBtn.hidden = !compact || st.finished;
    plusBtn.disabled = st.durationMs >= MAX_MS;
    presets.hidden = setRow.hidden = !isDown || compact;
    for (const b of [modeDown, modeUp, ...presets.querySelectorAll('button'), minIn, secIn]) b.disabled = running();
    if (doc.activeElement !== minIn && doc.activeElement !== secIn) {
      minIn.value = String(Math.floor(st.durationMs / 60000));
      secIn.value = String(Math.floor((st.durationMs % 60000) / 1000));
    }
    soundBtn.textContent = needTap() ? '눌러서 소리 켜기' : sound ? '소리 켬' : '소리 끔';
  }

  const onKey = (e) => {
    if (e.code !== 'Space' || ['INPUT', 'TEXTAREA', 'BUTTON'].includes(doc.activeElement?.tagName)) return;
    e.preventDefault();
    toggleRun();
  };
  const onVisible = () => { if (doc.visibilityState === 'visible' && running()) { wake = null; lockScreen(true); } };
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('visibilitychange', onVisible);
  tick = setInterval(() => { if (running()) draw(); }, 200);
  draw();
  if (running()) lockScreen(true);

  return () => {
    clearInterval(tick);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('visibilitychange', onVisible);
    lockScreen(false);
    ac?.close?.();
  };
}

export default {
  id: 'timer',
  name: '타이머',
  icon: 'timer',
  roles: ['teacher'],
  kind: 'kit',
  category: '수업',
  mount,
};
