// 성취기준 탭 #/criteria (교사). 앱에는 성취기준 문구가 들어 있지 않다. 교사가 교육부 고시 원문을 붙여넣거나 CSV·교육과정 PDF로 가져온다.
// 코드가 같으면 문구를 바꾼다(덮어쓰기). 학습지 문항의 성취기준(cid)과 같은 목록이다.
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { parseCsv, decodeCsv } from '../../core/roster.js';
import { listCriteria, saveCriterion, saveCriteriaBatch, deleteCriterion, deleteMany, listItems } from './data.js';
import { parseCriteriaText, criteriaFromCsv, planCriteria, showCode, LIMITS, pagesToText, extractCriteria, CRIT_FACETS, critTabs, critFacetValues, filterCriteria, oddCriterion, shortCriterion } from './model.js';
import { readPages, fileKind, MAX_FILE_MB } from '../../core/curriculumread.js';
import { ask } from '../../core/ask.js';
import { syncShared, applyShared, exportShared, readKeep, saveKeep } from './sharedcrit.js';

export async function criteriaPage(el, _p, ctx) {
  setTitle('성취기준');
  let list = [];
  let used = new Map();   // cid → 문항 수
  const picked = new Set();   // 체크한 성취기준 id
  const f = { subject: '', q: '', check: false, sel: Object.fromEntries(Object.keys(CRIT_FACETS).map((k) => [k, new Set()])) };
  const tabs = h('nav', { class: 'row bank-tabs', 'aria-label': '과목', id: 'crit-tabs' });
  const filters = h('div', { class: 'bank-filters', id: 'crit-filters' });
  const listBox = h('div', { id: 'crit-list' });
  const preview = h('div', { id: 'crit-preview' });
  const sharedBox = h('div', { id: 'crit-shared' });
  const subject = h('input', { type: 'text', value: '수학', maxlength: String(LIMITS.subject), 'aria-label': '교과', style: 'width:7rem' });
  const paste = h('textarea', { rows: 6, id: 'crit-paste', placeholder: '[4수01-09] (고시 원문 문구)\n[4수01-10] (고시 원문 문구)', 'aria-label': '성취기준 붙여넣기' });
  const file = h('input', { type: 'file', disabled: true, accept: '.csv,text/csv', 'aria-label': 'CSV 파일', onchange: async (e) => {
    const f = e.currentTarget.files?.[0];
    if (!f) return;
    const rows = parseCsv(decodeCsv(await f.arrayBuffer()));
    showPlan(criteriaFromCsv(rows).map((c) => ({ ...c, subject: c.subject || subject.value.trim() })));
    e.currentTarget.value = '';
  } });

  const pdf = h('input', { type: 'file', disabled: true, accept: '.pdf,.hwp,.hwpx,application/pdf', 'aria-label': '교육과정 파일', onchange: async (e) => {
    const input = e.currentTarget;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (!fileKind(f.name)) return ctx.toast('PDF(또는 한글 hwp·hwpx) 파일만 읽을 수 있습니다.', { type: 'warn' });
    if (f.size > MAX_FILE_MB * 1024 * 1024) return ctx.toast(`${MAX_FILE_MB}MB가 넘는 파일입니다.`, { type: 'warn' });
    preview.replaceChildren(h('p', { class: 'muted', id: 'crit-progress' }, '파일을 읽는 중… (이 브라우저 안에서만 읽고 서버로 보내지 않습니다)'));
    try {
      const pages = await readPages(f, { onProgress: (i, n) => { const p = el.querySelector('#crit-progress'); if (p) p.textContent = `파일을 읽는 중… ${i}/${n}쪽`; } });
      const { items, found } = extractCriteria(pagesToText(pages));
      if (!items.length) { preview.replaceChildren(h('p', { class: 'warn-text' }, found ? '코드는 찾았지만 문구를 읽지 못했습니다.' : '[6국03-02] 같은 코드가 붙은 성취기준을 찾지 못했습니다. 교육과정 문서가 맞는지 확인하세요.')); return; }
      showPlan(items.map((c) => ({ ...c, subject: c.subject || subject.value.trim() })));
    } catch (err) { preview.replaceChildren(); ctx.reportError(err, '교육과정 파일 읽기'); }
  } });

  // ----- 공용 성취기준(운영자가 올린 목록을 자동으로 받음) -----
  let sharedMsg = '';
  let conflicts = [];
  function drawShared() {
    sharedBox.replaceChildren(...kids(
      h('h3', {}, '공용 성취기준'),
      h('p', { class: 'muted small' }, '운영자가 정리한 성취기준이 바뀌면 앱을 열 때 자동으로 받아 옵니다. 내가 고친 문구는 덮어쓰지 않고 아래에서 물어봅니다.'),
      sharedMsg ? h('p', { class: 'small', id: 'crit-shared-msg' }, sharedMsg) : null,
      conflicts.length ? h('div', { id: 'crit-conflicts' },
        h('p', { class: 'warn-text' }, `내가 고친 문구와 공용 문구가 다른 것 ${conflicts.length}개`),
        ...conflicts.map((c) => h('div', { class: 'row', 'data-code': c.code },
          h('div', { class: 'small' }, h('strong', {}, showCode(c.code)), h('div', {}, `내 문구: ${c.mine}`), h('div', {}, `공용 문구: ${c.text}`)),
          h('button', { type: 'button', class: 'btn small', onclick: async (e) => {
            const btn = e.currentTarget; btn.disabled = true;
            try { await applyShared(ctx, [c]); conflicts = conflicts.filter((x) => x !== c); await load(); } catch (err) { ctx.reportError(err, '공용 문구 반영'); btn.disabled = false; }
          } }, '공용 문구로 바꾸기'),
          h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => { const k = readKeep(ctx.user?.uid); k[c.code] = c.text; saveKeep(k, ctx.user?.uid); conflicts = conflicts.filter((x) => x !== c); keepView(drawShared, e.currentTarget); } }, '내 문구 유지')))) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', id: 'crit-shared-check', onclick: (e) => checkShared(e.currentTarget) }, '지금 확인'),
        h('button', { type: 'button', class: 'btn small ghost', id: 'crit-shared-export', title: '운영자용: 내 목록을 공용 파일로 저장합니다', onclick: () => {
          const a = h('a', { href: URL.createObjectURL(new Blob([exportShared(list)], { type: 'application/json' })), download: 'criteria.json' });
          a.click(); URL.revokeObjectURL(a.href);
        } }, '공용 파일로 내보내기(운영자용)'))));
  }
  async function checkShared(btn) {
    if (btn) btn.disabled = true;
    try {
      const r = await syncShared(ctx, { force: true, list });
      if (!r) sharedMsg = '공용 성취기준을 읽지 못했습니다. 인터넷 연결을 확인하세요.';
      else if (!r.total) sharedMsg = '';   // 공용 목록이 아직 비어 있으면 아무 말도 하지 않는다
      else { conflicts = r.conflicts; sharedMsg = `공용 ${r.total}개 확인: 새로 ${r.added}개, 문구 바뀐 것 ${r.updated}개 반영.`; }
      if (r?.added || r?.updated) { list = await listCriteria(ctx); drawAll(); }
    } catch (e) { ctx.reportError(e, '공용 성취기준 확인'); }
    drawShared();
    if (btn) btn.disabled = false;
  }

  async function load() {
    const [cs, items] = await Promise.all([listCriteria(ctx), listItems(ctx)]);
    list = cs;
    for (const id of [...picked]) if (!cs.some((c) => c.id === id)) picked.delete(id);
    el.querySelector('#crit-read').disabled = false;
    file.disabled = false;
    pdf.disabled = false;   // 목록을 읽은 뒤에만(같은 코드 판단)
    used = new Map();
    for (const it of items) used.set(it.cid, (used.get(it.cid) || 0) + 1);
    drawAll();
  }

  function showPlan(incoming) {
    if (!incoming.length) { preview.replaceChildren(h('p', { class: 'warn-text' }, '읽은 성취기준이 없습니다. "[코드] 문구" 형식이나 CSV 머리글(코드, 교과, 성취기준)을 확인하세요.')); return; }
    const plan = planCriteria(incoming, list);
    const todo = plan.filter((p) => p.action !== 'same' && !p.badCode);
    const odd = todo.filter((p) => oddCriterion(p.text));
    // 이상한 문장은 저장 대상에서 빼 두고, 선생님이 확인한 것만 하나씩 켠다. 짧은 문장은 표시만 하고 저장 대상에 둔다
    const on = new Set(todo.filter((p) => !oddCriterion(p.text)));
    const tag = { new: '새로', update: '문구 바꿈', same: '같음' };
    const apply = h('button', { type: 'button', class: 'btn primary', id: 'crit-apply', onclick: async (e) => {
      const btn = e.currentTarget;
      const save = todo.filter((p) => on.has(p));
      btn.disabled = true;
      try {
        await saveCriteriaBatch(ctx, save.map((p) => ({ id: p.id, code: p.code, subject: p.subject, text: p.text, curriculum: '2022' })));
        track(`성취기준 가져오기 ${save.length}`);
        ctx.toast(`${save.length}개를 저장했습니다.${odd.length - save.filter((p) => oddCriterion(p.text)).length ? ` 이상한 문장 ${odd.length - save.filter((p) => oddCriterion(p.text)).length}개는 저장하지 않았습니다.` : ''}`, { ms: 5000 });
        paste.value = '';
        preview.replaceChildren();
        await load();
      } catch (err) { ctx.reportError(err, '성취기준 가져오기'); btn.disabled = false; }
    } });
    const count = () => { apply.textContent = `${on.size}개 저장`; apply.disabled = !on.size; };
    preview.replaceChildren(h('div', { class: 'card inner' },
      h('h3', {}, `미리보기 ${plan.length}개`),
      odd.length ? h('p', { class: 'warn-text', id: 'crit-odd' }, `문장이 이상해 보이는 성취기준이 ${odd.length}개 있습니다. 저장 대상에서 빼 두었습니다. 고시 원문과 맞는지 확인한 것만 체크해서 저장하세요.`) : null,
      h('div', { class: 'table-scroll' }, h('table', { class: 'roster' },
        h('thead', {}, h('tr', {}, h('th', {}, '저장'), h('th', {}, ''), h('th', {}, '코드'), h('th', {}, '교과'), h('th', {}, '문구'))),
        h('tbody', {}, plan.map((p) => h('tr', {},
          h('td', {}, todo.includes(p) ? h('input', { type: 'checkbox', class: 'crit-save', checked: on.has(p), 'aria-label': `저장: ${showCode(p.code)}`, onchange: (e) => { if (e.currentTarget.checked) on.add(p); else on.delete(p); count(); } }) : null),
          h('td', {}, h('span', { class: `badge${p.action === 'update' ? ' warn' : ''}` }, p.badCode ? '코드가 너무 김' : tag[p.action])),
          h('td', {}, showCode(p.code)), h('td', {}, p.subject || ''),
          h('td', {}, p.text, p.long ? h('span', { class: 'warn-text small' }, ` (${LIMITS.critText}자에서 잘림)`) : null,
            p.code && oddCriterion(p.text) ? h('div', { class: 'warn-text small crit-odd' }, '문장을 확인하세요. 다른 칸의 글이 섞였거나 끊긴 것 같습니다.') : null,
            p.code && !oddCriterion(p.text) && shortCriterion(p.text) ? h('div', { class: 'warn-text small crit-short' }, '짧은 문장, 확인') : null)))))),
      h('div', { class: 'row' }, apply,
        h('button', { type: 'button', class: 'btn ghost', onclick: () => preview.replaceChildren() }, '취소'))));
    count();
  }

  function row(c) {
    const n = used.get(c.id) || 0;
    const text = h('textarea', { rows: 2, maxlength: String(LIMITS.critText), 'aria-label': `${showCode(c.code)} 문구` }, c.text);
    return h('tr', { 'data-cid': c.id, class: picked.has(c.id) ? 'picked' : null },
      h('td', {}, h('label', { class: 'pick-box' }, h('input', { type: 'checkbox', class: 'crit-pick', checked: picked.has(c.id), 'aria-label': `고르기: ${showCode(c.code) || c.text.slice(0, 20)}`,
        onchange: (e) => { if (e.currentTarget.checked) picked.add(c.id); else picked.delete(c.id); keepView(draw, e.currentTarget); } }))),
      h('td', {}, showCode(c.code) || h('span', { class: 'muted' }, '(코드 없음)')),
      h('td', {}, c.subject || ''),
      h('td', {}, text, oddCriterion(c.text) ? h('div', { class: 'warn-text small crit-odd' }, '확인 필요: 문장이 이상해 보입니다.') : shortCriterion(c.text) ? h('div', { class: 'warn-text small crit-short' }, '짧은 문장, 확인') : null),
      h('td', { class: 'small muted' }, n ? `문항 ${n}` : ''),
      h('td', {}, h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', onclick: async () => {
          const t = text.value.trim();
          if (!t) return ctx.toast('문구가 비었습니다.', { type: 'warn' });
          const changed = t !== c.text;
          try { await saveCriterion(ctx, c.id, { ...c, text: t, origin: changed ? '' : c.origin }); ctx.toast('저장했습니다.'); c.text = t; if (changed) c.origin = ''; } catch (e) { ctx.reportError(e, '성취기준 저장'); }
        } }, '저장'),
        h('button', { type: 'button', class: 'btn small ghost danger', disabled: n > 0, title: n ? '이 성취기준을 쓰는 문항이 있어 지울 수 없습니다' : null, onclick: async () => {
          if (!(await ask(`${showCode(c.code)}을 지울까요?`, { ok: '지우기', danger: true }))) return;
          try { await deleteCriterion(ctx, c.id); await load(); } catch (e) { ctx.reportError(e, '성취기준 지우기'); }
        } }, '지우기'))));
  }

  const LABEL = { used: (v) => (v === 'yes' ? '문항에 연결됨' : '연결 안 됨') };
  const label = (key, v) => (key === 'used' ? LABEL.used(v) : v || (key === 'band' ? '학년군 모름' : '영역 모름'));
  const inSubject = () => (f.subject ? filterCriteria(list, { subject: f.subject }, used) : list);
  const drawAll = () => { drawTabs(); drawFilters(); draw(); };

  function drawTabs() {
    const tab = (key, text) => h('button', { type: 'button', class: `btn small${f.subject === key ? ' primary' : ''}`, 'aria-pressed': String(f.subject === key), 'data-subject': key,
      onclick: (e) => { f.subject = key; for (const s of Object.values(f.sel)) s.clear(); keepView(drawAll, e.currentTarget); } }, text);
    tabs.replaceChildren(tab('', `전체 ${list.length}`), ...critTabs(list).map((t) => tab(t.key, `${t.key} ${t.n}`)));
  }

  function drawFilters() {
    const base = inSubject();
    const on = Object.values(f.sel).reduce((n, s) => n + s.size, 0);
    filters.replaceChildren(...kids(
      h('div', { class: 'row' },
        h('input', { type: 'search', placeholder: '코드·문구 찾기', 'aria-label': '성취기준 찾기', value: f.q, oninput: (e) => { f.q = e.currentTarget.value.trim(); draw(); } }),
        on ? h('button', { type: 'button', class: 'btn small ghost', id: 'crit-clear', onclick: (e) => { for (const s of Object.values(f.sel)) s.clear(); keepView(() => { drawFilters(); draw(); }, e.currentTarget); } }, `필터 ${on}개 풀기`) : null),
      ...Object.entries(CRIT_FACETS).map(([key, name]) => {
        const vals = critFacetValues(base, key, used);
        if (vals.length < 2 && !f.sel[key].size) return null;
        return h('div', { class: 'facet', 'data-facet': key },
          h('span', { class: 'facet-name small' }, name),
          ...vals.map(({ v, n }) => h('label', { class: `chip${f.sel[key].has(v) ? ' on' : ''}` },
            h('input', { type: 'checkbox', checked: f.sel[key].has(v), 'aria-label': `${name}: ${label(key, v)}`,
              onchange: (e) => { if (e.currentTarget.checked) f.sel[key].add(v); else f.sel[key].delete(v); keepView(() => { drawFilters(); draw(); }, e.currentTarget); } }),
            ` ${label(key, v)} `, h('span', { class: 'muted' }, String(n)))));
      })));
  }

  async function bulkDelete(btn) {
    const ids = [...picked];
    const ok = ids.filter((id) => !used.get(id));
    const keep = ids.length - ok.length;
    if (!ok.length) return ctx.toast('고른 성취기준은 모두 문항에 쓰여 지울 수 없습니다.', { type: 'warn' });
    if (!(await ask(`${ok.length}개를 지울까요? 되돌릴 수 없습니다.${keep ? `\n(문항에 쓰이는 ${keep}개는 지우지 않습니다.)` : ''}`, { ok: '지우기', danger: true }))) return;
    btn.disabled = true;
    try {
      await deleteMany(ctx, 'criteria', ok);
      track(`성취기준 일괄 삭제 ${ok.length}`);
      ctx.toast(`${ok.length}개를 지웠습니다.${keep ? ` 문항에 쓰이는 ${keep}개는 남겼습니다.` : ''}`, { ms: 5000 });
      for (const id of ok) picked.delete(id);
      await load();
    } catch (e) { ctx.reportError(e, '성취기준 일괄 삭제'); btn.disabled = false; }
  }

  function draw() {
    const odds = list.filter((c) => oddCriterion(c.text)).length;
    const shown = filterCriteria(list, f, used).filter((c) => !f.check || oddCriterion(c.text));
    const allOn = shown.length > 0 && shown.every((c) => picked.has(c.id));
    listBox.replaceChildren(...kids(
      h('h3', { id: 'crit-count' }, `${f.subject || '전체'} 성취기준 ${inSubject().length}개${shown.length !== inSubject().length ? ` · 보이는 것 ${shown.length}` : ''}`),
      list.length ? h('div', { class: 'row' }, h('button', { type: 'button', class: `btn small${f.check ? ' primary' : ' ghost'}`, id: 'crit-check', 'aria-pressed': String(f.check), onclick: (e) => { f.check = !f.check; keepView(draw, e.currentTarget); } }, `확인 필요 ${odds}개`), h('span', { class: 'muted small' }, '문장이 끊기거나 섞인 것 같은 성취기준만 봅니다.')) : null,
      list.length ? h('div', { class: 'row bank-bulk', id: 'crit-bulk' },
        h('label', { class: 'small' }, h('input', { type: 'checkbox', id: 'crit-all', checked: allOn, disabled: !shown.length, 'aria-label': '보이는 성취기준 모두 고르기',
          onchange: (e) => { for (const c of shown) { if (e.currentTarget.checked) picked.add(c.id); else picked.delete(c.id); } keepView(draw, e.currentTarget); } }), ' 보이는 것 모두'),
        picked.size ? h('span', { class: 'small', id: 'crit-picked' }, `${picked.size}개 고름`) : null,
        picked.size ? h('button', { type: 'button', class: 'btn small ghost danger', id: 'crit-bulk-delete', onclick: (e) => bulkDelete(e.currentTarget) }, '삭제') : null,
        picked.size ? h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => { picked.clear(); keepView(draw, e.currentTarget); } }, '고르기 취소') : null) : null,
      list.length && !shown.length ? h('p', { class: 'muted' }, '조건에 맞는 성취기준이 없습니다. 필터를 풀어 보세요.') : null,
      shown.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'roster crit-table' },
        h('thead', {}, h('tr', {}, ['', '코드', '교과', '문구', '', ''].map((t) => h('th', {}, t)))),
        h('tbody', {}, shown.map(row)))) : null,
      !list.length ? h('p', { class: 'muted' }, '아직 없습니다. 위에서 고시 원문을 붙여넣거나 CSV를 가져오세요.') : null));
  }

  el.append(
    h('section', { class: 'card' }, h('h2', {}, '성취기준'),
      h('p', { class: 'muted small' }, '성취기준은 학생이 배우고 나서 할 수 있어야 하는 것을 적은 교육과정 문장입니다. 앱에는 그 문구가 들어 있지 않습니다. 교육부 고시 2022 개정 교육과정 원문을 그대로 붙여넣거나 CSV로 가져오세요. 같은 코드가 있으면 문구를 바꿉니다.'),
      h('div', { class: 'row' }, h('label', { class: 'small' }, '교과 '), subject),
      paste,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', id: 'crit-read', disabled: true, onclick: () => showPlan(parseCriteriaText(paste.value).map((c) => ({ ...c, subject: subject.value.trim() }))) }, '붙여넣은 글 읽기'),
        h('label', { class: 'btn ghost' }, 'CSV 가져오기', file),
        h('label', { class: 'btn ghost' }, '교육과정 파일 올리기', pdf)),
      h('p', { class: 'muted small' }, '교육과정 파일(PDF 또는 한글 hwp·hwpx. PDF는 글자가 선택되는 것만)을 올리면 [6국03-02] 같은 코드가 붙은 성취기준을 찾아 미리보기로 보여 줍니다. 미리보기를 확인한 뒤 저장하세요.'),
      h('p', { class: 'muted small' }, 'CSV 머리글: 코드, 교과, 성취기준(문구). 머리글이 없으면 코드·교과·문구 순서로 읽습니다.'),
      preview),
    h('section', { class: 'card' }, sharedBox),
    h('section', { class: 'card' }, tabs, filters, listBox));
  file.style.display = 'none';
  pdf.style.display = 'none';
  drawShared();
  try { await load(); checkShared(); } catch (e) { ctx.reportError(e, '성취기준 불러오기'); }
}
