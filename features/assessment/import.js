// 문항 세트 가져오기(교사). 외부 도구(예: Claude 스킬)가 만든 JSON을 붙여넣거나 파일로 올리면
// 형식을 검사하고 미리 보여 준 뒤, 성취기준·오개념·문항(선택지 루브릭·해설)을 한 번에 넣는다.
// importPanel은 시험 구성(build.js) 안에서 그 시험에 바로 넣을 때, importPage(#/exam/import)는 은행이나 오개념 사전에만 넣을 때 쓴다.
// 형식: docs/item-set-format.md, 검사 로직: importset.js
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { mathText } from '../../core/mathtext.js';
import { iconEl } from '../../core/icons.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { listCriteria, listMis, listItems, importItemSet } from './data.js';
import { parseSetText, planImport, examPicks, hasSoftOnly, importOutcome } from './importset.js';
import { VERDICTS, COG, DIFF, READ, USE, CHOICE_MARKS, showCode } from './model.js';
import { subnav } from './list.js';
import { figEl } from './fig.js';
import { requestPanel } from './scope.js';
import { reviseOffer } from './revise.js';

export const EXAMPLE_URL = 'features/assessment/item-set-example.json';

/**
 * 가져오기 칸. exam이 있으면(시험 구성 화면) 확인한 문항을 그 시험에 바로 넣는다.
 * exam: { tier(): 수준별 시험인가, room(): 남은 자리, done({ ids: 넣을 문항 id(차례대로), set, msg }) }
 * 반환: { el, ready(app) }. app({ criteria, mis, bank })을 받기 전에는 "없는 성취기준"으로 잘못 판단하므로 읽기를 막아 둔다.
 */
export function importPanel(ctx, { exam = null } = {}) {
  let app = null;
  let plan = null;
  const area = h('textarea', { id: 'imp-text', rows: exam ? 5 : 10, placeholder: '{ "format": "edutech-item-set", "version": 1, … }', 'aria-label': '문항 파일 내용 붙여넣기' });
  const file = h('input', { type: 'file', accept: '.json,application/json,text/plain', id: 'imp-file', 'aria-label': '문항 파일 파일 고르기',
    onchange: async (e) => {
      const f = e.currentTarget.files?.[0];
      if (!f) return;
      if (f.size > 1024 * 1024) return ctx.toast('파일이 너무 큽니다(1MB까지).', { type: 'warn' });
      area.value = await f.text();
      read();
    } });
  const readBtn = h('button', { type: 'button', class: 'btn primary', id: 'imp-read', disabled: true, onclick: () => read() }, '읽고 검사하기');
  const out = h('div', { id: 'imp-preview', 'aria-live': 'polite' });   // 2단계: 미리보기
  const errArea = h('div', { id: 'imp-err-area', 'aria-live': 'polite' });   // 1단계 아래: 오류(고쳐서 다시 읽게)
  const opt = h('div', { id: 'imp-confirm' });   // 3단계: 넣기 확인
  // 가져오기도 3단계: ① 파일 올리기 → ② 검사·미리보기 → ③ 넣기 확인(들어가는 문항·빠지는 문항과 이유)
  let stage = 1;
  const STAGES = [{ id: 1, name: '파일 올리기' }, { id: 2, name: '검사·미리보기' }, { id: 3, name: '넣기 확인' }];
  const stepBar = h('ol', { class: 'ex-wiz imp-steps', id: 'imp-steps', 'aria-label': '문항 파일 가져오기 단계' });
  const stage1 = h('div', { 'data-imp-stage': '1' });
  const stage2 = h('div', { 'data-imp-stage': '2' }, out);
  const stage3 = h('div', { 'data-imp-stage': '3' }, opt);
  const canGo = (id) => id === 1 || (id === 2 && !!plan && !plan.errors.length) || (id === 3 && !!plan && !plan.errors.length && !plan.dictOnly && plan.items.length > 0);
  function drawStages() {
    stepBar.replaceChildren(...STAGES.map((st) => {
      const done = st.id === 1 ? !!plan && !plan.errors.length : st.id === 2 ? canGo(3) || (!!plan && !plan.errors.length && !!plan.dictOnly) : false;
      const now = st.id === stage;
      const sub = st.id === 1 ? (plan ? (plan.errors.length ? `오류 ${plan.errors.length}개` : '읽음') : '아직') : st.id === 2 ? (canGo(2) ? `문항 ${plan.items.length}개` : '파일을 읽으면 열립니다') : (canGo(3) ? '확인하고 넣기' : '앞 단계를 마치면 열립니다');
      return h('li', { class: now ? 'now' : done ? 'done' : 'todo', 'data-imp-step': String(st.id), 'aria-current': now ? 'step' : null },
        h('button', { type: 'button', class: 'ex-wiz-go', disabled: !canGo(st.id), onclick: () => { stage = st.id; drawStages(); } },
          h('span', { class: 'ex-wiz-dot', 'aria-hidden': 'true' }, done ? iconEl('check', 16) : String(st.id)),
          h('span', { class: 'ex-wiz-txt' }, h('b', {}, st.name), h('small', {}, sub))));
    }));
    for (const x of [stage1, stage2, stage3]) x.hidden = Number(x.dataset.impStage) !== stage;
  }

  function read() {
    if (!app) return;
    const r = parseSetText(area.value);
    if (r.error) { plan = null; out.replaceChildren(); opt.replaceChildren(); errArea.replaceChildren(errBox([r.error])); stage = 1; return drawStages(); }
    plan = planImport(r.data, app);
    drawPlan();
  }

  const critText = (cid) => {
    if (cid.startsWith('new:')) return plan.newCriteria.find((c) => `new:${c.code}` === cid);
    return app.criteria.find((c) => c.id === cid);
  };
  const misOf = (mid) => (mid?.startsWith('new:') ? plan.newMis.find((m) => `new:${m.code}` === mid) : app.mis.find((m) => m.id === mid));

  function drawPlan() {
    const p = plan;
    const ok = !p.errors.length;
    const similar = p.items.filter((x) => x.similar.length);
    const options = h('section', { class: 'card', id: 'imp-options' });
    const outcome = h('div', { id: 'imp-outcome' });
    let skipSimilar = false;   // 기본은 모두 사용(건너뛰기는 교사가 직접 고름)
    const skip = () => new Set(skipSimilar ? similar.map((x) => x.n) : []);
    const skipBox = () => (similar.length ? h('label', { class: 'block' }, h('input', { type: 'checkbox', id: 'imp-skip', checked: skipSimilar,
      onchange: (e) => { skipSimilar = e.currentTarget.checked; keepView(drawOptions, e.currentTarget); } }), ` 은행에 비슷한 문항이 있는 ${similar.length}개는 건너뛰기`) : null);
    const button = (id, cls, label, disabled, opt) => h('button', { type: 'button', class: `btn ${cls}`, id, disabled: !ok || disabled, onclick: () => doImport(opt()) }, label);
    const dictBtn = () => button('imp-go', 'primary', ok ? `오개념 ${p.newMis.length}개 가져오기` : '오류를 고친 뒤 다시 읽으세요', !p.newMis.length, () => ({}));

    // 마지막 확인: 시험에 들어가는 문항과 빠지는 문항(이유)을 한눈에
    function drawOutcome() {
      const o = importOutcome(p.items, { skip: skip(), room: exam.room() });
      const label = { in: '시험에 넣음', draft: '초안으로 넣음', out: '시험에 안 넣음' };
      outcome.replaceChildren(
        h('h3', {}, '넣기 확인'),
        h('p', { class: 'imp-count', id: 'imp-count' }, `문항 ${p.items.length}개 중 시험에 ${o.counts.in + o.counts.draft}개 들어갑니다`, o.counts.out ? h('b', { class: 'warn-text' }, ` · ${o.counts.out}개는 빠집니다`) : null),
        h('div', { class: 'table-scroll' }, h('table', { class: 'roster imp-outcome-table' },
          h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '문제'), h('th', {}, '결과'))),
          h('tbody', {}, o.rows.map((r) => h('tr', { class: `imp-o-${r.state}`, 'data-n': String(r.n) },
            h('td', {}, `${r.n}번`),
            h('td', {}, (p.items.find((y) => y.n === r.n)?.item.prompt || '').slice(0, 40)),
            h('td', {}, h('b', {}, label[r.state]), r.why ? h('div', { class: 'muted small' }, r.why) : null)))))));
    }

    function drawOptions() {
      const n = p.items.length - skip().size;
      if (!ok) { options.replaceChildren(h('button', { type: 'button', class: 'btn primary', id: 'imp-go', disabled: true }, '오류를 고친 뒤 다시 읽으세요')); return; }
      if (exam) {
        const x = examPicks(p.items, { skip: skip(), room: exam.room() });
        const soft = p.items.filter((it) => x.pick.includes(it.n) && hasSoftOnly(it)).length;
        const rest = [x.over && `50문항을 넘는 ${x.over}개`].filter(Boolean);
        drawOutcome();
        options.replaceChildren(...kids(skipBox(),
          h('p', { class: 'small' }, 'AI가 만든 문항입니다. 위에서 정답·선택지·피드백을 확인한 뒤 넣으세요. 넣은 문항은 "검수 완료"로 표시되고 문항 은행에도 남습니다.'),
          x.held ? h('p', { class: 'small', id: 'imp-held' }, `확인할 알림이 있는 ${x.held}개도 시험에 넣되 "초안"으로 남습니다. 시험을 공개하기 전에 문항 은행에서 확인해 승인하세요.`) : null,
          soft ? h('p', { class: 'small', id: 'imp-soft' }, `참고 알림(오개념 선택지·해설 없음)만 있는 ${soft}개도 함께 넣습니다. 알림 내용을 확인한 뒤 누르세요.`) : null,
          rest.length ? h('p', { class: 'small', id: 'imp-rest' }, `자리가 없어 이 시험에는 넣지 않고 문항 은행에만 저장: ${rest.join(', ')}.`) : null,
          h('div', { class: 'row' },
            button('imp-go', 'primary', x.pick.length ? `확인했음, 이 시험에 ${x.pick.length}문항 넣기` : '이 시험에 바로 넣을 문항이 없습니다', !x.pick.length, () => ({ approve: true, skip: skip(), pick: x.pick })),
            button('imp-bank', 'ghost', `검수는 나중에, 은행에 초안 ${n}개만 저장`, !n, () => ({ skip: skip() })))));
      } else {
        const approve = h('input', { type: 'checkbox', id: 'imp-approve' });
        options.replaceChildren(...kids(
          h('label', { class: 'block' }, approve, ' 알림이 없거나 참고 알림(오개념 선택지·해설 없음)뿐인 문항은 바로 "검수 완료"로 넣기'), skipBox(),
          h('p', { class: 'muted small' }, '가져온 문항은 "AI 생성"으로 표시됩니다. 검수 완료를 끄면 초안으로 들어가고, 문항 은행에서 하나씩 확인한 뒤 승인합니다.'),
          button('imp-go', 'primary', `문항 ${n}개 가져오기`, !n, () => ({ approve: approve.checked, skip: skip() }))));
      }
    }
    if (p.items.length) drawOptions();
    const s = p.set || {};
    const offer = reviseOffer(ctx, p, app, async (msg) => {   // 수정 요청의 결과로 보이면 전후 비교와 적용을 맨 위에 보인다
      area.value = ''; file.value = ''; plan = null; out.replaceChildren(); opt.replaceChildren(); errArea.replaceChildren(); stage = 1; drawStages();
      if (exam) await exam.done({ ids: [], set: null, msg }); else { ctx.toast(msg, { ms: 8000 }); go('#/exam/bank'); }
    });
    errArea.replaceChildren(...kids(p.errors.length ? [errBox(p.errors), offer] : null));
    opt.replaceChildren(...kids(p.items.length ? [exam ? outcome : null, options, h('div', { class: 'ex-wiz-nav row' }, h('button', { type: 'button', class: 'btn ghost', id: 'imp-back', onclick: () => { stage = 2; drawStages(); } }, '← 미리보기로'))] : null));
    out.replaceChildren(...kids(
      p.errors.length ? null : offer,
      p.warnings.length ? h('div', { class: 'warn-box', id: 'imp-warnings' }, h('strong', {}, `알림 ${p.warnings.length}개 (가져올 수는 있습니다)`), h('ul', { class: 'warn-list' }, p.warnings.map((w) => h('li', {}, w)))) : null,
      s.title != null ? h('section', { class: 'card', id: 'imp-summary' },
        h('h3', {}, s.title || '(제목 없음)'),
        h('p', { class: 'muted small' }, [s.subject, s.grade && `${s.grade}학년`, s.semester && `${s.semester}학기`, s.unit].filter(Boolean).join(' · ')),
        h('ul', {},
          p.dictOnly ? null : h('li', {}, `문항 ${p.items.length}개 (본평가 ${p.items.filter((x) => x.item.use === 'main').length})`),
          h('li', {}, `새로 등록할 성취기준 ${p.newCriteria.length}개${p.newCriteria.length ? `: ${p.newCriteria.map((c) => showCode(c.code)).join(', ')}` : ''}`),
          h('li', {}, `새로 등록할 오개념 ${p.newMis.length}개${p.newMis.length ? `: ${p.newMis.map((m) => `${m.code} ${m.name}`).join(' / ')} (검증 전)` : ''}`))) : null,
      ...p.items.map(itemCard),
      p.dictOnly && ok ? h('section', { class: 'card', id: 'imp-dict' },
        h('h3', {}, '오개념 사전만 가져오기'),
        h('p', { class: 'small' }, `새로 등록 ${p.newMis.length}개. 앱에 같은 ID가 이미 있는 것은 건너뜁니다. 모두 "AI 제안, 검증 전"으로 들어갑니다.`),
        h('ul', { class: 'small' }, p.newMis.slice(0, 12).map((m) => h('li', {}, `${m.code} ${m.name}`)), p.newMis.length > 12 ? h('li', { class: 'muted' }, `… 외 ${p.newMis.length - 12}개`) : null),
        dictBtn()) : null,
      p.errors.length || p.dictOnly || !p.items.length ? null : h('div', { class: 'ex-wiz-nav row' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => { stage = 1; drawStages(); } }, '← 다시 올리기'),
        h('button', { type: 'button', class: 'btn primary', id: 'imp-next', onclick: () => { stage = 3; drawStages(); window.scrollTo({ top: 0 }); } }, '다음: 넣기 확인 →'))));
    stage = p.errors.length ? 1 : p.dictOnly || !p.items.length ? 2 : 2;
    drawStages();
  }

  function itemCard(x, i) {
    const it = x.item;
    const c = it.cid ? critText(it.cid) : null;
    const firstOfPassage = it.pgroup && plan.items.findIndex((y) => y.item.pgroup === it.pgroup) === i;
    return h('section', { class: `card imp-item${x.errors.length ? ' warn-row' : ''}`, 'data-n': String(x.n) },
      it.pgroup ? h('p', { class: 'muted small' }, `지문 ${it.pgroup}${it.passageTitle ? `: ${it.passageTitle}` : ''}${firstOfPassage ? '' : ' (위와 같은 지문)'}`) : null,
      firstOfPassage ? h('div', { class: 'imp-passage' }, mathText(it.passage), figEl(it.passageFigure)) : null,
      h('p', { class: 'muted small' }, [`${x.n}번`, c ? `${showCode(c.code)}${it.cid.startsWith('new:') ? ' (새로 등록)' : ''}` : '성취기준 ?', COG[it.cog], `난이도 ${DIFF[it.diff]}`, `읽기 ${READ[it.read]}`, USE[it.use], `${it.points}점`, it.lesson && `차시 ${it.lesson}${it.page ? ` (${it.page}쪽)` : ''}`].filter(Boolean).join(' · ')),
      h('p', { class: 'imp-prompt' }, h('strong', {}, it.prompt ? mathText(it.prompt) : '(문제 없음)')),
      figEl(it.figure),
      h('ul', { class: 'dist' }, it.choices.map((ch, j) => {
        const m = ch.mid ? misOf(ch.mid) : null;
        return h('li', { class: `v-${ch.verdict}` }, h('span', {},
          `${CHOICE_MARKS[j] || j + 1} `, mathText(ch.text), `  — ${VERDICTS[ch.verdict]} ${ch.score}점${m ? ` · ${m.code} ${m.name}` : ''}`,
          figEl(ch.fig, 'ex-cfig'),
          ch.fb ? h('div', { class: 'muted small' }, `${ch.fb}`) : null));
      })),
      it.explain ? h('p', { class: 'small' }, ['해설: ', mathText(it.explain)]) : null,
      x.errors.length ? h('ul', { class: 'warn-list' }, x.errors.map((e) => h('li', {}, e))) : null);
  }

  let busy = false;
  async function doImport({ approve = false, skip = new Set(), pick = null }) {
    if (busy) return;
    busy = true;
    const p = plan;
    out.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const room = exam ? exam.room() : 50;
      const r = await importItemSet(ctx, p, { approve, skip });
      track('문항 파일 가져오기');
      const msg = p.dictOnly ? `오개념 ${p.newMis.length}개를 사전에 넣었습니다(검증 전).`
        : `문항 ${r.itemIds.length}개를 문항 은행에 넣었습니다${approve ? ` (검수 완료 ${r.approved.length}개)` : ' (초안)'}${skip.size ? `, 비슷한 문항 ${skip.size}개 건너뜀` : ''}.`;
      if (exam) {
        area.value = ''; file.value = ''; plan = null; out.replaceChildren(); opt.replaceChildren(); errArea.replaceChildren(); stage = 1; drawStages();
        const want = new Set(pick || []);
        await exam.done({ ids: r.placed.filter((x) => want.has(x.n)).map((x) => x.id), set: p.set, msg, outcome: importOutcome(p.items, { skip, room }) });
      } else {
        ctx.toast(msg, { ms: 5000 });
        go(p.dictOnly ? '#/exam/mis' : '#/exam/bank');
      }
    } catch (e) { ctx.reportError(e, '문항 파일 가져오기'); if (plan) drawPlan(); } finally { busy = false; }
  }

  const el = h('div', { id: 'imp-panel' },
    h('p', { class: 'muted small' }, '문항 파일은 여러 문항과 정답·해설을 한데 담은 파일입니다(이름이 .json으로 끝남). Claude의 문항 만들기 스킬 등이 만들어 줍니다. 넣으면 형식을 검사하고 미리 보여 줍니다. 성취기준·오개념·선택지별 피드백·해설도 함께 들어갑니다.'),
    stepBar,
    (stage1.append(
      h('label', { class: 'block small' }, '문항 파일 올리기 ', file),
      h('label', { class: 'block small' }, '또는 파일 내용을 그대로 붙여넣기', area),
      h('div', { class: 'row' }, readBtn, h('a', { class: 'small', href: EXAMPLE_URL, download: 'item-set-example.json', id: 'imp-example' }, '예시 문항 파일 내려받기')),
      h('p', { class: 'muted small' }, '성취기준 코드는 앱의 "성취기준"에 등록된 것을 씁니다. 없는 코드는 문항 파일 안에 고시 문구가 함께 들어 있어야 합니다.'),
      errArea), stage1),
    stage2, stage3);
  drawStages();
  return { el, ready: (a) => { app = a; readBtn.disabled = false; } };
}

export async function importPage(el, _p, ctx) {
  setTitle('문항 파일 가져오기');
  const panel = importPanel(ctx);
  el.append(subnav('bank'), h('section', { class: 'card' }, h('h2', {}, '문항 은행·오개념 사전에 가져오기'),
    h('p', { class: 'small' }, '시험에 바로 넣으려면 ', h('a', { href: '#/exam/new/edit' }, '새 시험'), '이나 만들던 시험을 열고 그 안의 "문항 파일 가져오기"를 쓰세요. 여기서는 시험 없이 은행이나 사전에만 넣습니다.'),
    requestPanel(ctx), panel.el));
  try {
    const [criteria, mis, bank] = await Promise.all([listCriteria(ctx), listMis(ctx), listItems(ctx)]);
    panel.ready({ criteria, mis, bank });
  } catch (e) { ctx.reportError(e, '문항 파일 가져오기 준비'); }
}

function errBox(errors) {
  return h('div', { class: 'warn-box err-box', id: 'imp-errors', role: 'alert' },
    h('strong', {}, `오류 ${errors.length}개 — 고친 뒤 다시 읽으세요`), h('ul', {}, errors.map((e) => h('li', {}, e))));
}
