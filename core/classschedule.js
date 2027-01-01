// 학생·학부모 "학급 일정": 선생님이 "학생·학부모에게 보이기"를 켠 일정만(sharedEvents) 달 단위 목록으로 보여 준다. 읽기 전용.
// 완료 표시·개인 할 일·공개 안 한 일정은 이 화면에도, 읽는 규칙에도 없다.
import { h, kids, setTitle } from './ui.js';
import { iconEl } from './icons.js';
import { ymd, parseYmd, monthGrid, sortEvents, byDate, loadSharedEvents } from './schedule.js';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dayLabel = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };

export function classSchedulePage(el, _p, ctx) {
  setTitle('학급 일정');
  el.classList.add(ctx.role === 'parent' ? 'parent-view' : 'me-view');
  const today = ymd(new Date());
  const t = parseYmd(today);
  let view = { y: t.getFullYear(), m: t.getMonth() + 1 };
  let token = 0;
  const title = h('h2', { 'aria-live': 'polite' });
  const list = h('div', { id: 'cs-list' });
  const shift = (n) => { const d = new Date(view.y, view.m - 1 + n, 1); view = { y: d.getFullYear(), m: d.getMonth() + 1 }; load(); };

  async function load() {
    const my = ++token;
    title.textContent = `${view.y}년 ${view.m}월`;
    list.replaceChildren(h('p', { class: 'muted' }, '불러오는 중…'));
    try {
      const days = monthGrid(view.y, view.m);
      const month = `${view.y}-${String(view.m).padStart(2, '0')}`;
      const all = await loadSharedEvents(ctx, days[0], days[days.length - 1]);
      if (my !== token) return;
      const map = byDate(all.filter((e) => e.date.startsWith(month)));
      const dates = Object.keys(map).sort();
      list.replaceChildren(...(dates.length ? dates.map((d) => h('section', { class: `cs-day${d === today ? ' today' : ''}`, 'data-date': d },
        h('h3', {}, dayLabel(d), d === today ? h('span', { class: 'badge ok' }, '오늘') : null),
        h('ul', { class: 'cs-events' }, sortEvents(map[d]).map((e) => h('li', {}, e.time ? h('span', { class: 'muted' }, `${e.time} `) : null, h('b', {}, e.title), h('span', { class: 'muted small' }, ` · ${e.type}`))))))
        : [h('p', { class: 'muted' }, '이 달에 선생님이 알려 준 일정이 없습니다.')]));
    } catch (e) { if (my === token) { list.replaceChildren(); ctx.reportError(e, '일정 불러오기'); } }
  }

  el.append(...kids(
    h('section', { class: 'card' },
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', 'aria-label': '이전 달', onclick: () => shift(-1) }, iconEl('prev', 18)), title,
        h('button', { type: 'button', class: 'btn small', 'aria-label': '다음 달', onclick: () => shift(1) }, iconEl('next', 18))),
      h('p', { class: 'muted small' }, '선생님이 알려 주기로 한 일정만 보입니다.'),
      list)));
  load();
}
