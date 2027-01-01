// 경로 표시줄: "집 아이콘 홈 > 알림장 > 글 제목" + 아래에 큰 제목. 앞 단계는 누르면 그 화면으로 가고, 현재 위치(맨 끝)는 누를 수 없다.
// 학부모·학생 항목 화면 공통. 기기의 뒤로 가기는 그대로(링크는 주소 이동일 뿐).
import { h } from './ui.js';
import { iconEl } from './icons.js';
import { trailFor, lastLabel } from './crumbmap.js';
import { tabGuide } from './tabguide.js';

/** trail: [{ label, href? }] 홈 다음 단계부터. 맨 끝이 현재 위치. home: 홈 주소 */
export function crumbHead(home, trail, { title = true } = {}) {
  const last = trail[trail.length - 1];
  const here = h('span', { class: 'crumb-here', 'aria-current': 'page' }, last.label);
  const steps = [
    h('a', { class: 'crumb-link crumb-home', href: home }, iconEl('home', 18), h('span', {}, '홈')),
    ...trail.slice(0, -1).map((t) => h('a', { class: 'crumb-link', href: t.href }, t.label)),
    here,
  ];
  const ol = h('ol', { class: 'crumb-list' });
  steps.forEach((s, i) => ol.append(h('li', { class: i === steps.length - 1 ? 'crumb-item crumb-last' : 'crumb-item' }, s)));
  const titleEl = title ? h('h1', { class: 'crumb-title' }, last.label) : null;
  const el = h('div', { class: 'crumbhead' }, h('nav', { class: 'crumbs', 'aria-label': '현재 위치' }, ol), titleEl);
  /** 글 제목처럼 나중에 알게 된 현재 위치 이름을 바꾼다 */
  const setLast = (text) => { if (!text) return; here.textContent = text; if (titleEl) titleEl.textContent = text; };
  return { el, setLast };
}


const HOME_LABEL = '홈';

/** 라우터가 화면마다 부른다: 이 주소의 경로 표시줄과 정리 함수. 없으면 null */
export function routeCrumbs(path, role, home, view) {
  const trail = trailFor(path, role);
  if (!trail) return null;
  const { el, setLast } = crumbHead(home, trail.map((t) => ({ label: t.label, href: t.href })));
  const last = trail[trail.length - 1];
  const guide = tabGuide(path, role, last.label);   // 선생님 탭의 첫 사용 안내: 제목 옆 "사용법" 단추와 제목 아래 순서
  if (guide) {
    const row = h('div', { class: 'crumb-row' });
    el.querySelector('.crumb-title').before(row);
    row.append(el.querySelector('.crumb-title'), guide.btn);
    el.append(guide.box);
  }
  const prev = trail.length > 1 ? trail[trail.length - 2].label : HOME_LABEL;
  const stops = [];
  if (last.dyn) {
    // 화면이 setTitle로 제목을 정하면(공지 제목 등) 현재 위치 이름으로 쓴다
    const t = document.querySelector('title');
    if (t) { const mo = new MutationObserver(() => setLast(lastLabel(last, document.title, prev))); mo.observe(t, { childList: true, characterData: true, subtree: true }); stops.push(() => mo.disconnect()); }
  }
  // 화면 안 첫 소제목이 현재 위치 이름과 같으면 숨긴다(큰 제목과 겹침)
  const mo2 = new MutationObserver(() => {
    const name = el.querySelector('.crumb-title')?.textContent.trim();
    for (const h2 of view.querySelectorAll('h1:not(.crumb-title), h2')) if (h2.textContent.trim() === name) { h2.hidden = true; return; }   // 화면을 다시 그리면 새 소제목이 생기므로 계속 지켜본다
  });
  mo2.observe(view, { childList: true, subtree: true });
  stops.push(() => mo2.disconnect());
  // 저장하지 않은 내용이 있으면 이동 전에 묻는다: dirty.js의 installLeaveGuard가 메뉴와 함께 맡는다
  return { el, off: () => stops.forEach((f) => f()) };
}
