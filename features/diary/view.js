// 학생·학부모가 보는 알림장(읽기 전용). 최근 며칠을 날짜 문서 하나씩 읽는다(목록 조회 없이 → 별도 색인 불필요).
// 항목 앞의 체크 표시는 이 기기에만 저장된다(교사에게 전달되지 않는다). STAGE15.md
import { h, setTitle } from '../../core/ui.js';
import { getDay } from './data.js';
import { groupByCat, recentDates, todayStr, dateLabel, doneKey } from './model.js';

function loadDone(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { return new Set(); }
}

/** 하루치 알림장 한 장 */
export function dayView(ctx, day, { open = true } = {}) {
  const key = doneKey(`${ctx.role}-${ctx.sid}`, day.date);
  const done = loadDone(key);
  const boxes = [];
  const groups = groupByCat(day.items);
  const total = day.items.length;
  const count = h('span', { class: 'muted small' });
  const upd = () => { count.textContent = `${[...done].filter((id) => day.items.some((i) => i.id === id)).length}/${total} 확인`; };
  const body = groups.length ? groups.map((g) => h('div', { class: 'dy-group', 'data-cat': g.id },
    h('h3', {}, `${g.icon} ${g.name}`),
    h('ul', { class: 'dy-list' }, g.items.map((i) => {
      const cb = h('input', { type: 'checkbox', checked: done.has(i.id), 'aria-label': `${i.text} 확인`, onchange: (e) => {
        if (e.target.checked) done.add(i.id); else done.delete(i.id);
        try { localStorage.setItem(key, JSON.stringify([...done])); } catch { /* 저장 못 해도 화면은 계속 */ }
        upd();
      } });
      boxes.push(cb);
      return h('li', {}, h('label', { class: 'rf-opt' }, cb, ' ', h('span', {}, i.text)));
    })))) : [h('p', { class: 'muted' }, '적힌 내용이 없습니다.')];
  upd();
  return h('details', { class: 'dy-day', open, 'data-date': day.date },
    h('summary', {}, h('b', {}, dateLabel(day.date)), ' ', total ? count : null), ...body);
}

/** 최근 days일 중 공개된 알림장을 모아 보여 주는 카드. 맨 위 한 장만 펼친다. */
export function diaryCard(ctx, { days = 7, title = '알림장' } = {}) {
  const box = h('div', { id: 'diary-days' }, h('p', { class: 'muted' }, '불러오는 중…'));
  const card = h('section', { class: 'card', id: 'diary-card' }, h('h2', {}, title), box);
  Promise.all(recentDates(todayStr(), days).map((d) => getDay(ctx, d))).then((list) => {
    const got = list.filter((d) => d && d.published);
    if (!got.length) return box.replaceChildren(h('p', { class: 'muted' }, '최근에 올라온 알림장이 없습니다.'));
    box.replaceChildren(...got.map((d, i) => dayView(ctx, d, { open: i === 0 })));
  }).catch((e) => { box.replaceChildren(h('p', { class: 'warn-text' }, '알림장을 불러오지 못했습니다. 새로고침해 보세요.')); ctx.reportError(e, '알림장 읽기'); });
  return card;
}

/** 학생 화면 #/diary */
export function diaryStudentPage(el, _p, ctx) {
  setTitle('알림장');
  el.append(h('p', { class: 'muted small' }, '체크 표시는 이 기기에만 저장됩니다. 선생님에게 전달되지 않습니다.'), diaryCard(ctx, { days: 14 }));
}
