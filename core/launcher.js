// 키트 모음(앱 아이콘 격자: 자주 쓰는 키트 먼저, 편집에서 추가·위치 변경, 검색은 전체)과 키트 실행 화면(전체 화면, 닫기)
import { iconEl } from './icons.js';
import { h, setTitle } from './ui.js';
import { kits, byId } from './registry.js';
import { loadFavorites, saveFavorites, visible, enableDrag } from './favorites.js';
import { runKit, KIT_WINDOW_PREFIX, isKitWindow } from './kitrun.js';
import { track } from './errors.js';
import { canKeepKits } from './offline.js';

// ----- 키트 창 -----
// 키트를 누르면 화면의 1/4 크기(가로·세로 절반) 새 창으로 연다. 대시보드처럼 여러 키트를 나란히 띄울 수 있다.
// 창 이름이 키트마다 정해져 있어서 같은 키트를 다시 누르면 새로 열지 않고 기존 창을 앞으로 가져온다.

/** 키트 순서에 따라 화면 네 귀퉁이(왼위·오위·왼아래·오아래)에 차례로 배치한다. */
export function kitWindowRect(index, scr) {
  const w = Math.round(scr.availWidth / 2);
  const h = Math.round(scr.availHeight / 2);
  const slot = ((index % 4) + 4) % 4;
  const left = (scr.availLeft || 0) + (slot % 2) * w;
  const top = (scr.availTop || 0) + Math.floor(slot / 2) * h;
  return { left, top, width: w, height: h };
}

export { KIT_WINDOW_PREFIX, isKitWindow };

/** 성공하면 창, 팝업이 막히면 null */
export function openKitWindow(id) {
  const index = kits().findIndex((k) => k.id === id);
  const r = kitWindowRect(index < 0 ? 0 : index, window.screen);
  // 키트 창은 가벼운 전용 시작 파일(k.html)로 연다: 메뉴·다른 기능 코드를 받지 않아 빨리 뜬다.
  const url = `${location.origin}/k.html#/kit/${id}`;
  const features = `popup=yes,width=${r.width},height=${r.height},left=${r.left},top=${r.top}`;
  const w = window.open(url, KIT_WINDOW_PREFIX + id, features);
  if (!w) return null;
  try { w.focus(); } catch { /* 무시 */ }
  track(`키트 창 ${id}`);
  return w;
}

/**
 * 화면 어디서든 #/kit/{id} 링크를 누르면 같은 탭 대신 키트 창으로 연다.
 * Ctrl·Shift·가운데 클릭은 브라우저 기본 동작(새 탭)에 맡긴다. 팝업이 막혔으면 안내하고 같은 탭에서 연다.
 */
export function installKitLinkHandler(toast) {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href^="#/kit/"]');
    if (!a || isKitWindow()) return;
    const id = a.getAttribute('href').slice('#/kit/'.length);
    e.preventDefault();
    if (!openKitWindow(id)) {
      toast('팝업이 차단되어 이 창에서 엽니다. 주소창 오른쪽의 팝업 차단 아이콘에서 이 사이트를 "항상 허용"으로 바꾸면 새 창으로 열립니다.', { type: 'warn', ms: 7000 });
      location.hash = `#/kit/${id}`;
    }
  });
}

export function launcherPage(el, _p, ctx) {
  setTitle('키트 모음');
  let favs = [];       // 저장된 즐겨찾기(자주 쓰는 키트)
  let draft = null;    // 편집 중인 목록, 편집 모드가 아니면 null
  let stopDrag = null;
  const search = h('input', { type: 'search', class: 'search', placeholder: '키트 이름으로 찾기', 'aria-label': '키트 찾기' });
  const grid = h('div', { class: 'app-grid', id: 'kit-grid' });
  const hint = h('p', { class: 'muted small', id: 'kit-hint', hidden: true }, '아이콘을 끌어서 위치를 옮길 수 있습니다(터치는 길게 누른 뒤 끕니다). ✕를 누르면 뺍니다.');
  const pool = h('div', { class: 'kit-pool', id: 'kit-pool', hidden: true });
  const editBtn = h('button', { type: 'button', class: 'btn ghost', id: 'kit-edit', onclick: () => { draft = visible(favs, kits().map((k) => k.id)); track('키트 편집 시작'); draw(); } }, '편집');
  const doneBtn = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: () => finish(true) }, '완료');
  const cancelBtn = h('button', { type: 'button', class: 'btn ghost', hidden: true, onclick: () => finish(false) }, '취소');
  const ids = () => kits().map((k) => k.id);
  const tile = (k, extra) => h(extra ? 'div' : 'a', extra ? { class: 'app', 'data-id': k.id } : { class: 'app', href: `#/kit/${k.id}`, 'data-kit': k.id },
    h('span', { class: 'app-icon' }, iconEl(k.icon, 30)), h('span', { class: 'app-name' }, k.name), extra || null);

  function draw() {
    stopDrag?.();
    stopDrag = null;
    const q = search.value.trim();
    editBtn.hidden = !!draft;
    doneBtn.hidden = cancelBtn.hidden = !draft;
    search.hidden = !!draft;
    pool.hidden = hint.hidden = !draft;
    grid.classList.toggle('editing', !!draft);
    if (draft) {
      grid.replaceChildren(...draft.map((id, i) => {
        const k = byId(id);
        return tile(k, h('div', { class: 'fav-tools' },
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': `${k.name} 빼기`, onclick: () => { draft = draft.filter((x) => x !== id); draw(); } }, '✕'),));
      }));
      if (!draft.length) grid.append(h('p', { class: 'muted' }, '아래에서 ＋로 자주 쓰는 키트를 추가하세요.'));
      stopDrag = enableDrag(grid, (order) => { draft = order; draw(); });
      const rest = kits().filter((k) => !draft.includes(k.id));
      pool.replaceChildren(h('p', { class: 'small' }, '추가할 수 있는 키트'),
        ...(rest.length ? rest.map((k) => h('button', { type: 'button', class: 'btn small', 'data-add': k.id,
          'aria-label': `${k.name} 즐겨찾기에 추가`, onclick: () => { draft = [...draft, k.id]; draw(); } }, `＋ ${k.name}`)) : [h('span', { class: 'muted small' }, '모든 키트가 들어 있습니다.')]));
      return;
    }
    // 보기: 검색하면 전체에서 찾고, 아니면 자주 쓰는 키트(없으면 전체)
    const mine = visible(favs, ids());
    const list = q ? kits().filter((k) => k.name.includes(q)) : (mine.length ? mine.map(byId) : kits());
    grid.replaceChildren(...list.map((k) => tile(k)));
    if (!list.length) grid.append(h('p', { class: 'muted' }, '찾는 키트가 없습니다.'));
    if (!q && !mine.length) grid.append(h('p', { class: 'muted app-note' }, '편집을 눌러 자주 쓰는 키트를 고르세요.'));
  }

  async function finish(save) {
    if (save) {
      try {
        const hidden = favs.filter((id) => !ids().includes(id));   // 지금 없는 키트 ID는 그대로 보관
        favs = await saveFavorites(ctx, [...draft, ...hidden]);
        ctx.toast('자주 쓰는 키트를 저장했습니다.');
        track('즐겨찾기 저장');
      } catch (e) { ctx.reportError(e, '즐겨찾기 저장'); return; }
    }
    draft = null;
    draw();
  }

  search.addEventListener('input', draw);
  el.append(h('section', { class: 'card' },
    h('div', { class: 'section-head' }, h('h2', {}, '키트 모음'), h('div', { class: 'row' }, search, editBtn, cancelBtn, doneBtn)), grid, hint, pool,
    canKeepKits() ? h('p', { class: 'muted small', id: 'kit-offline' }, '인터넷이 끊겨도 타이머·제비뽑기·룰렛·점수판·경품뽑기는 열립니다. 앱을 닫아 둔 때에도 쓰려면 ',
      h('a', { href: '/k.html', target: '_blank' }, '인터넷 없이 쓰는 키트'), ' 화면을 즐겨찾기해 두세요.') : null));
  draw();
  loadFavorites(ctx, (list) => { favs = list; if (!draft) draw(); }).catch((e) => ctx.reportError(e, '즐겨찾기 불러오기'));
  return () => stopDrag?.();
}

export function kitPage(el, { id }, ctx) {
  const kit = byId(id);
  if (!kit || kit.kind !== 'kit') {
    el.append(h('p', { class: 'muted' }, '없는 키트입니다. ', h('a', { href: '#/kits' }, '키트 모음으로')));
    return;
  }
  return runKit(kit, el, ctx);
}
