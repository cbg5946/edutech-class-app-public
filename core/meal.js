// 급식 카드(학생 내 화면)·급식 화면(#/meal)과 설정의 학교 고르기. 식단은 나이스에서 /api/neis(서버 함수)로 읽는다. STAGE25.md
// 학교는 교사가 설정에서 고른 것(settings/app.meal = { office, code, name }). 안 골랐으면 교사에게는 안내, 학생·학부모에게는 아무것도 안 보인다.
import { h, kids, keepView, setTitle } from './ui.js';
import { iconEl } from './icons.js';
import { shiftDay, todayStr, monthOf, allergensOf, allergenLegend, dayLabel, schoolLine } from './mealmodel.js';

const mem = new Map();   // 'window' | 'YYYY-MM' → 서버가 준 묶음 { school, from, to, days, stale, updated } (이 화면을 여는 동안)
const LS = 'meal:v1:';
const covers = (r, day) => r && (r.school === null || (r.from <= day && day <= r.to));
const forget = () => { mem.clear(); try { for (const k of Object.keys(localStorage)) if (k.startsWith(LS)) localStorage.removeItem(k); } catch { /* 저장 공간이 없어도 된다 */ } };

async function api(ctx, body) {
  const res = await fetch('/api/neis', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '급식 정보를 불러오지 못했습니다.'), { code: data.code });
  return data;
}

/**
 * 그 날짜가 든 식단 묶음. 서버의 학급 공용 저장본(하루 한 번 새로 받음)을 읽는다.
 * 인터넷이 안 되면 이 기기에 마지막으로 저장해 둔 것(offline: true)을 준다. 없으면 오류를 그대로 던진다
 */
export async function loadDay(ctx, day) {
  const held = [...mem.values()].find((r) => covers(r, day));
  if (held) return held;
  const saved = (k) => { try { return JSON.parse(localStorage.getItem(`${LS}${ctx.role}:${k}`) || 'null'); } catch { return null; } };   // 깨진 저장본은 무시
  try {
    const r = await api(ctx, { action: 'meal', date: day });
    const k = r.from && r.from.endsWith('-01') && r.to && monthOf(r.from) === monthOf(r.to) ? monthOf(r.from) : 'window';
    mem.set(k, r);
    if (r.school !== null) try { localStorage.setItem(`${LS}${ctx.role}:${k}`, JSON.stringify(r)); } catch { /* 저장 공간이 없어도 화면은 된다 */ }
    return r;
  } catch (e) {
    const old = [saved('window'), saved(monthOf(day))].find((r) => r?.school && covers(r, day));
    if (old) return { ...old, offline: true };
    throw e;
  }
}

/**
 * 급식 카드. 오늘 식단을 보이고 ‹ ›로 다른 날을 넘겨 본다.
 * 학교를 안 골랐으면 학생 내 화면의 카드는 숨고, 급식 화면(page)은 안내를 보인다.
 */
export function mealCard(ctx, { page = false } = {}) {
  const today = todayStr();
  let day = today;
  const teacher = ctx.role === 'teacher';
  const head = h('div', { class: 'meal-head' });
  const body = h('div', { class: 'meal-body', 'aria-live': 'polite' });
  const hideIfNone = !teacher && !page;   // 내 화면 카드는 학교가 없으면 안 보인다. 급식 앱 화면은 안내를 보인다
  const el = h('section', { class: 'card meal', id: 'meal-card', hidden: hideIfNone }, head, body);
  let gone = false;
  let seq = 0;

  const nav = (n) => h('button', { type: 'button', class: 'btn ghost meal-nav', 'aria-label': n < 0 ? '전날' : '다음날', onclick: (e) => { day = shiftDay(day, n); keepView(draw, e.currentTarget); } }, iconEl(n < 0 ? 'prev' : 'next', 20));

  function drawHead(sub = '') {
    const pick = page ? h('input', { type: 'date', id: 'meal-date', class: 'meal-date', 'aria-label': '날짜를 골라 급식 보기', value: day, onchange: (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.currentTarget.value)) { day = e.currentTarget.value; keepView(draw, e.currentTarget); } } }) : null;
    head.replaceChildren(...kids(h('h2', {}, day === today ? '오늘 급식' : '급식'), nav(-1),
      h('span', { class: 'meal-day' }, dayLabel(day)), nav(1), pick,
      day === today ? null : h('button', { type: 'button', class: 'btn ghost small', onclick: (e) => { day = today; keepView(draw, e.currentTarget); } }, '오늘'),
      sub ? h('span', { class: 'muted small meal-sub' }, sub) : null));
  }

  async function draw() {
    const mine = ++seq;
    drawHead();
    if (![...mem.values()].some((r) => covers(r, day))) body.replaceChildren(h('p', { class: 'muted small' }, '불러오는 중…'));
    let r;
    try { r = await loadDay(ctx, day); } catch (e) {
      if (gone || mine !== seq) return;
      el.hidden = hideIfNone;
      body.replaceChildren(h('p', { class: 'muted small' }, e.code === 'neis-busy' ? e.message : '급식 정보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'),
        h('button', { type: 'button', class: 'btn', onclick: (ev) => { mem.clear(); keepView(draw, ev.currentTarget); } }, '다시 불러오기'));
      return;
    }
    if (gone || mine !== seq) return;
    if (r.school === null) {   // 학교를 안 골랐다
      el.hidden = hideIfNone;
      body.replaceChildren(teacher
        ? h('p', { class: 'muted small' }, '학교를 고르면 오늘 급식이 보입니다. ')
        : h('p', { class: 'muted small' }, '아직 급식 학교가 정해지지 않았습니다. 선생님께 물어보세요.'),
      teacher ? h('a', { class: 'btn', href: '#/settings', 'data-subtab': 'settings:class', id: 'meal-set-link' }, '설정에서 학교 고르기') : null);
      head.querySelectorAll('.meal-nav, .meal-day, .meal-date, .btn.ghost.small').forEach((x) => x.remove());
      return;
    }
    el.hidden = false;
    drawHead(r.offline ? '저장해 둔 식단(연결이 안 되어 마지막으로 본 내용)' : r.stale ? `저장해 둔 식단(${dayLabel(r.updated)}에 받은 것)` : '');
    const meals = r.days[day] || [];
    if (!meals.length) {
      body.replaceChildren(h('p', { class: 'muted small' }, '이 날은 급식 정보가 없습니다. 주말·방학·행사일이거나 학교가 아직 올리지 않았을 수 있습니다.'));
      return;
    }
    const al = allergensOf(meals);
    body.replaceChildren(...kids(
      ...meals.map((m) => h('div', { class: 'meal-set' },
        h('div', { class: 'meal-type' }, m.type, m.kcal ? h('span', { class: 'muted small' }, ` ${m.kcal} kcal`) : null),
        h('ul', { class: 'meal-list' }, ...m.dishes.map((d) => h('li', {}, d.name, d.al.length ? h('sup', { class: 'meal-al', 'aria-label': `알레르기 ${d.al.join(', ')}번` }, d.al.join('.')) : null))))),
      al.length ? h('p', { class: 'muted small meal-legend' }, `알레르기 정보: ${allergenLegend(al)}`) : null,
      h('p', { class: 'muted small' }, r.school ? `${r.school} · 나이스 제공` : '나이스 제공'),
      page ? null : h('a', { class: 'btn ghost small', href: '#/meal', id: 'meal-more' }, '다른 날 보기')));
  }

  drawHead();
  draw();
  return { el, stop() { gone = true; } };
}

/** 급식 앱 화면 #/meal: 오늘 급식과 날짜를 골라 보기(교사·학생·학부모 공통) */
export function mealPage(el, _p, ctx) {
  setTitle('급식');
  if (ctx.role === 'parent') el.classList.add('parent-view');
  const card = mealCard(ctx, { page: true });
  el.append(card.el);
  return () => card.stop();
}

/** 설정: 급식 학교 고르기 */
export function mealSettingsCard(ctx, saved) {
  let cur = saved && saved.code ? saved : null;
  const status = h('p', { class: 'small', id: 'meal-school' });
  const q = h('input', { type: 'text', id: 'meal-q', maxlength: '30', placeholder: '학교 이름 (예: 서울초당)', 'aria-label': '학교 이름' });
  const results = h('div', { id: 'meal-results' });
  const clear = h('button', { type: 'button', class: 'btn ghost small', id: 'meal-clear', onclick: async () => { await save(null); } }, '학교 지우기');
  const show = () => { status.textContent = cur ? `고른 학교: ${cur.name}` : '학교를 고르지 않았습니다. 고르지 않아도 앱은 그대로 쓸 수 있고, 급식만 안 보입니다.'; clear.hidden = !cur; };
  async function save(s) {
    try {
      await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { meal: s }, { merge: true });
      cur = s; forget(); show(); results.replaceChildren();
      ctx.toast(s ? '급식 학교를 저장했습니다.' : '급식 학교를 지웠습니다.');
    } catch (e) { ctx.reportError(e, '급식 학교 저장'); }
  }
  async function find(e) {
    const btn = e?.currentTarget;
    const text = q.value.trim();
    if ([...text].length < 2) { results.replaceChildren(h('p', { class: 'muted small' }, '학교 이름을 2자 이상 넣어 주세요.')); return; }
    if (btn) btn.disabled = true;
    results.replaceChildren(h('p', { class: 'muted small' }, '찾는 중…'));
    try {
      const r = await api(ctx, { action: 'schools', q: text });
      results.replaceChildren(...(r.schools.length ? [
        ...r.schools.map((s) => h('div', { class: 'row meal-school' }, h('span', { class: 'small' }, schoolLine(s)),
          h('button', { type: 'button', class: 'btn small', 'data-code': s.code, onclick: () => save({ office: s.office, code: s.code, name: s.name }) }, '이 학교로'))),
        r.more ? h('p', { class: 'muted small' }, '결과가 더 있습니다. 학교 이름을 더 길게 넣어 보세요.') : null,
      ] : [h('p', { class: 'muted small' }, '찾는 학교가 없습니다. 이름을 다시 확인해 주세요.')]).filter(Boolean));
    } catch (err) { results.replaceChildren(h('p', { class: 'muted small' }, err.message || '학교를 찾지 못했습니다.')); } finally { if (btn) btn.disabled = false; }
  }
  show();
  return h('section', { class: 'card', id: 'set-meal' }, h('h2', {}, '급식 학교'),
    h('p', { class: 'muted small' }, '학교를 고르면 급식 화면(교사·학생·학부모)과 학생 첫 화면에 급식이 보입니다. 식단은 나이스(교육정보 개방 포털)에서 가져옵니다.'),
    status,
    h('div', { class: 'row' }, q, h('button', { type: 'button', class: 'btn', id: 'meal-find', onclick: find }, '학교 찾기'), clear),
    results);
}
