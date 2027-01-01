// 교사 알림(앱 안): 메인 화면 배너와 사이드바 배지. 숫자만 보여 준다(이름·내용 없음). STAGE12.md 8절.
import { h } from '../../core/ui.js';
import { watchFlagCounts } from './data.js';

/** 배너 요소와 해제 함수. 확인 안 한 🔴·🟠이 없으면 비어 있다 */
export function surveyBanner(ctx) {
  const slot = h('div', { id: 'survey-banner' });
  const off = watchFlagCounts(ctx, (c) => {
    slot.replaceChildren(...(c.red + c.orange ? [h('a', { class: `survey-banner ${c.red ? 'red' : ''}`, href: '#/survey', id: 'survey-banner-link' },
      `확인할 응답이 있습니다 (${c.red ? `바로 확인 ${c.red}` : ''}${c.red && c.orange ? ' · ' : ''}${c.orange ? `관심 필요 ${c.orange}` : ''})`)] : []));
  });
  return { el: slot, off };
}

/** 사이드바 배지 글자를 갱신하는 감시. 돌려줌: 해제 함수 */
export function watchBadge(ctx, badge) {
  return watchFlagCounts(ctx, (c) => {
    const n = c.red + c.orange;
    badge.textContent = n ? String(n) : '';
    badge.hidden = !n;
    badge.classList.toggle('red', c.red > 0);
    badge.setAttribute('aria-label', n ? `확인할 신호 ${n}개` : '');
  });
}
