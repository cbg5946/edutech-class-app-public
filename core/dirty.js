// 저장하지 않은 내용 확인. 작성 화면이 addDirty(() => 바뀐 게 있나)를 등록하면, 경로 표시줄을 눌러 나갈 때 묻는다.
// 여러 곳이 등록할 수 있고(하나라도 true면 묻는다), 화면이 바뀌면 router가 clearDirty()로 모두 지운다.
import { ask } from './ask.js';

const checks = new Set();
export const addDirty = (fn) => { checks.add(fn); return () => checks.delete(fn); };
export const setDirty = addDirty;
export const clearDirty = () => checks.clear();
export const isDirty = () => [...checks].some((f) => { try { return !!f(); } catch { return false; } });
/** 나가도 되면 true. 바뀐 게 없으면 묻지 않는다 */
export const confirmLeave = async () => !isDirty() || ask('저장하지 않은 내용이 있습니다. 그래도 나갈까요?', { ok: '나가기', cancel: '계속 쓰기' });

/** 링크를 눌러 나갈 때, 저장하지 않은 내용이 있으면 먼저 묻는다(앱 시작 때 한 번) */
export function installLeaveGuard() {
  document.addEventListener('click', async (e) => {
    // 경로 표시줄·왼쪽 메뉴·위쪽 이름, 그리고 화면 안의 모든 #/ 링크("목록으로" 등). 버리겠다는 뜻의 "취소" 링크는 묻지 않는다
    const a = e.target.closest?.('a[href^="#/"]');
    if (a && (a.textContent.trim() === '취소' || a.dataset.leave === 'ok')) return;
    const href = a?.getAttribute('href') || '';
    if (!href.startsWith('#/') || href === location.hash || !isDirty() || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (await confirmLeave()) { clearDirty(); location.hash = href; }
  }, true);
}
