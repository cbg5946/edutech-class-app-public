// 글자 크기(5단계). 선택은 이 기기(localStorage 'fontSize')에만 저장한다. 낮·밤 모드(theme.js)와 같은 방식.
// 화면 전체의 기준 글자(html font-size)를 퍼센트로 바꿔서 rem을 쓰는 모든 글자가 함께 커지고 줄어든다.
// 처음 그리기 전의 적용은 core/themeboot.js가 한다(같은 표를 쓴다).
import { h } from './ui.js';

export const FONT_STEPS = [['xs', '작게', 90], ['sm', '조금 작게', 95], ['md', '보통', 100], ['lg', '크게', 115], ['xl', '아주 크게', 130]];
const KEY = 'fontSize';

export const normalizeFont = (v) => (FONT_STEPS.some(([k]) => k === v) ? v : 'md');
export const fontPercent = (v) => FONT_STEPS.find(([k]) => k === normalizeFont(v))[2];

export function getFontPref() {
  try { return normalizeFont(localStorage.getItem(KEY)); } catch { return 'md'; }
}
function apply() {
  document.documentElement.style.fontSize = `${fontPercent(getFontPref())}%`;
}
export function setFontPref(v) {
  try { localStorage.setItem(KEY, normalizeFont(v)); } catch { /* 저장 실패해도 이번 화면에는 적용 */ }
  apply();
  window.dispatchEvent(new CustomEvent('fontchange'));
}
if (typeof document !== 'undefined') {
  apply();
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
}

/** 설정 화면 카드: 줄이기·늘리기 버튼 + 단계 고르기 + 미리보기 글 */
export function fontSettingsCard() {
  const group = h('div', { class: 'row wrap', role: 'radiogroup', 'aria-label': '글자 크기' });
  const draw = () => group.replaceChildren(...FONT_STEPS.map(([v, t]) =>
    h('button', { type: 'button', class: `seg${getFontPref() === v ? ' on' : ''}`, role: 'radio', 'aria-checked': String(getFontPref() === v), 'data-font-choice': v, onclick: () => setFontPref(v) }, t)));
  const step = (d) => { const i = FONT_STEPS.findIndex(([k]) => k === getFontPref()); setFontPref(FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, i + d))][0]); };
  window.addEventListener('fontchange', draw);
  draw();
  return h('section', { class: 'card', id: 'font-settings' }, h('h2', {}, '글자 크기'),
    h('p', { class: 'muted small' }, '화면의 글자를 키우거나 줄입니다. 이 기기에만 저장됩니다.'),
    h('div', { class: 'row wrap' },
      h('button', { type: 'button', class: 'btn', id: 'font-down', 'aria-label': '글자 줄이기', onclick: () => step(-1) }, '가 −'),
      h('button', { type: 'button', class: 'btn', id: 'font-up', 'aria-label': '글자 키우기', onclick: () => step(1) }, '가 +')),
    group,
    h('p', { class: 'font-sample' }, '이 글자 크기로 보입니다. 가나다라마바사 123'));
}
