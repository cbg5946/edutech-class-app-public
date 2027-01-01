// 선 잇기 답 칸 (학생 풀기·돌려받은 결과). 왼쪽 점 → 오른쪽 점을 차례로 누르거나, 펜·손가락으로 끌어 잇는다.
// 왼쪽 하나에 선 하나. 이어진 왼쪽을 다시 누르면 선을 지운다. 저장 값: ['왼쪽:오른쪽', …] (원래 번호, model.js toPairs)
import { h } from '../../core/ui.js';
import { LEFT_MARKS, RIGHT_MARKS, toPairs, fromPairs } from './model.js';

const SVG = 'http://www.w3.org/2000/svg';

/** 한 왼쪽에 선 하나로 고친 새 짝 목록 */
export function connect(pairs, l, r) {
  return [...(pairs || []).filter((p) => p[0] !== l), [l, r]].sort((a, b) => a[0] - b[0]);
}

export function matchWidget({ q, value, order, readOnly = false, label = '선 잇기', onChange, correct = null }) {
  let pairs = toPairs(value);
  let picked = null;
  const rightOrder = order || q.right.map((_, i) => i);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'match-lines');
  svg.setAttribute('aria-hidden', 'true');
  const lefts = q.left.map((t, i) => h('button', { type: 'button', class: 'match-item left', 'data-left': i, disabled: readOnly, 'aria-label': `${label} 왼쪽 ${LEFT_MARKS[i]} ${t}` },
    h('span', { class: 'mark' }, LEFT_MARKS[i]), h('span', {}, t), h('span', { class: 'dot' })));
  const rights = rightOrder.map((ri) => h('button', { type: 'button', class: 'match-item right', 'data-right': ri, disabled: readOnly, 'aria-label': `${label} 오른쪽 ${RIGHT_MARKS[ri]} ${q.right[ri]}` },
    h('span', { class: 'dot' }), h('span', { class: 'mark' }, RIGHT_MARKS[ri]), h('span', {}, q.right[ri])));
  const box = h('div', { class: `match-box${readOnly ? ' ro' : ''}` },
    h('div', { class: 'match-col' }, lefts), h('div', { class: 'match-col' }, rights));
  box.prepend(svg);
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const wrap = h('div', { class: 'match-wrap' }, box, readOnly ? null : status);

  function drawLines() {
    const b = box.getBoundingClientRect();
    svg.setAttribute('width', String(b.width));
    svg.setAttribute('height', String(b.height));
    svg.replaceChildren();
    const ctr = (el) => { const d = el.querySelector('.dot').getBoundingClientRect(); return [d.left + d.width / 2 - b.left, d.top + d.height / 2 - b.top]; };
    for (const [l, r] of pairs) {
      const L = lefts[l]; const R = rights.find((x) => Number(x.dataset.right) === r);
      if (!L || !R) continue;
      const [x1, y1] = ctr(L); const [x2, y2] = ctr(R);
      const line = document.createElementNS(SVG, 'line');
      Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => line.setAttribute(k, String(v)));
      const ok = correct ? correct.some((p) => p[0] === l && p[1] === r) : null;
      line.setAttribute('class', ok == null ? '' : ok ? 'ok' : 'bad');
      svg.append(line);
    }
  }
  function draw() {
    lefts.forEach((el, i) => {
      el.classList.toggle('picked', picked === i);
      el.classList.toggle('linked', pairs.some((p) => p[0] === i));
      el.setAttribute('aria-pressed', String(picked === i));
    });
    rights.forEach((el) => el.classList.toggle('linked', pairs.some((p) => p[1] === Number(el.dataset.right))));
    status.textContent = picked == null ? '왼쪽을 누르고 오른쪽을 누르세요. 이어진 왼쪽을 다시 누르면 지워집니다.' : `${LEFT_MARKS[picked]}와 이을 오른쪽을 누르세요.`;
    requestAnimationFrame(drawLines);
  }
  const set = (next) => { pairs = next; picked = null; draw(); onChange?.(fromPairs(pairs)); };

  if (!readOnly) {
    lefts.forEach((el, i) => el.addEventListener('click', () => {
      if (picked === i) { picked = null; draw(); return; }
      if (pairs.some((p) => p[0] === i) && picked == null) { set(pairs.filter((p) => p[0] !== i)); return; }
      picked = i; draw();
    }));
    rights.forEach((el) => el.addEventListener('click', () => { if (picked != null) set(connect(pairs, picked, Number(el.dataset.right))); }));
    // 끌어서 잇기: 왼쪽에서 누른 채 오른쪽에서 뗌
    let from = null;
    lefts.forEach((el, i) => el.addEventListener('pointerdown', () => { from = i; }));
    window.addEventListener('pointerup', (e) => {
      if (from == null) return;
      const l = from; from = null;
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-right]');
      if (target && box.contains(target)) set(connect(pairs, l, Number(target.dataset.right)));
    });
  }
  new ResizeObserver(() => drawLines()).observe(box);
  draw();
  return wrap;
}
