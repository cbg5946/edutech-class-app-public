// 홈의 첫날 안내: "처음 설정" 탭(#/setup)의 진행 한 줄과 다음 할 일. 필수 단계를 모두 마치면 저절로 사라지고, "안내 닫기"로 미리 치울 수도 있다(이 기기에만 기억).
import { h } from './ui.js';
import { loadSetupFacts } from './setuppage.js';
import { progress } from './setupmodel.js';

const KEY = 'setupGuideDone';
const seen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const remember = () => { try { localStorage.setItem(KEY, '1'); } catch { /* 저장 못 하면 다음에 다시 확인한다 */ } };

export function setupGuide(ctx) {
  const slot = h('div', { id: 'setup-guide-slot' });
  let gone = false;
  if (seen()) return { el: slot, off() {} };
  loadSetupFacts(ctx).then(({ facts, manual }) => {
    if (gone) return;
    const pg = progress(facts, manual);
    if (!pg.next) return remember();
    slot.replaceChildren(h('section', { class: 'card', id: 'setup-guide' },
      h('div', { class: 'section-head' }, h('h2', {}, '처음 설정'),
        h('button', { type: 'button', class: 'btn ghost', id: 'setup-close', onclick: () => { remember(); slot.replaceChildren(); } }, '안내 닫기')),
      h('p', { id: 'setup-guide-count' }, `필수 ${pg.total}단계 중 ${pg.done}단계를 마쳤습니다.`),
      h('p', { class: 'muted small' }, h('b', {}, '다음 할 일: '), pg.next.title),
      h('a', { class: 'btn primary', href: '#/setup', id: 'setup-go' }, '이어서 하기')));
  }).catch((e) => ctx.reportError(e, '첫날 안내'));
  return { el: slot, off() { gone = true; } };
}
