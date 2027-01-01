// 학생 응답 화면 #/story/{rid} 와 #/story, 내 화면 카드. 학생에게는 "우리 반 이야기"라고만 보인다. STAGE12.md 4절.
import { h, kids, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { getRound, openRound, submitAnswers, watchOpenRound } from './data.js';
import { questionTexts, FACES, isPastDue } from './model.js';
import { iconEl } from '../../core/icons.js';
import { PICK_IDS, SELF_IDS, EXTRA_IDS } from './signals.js';

/** 단계 목록: 안내 → 친구 고르기 3 → 소속감·마음 체크 5 → 교실 분위기 4 → 선생님께 */
export const STEPS = ['intro', ...PICK_IDS, 'p4', ...SELF_IDS, ...EXTRA_IDS, 'msg'];

export async function storyIndexPage(el, _p, ctx) {
  setTitle('우리 반 이야기');
  let r = null;
  try { r = await openRound(ctx); } catch (e) { ctx.reportError(e, '우리 반 이야기 읽기'); }
  if (r && !isPastDue(r)) return go(`#/story/${r.id}`);
  el.append(h('section', { class: 'card story' }, h('h2', {}, '우리 반 이야기'), h('p', { class: 'muted' }, '지금 열려 있는 이야기가 없어요.'), h('a', { class: 'btn', href: '#/me' }, '홈으로')));
}

/** 내 화면 카드: 열린 조사가 있을 때만 보인다 */
export function storyCard(ctx) {
  const slot = h('div', { id: 'me-story' });
  const off = watchOpenRound(ctx, (r) => {
    slot.replaceChildren(...kids(r && !isPastDue(r) ? h('section', { class: 'card story-card' },
      h('div', { class: 'section-head' }, h('h2', {}, '우리 반 이야기'),
        h('a', { class: 'btn primary', href: `#/story/${r.id}`, id: 'story-open' }, '이야기하러 가기')),
      h('p', { class: 'muted' }, `${r.title}${r.dueAt ? ` · ${new Date(r.dueAt.toMillis ? r.dueAt.toMillis() : r.dueAt).toLocaleDateString('ko-KR')}까지` : ''}`)) : null));
  });
  return { el: slot, off };
}

export async function storyPage(el, { rid }, ctx) {
  setTitle('우리 반 이야기');
  const box = h('div', { class: 'story', id: 'story' });
  el.append(box);
  let round;
  let settings = {};
  try {
    round = await getRound(ctx, rid);
    settings = (await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'))).data()?.survey || {};
  } catch (e) { round = null; }
  if (!round || round.status !== 'open' || isPastDue(round)) {
    box.append(h('section', { class: 'card' }, h('h2', {}, '우리 반 이야기'), h('p', { class: 'muted' }, '지금은 이야기를 쓸 수 없어요. 마감되었거나 마감일이 지났거나 열려 있지 않아요.'), h('a', { class: 'btn', href: '#/me' }, '홈으로')));
    return;
  }
  const T = questionTexts(round.band);
  const max = round.pickMax || 3;
  const others = (round.candidates || []).filter((c) => c.sid !== ctx.sid).sort((a, b) => a.number - b.number);
  const ans = { picks: { p1: [], p2: [], p3: [] }, belong: null, self: { s1: null, s2: null, s3: null, s4: null }, extra: { x1: null, x2: null, x3: null, x4: null }, talk: false, msg: '' };
  let i = 0;
  let sending = false;
  const showHelp = settings.showHelpLine !== false;

  const nav = (canNext = true) => h('div', { class: 'story-nav' },
    i > 1 ? h('button', { type: 'button', class: 'btn ghost', id: 'story-prev', onclick: () => { i -= 1; draw(); } }, '이전') : h('span'),
    h('button', { type: 'button', class: 'btn primary', id: 'story-next', disabled: !canNext, onclick: () => { i += 1; draw(); } }, STEPS[i] === 'msg' ? '다 썼어요' : '다음'));

  function pickStep(q) {
    const list = ans.picks[q];
    const grid = h('div', { class: 'pick-grid story-picks' });
    const refresh = () => {
      for (const b of grid.children) b.classList.toggle('on', list.includes(b.dataset.sid));
      count.textContent = `${list.length} / ${max}명`;
    };
    const count = h('p', { class: 'muted', id: 'story-count' });
    for (const c of others) {
      grid.append(h('button', { type: 'button', class: 'pick-opt', dataset: { sid: c.sid }, 'aria-pressed': 'false', onclick: (e) => {
        const at = list.indexOf(c.sid);
        if (at >= 0) list.splice(at, 1);
        else if (list.length >= max) return ctx.toast(`${max}명까지 고를 수 있어요. 다른 친구를 고르려면 먼저 한 명을 빼 주세요.`, { type: 'warn', ms: 3500 });
        else list.push(c.sid);
        e.currentTarget.setAttribute('aria-pressed', String(list.includes(c.sid)));
        refresh();
      } }, h('span', { class: 'pick-num' }, `${c.number}번`)));
    }
    refresh();
    return [h('h2', {}, T[q]), h('p', { class: 'muted' }, `${max}명까지 고를 수 있어요. 고르지 않아도 괜찮아요.`), count, grid, nav()];
  }

  function scaleStep(key, target) {
    const row = h('div', { class: 'story-scale', role: 'group', 'aria-label': T[key] });
    T.scale.forEach((label, k) => {
      row.append(h('button', { type: 'button', class: 'story-face', dataset: { v: String(k + 1) }, 'aria-pressed': String(target() === k + 1), onclick: () => {
        set(k + 1);
        i += 1; draw();
      } }, h('span', { class: 'face', 'aria-hidden': 'true' }, iconEl(FACES[k], 40)), h('span', {}, label)));
    });
    const set = (v) => { if (key === 'p4') ans.belong = v; else if (EXTRA_IDS.includes(key)) ans.extra[key] = v; else ans.self[key] = v; };
    return [h('h2', {}, T[key]), row, h('div', { class: 'story-nav' },
      i > 1 ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { i -= 1; draw(); } }, '이전') : h('span'),
      h('button', { type: 'button', class: 'btn ghost', id: 'story-skip', onclick: () => { set(null); i += 1; draw(); } }, '건너뛰기'))];
  }

  function msgStep() {
    const ta = h('textarea', { rows: '5', maxlength: '300', id: 'story-msg', 'aria-label': '선생님께 하고 싶은 말', oninput: () => { ans.msg = ta.value; left.textContent = `${ta.value.length} / 300자`; } });
    ta.value = ans.msg;
    const left = h('p', { class: 'muted small' }, `${ans.msg.length} / 300자`);
    const talk = h('input', { type: 'checkbox', id: 'story-talk', checked: ans.talk, onchange: () => { ans.talk = talk.checked; } });
    const err = h('p', { class: 'form-error', role: 'alert', id: 'story-error' });
    return [h('h2', {}, T.msg), ta, left,
      h('label', { class: 'story-talk' }, talk, ` ${T.talk}`), err,
      h('div', { class: 'story-nav' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { i -= 1; draw(); } }, '이전'),
        h('button', { type: 'button', class: 'btn primary', id: 'story-send', onclick: async (e) => {
          if (sending) return;
          sending = true; e.currentTarget.disabled = true; err.textContent = '';
          try {
            await submitAnswers(ctx, { rid, picks: ans.picks, belong: ans.belong, self: ans.self, extra: ans.extra, talk: ans.talk, msg: ans.msg.trim() });
            track('우리 반 이야기 제출');
            i = STEPS.length; draw();
          } catch (ex) { err.textContent = ex.message || '제출하지 못했어요. 잠시 뒤 다시 눌러 주세요.'; sending = false; e.currentTarget.disabled = false; }
        } }, '선생님께 보내기'))];
  }

  function draw() {
    let body;
    if (i >= STEPS.length) {
      body = [h('div', { class: 'story-done' }, h('div', { class: 'face big', 'aria-hidden': 'true' }, iconEl('mail', 56)),
        h('h2', {}, '고마워요. 선생님께 잘 전해졌어요.'),
        h('p', { class: 'muted' }, '다시 쓰고 싶으면 마감되기 전까지 다시 보낼 수 있어요. 그러면 마지막에 보낸 것만 남아요.'),
        showHelp ? h('p', { class: 'story-help', id: 'story-help' }, '힘든 일이 있으면 선생님께 직접 말해 주세요. 지금 꼭 이야기하고 싶은 사람이 없으면 청소년 상담전화 1388에 전화해도 돼요.') : null,
        h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/me' }, '홈으로'), h('button', { type: 'button', class: 'btn ghost', onclick: () => ctx.signOut?.() }, '로그아웃')))];
    } else if (STEPS[i] === 'intro') {
      body = [h('h2', {}, '우리 반 이야기'),
        h('ul', { class: 'story-rules' },
          h('li', {}, '정답은 없어요. 느끼는 대로 골라요.'),
          h('li', {}, '하고 싶지 않은 질문은 건너뛰어도 돼요.'),
          h('li', {}, '선생님만 볼 수 있어요. 다른 친구와 부모님께는 보이지 않아요.'),
          h('li', {}, '선생님이 바로 읽지 못할 수도 있어요. 급한 일이면 선생님께 직접 말해 주세요.')),
        h('button', { type: 'button', class: 'btn primary big', id: 'story-start', onclick: () => { i = 1; draw(); } }, '시작하기')];
    } else if (PICK_IDS.includes(STEPS[i])) body = pickStep(STEPS[i]);
    else if (STEPS[i] === 'p4') body = scaleStep('p4', () => ans.belong);
    else if (SELF_IDS.includes(STEPS[i])) body = scaleStep(STEPS[i], () => ans.self[STEPS[i]]);
    else if (EXTRA_IDS.includes(STEPS[i])) body = scaleStep(STEPS[i], () => ans.extra[STEPS[i]]);
    else body = msgStep();
    const progress = i > 0 && i < STEPS.length ? h('p', { class: 'muted small story-progress' }, `${i} / ${STEPS.length - 1}`) : null;
    box.replaceChildren(h('section', { class: 'card' }, ...kids(progress, ...body)));
    box.querySelector('h2')?.setAttribute('tabindex', '-1');
  }
  draw();
}

