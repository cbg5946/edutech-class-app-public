// 휴대폰 아이콘 열 수(3·4·5열). 선택은 이 기기(localStorage 'iconCols')에만 저장한다. 글자 크기(fontsize.js)와 같은 방식.
// html의 data-icon-cols 값을 바꾸면 styles/design.css가 휴대폰 화면에서 열 수·아이콘 크기·행간격을 함께 바꾼다.
// 처음 그리기 전의 적용은 core/themeboot.js가 한다.
import { h } from './ui.js';

export const ICON_COLS = [3, 4, 5];
const KEY = 'iconCols';

export const normalizeCols = (v) => (ICON_COLS.includes(Number(v)) ? Number(v) : 3);

export function getIconCols() {
  try { return normalizeCols(localStorage.getItem(KEY)); } catch { return 3; }
}
function apply() {
  document.documentElement.setAttribute('data-icon-cols', String(getIconCols()));
}
export function setIconCols(v) {
  try { localStorage.setItem(KEY, String(normalizeCols(v))); } catch { /* 저장 실패해도 이번 화면에는 적용 */ }
  apply();
  window.dispatchEvent(new CustomEvent('iconcolschange'));
}
if (typeof document !== 'undefined') {
  apply();
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
}

/** 설정 화면 카드: 3·4·5열 고르기(휴대폰 화면에서만 적용) */
export function iconColsCard() {
  const group = h('div', { class: 'row wrap', role: 'radiogroup', 'aria-label': '아이콘 열 수' });
  const draw = () => group.replaceChildren(...ICON_COLS.map((n) =>
    h('button', { type: 'button', class: `seg${getIconCols() === n ? ' on' : ''}`, role: 'radio', 'aria-checked': String(getIconCols() === n), 'data-icon-cols-choice': String(n), onclick: () => setIconCols(n) }, `${n}열`)));
  window.addEventListener('iconcolschange', draw);
  draw();
  return h('section', { class: 'card', id: 'icon-cols-settings' }, h('h2', {}, '아이콘 배치(휴대폰)'),
    h('p', { class: 'muted small' }, '휴대폰에서 아이콘을 한 줄에 몇 개씩 놓을지 고릅니다. 열이 많을수록 아이콘이 작아지고 줄 간격도 함께 좁아집니다. 이 기기에만 저장됩니다.'),
    group);
}
