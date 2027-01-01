// 펜으로 쓰기 (단답형·서술형 답). 태블릿 펜·손가락·마우스 모두 Pointer Events로 받는다.
// 답 저장 형식: { pen: '획;획;…', w, h }. 획 = 첫 점 x,y 다음은 앞 점과의 차이, 36진수 정수를 쉼표로.
// 그림 파일을 따로 두지 않아 답안 문서 하나에 들어간다(한 문항 MAX_LEN자까지). 순수 함수는 tests/grading.test.mjs.
import { h } from './ui.js';
import { ask } from './ask.js';

export const MAX_LEN = 150000;
export const SIZES = { short: { w: 800, h: 220 }, essay: { w: 800, h: 520 }, sign: { w: 600, h: 220 } };

/** [[[x,y],…], …] → '…' */
export function encodeStrokes(strokes) {
  return strokes.filter((s) => s.length).map((s) => {
    const out = [];
    let px = 0; let py = 0;
    s.forEach(([x, y], i) => {
      const ix = Math.round(x); const iy = Math.round(y);
      out.push((i ? ix - px : ix).toString(36), (i ? iy - py : iy).toString(36));
      px = ix; py = iy;
    });
    return out.join(',');
  }).join(';');
}

/** '…' → [[[x,y],…], …] (형식이 틀린 획은 건너뜀) */
export function decodeStrokes(text) {
  if (!text) return [];
  return String(text).split(';').map((s) => {
    const n = s.split(',').map((v) => parseInt(v, 36));
    if (n.length < 2 || n.length % 2 || n.some((v) => !Number.isFinite(v))) return null;
    const pts = [];
    let x = 0; let y = 0;
    for (let i = 0; i < n.length; i += 2) { x = i ? x + n[i] : n[i]; y = i ? y + n[i + 1] : n[i + 1]; pts.push([x, y]); }
    return pts;
  }).filter(Boolean);
}

export const isPen = (a) => !!a && typeof a === 'object' && !Array.isArray(a) && 'pen' in a;

function paint(ctx2d, strokes, w, hh) {
  ctx2d.clearRect(0, 0, w, hh);
  ctx2d.fillStyle = '#fff';
  ctx2d.fillRect(0, 0, w, hh);
  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  ctx2d.lineWidth = 3;
  ctx2d.strokeStyle = '#111';
  for (const s of strokes) {
    ctx2d.beginPath();
    s.forEach(([x, y], i) => (i ? ctx2d.lineTo(x, y) : ctx2d.moveTo(x, y)));
    if (s.length === 1) ctx2d.lineTo(s[0][0] + 0.1, s[0][1]);
    ctx2d.stroke();
  }
}

/** 보기 전용 그림 (교사 채점 화면·돌려받은 결과) */
export function penView(answer, label = '펜 답안') {
  const c = h('canvas', { width: String(answer?.w || 800), height: String(answer?.h || 220), class: 'pen-view', role: 'img', 'aria-label': label });
  paint(c.getContext('2d'), decodeStrokes(answer?.pen), c.width, c.height);
  return c;
}

/** AI에 보낼 PNG(base64, 머리 없이). 긴 쪽을 maxSide로 줄인다 */
export function penPng(answer, maxSide = 800) {
  const w = answer?.w || 800; const hh = answer?.h || 220;
  const k = Math.min(1, maxSide / Math.max(w, hh));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(hh * k);
  const g = c.getContext('2d');
  g.scale(k, k);
  paint(g, decodeStrokes(answer?.pen), w, hh);
  return c.toDataURL('image/png').split(',')[1];
}

/**
 * 쓰기 칸. onChange({ pen, w, h })는 획을 하나 끝낼 때마다 부른다.
 * kind: 'short' | 'essay' (칸 크기). readOnly면 그림만.
 */
export function penPad({ value, kind = 'short', readOnly = false, label = '펜 답', onChange, onFull }) {
  const { w, h: hh } = SIZES[kind] || SIZES.short;
  const strokes = decodeStrokes(value?.pen);
  const canvas = h('canvas', { width: String(w), height: String(hh), class: 'pen-pad', 'aria-label': label, role: 'img' });
  const g = canvas.getContext('2d');
  const redraw = () => paint(g, strokes, w, hh);
  redraw();
  const emit = () => {
    const pen = encodeStrokes(strokes);
    if (pen.length > MAX_LEN) { strokes.pop(); redraw(); onFull?.(); return; }
    onChange?.({ pen, w, h: hh });
  };
  if (readOnly) return h('div', { class: 'pen-wrap ro' }, canvas);

  let cur = null;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * hh];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    cur = [pos(e)];
    strokes.push(cur);
    redraw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!cur) return;
    const p = pos(e);
    const last = cur[cur.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 2) return;
    cur.push(p);
    g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
  });
  const end = () => { if (!cur) return; cur = null; emit(); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);

  return h('div', { class: 'pen-wrap' }, canvas,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn small', 'aria-label': `${label} 한 획 지우기`, onclick: () => { strokes.pop(); redraw(); emit(); } }, '↶ 한 획 지우기'),
      h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${label} 모두 지우기`, onclick: async () => { if (!strokes.length || !(await ask('쓴 것을 모두 지울까요?', { ok: '지우기', danger: true }))) return; strokes.length = 0; redraw(); emit(); } }, '모두 지우기')));
}
