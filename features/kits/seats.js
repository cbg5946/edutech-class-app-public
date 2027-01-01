// 키트: 자리 정하기. 분단 수·분단당 열·줄을 정하고, 랜덤 / 남녀 섞기 / 직접 배치로 자리를 만든다.
// 직접 배치가 아닌 방식에서는 "비공개 조건"(갈등 학생 떼어 놓기, 앞자리·도움 필요 학생 등)을 반영한다.
// 조건과 자리 데이터는 kits/seats/config/main (교사만 읽고 쓴다). 학생·학부모 화면에는 어떤 경로로도 나가지 않는다.
import { iconEl } from '../../core/icons.js';
import { h } from '../../core/ui.js';
import { ask } from '../../core/ask.js';
import { sfx, soundButton } from '../../core/sfx.js';
import { secureRandomInt, label } from './draw.js';

export const LIMITS = { groups: [1, 8], cols: [1, 6], rows: [1, 10] };
const clamp = (v, [lo, hi], d) => Math.min(hi, Math.max(lo, Math.trunc(Number(v)) || d));

// ----- 자리 계산 (tests/unit.test.mjs) -----

/** 자리 번호 → 위치. 번호는 분단 → 줄(앞에서부터) → 열 순서. */
export function seatPos(idx, { cols, rows }) {
  return { g: Math.floor(idx / (cols * rows)), r: Math.floor(idx / cols) % rows, c: idx % cols };
}
export const seatCount = ({ groups, cols, rows }) => groups * cols * rows;
/** "2분단 3열 1줄" (줄은 앞에서부터) */
export const seatName = (idx, geo) => {
  const p = seatPos(idx, geo);
  return `${p.g + 1}분단 ${p.c + 1}열 ${p.r + 1}줄`;
};

// together: 가까이 앉히면 좋은 짝(약한 조건, 교우 조사 제안), spread: 한 분단에 몰리지 않게 할 무리(문자열 'a,b,c')
export const emptyCond = () => ({ conflicts: [], front: [], help: [], helper: [], tall: [], avoidPrev: false, together: [], spread: [] });
export const pairKey = (a, b) => [a, b].sort().join('|');

/** 조건이 하나라도 있는가 */
export function hasConditions(cond, mode) {
  return cond.conflicts.length > 0 || cond.front.length > 0 || cond.help.length > 0 || cond.tall.length > 0
    || cond.avoidPrev || cond.together.length > 0 || cond.spread.length > 0 || mode === 'mix';
}

const W = { together2: 2, togetherOut: 4, spread: 5, conflictNear: 100, conflictFar: 20, front: 4, frontOut: 30, tall: 3, tallOut: 20, noHelper: 40, sameGender: 6, samePrev: 3 };

/** 자리 배열(seats[idx] = sid|null)의 벌점. 0이면 모든 조건을 만족. */
export function cost(seats, geo, cond, mode, prev = []) {
  const pos = new Map();
  seats.forEach((sid, i) => { if (sid) pos.set(sid, i); });
  let total = 0;
  const P = (sid) => (pos.has(sid) ? seatPos(pos.get(sid), geo) : null);
  for (const key of cond.conflicts) {
    const [a, b] = key.split('|');
    const pa = P(a); const pb = P(b);
    if (!pa || !pb || pa.g !== pb.g) continue;
    const d = Math.max(Math.abs(pa.c - pb.c), Math.abs(pa.r - pb.r));
    if (d <= 1) total += W.conflictNear; else if (d === 2) total += W.conflictFar;
  }
  for (const sid of cond.front) {
    const p = P(sid);
    if (p) total += W.front * p.r + (p.r > 1 ? W.frontOut : 0);
  }
  for (const sid of cond.tall) {
    const p = P(sid);
    if (p) total += W.tall * (geo.rows - 1 - p.r) + (p.r < Math.floor(geo.rows / 2) ? W.tallOut : 0);
  }
  if (cond.help.length) {
    const helpers = new Set(cond.helper);
    const used = new Set();
    for (const sid of cond.help) {
      const p = P(sid);
      if (!p) continue;
      const near = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dr, dc]) => ({ r: p.r + dr, c: p.c + dc }))
        .filter((q) => q.r >= 0 && q.r < geo.rows && q.c >= 0 && q.c < geo.cols)
        .map((q) => seats[((p.g * geo.rows) + q.r) * geo.cols + q.c])
        .find((n) => n && helpers.has(n) && !used.has(n) && !cond.help.includes(n));
      if (near) used.add(near); else total += W.noHelper;
    }
  }
  for (const key of cond.together) {
    const [a, b] = key.split('|');
    const pa = P(a); const pb = P(b);
    if (!pa || !pb) continue;
    const d = pa.g === pb.g ? Math.max(Math.abs(pa.c - pb.c), Math.abs(pa.r - pb.r)) : 99;
    total += d <= 1 ? 0 : d === 2 ? W.together2 : W.togetherOut;
  }
  for (const grp of cond.spread) {
    const members = grp.split(',').filter((x) => pos.has(x));
    if (members.length < 3) continue;
    const per = new Map();
    for (const sid of members) per.set(P(sid).g, (per.get(P(sid).g) || 0) + 1);
    const cap = Math.ceil(members.length / geo.groups);
    for (const n of per.values()) if (n > cap) total += W.spread * (n - cap);
  }
  if (mode === 'mix') {
    for (let i = 0; i < seats.length; i++) {
      const p = seatPos(i, geo);
      if (p.c + 1 >= geo.cols || !seats[i] || !seats[i + 1]) continue;
      const a = geo.gender?.[seats[i]]; const b = geo.gender?.[seats[i + 1]];
      if (a && a === b) total += W.sameGender;
    }
  }
  if (cond.avoidPrev) for (let i = 0; i < seats.length; i++) if (seats[i] && prev[i] === seats[i]) total += W.samePrev;
  return total;
}

/** 지키지 못한 조건 목록 [{ kind, sids }] (교사용 안내) */
export function unmet(seats, geo, cond, mode) {
  const out = [];
  const pos = new Map();
  seats.forEach((sid, i) => { if (sid) pos.set(sid, seatPos(i, geo)); });
  for (const key of cond.conflicts) {
    const [a, b] = key.split('|');
    const pa = pos.get(a); const pb = pos.get(b);
    if (pa && pb && pa.g === pb.g && Math.max(Math.abs(pa.c - pb.c), Math.abs(pa.r - pb.r)) <= 1) out.push({ kind: 'conflict', sids: [a, b] });
  }
  for (const sid of cond.front) if (pos.get(sid)?.r > 1) out.push({ kind: 'front', sids: [sid] });
  for (const sid of cond.tall) if (pos.has(sid) && pos.get(sid).r < Math.floor(geo.rows / 2)) out.push({ kind: 'tall', sids: [sid] });
  if (cond.help.length) {
    for (const sid of cond.help) {
      if (!pos.has(sid)) continue;
      const i = seats.indexOf(sid);
      const p = pos.get(sid);
      const ok = [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dr, dc]) => {
        const r = p.r + dr; const c = p.c + dc;
        if (r < 0 || r >= geo.rows || c < 0 || c >= geo.cols) return false;
        const n = seats[((p.g * geo.rows) + r) * geo.cols + c];
        return n && cond.helper.includes(n);
      });
      if (!ok && i >= 0) out.push({ kind: 'help', sids: [sid] });
    }
  }
  for (const key of cond.together) {
    const [a, b] = key.split('|');
    const pa = pos.get(a); const pb = pos.get(b);
    if (pa && pb && (pa.g !== pb.g || Math.max(Math.abs(pa.c - pb.c), Math.abs(pa.r - pb.r)) > 1)) out.push({ kind: 'together', sids: [a, b] });
  }
  return out;
}

/**
 * 자리 만들기. students [{sid, gender}], locked { 자리번호: sid }(고정), prev 지난 자리 배열.
 * 모두 만족하는 배치를 찾을 때까지 섞고, 못 찾으면 모의 담금질(simulated annealing)로 가장 좋은 배치를 돌려준다.
 * 결과 { seats, cost }
 */
export function arrange({ students, geo, mode = 'random', cond = emptyCond(), locked = {}, disabled = [], prev = [], rng = secureRandomInt, iterations = 30000 }) {
  const n = seatCount(geo);
  const off = new Set(disabled.filter((i) => i >= 0 && i < n));
  if (students.length > n - off.size) throw new Error(`쓸 수 있는 자리(${n - off.size}개)가 학생 수(${students.length}명)보다 적습니다.`);
  const g = { ...geo, gender: Object.fromEntries(students.map((s) => [s.sid, s.gender || ''])) };
  const ids = new Set(students.map((s) => s.sid));
  const seats = Array(n).fill(null);
  for (const [i, sid] of Object.entries(locked)) if (+i < n && !off.has(+i) && ids.has(sid) && !seats.includes(sid)) seats[+i] = sid;
  const free = [];
  for (let i = 0; i < n; i++) if (!off.has(i) && !seats[i] && !(i in locked && ids.has(locked[i]))) free.push(i);
  const rest = students.map((s) => s.sid).filter((sid) => !seats.includes(sid));
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rng(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const fill = () => {
    const pool = shuffle([...rest, ...Array(free.length - rest.length).fill(null)]);
    free.forEach((idx, k) => { seats[idx] = pool[k]; });
  };
  fill();
  const active = hasConditions(cond, mode) ? cond : emptyCond();
  const m = mode === 'mix' ? 'mix' : 'random';
  const useCost = hasConditions(active, m);
  let cur = useCost ? cost(seats, g, active, m, prev) : 0;
  if (!useCost || cur === 0 || free.length < 2) return { seats, cost: cur };
  let best = [...seats]; let bestCost = cur;
  const rand01 = () => rng(1 << 20) / (1 << 20);
  for (let it = 0; it < iterations && bestCost > 0; it++) {
    const T = 12 * (0.01 / 12) ** (it / iterations) * 4;
    const a = free[rng(free.length)]; const b = free[rng(free.length)];
    if (a === b || seats[a] === seats[b]) continue;
    [seats[a], seats[b]] = [seats[b], seats[a]];
    const next = cost(seats, g, active, m, prev);
    if (next <= cur || rand01() < Math.exp((cur - next) / T)) {
      cur = next;
      if (cur < bestCost) { bestCost = cur; best = [...seats]; }
    } else [seats[a], seats[b]] = [seats[b], seats[a]];
  }
  return { seats: best, cost: bestCost };
}

// ----- 화면 -----

const CONFIG = ['config', 'main'];
const KIND_ICON = { conflict: '↔', front: '↑', tall: '↓', help: '✚', together: '♥\uFE0E' };
const KIND_TEXT = {
  conflict: '떨어뜨리려던 두 학생이 가까이 앉았습니다',
  front: '앞자리가 필요한 학생이 앞쪽(1~2줄)이 아닙니다',
  tall: '키 큰 학생이 앞쪽 절반에 앉았습니다',
  help: '도움이 필요한 학생 곁에 도우미가 없습니다',
  together: '가까이 앉히려던 두 학생이 떨어졌습니다(약한 조건)',
};

function mount(el, ctx) {
  let alive = true;
  const disarm = sfx.arm();
  const muteBtn = soundButton();
  let students = [];
  const st = {
    groups: 4, cols: 2, rows: 5, mode: 'random', reveal: 'all',
    cond: emptyCond(), seats: [], locked: [], off: [], prev: [],
  };
  let xMode = false;         // 직접 배치에서 ✕ 표시 켜기
  let sel = null;            // 직접 배치에서 고른 것: { t: 'stu', sid } | { t: 'seat', i }
  let pending = null;        // 한 명씩 뽑기 진행 중: { seats, order, shown }
  let lastUnmet = [];
  let saveTimer = null;
  let loaded = false;

  const bySid = () => new Map(students.map((s) => [s.sid, s]));
  const geo = () => ({ groups: st.groups, cols: st.cols, rows: st.rows });
  const total = () => seatCount(geo());
  const nameOf = (sid) => { const s = bySid().get(sid); return s ? label(s) : sid; };

  // ---- 저장 ----
  const toDoc = () => ({
    groups: st.groups, cols: st.cols, rows: st.rows, mode: st.mode, reveal: st.reveal,
    seats: Array.from({ length: total() }, (_, i) => st.seats[i] || ''),
    prev: Array.from({ length: total() }, (_, i) => st.prev[i] || ''),
    locked: st.locked, off: st.off,
    conflicts: st.cond.conflicts, front: st.cond.front, help: st.cond.help, helper: st.cond.helper, tall: st.cond.tall,
    avoidPrev: st.cond.avoidPrev, together: st.cond.together, spread: st.cond.spread,
  });
  function save() {
    if (!loaded) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await ctx.F.setDoc(ctx.data.doc(...CONFIG), { ...toDoc(), updatedAt: ctx.F.serverTimestamp() }); } catch (e) { ctx.reportError(e, '자리 정하기 저장'); }
    }, 700);
  }
  async function load() {
    try {
      const snap = await ctx.F.getDoc(ctx.data.doc(...CONFIG));
      if (!alive) return;
      if (snap.exists()) {
        const d = snap.data();
        st.groups = clamp(d.groups, LIMITS.groups, 4);
        st.cols = clamp(d.cols, LIMITS.cols, 2);
        st.rows = clamp(d.rows, LIMITS.rows, 5);
        st.mode = ['random', 'mix', 'manual'].includes(d.mode) ? d.mode : 'random';
        st.reveal = d.reveal === 'one' ? 'one' : 'all';
        st.seats = (d.seats || []).map((x) => x || null);
        st.prev = (d.prev || []).map((x) => x || null);
        st.locked = (d.locked || []).filter((i) => Number.isInteger(i));
        st.off = (d.off || []).filter((i) => Number.isInteger(i));
        const list = (k) => (Array.isArray(d[k]) ? d[k].filter((x) => typeof x === 'string') : []);
        st.cond = { conflicts: list('conflicts'), front: list('front'), help: list('help'), helper: list('helper'), tall: list('tall'), avoidPrev: d.avoidPrev === true, together: list('together'), spread: list('spread') };
      }
      loaded = true;
    } catch (e) { ctx.reportError(e, '자리 정하기 불러오기'); }   // loaded가 false면 저장하지 않는다: 못 읽은 자리표를 빈 값으로 덮지 않게
    normalize();
  }
  /** 모양이 바뀌었거나 명단이 바뀌었을 때 자리 배열을 맞춘다 */
  function normalize() {
    const n = total();
    const ids = new Set(students.map((s) => s.sid));
    const seen = new Set();
    const fix = (arr) => Array.from({ length: n }, (_, i) => {
      const sid = arr[i];
      if (!sid || !ids.has(sid) || seen.has(sid)) return null;
      seen.add(sid);
      return sid;
    });
    st.seats = fix(st.seats);
    st.prev = Array.from({ length: n }, (_, i) => st.prev[i] || null);
    st.off = st.off.filter((i) => i >= 0 && i < n);
    st.seats = st.seats.map((sid, i) => (st.off.includes(i) ? null : sid));
    st.locked = st.locked.filter((i) => i < n && st.seats[i]);
    const keep = (a) => a.filter((x) => ids.has(x));
    st.cond.front = keep(st.cond.front); st.cond.help = keep(st.cond.help);
    st.cond.helper = keep(st.cond.helper); st.cond.tall = keep(st.cond.tall);
    st.cond.conflicts = st.cond.conflicts.filter((k) => k.split('|').every((x) => ids.has(x)));
    st.cond.together = st.cond.together.filter((k) => k.split('|').every((x) => ids.has(x)));
    st.cond.spread = st.cond.spread.map((g) => g.split(',').filter((x) => ids.has(x)).join(',')).filter((g) => g.split(',').length >= 3);
  }

  // ---- 화면 요소 ----
  const mapBox = h('div', { class: 'seat-map', 'data-test': 'seat-map' });
  const announce = h('div', { class: 'seat-announce', 'aria-live': 'polite' });
  const pool = h('div', { class: 'chips seat-pool' });
  const hint = h('p', { class: 'muted seat-hint' });
  const panel = h('div', { class: 'seat-hidden-body' });
  const nums = {};
  const mkNum = (key, text) => {
    const inp = nums[key] = h('input', { type: 'number', min: LIMITS[key][0], max: LIMITS[key][1], value: String(st[key]), 'aria-label': text });
    inp.addEventListener('change', async () => {
      const want = clamp(inp.value, LIMITS[key], st[key]);
      inp.value = String(st[key]);
      if (pending || want === st[key]) return;
      if ((st.seats.some(Boolean) || st.off.length) && !(await ask(`${text} 수를 ${want}개로 바꿀까요? 지금 자리표와 막은 자리, 고정한 자리가 모두 지워집니다.`, { ok: '바꾸기', danger: true }))) return;
      if (!alive || pending) return;
      st[key] = want;
      inp.value = String(st[key]);
      st.seats = []; st.locked = []; st.off = []; st.prev = [];
      normalize(); sel = null; draw(); save();
    });
    return h('label', {}, text, ' ', inp);
  };
  const seg = (items, get, set) => {
    const btns = items.map(([v, t]) => h('button', { type: 'button', class: 'seg', onclick: () => { if (pending) return; set(v); mark(); draw(); save(); } }, t));
    const mark = () => btns.forEach((b, i) => b.classList.toggle('on', get() === items[i][0]));
    mark();
    return { el: h('div', { class: 'row seg-group' }, ...btns), mark };
  };
  const modeSeg = seg([['random', '랜덤'], ['mix', '남녀 섞기'], ['manual', '직접 배치']], () => st.mode, (v) => { st.mode = v; sel = null; });
  const revealSeg = seg([['all', '한 번에 모두'], ['one', '한 명씩']], () => st.reveal, (v) => { st.reveal = v; });
  const goBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => run() }, '배치하기');
  const nextBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => next() }, '다음 학생');
  const allBtn = h('button', { type: 'button', class: 'btn', onclick: () => finish() }, '남은 학생 한 번에 보기');
  const xBtn = h('button', { type: 'button', class: 'btn', onclick: () => { xMode = !xMode; draw(); } }, '✕ 자리 막기');
  const clearBtn = h('button', { type: 'button', class: 'btn ghost', onclick: async () => {
    if ((st.seats.some(Boolean) || st.off.length) && !(await ask('자리를 모두 비울까요? 앉은 자리와 막은 자리, 고정한 자리가 모두 지워집니다.', { ok: '비우기', danger: true }))) return;
    if (alive) clearAll();
  } }, '자리 비우기');
  const printBtn = h('button', { type: 'button', class: 'btn ghost', onclick: () => window.print() }, '인쇄');
  const ctlRow = h('div', { class: 'row controls' });
  const unread = h('div', { class: 'row options', role: 'alert', id: 'seat-unread', hidden: true },
    h('p', { class: 'warn-text' }, '저장된 자리표를 읽지 못했습니다. 지금 바꾸는 것은 저장되지 않습니다.'),
    h('button', { type: 'button', class: 'btn', onclick: () => start() }, '다시 읽기'));

  el.append(h('div', { class: 'seats' }, unread,
    h('div', { class: 'row options' }, mkNum('groups', '분단'), mkNum('cols', '분단당 열'), mkNum('rows', '줄')),
    h('div', { class: 'row options' }, modeSeg.el, revealSeg.el),
    ctlRow, announce, h('div', { class: 'seat-board' }, h('div', { class: 'seat-front' }, '칠판 (앞)'), mapBox),
    pool, hint,
    h('details', { class: 'draw-more seat-hidden' },
      h('summary', { 'aria-label': '비공개 조건' }, iconEl('lock', 18)), panel)));

  // ---- 그리기 ----
  function shownSeats() {
    if (!pending) return st.seats;
    return st.seats.map((sid) => (sid && pending.shown.has(sid) ? sid : null));
  }
  function draw() {
    const g = geo();
    const seats = shownSeats();
    const manual = st.mode === 'manual' && !pending;
    mapBox.style.setProperty('--cols', st.cols);
    mapBox.replaceChildren(...Array.from({ length: st.groups }, (_, gi) => h('div', { class: 'seat-group' },
      h('div', { class: 'seat-group-name' }, `${gi + 1}분단`),
      h('div', { class: 'seat-grid', style: `grid-template-columns: repeat(${st.cols}, 1fr)` },
        ...Array.from({ length: st.cols * st.rows }, (_, k) => {
          const i = gi * st.cols * st.rows + k;
          const sid = seats[i];
          const s = sid ? bySid().get(sid) : null;
          const off = st.off.includes(i);
          const cls = ['seat', sid ? 'full' : '', off ? 'off' : '', pending?.last === sid && sid ? 'flash' : '',
            manual && sel?.t === 'seat' && sel.i === i ? 'sel' : '', manual && st.locked.includes(i) ? 'locked' : ''].join(' ');
          return h('button', { type: 'button', class: cls, 'aria-label': `${seatName(i, g)} ${off ? '사용 안 함' : sid ? nameOf(sid) : '빈 자리'}`, 'data-seat': String(i), onclick: () => clickSeat(i) },
            s ? h('span', { class: 'seat-no' }, `${s.number}`) : null,
            off ? h('span', { class: 'seat-x' }, '✕') : null,
            manual && st.locked.includes(i) ? h('span', { class: 'seat-lock' }, iconEl('lock', 14)) : null);
        })))));
    // 버튼
    const room = total() - st.off.length;
    const noRoom = students.length > room;
    ctlRow.replaceChildren(...(pending
      ? [nextBtn, allBtn, muteBtn]
      : st.mode === 'manual' ? [xBtn, clearBtn, printBtn, muteBtn] : [goBtn, clearBtn, printBtn, muteBtn]));
    xBtn.classList.toggle('on', xMode);
    goBtn.textContent = st.seats.some(Boolean) ? '다시 배치하기' : '배치하기';
    goBtn.disabled = noRoom;
    nextBtn.disabled = pending && pending.shown.size >= pending.order.length;
    // 직접 배치 학생 목록(아직 자리 없는 학생)
    if (manual) {
      const placed = new Set(st.seats.filter(Boolean));
      const left = students.filter((s) => !placed.has(s.sid));
      pool.replaceChildren(...left.map((s) => h('button', { type: 'button', class: `chip ${sel?.t === 'stu' && sel.sid === s.sid ? 'picked' : ''}`, onclick: () => { sel = { t: 'stu', sid: s.sid }; draw(); } }, label(s))),
        ...(left.length ? [] : [h('span', { class: 'muted' }, '모든 학생에게 자리가 있습니다.')]));
      pool.hidden = false;
    } else pool.hidden = true;
    hint.textContent = noRoom ? `쓸 수 있는 자리(${room}개)가 학생 수(${students.length}명)보다 적습니다. 분단·열·줄을 늘리거나 ✕ 자리를 줄여 주세요.`
      : st.mode === 'manual' ? '✕ 자리 막기를 켜고 자리를 누르면 ✕(사용 안 함)로 바뀌고, 다시 누르면 돌아옵니다. 학생을 누르고 자리를 누르면 앉힙니다. 앉은 학생을 누르고 다른 자리를 누르면 서로 바뀝니다. 고른 자리를 한 번 더 누르면 고정 → 해제 순서로 바뀝니다. 고정한 자리는 다른 방식으로 다시 배치할 때도 그대로 둡니다.'
        : `자리를 누르면 ✕(사용 안 함)로 바뀌고, 다시 누르면 돌아옵니다. · 쓸 수 있는 자리 ${room}개 · 학생 ${students.length}명${room > students.length ? ` · 빈 자리 ${room - students.length}개` : ''}`;
    drawPanel();
  }

  function clickSeat(i) {
    if (pending) return;
    if (st.mode !== 'manual' || xMode) {
      if (st.off.includes(i)) st.off = st.off.filter((x) => x !== i);
      else { st.off.push(i); st.seats[i] = null; st.locked = st.locked.filter((x) => x !== i); if (sel?.t === 'seat' && sel.i === i) sel = null; }
      draw(); save();
      return;
    }
    if (st.off.includes(i)) return;
    const cur = st.seats[i];
    if (sel?.t === 'stu') {
      const from = st.seats.indexOf(sel.sid);
      if (from >= 0) st.seats[from] = null;
      st.seats[i] = sel.sid;
      st.locked = st.locked.filter((x) => x !== from && x !== i);
      sel = null;
    } else if (sel?.t === 'seat' && sel.i !== i) {
      const j = sel.i;
      [st.seats[i], st.seats[j]] = [st.seats[j], st.seats[i]];
      const l = new Set(st.locked);
      const a = l.has(i); const b = l.has(j);
      l.delete(i); l.delete(j);
      if (a) l.add(j); if (b) l.add(i);
      st.locked = [...l];
      sel = null;
    } else if (sel?.t === 'seat' && sel.i === i) {
      // 같은 자리를 다시 누르면 고정 → 해제 → 선택 취소
      if (cur && !st.locked.includes(i)) st.locked.push(i);
      else if (st.locked.includes(i)) { st.locked = st.locked.filter((x) => x !== i); sel = null; } else sel = null;
    } else if (cur) sel = { t: 'seat', i };
    draw(); save();
  }

  function clearAll() {
    if (pending) pending = null;
    st.seats = Array(total()).fill(null); st.locked = []; st.off = []; sel = null; lastUnmet = [];
    announce.textContent = '';
    draw(); save();
  }

  // ---- 배치 ----
  function run() {
    if (!students.length) return;
    if (st.mode === 'manual') return;
    const prevSeats = st.seats.some(Boolean) ? [...st.seats] : st.prev;
    const lockedMap = Object.fromEntries(st.locked.filter((i) => st.seats[i]).map((i) => [i, st.seats[i]]));
    const missing = st.mode === 'mix' ? students.filter((s) => !s.gender).length : 0;
    let res;
    try {
      res = arrange({ students, geo: geo(), mode: st.mode, cond: st.cond, locked: lockedMap, disabled: st.off, prev: prevSeats });
    } catch (e) { return ctx.toast(e.message, { type: 'warn' }); }
    sfx.play('shuffle');
    st.prev = prevSeats;
    st.seats = res.seats;
    lastUnmet = unmet(res.seats, geo(), st.cond, st.mode);
    if (missing) ctx.toast(`성별이 없는 학생 ${missing}명은 남녀 섞기에서 빠집니다. 학생 명단에서 성별을 넣어 주세요.`, { type: 'warn', ms: 5000 });
    if (lastUnmet.length) ctx.toast('비공개 조건을 모두 지키지 못했습니다.', { type: 'warn' });
    if (st.reveal === 'one') {
      const ids = st.seats.filter(Boolean).filter((sid) => !st.locked.includes(st.seats.indexOf(sid)));
      const order = [...ids];
      for (let i = order.length - 1; i > 0; i--) { const j = secureRandomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      pending = { order, shown: new Set(st.seats.filter((sid, i) => sid && st.locked.includes(i))), last: null };
      announce.textContent = `‘다음 학생’을 눌러 한 명씩 자리를 확인하세요. (${order.length}명)`;
    } else { pending = null; announce.textContent = ''; }
    draw(); save();
  }
  function next() {
    if (!pending) return;
    const sid = pending.order.find((x) => !pending.shown.has(x));
    if (!sid) return;
    pending.shown.add(sid); pending.last = sid;
    sfx.play('place');
    const i = st.seats.indexOf(sid);
    announce.replaceChildren(h('span', { class: 'seat-who' }, nameOf(sid)), h('span', { class: 'seat-where' }, `→ ${seatName(i, geo())}`));
    if (pending.order.every((x) => pending.shown.has(x))) sfx.play('done');
    if (pending.order.every((x) => pending.shown.has(x))) setTimeout(() => { if (alive && pending) { pending = null; draw(); } }, 2500);
    draw();
  }
  function finish() {
    if (!pending) return;
    pending = null; announce.textContent = ''; draw();
  }

  // ---- 교우 조사 제안(교사가 조사 분석 화면에서 보낸 것, 학생 번호만) ----
  const surveyBox = h('div', { class: 'seat-survey', id: 'seat-survey' });
  async function drawSurvey() {
    let sg = null;
    try { const snap = await ctx.F.getDoc(ctx.data.doc('suggest', 'survey')); sg = snap.exists() ? snap.data() : null; } catch { sg = null; }
    if (!alive) return;
    const ids = new Set(students.map((s) => s.sid));
    const helper = (sg?.helper || []).filter((x) => ids.has(x));
    const together = (sg?.together || []).filter((k) => k.split('|').every((x) => ids.has(x)));
    const spread = (sg?.spread || []).map((g) => g.split(',').filter((x) => ids.has(x)).join(',')).filter((g) => g.split(',').length >= 3);
    const add = (key, items) => { st.cond[key] = [...new Set([...st.cond[key], ...items])]; save(); drawPanel(); };
    const no = (sid) => String(bySid().get(sid)?.number ?? '?');
    // 글자 없이 기호만 쓴다(비공개 조건 창과 같은 이유). 설명은 마우스를 올렸을 때(title)에만 있다.
    surveyBox.replaceChildren(...(sg ? [h('h4', { title: '교우 조사 제안' }, iconEl('people', 20)),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'seat-sg-helper', title: '도우미 후보 반영', 'aria-label': '도우미 후보 반영', disabled: !helper.length, onclick: () => add('helper', helper) }, `☺\uFE0E ${helper.length}`),
        h('button', { type: 'button', class: 'btn small', id: 'seat-sg-together', title: '가까이 앉힐 짝 반영', 'aria-label': '가까이 앉힐 짝 반영', disabled: !together.length, onclick: () => add('together', together) }, `♥\uFE0E ${together.length}`),
        h('button', { type: 'button', class: 'btn small', id: 'seat-sg-spread', title: '무리 분산 반영(선택)', 'aria-label': '무리 분산 반영', disabled: !spread.length, onclick: () => add('spread', spread) }, `⇆ ${spread.length}`)),
      st.cond.together.length || st.cond.spread.length ? h('div', { class: 'chips' },
        ...st.cond.together.map((k) => h('button', { type: 'button', class: 'chip', title: '삭제', 'aria-label': '삭제', onclick: () => { st.cond.together = st.cond.together.filter((x) => x !== k); save(); drawPanel(); } }, `♥\uFE0E ${k.split('|').map(no).join('·')} ✕`)),
        ...st.cond.spread.map((g) => h('button', { type: 'button', class: 'chip', title: '삭제', 'aria-label': '삭제', onclick: () => { st.cond.spread = st.cond.spread.filter((x) => x !== g); save(); drawPanel(); } }, `⇆ ${g.split(',').length} ✕`))) : null] : []));
  }

  // ---- 비공개 조건 창 ----
  function drawPanel() {
    // 글자 없이 기호만 쓴다: 학생이 곁에서 봐도 무슨 설정인지 알아보기 어렵게. 설명은 마우스를 올렸을 때(title)와 docs/kit-seats.md에만 있다.
    const list = students;
    const num = (s) => String(s.number);
    const tog = (key, sid, tip) => {
      const b = h('input', { type: 'checkbox', checked: st.cond[key].includes(sid), title: tip, 'aria-label': tip });
      b.addEventListener('change', () => {
        st.cond[key] = b.checked ? [...st.cond[key], sid] : st.cond[key].filter((x) => x !== sid);
        save();
      });
      return h('td', {}, b);
    };
    const opts = () => list.map((s) => h('option', { value: s.sid }, num(s)));
    const selA = h('select', { 'aria-label': '학생 1' }, ...opts());
    const selB = h('select', { 'aria-label': '학생 2' }, ...opts());
    if (list[1]) selB.value = list[1].sid;
    const avoid = h('input', { type: 'checkbox', checked: st.cond.avoidPrev, title: '지난 자리 피하기', 'aria-label': '지난 자리 피하기' });
    avoid.addEventListener('change', () => { st.cond.avoidPrev = avoid.checked; save(); });
    const no = (sid) => String(bySid().get(sid)?.number ?? '?');
    drawSurvey();
    panel.replaceChildren(
      h('div', { class: 'row' }, selA, h('span', {}, '↔'), selB,
        h('button', { type: 'button', class: 'btn', title: '떨어뜨리기 추가', 'aria-label': '추가', onclick: () => {
          if (selA.value === selB.value) return;
          const k = pairKey(selA.value, selB.value);
          if (!st.cond.conflicts.includes(k)) st.cond.conflicts.push(k);
          save(); drawPanel();
        } }, '＋')),
      h('div', { class: 'chips' }, ...st.cond.conflicts.map((k) => h('button', { type: 'button', class: 'chip', title: '삭제', 'aria-label': '삭제', onclick: () => { st.cond.conflicts = st.cond.conflicts.filter((x) => x !== k); save(); drawPanel(); } },
        k.split('|').map(no).join(' ↔ '), ' ✕'))),
      h('div', { class: 'seat-table-wrap' }, h('table', { class: 'table seat-cond' },
        h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', { title: '앞자리 필요' }, '↑'), h('th', { title: '도움 필요' }, '✚'), h('th', { title: '도우미' }, '☺\uFE0E'), h('th', { title: '키 큼(뒤)' }, '↓'))),
        h('tbody', {}, ...list.map((s) => h('tr', {}, h('td', {}, num(s)), tog('front', s.sid, '앞자리 필요'), tog('help', s.sid, '도움 필요'), tog('helper', s.sid, '도우미'), tog('tall', s.sid, '키 큼(뒤)')))))),
      h('label', { title: '지난 자리 피하기' }, avoid, ' ↺'),
      surveyBox,
      lastUnmet.length ? h('div', { class: 'seat-unmet' }, '주의: ',
        ...lastUnmet.map((u) => h('span', { class: 'chip', title: KIND_TEXT[u.kind] }, `${KIND_ICON[u.kind]} ${u.sids.map(no).join('·')}`))) : null);
  }

  ctx.roster().then(async (all) => {
    if (!alive) return;
    students = all.filter((s) => s.active !== false);
    if (!students.length) {
      el.replaceChildren(h('p', { class: 'hint' }, '학생 명단을 먼저 입력하세요 '), h('a', { class: 'btn', href: '#/roster' }, '학생 명단으로'));
      return;
    }
    await start();
  }).catch((e) => ctx.reportError(e, '명단 불러오기'));

  async function start() {
    await load();
    if (!alive) return;
    unread.hidden = loaded;
    pending = null; sel = null; draw();
    for (const k of Object.keys(nums)) nums[k].value = String(st[k]);
    modeSeg.mark(); revealSeg.mark();
  }

  return () => {
    alive = false;
    disarm(); muteBtn.dispose();
    if (saveTimer) { clearTimeout(saveTimer); if (loaded) ctx.F.setDoc(ctx.data.doc(...CONFIG), { ...toDoc(), updatedAt: ctx.F.serverTimestamp() }).catch(() => {}); }
  };
}

export default {
  id: 'seats',
  name: '자리 정하기',
  icon: 'chair',
  roles: ['teacher'],
  kind: 'kit',
  category: '학급운영',
  mount,
};
