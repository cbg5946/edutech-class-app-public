// 수량 계산 #/budget/calc, #/budget/calc/{잔액} (교사 전용). 예산 항목과 연결하지 않고 입력한 잔액만으로 계산한다. STAGE24.md.
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { solve } from './calc.js';
import { parseAmount, won } from './model.js';
import { loadCss } from './view.js';

/** 계산을 Web Worker에서 돌린다. 작업자를 못 만들면 그냥 이 화면에서 계산 */
export function runSolve(input) {
  return new Promise((resolve) => {
    let w;
    try { w = new Worker(new URL('./calcworker.js', import.meta.url), { type: 'module' }); } catch { return resolve(solve(input)); }
    const done = (r) => { w.terminate(); resolve(r); };
    w.onmessage = (e) => done(e.data);
    w.onerror = () => done(solve(input));
    w.postMessage(input);
  });
}

export async function budgetCalcPage(el, _params, ctx) {
  setTitle('수량 계산');
  loadCss();
  let balance = '';
  let rows = [{ name: '', price: '', fixed: '' }];
  let result = null; let msg = '';
  const root = h('div', { class: 'budget' });
  el.replaceChildren(root);
  let token = 0;

  const redraw = (from) => keepView(draw, from);

  async function run(btn) {
    const bal = parseAmount(balance);
    const items = []; const names = [];
    for (const r of rows) {
      if (!r.price.trim() && !r.name.trim() && !r.fixed.trim()) continue;
      const price = parseAmount(r.price);
      const fixed = r.fixed.trim() ? parseAmount(r.fixed) : null;
      if (price === null) { msg = '단가는 1원 이상의 숫자로 입력해 주세요.'; result = null; return redraw(btn); }
      if (r.fixed.trim() && fixed === null) { msg = '고정 수량은 1개 이상의 숫자로 입력해 주세요.'; result = null; return redraw(btn); }
      items.push({ price, ...(fixed ? { fixed } : {}) }); names.push(r.name.trim() || `물품 ${items.length}`);
    }
    if (bal === null) { msg = '잔액을 1원 이상의 숫자로 입력해 주세요.'; result = null; return redraw(btn); }
    msg = '계산하는 중…'; result = null; redraw(btn);
    const my = ++token;
    const r = await runSolve({ balance: bal, items });
    if (my !== token) return;
    msg = r.ok ? '' : r.message; result = r.ok ? { ...r, items, names, balance: bal } : null;
    redraw();
  }

  function draw() {
    const bal = h('input', { type: 'text', inputmode: 'numeric', id: 'bc-balance', value: balance, 'aria-label': '잔액(원)', autocomplete: 'off', oninput: (e) => { balance = e.target.value; } });
    root.replaceChildren(...kids(
      h('p', { class: 'muted' }, '잔액을 넘지 않으면서 남는 돈이 가장 적도록 물품별 수량을 정합니다. 물품은 1개 이상 담습니다. 예산 항목과 연결되지 않으니 필요하면 잔액을 직접 옮겨 적으세요.'),
      h('label', { class: 'row' }, h('span', {}, '잔액(원)'), bal),
      h('table', { class: 'budget-table calc-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '물품'), h('th', { scope: 'col' }, '단가(원)'), h('th', { scope: 'col' }, '수량 고정(선택)'), h('th', { scope: 'col' }, ''))),
        h('tbody', {}, rows.map((r, i) => h('tr', {},
          ...[['name', '물품명', 'text'], ['price', '단가', 'numeric'], ['fixed', '고정할 때만', 'numeric']].map(([k, ph, mode]) => h('td', {}, h('input', { type: 'text', inputmode: mode === 'numeric' ? 'numeric' : null, placeholder: ph, value: r[k], 'aria-label': `${i + 1}번째 ${ph}`, class: `bc-${k}`, oninput: (e) => { r[k] = e.target.value; } }))),
          h('td', {}, rows.length > 1 ? h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${i + 1}번째 물품 빼기`, onclick: (e) => { rows.splice(i, 1); redraw(e.currentTarget); } }, '빼기') : null))))),
      h('div', { class: 'row' },
        rows.length < 12 ? h('button', { type: 'button', class: 'btn', id: 'bc-add', onclick: (e) => { rows.push({ name: '', price: '', fixed: '' }); redraw(e.currentTarget); } }, '물품 더하기') : null,
        h('button', { type: 'button', class: 'btn primary', id: 'bc-run', onclick: (e) => run(e.currentTarget) }, '계산')),
      h('p', { class: msg === '계산하는 중…' ? 'muted' : 'budget-err', id: 'bc-msg', role: 'alert' }, msg),
      result ? resultBox() : null));
  }

  function resultBox() {
    const r = result;
    return h('section', { class: 'budget-ok', id: 'bc-result' },
      h('table', { class: 'budget-table' },
        h('thead', {}, h('tr', {}, ['물품', '단가', '수량', '금액'].map((t, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, t)))),
        h('tbody', {}, r.items.map((it, i) => h('tr', {}, h('td', {}, r.names[i], it.fixed ? h('span', { class: 'budget-tag' }, '고정') : null), h('td', { class: 'num' }, it.price.toLocaleString('ko-KR')), h('td', { class: 'num bc-qty' }, `${r.qty[i]}개`), h('td', { class: 'num' }, (it.price * r.qty[i]).toLocaleString('ko-KR')))))),
      h('div', { class: 'budget-totals' },
        h('div', { class: 'budget-total' }, h('span', { class: 'budget-label' }, '쓰는 금액'), h('strong', { id: 'bc-spent' }, won(r.spent))),
        h('div', { class: 'budget-total main' }, h('span', { class: 'budget-label' }, '남는 잔액'), h('strong', { id: 'bc-left' }, won(r.leftover)))));
  }
  draw();
}
