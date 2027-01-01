// 학습지 풀기 #/ws/{wid} (학생). 교사가 열면 편집 화면으로.
// 화면 = 자료(PDF)를 한 쪽씩 크게(core/pdfview.js) + 오른쪽 위 고정 버튼으로 여닫는 떠 있는 답안 창(새 창 아님).
// 입력이 멈추고 3초 뒤 임시저장(draft), "제출하기"로 제출하면 학습지 목록으로 나간다. 마감 전에는 다시 열어 고쳐 낼 수 있다.
// 돌려받으면 문항별 점수·피드백·정답(객관식·단답형)과 정답/오답/미제출 구분을 보여 준다.
import { h, kids, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { getWorksheet, getMySubmission, getMyResult, saveMySubmission } from './data.js';
import { isOpen, shuffledOrder, emptyNumbers, previewUrl, dueLabel, TYPES, numberLabels, penAllowed, CHOICE_MARKS } from './model.js';
import { penPad, penView, isPen } from '../../core/pen.js';
import { matchWidget } from './match.js';
import { materialViewer } from '../../core/pdfview.js';
import { verdictOf, VERDICTS } from '../../core/grading.js';
import { ask } from '../../core/ask.js';

const SAVE_DELAY = 3000;

export async function worksheetSolvePage(el, { id }, ctx) {
  if (ctx.role === 'teacher') return go(`#/ws/${id}/edit`);
  setTitle('학습지');
  let ws;
  let sub;
  let result;
  try {
    ws = await getWorksheet(ctx, id);
    if (ws) [sub, result] = await Promise.all([getMySubmission(ctx, id), getMyResult(ctx, id)]);
  } catch (e) {
    if (e.code === 'permission-denied') ws = null; else return ctx.reportError(e, '학습지 불러오기');
  }
  if (!ws) {
    el.append(h('section', { class: 'card' }, h('h2', {}, '열 수 없는 학습지입니다'), h('a', { class: 'btn', href: '#/ws' }, '학습지 목록으로')));
    return;
  }
  setTitle(ws.title);
  const answers = { ...(sub?.answers || {}) };
  let status = sub?.status || null;
  let timer = null;
  let saving = Promise.resolve();
  const open = () => isOpen(ws) && status !== 'locked' && !result?.released;

  const saveState = h('span', { class: 'muted small', id: 'save-state', role: 'status' });
  const submitBtn = h('button', { type: 'button', class: 'btn primary big', onclick: () => submit() }, '제출하기');

  function stamp(text) {
    const d = new Date();
    saveState.textContent = `${text} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  async function write(next) {
    await saving;
    saving = saveMySubmission(ctx, id, answers, next).then(() => { status = next; });
    return saving;
  }

  function changed() {
    saveState.textContent = '입력 중…';
    clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      try {
        // 제출한 뒤 고치면 다시 '작성 중'이 된다(마감 전에 다시 제출)
        await write('draft');
        stamp('저장됨');
        drawStatus();
      } catch (e) { handleWriteError(e, '임시저장'); }
    }, SAVE_DELAY);
  }

  function handleWriteError(e, where) {
    if (e.code === 'permission-denied') {
      ctx.toast('마감되었거나 선생님이 잠가서 더 고칠 수 없습니다.', { type: 'warn', ms: 5000 });
      ws.closed = true;
      refresh();
    } else ctx.reportError(e, where);
  }

  async function submit() {
    clearTimeout(timer);
    timer = null;
    const empty = emptyNumbers(ws.questions, answers);
    if (empty.length && !(await ask(`${empty.join(', ')}번이 비었습니다. 그래도 제출할까요?`, { ok: '제출' }))) return;
    submitBtn.disabled = true;
    try {
      await write('submitted');
      stamp('제출함');
      track('학습지 제출');
      ctx.toast('제출했습니다. 마감 전에는 다시 열어 고쳐서 낼 수 있습니다.');
      go('#/ws');
    } catch (e) { handleWriteError(e, '제출'); } finally { submitBtn.disabled = false; }
  }

  const statusLine = h('p', { class: 'ws-status' });
  const howTo = h('p', { class: 'muted small', id: 'ws-howto', hidden: true }, '쓴 답은 자동으로 저장됩니다. 제출한 뒤에도 마감 전에는 고쳐서 다시 낼 수 있습니다.');
  function drawStatus() {
    const parts = [];
    if (result?.released) parts.push('선생님이 돌려준 결과입니다.');
    else if (status === 'locked') parts.push('선생님이 잠갔습니다. 더 고칠 수 없습니다.');
    else if (!isOpen(ws)) parts.push('마감되었습니다.');
    else if (status === 'submitted') parts.push('제출함 — 마감 전에는 고쳐서 다시 제출할 수 있습니다.');
    else if (status === 'draft') parts.push('작성 중 (자동 저장)');
    if (ws.dueAt && !result?.released) parts.push(dueLabel(ws.dueAt));
    statusLine.textContent = parts.join(' · ');
    statusLine.dataset.status = status || 'none';
    howTo.hidden = !open() || status === 'submitted';   // 제출한 뒤에는 위 상태 줄이 같은 말을 한다
  }

  const labels = numberLabels(ws.questions);
  // 문제 글 칸은 없다(문제는 자료 파일에). 자료 파일 없이 예전에 문제 글만 적어 둔 학습지만 글을 보여 준다.
  const showPrompt = !(ws.files || []).length;
  const mode = {};   // 문항별 쓰기 방식: 'type' | 'pen'

  /** 타이핑 / 펜 고르기. 다른 방식으로 바꾸면 지금 답은 지운다(확인 후) */
  function modeSwitch(q, i, ro) {
    const L = labels[q.id];
    const cur = mode[q.id];
    const pick = async (m) => {
      if (m === cur) return;
      const a = answers[q.id];
      const has = isPen(a) ? !!a.pen : !!String(a ?? '').trim();
      if (has && !(await ask('쓰는 방식을 바꾸면 지금 답이 지워집니다. 바꿀까요?', { ok: '바꾸기', danger: true }))) return;
      mode[q.id] = m;
      answers[q.id] = m === 'pen' ? { pen: '', w: 0, h: 0 } : '';
      changed();
      redrawQuestion(q, i);
    };
    return h('div', { class: 'seg-group small', role: 'group', 'aria-label': `${L}번 쓰는 방식` },
      h('button', { type: 'button', class: `seg${cur === 'type' ? ' on' : ''}`, disabled: ro, 'aria-pressed': String(cur === 'type'), onclick: () => pick('type') }, '타이핑'),
      h('button', { type: 'button', class: `seg${cur === 'pen' ? ' on' : ''}`, disabled: ro, 'aria-pressed': String(cur === 'pen'), onclick: () => pick('pen') }, '펜'));
  }

  function answerEl(q, i) {
    const ro = !open();
    const L = labels[q.id];
    if (q.type === 'group') {
      return h('div', { class: 'card q-card q-group', 'data-q': q.id },
        h('div', { class: 'q-head' }, h('b', {}, `${L}번`)), q.prompt ? h('p', { class: 'q-prompt' }, q.prompt) : null);
    }
    const r = result?.released ? result.perQuestion?.[q.id] : null;
    mode[q.id] ||= isPen(answers[q.id]) ? 'pen' : 'type';
    const usePen = penAllowed(q) && mode[q.id] === 'pen';
    let input;
    if (q.type === 'choice') {
      const cur = new Set(answers[q.id] || []);
      const order = q.shuffle ? shuffledOrder(q.choices.length, `${ctx.sid}${q.id}`) : q.choices.map((_, x) => x);
      input = h('div', { class: 'choice-list', role: q.multi ? 'group' : 'radiogroup', 'aria-label': `${i + 1}번 보기` },
        order.map((ci, pos) => h('button', {
          type: 'button', class: `choice${cur.has(ci) ? ' on' : ''}`, disabled: ro,
          role: q.multi ? 'checkbox' : 'radio', 'aria-checked': String(cur.has(ci)), 'data-choice': ci,
          onclick: () => {
            if (q.multi) { if (cur.has(ci)) cur.delete(ci); else cur.add(ci); } else { cur.clear(); cur.add(ci); }
            answers[q.id] = [...cur].sort((a, b) => a - b);
            changed();
            redrawQuestion(q, i);
          },
        }, h('span', { class: 'num' }, q.choices[ci] ? `${pos + 1}` : CHOICE_MARKS[pos] || `${pos + 1}`), q.choices[ci] || '')));
      if (q.multi) input.prepend(h('p', { class: 'muted small' }, '알맞은 것을 모두 고르세요.'));
    } else if (q.type === 'match') {
      const order = q.shuffle !== false ? shuffledOrder(q.right.length, `${ctx.sid}${q.id}`) : null;
      input = matchWidget({ q, value: answers[q.id], order, readOnly: ro, label: `${L}번`,
        onChange: (pairs) => { answers[q.id] = pairs; changed(); } });
    } else if (usePen || (ro && isPen(answers[q.id]))) {
      const kind = q.type === 'essay' ? 'essay' : 'short';
      input = h('div', {},
        q.type === 'essay' ? h('p', { class: 'muted small' }, '답에 이름을 쓰지 마세요.') : null,
        ro ? penView(answers[q.id], `${L}번 펜 답`) : penPad({ value: answers[q.id], kind, label: `${L}번 펜 답`,
          onChange: (v) => { answers[q.id] = v; changed(); },
          onFull: () => ctx.toast('더 쓸 수 없습니다. 한 획 지우기로 정리해 주세요.', { type: 'warn' }) }));
    } else if (q.type === 'short') {
      input = h('input', { type: 'text', value: isPen(answers[q.id]) ? '' : answers[q.id] || '', maxlength: '200', disabled: ro, 'aria-label': `${L}번 답` });
      input.addEventListener('input', () => { answers[q.id] = input.value; changed(); });
    } else {
      const max = q.maxLength || 500;
      const count = h('span', { class: 'muted small' });
      const ta = h('textarea', { rows: '6', maxlength: String(max), disabled: ro, 'aria-label': `${L}번 답` });
      ta.value = isPen(answers[q.id]) ? '' : answers[q.id] || '';
      const upd = () => { count.textContent = `${[...ta.value].length} / ${max}자`; };
      ta.addEventListener('input', () => { answers[q.id] = ta.value; upd(); changed(); });
      upd();
      input = h('div', {}, h('p', { class: 'muted small' }, '답에 이름을 쓰지 마세요.'), ta, count);
    }
    const v = r ? verdictOf(answers[q.id], r) : null;
    const feedback = r ? h('div', { class: `q-result v-${v}${r.score === r.max ? ' full' : ''}` },
      h('b', {}, `${VERDICTS[v].icon} ${VERDICTS[v].text}`),
      h('span', {}, r.score == null ? ' · 채점 안 됨' : ` · ${r.score} / ${r.max}점`),
      v === 'blank' ? h('span', { class: 'muted' }, ' · 답을 내지 않았습니다') : null,
      r.correct ? h('span', {}, ` · 정답: ${r.correct}`) : null,
      r.penText ? h('span', { class: 'muted' }, ` · 읽은 답: ${r.penText}`) : null,
      r.feedback ? h('p', {}, r.feedback) : null) : null;
    return h('div', { class: `card q-card${q.sub ? ' q-sub' : ''}`, 'data-q': q.id },
      h('div', { class: 'q-head' }, h('b', {}, `${L}번`), h('span', { class: 'badge' }, TYPES[q.type]), h('span', { class: 'muted small' }, `${q.points}점`),
        penAllowed(q) && !ro ? modeSwitch(q, i, ro) : null),
      showPrompt && q.prompt ? h('p', { class: 'q-prompt' }, q.prompt) : null, input, feedback);
  }

  const qBox = h('div', { id: 'solve-questions' });
  function redrawQuestion(q, i) {
    const old = qBox.querySelector(`[data-q="${q.id}"]`);
    old?.replaceWith(answerEl(q, i));
  }

  // ----- 화면 틀 (한 번만 만들고 refresh()로 고친다) -----
  const totalEl = h('p', { class: 'total', hidden: true });
  const tallyEl = h('p', { class: 'tally', hidden: true });
  const head = h('section', { class: 'card ws-solve-head' },
    h('div', { class: 'section-head' }, h('h2', {}, ws.title)),
    ws.intro ? h('p', { class: 'ws-intro' }, ws.intro) : null, totalEl, tallyEl, statusLine);
  const viewer = (ws.files || []).length ? materialViewer(ctx, ws.files, { key: `ws-${id}`, wid: id }) : null;
  const OPEN_KEY = `ans-open:${id}`;
  let panelOpen = !viewer || sessionStorage.getItem(OPEN_KEY) === '1';
  const fab = h('button', { type: 'button', class: 'ans-fab', id: 'ans-toggle', 'aria-controls': 'ans-panel', 'aria-expanded': 'false', onclick: () => setPanel(!panelOpen) });
  const savebar = h('div', { class: 'ans-foot' }, saveState, submitBtn);
  const panel = h('aside', { class: 'ans-panel', id: 'ans-panel', 'aria-label': '답안 창' },
    h('div', { class: 'ans-head' }, h('b', {}, '내 답'),
      h('button', { type: 'button', class: 'btn small ghost', 'aria-label': '답안 창 닫기', onclick: () => setPanel(false) }, '✕ 닫기')),
    h('div', { class: 'ans-body' }, howTo, qBox), savebar);

  function setPanel(on) {
    panelOpen = on;
    sessionStorage.setItem(OPEN_KEY, on ? '1' : '0');
    panel.hidden = !on;
    fab.setAttribute('aria-expanded', String(on));
    fab.textContent = on ? '✕ 닫기' : (result?.released ? '결과' : '답');
    fab.classList.toggle('on', on);
  }

  /** 문항 칸·상태·제출 줄을 다시 그린다(창을 여닫은 상태는 그대로) */
  function refresh() {
    qBox.replaceChildren(...(ws.questions || []).map(answerEl));
    totalEl.hidden = !result?.released;
    totalEl.textContent = result?.released ? `총점 ${result.score} / ${result.max}점` : '';
    // 돌려받은 뒤: 정답·오답·미제출 개수
    const t = { correct: 0, partial: 0, wrong: 0, blank: 0 };
    if (result?.released) {
      for (const q of ws.questions || []) {
        if (q.type === 'group') continue;
        const v = verdictOf(answers[q.id], result.perQuestion?.[q.id]);
        if (v in t) t[v] += 1;
      }
    }
    tallyEl.hidden = !result?.released;
    tallyEl.textContent = result?.released ? `정답 ${t.correct} · 오답 ${t.wrong} · 미제출 ${t.blank}${t.partial ? ` · 일부 정답 ${t.partial}` : ''}` : '';
    savebar.hidden = !open();
    drawStatus();
    setPanel(panelOpen);
  }

  el.replaceChildren(...kids(head, viewer?.el, fab, panel));
  refresh();
  return () => {
    viewer?.destroy();
    // 화면을 떠날 때 저장 안 된 입력이 있으면 바로 저장
    if (timer) { clearTimeout(timer); write(status === 'submitted' ? 'draft' : status || 'draft').catch(() => {}); }
  };
}
