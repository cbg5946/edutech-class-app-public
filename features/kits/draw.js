// 키트: 제비뽑기. 학생 명단에서 뽑는다. crypto 난수 사용, 기록은 kits/draw/history (교사만).
import { h } from '../../core/ui.js';
import { sfx, soundButton } from '../../core/sfx.js';

/** 0 이상 max 미만의 고른 정수 (crypto, 치우침 없이 버리고 다시 뽑기) */
export function secureRandomInt(max, cryptoObj = globalThis.crypto) {
  if (!(max > 0)) throw new Error('max는 1 이상');
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do { cryptoObj.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}

/** pool에서 n개를 중복 없이 뽑는다(부분 Fisher–Yates). rng(max) → 0..max-1 */
export function pick(pool, n, rng = secureRandomInt) {
  const a = [...pool];
  const k = Math.min(Math.max(0, Math.trunc(n)), a.length);
  for (let i = 0; i < k; i++) {
    const j = i + rng(a.length - i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

/** 뽑을 수 있는 학생: 활성 + 오늘 제외 아님 + (다시 안 뽑기면) 아직 안 뽑힘 */
export function candidates(students, { excluded = new Set(), picked = new Set(), noRepeat = true } = {}) {
  return students.filter((s) => s.active !== false && !excluded.has(s.sid) && !(noRepeat && picked.has(s.sid)));
}

export const label = (s) => `${s.number}번`;

const PICKED_KEY = 'kit.draw.picked';
const OPT_KEY = 'kit.draw.options';

function mount(el, ctx) {
  const opts = { count: 1, noRepeat: true, effect: true, ...JSON.parse(localStorage.getItem(OPT_KEY) || '{}') };
  const picked = new Set(JSON.parse(localStorage.getItem(PICKED_KEY) || '[]'));
  const excluded = new Set();   // 오늘 제외: 저장하지 않음
  let students = [];
  let busy = false;
  let spin = null;
  let alive = true;
  const disarm = sfx.arm();
  const muteBtn = soundButton();

  const result = h('div', { class: 'draw-result', 'data-test': 'draw-result', 'aria-live': 'polite' }, h('span', { class: 'hint' }, '뽑기를 누르세요'));
  const countIn = h('input', { type: 'number', min: '1', value: String(opts.count), 'aria-label': '뽑을 인원' });
  const noRepeat = h('input', { type: 'checkbox', checked: opts.noRepeat });
  const effect = h('input', { type: 'checkbox', checked: opts.effect });
  const drawBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => run() }, '뽑기');
  const status = h('span', { class: 'muted' });
  const chips = h('div', { class: 'chips' });
  const history = h('ol', { class: 'history' });

  const saveOpts = () => {
    opts.count = Math.max(1, Math.trunc(Number(countIn.value) || 1));
    opts.noRepeat = noRepeat.checked;
    opts.effect = effect.checked;
    localStorage.setItem(OPT_KEY, JSON.stringify(opts));
    drawChips();
  };
  for (const i of [countIn, noRepeat, effect]) i.addEventListener('change', saveOpts);
  const savePicked = () => localStorage.setItem(PICKED_KEY, JSON.stringify([...picked]));

  el.append(h('div', { class: 'draw' },
    result,
    h('div', { class: 'row controls' }, drawBtn),
    h('div', { class: 'row options' },
      h('label', {}, '인원 ', countIn),
      h('label', {}, noRepeat, ' 뽑힌 학생 다시 안 뽑기'),
      h('label', {}, effect, ' 연출'),
      muteBtn,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { picked.clear(); savePicked(); drawChips(); ctx.toast('뽑힌 기록을 비웠습니다.'); } }, '뽑힌 학생 초기화'),
      status),
    h('details', { class: 'draw-more' },
      h('summary', {}, '학생 (눌러서 오늘 제외)'), chips),
    h('details', { class: 'draw-more' },
      h('summary', {}, '최근 기록'), history)));

  function drawChips() {
    chips.replaceChildren(...students.filter((s) => s.active !== false).map((s) => {
      const cls = ['chip', excluded.has(s.sid) ? 'off' : '', picked.has(s.sid) ? 'picked' : ''].join(' ');
      return h('button', { type: 'button', class: cls, 'aria-pressed': String(excluded.has(s.sid)), onclick: () => {
        if (excluded.has(s.sid)) excluded.delete(s.sid); else excluded.add(s.sid);
        drawChips();
      } }, label(s));
    }));
    const left = candidates(students, { excluded, picked, noRepeat: opts.noRepeat }).length;
    status.textContent = `뽑을 수 있는 학생 ${left}명`;
  }

  function show(list) {
    result.replaceChildren(...list.map((s) => h('span', { class: 'name' }, label(s))));
    result.classList.toggle('many', list.length > 1);
  }

  async function run() {
    if (busy) return;
    saveOpts();
    let pool = candidates(students, { excluded, picked, noRepeat: opts.noRepeat });
    if (!pool.length && opts.noRepeat && picked.size) {
      picked.clear();
      savePicked();
      ctx.toast('모두 한 번씩 뽑혔습니다. 뽑힌 기록을 비우고 다시 뽑습니다.');
      pool = candidates(students, { excluded, picked, noRepeat: true });
    }
    if (!pool.length) return ctx.toast('뽑을 학생이 없습니다.', { type: 'warn' });
    if (opts.count > pool.length) ctx.toast(`남은 ${pool.length}명을 모두 뽑습니다.`);

    const chosen = pick(pool, opts.count);
    busy = true;
    drawBtn.disabled = true;
    if (opts.effect) {
      await new Promise((done) => {
        const end = Date.now() + 2000;
        spin = setInterval(() => {
          show(pick(pool, Math.min(opts.count, pool.length)));
          sfx.play('tick');
          if (Date.now() >= end) { clearInterval(spin); spin = null; done(); }
        }, 70);
      });
    }
    if (!alive) return;
    show(chosen);
    sfx.play('pick');
    result.classList.add('pop');
    setTimeout(() => result.classList.remove('pop'), 600);
    for (const s of chosen) picked.add(s.sid);
    savePicked();
    drawChips();
    busy = false;
    drawBtn.disabled = false;
    try {
      await ctx.F.addDoc(ctx.data.collection('history'), {
        at: ctx.F.serverTimestamp(), picked: chosen.map((s) => s.sid), count: chosen.length,
      });
      loadHistory();
    } catch (e) { ctx.reportError(e, '제비뽑기 기록 저장'); }
  }

  async function loadHistory() {
    const { F } = ctx;
    const snap = await F.getDocs(F.query(ctx.data.collection('history'), F.orderBy('at', 'desc'), F.limit(30)));
    const bySid = new Map(students.map((s) => [s.sid, s]));
    history.replaceChildren(...snap.docs.map((d) => {
      const v = d.data();
      const when = v.at?.toDate ? v.at.toDate().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '방금';
      const names = (v.picked || []).map((sid) => (bySid.get(sid) ? label(bySid.get(sid)) : sid)).join(', ');
      return h('li', {}, `${when} · ${names}`);
    }));
    if (!snap.size) history.append(h('li', { class: 'muted' }, snap.metadata.fromCache ? '인터넷에 연결되면 보입니다.' : '아직 기록이 없습니다.'));
  }

  ctx.roster().then((list) => {
    if (!alive) return;
    students = list;
    if (!list.some((s) => s.active !== false)) {
      drawBtn.disabled = true;
      result.replaceChildren(h('span', { class: 'hint' }, '학생 명단을 먼저 입력하세요'), h('a', { class: 'btn', href: '#/roster' }, '학생 명단으로'));
      return;
    }
    drawChips();
    loadHistory().catch((e) => ctx.reportError(e, '제비뽑기 기록 읽기'));
  }).catch((e) => ctx.reportError(e, '명단 불러오기'));

  return () => { alive = false; if (spin) clearInterval(spin); disarm(); muteBtn.dispose(); };
}

export default {
  id: 'draw',
  name: '제비뽑기',
  icon: 'dice',
  roles: ['teacher'],
  kind: 'kit',
  category: '학급운영',
  mount,
};
