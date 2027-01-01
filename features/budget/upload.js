// 예산 파일 올리기 #/budget/upload (교사 전용). 올린 내용을 먼저 보여 주고, 교사가 확인한 뒤에만 저장한다. STAGE24.md.
import { h, kids, setTitle } from '../../core/ui.js';
import { ask } from '../../core/ask.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { setDirty } from '../../core/dirty.js';
import { readXlsx } from './xlsx.js';
import { loadAll, saveUpload } from './data.js';
import { parseBudgetSheet, itemLabel, relink, itemId, won } from './model.js';
import { loadCss } from './view.js';

const MAX_BYTES = 5 * 1024 * 1024;

export async function budgetUploadPage(el, _p, ctx) {
  setTitle('예산 파일 올리기');
  loadCss();
  let old;
  try { old = await loadAll(ctx); } catch (e) { return ctx.reportError(e, '예산 불러오기'); }
  let pending = null;   // { fileName, parsed }
  setDirty(() => !!pending?.parsed.ok);

  const input = h('input', { type: 'file', id: 'bg-file', accept: '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel' });
  const out = h('div', { id: 'bg-preview', 'aria-live': 'polite' });
  const root = h('div', { class: 'budget' },
    h('p', { class: 'muted' }, '예산 엑셀(.xlsx, .xls)을 고르면 읽은 내용을 먼저 보여 줍니다. 양식(예산현액 엑셀, 세출예산집행현황목록)은 알아서 구분합니다. 확인하고 "저장"을 눌러야 저장됩니다. 파일은 서버에 올라가지 않고 이 화면에서만 읽습니다.'),
    old.items.length ? h('p', { class: 'budget-warn', id: 'bg-old' }, `이미 올린 예산이 있습니다(${old.meta?.fileName || '파일'}, 항목 ${old.items.length}개). 새 파일을 저장하면 항목이 새 파일로 바뀌고, 입력한 내역은 같은 항목에 다시 이어집니다.`) : null,
    h('div', { class: 'row' }, input), out);
  el.replaceChildren(root);

  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    pending = null; out.replaceChildren();
    if (!f) return;
    if (!/\.xlsx?$/i.test(f.name)) return show(['엑셀(.xlsx, .xls) 파일만 올릴 수 있습니다.']);
    if (f.size > MAX_BYTES) return show(['파일이 너무 큽니다(5MB까지).']);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const sheet = bytes[0] === 0xd0 ? (await import('./xls.js')).readXls(bytes) : await readXlsx(bytes);   // .xls는 복합 문서(D0 CF…), .xlsx는 zip(PK)
      pending = { fileName: f.name, parsed: parseBudgetSheet(sheet.rows) };
    } catch (e) { return show([e.message || '파일을 읽지 못했습니다.']); }
    if (!pending.parsed.ok) return show(pending.parsed.errors);
    preview();
  });

  function show(errors) {
    out.replaceChildren(h('div', { class: 'budget-warn', id: 'bg-errors', role: 'alert' }, h('strong', {}, '저장하지 않았습니다.'), h('ul', {}, errors.slice(0, 10).map((m) => h('li', {}, m))), errors.length > 10 ? h('p', {}, `…외 ${errors.length - 10}건`) : null));
  }

  function preview() {
    const { fileName, parsed } = pending;
    const items = parsed.items.map((i) => ({ ...i, id: itemId(i.order) }));
    const used = items.reduce((s, i) => s + i.fileUsed, 0);
    const year = h('input', { type: 'number', id: 'bg-year', min: '2000', max: '2100', value: String(new Date().getFullYear()), 'aria-label': '회계연도' });
    const open = old.uses.filter((u) => !u.applied).sort((a, b) => a.date.localeCompare(b.date));
    const oldById = new Map(old.items.map((i) => [i.id, i]));
    const { orphans } = relink(open, items);
    const orphanIds = new Set(orphans.map((u) => u.id));
    const checks = new Map(open.map((u) => [u.id, h('input', { type: 'checkbox', id: `bg-app-${u.id}`, 'aria-label': `${u.date} ${won(u.amount)} 새 파일에 이미 반영됨` })]));
    const saveBtn = h('button', { type: 'button', class: 'btn primary', id: 'bg-confirm' }, '저장');
    saveBtn.onclick = async () => {
      const y = Number(year.value);
      if (!Number.isInteger(y) || y < 2000 || y > 2100) return ctx.toast('회계연도를 확인해 주세요.', { type: 'warn' });
      const applied = open.filter((u) => checks.get(u.id).checked).map((u) => u.id);
      const msg = old.items.length ? `새 파일(항목 ${items.length}개)로 바꿔 저장할까요? 옛 항목은 새 파일의 항목으로 바뀝니다.` : `항목 ${items.length}개를 저장할까요?`;
      if (!(await ask(msg, { ok: '저장' }))) return;
      saveBtn.disabled = true;
      try {
        const r = await saveUpload(ctx, { fileName, year: y, parsed, oldItems: old.items, oldUses: old.uses, appliedIds: applied });
        pending = null; track(`예산 파일 저장 ${items.length}개`);
        ctx.toast(r.orphans.length ? `저장했습니다. 연결 안 된 내역 ${r.orphans.length}건이 있습니다.` : '저장했습니다.');
        go('#/budget');
      } catch (e) { ctx.reportError(e, '예산 저장'); saveBtn.disabled = false; }
    };
    out.replaceChildren(...kids(
      h('section', { class: 'budget-ok', id: 'bg-summary' },
        h('h2', {}, `읽은 항목 ${items.length}개`),
        h('div', { class: 'budget-totals' },
          h('div', { class: 'budget-total' }, h('span', { class: 'budget-label' }, '예산'), h('strong', { id: 'bg-p-budget' }, won(parsed.totals.budget))),
          h('div', { class: 'budget-total' }, h('span', { class: 'budget-label' }, '파일 사용액'), h('strong', { id: 'bg-p-used' }, won(used))),
          h('div', { class: 'budget-total main' }, h('span', { class: 'budget-label' }, '잔액'), h('strong', { id: 'bg-p-bal' }, won(parsed.totals.budget - used)))),
        h('label', { class: 'row' }, '회계연도 ', year)),
      h('div', { class: 'table-wrap' }, h('table', { class: 'budget-table', id: 'bg-p-table' },
        h('thead', {}, h('tr', {}, ['항목', '비목', '예산', '파일 사용', '잔액'].map((t, i) => h('th', { scope: 'col', class: i > 1 ? 'num' : '' }, t)))),
        h('tbody', {}, items.map((i) => h('tr', {}, h('td', {}, itemLabel(i)), h('td', { class: 'muted small' }, i.category), h('td', { class: 'num' }, i.amount.toLocaleString('ko-KR')), h('td', { class: 'num' }, i.fileUsed.toLocaleString('ko-KR')), h('td', { class: 'num bal' }, (i.amount - i.fileUsed).toLocaleString('ko-KR'))))))),
      open.length ? h('section', { class: 'budget-carry', id: 'bg-carry' },
        h('h2', {}, `앱에 입력해 둔 내역 ${open.length}건`),
        h('p', { class: 'muted' }, '새 파일에 이미 반영된 것은 체크하세요. 체크한 내역은 기록만 남기고 다시 빼지 않습니다. 체크하지 않은 내역은 계속 잔액에서 뺍니다.'),
        h('ul', { class: 'budget-uses' }, open.map((u) => h('li', {}, h('label', { class: 'row' }, checks.get(u.id), h('span', { class: 'budget-use-date' }, u.date), h('strong', {}, won(u.amount)), h('span', { class: 'muted' }, `${oldById.has(u.iid) ? itemLabel(oldById.get(u.iid)) : '(연결 안 됨)'}${u.note ? ` · ${u.note}` : ''}`)),
          orphanIds.has(u.id) ? h('span', { class: 'budget-tag' }, '새 파일에 없는 항목') : null)))) : null,
      h('div', { class: 'row' }, saveBtn, h('a', { class: 'btn ghost', href: '#/budget' }, '취소'))));
  }
}
