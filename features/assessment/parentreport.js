// 교사 화면 "보호자 안내문" 카드(응시·분석 화면에 들어감). 초안 만들기 → 교사가 확인·수정 → 학생별 공개.
// 보호자에게는 점수·퍼센트·반 비교·수준 이름이 없고, 여기서 확인한 글과 3단계 표시만 보인다. 공개는 교사가 학생마다 정한다.
import { h, kids, keepView } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { saveParentReports, setParentPublished } from './data.js';
import { parentReportDraft, cleanParentReport, PARENT_LEVELS, PR_LIMIT, REF_NOTE, editSub, parentSummary, needsLook } from './model.js';
import { parentReportCard } from './parentview.js';
import { ask } from '../../core/ask.js';
import { addDirty } from '../../core/dirty.js';

// 열려 있는 편집 칸의 저장 안 한 내용(칸이 닫히거나 다시 그려져 떨어져 나간 것은 세지 않는다)
const dirt = new Map();
const anyDirt = () => [...dirt.values()].some((f) => f());

/** deps: { state:{picked,open}, ex, key, roster, id, getC(): compute 결과, data(): 학생별 안내문 {sid:doc}, reload(): 다시 불러오기 } */
export function parentReportCard_teacher(ctx, deps) {
  addDirty(anyDirt);
  const { ex, key, roster, id } = deps;
  const { picked, open } = deps.state;   // 다시 그려도 선택·펼침을 지킨다
  const box = h('div', { class: 'ex-parent-box' });
  const nm = (sid) => `${roster.find((s) => s.sid === sid)?.number ?? sid}번`;

  async function make(btn, sids, again) {
    const c = deps.getC();
    const map = {};
    for (const { sid, res } of c.list) if (sids.includes(sid)) map[sid] = parentReportDraft(ex, key, res);
    if (!Object.keys(map).length) return ctx.toast('만들 대상이 없습니다. 먼저 채점하세요.', { type: 'warn' });
    if (again && !(await ask('고친 내용이 사라지고 새 초안으로 바뀝니다. 계속할까요?'))) return;
    btn.disabled = true;
    try {
      await saveParentReports(ctx, id, Object.fromEntries(Object.entries(map).map(([sid, r]) => [sid, cleanParentReport(r)])), deps.data());
      track(`보호자 안내문 초안 ${Object.keys(map).length}`);
      ctx.toast(`${Object.keys(map).length}명 초안을 만들었습니다. 내용을 확인한 뒤 공개하세요.`);
      await deps.reload();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '보호자 안내문 만들기'); }
  }

  async function publish(btn, on) {
    if (on && !ex.released) return ctx.toast('학생에게 먼저 공개하세요. 학생이 보기 전에 보호자가 결과를 볼 수 없습니다.', { type: 'warn' });
    const sids = [...picked].filter((sid) => deps.data()[sid]);
    if (!sids.length) return ctx.toast('학생을 먼저 고르세요.', { type: 'warn' });
    if (on && !(await ask(`${sids.length}명의 보호자에게 안내문을 공개할까요?\n(${sids.map(nm).join(', ')})\n점수·순위·반 비교는 보이지 않고, 여기서 확인한 내용만 보입니다.`, { ok: '공개' }))) return;
    btn.disabled = true;
    try {
      await setParentPublished(ctx, id, sids, on);
      track(on ? '보호자 안내문 공개' : '보호자 안내문 공개 취소');
      picked.clear();
      await deps.reload();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '보호자 안내문 공개'); }
  }

  function editor(sid, r) {
    const f = { ...r, crit: (r.crit || []).map((c) => ({ ...c })), review: (r.review || []).map((x) => ({ ...x })) };
    const prev = h('div', { class: 'pr-prev' });
    const redraw = () => prev.replaceChildren(parentReportCard(cleanParentReport(f)));
    const text = (k, label, rows = 2) => h('label', {}, label, h('textarea', { rows, 'data-k': k, maxlength: PR_LIMIT.text, oninput: (e) => { f[k] = e.target.value; redraw(); } }, f[k] || ''));
    const critRows = h('div', {});
    let ed = null;
    const edit = (change) => { editSub(f, change); for (const k of ['good', 'more']) ed.querySelector(`[data-k="${k}"]`).value = f[k]; redraw(); };   // 손대지 않은 자동 글도 같이 바꾼다
    const drawCrit = () => critRows.replaceChildren(...f.crit.map((c, i) => h('div', { class: 'pr-ed-crit', 'data-id': `${sid}-${i}` },
      h('input', { type: 'text', maxlength: PR_LIMIT.label, value: c.label, 'aria-label': '배운 내용(쉬운 말로 고치세요)', oninput: (e) => edit(() => { c.label = e.target.value; }) }),
      h('select', { 'aria-label': '단계', onchange: (e) => edit(() => { c.level = e.target.value; }) },
        Object.entries(PARENT_LEVELS).map(([k, v]) => h('option', { value: k, selected: c.level === k }, `${v.icon} ${v.t}`)),
        h('option', { value: 'ref', selected: c.level === 'ref' }, REF_NOTE)),
      h('button', { type: 'button', class: 'btn small ghost', 'aria-label': '이 줄 빼기', onclick: (e) => keepView(() => { edit(() => f.crit.splice(i, 1)); drawCrit(); }, e.currentTarget) }, '✕'),
      c.level !== 'reach' && c.level !== 'ref' ? h('input', { type: 'text', class: 'pr-conf-in', maxlength: PR_LIMIT.conf, value: c.conf || '', placeholder: '헷갈린 점(비우면 보이지 않아요)', 'aria-label': '헷갈린 점', oninput: (e) => { c.conf = e.target.value; redraw(); } }) : null)));
    const revRows = h('div', {});
    const drawRev = () => revRows.replaceChildren(...f.review.map((x, i) => h('div', { class: 'pr-ed-crit', 'data-id': `${sid}-rev-${i}` },
      h('input', { type: 'text', maxlength: PR_LIMIT.lesson, value: x.lesson, 'aria-label': '다시 볼 차시', oninput: (e) => { x.lesson = e.target.value; redraw(); } }),
      h('input', { type: 'text', maxlength: PR_LIMIT.page, value: x.page, 'aria-label': '교과서 쪽수(12 또는 12~15)', oninput: (e) => { x.page = e.target.value; redraw(); } }),
      h('button', { type: 'button', class: 'btn small ghost', 'aria-label': '이 줄 빼기', onclick: (e) => keepView(() => { f.review.splice(i, 1); drawRev(); redraw(); }, e.currentTarget) }, '✕'))));
    drawCrit(); drawRev(); redraw();
    let snap = JSON.stringify(f);
    dirt.set(sid, () => !!ed?.isConnected && JSON.stringify(f) !== snap);
    ed = h('div', { class: 'pr-ed' },
      h('p', { class: 'muted small' }, '성취기준 문구를 보호자가 이해하기 쉬운 말로 고치세요. 단계는 득점률로 정한 초안이며 선생님이 바꿀 수 있습니다. 빼기는 되돌릴 수 없고 "다시 만들기"로 복원합니다.'),
      critRows,
      f.review.length ? h('div', {}, h('h4', {}, '교과서에서 다시 살펴볼 곳'), h('p', { class: 'muted small' }, '틀린 문항의 차시입니다. 필요 없는 줄은 뺄 수 있습니다.'), revRows) : null,
      text('note', '선생님 한마디(맨 위에 보임)'), text('good', '잘하고 있어요'), text('more', '더 도와주면 좋아요'), text('tip', '이렇게 살펴보세요(한 가지 활동)', 3),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try { await saveParentReports(ctx, id, { [sid]: cleanParentReport(f) }, deps.data()); snap = JSON.stringify(f); ctx.toast(deps.data()[sid]?.published ? '저장했습니다. 이미 공개된 안내문이라 보호자 화면에도 바로 바뀝니다.' : '저장했습니다.'); await deps.reload(); } catch (er) { b.disabled = false; ctx.reportError(er, '안내문 저장'); }
        } }, '저장'),
        h('button', { type: 'button', class: 'btn ghost', onclick: (e) => make(e.currentTarget, [sid], true) }, '다시 만들기')),
      h('h4', {}, '보호자에게 보이는 모습'), prev);
    return ed;
  }

  /** 편집 칸은 표 아래에 열리므로, 열면 그 칸으로 화면을 옮기고 첫 입력 칸에 초점을 둔다 */
  function showEditor(sid) {
    const card = box.querySelector(`[data-id="pr-ed-${sid}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'start', behavior: 'auto' });
    card.querySelector('textarea, input')?.focus({ preventScroll: true });
  }

  const look = (r) => needsLook(r);
  function draw() {
    const c = deps.getC();
    const data = deps.data();
    const have = c.list.filter(({ sid }) => data[sid]);
    const missing = c.list.filter(({ sid }) => !data[sid]).map(({ sid }) => sid);
    box.replaceChildren(...kids(
      h('p', { class: 'small' }, h('a', { class: 'btn small ghost', id: 'pr-termlink', href: '#/termreport' }, '학기 안내서'), ' 공개한 안내문을 학기 단위로 모아 과목별로 보호자에게 최신화합니다.'),
      h('p', { class: 'muted small' }, '채점한 결과를 보호자가 이해하기 쉽게 정리합니다. 점수·퍼센트·순위·반 비교와 "집중 지원" 같은 수준 이름은 보이지 않고, 3단계 표시·잘한 점·집에서 할 활동만 보입니다. 선생님이 확인하고 학생마다 공개해야 보호자가 볼 수 있습니다(초안은 보이지 않음).'),
      ex.released ? null : h('p', { class: 'small', id: 'pr-need-release' }, '학생에게 먼저 공개하세요. 안내문 초안을 만들고 고치는 것은 지금도 됩니다.'),
      have.some(({ sid }) => data[sid].published) && !ex.released ? h('p', { class: 'small warn', id: 'pr-early' }, '학생에게는 아직 공개하지 않았는데 보호자에게 먼저 공개된 안내문이 있습니다. "고른 학생 공개 취소"로 거두거나 학생 결과를 공개하세요.') : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: `btn${ex.released && !have.length ? ' primary' : ''}`, id: 'pr-make', disabled: !missing.length, onclick: (e) => make(e.currentTarget, missing, false) },
          have.length ? `새로 채점된 ${missing.length}명 초안 만들기` : '보호자 안내문 초안 만들기'),
        h('button', { type: 'button', class: `btn${ex.released && have.length ? ' primary' : ''}`, id: 'pr-pub', disabled: !ex.released, onclick: (e) => publish(e.currentTarget, true) }, '고른 학생 공개'),
        h('button', { type: 'button', class: 'btn ghost', id: 'pr-unpub', onclick: (e) => publish(e.currentTarget, false) }, '고른 학생 공개 취소'),
        have.some(({ sid }) => look(data[sid]).length) ? h('button', { type: 'button', class: 'btn ghost', id: 'pr-open-look', onclick: (e) => keepView(() => { have.forEach(({ sid }) => { if (look(data[sid]).length) open.add(sid); }); draw(); }, e.currentTarget) }, `확인 필요 ${have.filter(({ sid }) => look(data[sid]).length).length}명 펼치기`) : null,
        have.length ? h('button', { type: 'button', class: 'btn ghost', onclick: (e) => keepView(() => { const all = have.every(({ sid }) => picked.has(sid)); have.forEach(({ sid }) => (all ? picked.delete(sid) : picked.add(sid))); draw(); }, e.currentTarget) }, '전체 선택/해제') : null),
      have.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'roster', id: 'pr-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '번호'), h('th', {}, '점수'), h('th', {}, '한 줄 요약(보호자 화면 맨 위)'), h('th', {}, '확인'), h('th', {}, '상태'), h('th', {}, ''))),
        h('tbody', {}, have.map(({ sid }) => {
          const r = data[sid];
          return h('tr', { 'data-sid': sid },
            h('td', {}, h('input', { type: 'checkbox', 'aria-label': `${nm(sid)} 선택`, checked: picked.has(sid), onchange: (e) => { if (e.target.checked) picked.add(sid); else picked.delete(sid); } })),
            h('td', {}, nm(sid)),
            h('td', {}, r.score?.max > 0 ? `${r.score.got}/${r.score.max}` : '-'),
            h('td', { class: 'small pr-sumcell' }, parentSummary(r) || '-'),
            h('td', {}, look(r).length ? h('span', { class: 'badge warn', title: look(r).join(' · ') }, '확인 필요') : h('span', { class: 'muted small' }, '바로 공개 가능')),
            h('td', {}, h('span', { class: `badge${r.published ? ' ok' : ''}` }, r.published ? '공개 중' : '초안')),
            h('td', {}, h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => { const opening = !open.has(sid); keepView(() => { if (open.has(sid)) open.delete(sid); else open.add(sid); draw(); }, e.currentTarget); if (opening) showEditor(sid); } }, open.has(sid) ? '접기' : '확인·수정')));
        })))) : h('p', { class: 'muted' }, c.list.length ? '아직 초안이 없습니다.' : '채점할 답안이 없습니다.'),
      // 펼친 학생의 편집 칸은 표 밖에 둔다(좁은 화면에서 표가 넘치지 않게)
      ...have.filter(({ sid }) => open.has(sid)).map(({ sid }) => h('div', { class: 'card inner', 'data-id': `pr-ed-${sid}` }, h('h4', {}, `${nm(sid)} 안내문`), editor(sid, data[sid])))));
  }
  draw();
  return { el: box, draw, showEditor };
}
