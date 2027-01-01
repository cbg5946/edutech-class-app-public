// 학생 홈의 "오늘" 카드: 가장 최근 알림장 한 장(펼침)과 지금 풀 수 있는 단원평가. 아무것도 없으면 짧은 안내 한 줄.
// 학생 앱 아이콘(student.js) 아래에 붙는다. 읽기만 한다(알림장 체크는 알림장 화면과 같은 기기 저장).
import { h } from './ui.js';
import { getDay } from '../features/diary/data.js';
import { recentDates, todayStr } from '../features/diary/model.js';
import { dayView } from '../features/diary/view.js';
import { listExamsStudent } from '../features/assessment/data.js';
import { examState } from '../features/assessment/model.js';

/** 지금 풀 수 있는 시험: 응시 중이고 아직 제출하지 않은 것(이어 풀던 것은 "이어서") */
export function openExams(list, now = Date.now()) {
  return (list || []).filter((e) => examState(e, now) === 'open' && !(e.attempt && e.attempt.status !== 'draft'))
    .map((e) => ({ id: e.id, title: e.title || '단원평가', resume: !!e.attempt }));
}

export function todayCard(ctx) {
  const body = h('div', { id: 'me-today-body' }, h('p', { class: 'muted small' }, '불러오는 중…'));
  const card = h('section', { class: 'card', id: 'me-today' }, h('h2', {}, '오늘'), body);
  const quiet = (p) => p.catch((e) => { if (e?.code !== 'permission-denied') console.error(e); return null; });
  Promise.all([
    quiet(Promise.all(recentDates(todayStr(), 3).map((d) => getDay(ctx, d)))),
    quiet(listExamsStudent(ctx)),
  ]).then(([days, exams]) => {
    if (!card.isConnected && !body.isConnected) return;
    const day = (days || []).find((d) => d && d.published);
    const todo = openExams(exams);
    const parts = [];
    if (todo.length) parts.push(h('div', { id: 'me-exams' }, h('h3', {}, '풀 수 있는 단원평가'),
      h('ul', { class: 'dy-list' }, todo.map((x) => h('li', {}, h('a', { href: `#/exam/${x.id}`, 'data-exam': x.id }, x.title), x.resume ? h('span', { class: 'muted small' }, ' · 이어서 풀기') : null)))));
    if (day) parts.push(h('div', { id: 'me-diary' }, dayView(ctx, day, { open: true }), h('a', { class: 'small', href: '#/diary' }, '알림장 모두 보기')));
    body.replaceChildren(...(parts.length ? parts : [h('p', { class: 'muted' }, '새로 올라온 알림장이나 풀 단원평가가 없어요.')]));
  });
  return card;
}
