// 키트 실행 화면(전체 화면, 닫기). 키트 창 전용 시작 파일(kitentry.js)과 메인 앱(launcher.js)이 함께 쓴다.
// 가볍게 유지: 기능 목록(registry.js)을 불러오지 않는다.
import { iconEl } from './icons.js';
import { h, setTitle } from './ui.js';
import { back } from './router.js';
import { track } from './errors.js';

// 창 이름이 키트마다 정해져 있어서 같은 키트를 다시 누르면 새로 열지 않고 기존 창을 앞으로 가져온다.
export const KIT_WINDOW_PREFIX = 'kitwin-';
export const isKitWindow = () => window.name.startsWith(KIT_WINDOW_PREFIX);

/** 키트 하나를 el 안에 그린다. 정리 함수를 돌려준다. */
export function runKit(kit, el, ctx) {
  const id = kit.id;
  setTitle(kit.name);
  track(`키트 열기 ${id}`);
  document.body.classList.add('kit-mode');

  // 키트 창이면 닫기 = 창 닫기. 같은 탭에서 열렸으면(팝업 차단 등) 이전 화면으로.
  const ownWindow = isKitWindow();
  const close = () => {
    if (ownWindow) { window.close(); return; }
    back();
  };
  const stage = h('div', { class: 'kit-stage' });
  el.append(h('div', { class: 'kit-shell' },
    h('div', { class: 'kit-bar' },
      h('span', { class: 'kit-title' }, iconEl(kit.icon, 24), ' ', kit.name),
      h('button', { type: 'button', class: 'btn ghost', 'aria-label': '닫기', onclick: close }, ownWindow ? '✕ 창 닫기' : '✕ 닫기')),
    stage));

  // 키트 창은 1/4 크기 그대로 둔다. 같은 탭에서 열렸을 때만 전체 화면을 요청한다(거부되면 창을 꽉 채움).
  if (!ownWindow) document.documentElement.requestFullscreen?.().catch(() => {});
  document.body.classList.toggle('kit-window', ownWindow);

  const onKey = (e) => {
    if (e.key === 'Escape' && !document.fullscreenElement) close();
  };
  document.addEventListener('keydown', onKey);

  const data = {
    doc: (...p) => ctx.F.doc(ctx.db, 'kits', id, ...p),
    collection: (...p) => ctx.F.collection(ctx.db, 'kits', id, ...p),
  };
  let unmount = null;
  try {
    unmount = kit.mount(stage, { ...ctx, data });
  } catch (e) { ctx.reportError(e, `키트 ${id}`); }

  return () => {
    try { unmount?.(); } catch (e) { console.error(e); }
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('kit-mode', 'kit-window');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
}
