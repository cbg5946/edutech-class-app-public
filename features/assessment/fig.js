// 단원평가 그림(SVG) 보여 주기. 반드시 <img src="data:…">로만 그린다: 이미지로 그린 SVG는 스크립트·바깥 주소를 쓰지 못한다.
// (저장 전 검사는 model.js checkFigure)
import { h } from '../../core/ui.js';
import { svgDataUrl } from './model.js';

/** f = { svg, alt, caption? } → <figure> (없으면 null) */
export function figEl(f, cls = '') {
  if (!f?.svg) return null;
  return h('figure', { class: `ex-fig ${cls}`.trim() },
    h('img', { src: svgDataUrl(f.svg), alt: f.alt || '그림', loading: 'lazy' }),
    f.caption ? h('figcaption', { class: 'muted small' }, f.caption) : null);
}
