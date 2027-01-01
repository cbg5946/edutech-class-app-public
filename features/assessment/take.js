// 단원평가 응시 #/exam/{eid} (학생, 태블릿 우선). 교사가 열면 구성 화면으로.
// 한 화면에 한 문제, 큰 글자와 큰 선택지. 고를 때마다 바로 저장하고, 다시 들어오면 이어서 푼다.
// 문제별 풀이 시간·답을 바꾼 횟수를 기록하지만 학생에게는 보이지 않는다(교사 분석의 참고용).
// 제한 시간은 표시만 하고 강제로 닫지 않는다. 제출 전 확인 화면을 거친다. 제출 뒤에는 "제출 완료"만, 선생님이 공개하면 결과를 본다.
import { mathText } from '../../core/mathtext.js';
import { fold } from '../../core/fold.js';
import { h, kids, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { getExam, getMyAttempt, getMyExamResult, startAttempt, saveAttempt, saveRedo } from './data.js';
import { examState, remainingMs, clock, LEVELS, CHOICE_MARKS, reviewPlaces, pageText, REF_NOTE, redoOf } from './model.js';
import { periodLabel } from './list.js';
import { figEl } from './fig.js';

// 학생에게 보이는 말: 오개념·판정 이름 대신 중립적인 말
const SAY = { correct: '맞았어요', partial: '거의 맞았어요', mis: '다시 살펴봐요', slip: '다시 살펴봐요', blank: '풀지 않았어요' };

export async function examTakePage(el, { id }, ctx) {
  if (ctx.role === 'teacher') return go(`#/exam/${id}/edit`);
  setTitle('단원평가');
  let ex; let at; let res;
  try {
    ex = await getExam(ctx, id);
    if (ex) [at, res] = await Promise.all([getMyAttempt(ctx, id), getMyExamResult(ctx, id)]);
  } catch (e) {
    if (e.code === 'permission-denied') ex = null; else return ctx.reportError(e, '단원평가 불러오기');
  }
  if (!ex) { el.append(h('section', { class: 'card' }, h('h2', {}, '열 수 없는 단원평가입니다'), h('a', { href: '#/exam' }, '목록으로'))); return; }
  setTitle(ex.title);
  const card = (...c) => el.replaceChildren(h('section', { class: 'card exam-take' }, h('h2', {}, ex.title), ...c, h('a', { class: 'btn ghost', href: '#/exam' }, '목록으로')));

  const redo = redoOf(at);
  if (redo?.status === 'open' && examState(ex) === 'open') return solve(el, ex, at, ctx, redo);   // 선생님이 고른 문항만 다시 풀기(마감 전에만. 마감하면 풀 수 없고 처음 답이 그대로 쓰인다)
  if (res?.released) return resultView(el, ex, res);
  if (redo?.status === 'submitted') return card(h('p', { class: 'big-msg' }, '다시 풀기 제출 완료'), h('p', { class: 'muted' }, '선생님이 확인할 거예요.'));
  if (at && at.status !== 'draft') return card(h('p', { class: 'big-msg' }, '제출 완료'), h('p', { class: 'muted' }, '선생님이 확인한 뒤 결과를 보여 줄 거예요.'));
  const st = examState(ex);
  if (st === 'wait') return card(h('p', { class: 'big-msg' }, '아직 시작 전이에요'), h('p', { class: 'muted' }, periodLabel(ex)));
  if (st !== 'open') return card(h('p', { class: 'big-msg' }, '마감되었어요'), at ? h('p', { class: 'muted' }, '푼 답은 선생님께 전달됩니다.') : null);

  if (!at) {
    let stop = null;
    const btn = h('button', { type: 'button', class: 'btn primary big', id: 'ex-start', onclick: async () => {
      btn.disabled = true;
      try { at = await startAttempt(ctx, id); track('단원평가 시작'); stop = solve(el, ex, at, ctx); } catch (e) { btn.disabled = false; failed(e); }
    } }, '시작하기');
    card(h('p', { class: 'big-msg' }, `${(ex.items || []).length}문제 · ${ex.limitMin}분`),
      h('p', {}, '한 화면에 한 문제씩 나와요. 고른 답은 바로 저장돼요. 다 풀면 "제출하기"를 눌러요.'), btn);
    return () => stop?.();
  }
  return solve(el, ex, at, ctx);

  function failed(e) {
    if (e.code === 'permission-denied') ctx.toast('지금은 풀 수 없어요. 마감되었을 수 있어요.', { type: 'warn', ms: 5000 });
    else ctx.reportError(e, '단원평가 시작');
  }
}

/** redo(다시 풀기)가 있으면 고른 문항만 풀고, 답은 원래 답과 따로 저장한다 */
function solve(el, ex, at, ctx, redo = null) {
  const items = redo ? (ex.items || []).filter((x) => redo.ids.includes(x.id)) : (ex.items || []);
  const answers = { ...((redo ? redo.answers : at.answers) || {}) };
  const log = Object.fromEntries(Object.entries((redo ? redo.log : at.log) || {}).map(([k, v]) => [k, { ms: v.ms || 0, ch: v.ch || 0 }]));
  let cur = Math.max(0, items.findIndex((x) => answers[x.id] == null));   // 이어 풀기: 안 푼 첫 문제부터
  let shownAt = Date.now();
  let saving = Promise.resolve();
  let closed = false;
  let confirmMode = false;

  const saveState = h('span', { class: 'muted small', role: 'status', id: 'ex-save-state' });
  const timeEl = h('span', { class: 'ex-clock', id: 'ex-clock', 'aria-live': 'off' });
  const body = h('div', { class: 'ex-body' });
  const dots = h('div', { class: 'ex-dots', role: 'navigation', 'aria-label': '문제 번호' });

  function tickTime() {
    const left = redo ? null : remainingMs(at.startedAt, ex.limitMin);
    if (left == null) { timeEl.textContent = ''; return; }
    timeEl.textContent = left >= 0 ? `남은 시간 ${clock(left)}` : '시간이 지났어요. 다 풀었으면 제출하세요.';
    timeEl.classList.toggle('over', left < 0);
  }
  const timer = setInterval(tickTime, 1000);
  tickTime();

  /** 지금 문제에 머문 시간을 기록에 더한다 */
  function addTime() {
    const iid = items[cur]?.id;
    if (!iid || confirmMode) return;
    const now = Date.now();
    (log[iid] ||= { ms: 0, ch: 0 }).ms += Math.min(now - shownAt, 30 * 60000);   // 화면을 켜 둔 채 자리를 비운 경우 한 번에 30분까지만
    shownAt = now;
  }

  async function persist(status = 'draft') {
    if (closed) return false;
    await saving.catch(() => {});
    saveState.textContent = '저장 중…';
    saving = (redo ? saveRedo : saveAttempt)(ctx, ex.id, { answers, log, status });
    try {
      await saving;
      saveState.textContent = '저장됨';
      return true;
    } catch (e) {
      if (e.code === 'permission-denied') {
        closed = true;
        saveState.textContent = '';
        ctx.toast(redo ? '선생님이 다시 풀기를 닫아서 더 고칠 수 없어요.' : '마감되어 더 고칠 수 없어요.', { type: 'warn', ms: 5000 });
        draw();
      } else {
        saveState.textContent = '저장 안 됨 — 인터넷 연결을 확인하세요';
        ctx.reportError(e, '단원평가 저장');
      }
      return false;
    }
  }

  function pick(ci) {
    if (closed) return;
    const iid = items[cur].id;
    if (answers[iid] === ci) return;
    if (answers[iid] != null) (log[iid] ||= { ms: 0, ch: 0 }).ch += 1;
    answers[iid] = ci;
    addTime();
    draw();
    persist();
  }

  function moveTo(i) {
    addTime();
    confirmMode = false;
    cur = Math.max(0, Math.min(items.length - 1, i));
    shownAt = Date.now();
    draw();
    persist();   // 풀이 시간 기록
    body.querySelector('.ex-prompt')?.focus();
  }

  async function submit(btn) {
    btn.disabled = true;
    if (await persist('submitted')) {
      closed = true;   // 화면을 나갈 때 다시 'draft'로 저장하지 않게
      track('단원평가 제출');
      clearInterval(timer);
      el.replaceChildren(h('section', { class: 'card exam-take' }, h('h2', {}, ex.title),
        h('p', { class: 'big-msg' }, redo ? '다시 풀기 제출 완료' : '제출 완료'), h('p', { class: 'muted' }, redo ? '선생님이 확인할 거예요.' : '선생님이 확인한 뒤 결과를 보여 줄 거예요.'),
        h('a', { class: 'btn', href: '#/exam' }, '목록으로')));
    } else btn.disabled = false;
  }

  function drawDots() {
    dots.replaceChildren(...items.map((x, i) => h('button', {
      type: 'button', class: `ex-dot${answers[x.id] != null ? ' done' : ''}${i === cur && !confirmMode ? ' cur' : ''}`,
      'aria-label': `${i + 1}번${answers[x.id] != null ? ' 풀었음' : ' 안 풀었음'}`, 'aria-current': i === cur && !confirmMode ? 'step' : null,
      onclick: () => moveTo(i),
    }, String(i + 1))));
  }

  function draw() {
    drawDots();
    if (confirmMode) {
      const empty = items.map((x, i) => (answers[x.id] == null ? i + 1 : null)).filter(Boolean);
      body.replaceChildren(h('div', { class: 'ex-confirm', id: 'ex-confirm' },
        h('p', { class: 'big-msg' }, '제출할까요?'),
        empty.length ? h('p', { class: 'warn-text' }, `아직 안 푼 문제: ${empty.join(', ')}번`) : h('p', {}, '모든 문제를 풀었어요.'),
        h('p', { class: 'muted' }, '제출하면 답을 바꿀 수 없어요.'),
        h('div', { class: 'row ex-nav-row' },
          h('button', { type: 'button', class: 'btn big', onclick: () => moveTo(empty.length ? empty[0] - 1 : items.length - 1) }, empty.length ? '안 푼 문제로' : '돌아가기'),
          h('button', { type: 'button', class: 'btn primary big', id: 'ex-submit', disabled: closed, onclick: (e) => submit(e.currentTarget) }, '제출하기'))));
      return;
    }
    const q = items[cur];
    const a = answers[q.id];
    body.replaceChildren(...kids(
      h('p', { class: 'ex-count' }, `${cur + 1} / ${items.length}`),
      q.passage || q.passageFigure ? h('div', { class: 'ex-passage', id: 'ex-passage' }, q.passageTitle ? h('p', { class: 'ex-passage-title' }, q.passageTitle) : null,
        q.passage ? h('div', {}, mathText(q.passage)) : null, figEl(q.passageFigure)) : null,
      h('p', { class: 'ex-prompt', tabindex: '-1' }, mathText(q.prompt)),
      figEl(q.figure, 'ex-qfig'),
      h('div', { class: 'choice-list ex-choices', role: 'radiogroup', 'aria-label': `${cur + 1}번 보기` },
        q.choices.map((t, ci) => h('button', {
          type: 'button', class: `choice ex-choice${a === ci ? ' on' : ''}`, role: 'radio', 'aria-checked': String(a === ci), disabled: closed, 'data-choice': ci,
          onclick: () => pick(ci),
        }, h('span', { class: 'num' }, CHOICE_MARKS[ci] || ci + 1), h('span', {}, mathText(t), figEl(q.choiceFigs?.[ci], 'ex-cfig'))))),
      h('div', { class: 'row ex-nav-row' },
        h('button', { type: 'button', class: 'btn big', id: 'ex-prev', disabled: cur === 0, onclick: () => moveTo(cur - 1) }, '이전'),
        cur < items.length - 1
          ? h('button', { type: 'button', class: 'btn primary big', id: 'ex-next', onclick: () => moveTo(cur + 1) }, '다음')
          : h('button', { type: 'button', class: 'btn primary big', id: 'ex-finish', onclick: () => { addTime(); confirmMode = true; persist(); draw(); } }, '제출하기'))));
  }

  // 다른 화면으로 나가거나 탭을 숨기면 풀이 시간을 기록한다
  const onHide = () => { if (document.visibilityState === 'hidden') { addTime(); persist(); } else shownAt = Date.now(); };
  document.addEventListener('visibilitychange', onHide);

  el.replaceChildren(h('section', { class: 'card exam-take' },
    h('div', { class: 'section-head' }, h('h2', {}, ex.title), timeEl),
    redo ? h('p', { class: 'muted', id: 'ex-redo-note' }, `선생님이 고른 ${items.length}문제를 다시 풀어요. 처음에 낸 답은 그대로 남아 있어요.`) : null,
    dots, body, h('div', { class: 'row' }, saveState)));
  draw();
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onHide);
    if (!closed && !confirmMode) { addTime(); persist(); }
  };
}

/** 다시 볼 곳: 맞히지 못한 문항의 차시와 교과서 쪽(차시를 단 문항이 없으면 없음) */
function reviewBox(view) {
  const places = reviewPlaces(view, Infinity);
  if (!places.length) return null;
  return h('div', { class: 'ex-review', id: 'ex-review' }, h('h3', {}, '교과서에서 다시 살펴봐요'),
    h('ul', {}, places.map((x) => h('li', {}, x.lesson, pageText(x.page) ? h('span', { class: 'muted' }, ` (${pageText(x.page)})`) : null))));
}

/** 공개된 결과: 점수와 성취기준별 수준(학생용 말), 문제별 문제·내 답·정답과 "이 점을 확인해 봐요"·해설. 순위·비교 없음 */
function resultView(el, ex, res) {
  const shownCrit = (res.crit || []).filter((c) => !c.ref && LEVELS[c.level]);
  const refCrit = (res.crit || []).filter((c) => c.ref);   // 푼 문항이 적어 수준을 정하지 않은 성취기준은 따로 알린다
  const byId = new Map((ex.items || []).map((q) => [q.id, q]));
  /** 고른 답·정답 한 줄. 예전에 채점한 결과(pick·ans 없음)에는 나오지 않는다 */
  const answer = (q, i, name, cls) => h('p', { class: cls }, h('span', { class: 'muted small' }, `${name}: `),
    i == null ? '고르지 않았어요' : [`${CHOICE_MARKS[i] || i + 1} `, mathText(q.choices?.[i] || ''), figEl(q.choiceFigs?.[i], 'ex-cfig')]);
  const question = (v) => {
    const q = byId.get(v.id);
    if (!q) return [];
    return [h('p', { class: 'ex-rq' }, mathText(q.prompt)), figEl(q.figure, 'ex-qfig'),
      ...(v.ans === undefined ? [] : [answer(q, v.pick, '내가 고른 답', 'ex-mine'), v.verdict !== 'correct' && v.ans != null ? answer(q, v.ans, '정답', 'ex-ans') : null])];
  };
  el.replaceChildren(h('section', { class: 'card exam-take exam-result', id: 'ex-result' },
    h('h2', {}, ex.title),
    h('p', { class: 'big-msg' }, `${res.score} / ${res.max}점`),
    shownCrit.length ? h('div', { class: 'ex-crit' }, h('h3', {}, '배운 내용별'),
      ...shownCrit.map((c) => h('div', { class: `ex-crit-row lv-${c.level}` },
        h('span', {}, c.text || c.code),
        h('b', {}, LEVELS[c.level]?.s || '')))) : null,
    refCrit.length ? h('div', { class: 'ex-crit', id: 'ex-ref' }, h('h3', {}, REF_NOTE), h('ul', {}, refCrit.map((c) => h('li', {}, c.text || c.code)))) : null,
    ...kids(reviewBox(res.view)),
    fold('문제별', (res.view || []).map((v) => h('div', { class: `ex-q v-${v.verdict}` },
      h('div', { class: 'row' }, h('b', {}, `${v.n}번`), h('span', {}, SAY[v.verdict] || ''), h('span', { class: 'muted small' }, `${v.score}/${v.max}점`)),
      ...kids(
        ...question(v),
        v.verdict !== 'correct' && v.fb ? h('p', {}, h('span', { class: 'muted small' }, '이 점을 확인해 봐요: '), mathText(v.fb)) : null,
        v.explain && v.verdict !== 'correct' ? h('p', { class: 'small' }, h('span', { class: 'muted' }, '풀이: '), mathText(v.explain)) : null))), { key: 'exam-result:q', card: false, open: false }),
    h('a', { class: 'btn ghost', href: '#/exam' }, '목록으로')));
}
