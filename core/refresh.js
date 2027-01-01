// 학생·학부모가 켜 둔 화면을 다시 볼 때 새 소식을 읽는다. 실시간 구독(onSnapshot)이 아니라 "돌아왔을 때 한 번"이라 읽기 횟수가 거의 늘지 않는다.
// 언제: 다른 탭·앱에서 돌아왔을 때, 인터넷이 다시 연결됐을 때, 오래 켜 둔 화면을 다시 눌렀을 때.
// 메인(아이콘의 N)은 N만 바꾸고, 목록 화면은 새 소식이 있을 때만 다시 그린다. 글을 쓰는 화면(문제 풀기·공지 답)은 다시 그리지 않는다.
import { render } from './router.js';
import { isDirty } from './dirty.js';

export const MIN_GAP = 2 * 60e3;   // 자주 오가도 2분에 한 번만 읽는다
export const IDLE_GAP = 5 * 60e3;  // 켜 둔 채 누르기만 할 때는 5분

/** 지금 새로 읽을까? why: 'back'(돌아옴·다시 연결) | 'touch'(누름) */
export function shouldRefresh({ role, online = true, visible = true, since, why }) {
  if (role !== 'student' && role !== 'parent') return false;
  if (!online || !visible) return false;
  return since >= (why === 'touch' ? IDLE_GAP : MIN_GAP);
}
/** 새 소식이 오면 다시 그려도 되는 화면인가(입력 칸이 없는 목록 화면만) */
export const canRedraw = (role, hash) => (role === 'student' ? /^#\/(diary|ws|exam)$/ : role === 'parent' ? /^#\/parent\/(diary|notices|reports|term|guide|ws)$/ : /^$a/).test(hash);

export function installRefresh(getCtx) {
  let last = Date.now();
  let busy = false;
  const check = async (why) => {
    const ctx = getCtx();
    if (busy || !shouldRefresh({ role: ctx.role, online: navigator.onLine, visible: !document.hidden, since: Date.now() - last, why })) return;
    busy = true;
    last = Date.now();
    try {
      const news = await (ctx.role === 'student' ? import('./studentnews.js') : import('./parentnews.js'));
      const before = news.snapshot();
      await news.loadNews(ctx, true);
      if (news.snapshot() === before || getCtx().user !== ctx.user) return;
      if (canRedraw(ctx.role, location.hash) && !isDirty() && !document.querySelector('dialog[open]')) render();
    } catch (e) { console.error(e); } finally { busy = false; }   // 못 읽으면 보던 화면을 그대로 둔다
  };
  document.addEventListener('visibilitychange', () => check('back'));
  window.addEventListener('focus', () => check('back'));
  window.addEventListener('online', () => check('back'));
  window.addEventListener('pointerdown', () => check('touch'), { passive: true, capture: true });
}
