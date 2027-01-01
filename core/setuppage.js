// "처음 설정" 탭(#/setup): 설치한 선생님이 순서대로 따라 하며 체크하는 안내. 단계 목록·진행 계산은 setupmodel.js.
// 앱이 스스로 아는 단계(명단·계정·코드·환경 변수 등)는 체크가 저절로 켜지고, 나머지는 선생님이 체크해 settings/setup에 저장한다(교사 로그인 기준이라 기기를 바꿔도 이어진다).
import { h, setTitle, keepView } from './ui.js';
import { fold } from './fold.js';
import { loadRoster } from './roster.js';
import { loadLockPrefs } from './lock.js';
import { SECTIONS, isDone, progress } from './setupmodel.js';

/** 홈에 보일 진행 요약용으로 앱이 아는 사실을 모은다. 읽지 못한 것은 없는 것으로 본다 */
export async function loadSetupFacts(ctx) {
  const { F, db } = ctx;
  const safe = (p, d) => p.catch(() => d);
  const [app, setup, students, codes, lock] = await Promise.all([
    safe(F.getDoc(F.doc(db, 'settings/app')).then((s) => s.data() || {}), {}),
    safe(F.getDoc(F.doc(db, 'settings/setup')).then((s) => s.data() || {}), {}),
    safe(loadRoster(ctx, { fresh: true }), []),
    safe(F.getDocs(F.query(F.collection(db, 'parentSecrets'), F.limit(1))).then((s) => !s.empty), false),
    safe(loadLockPrefs(ctx), {}),
  ]);
  return {
    manual: setup.done || {},
    facts: { cfg: ctx.cfg, className: app.className, rosterN: students.length, accounts: students.some((s) => s.account), codes, pin: !!lock.pinHash, meal: !!app.meal?.code },
  };
}

export async function setupPage(el, _p, ctx) {
  setTitle('처음 설정');
  let data;
  try { data = await loadSetupFacts(ctx); } catch (e) { ctx.reportError(e, '처음 설정 읽기'); data = { manual: {}, facts: { cfg: ctx.cfg } }; }
  const { facts } = data;
  const manual = { ...data.manual };
  const root = h('div', { id: 'setup-page' });
  el.append(root);

  async function toggle(step, on, from) {
    const prev = !!manual[step.id];
    manual[step.id] = on;
    try {
      await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/setup'), { done: manual, updatedAt: ctx.F.serverTimestamp() }, { merge: true });
    } catch (e) { manual[step.id] = prev; ctx.reportError(e, '체크 저장'); }
    keepView(draw, from);
  }

  const stepEl = (step, n) => {
    const done = isDone(step, facts, manual);
    const id = `setup-${step.id}`;
    const box = h('input', { type: 'checkbox', id, checked: done, disabled: !!step.auto, 'data-step': step.id, onchange: (e) => toggle(step, e.currentTarget.checked, e.currentTarget) });
    return h('li', { class: `setup-item${done ? ' done' : ''}`, 'data-step-item': step.id },
      h('div', { class: 'setup-head' }, box,
        h('label', { for: id }, h('b', {}, `${n}. ${step.title}`), step.auto ? h('span', { class: 'muted small' }, done ? ' 자동 확인됨' : ' 자동 확인(아직 안 됨)') : null)),
      step.why ? h('p', { class: 'muted small setup-why' }, step.why) : null,
      step.how.length ? h('details', { class: 'setup-how' }, h('summary', {}, '자세한 순서'),
        h('ol', {}, step.how.map((t) => h('li', {}, t))),
        step.check ? h('p', { class: 'small' }, h('b', {}, '됐는지 확인: '), step.check) : null) : null,
      step.go ? h('a', { class: 'btn small', href: step.go.href, 'data-subtab': step.go.tab || null }, step.go.label) : null);
  };

  function draw() {
    const pg = progress(facts, manual);
    const open = [...root.querySelectorAll('details.fold')].map((d) => d.open);
    root.replaceChildren(
      h('section', { class: 'card', id: 'setup-top' },
        h('p', { id: 'setup-count' }, pg.next ? `필수 ${pg.total}단계 중 ${pg.done}단계를 마쳤습니다.` : `필수 ${pg.total}단계를 모두 마쳤습니다. 아래 선택 기능은 필요할 때 켜세요.`),
        h('div', { class: 'setup-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(pg.total), 'aria-valuenow': String(pg.done), 'aria-label': '설치 진행' }, h('i', { style: `width:${Math.round((pg.done / pg.total) * 100)}%` })),
        pg.next ? h('p', { class: 'small' }, h('b', {}, '다음 할 일: '), pg.next.title) : null,
        h('p', { class: 'muted small' }, '체크 칸은 선생님 계정에 저장됩니다. 막히면 화면 아래 "오류 복사"를 눌러 Claude에게 붙여 넣으세요.')),
      ...SECTIONS.map((sec, i) => {
        let n = 0;
        const stepsDone = sec.steps.filter((s) => isDone(s, facts, manual)).length;
        return fold(sec.title, [h('p', { class: 'muted small' }, sec.note), h('ol', { class: 'setup-list' }, sec.steps.map((s) => stepEl(s, ++n)))],
          { key: `setup-${sec.id}`, open: open.length ? open[i] : (sec.id === 'B'), meta: `${stepsDone}/${sec.steps.length}`, id: `setup-sec-${sec.id}` });
      }));
  }
  draw();
}
