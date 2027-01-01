// 한 화면 안의 탭(공통). 긴 화면을 몇 개 묶음으로 나누고, 고른 탭의 내용만 보여 준다(접고 펴는 토글 대신).
// 모양은 앱의 다른 탭(.seg)처럼 밑줄 칩 줄(DESIGN.md "화면 안 탭"). 마지막에 본 탭은 기기에 기억하고, 다른 화면에서 특정 탭으로 바로 보낼 수도 있다.
import { h, kids } from './ui.js';

const LAST = (key) => `subtab:${key}`;
const HINT = (key) => `subtab-hint:${key}`;

/** 다른 화면의 링크에서 특정 탭을 열게 한다: <a data-subtab="settings:class">. 눌렀을 때 힌트를 남기면 그 화면이 처음 그릴 때 읽는다 */
if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[data-subtab]');
  if (!a) return;
  const [key, id] = a.dataset.subtab.split(':');
  try { sessionStorage.setItem(HINT(key), id); } catch { /* 저장소 없는 창 */ }
});

const read = (store, name) => { try { return store.getItem(name); } catch { return null; } };

/**
 * subTabs([{ id, label, nodes }], { key, label })
 * 탭 줄(role=tablist)과 탭마다 하나씩의 내용 칸(role=tabpanel)을 돌려준다(배열: 화면에 펼쳐서 붙인다).
 * 화면을 다시 그려도 고른 탭이 유지된다(기기에 기억). 같은 화면에 같은 key의 탭 묶음이 여러 개면(안내문 여러 장) uid를 따로 줘서 요소 id가 겹치지 않게 한다.
 */
export function subTabs(items, { key, label = '묶음', uid = key } = {}) {
  const ids = items.map((t) => t.id);
  let hint = read(sessionStorage, HINT(key));
  if (hint) { try { sessionStorage.removeItem(HINT(key)); } catch { /* 무시 */ } }
  let cur = [hint, read(localStorage, LAST(key))].find((x) => x && ids.includes(x)) || ids[0];
  const tabs = items.map((t) => h('button', { type: 'button', role: 'tab', class: 'fold-chip', id: `tab-${uid}-${t.id}`, 'aria-controls': `panel-${uid}-${t.id}`, 'data-tab': t.id,
    onclick: () => select(t.id, true), onkeydown: (e) => {
      const i = ids.indexOf(t.id);
      const to = e.key === 'ArrowRight' ? ids[(i + 1) % ids.length] : e.key === 'ArrowLeft' ? ids[(i + ids.length - 1) % ids.length] : null;
      if (to) { e.preventDefault(); select(to, true); tabs[ids.indexOf(to)].focus(); }
    } }, t.label));
  const bar = h('div', { class: 'fold-nav subtabs', role: 'tablist', 'aria-label': label }, ...tabs);
  const panels = items.map((t) => h('div', { role: 'tabpanel', id: `panel-${uid}-${t.id}`, 'aria-labelledby': `tab-${uid}-${t.id}`, 'data-subtab-panel': t.id, tabindex: '-1' }, ...kids(t.nodes)));
  function select(id, user) {
    cur = id;
    if (user) { try { localStorage.setItem(LAST(key), id); } catch { /* 무시 */ } }
    tabs.forEach((b, i) => { const on = ids[i] === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; panels[i].hidden = !on; });
  }
  select(cur, false);
  return [bar, ...panels];
}

/** 이어 읽는 긴 글의 목차: 누르면 그 항목으로 이동한다(접지 않는다). targets: { title, el } 배열 */
export function jumpNav(targets, { label = '목차' } = {}) {
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  return h('nav', { class: 'fold-nav', 'aria-label': label }, ...targets.map((t) =>
    h('button', { type: 'button', class: 'fold-chip', onclick: () => t.el.scrollIntoView({ block: 'start', behavior: smooth() }) }, t.title)));
}
