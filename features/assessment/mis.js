// 오개념 사전 #/exam/mis (교사). 오개념마다 ID·성취기준 코드·이름·설명·전형적 오답·보충 지도 방향·근거·검증 상태.
// AI 제안은 "검증 전"으로 시작하고, 교사가 확인하면 "교사 확인"이 된다.
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { listMis, saveMis, deleteMis, deleteMany, listItems } from './data.js';
import { showCode, normCode, LIMITS, MIS_SUBJECTS, MIS_FACETS, misTabs, misFacetValues, filterMis } from './model.js';
import { subnav } from './list.js';
import { ask } from '../../core/ask.js';

const BASIS = { teacher: '교사 입력', ai: 'AI 제안' };

export async function misPage(el, _p, ctx) {
  setTitle('오개념 사전');
  let list = [];
  let used = new Map();
  const picked = new Set();   // 체크한 오개념 id
  const f = { subject: '', q: '', sel: Object.fromEntries(Object.keys(MIS_FACETS).map((k) => [k, new Set()])) };
  const tabs = h('nav', { class: 'row bank-tabs', 'aria-label': '과목', id: 'mis-tabs' });
  const filters = h('div', { class: 'bank-filters', id: 'mis-filters' });
  const box = h('div', { id: 'mis-list' });
  const formBox = h('div', { id: 'mis-form' });

  async function load() {
    const [ms, items] = await Promise.all([listMis(ctx), listItems(ctx)]);
    list = ms;
    for (const id of [...picked]) if (!ms.some((m) => m.id === id)) picked.delete(id);
    used = new Map();
    for (const it of items) for (const c of it.choices || []) if (c.mid) used.set(c.mid, (used.get(c.mid) || 0) + 1);
    drawAll();
  }

  function form(m = null) {
    const v = m || { code: '', ccode: '', subject: '수학', unit: '', lesson: '', name: '', desc: '', typical: '', remedy: '', basis: 'teacher', verified: true };
    const f = {};
    const field = (k, label, max, area = false) => {
      f[k] = h(area ? 'textarea' : 'input', { ...(area ? { rows: 2 } : { type: 'text' }), maxlength: String(max), 'aria-label': label, value: area ? null : v[k] || '' }, area ? v[k] || '' : null);
      return h('label', { class: 'block small' }, label, f[k]);
    };
    formBox.replaceChildren(h('div', { class: 'card inner' },
      h('h3', {}, m ? `${m.code} 고치기` : '새 오개념'),
      h('div', { class: 'grid-2' },
        field('code', 'ID (예: F14)', LIMITS.misCode), field('ccode', '성취기준 코드 (예: 4수01-10)', LIMITS.critCode),
        (f.subject = h('select', { 'aria-label': '교과' }, MIS_SUBJECTS.map((s) => h('option', { value: s, selected: (v.subject || '수학') === s }, s)),
          v.subject && !MIS_SUBJECTS.includes(v.subject) ? h('option', { value: v.subject, selected: true }, v.subject) : null), h('label', { class: 'block small' }, '교과', f.subject)),
        field('unit', '학년·영역 (선택, 예: 3학년 수와 연산)', LIMITS.unit)),
      field('lesson', '단원·차시 (선택, 예: 3-1 4.곱셈 · (몇십몇)×(몇)을 구해 볼까요(2))', LIMITS.misLesson),
      field('name', '오개념 이름', LIMITS.misName),
      field('desc', '설명(선택)', LIMITS.misDesc, true),
      field('typical', '전형적 오답', LIMITS.misTypical, true),
      field('remedy', '보충 지도 방향', LIMITS.misRemedy, true),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', id: 'mis-save', onclick: async (e) => {
          const data = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value.trim()]));
          data.ccode = normCode(data.ccode);
          if (!data.code || !data.name) return ctx.toast('ID와 이름을 적어 주세요.', { type: 'warn' });
          if (list.some((x) => x.code === data.code && x.id !== m?.id)) return ctx.toast('같은 ID가 이미 있습니다.', { type: 'warn' });
          e.currentTarget.disabled = true;
          try {
            // 교사가 직접 만들면 교사 입력·교사 확인. 고치는 경우 근거와 확인 상태는 그대로 둔다.
            await saveMis(ctx, m?.id || null, { ...v, ...data, basis: m ? v.basis : 'teacher', verified: m ? v.verified : true });
            track(m ? '오개념 고치기' : '오개념 추가');
            formBox.replaceChildren();
            await load();
          } catch (err) { ctx.reportError(err, '오개념 저장'); e.currentTarget.disabled = false; }
        } }, '저장'),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => formBox.replaceChildren() }, '취소'))));
    formBox.scrollIntoView({ block: 'nearest' });
  }

  async function verify(m, on) {
    try { await saveMis(ctx, m.id, { ...m, verified: on }); m.verified = on; keepView(drawAll); } catch (e) { ctx.reportError(e, '오개념 확인'); }
  }

  const LABEL = {
    grade: (v) => (v ? `${v}학년` : '학년 없음'), area: (v) => v || '영역 없음',
    unit: (v) => v || '단원 없음', cc: (v) => (v === 'yes' ? '성취기준 있음' : '성취기준 없음'), status: (v) => (v === 'verified' ? '교사 확인' : '검증 전'),
    basis: (v) => (v === 'teacher' ? '교사 입력' : 'AI 제안'), used: (v) => (v === 'yes' ? '문항에 연결됨' : '연결 안 됨'),
  };
  const inSubject = () => (f.subject ? filterMis(list, { subject: f.subject }, used) : list);
  async function bulkDelete(btn) {
    const ids = [...picked];
    const ok = ids.filter((id) => !used.has(id));
    const keep = ids.length - ok.length;
    if (!ok.length) return ctx.toast('고른 오개념은 모두 문항 선택지에 쓰여 지울 수 없습니다.', { type: 'warn' });
    if (!(await ask(`${ok.length}개를 지울까요? 되돌릴 수 없습니다.${keep ? `\n(문항에 연결된 ${keep}개는 지우지 않습니다.)` : ''}`, { ok: '지우기', danger: true }))) return;
    btn.disabled = true;
    try {
      await deleteMany(ctx, 'misconceptions', ok);
      track(`오개념 일괄 삭제 ${ok.length}`);
      ctx.toast(`${ok.length}개를 지웠습니다.${keep ? ` 문항에 연결된 ${keep}개는 남겼습니다.` : ''}`, { ms: 5000 });
      for (const id of ok) picked.delete(id);
      await load();
    } catch (e) { ctx.reportError(e, '오개념 일괄 삭제'); btn.disabled = false; }
  }
  async function bulkVerify(btn, on) {
    const ms = list.filter((m) => picked.has(m.id) && !!m.verified !== on);
    if (!ms.length) return ctx.toast(on ? '이미 모두 교사 확인입니다.' : '이미 모두 검증 전입니다.', { type: 'warn' });
    btn.disabled = true;
    try {
      for (const m of ms) { await saveMis(ctx, m.id, { ...m, verified: on }); m.verified = on; }
      ctx.toast(`${ms.length}개를 ${on ? '교사 확인' : '검증 전'}으로 바꿨습니다.`);
      keepView(drawAll, btn);
    } catch (e) { ctx.reportError(e, '오개념 확인'); btn.disabled = false; }
  }
  const drawAll = () => { drawTabs(); drawFilters(); draw(); };

  function drawTabs() {
    const tab = (key, text) => h('button', { type: 'button', class: `btn small${f.subject === key ? ' primary' : ''}`, 'aria-pressed': String(f.subject === key), 'data-subject': key,
      onclick: (e) => { f.subject = key; for (const s of Object.values(f.sel)) s.clear(); keepView(drawAll, e.currentTarget); } }, text);
    tabs.replaceChildren(tab('', `전체 ${list.length}`), ...misTabs(list).map((t) => tab(t.key, `${t.key} ${t.n}`)));
  }

  function drawFilters() {
    const base = inSubject();
    const on = Object.values(f.sel).reduce((n, s) => n + s.size, 0);
    filters.replaceChildren(...kids(
      h('div', { class: 'row' },
        h('input', { type: 'search', placeholder: 'ID·이름·오답·지도 방향 찾기', 'aria-label': '오개념 찾기', value: f.q, oninput: (e) => { f.q = e.currentTarget.value.trim(); draw(); } }),
        on ? h('button', { type: 'button', class: 'btn small ghost', id: 'mis-clear', onclick: (e) => { for (const s of Object.values(f.sel)) s.clear(); keepView(() => { drawFilters(); draw(); }, e.currentTarget); } }, `필터 ${on}개 풀기`) : null),
      ...Object.entries(MIS_FACETS).map(([key, name]) => {
        const vals = misFacetValues(base, key, used);
        if (vals.length < 2 && !f.sel[key].size) return null;   // 고를 것이 하나뿐인 기준은 숨김
        return h('div', { class: 'facet', 'data-facet': key },
          h('span', { class: 'facet-name small' }, name),
          ...vals.map(({ v, n }) => h('label', { class: `chip${f.sel[key].has(v) ? ' on' : ''}` },
            h('input', { type: 'checkbox', checked: f.sel[key].has(v), 'aria-label': `${name}: ${LABEL[key](v)}`,
              onchange: (e) => { if (e.currentTarget.checked) f.sel[key].add(v); else f.sel[key].delete(v); keepView(() => { drawFilters(); draw(); }, e.currentTarget); } }),
            ` ${LABEL[key](v)} `, h('span', { class: 'muted' }, String(n)))));
      })));
  }

  function draw() {
    const shown = filterMis(list, f, used);
    const groups = new Map();
    const gkey = (m) => (normCode(m.ccode) ? showCode(m.ccode) : String(m.unit || '').trim() || '(분류 없음)');
    for (const m of shown) { const k = gkey(m); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
    const order = [...groups].sort((x, y) => x[0].localeCompare(y[0], 'ko', { numeric: true }));
    const unverified = list.filter((m) => !m.verified).length;
    const allOn = shown.length > 0 && shown.every((m) => picked.has(m.id));
    box.replaceChildren(...kids(
      h('div', { class: 'row bank-bulk', id: 'mis-bulk' },
        h('label', { class: 'small' }, h('input', { type: 'checkbox', id: 'mis-all', checked: allOn, disabled: !shown.length, 'aria-label': '보이는 오개념 모두 고르기',
          onchange: (e) => { for (const m of shown) { if (e.currentTarget.checked) picked.add(m.id); else picked.delete(m.id); } keepView(draw, e.currentTarget); } }), ' 보이는 것 모두'),
        picked.size ? h('span', { class: 'small', id: 'mis-picked' }, `${picked.size}개 고름`) : null,
        picked.size ? h('button', { type: 'button', class: 'btn small', id: 'mis-bulk-verify', onclick: (e) => bulkVerify(e.currentTarget, true) }, '교사 확인') : null,
        picked.size ? h('button', { type: 'button', class: 'btn small ghost danger', id: 'mis-bulk-delete', onclick: (e) => bulkDelete(e.currentTarget) }, '삭제') : null,
        picked.size ? h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => { picked.clear(); keepView(draw, e.currentTarget); } }, '고르기 취소') : null),
      h('p', { class: 'muted small', id: 'mis-count' }, `${f.subject || '전체'} ${inSubject().length}개${unverified ? ` · 검증 전 ${unverified}개(전체)` : ''}${shown.length !== inSubject().length ? ` · 보이는 것 ${shown.length}` : ''}`),
      list.length && !shown.length ? h('p', { class: 'muted' }, '조건에 맞는 오개념이 없습니다. 필터를 풀어 보세요.') : null,
      !list.length ? h('p', { class: 'muted' }, '아직 없습니다. "＋ 새 오개념"으로 추가하거나, "사전 파일 가져오기"로 파일을 올리세요.') : null,
      ...order.map(([code, ms]) => h('div', { class: 'mis-group' },
        h('h3', {}, code),
        h('div', { class: 'table-scroll' }, h('table', { class: 'roster mis-table' },
          h('thead', {}, h('tr', {}, ['', 'ID', '오개념', '전형적 오답', '보충 지도 방향', '근거', '상태', ''].map((t) => h('th', {}, t)))),
          h('tbody', {}, ms.map((m) => h('tr', { 'data-mid': m.id, class: picked.has(m.id) ? 'picked' : null },
            h('td', {}, h('label', { class: 'pick-box' }, h('input', { type: 'checkbox', class: 'mis-pick', checked: picked.has(m.id), 'aria-label': `고르기: ${m.code} ${m.name}`,
              onchange: (e) => { if (e.currentTarget.checked) picked.add(m.id); else picked.delete(m.id); keepView(draw, e.currentTarget); } }))),
            h('td', {}, h('b', {}, m.code)),
            h('td', {}, m.name, m.lesson ? h('div', { class: 'small mis-lesson' }, `단원 ${m.lesson}`) : null, m.desc ? h('div', { class: 'muted small' }, m.desc) : null),
            h('td', { class: 'small' }, m.typical),
            h('td', { class: 'small' }, m.remedy),
            h('td', { class: 'small' }, BASIS[m.basis] || m.basis),
            h('td', {}, m.verified
              ? h('button', { type: 'button', class: 'btn small ghost', title: '검증 전으로 되돌리기', onclick: () => verify(m, false) }, '교사 확인')
              : h('button', { type: 'button', class: 'btn small', onclick: () => verify(m, true) }, '검증 전 → 확인')),
            h('td', {}, h('div', { class: 'row' },
              h('button', { type: 'button', class: 'btn small', onclick: () => form(m) }, '고치기'),
              h('button', { type: 'button', class: 'btn small ghost danger', disabled: used.has(m.id), title: used.has(m.id) ? '이 오개념을 쓰는 선택지가 있어 지울 수 없습니다' : null, onclick: async () => {
                if (!(await ask(`${m.code} ${m.name}을 지울까요?`, { ok: '지우기', danger: true }))) return;
                try { await deleteMis(ctx, m.id); await load(); } catch (e) { ctx.reportError(e, '오개념 지우기'); }
              } }, '지우기'))))))))))));
  }

  el.append(subnav('mis'),
    h('section', { class: 'card' }, h('h2', {}, '오개념 사전'),
      h('p', { class: 'muted small' }, '오개념은 학생이 자주 하는 잘못된 생각입니다(예: 분모가 크면 분수도 크다). 오답 선택지에 연결해 두면 어떤 생각 때문에 틀렸는지 결과에 나옵니다. AI가 제안한 항목은 "검증 전"으로 들어옵니다. 확인한 항목은 "교사 확인"으로 바꾸세요.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', id: 'mis-new', onclick: () => form() }, '＋ 새 오개념'),
        h('a', { class: 'btn', id: 'mis-import', href: '#/exam/import' }, '사전 파일 가져오기')),
      formBox, tabs, filters, box));
  try { await load(); } catch (e) { ctx.reportError(e, '오개념 사전 불러오기'); }
}
