// 문항 은행 #/exam/bank (목록·찾기) + 문항 편집 #/exam/item/{id|new} (교사).
// 문항 = 메타데이터(성취기준·인지 수준·난이도·읽기 부담·배점·용도) + 선택지 루브릭(판정·점수·오개념·학생용 피드백·교사용 메모).
// "검수 완료"로 승인한 문항만 시험에 넣을 수 있다. 승인한 문항을 고치면 버전이 올라가고 다시 초안이 된다(이미 낸 시험은 사본이라 바뀌지 않음).
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { mathText } from '../../core/mathtext.js';
import { track } from '../../core/errors.js';
import { listItems, getItem, saveItem, addItems, addStarterMis, patchItem, deleteItem, listCriteria, listMis, listExamsTeacher, bulkItems } from './data.js';
import { newItem, newChoice, checkItem, similarItems, defaultScore, showCode, normCode, VERDICTS, COG, DIFF, READ, USE, STATUS, SOURCE, LIMITS, CHOICE_MARKS, FIG, cleanSvg, checkFigure, BANK_FACETS, subjectTabs, facetValues, filterBank, deletePlan, approvePlan } from './model.js';
import { STARTER_CODES, STARTER_MIS, starterItems } from './starter.js';
import { subnav } from './list.js';
import { figEl } from './fig.js';
import { ask } from '../../core/ask.js';
import { revisePanel, restoreButton } from './revise.js';
import { fold, foldNav } from '../../core/fold.js';
import { setDirty } from '../../core/dirty.js';
import { createPager } from '../../core/loadmore.js';

/**
 * 그림(SVG) 고치기 칸: 미리보기 + SVG 글 + 대체 글 + 빼기. get/set으로 문항 안의 그림 자리를 바꾼다.
 * 미리보기는 검사를 통과한 그림만 그린다.
 */
function figField(label, get, set, onChange, { caption = true } = {}) {
  const box = h('details', { class: 'fig-edit small' });
  const draw = () => {
    const f = get();
    const errs = f ? checkFigure(f, { caption }) : [];
    const upd = (k, v) => { set({ ...(get() || { svg: '', alt: '' }), [k]: v }); onChange(); };
    box.replaceChildren(...kids(
      h('summary', {}, `${label}${f ? ` (그림 있음${errs.length ? ', 고칠 것 있음' : ''})` : ' (없음)'}`),
      f && !errs.length ? figEl(f) : null,
      h('label', { class: 'block' }, `SVG 코드 (${FIG.svg}자까지, 스크립트·바깥 링크 불가)`,
        h('textarea', { rows: 3, 'aria-label': `${label} SVG`, onchange: (e) => { const v = cleanSvg(e.currentTarget.value); if (!v) { set(null); onChange(); } else upd('svg', v); draw(); } }, f?.svg || '')),
      f ? h('label', { class: 'block' }, '대체 글 (그림을 말로 설명, 필수)', h('input', { type: 'text', value: f.alt || '', maxlength: String(FIG.alt), 'aria-label': `${label} 대체 글`, onchange: (e) => { upd('alt', e.currentTarget.value.trim()); draw(); } })) : null,
      f && caption ? h('label', { class: 'block' }, '그림 아래 설명 (선택)', h('input', { type: 'text', value: f.caption || '', maxlength: String(FIG.caption), 'aria-label': `${label} 설명`, onchange: (e) => { upd('caption', e.currentTarget.value.trim()); draw(); } })) : null,
      f ? h('button', { type: 'button', class: 'btn small ghost danger', onclick: () => { set(null); onChange(); draw(); } }, '그림 빼기') : null));
  };
  draw();
  return box;
}
const setOrDel = (obj, k) => (v) => { if (v) obj[k] = v; else delete obj[k]; };

const opts = (map, cur) => Object.entries(map).map(([k, v]) => h('option', { value: k, selected: k === cur }, v));

export async function bankPage(el, _p, ctx) {
  setTitle('문항 은행');
  let items = [];
  let criteria = [];
  let mis = [];
  let exams = [];
  // 과목 탭 + 여러 값 필터(같은 기준 안은 "또는", 기준끼리는 "그리고"). 화면을 다시 그려도 유지
  const f = { subject: '', q: '', sel: Object.fromEntries(Object.keys(BANK_FACETS).map((k) => [k, new Set()])) };
  const picked = new Set();   // 체크한 문항
  const tabs = h('nav', { class: 'row bank-tabs', 'aria-label': '과목' });
  const box = h('div', { id: 'bank-list' });
  const filters = h('div', { class: 'bank-filters', id: 'bank-filters' });
  const bulk = h('div', { class: 'row bank-bulk', id: 'bank-bulk' });
  // 고른 문항 수정 요청문: 한 번 열면 화면을 다시 그려도 입력을 지키려고 같은 칸을 계속 쓴다
  const reviseBox = h('div', { id: 'bank-revise' });
  let revisePanelEl = null;
  const picks = () => items.filter((it) => picked.has(it.id));
  function drawRevise() {
    if (!revisePanelEl) { reviseBox.replaceChildren(); return; }
    if (!picked.size) { revisePanelEl = null; reviseBox.replaceChildren(); return; }
    if (!revisePanelEl.isConnected) reviseBox.replaceChildren(revisePanelEl);
    revisePanelEl.update();
  }

  async function load() {
    [items, criteria, mis, exams] = await Promise.all([listItems(ctx), listCriteria(ctx), listMis(ctx), listExamsTeacher(ctx)]);
    for (const id of [...picked]) if (!items.some((it) => it.id === id)) picked.delete(id);
    el.querySelector('#bank-starter').disabled = false;   // 불러오기 전에 누르면 성취기준·오개념이 없다고 잘못 판단하므로
    drawAll();
  }
  const critOf = (cid) => criteria.find((c) => c.id === cid);
  const label = (key, v) => {
    if (key === 'cid') return v ? `${showCode(critOf(v)?.code) || '(지워진 성취기준)'}` : '성취기준 없음';
    const map = { diff: DIFF, cog: COG, read: READ, use: USE, status: STATUS, source: SOURCE }[key];
    if (map) return map[v] || v;
    if (key === 'grade') return v ? `${v}학년` : '학년 없음';
    if (key === 'unit') return v || '단원 없음';
    return v;
  };
  const inSubject = () => (f.subject ? filterBank(items, { subject: f.subject }) : items);
  const drawAll = () => { drawTabs(); drawFilters(); draw(); };

  function drawTabs() {
    const tab = (key, text) => h('button', { type: 'button', class: `btn small${f.subject === key ? ' primary' : ''}`, 'aria-pressed': String(f.subject === key), 'data-subject': key,
      onclick: (e) => { f.subject = key; for (const s of Object.values(f.sel)) s.clear(); keepView(drawAll, e.currentTarget); } }, text);
    tabs.replaceChildren(tab('', `전체 ${items.length}`), ...subjectTabs(items).map((t) => tab(t.key, `${t.key} ${t.n}`)));
  }

  function drawFilters() {
    const base = inSubject();
    const on = Object.values(f.sel).reduce((n, s) => n + s.size, 0);
    filters.replaceChildren(...kids(
      h('div', { class: 'row' },
        h('input', { type: 'search', placeholder: '문제·지문 글 찾기', 'aria-label': '문항 찾기', value: f.q, oninput: (e) => { f.q = e.currentTarget.value.trim(); draw(); } }),
        on ? h('button', { type: 'button', class: 'btn small ghost', id: 'bank-clear', onclick: (e) => { for (const s of Object.values(f.sel)) s.clear(); keepView(() => { drawFilters(); draw(); }, e.currentTarget); } }, `필터 ${on}개 풀기`) : null),
      ...Object.entries(BANK_FACETS).map(([key, name]) => {
        const vals = facetValues(base, key);
        if (vals.length < 2 && !f.sel[key].size) return null;   // 고를 것이 하나뿐인 기준은 숨김
        return h('div', { class: 'facet', 'data-facet': key },
          h('span', { class: 'facet-name small' }, name),
          ...vals.map(({ v, n }) => h('label', { class: `chip${f.sel[key].has(v) ? ' on' : ''}` },
            h('input', { type: 'checkbox', checked: f.sel[key].has(v), 'aria-label': `${name}: ${label(key, v)}`,
              onchange: (e) => { if (e.currentTarget.checked) f.sel[key].add(v); else f.sel[key].delete(v); keepView(() => { drawFilters(); draw(); }, e.currentTarget); } }),
            ` ${label(key, v)} `, h('span', { class: 'muted' }, String(n)))));
      })));
  }

  function shown() { return filterBank(items, f); }

  function drawBulk(list) {
    const allOn = list.length > 0 && list.every((it) => picked.has(it.id));
    bulk.replaceChildren(...kids(
      h('label', { class: 'small' }, h('input', { type: 'checkbox', id: 'bank-all', checked: allOn, disabled: !list.length, 'aria-label': '보이는 문항 모두 고르기',
        onchange: (e) => { for (const it of list) { if (e.currentTarget.checked) picked.add(it.id); else picked.delete(it.id); } keepView(draw, e.currentTarget); } }), ' 보이는 것 모두'),
      picked.size ? h('span', { class: 'small', id: 'bank-picked' }, `${picked.size}개 고름`) : null,
      picked.size ? h('button', { type: 'button', class: 'btn small primary', id: 'bank-bulk-approve', onclick: (e) => bulkApprove(e.currentTarget) }, '검수 완료') : null,
      picked.size ? h('button', { type: 'button', class: 'btn small', id: 'bank-bulk-revise', onclick: () => { revisePanelEl = revisePanelEl ? null : revisePanel(ctx, { getPicked: picks, criteria, mis }); drawRevise(); } }, '수정 요청문') : null,
      picked.size ? h('button', { type: 'button', class: 'btn small', id: 'bank-bulk-archive', onclick: (e) => bulkArchive(e.currentTarget) }, '보관') : null,
      picked.size ? h('button', { type: 'button', class: 'btn small ghost danger', id: 'bank-bulk-delete', onclick: (e) => bulkDelete(e.currentTarget) }, '삭제') : null,
      picked.size ? h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => { picked.clear(); keepView(draw, e.currentTarget); } }, '고르기 취소') : null));
  }

  /** 고른 초안을 한꺼번에 검수 완료. 고칠 것이 있는 문항은 남기고 고른 채로 둔다 */
  async function bulkApprove(btn) {
    const drafts = items.filter((it) => picked.has(it.id) && (it.status || 'draft') === 'draft');
    if (!drafts.length) return ctx.toast('고른 문항 중 검수할 초안이 없습니다.', { type: 'warn' });
    const { ok, blocked } = approvePlan(drafts);
    const why = blocked.length ? ` ${blocked.length}개는 고칠 것이 있어 초안으로 남겼습니다(예: ${blocked[0].error}).` : '';
    if (!ok.length) return ctx.toast(`검수 완료로 바꿀 수 있는 문항이 없습니다.${why}`, { type: 'warn', ms: 8000 });
    if (!(await ask(`초안 ${ok.length}개를 검수 완료로 바꿀까요?\n문제와 정답을 확인한 문항만 고르세요. 검수 완료한 문항은 시험에 넣어 공개할 수 있습니다.`))) return;
    btn.disabled = true;
    try {
      await bulkItems(ctx, ok, { status: 'approved' });
      track(`문항 한꺼번에 검수 완료 ${ok.length}`);
      ctx.toast(`${ok.length}개를 검수 완료로 바꿨습니다.${why}`, { ms: 8000 });
      picked.clear();
      for (const b of blocked) picked.add(b.id);
      await load();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '문항 검수 완료'); }
  }

  async function bulkArchive(btn) {
    btn.disabled = true;
    try {
      await bulkItems(ctx, [...picked], { status: 'archived' });
      ctx.toast(`${picked.size}개를 보관했습니다. 시험 만들 때 보이지 않고, 상태 필터에서 "보관"으로 볼 수 있습니다.`, { ms: 5000 });
      picked.clear();
      await load();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '문항 보관'); }
  }

  async function bulkDelete(btn) {
    const plan = deletePlan([...picked], exams);
    if (!plan.ok.length) {
      return ctx.toast(`고른 문항이 모두 공개 전 시험에 들어 있어 지울 수 없습니다(${[...new Set(plan.blocked.flatMap((b) => b.exams))].join(', ')}). 시험에서 먼저 빼세요.`, { type: 'warn', ms: 8000 });
    }
    const skip = plan.blocked.length ? `\n\n공개 전 시험에 들어 있는 ${plan.blocked.length}개는 지우지 않습니다(${[...new Set(plan.blocked.flatMap((b) => b.exams))].join(', ')}).` : '';
    if (!(await ask(`문항 ${plan.ok.length}개를 지울까요? 되돌릴 수 없습니다.\n이미 공개한 시험의 채점·결과는 그대로 남습니다.${skip}`, { ok: '지우기', danger: true }))) return;
    btn.disabled = true;
    try {
      await bulkItems(ctx, plan.ok);
      track('문항 한 번에 지우기');
      ctx.toast(`${plan.ok.length}개를 지웠습니다.${plan.blocked.length ? ` ${plan.blocked.length}개는 공개 전 시험에 있어 남겼습니다.` : ''}`, { ms: 6000 });
      for (const id of plan.ok) picked.delete(id);
      await load();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '문항 지우기'); }
  }

  async function starter(btn) {
    const codeToCid = {};
    for (const c of criteria) if (STARTER_CODES.includes(normCode(c.code))) codeToCid[normCode(c.code)] = c.id;
    const missing = STARTER_CODES.filter((c) => !codeToCid[c]);
    if (missing.length) {
      return ctx.toast(`성취기준 ${missing.map(showCode).join(', ')}이 등록되어 있지 않습니다. "성취기준" 화면에서 고시 원문을 먼저 등록하세요.`, { type: 'warn', ms: 8000 });
    }
    const misIds = new Set(mis.map((m) => m.id));
    const needMis = STARTER_MIS.filter((m) => !misIds.has(m.id));
    const used = new Set(starterItems(codeToCid).flatMap((it) => it.choices.map((c) => c.mid)).filter(Boolean));
    if (items.some((it) => it.starter) && !(await ask('예시 문항을 이미 불러온 적이 있습니다. 한 번 더 넣을까요?'))) return;
    btn.disabled = true;
    try {
      if (needMis.some((m) => used.has(m.id))) await addStarterMis(ctx, STARTER_MIS, misIds);   // 예시 문항이 쓰는 오개념 F01~F13도 함께(검증 전)
      await addItems(ctx, starterItems(codeToCid));
      track('예시 문항 불러오기');
      ctx.toast('예시 문항 8개를 "초안"으로 넣었습니다(오개념 F01~F13도 사전에 "검증 전"으로 들어갑니다). 학생용 피드백·해설을 채우고 검수하세요.', { ms: 6000 });
      await load();
    } catch (e) { ctx.reportError(e, '예시 문항 불러오기'); } finally { btn.disabled = false; }
  }

  const pg = createPager(30);   // 문항이 수백 개가 될 수 있어 처음엔 일부만 그린다. 합계·찾기는 전체 기준
  function draw() {
    const matched = shown();
    pg.watch(JSON.stringify([f.subject, f.q, Object.entries(f.sel).map(([k, v]) => [k, [...v]])]));
    const list = pg.visible(matched);
    const base = inSubject();
    const count = (st) => base.filter((it) => (it.status || 'draft') === st).length;
    drawBulk(list);
    drawRevise();
    box.replaceChildren(...kids(
      h('p', { class: 'muted small', id: 'bank-count' }, `${f.subject || '전체'} ${base.length}개 · 검수 완료 ${count('approved')} · 초안 ${count('draft')} · 보관 ${count('archived')}${matched.length !== base.length ? ` · 보이는 것 ${matched.length}` : ''}${list.length < matched.length ? ` · 지금 화면에 ${list.length}개` : ''}`),
      !items.length ? h('p', { class: 'muted' }, '아직 문항이 없습니다. "＋ 새 문항"으로 만들거나 예시 문항을 불러오세요.') : null,
      ...list.map((it) => {
        const c = critOf(it.cid);
        const st = it.status || 'draft';
        return h('div', { class: `ws-row bank-row${picked.has(it.id) ? ' picked' : ''}`, 'data-item': it.id },
          h('label', { class: 'pick-box' }, h('input', { type: 'checkbox', class: 'bank-pick', checked: picked.has(it.id), 'aria-label': `고르기: ${(it.prompt || '').slice(0, 30)}`,
            onchange: (e) => { if (e.currentTarget.checked) picked.add(it.id); else picked.delete(it.id); keepView(draw, e.currentTarget); } })),
          h('a', { class: 'ws-title', href: `#/exam/item/${it.id}` }, it.prompt ? mathText(it.prompt) : '(문제 없음)'),
          h('span', { class: `badge it-${st}` }, STATUS[st]),
          h('span', { class: 'muted small' }, [it.subject || '', showCode(c?.code) || '성취기준 없음', COG[it.cog], DIFF[it.diff], USE[it.use || 'main'], `${it.points}점`, `v${it.version || 1}`, SOURCE[it.source] || ''].filter(Boolean).join(' · ')),
          h('span', { class: 'row' },
            h('a', { class: 'btn small', href: `#/exam/item/${it.id}` }, '편집'),
            st === 'archived'
              ? h('button', { type: 'button', class: 'btn small ghost', onclick: () => setStatus(it, 'draft') }, '보관 해제')
              : h('button', { type: 'button', class: 'btn small ghost', onclick: () => setStatus(it, 'archived') }, '보관')));
      }),
      pg.row(matched.length, (btn) => keepView(draw, btn))));
  }

  async function setStatus(it, status) {
    try { await patchItem(ctx, it.id, { status }); it.status = status; drawFilters(); draw(); } catch (e) { ctx.reportError(e, '문항 상태'); }
  }

  el.append(subnav('bank'),
    h('section', { class: 'card' }, h('h2', {}, '문항 은행'),
      h('p', { class: 'muted small' }, '선택형 문항만 다룹니다(1차). 선택지마다 판정(정답·부분 이해·오개념·실수·추측)과 점수를 정하고, 오개념 선택지는 오개념 사전에 연결합니다. "검수 완료"한 문항만 시험에 넣을 수 있습니다.'),
      h('div', { class: 'row' },
        h('a', { class: 'btn primary', id: 'bank-new', href: '#/exam/item/new' }, '＋ 새 문항'),
        h('button', { type: 'button', class: 'btn', id: 'bank-starter', disabled: true, onclick: (e) => starter(e.currentTarget) }, '3학년 분수 예시 문항 불러오기'),
        h('a', { class: 'btn', id: 'bank-import', href: '#/exam/import' }, '은행에만 문항 가져오기')),
      tabs, filters, bulk, reviseBox, box));
  try { await load(); } catch (e) { ctx.reportError(e, '문항 은행 불러오기'); }
}

// ---------------- 문항 편집 ----------------

const CONTENT = ['subject', 'grade', 'semester', 'unit', 'publisher', 'book', 'lesson', 'page', 'cid', 'cid2', 'element', 'cog', 'diff', 'read', 'points', 'prompt', 'explain', 'explainT', 'choices', 'use', 'passageTitle', 'passage', 'figure', 'passageFigure'];
const contentOf = (it) => JSON.stringify(CONTENT.map((k) => it[k] ?? null));

export async function itemEditPage(el, { id }, ctx) {
  setTitle('문항 편집');
  const isNew = id === 'new';
  let it;
  let criteria;
  let mis;
  let bank;
  try {
    [criteria, mis, bank] = await Promise.all([listCriteria(ctx), listMis(ctx), listItems(ctx)]);
    it = isNew ? newItem() : await getItem(ctx, id);
  } catch (e) { return ctx.reportError(e, '문항 불러오기'); }
  if (!it) { el.append(h('section', { class: 'card' }, h('h2', {}, '없는 문항입니다'), h('a', { href: '#/exam/bank' }, '문항 은행으로'))); return; }
  it.choices = (it.choices || []).map((c) => ({ ...newChoice(), ...c }));
  const original = isNew ? null : contentOf(it);
  const snap = JSON.stringify(it);   // 저장하지 않은 채 메뉴·경로 표시줄을 누르면 묻는다
  let saved = false;
  setDirty(() => !saved && JSON.stringify(it) !== snap);
  const checkBox = h('div', { id: 'item-check', role: 'status' });
  const choiceBox = h('div', { class: 'choice-rubric', id: 'item-choices' });

  const input = (k, label, attrs = {}) => {
    const x = h('input', { type: 'text', value: it[k] ?? '', 'aria-label': label, ...attrs, oninput: (e) => { it[k] = attrs.type === 'number' ? Number(e.currentTarget.value) : e.currentTarget.value; check(); } });
    return h('label', { class: 'block small' }, label, x);
  };
  const area = (k, label, max, rows = 2) => h('label', { class: 'block small' }, label,
    h('textarea', { rows, maxlength: String(max), 'aria-label': label, oninput: (e) => { it[k] = e.currentTarget.value; check(); } }, it[k] || ''));
  const select = (k, label, map, after) => h('label', { class: 'block small' }, label,
    h('select', { 'aria-label': label, onchange: (e) => { it[k] = e.currentTarget.value; after?.(); check(); } }, opts(map, it[k])));

  const critMap = Object.fromEntries([['', '(고르세요)'], ...criteria.map((c) => [c.id, `${showCode(c.code)} ${c.text.slice(0, 40)}${c.text.length > 40 ? '…' : ''}`])]);
  const critCode = () => normCode(criteria.find((c) => c.id === it.cid)?.code);

  function misOptions(cur) {
    // 이 문항 성취기준의 오개념을 위에
    const code = critCode();
    const sorted = [...mis].sort((a, b) => (normCode(b.ccode) === code) - (normCode(a.ccode) === code));
    return [h('option', { value: '' }, '(오개념 연결 안 함)'),
      ...sorted.map((m) => h('option', { value: m.id, selected: m.id === cur }, `${m.code} ${m.name}${m.verified ? '' : ' (검증 전)'}${normCode(m.ccode) !== code ? ` · ${showCode(m.ccode)}` : ''}`))];
  }

  function drawChoices() {
    const P = Number(it.points) || 0;
    choiceBox.replaceChildren(...it.choices.map((c, i) => h('div', { class: 'card inner choice-edit', 'data-choice': i },
      h('div', { class: 'row' },
        h('b', {}, CHOICE_MARKS[i]),
        h('input', { type: 'text', class: 'grow', value: c.text, maxlength: String(LIMITS.choice), placeholder: '선택지 글', 'aria-label': `${CHOICE_MARKS[i]} 선택지 글`, oninput: (e) => { c.text = e.currentTarget.value; check(); } }),
        h('select', { 'aria-label': `${CHOICE_MARKS[i]} 판정`, class: `verdict v-${c.verdict}`, onchange: (e) => {
          c.verdict = e.currentTarget.value;
          c.score = defaultScore(c.verdict, P);
          if (c.verdict !== 'mis') c.mid = null;
          drawChoices(); check();
        } }, opts(VERDICTS, c.verdict)),
        h('label', { class: 'small' }, '점수 ', h('input', { type: 'number', min: '0', max: String(P), value: String(c.score), class: 'points', 'aria-label': `${CHOICE_MARKS[i]} 점수`, disabled: c.verdict !== 'partial', oninput: (e) => { c.score = Number(e.currentTarget.value); check(); } })),
        h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${CHOICE_MARKS[i]} 위로`, disabled: i === 0, onclick: () => { [it.choices[i - 1], it.choices[i]] = [it.choices[i], it.choices[i - 1]]; drawChoices(); check(); } }, '↑'),
        h('button', { type: 'button', class: 'btn small ghost danger', 'aria-label': `${CHOICE_MARKS[i]} 지우기`, disabled: it.choices.length <= LIMITS.choicesMin, onclick: () => { it.choices.splice(i, 1); drawChoices(); check(); } }, '✕')),
      c.verdict === 'mis' ? h('label', { class: 'block small' }, '오개념', h('select', { 'aria-label': `${CHOICE_MARKS[i]} 오개념`, onchange: (e) => { c.mid = e.currentTarget.value || null; check(); } }, misOptions(c.mid))) : null,
      c.verdict !== 'correct' ? h('label', { class: 'block small' }, '학생용 피드백 (이 선택지를 고른 학생에게: "이 점을 확인해 봐요")',
        h('textarea', { rows: 2, maxlength: String(LIMITS.fb), 'aria-label': `${CHOICE_MARKS[i]} 학생용 피드백`, oninput: (e) => { c.fb = e.currentTarget.value; check(); } }, c.fb || '')) : null,
      figField(`${CHOICE_MARKS[i]} 선택지 그림`, () => c.fig, setOrDel(c, 'fig'), () => check(), { caption: false }),
      h('label', { class: 'block small' }, '교사용 진단 메모 (이 선택지가 나타내는 사고 과정)',
        h('textarea', { rows: 1, maxlength: String(LIMITS.note), 'aria-label': `${CHOICE_MARKS[i]} 교사용 메모`, oninput: (e) => { c.note = e.currentTarget.value; } }, c.note || '')))),
    it.choices.length < LIMITS.choicesMax ? h('button', { type: 'button', class: 'btn small', id: 'item-add-choice', onclick: () => { it.choices.push(newChoice('slip', Number(it.points) || 0)); drawChoices(); check(); } }, '＋ 선택지') : '');
  }

  function check() {
    const { errors, warnings } = checkItem(it);
    checkBox.replaceChildren(...kids(
      errors.length ? h('div', { class: 'warn-box' }, h('b', {}, `검수 전에 고칠 것 ${errors.length}`), h('ul', {}, errors.map((x) => h('li', {}, x)))) : h('p', { class: 'ok-text small' }, '검수할 수 있습니다.'),
      warnings.length ? h('details', { class: 'small' }, h('summary', {}, `알림 ${warnings.length}`), h('ul', {}, warnings.map((x) => h('li', {}, x)))) : null));
    approveBtn.disabled = errors.length > 0;
    openClassIfBad(errors);
    return errors;
  }

  async function save(approve) {
    if (classBad) classFold.open = true;
    if (approve && check().length) return;
    const changed = !isNew && contentOf(it) !== original;
    const next = { ...it };
    if (approve) next.status = 'approved';
    else if (changed && it.status === 'approved') { next.status = 'draft'; next.version = (it.version || 1) + 1; }
    const sims = similarItems({ ...next, id: isNew ? null : id }, bank);
    if (sims.length && !(await ask(`비슷한 문항이 ${sims.length}개 있습니다(가장 비슷한 것: "${sims[0].item.prompt.slice(0, 40)}"). 그래도 저장할까요?`))) return;
    saveBtn.disabled = true; approveBtn.disabled = true;
    try {
      const nid = await saveItem(ctx, isNew ? null : id, next);
      saved = true;
      track(approve ? '문항 검수 완료' : '문항 저장');
      if (changed && it.status === 'approved' && !approve) ctx.toast(`고친 문항은 v${next.version} 초안이 됩니다. 다시 검수하세요.`, { ms: 5000 });
      else ctx.toast(approve ? '검수 완료로 저장했습니다.' : '저장했습니다.');
      go(approve ? '#/exam/bank' : `#/exam/item/${nid}`);
    } catch (e) { ctx.reportError(e, '문항 저장'); saveBtn.disabled = false; check(); }
  }

  const saveBtn = h('button', { type: 'button', class: 'btn', id: 'item-save', onclick: () => save(false) }, '초안으로 저장');
  const approveBtn = h('button', { type: 'button', class: 'btn primary', id: 'item-approve', onclick: () => save(true) }, '검수 완료로 승인');

  // 긴 입력 양식은 네 구역으로 접는다. 문제·선택지는 열어 두고, 분류와 해설은 접는다. 필수 입력(성취기준·배점)이 비면 분류 구역이 열린다
  const sec = (title, body, key, open) => fold(title, body, { key: `item-edit-${key}`, open, card: false, cls: 'fold-sub' });
  const itemFolds = [
    sec('문제', [
input('passageTitle', '지문·자료 제목 (선택)', { maxlength: String(LIMITS.passageTitle) }),
    area('passage', '지문·자료 (선택: 국어·영어 지문, 표·그래프·그림을 글로 설명한 것. 같은 지문의 문항끼리 시험에서 함께 보입니다)', LIMITS.passage, 4),
    figField('지문 그림', () => it.passageFigure, setOrDel(it, 'passageFigure'), () => check()),
    area('prompt', '문제', LIMITS.prompt, 3),
    figField('문제 그림', () => it.figure, setOrDel(it, 'figure'), () => check())], 'q', true),
    sec('분류·교과서 정보', [
    h('div', { class: 'grid-3' },
      select('cid', '주 성취기준', critMap, () => drawChoices()),
      input('element', '평가 요소 (성취기준 안의 핵심 개념·기능)', { maxlength: String(LIMITS.element) }),
      select('use', '용도', USE),
      select('cog', '인지 수준', COG),
      select('diff', '예상 난이도', DIFF),
      select('read', '읽기 부담', READ),
      input('points', '배점', { type: 'number', min: '1', max: String(LIMITS.points) }),
      input('subject', '교과', { maxlength: String(LIMITS.subject) }),
      h('label', { class: 'block small' }, '학년', h('select', { 'aria-label': '학년', onchange: (e) => { it.grade = Number(e.currentTarget.value); } },
        [3, 4, 5, 6].map((g) => h('option', { value: String(g), selected: it.grade === g }, `${g}학년`)))),
      h('label', { class: 'block small' }, '학기', h('select', { 'aria-label': '학기', onchange: (e) => { it.semester = e.currentTarget.value ? Number(e.currentTarget.value) : null; } },
        h('option', { value: '' }, '-'), [1, 2].map((s) => h('option', { value: String(s), selected: it.semester === s }, `${s}학기`)))),
      input('unit', '단원(선택, 쓰는 교과서 기준)', { maxlength: String(LIMITS.itemUnit) }),
      input('publisher', '교과서 출판사(선택)', { maxlength: String(LIMITS.publisher) }),
      input('book', '교과서(선택, 저자 포함 과목)', { maxlength: String(LIMITS.book) }),
      input('lesson', '차시(선택, 교과서 차시명)', { maxlength: String(LIMITS.lesson) }),
      input('page', '교과서 쪽수(선택, 12 또는 12~15)', { maxlength: String(LIMITS.page) }))], 'class', false),
    sec('선택지별 채점 기준(루브릭)', [
    h('p', { class: 'muted small' }, '선택지마다 맞은 답인지, 어떤 생각으로 고른 오답인지 정합니다. 판정을 바꾸면 점수가 기본값(정답=배점, 부분 이해=절반, 나머지 0)으로 바뀝니다. 부분 이해 점수만 고칠 수 있습니다.'),
    choiceBox], 'rubric', true),
    sec('해설', [

    area('explain', '학생용 해설 (쉬운 말)', LIMITS.explain),
    area('explainT', '교사용 해설', LIMITS.explainT)], 'explain', false),
  ];
  const classFold = itemFolds[1];
  let classBad = false;
  const openClassIfBad = (errors) => {
    const bad = errors.some((x) => /성취기준|배점/.test(x));
    if (bad && !classBad) classFold.open = true;
    classBad = bad;
  };

  el.append(subnav('bank'), h('section', { class: 'card item-edit' },
    h('div', { class: 'section-head' }, h('h2', {}, isNew ? '새 문항' : `문항 편집 · v${it.version || 1}`),
      h('span', { class: `badge it-${it.status || 'draft'}` }, STATUS[it.status || 'draft']),
      it.source === 'ai' ? h('span', { class: 'badge warn' }, 'AI 생성 — 검수 전에는 학생에게 나가지 않음') : null,
      isNew ? null : restoreButton(ctx, it, () => { el.replaceChildren(); itemEditPage(el, { id }, ctx); })),
    !criteria.length ? h('p', { class: 'warn-text' }, '등록된 성취기준이 없습니다. "성취기준" 화면에서 먼저 고시 원문을 등록하세요.') : null,
    foldNav(itemFolds),
    itemFolds[0],
    itemFolds[1],
    itemFolds[2],
    itemFolds[3],
    checkBox,
    h('div', { class: 'row sticky-actions' }, saveBtn, approveBtn,
      !isNew ? h('button', { type: 'button', class: 'btn ghost danger', onclick: async () => {
        if (!(await ask('이 문항을 문항 은행에서 지울까요? 이미 낸 시험에는 사본이 남습니다. 보관만 하려면 목록의 "보관"을 쓰세요.', { ok: '지우기', danger: true }))) return;
        try { await deleteItem(ctx, id); go('#/exam/bank'); } catch (e) { ctx.reportError(e, '문항 지우기'); }
      } }, '지우기') : null)));
  // 배점을 바꾸면 정답 점수를 따라 바꾼다
  el.querySelector('input[aria-label="배점"]').addEventListener('change', () => {
    const P = Number(it.points) || 0;
    for (const c of it.choices) if (c.verdict !== 'partial') c.score = defaultScore(c.verdict, P);
    drawChoices(); check();
  });
  drawChoices();
  check();
}
