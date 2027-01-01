// 학생 첫 화면 #/me: 날짜·인사 + 앱 아이콘(알림장·학습지·단원평가·우리 반 이야기·링크). 새 소식은 아이콘 오른쪽 위 N. 항목별 화면은 각자 주소.
import { h, kids, setTitle } from './ui.js';
import { iconEl } from './icons.js';
import { mealCard } from './meal.js';
import { watchLinksPublic } from './linkstab.js';
import { watchOpenRound } from '../features/survey/data.js';
import { STUDENT_APPS } from './studentnewsmodel.js';
import { todayCard } from './studenttoday.js';

/** 학생 본인 명단 문서(번호). 규칙상 본인 것만 읽을 수 있다. */
export async function loadMe(ctx) {
  const snap = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'students', ctx.sid));
  const d = snap.data() || {};
  return { number: d.number ?? Number(String(ctx.sid).slice(1)) };
}

export const meLabel = (me) => `${me.number}번`;

export function mePage(el, _p, ctx) {
  setTitle('내 화면');
  const hello = h('h2', {}, '안녕하세요');
  // 학생 태블릿(DESIGN.md 8절): 날짜를 큰 숫자로, 그 아래 앱 아이콘
  const now = new Date();
  const week = ['일', '월', '화', '수', '목', '금', '토'][now.getDay()];
  el.classList.add('me-view');
  const meal = mealCard(ctx);
  const tiles = STUDENT_APPS.map((a) => h('a', { class: 'papp', href: a.hash, 'data-app': a.key, hidden: !!a.hidden },
    h('span', { class: 'papp-icon' }, iconEl(a.icon, 32), h('span', { class: 'papp-badge', hidden: true }, 'N')),
    h('span', { class: 'papp-label' }, a.label)));
  const tile = (k) => tiles[STUDENT_APPS.findIndex((a) => a.key === k)];
  el.append(...kids(
    h('section', { class: 'card me-hero' },
      h('div', { class: 'me-date' }, h('span', { class: 'num me-day' }, String(now.getDate())),
        h('span', { class: 'me-md' }, h('span', { class: 'label' }, `${now.getMonth() + 1}월`), h('span', { class: 'me-week' }, `${week}요일`))),
      h('a', { class: 'btn ghost icon-btn', href: '#/prefs', id: 'me-palette', 'aria-label': '색깔 고르기', title: '색깔 고르기' }, iconEl('palette', 24)),
      h('div', { class: 'me-hello' }, hello, h('p', { class: 'muted small' }, '새 소식이 있으면 아이콘 오른쪽 위에 N이 보입니다. 열어 보면 사라집니다. 공용 컴퓨터를 쓰면 다 쓴 뒤 오른쪽 위 "로그아웃"을 눌러 주세요.'))),
    h('nav', { class: 'papp-grid', id: 'me-apps', 'aria-label': '학생 메뉴' }, tiles),
    todayCard(ctx),
    meal.el));

  loadMe(ctx).then((me) => { hello.textContent = `${meLabel(me)}, 안녕하세요`; })
    .catch((e) => ctx.reportError(e, '내 정보 읽기'));

  // 선생님이 열어 줄 때만 보이는 아이콘(끄면 바로 사라짐)
  const offLinks = watchLinksPublic(ctx, (on) => { tile('links').hidden = !on; });
  const offStory = watchOpenRound(ctx, (r) => { const t = tile('story'); t.hidden = !r; if (r) t.setAttribute('href', `#/story/${r.id}`); });
  let stop = () => {};
  let left = false;
  import('./studentnews.js').then((m) => {
    if (left) return;
    stop = m.onNews((c) => tiles.forEach((t, i) => {
      const a = STUDENT_APPS[i];
      const n = c[a.key] || 0;
      t.querySelector('.papp-badge').hidden = !n;
      t.setAttribute('aria-label', n ? `${a.label}, 새 소식 있음` : a.label);
    }));
    return m.loadNews(ctx, true);
  }).catch((e) => ctx.reportError(e, '새 소식 확인'));
  return () => { left = true; meal.stop(); stop(); offLinks(); offStory(); };
}
