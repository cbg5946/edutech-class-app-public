// 퀴즈 문제 세트 편집 화면(교사): 제목·학년·과목·단원, 문제 직접 쓰기·고치기, 지도서로 문제 만들기. 설계: STAGE19.md
import { h } from '../../core/ui.js';
import { GRADES, SUBJECTS, SEC_OPTIONS, SEC_DEFAULT, MAX_Q, TITLE_MAX, TEXT_MAX, CHOICE_MAX, EXPLAIN_MAX, SHAPES, normQuestion } from './model.js';
import { openGenerate } from './gen.js';

export const blankQuestion = (type = 'mc', sec = SEC_DEFAULT) => ({ type, text: '', choices: type === 'ox' ? ['O', 'X'] : ['', '', '', ''], answer: 0, sec, explain: '' });

/**
 * 편집 화면을 el 안에 그린다. set: { id?, title, grade, subject, unit, questions }
 * onSave(set) → Promise, onStart(set), onCancel()
 */
export function mountEditor(el, ctx, set, { onSave, onStart, onCancel }) {
  const st = {
    id: set.id || null, title: set.title || '', grade: set.grade || 3, subject: set.subject || '', unit: set.unit || '',
    sec: SEC_DEFAULT, questions: (set.questions || []).map((q) => ({ ...q })),
  };
  const msg = h('p', { class: 'form-error', role: 'alert', 'data-test': 'qz-edit-msg' });
  const listEl = h('div', { class: 'qz-qlist', 'data-test': 'qz-qlist' });
  const count = h('p', { class: 'muted small', 'data-test': 'qz-qcount' });

  const move = (i, d) => { const j = i + d; if (j < 0 || j >= st.questions.length) return; [st.questions[i], st.questions[j]] = [st.questions[j], st.questions[i]]; drawList(); };

  function card(q, i) {
    const text = h('textarea', { rows: '2', maxLength: String(TEXT_MAX), placeholder: '문제', 'aria-label': `${i + 1}번 문제`, 'data-test': 'qz-q-text', oninput: (e) => { q.text = e.target.value; } });
    text.value = q.text;
    const type = h('select', { 'aria-label': '문제 종류', 'data-test': 'qz-q-type', onchange: (e) => {
      q.type = e.target.value;
      q.choices = q.type === 'ox' ? ['O', 'X'] : ['', '', '', ''];
      q.answer = 0;
      drawList();
    } }, h('option', { value: 'mc', selected: q.type === 'mc' }, '4지선다'), h('option', { value: 'ox', selected: q.type === 'ox' }, 'O/X'));
    const sec = h('select', { 'aria-label': '제한 시간', onchange: (e) => { q.sec = Number(e.target.value); } }, ...SEC_OPTIONS.map((s) => h('option', { value: String(s), selected: s === q.sec }, `${s}초`)));
    const choices = q.choices.map((c, k) => {
      const radio = h('input', { type: 'radio', name: `ans-${i}`, checked: q.answer === k, 'aria-label': `${k + 1}번 보기가 정답`, 'data-test': 'qz-q-ans', onchange: () => { q.answer = k; } });
      const inp = q.type === 'ox' ? h('span', { class: 'qz-ox' }, c)
        : h('input', { type: 'text', maxLength: String(CHOICE_MAX), value: c, placeholder: `보기 ${k + 1}`, 'aria-label': `보기 ${k + 1}`, 'data-test': 'qz-q-choice', oninput: (e) => { q.choices[k] = e.target.value; } });
      return h('label', { class: 'qz-choice-row' }, radio, h('span', { class: `qz-shape c${k}` }, q.type === 'ox' ? '' : SHAPES[k]), inp);
    });
    const explain = h('input', { type: 'text', maxLength: String(EXPLAIN_MAX), value: q.explain || '', placeholder: '해설 (선택, 정답 공개 때 교사 화면에만 보임)', 'aria-label': '해설', oninput: (e) => { q.explain = e.target.value; } });
    return h('section', { class: `qz-qcard${q._ai ? ' ai' : ''}`, 'data-test': 'qz-qcard' },
      h('div', { class: 'row qz-qhead' }, h('strong', {}, `${i + 1}번`), q._ai ? h('span', { class: 'qz-ai', title: 'AI가 만든 초안입니다. 정답과 내용을 확인하세요' }, 'AI 초안') : null,
        h('span', { class: 'spacer' }), type, sec,
        h('button', { type: 'button', class: 'btn ghost small', 'aria-label': '위로', onclick: () => move(i, -1) }, '↑'),
        h('button', { type: 'button', class: 'btn ghost small', 'aria-label': '아래로', onclick: () => move(i, 1) }, '↓'),
        h('button', { type: 'button', class: 'btn ghost small danger', 'data-test': 'qz-q-del', onclick: () => { st.questions.splice(i, 1); drawList(); } }, '삭제')),
      text, ...choices, explain);
  }
  function drawList() {
    listEl.replaceChildren(...st.questions.map(card));
    count.textContent = `문제 ${st.questions.length}/${MAX_Q}개${st.questions.some((q) => q._ai) ? ' · "AI 초안"은 정답과 내용을 확인한 뒤 쓰세요' : ''}`;
    addMc.disabled = addOx.disabled = genBtn.disabled = st.questions.length >= MAX_Q;
  }
  const add = (type) => { if (st.questions.length >= MAX_Q) return; st.questions.push(blankQuestion(type, st.sec)); drawList(); listEl.lastChild?.querySelector('textarea')?.focus(); };
  const addMc = h('button', { type: 'button', class: 'btn', 'data-test': 'qz-add-mc', onclick: () => add('mc') }, '＋ 4지선다');
  const addOx = h('button', { type: 'button', class: 'btn', 'data-test': 'qz-add-ox', onclick: () => add('ox') }, '＋ O/X');
  const genBtn = h('button', { type: 'button', class: 'btn primary', 'data-test': 'qz-gen-open', onclick: () => openGenerate(ctx, {
    grade: st.grade, subject: st.subject, unit: st.unit,
    getExisting: () => st.questions,
    onAdd: (list) => { st.questions.push(...list.slice(0, MAX_Q - st.questions.length)); drawList(); },
  }) }, '지도서로 문제 만들기');

  const title = h('input', { type: 'text', maxLength: String(TITLE_MAX), value: st.title, placeholder: '문제 세트 이름 (예: 물의 순환)', 'aria-label': '이름', 'data-test': 'qz-title', oninput: (e) => { st.title = e.target.value; } });
  const grade = h('select', { 'aria-label': '학년', 'data-test': 'qz-grade', onchange: (e) => { st.grade = Number(e.target.value); } }, ...GRADES.map((g) => h('option', { value: String(g), selected: g === st.grade }, `${g}학년`)));
  const subject = h('select', { 'aria-label': '과목', 'data-test': 'qz-subject', onchange: (e) => { st.subject = e.target.value; } }, h('option', { value: '' }, '과목 선택'), ...SUBJECTS.map((s) => h('option', { value: s, selected: s === st.subject }, s)));
  const unit = h('input', { type: 'text', maxLength: '40', value: st.unit, placeholder: '단원 (예: 3. 물의 여행)', 'aria-label': '단원', 'data-test': 'qz-unit', oninput: (e) => { st.unit = e.target.value; } });
  const defSec = h('select', { 'aria-label': '새 문제 제한 시간' }, ...SEC_OPTIONS.map((s) => h('option', { value: String(s), selected: s === st.sec }, `${s}초`)));
  defSec.addEventListener('change', () => { st.sec = Number(defSec.value); });

  /** 저장할 모양으로 검사. 틀리면 메시지를 보여 주고 null */
  function collect() {
    const title = st.title.replace(/\s+/g, ' ').trim();
    if (!title) { msg.textContent = '문제 세트 이름을 적어 주세요.'; return null; }
    const questions = []; const bad = [];
    st.questions.forEach((q, i) => { const n = normQuestion(q); if (n) questions.push(n); else bad.push(i + 1); });
    if (bad.length) { msg.textContent = `${bad.join('·')}번 문제를 확인하세요. 문제 글이 있고, 4지선다는 보기 4개가 모두 채워지고 서로 달라야 합니다.`; return null; }
    if (!questions.length) { msg.textContent = '문제를 하나 이상 넣어 주세요.'; return null; }
    msg.textContent = '';
    return { id: st.id, title: title.slice(0, TITLE_MAX), grade: st.grade, subject: st.subject, unit: st.unit.trim().slice(0, 40), questions };
  }
  const run = (fn) => async (ev) => {
    const data = collect();
    if (!data) return;
    const b = ev.currentTarget; b.disabled = true;
    try { await fn(data); } catch (e) { ctx.reportError?.(e, '퀴즈 저장'); } finally { b.disabled = false; }
  };

  el.replaceChildren(h('div', { class: 'qz-editor' },
    h('div', { class: 'row' }, h('h2', {}, st.id ? '문제 세트 고치기' : '새 문제 세트'), h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'btn ghost', onclick: onCancel }, '← 목록')),
    title, h('div', { class: 'row' }, grade, subject, unit),
    h('div', { class: 'row qz-addrow' }, addMc, addOx, genBtn, h('label', { class: 'small' }, '새 문제 제한 시간 ', defSec)),
    count, listEl, msg,
    h('div', { class: 'row ev-actions' }, h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', 'data-test': 'qz-save', onclick: run(onSave) }, '저장'),
      h('button', { type: 'button', class: 'btn primary', 'data-test': 'qz-save-start', onclick: run(onStart) }, '저장하고 시작'))));
  drawList();
}
