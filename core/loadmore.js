// 긴 목록을 처음에는 일부만 보여 주고 "더 보기"로 늘리는 공통 부품.
// 보이는 것만 그리고, 합계·검색·인쇄·내려받기는 항상 전체 목록(items)으로 계산한다. 그리는 쪽이 pager.visible(items)만 쓰면 된다.
// 쓰는 법: const pg = createPager(20); 그릴 때 pg.watch(검색·필터 글자) → pg.visible(목록) → 목록 끝에 pg.row(전체 개수, 다시 그리기 함수)
import { h } from './ui.js';

/** 테스트용 순수 함수: 처음 step개, 더 보기 한 번에 step개씩 늘어나는 보이는 개수 */
export function nextLimit(limit, step, total) { return Math.min(total, limit + step); }

export function createPager(step = 20) {
  let limit = step;
  let sig = null;
  return {
    get limit() { return limit; },
    /** 검색·필터가 바뀌면 처음 개수로 되돌린다. 같은 글자면 그대로 */
    watch(next) { const s = String(next ?? ''); if (sig !== null && s !== sig) limit = step; sig = s; },
    visible: (items) => items.slice(0, limit),
    /** 어떤 항목이 보이는 범위 안에 들도록 늘린다(새로 만든 항목으로 이동할 때) */
    reveal(items, pred) { const i = items.findIndex(pred); if (i >= limit) limit = i + 1; },
    all() { limit = Infinity; },
    /** "더 보기" 줄. 다 보이면 null. redraw(눌린 버튼)는 같은 화면을 다시 그리는 함수(keepView 권장) */
    row(total, redraw, { noun = '개' } = {}) {
      if (total <= limit) return null;
      const left = total - limit;
      return h('div', { class: 'row more-row', 'data-more-row': '' },
        h('button', { type: 'button', class: 'btn', 'data-more': '', onclick: (e) => { limit += step; redraw(e.currentTarget); } }, `더 보기 (남은 ${left}${noun})`),
        left > step ? h('button', { type: 'button', class: 'btn ghost', 'data-more-all': '', onclick: (e) => { limit = Infinity; redraw(e.currentTarget); } }, `모두 보기 (${total}${noun})`) : null);
    },
  };
}
