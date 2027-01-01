// 접고 펴는 구역(공통). 긴 화면의 항목을 제목 줄로 접어 두고, 누르면 그 자리에서 열린다(아래로 한참 내리지 않아도 됨).
// 브라우저 기본 <details>/<summary>라서 키보드(Enter·Space)와 화면 읽기 프로그램(펼침 상태 알림)이 그대로 된다.
// 화면을 다시 그려도(draw) 사용자가 열고 닫은 상태를 key로 기억한다. 규칙은 DESIGN.md "접는 구역".
import { h, kids } from './ui.js';

// key → 열림 여부. 사용자가 직접 열고 닫은 것만 기기(localStorage)에 기억해서, 다시 들어와도 그대로다.
// 처음 상태는 모두 닫힘(open 옵션을 준 구역만 열림)이고, 기억은 사용자가 건드린 구역에만 생긴다.
const STORE = 'foldOpen';
const load = () => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(STORE) || '{}'))); } catch { return new Map(); } };
const memory = load();
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(memory))); } catch { /* 저장소 없는 창 */ } };

/**
 * fold('제목', [내용…], { key, open, id, meta, card })
 * key: 같은 화면을 다시 그릴 때 열림 상태를 지키는 이름(화면 이름 + 구역). 없으면 기억하지 않는다.
 * open: 처음 열림 여부(기본 닫힘). meta: 제목 옆 작은 글(예: "3명"). card: false면 카드 모양 없이 줄만.
 */
export function fold(title, body, { key = '', open = false, id = '', meta = '', card = true, cls = '' } = {}) {
  const isOpen = key && memory.has(key) ? memory.get(key) : open;
  const d = h('details', { class: `${card ? 'card ' : ''}fold${cls ? ` ${cls}` : ''}`, id: id || null, 'data-fold': key || null, open: !!isOpen },
    h('summary', {}, h('span', { class: 'fold-title' }, title), meta ? h('span', { class: 'fold-meta' }, meta) : null),
    h('div', { class: 'fold-body' }, ...kids(body)));
  if (key) d.addEventListener('toggle', () => { memory.set(key, d.open); save(); });
  return d;
}

/** 이미 만들어진 카드(section.card > h2 + 내용)를 접는 구역으로 바꾼다. 제목은 h2 글, id는 그대로 둔다 */
export function foldCard(section, { key = '', open = false } = {}) {
  const h2 = section.querySelector(':scope > h2');
  const title = h2 ? h2.textContent : '';
  if (h2) h2.remove();
  return fold(title, [...section.childNodes], { key, open, id: section.id });
}

/** 모두 펼치기·모두 접기 버튼 줄. root 안의 접는 구역(바깥 것만)을 한꺼번에 바꾼다 */
export function foldBar(root) {
  const all = (open) => root.querySelectorAll('details.fold').forEach((d) => { if (d.open !== open) d.open = open; });
  return h('div', { class: 'fold-bar row' },
    h('button', { type: 'button', class: 'btn small ghost', onclick: () => all(true) }, '모두 펼치기'),
    h('button', { type: 'button', class: 'btn small ghost', onclick: () => all(false) }, '모두 접기'));
}

/**
 * 목차 칩 줄. 구역 이름이 가로 칩으로 붙고, 누르면 그 구역이 열리며 제목 줄이 화면 위에 맞춰진다.
 * 칩 줄도 위에 고정되어, 열린 구역의 제목 줄(고정)이 그 아래에 붙는다. 칩 줄 높이는 --fold-nav-h 로 CSS에 알린다.
 * folds: fold()가 만든 details 배열. 반환한 줄을 folds보다 먼저 화면에 붙인다.
 */
export function foldNav(folds, { label = '구역 목차' } = {}) {
  const list = folds.filter(Boolean);
  const chips = list.map((d) => h('button', { type: 'button', class: 'fold-chip', 'aria-pressed': String(d.open), onclick: () => {
    d.open = true;
    d.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  } }, d.querySelector('.fold-title')?.textContent || ''));
  // 열려 있는 구역의 칩에 밑줄 표시
  list.forEach((d, i) => {
    const sync = () => { chips[i].classList.toggle('on', d.open); chips[i].setAttribute('aria-pressed', String(d.open)); };
    sync();
    d.addEventListener('toggle', sync);
  });
  const nav = h('nav', { class: 'fold-nav', 'aria-label': label }, ...chips);
  return nav;
}

/** 테스트·화면 이동 때 기억을 비운다 */
export const resetFolds = () => { memory.clear(); save(); };
