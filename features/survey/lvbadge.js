// 신호 단계 배지: 세 단계 모두 같은 삼각형. 닫힘 ▲, 열림 ▼ (열림·닫힘은 버튼의 aria-expanded로도 전달)
import { h } from '../../core/ui.js';

export const LEVEL_NAME = { red: '바로 확인', orange: '관심 필요', yellow: '계속 지켜보기' };

export const levelBadge = (level, open) => h('span', { class: 'badge' },
  h('span', { class: 'lv-caret', 'aria-hidden': 'true' }, open ? '▼' : '▲'), ' ', LEVEL_NAME[level]);
