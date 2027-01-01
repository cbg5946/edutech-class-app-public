// 낮·밤 모드. 선택은 이 기기(localStorage 'theme')에만 저장한다: 'light' | 'dark' | 'auto'(기기 설정을 따름).
// 처음 그리기 전의 적용은 core/themeboot.js가 한다. 여기서는 바꾸기·기기 설정 변화 따라가기·버튼을 맡는다.
import { iconEl } from './icons.js';
import { h } from './ui.js';

export const THEME_CHOICES = [['light', '낮'], ['dark', '밤'], ['auto', '기기 설정']];
const KEY = 'theme';
const COLORS = { light: '#4b5a2c', dark: '#1b1f15' };   // 주소창 색(theme-color)

// ----- 순수 함수 (tests/unit.test.mjs) -----
export const normalizeTheme = (v) => (['light', 'dark', 'auto'].includes(v) ? v : 'light');
export const resolveTheme = (pref, systemDark) => (normalizeTheme(pref) === 'auto' ? (systemDark ? 'dark' : 'light') : normalizeTheme(pref));
/** 사이드바 버튼: 낮 → 밤 → 기기 설정 → 낮 … */
export const nextTheme = (pref) => ({ light: 'dark', dark: 'auto', auto: 'light' })[normalizeTheme(pref)];

// ----- 적용 -----
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
export function getThemePref() {
  try { return normalizeTheme(localStorage.getItem(KEY)); } catch { return 'light'; }
}
function apply() {
  const t = resolveTheme(getThemePref(), !!mq?.matches);
  document.documentElement.setAttribute('data-theme', t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[t]);
  return t;
}
export function setThemePref(pref) {
  try { localStorage.setItem(KEY, normalizeTheme(pref)); } catch { /* 저장 실패해도 이번 화면에는 적용 */ }
  window.dispatchEvent(new CustomEvent('themechange'));
  return apply();
}
if (typeof document !== 'undefined') {
  apply();
  mq?.addEventListener?.('change', apply);
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
}   // 다른 창에서 바꿔도 따라간다

// ----- 화면 -----
/** 사이드바용 버튼(누를 때마다 낮 → 밤 → 기기 설정) */
export function themeButton() {
  const label = () => `화면 모드: ${THEME_CHOICES.find(([v]) => v === getThemePref())[1]}`;
  const ico = h('span', { class: 'btn-ico' });
  const btn = h('button', { type: 'button', class: 'btn small ghost', id: 'side-theme' }, ico);
  const draw = () => {
    const p = getThemePref();
    ico.replaceChildren(iconEl(p === 'dark' ? 'moon' : p === 'auto' ? 'half' : 'sun', 18), THEME_CHOICES.find(([v]) => v === p)[1]);
    btn.setAttribute('aria-label', label());
    btn.title = '누르면 낮 → 밤 → 기기 설정 순으로 바뀝니다';
  };
  btn.addEventListener('click', () => { setThemePref(nextTheme(getThemePref())); });
  window.addEventListener('themechange', draw);
  draw();
  return btn;
}

/** 설정 화면 카드 */
export function themeSettingsCard() {
  const group = h('div', { class: 'row wrap', role: 'radiogroup', 'aria-label': '화면 모드' });
  const draw = () => group.replaceChildren(...THEME_CHOICES.map(([v, t]) =>
    h('button', { type: 'button', class: `seg${getThemePref() === v ? ' on' : ''}`, role: 'radio', 'aria-checked': String(getThemePref() === v), 'data-theme-choice': v, onclick: () => setThemePref(v) }, t)));
  window.addEventListener('themechange', draw);
  draw();
  return h('section', { class: 'card', id: 'theme-settings' }, h('h2', {}, '화면 모드'),
    h('p', { class: 'muted small' }, '낮(밝은 바탕)·밤(어두운 바탕)을 고릅니다. "기기 설정"은 기기의 어두운 모드 설정을 따릅니다. 이 기기에만 저장됩니다.'), group);
}
