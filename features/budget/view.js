// 예산 현황·사용 입력 #/budget (교사 전용). STAGE24.md.
// 항목을 고르면 예산·사용·잔액과 날짜별 내역이 보이고, 앞으로 쓸 금액을 넣으면 입력 전후 잔액을 보여 준다.
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { ask } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';
import { createPager } from '../../core/loadmore.js';
import { track } from '../../core/errors.js';
import { ymd } from '../../core/schedule.js';
import { iconEl } from '../../core/icons.js';
import { loadAll, addUse, updateUse, deleteUse } from './data.js';
import { summarize, balanceOf, itemLabel, parseAmount, checkUse, won, NOTE_MAX } from './model.js';

export function loadCss(tag = 'budget') {
  if (document.querySelector(`link[data-${tag}]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: new URL('./budget.css', import.meta.url).href, [`data-${tag}`]: '' }));
}

export async function budgetPage(el, _p, ctx) {
  setTitle('예산');
  loadCss();
  let st;
  try { st = await loadAll(ctx); } catch (e) { return ctx.reportError(e, '예산 불러오기'); }
  let selected = null; let editing = null;
  const pgItems = createPager(25);   // 항목이 수십 개라 처음엔 일부만. 합계·잔액은 늘 전체 항목 기준
  const pgUses = createPager(10);    // 고른 항목의 입력 내역
  const root = h('div', { class: 'budget' });
  el.replaceChildren(root);

  const reload = async () => { st = await loadAll(ctx); };
  const redraw = (from) => keepView(draw, from);
  const itemsById = () => new Map(st.items.map((i) => [i.id, i]));

  function head() {
    return h('div', { class: 'budget-head' },
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: '#/budget/upload', id: 'bg-upload' }, h('span', { class: 'btn-ico' }, iconEl('upload', 18), '파일 올리기')),
        h('a', { class: 'btn', href: '#/budget/calc', id: 'bg-calc' }, h('span', { class: 'btn-ico' }, iconEl('calc', 18), '수량 계산')),
        ));
  }

  function totalsBar(s) {
    const cell = (label, v, id, cls = '') => h('div', { class: `budget-total ${cls}` }, h('span', { class: 'budget-label' }, label), h('strong', { id }, won(v)));
    return h('div', { class: 'budget-totals', id: 'bg-totals' },
      cell('예산', s.budget, 'bg-t-budget'), cell('사용(파일+입력)', s.fileUsed + s.entered, 'bg-t-used'), cell('잔액', s.balance, 'bg-t-bal', 'main'));
  }

  function listBox(s) {
    const rows = s.rows;
    pgItems.reveal(rows, (r) => r.item.id === selected);   // 고른 항목이 숨어 있지 않게
    return h('div', { class: 'budget-list' },
      h('div', { class: 'table-wrap' }, h('table', { class: 'budget-table' },
        h('thead', {}, h('tr', {}, ['항목', '예산', '사용', '잔액'].map((t, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, t)))),
        h('tbody', {}, pgItems.visible(rows).map((r) => h('tr', { dataset: { id: r.item.id }, class: r.item.id === selected ? 'on' : '' },
          h('td', {}, h('button', { type: 'button', class: 'budget-pick', 'aria-pressed': String(r.item.id === selected), onclick: (e) => { selected = r.item.id; editing = null; redraw(e.currentTarget); } },
            h('span', { class: 'budget-name' }, itemLabel(r.item)), h('span', { class: 'budget-cat muted small' }, r.item.category))),
          h('td', { class: 'num' }, r.budget.toLocaleString('ko-KR')),
          h('td', { class: 'num' }, (r.fileUsed + r.entered).toLocaleString('ko-KR')),
          h('td', { class: 'num bal' }, r.balance.toLocaleString('ko-KR'), r.balance < 0 ? h('span', { class: 'budget-tag over' }, '초과') : null))),
        ))),
      ...kids(pgItems.row(rows.length, (btn) => redraw(btn), { noun: '항목' })));
  }

  function detailBox() {
    const it = st.items.find((i) => i.id === selected);
    if (!it) return h('div', { class: 'budget-detail muted', id: 'bg-detail' }, '왼쪽에서 항목을 고르세요.');
    const mine = st.uses.filter((u) => u.iid === it.id).sort((a, b) => b.date.localeCompare(a.date));
    pgUses.watch(it.id);
    const shownUses = pgUses.visible(mine);
    const b = balanceOf(it, st.uses);
    const pk = createPicker({
      ctx, noun: '내역', ids: () => shownUses.map((u) => u.id), total: () => mine.length,
      message: (ids) => `입력 내역 ${ids.length}건을 지울까요? 지우면 그 금액만큼 잔액이 돌아옵니다.`,
      remove: async (ids) => { for (const id of ids) await deleteUse(ctx, id); await reload(); },
      reload: async () => redraw(),
    });
    const date = h('input', { type: 'date', id: 'bg-date', value: ymd(new Date()), 'aria-label': '날짜' });
    const amount = h('input', { type: 'text', id: 'bg-amount', inputmode: 'numeric', placeholder: '앞으로 쓸 금액', 'aria-label': '금액(원)', autocomplete: 'off' });
    const note = h('input', { type: 'text', id: 'bg-note', maxlength: String(NOTE_MAX), placeholder: '메모(선택)', 'aria-label': '메모' });
    const after = h('p', { class: 'budget-after', id: 'bg-after', 'aria-live': 'polite' });
    const err = h('p', { class: 'budget-err', id: 'bg-err', role: 'alert' });
    const preview = () => {
      const a = parseAmount(amount.value);
      after.textContent = a === null ? '' : `입력 전 잔액 ${won(b.balance)} → 입력 후 ${won(b.balance - a)}`;
      err.textContent = '';
    };
    amount.addEventListener('input', preview);
    async function save(e) {
      e.preventDefault();
      const btn = e.submitter || e.currentTarget.querySelector('button[type=submit]');
      const a = parseAmount(amount.value);
      const bad = checkUse({ date: date.value, amount: a, balance: b.balance });
      if (bad) { err.textContent = bad; amount.focus(); return; }
      btn.disabled = true;
      try { await addUse(ctx, it, { date: date.value, amount: a, note: note.value.trim() }); await reload(); track(`예산 입력 ${it.id}`); ctx.toast('저장했습니다.'); redraw(); }
      catch (x) { ctx.reportError(x, '예산 사용 저장'); btn.disabled = false; }
    }
    return h('div', { class: 'budget-detail', id: 'bg-detail' },
      h('h2', {}, itemLabel(it)),
      h('p', { class: 'muted small' }, it.category),
      it.basis ? h('p', { class: 'budget-basis', id: 'bg-basis' }, it.basis) : null,
      h('dl', { class: 'budget-nums' },
        h('div', {}, h('dt', {}, '예산'), h('dd', {}, won(b.budget))),
        h('div', {}, h('dt', {}, '파일 사용액'), h('dd', {}, won(b.fileUsed))),
        h('div', {}, h('dt', {}, '입력 사용액'), h('dd', {}, won(b.entered))),
        h('div', { class: 'main' }, h('dt', {}, '잔액'), h('dd', { id: 'bg-d-bal' }, won(b.balance), b.balance < 0 ? h('span', { class: 'budget-tag over' }, '예산 초과') : null))),
      h('form', { class: 'budget-form', id: 'bg-form', onsubmit: save },
        h('h3', {}, '사용 입력'),
        h('p', { class: 'muted small' }, '파일에 아직 반영되지 않은, 앞으로 쓸 금액만 넣으세요.'),
        h('div', { class: 'row' }, date, amount, note),
        after, err,
        h('div', { class: 'row' },
          h('button', { type: 'submit', class: 'btn primary', id: 'bg-save' }, '저장'))),
      h('h3', {}, `입력 내역 ${mine.length}건`),
      pk.bar,
      mine.length ? h('ul', { class: 'budget-uses', id: 'bg-uses' }, shownUses.map((u) => (editing === u.id ? editRow(u, b) : useRow(u, pk)))) : h('p', { class: 'muted' }, '아직 입력한 내역이 없습니다.'),
      ...kids(pgUses.row(mine.length, (btn) => redraw(btn), { noun: '건' })));
  }

  function useRow(u, pk) {
    return h('li', { dataset: { id: u.id } },
      pk.box(u.id, `${u.date} 내역`),
      h('span', { class: 'budget-use-date' }, u.date),
      h('strong', { class: 'budget-use-amt' }, won(u.amount)),
      h('span', { class: 'budget-use-note muted' }, u.note || ''),
      u.applied ? h('span', { class: 'budget-tag' }, '파일에 반영됨') : null,
      h('span', { class: 'row budget-use-act' },
        u.applied ? null : h('button', { type: 'button', class: 'btn small', 'aria-label': `${u.date} 내역 수정`, onclick: (e) => { editing = u.id; redraw(e.currentTarget); } }, '수정'),
        h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${u.date} 내역 삭제`, onclick: (e) => removeUse(u, e.currentTarget) }, '삭제')));
  }

  function editRow(u, b) {
    const date = h('input', { type: 'date', value: u.date, 'aria-label': '날짜' });
    const amount = h('input', { type: 'text', inputmode: 'numeric', value: String(u.amount), 'aria-label': '금액(원)' });
    const note = h('input', { type: 'text', maxlength: String(NOTE_MAX), value: u.note || '', 'aria-label': '메모' });
    const err = h('span', { class: 'budget-err', role: 'alert' });
    return h('li', { dataset: { id: u.id }, class: 'editing' },
      h('div', { class: 'row' }, date, amount, note),
      err,
      h('span', { class: 'row' },
        h('button', { type: 'button', class: 'btn small primary', onclick: async (e) => {
          const btn = e.currentTarget;
          const a = parseAmount(amount.value);
          const bad = checkUse({ date: date.value, amount: a, balance: b.balance, exclude: u.amount });
          if (bad) { err.textContent = bad; return; }
          btn.disabled = true;
          try { await updateUse(ctx, u.id, { date: date.value, amount: a, note: note.value.trim() }); await reload(); editing = null; ctx.toast('고쳤습니다.'); redraw(); }
          catch (x) { ctx.reportError(x, '예산 내역 수정'); btn.disabled = false; }
        } }, '저장'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => { editing = null; redraw(e.currentTarget); } }, '취소')));
  }

  async function removeUse(u, btn) {
    if (!(await ask(`${u.date} ${won(u.amount)} 내역을 지울까요? 지우면 그 금액만큼 잔액이 돌아옵니다.`, { ok: '지우기', danger: true }))) return;
    btn.disabled = true;
    try { await deleteUse(ctx, u.id); await reload(); track('예산 내역 삭제'); ctx.toast('지웠습니다.'); redraw(); } catch (x) { ctx.reportError(x, '예산 내역 삭제'); btn.disabled = false; }
  }

  function strayBox() {
    const ids = itemsById();
    const stray = st.uses.filter((u) => !ids.has(u.iid));
    if (!stray.length) return null;
    return h('section', { class: 'budget-stray', id: 'bg-stray' },
      h('h3', {}, `연결 안 된 내역 ${stray.length}건`),
      h('p', { class: 'muted small' }, '새 파일에 없는 항목의 내역입니다. 기록만 남아 있고 어느 잔액에서도 빼지 않습니다.'),
      h('ul', { class: 'budget-uses' }, stray.map((u) => h('li', {}, h('span', { class: 'budget-use-date' }, u.date), h('strong', {}, won(u.amount)), h('span', { class: 'muted' }, u.note || ''),
        h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => removeUse(u, e.currentTarget) }, '삭제')))));
  }

  function draw() {
    if (!st.items.length) {
      root.replaceChildren(head(), h('div', { class: 'budget-empty', id: 'bg-empty' },
        h('p', {}, '아직 예산 파일을 올리지 않았습니다.'),
        h('p', { class: 'muted' }, '예산 엑셀(.xlsx·.xls)을 올리면 항목별 예산·사용액·잔액을 한눈에 볼 수 있습니다.'),
        h('a', { class: 'btn primary', href: '#/budget/upload' }, '예산 파일 올리기')), ...kids(strayBox()));
      return;
    }
    const s = summarize(st.items, st.uses);
    root.replaceChildren(...kids(head(),
      st.meta ? h('p', { class: 'muted small', id: 'bg-meta' }, `${st.meta.year}년 · 올린 파일 ${st.meta.fileName} · 항목 ${st.items.length}개`) : null,
      totalsBar(s),
      h('div', { class: 'budget-grid' }, listBox(s), detailBox()),
      strayBox()));
  }
  draw();
}
