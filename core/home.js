// 메인 화면: 바로가기 앱 격자(편집은 설정) + 월 달력(compact) + 알림·공지
import { h, setTitle } from './ui.js';
import { loadShortcuts, shortcutGrid } from './shortcuts.js';
import { scheduleSection } from './schedule.js';
import { homeNoticeCard } from './notices.js';
import { setupGuide } from './setupguide.js';
import { weekTodoSection } from './weektodo.js';
import { surveyBanner } from '../features/survey/banner.js';
import { noticeMissingBanner } from './privacy.js';
import { attendanceBanner } from '../features/attendance/banner.js';

export function homePage(el, _p, ctx) {
  setTitle('');
  const gridBox = h('div', { id: 'shortcuts' });
  const schedule = scheduleSection(ctx, { compact: true });
  const survey = surveyBanner(ctx);
  const att = attendanceBanner(ctx);
  const guide = setupGuide(ctx);
  const week = weekTodoSection(ctx);
  const mainSlot = h('div', { class: 'wk-slot' });
  const asideSlot = h('div', { class: 'wk-slot' });
  // 교사 PC 메인(DESIGN.md 8절): 왼쪽 본문(바로가기 앱 격자 + 달력) + 오른쪽 보조 영역(알림·공지). 좁으면 아래로 내려간다.
  el.classList.add('home-view');
  el.append(h('div', { class: 'home-grid' },
    h('div', { class: 'home-main' },
      guide.el,
      h('section', { class: 'card' },
        h('div', { class: 'section-head' }, h('h2', {}, '바로가기'), h('a', { class: 'btn ghost', href: '#/settings', id: 'sc-edit-link' }, '편집')),
        gridBox),
      mainSlot,
      schedule.el),
    h('aside', { class: 'home-aside', 'aria-label': '알림' },
      asideSlot,
      noticeMissingBanner(ctx),
      survey.el,
      att.el,
      homeNoticeCard(ctx))));

  // 넓은 화면(1100px~)은 오른쪽 칸 맨 위, 좁은 화면은 달력 위 한 줄 요약(누르면 펼침). 칸이 옆에 있는 때와 폭 기준을 맞춘다.
  const wide = window.matchMedia('(min-width: 1100px)');
  const place = () => { (wide.matches ? asideSlot : mainSlot).append(week.el); week.setNarrow(!wide.matches); };
  place();
  wide.addEventListener('change', place);

  loadShortcuts(ctx, (list) => gridBox.replaceChildren(shortcutGrid(list)))
    .catch((e) => ctx.reportError(e, '바로가기 불러오기'));

  return () => { wide.removeEventListener('change', place); week.stop(); schedule.stop(); survey.off(); att.off(); guide.off(); };
}
