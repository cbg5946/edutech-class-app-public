// 문항 수정 요청: 문항 은행에서 고른 문항을 고칠 내용과 함께 Claude 스킬에 보내고, 돌아온 수정본을 전후로 비교해 적용·되돌린다.
// 계산·문구는 model.js(itemsToSet·reviseRequest·reviseDiff), 저장은 data.js(reviseItems·restoreItem). 설계: STAGE18.md "문항 수정·재시험".
import { h } from '../../core/ui.js';
import { mathText } from '../../core/mathtext.js';
import { itemsToSet, reviseRequest, matchRevision, reviseDiff, REVISE_EDITS, REVISE_NOTE_MAX, CHOICE_MARKS, DIFF } from './model.js';
import { reviseItems, restoreItem } from './data.js';
import { requestBox } from './reqbox.js';

const KEY = 'itemrev:v1';   // 마지막으로 보낸 수정 요청(문항 id 순서). 돌아온 수정본을 순서대로 짝짓는 데 쓴다
const remember = (ids) => { try { localStorage.setItem(KEY, JSON.stringify({ ids, at: Date.now() })); } catch { /* 저장 못 해도 요청문은 복사됨 */ } };
export const pendingRevision = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return Array.isArray(v?.ids) && v.ids.length ? v : null; } catch { return null; } };
const forget = () => { try { localStorage.removeItem(KEY); } catch { /* 없어도 됨 */ } };

/** 문항 은행: 고른 문항의 수정 요청문 만들기. getPicked(): 고른 문항(은행 순서 아님, 고른 화면 순서) */
export function revisePanel(ctx, { getPicked, criteria, mis }) {
  let edits = new Set(), note = '', pdf = true;
  const box = h('div', { class: 'scope-wrap', id: 'rv-form' });
  function build() {
    const items = getPicked();
    if (!items.length) { ctx.toast('고친 문항을 먼저 고르세요.', { type: 'warn' }); return null; }
    if (!edits.size && !note.trim()) { ctx.toast('고칠 내용을 하나 이상 고르거나 쓰세요.', { type: 'warn' }); return null; }
    const set = itemsToSet(items, { criteria, mis, title: '수정할 문항' });
    remember(items.map((it) => it.id));
    return reviseRequest({ edits: [...edits], note, pdf }, set);
  }
  const cnt = h('strong', {});
  let rb = null, last = '';
  box.update = () => {   // 고른 문항이 바뀌면 보이던 글은 낡은 것이므로 비운다
    const now = getPicked().map((it) => it.id).join(',');
    cnt.textContent = `수정 요청문 (고른 ${getPicked().length}문항)`;
    if (rb && last && now !== last) rb.reset();
    last = now;
  };
  box.append(
    h('p', { class: 'small' }, cnt),
    h('p', { class: 'muted small' }, '고른 문항만 Claude에게 보내 고치게 합니다. 고르지 않은 문항은 보내지도, 바꾸지도 않습니다. 돌아온 파일은 "문항 파일 가져오기"에 붙여넣으면 전후를 비교해 보여 줍니다.'),
    h('div', { class: 'row' }, REVISE_EDITS.map(([k, t]) => h('label', { class: 'small' }, h('input', { type: 'checkbox', 'data-edit': k, onchange: (e) => { if (e.currentTarget.checked) edits.add(k); else edits.delete(k); } }), ` ${t} `))),
    h('label', { class: 'block small' }, '직접 쓰기(선택)', h('textarea', { id: 'rv-note', rows: 2, maxlength: REVISE_NOTE_MAX, style: 'width:100%', placeholder: '예: 2번은 "다음 중"을 빼고 짧게', oninput: (e) => { note = e.currentTarget.value; } })),
    h('label', { class: 'block small' }, '결과 파일 ', h('select', { id: 'rv-pdf', 'aria-label': '결과 파일', onchange: (e) => { pdf = e.currentTarget.value === '1'; } }, h('option', { value: '1' }, 'JSON과 PDF 3개'), h('option', { value: '0' }, 'JSON만'))),
    (rb = requestBox(ctx, { id: 'rv', build, fileName: 'item-revise-request.txt', copied: '수정 요청문을 복사했습니다. Claude 문항 만들기 스킬 대화에 붙여넣으세요.' })).el);
  box.update();
  return box;
}

const choiceLine = (it) => (it.choices || []).map((c, j) => `${CHOICE_MARKS[j] || j + 1} ${c.text || (c.fig ? '(그림)' : '')}${c.verdict === 'correct' ? ' ✔' : ''}`);
function side(label, it) {
  return h('div', { class: 'rv-side' },
    h('p', { class: 'small' }, h('strong', {}, label), ` · 난이도 ${DIFF[it.diff || 'mid']}`),
    h('p', {}, mathText(it.prompt || '')),
    it.figure ? h('p', { class: 'muted small' }, `그림: ${it.figure.alt}`) : null,
    h('ul', { class: 'small' }, choiceLine(it).map((t) => h('li', {}, mathText(t)))));
}

/**
 * 가져오기 화면: 읽은 파일이 마지막 수정 요청의 결과로 보이면(문항 수가 같고 오류 없음) 전후 비교와 "적용"을 보여 준다.
 * 아니면 null. done(msg)은 적용·되돌린 뒤 화면을 새로 고치는 데 쓴다.
 */
export function reviseOffer(ctx, plan, app, done) {
  const pend = pendingRevision();
  if (!pend || !matchRevision(plan, pend.ids)) return null;
  const byId = new Map(app.bank.map((x) => [x.id, x]));
  if (pend.ids.some((id) => !byId.has(id))) return null;   // 요청한 뒤 문항이 지워졌으면 짝지을 수 없다
  const olds = pend.ids.map((id) => byId.get(id));
  const rows = plan.items.map((x, i) => {
    const notes = reviseDiff(olds[i], x.item);
    return h('details', { class: 'scope-wrap', open: i < 2 },
      h('summary', {}, `${i + 1}번 문항 전후 비교`, notes.length ? h('span', { class: 'muted small' }, ` · ${notes.join(' / ')}`) : null),
      h('div', { class: 'grid-2' }, side('수정 전', olds[i]), side('수정 후', x.item)));
  });
  const wasMain = olds.filter((o) => o.status === 'approved').length;
  const apply = h('button', { type: 'button', class: 'btn primary', id: 'rv-apply', onclick: async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      await reviseItems(ctx, plan, pend.ids, app.bank);
      forget();
      done(`${pend.ids.length}문항을 수정본으로 바꿨습니다. 초안으로 돌아갔으니 다시 검수하세요. 되돌리려면 문항 은행에서 그 문항을 열어 "수정 전으로 되돌리기"를 누르세요.`);
    } catch (err) { b.disabled = false; ctx.reportError(err, '수정본 적용'); }
  } }, `수정본 적용 (${pend.ids.length}문항 교체)`);
  return h('section', { class: 'card', id: 'rv-offer' },
    h('h3', {}, '수정 요청한 문항의 수정본입니다'),
    h('p', { class: 'small' }, `마지막으로 만든 수정 요청문의 ${pend.ids.length}문항과 개수가 같아 순서대로 짝지었습니다. 고르지 않았던 문항은 건드리지 않습니다.`),
    wasMain ? h('p', { class: 'muted small' }, `검수 완료였던 ${wasMain}문항은 적용하면 초안이 됩니다(이미 낸 시험은 사본이라 바뀌지 않음).`) : null,
    ...rows,
    h('div', { class: 'row' }, apply, h('button', { type: 'button', class: 'btn ghost', id: 'rv-skip', onclick: (e) => e.currentTarget.closest('#rv-offer').remove() }, '적용하지 않음(아래에서 새 문항으로 가져오기)')));
}

/** 문항 편집 화면: 수정 전으로 되돌리기(지금 내용과 맞바꿈) */
export function restoreButton(ctx, it, after) {
  if (!it.prev) return null;
  return h('button', { type: 'button', class: 'btn small ghost', id: 'item-restore', onclick: async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { await restoreItem(ctx, it); ctx.toast('수정 전 내용으로 되돌렸습니다(초안). 다시 누르면 수정본으로 돌아갑니다.', { ms: 6000 }); after(); } catch (err) { b.disabled = false; ctx.reportError(err, '수정 전으로 되돌리기'); }
  } }, '수정 전으로 되돌리기');
}
