// 왼쪽 접이식 메뉴(교사·학생). 학생은 내 화면과 공개 탭만. ☰ 버튼으로 열고 닫으며, 열림 상태는 이 기기에 기억한다.
// 넓은 화면: 본문 옆에 붙어 있고 닫으면 본문이 넓어진다.
// 좁은 화면(태블릿 세로·휴대폰): 본문 위에 덮여 열리고, 메뉴를 누르거나 바깥을 누르면 닫힌다.
// 키트 실행 화면(전체 화면)에서는 보이지 않는다. 키트는 '키트 모음'에서 연다. '링크' 탭은 하나뿐이고, 학생에게는 공개했을 때만 보인다.
import { iconEl } from './icons.js';
import { h } from './ui.js';
import { lockNow } from './lock.js';
import { themeButton } from './theme.js';
import { watchLinksPublic } from './linkstab.js';
import { PARENT_APPS } from './parentnewsmodel.js';
import { STUDENT_APPS } from './studentnewsmodel.js';
import { watchBadge } from '../features/survey/banner.js';
import { watchOpenRound } from '../features/survey/data.js';

const KEY = 'sidebarOpen';
const NARROW = '(max-width: 899px)';

/** 저장된 값이 없으면 넓은 화면은 열림, 좁은 화면은 닫힘 */
export function initialOpen(saved, narrow) {
  if (narrow) return false;
  if (saved === '1') return true;
  if (saved === '0') return false;
  return true;
}

// 하위 화면에서도 켜 둘 메뉴: 메뉴 주소 → 그 메뉴에 속한 다른 주소
const ALSO = {
  '#/attendance': /^#\/attendance\//, '#/exam': /^#\/(exam\/|termreport$)/, '#/budget': /^#\/budget\//, '#/settings': /^#\/roster$/,
  '#/story': /^#\/story\//, '#/parent/notices': /^#\/pn\//, '#/parent/term': /^#\/parent\/guide$/,
  '#/ws': /^#\/ws\//, '#/notes': /^#\/notes\//, '#/survey': /^#\/survey\//, '#/notices': /^#\/notice(-edit)?\//,
  '#/kits': /^#\/kit\//, '#/term-end': /^#\/restore$/,
};

let stop = null;   // 이벤트 해제용

export function mountSidebar(ctx) {
  if (stop) return;
  stop = new AbortController();
  const { signal } = stop;
  const nav = document.getElementById('sidebar');
  const toggle = document.getElementById('menu-toggle');
  const backdrop = document.getElementById('sidebar-backdrop');
  const mq = window.matchMedia(NARROW);

  const item = (href, icon, label) =>
    h('a', { class: 'side-link', href, 'data-href': href }, h('span', { class: 'side-icon' }, iconEl(icon, 20)), h('span', {}, label));

  const surveyBadge = h('span', { class: 'side-badge', id: 'survey-badge', hidden: true });
  // 학생: 항목별 탭(알림장·학습지·단원평가·이야기·링크)과 새 소식 N. 이야기·링크는 선생님이 열 때만
  const studentBadges = {};
  const studentLinks = {};
  if (ctx.role === 'student') for (const a of STUDENT_APPS) {
    const link = item(a.hash, a.icon, a.label);
    if (!['links', 'schedule', 'meal'].includes(a.key)) { studentBadges[a.key] = h('span', { class: 'side-badge', hidden: true }, 'N'); link.append(studentBadges[a.key]); }
    studentLinks[a.key] = link;
  }
  const linksLink = studentLinks.links || item('#/links', 'link', '링크');
  const storyLink = studentLinks.story;
  const wsLink = studentLinks.ws;
  // 학부모: 항목별 탭(알림장·공지·평가·안내서·학습지)과 새 소식 N
  const parentBadges = {};
  const parentLinks = ctx.role === 'parent' ? PARENT_APPS.map((a) => {
    const link = item(a.hash, a.icon, a.label);
    parentBadges[a.key] = h('span', { class: 'side-badge', hidden: true }, 'N');
    link.append(parentBadges[a.key]);
    return link;
  }) : [];
  if (ctx.role === 'student') {
    // 학생: 내 화면 + 선생님이 공개한 링크만 (키트·명단·설정·일정 없음)
    nav.replaceChildren(
      item('#/me', 'home', '홈'),
      studentLinks.diary,
      wsLink,
      studentLinks.exam,
      studentLinks.schedule,
      studentLinks.meal,
      item('#/prefs', 'gear', '설정'),
      h('div', { class: 'side-actions' }, themeButton()));
  } else if (ctx.role === 'parent') {
    // 학부모: 자녀 화면, 항목별 탭, 설정
    nav.replaceChildren(
      item('#/parent', 'home', '홈'),
      ...parentLinks,
      item('#/prefs', 'gear', '설정'),
      h('div', { class: 'side-actions' }, themeButton()));
  } else nav.replaceChildren(
    // 교사: 맨 위에 잠금·로그아웃 (위쪽 줄의 로그아웃은 교사에게 숨긴다)
    h('div', { class: 'side-actions' },
      h('button', { type: 'button', class: 'btn small', id: 'side-lock', onclick: () => lockNow('버튼') }, h('span', { class: 'btn-ico' }, iconEl('lock', 18), '잠금')),
      h('button', { type: 'button', class: 'btn small ghost', id: 'side-logout', onclick: () => ctx.signOut?.() }, '로그아웃')),
    h('div', { class: 'side-actions' }, themeButton()),
    item('#/home', 'home', '홈'),
    h('div', { class: 'side-group' }, '매일'),
    item('#/attendance', 'clipboard', '출결'),
    item('#/diary', 'bag', '알림장'),
    item('#/notices', 'notice', '공지사항'),
    item('#/notes', 'note', '누가기록'),
    item('#/schedule', 'calendar', '일정'),
    item('#/meal', 'meal', '급식'),
    item('#/kits', 'toolbox', '키트 모음'),
    linksLink,
    h('div', { class: 'side-group' }, '평가'),
    item('#/ws', 'doc', '학습지'),
    item('#/exam', 'target', '단원평가'),
    item('#/criteria', 'book', '성취기준'),
    h('div', { class: 'side-group' }, '관리'),
    (() => { const a = item('#/survey', 'people', '교우 관계'); a.append(surveyBadge); return a; })(),
    item('#/photos', 'camera', '사진첩'),
    item('#/budget', 'calc', '예산'),
    item('#/setup', 'check', '처음 설정'),
    item('#/settings', 'gear', '설정·백업'),
    item('#/term-end', 'broom', '학기 말 정리'),
    item('#/report', 'mail', '오류·건의 신고'));

  let open = initialOpen(localStorage.getItem(KEY), mq.matches);

  function apply() {
    nav.hidden = false;
    document.body.classList.toggle('side-open', open);
    document.body.classList.toggle('side-narrow', mq.matches);
    backdrop.hidden = !(open && mq.matches);
    toggle.setAttribute('aria-expanded', String(open));
    nav.inert = !open;
  }
  function set(next, remember = true) {
    open = next;
    if (remember && !mq.matches) localStorage.setItem(KEY, open ? '1' : '0');
    apply();
  }
  function highlight() {
    const hash = location.hash || (ctx.role === 'student' ? '#/me' : ctx.role === 'parent' ? '#/parent' : '#/home');
    for (const a of nav.querySelectorAll('.side-link')) {
      const on = a.dataset.href === hash || (ALSO[a.dataset.href]?.test(hash) ?? false);
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }

  toggle.hidden = false;
  toggle.onclick = () => set(!open);
  backdrop.onclick = () => set(false, false);
  nav.addEventListener('click', (e) => { if (e.target.closest('a') && mq.matches) set(false, false); });
  mq.addEventListener('change', () => set(initialOpen(localStorage.getItem(KEY), mq.matches), false), { signal });
  window.addEventListener('hashchange', highlight, { signal });
  if (ctx.role === 'student') {
    // 공개일 때만 메뉴에 나온다(끄면 바로 사라짐)
    signal.addEventListener('abort', watchLinksPublic(ctx, (on) => {
      if (!on) linksLink.remove(); else if (!linksLink.isConnected) { nav.querySelector('a[data-href="#/prefs"]').before(linksLink); highlight(); }
    }));
    import('./studentnews.js').then((m) => {
      if (signal.aborted) return;
      signal.addEventListener('abort', m.onNews((c) => { for (const k in studentBadges) studentBadges[k].hidden = !c[k]; }));
      return m.loadNews(ctx);
    }).catch(() => {});
  }
  if (ctx.role === 'parent') {
    import('./parentnews.js').then((m) => {
      if (signal.aborted) return;
      signal.addEventListener('abort', m.onNews((c) => { for (const k in parentBadges) parentBadges[k].hidden = !c[k]; }));
      return m.loadNews(ctx);
    }).catch(() => {});
  }
  if (ctx.role === 'teacher') { signal.addEventListener('abort', watchBadge(ctx, surveyBadge)); }
  else if (ctx.role === 'student') signal.addEventListener('abort', watchOpenRound(ctx, (r) => { if (!r) storyLink.remove(); else if (!storyLink.isConnected) { wsLink.after(storyLink); highlight(); } }));
  apply();
  highlight();
}

export function unmountSidebar() {
  stop?.abort();
  stop = null;
  document.getElementById('sidebar').hidden = true;
  document.getElementById('menu-toggle').hidden = true;
  document.getElementById('sidebar-backdrop').hidden = true;
  document.body.classList.remove('side-open', 'side-narrow');
}
