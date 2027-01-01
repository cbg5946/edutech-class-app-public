// 응시·분석 #/exam/{eid}/results (교사). 응시 현황 → 채점(선택지 루브릭) → 분석 확인 → 결과 공개(승인).
// 분석: 학생별 성취수준(확인 필요 표시), 성취기준별 학급 수준 분포, 문항별 정답률·선택지 분포·품질 경고, 반복 오개념과 소집단 제안.
// 학생 순위와 학생 간 비교는 어디에도 만들지 않는다. 학생 표는 번호 순서.
import { mathText } from '../../core/mathtext.js';
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { fold, foldBar } from '../../core/fold.js';
import { track } from '../../core/errors.js';
import { toCsv, download, csvFileName } from '../../core/backup.js';
import { parentReportCard_teacher } from './parentreport.js';
import { loadParentReports, saveParentReports, getExam, getExamKey, saveExamScope, loadExamData, writeExamResults, setReleased, openRedo, cancelRedo, patchExam, createTierExams, changedKeyCriteria, saveKeyCriteria } from './data.js';
import { redoOf, effectiveAnswers, newRedo, cancelledRedo, pendingRedoIds, redoSummary, gradeAttempt, analyze, resultRows, studentView, examState, EXAM_STATE, LEVELS, VERDICTS, CHOICE_MARKS, COG, showCode, choiceLabel, tierGroups, tierTitle, itemGuide, TIERS, TIER_PLAN, USE, lessonStats, parentReportDraft, cleanParentReport, pageText, inScope, audStudents, examSteps } from './model.js';
import { subnav } from './list.js';
import { loadPacing, pacingNeeded, loadClassBooks, scopeEditor } from './scope.js';
import { ask } from '../../core/ask.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const sec = (ms) => (ms ? `${Math.round(ms / 1000)}초` : '-');

export async function examResultsPage(el, { id }, ctx) {
  setTitle('응시·분석');
  let ex; let key; let roster; let data; let reports = {};
  const prState = { picked: new Set(), open: new Set() };
  const rePick = { cells: new Set() };   // 다시 풀기: 고른 칸 `학생번호키|문항id` (학생마다 다른 문항)
  let pacing = null; let picker = null; let scopeTimer = null;   // 출제 범위(진도표). 읽지 못하면 범위 없이 만든다
  let readAt = new Date();   // 응시 현황을 마지막으로 읽은 시각
  async function load() {
    readAt = new Date();
    [ex, key, roster, data, reports] = await Promise.all([getExam(ctx, id), getExamKey(ctx, id), ctx.roster(), loadExamData(ctx, id), loadParentReports(ctx, id)]);
  }
  try { await load(); } catch (e) { return ctx.reportError(e, '응시 현황 불러오기'); }
  pacing = await loadPacing(ctx);
  const classBooks = await loadClassBooks(ctx);
  if (!ex) { el.append(h('section', { class: 'card' }, h('h2', {}, '없는 시험입니다'), h('a', { href: '#/exam' }, '목록으로'))); return; }
  setTitle(`${ex.title} 분석`);
  const box = h('div', { id: 'ex-results' });
  el.append(subnav('exam'), box);

  const crit = (cid) => key.criteria?.[cid] || {};
  const mis = (mid) => key.mis?.[mid] || { code: mid, name: '' };
  const num = Object.fromEntries((ex.items || []).map((x, i) => [x.id, i + 1]));

  function compute() {
    const state = examState(ex);
    const closed = state === 'closed' || state === 'released';
    const target = new Set(audStudents(ex, roster).map((s) => s.sid));
    const students = roster.filter((s) => target.has(s.sid) || data.attempts[s.sid]);   // 응시 대상 + 이미 응시한 학생
    const graded = {};
    const origItem = {};
    const list = [];
    for (const s of students) {
      const a = data.attempts[s.sid];
      if (!a) continue;
      // 제출한 답안 + 마감 뒤에는 제출하지 않은(푸는 중) 답안도 채점한다
      if (a.status === 'draft' && !closed) continue;
      const res = gradeAttempt(ex, key, effectiveAnswers(a, key));
      graded[s.sid] = res;
      origItem[s.sid] = Object.fromEntries(Object.entries(gradeAttempt(ex, key, a.answers || {}).perItem).map(([k, v]) => [k, v.verdict]));   // 다시 풀기 표시용: 처음 답의 판정
      list.push({ sid: s.sid, res, log: a.log || {} });
    }
    return { state, closed, students, graded, origItem, list, an: analyze(ex, key, list) };
  }

  /** 채점 결과를 저장한다(지금 불러온 답안으로) */
  async function saveGrades(c) {
    const map = {};
    for (const { sid, res } of c.list) {
      map[sid] = {
        score: res.score, max: res.max, perItem: res.perItem, perCriterion: res.perCriterion, patterns: res.patterns, check: res.check,
        released: !!ex.released,
        // 학생이 읽는 부분(정답지는 학생이 못 읽으므로 필요한 글만 옮겨 둔다)
        crit: Object.entries(res.perCriterion).map(([cid, pc]) => ({ code: crit(cid).code || '', text: crit(cid).text || '', level: pc.level, ref: pc.ref })),
        view: studentView(ex, key, res),
      };
    }
    await writeExamResults(ctx, id, map);
    track(`단원평가 채점 ${c.list.length}`);
  }

  async function grade(btn, c) {
    if (!c.list.length) return ctx.toast('채점할 답안이 없습니다.', { type: 'warn' });
    btn.disabled = true;
    try {
      await saveGrades(c);
      ctx.toast(`${c.list.length}명 채점 결과를 저장했습니다. ${ex.released ? '학생 화면에도 바로 반영됩니다.' : '아직 학생에게는 보이지 않습니다.'}`);
      await load(); draw();
    } catch (e) { ctx.reportError(e, '단원평가 채점'); btn.disabled = false; }
  }

  /** 마감 → 마지막 답안까지 다시 읽어 → 채점. 공개는 하지 않는다 */
  async function closeExam(btn) {
    btn.disabled = true;
    let closed = false;
    try {
      await load();   // 화면을 연 뒤에 들어온 응시까지 센다
      const c0 = compute();
      const doing = c0.students.filter((s) => data.attempts[s.sid]?.status === 'draft').length;
      const notStarted = c0.students.filter((s) => !data.attempts[s.sid]).length;
      if (doing || notStarted) {
        const who = [notStarted ? `아직 시작하지 않은 학생 ${notStarted}명` : '', doing ? `푸는 중인 학생 ${doing}명` : ''].filter(Boolean).join(', ');
        if (!(await ask(`${who}이 있습니다. 마감하면 더 풀 수 없습니다. 마감할까요?`, { ok: '마감' }))) { btn.disabled = false; return draw(); }
      }
      await patchExam(ctx, id, { closed: true });
      closed = true;
      await load();
      const c = compute();
      if (c.list.length) await saveGrades(c);
      ctx.toast(c.list.length ? `마감하고 ${c.list.length}명을 채점했습니다. 아직 학생에게는 보이지 않습니다.` : '마감했습니다. 제출한 답안이 없습니다.', { ms: 5000 });
      await load(); draw();
    } catch (e) {
      ctx.reportError(e, closed ? '마감은 했지만 채점을 못 했습니다. "채점하기"를 눌러 주세요' : '마감');
      if (closed) ex.closed = true;
      draw();
    }
  }

  /** 응시 현황을 다시 읽는다(실시간 구독은 읽기 횟수 때문에 쓰지 않는다) */
  async function refreshStatus(btn) {
    if (btn) btn.disabled = true;
    try { await load(); draw(); } catch (e) { ctx.reportError(e, '응시 현황 새로 고침'); if (btn) btn.disabled = false; }
  }
  // 다른 창에 갔다가 돌아오면 응시 중일 때 다시 읽는다
  const onVisible = () => {
    if (!box.isConnected) return document.removeEventListener('visibilitychange', onVisible);
    if (document.visibilityState === 'visible' && examState(ex) === 'open') refreshStatus();
  };
  document.addEventListener('visibilitychange', onVisible);

  async function reopen(btn) {
    const end = ex.endAt && (ex.endAt.toDate ? ex.endAt.toDate() : new Date(ex.endAt));
    if (end && end <= new Date()) return ctx.toast('응시 끝 시각이 지났습니다. "구성"의 시험 설정에서 응시 끝을 먼저 바꾸세요.', { type: 'warn', ms: 6000 });
    btn.disabled = true;
    try { await patchExam(ctx, id, { closed: false }); await load(); draw(); } catch (e) { ctx.reportError(e, '마감 풀기'); btn.disabled = false; }
  }

  async function release(btn, on, c) {
    const sids = Object.keys(data.results);
    if (on) {
      if (!sids.length) return ctx.toast('먼저 "채점"을 눌러 결과를 만드세요.', { type: 'warn' });
      const late = roster.filter((x) => redoOf(data.attempts[x.sid])?.status === 'submitted' && (data.results[x.sid]?.score !== c.graded[x.sid]?.score)).map((x) => `${x.number}번`);
      if (late.length) return ctx.toast(`다시 푼 답이 아직 채점에 반영되지 않았습니다(${late.join(', ')}). "채점하기"를 먼저 누르세요.`, { type: 'warn', ms: 6000 });
      const unsaved = c.list.filter(({ sid }) => !data.results[sid]).length;
      const checks = c.list.filter(({ res }) => res.check).length;
      const msg = [`학생 ${sids.length}명에게 점수와 결과를 공개할까요?`,
        unsaved ? `아직 채점 결과를 저장하지 않은 학생 ${unsaved}명은 빠집니다("채점"을 다시 누르면 포함).` : '',
        checks ? `"확인 필요" 학생 ${checks}명이 있습니다(같은 오개념을 2문항 이상에서 고름).` : ''].filter(Boolean).join('\n');
      if (!(await ask(msg))) return;
    }
    const parentPub = on ? [] : Object.keys(reports).filter((sid) => reports[sid]?.published);
    if (parentPub.length && !(await ask(`학생 공개를 취소합니다. 보호자 안내문 ${parentPub.length}명도 함께 공개 취소합니다. 계속할까요?`, { ok: '함께 취소', danger: true }))) return;
    btn.disabled = true;
    try {
      if (on && !ex.closed) await patchExam(ctx, id, { closed: true });   // 공개하면 응시는 마감
      await setReleased(ctx, id, sids, on, parentPub);
      track(on ? '단원평가 결과 공개' : '단원평가 공개 취소');
      await load(); draw();
      if (on) await offerParentDrafts(c);
    } catch (e) { ctx.reportError(e, '결과 공개'); btn.disabled = false; }
  }

  /** 학생에게 공개한 뒤: 보호자 안내문 초안이 없는 학생이 있으면 초안 만들기를 묻는다. 만들기만 하고 보호자에게는 공개하지 않는다 */
  async function offerParentDrafts(c) {
    const missing = c.list.filter(({ sid }) => !reports[sid]);
    if (!missing.length) return;
    const yes = await ask(`학생에게 공개했습니다.\n보호자 안내문 초안도 만들까요? ${missing.length}명 초안만 만들고, 보호자에게는 선생님이 확인하고 공개할 때까지 보이지 않습니다.`, { ok: '초안 만들기', cancel: '나중에' });
    if (!yes) return;
    try {
      const map = Object.fromEntries(missing.map(({ sid, res }) => [sid, cleanParentReport(parentReportDraft(ex, key, res))]));
      await saveParentReports(ctx, id, map, reports);
      track(`보호자 안내문 초안 ${missing.length}`);
      await load(); draw();
      document.getElementById('ex-parent')?.scrollIntoView({ block: 'start' });
      ctx.toast(`${missing.length}명 초안을 만들었습니다. 내용을 확인한 뒤 공개하세요.`);
    } catch (e) { ctx.reportError(e, '보호자 안내문 만들기'); }
  }

  /** 시험을 만들 때 복사해 둔 성취기준 문구를 지금 성취기준 화면의 문구로 바꾼다. 결과·안내문은 다시 채점·다시 만들기를 해야 바뀐다 */
  async function refreshCriteria(btn) {
    btn.disabled = true;
    try {
      const next = await changedKeyCriteria(ctx, key);
      const ids = Object.keys(next);
      if (!ids.length) { btn.disabled = false; return ctx.toast('성취기준 화면의 문구와 같습니다. 문구가 이상하면 성취기준 화면에서 먼저 고치세요.', { ms: 6000 }); }
      const first = ids[0];
      if (!(await ask(`성취기준 ${ids.length}개의 문구를 바꿉니다.\n\n예) ${crit(first).text}\n→ ${next[first].text}\n\n바꾼 뒤 "채점하기"를 누르면 학생 결과에 반영되고, 보호자 안내문은 학생마다 "다시 만들기"를 눌러야 바뀝니다.`))) { btn.disabled = false; return; }
      await saveKeyCriteria(ctx, id, next);
      track(`시험 성취기준 문구 새로 고침 ${ids.length}`);
      ctx.toast(`${ids.length}개 문구를 바꿨습니다. "채점하기"를 눌러 결과에 반영하세요.`, { ms: 8000 });
      await load(); draw();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '성취기준 문구 새로 고침'); }
  }

  function exportCsv(c) {
    const rows = resultRows(ex, key, c.students, data.attempts, c.graded, key.criteria || {});
    download(csvFileName(`exam_${id.slice(0, 6)}`), toCsv(rows));
  }

  function levelChip(pc) {
    if (!pc) return '';
    if (pc.ref) return h('span', { class: 'lv lv-ref', title: '푼 문항이 적어 판정하지 않음' }, `참고 ${pc.rate}%`, pc.blank ? h('span', { class: 'muted small' }, ` 안 푼 문항 ${pc.blank}개`) : null);
    return h('span', { class: `lv lv-${pc.level}` }, `${LEVELS[pc.level].t} ${pc.rate}%`, pc.blank ? h('span', { class: 'muted small' }, ` 안 푼 문항 ${pc.blank}개`) : null, pc.check.length ? h('b', { class: 'lv-check', title: pc.check.map((m) => mis(m).code).join(', ') }, ' 확인 필요') : null);
  }

  // 성취수준별 다음 도전: 수준별 시험(응시 대상 자동) + 문항 생성 지침(Claude 스킬용, 학생 정보 없음)
  function tierCard(c) {
    if (!c.list.length || key.tier) return null;   // 수준별 시험에서 또 만들지는 않는다
    const groups = tierGroups(c.list, ex.levels);
    const made = key.tierExams || {};
    const titles = Object.fromEntries(TIERS.map((t) => [t, tierTitle(ex.title, t)]));
    const src = itemGuide(ex, key, c.list).source;
    if (!picker && pacing) {
      picker = scopeEditor({ pacing, classBooks, pick: { subject: src.subject || '수학', grade: src.grade || classBooks.grade || 3, semester: src.semester || 1 }, storeKey: id, saved: key.scope || null, onChange: () => {
        clearTimeout(scopeTimer);
        scopeTimer = setTimeout(async () => {
          try { const sc = picker.stored(); await saveExamScope(ctx, id, sc); key.scope = sc; } catch (e) { ctx.reportError(e, '출제 범위 저장'); }
        }, 600);
      } });
    }
    const pacingMsg = pacing ? h('p', { class: 'muted small' }, '이 시험의 교과·학년을 알 수 없어 범위를 고를 수 없습니다.') : pacingNeeded(() => location.reload());
    const has = Object.keys(made).length > 0;
    const active = TIERS.filter((t) => groups[t].length);   // 학생이 없는 수준은 보이지도, 만들지도 않는다
    const guideOf = (t) => JSON.stringify(itemGuide(ex, key, c.list, { examTitles: titles, scope: picker?.scope(), only: t }), null, 2);
    return fold('성취수준별 다음 도전', [
      h('p', { class: 'muted small' }, '총점 득점률로 나눈 수준별로 다음 시험을 만들고, 응시 대상을 그 학생들로 정합니다. 학생에게 보이는 제목에는 수준 이름이 없습니다(가·나·다). 학생이 없는 수준은 만들지 않습니다.'),
      active.length ? h('table', { class: 'roster' }, h('thead', {}, h('tr', {}, h('th', {}, '수준'), h('th', {}, '학생'), h('th', {}, '권장 구성'), h('th', {}, '시험'), h('th', {}, '문항 생성 지침'))),
        h('tbody', {}, active.map((t) => h('tr', { 'data-tier': t },
          h('td', {}, h('span', { class: `lv lv-${t}` }, LEVELS[t].t)),
          h('td', {}, `${groups[t].length}명`, h('div', { class: 'muted small' }, groups[t].map((sid) => `${c.students.find((s) => s.sid === sid)?.number ?? sid}번`).join(', '))),
          h('td', { class: 'small' }, `${USE[TIER_PLAN[t].use]} ${TIER_PLAN[t].items}문항`),
          h('td', {}, made[t] ? h('a', { href: `#/exam/${made[t]}/edit` }, titles[t]) : h('span', { class: 'muted small' }, '아직 없음')),
          h('td', {}, h('div', { class: 'row' },
            h('button', { type: 'button', class: 'btn small ex-guide-copy', 'aria-label': `${LEVELS[t].t} 학생 지침 복사`, onclick: async () => {
              try { await navigator.clipboard.writeText(guideOf(t)); ctx.toast(`${LEVELS[t].t} 수준 지침을 복사했습니다. Claude 문항 만들기 스킬에 붙여넣으세요.`, { ms: 5000 }); } catch { ctx.toast('복사하지 못했습니다. "내려받기"를 쓰세요.', { type: 'warn' }); }
            } }, '복사'),
            h('button', { type: 'button', class: 'btn small ghost ex-guide-dl', 'aria-label': `${LEVELS[t].t} 학생 지침 내려받기`, onclick: () => download(`item-guide_${id.slice(0, 6)}_${t}.json`, guideOf(t)) }, '내려받기'))))))) : h('p', { class: 'muted' }, '채점된 학생이 없습니다.'),
      groups.few?.length ? h('p', { class: 'small', id: 'ex-tier-few' }, `응답 부족 ${groups.few.length}명(${groups.few.map((sid) => `${c.students.find((s) => s.sid === sid)?.number ?? sid}번`).join(', ')}): 푼 문항이 절반보다 적어 수준에 넣지 않았습니다.`) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', id: 'ex-tier-make', onclick: (e) => makeTiers(e.currentTarget, groups, titles, has) }, has ? '수준별 시험 다시 만들기' : '수준별 시험 만들기')),
      h('details', { class: 'scope-wrap', id: 'ex-scope' }, h('summary', {}, '출제 범위(선택)'),
        h('p', { class: 'muted small' }, '고른 차시 안에서만 문항을 만들도록 지침에 넣습니다. 교과서 쪽수도 함께 들어가고, 고르면 이 시험에 저장됩니다.'),
        picker ? picker.el : pacingMsg),
      h('p', { class: 'muted small' }, '순서: ① 수준별 시험 만들기 → ② 수준마다 지침을 Claude 스킬에 넣어 문항 파일 만들기 → ③ 위 표의 시험 제목을 눌러 들어가 "문항 파일 가져오기" → ④ 그 화면에서 확인 후 공개. 지침에는 학생 번호·이름이 들어가지 않습니다.')],
      { key: `exr:${id}:tiers`, open: true, id: 'ex-tiers' });
  }

  async function makeTiers(btn, groups, titles, again) {
    if (again && !(await ask('수준별 시험을 한 번 더 만들까요? 이미 만든 시험은 그대로 남습니다(필요 없으면 시험 목록에서 지우세요).'))) return;
    btn.disabled = true;
    try {
      const made = await createTierExams(ctx, { ...ex, id }, groups, titles);
      key.tierExams = made;
      track('성취수준별 시험 만들기');
      ctx.toast(`시험 ${Object.keys(made).length}개를 만들었습니다(공개 전). 문항을 넣고 공개하세요.`, { ms: 6000 });
      draw();
    } catch (e) { btn.disabled = false; ctx.reportError(e, '수준별 시험 만들기'); }
  }

  // 만들어 둔 카드(제목 h3 + 내용)를 접는 구역으로 바꾼다. 열림 상태는 시험마다 기억한다
  const asFold = (sec, name, open = false) => {
    if (!sec) return null;
    const t = sec.querySelector(':scope > h3');
    const title = t.textContent;
    t.remove();
    return fold(title, [...sec.childNodes], { key: `exr:${id}:${name}`, open, id: sec.id });
  };

  function draw() {
    const c = compute();
    const cids = [...new Set((ex.items || []).map((x) => key.items?.[x.id]?.cid).filter(Boolean))];
    const sub = c.students.filter((s) => data.attempts[s.sid]?.status && data.attempts[s.sid].status !== 'draft').length;
    const doing = c.students.filter((s) => data.attempts[s.sid]?.status === 'draft').length;
    const saved = Object.keys(data.results).length;
    // 저장된 결과가 지금 채점과 다르거나(점수·성취기준 문구), 예전 형식(내 답·정답 없음)이면 다시 채점해야 한다
    const oldText = (r) => (r.crit || []).some((x) => { const k = Object.values(key.criteria || {}).find((y) => y.code === x.code); return k && k.text !== x.text; }) || (r.view || []).some((v) => v.ans === undefined);
    const stale = c.list.some(({ sid, res }) => { const r = data.results[sid]; return !r || r.score !== res.score || oldText(r); });
    const avg = c.list.length ? Math.round((c.list.reduce((t, g) => t + g.res.score, 0) / c.list.length) * 10) / 10 : 0;

    const drafts = c.list.filter(({ sid }) => reports[sid]).length;
    const shown = c.list.filter(({ sid }) => reports[sid]?.published).length;
    const flow = examSteps({ closed: c.closed, graded: c.list.length, stale, released: !!ex.released, drafts, shown });
    const note = {
      close: '마감하면 채점까지 자동으로 합니다. 학생에게는 아직 보이지 않습니다.',
      grade: ex.released ? '저장된 결과가 지금 채점과 다릅니다. 채점하면 학생 화면에도 바로 반영됩니다.' : '채점 결과를 저장합니다. 학생에게는 아직 보이지 않습니다.',
      release: '아래 결과를 확인한 뒤 공개하세요. 공개 전에는 학생에게 "제출 완료"만 보입니다.',
      draft: `학생에게 공개했습니다. 보호자에게도 알리려면 안내문 초안을 만드세요(${drafts}/${c.list.length}명 만듦).`,
      parent: `안내문을 확인하고 공개하세요(${shown}/${c.list.length}명 공개).`,
      '': c.list.length ? '학생과 보호자에게 모두 공개했습니다.' : '제출한 답안이 없습니다. 더 받으려면 "마감 풀기"를 누르세요.',
    }[flow.now];
    const main = (cid, label, onclick, extra = {}) => h('button', { type: 'button', class: 'btn primary', id: cid, onclick, ...extra }, label);
    const toParent = () => { const d = box.querySelector('#ex-parent'); d.open = true; d.scrollIntoView({ block: 'start' }); d.querySelector('summary').focus({ preventScroll: true }); };
    const nowBtn = {
      close: () => main('ex-res-close', '마감하고 채점', (e) => closeExam(e.currentTarget)),
      grade: () => main('ex-grade', '채점하기', (e) => grade(e.currentTarget, c)),
      release: () => main('ex-release', '학생에게 결과 공개', (e) => release(e.currentTarget, true, c)),
      draft: () => main('ex-to-parent', '보호자 안내문 만들기', toParent),
      parent: () => main('ex-to-parent', '안내문 확인하고 공개', toParent),
      '': () => (shown ? h('a', { class: 'btn primary', id: 'ex-to-term', href: '#/termreport' }, '학기 안내서에도 반영') : null),
    }[flow.now]();
    const STEP = { done: '끝남', now: '지금 할 일', todo: '아직' };
    const ghost = (cid, label, onclick) => h('button', { type: 'button', class: 'btn small ghost', id: cid, onclick }, label);
    const head = h('section', { class: 'card' },
      h('div', { class: 'section-head' }, h('h2', {}, `${ex.title}`), h('span', { class: `badge ex-${c.state}` }, EXAM_STATE[c.state])),
      h('p', {}, `제출 ${sub} · 푸는 중 ${doing} · 안 함 ${c.students.length - sub - doing} (학생 ${c.students.length}명)${c.list.length ? ` · 채점 대상 ${c.list.length}명 평균 ${avg}/${c.list[0].res.max}점` : ''}`),
      c.closed ? null : h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small ghost', id: 'ex-status-refresh', onclick: (e) => refreshStatus(e.currentTarget) }, '새로 고침'),
        h('span', { class: 'muted small', id: 'ex-status-at' }, `${readAt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}에 읽음`)),
      !ex.released && shown ? h('p', { class: 'small warn', id: 'ex-parent-early' }, `학생에게는 아직 공개하지 않았습니다. 보호자에게는 ${shown}명의 안내문이 먼저 공개돼 있으니 아래 "보호자 안내문"에서 공개를 취소하세요.`) : null,
      h('ol', { class: 'ex-steps', id: 'ex-steps', 'aria-label': '시험이 끝난 뒤 할 일' }, flow.steps.map((x, i) => h('li', { class: x.state, 'data-step': x.key, 'aria-current': x.state === 'now' ? 'step' : null },
        h('b', {}, `${i + 1}. ${x.label}`), h('span', { class: 'small' }, STEP[x.state])))),
      h('div', { class: 'row', id: 'ex-res-actions' }, nowBtn, h('span', { class: 'small', id: 'ex-next-step' }, note)),
      h('div', { class: 'row ex-more', role: 'group', 'aria-label': '다른 동작' }, ...kids(
        flow.now !== 'grade' && c.list.length ? ghost('ex-grade', c.closed ? '다시 채점' : '제출한 답안만 먼저 채점', (e) => grade(e.currentTarget, c)) : null,
        ex.closed && !ex.released ? ghost('ex-reopen', '마감 풀기', (e) => reopen(e.currentTarget)) : null,
        ex.released ? ghost('ex-unrelease', '학생 공개 취소', (e) => release(e.currentTarget, false, c)) : null,
        !flow.now || !shown ? null : h('a', { class: 'btn small ghost', id: 'ex-to-term', href: '#/termreport' }, '학기 안내서에도 반영'),
        ghost('ex-csv', 'CSV', () => exportCsv(c)),
        h('a', { class: 'btn small ghost', href: `#/exam/${id}/edit`, 'aria-label': '시험 구성 보기' }, '구성'))));

    // 학생별 (번호 순)
    const studentsCard = h('section', { class: 'card' }, h('h3', {}, '학생별 성취수준'),
      h('p', { class: 'muted small' }, `성취수준은 성취기준마다 얼마나 해냈는지를 세 단계로 나눈 것입니다. 기준: 도달 ${ex.levels?.reach ?? 80}% 이상, 보완 필요 ${ex.levels?.support ?? 50}% 이상, 그 아래 집중 지원. "확인 필요"는 같은 오개념을 2문항 이상 고른 경우로, 득점률과 함께 판단해 주세요.`),
      h('div', { class: 'table-scroll' }, h('table', { class: 'roster ex-table' },
        h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '상태'), h('th', {}, '점수'),
          ...cids.map((cid) => h('th', { title: crit(cid).text }, showCode(crit(cid).code) || '성취기준')), h('th', {}, ''))),
        h('tbody', {}, c.students.map((s) => {
          const a = data.attempts[s.sid];
          const g = c.graded[s.sid];
          const st = !a ? '안 함' : a.status === 'draft' ? '푸는 중' : '제출';
          return h('tr', { 'data-sid': s.sid },
            h('td', {}, s.number), h('td', {}, h('span', { class: 'badge' }, st)),
            h('td', { class: 'ex-score' }, g ? `${g.score}/${g.max}` : ''),
            ...cids.map((cid) => h('td', {}, g ? levelChip(g.perCriterion[cid]) : '')),
            h('td', {}, a?.status === 'submitted' && !c.closed ? h('button', { type: 'button', class: 'btn small ghost', 'data-redo-pick': s.sid, onclick: (e) => {   // 마감 전: 이 학생을 고른 채로 다시 풀 문항을 고르는 단계로(기록은 지우지 않는다)
              rePick.cells.clear();   // 이 학생의 정답이 아닌 칸을 미리 고른 채로(이미 풀고 있는 칸은 뺀다)
              const pend = pendingRedoIds(a);
              for (const x of ex.items || []) if (c.origItem?.[s.sid]?.[x.id] !== 'correct' && !pend.has(x.id)) rePick.cells.add(`${s.sid}|${x.id}`);
              keepView(draw, e.currentTarget);
              const f = box.querySelector('#ex-redo');
              const d = f?.tagName === 'DETAILS' ? f : f?.closest('details');
              if (d) d.open = true;
              f?.scrollIntoView({ block: 'start' });
            } }, '다시 풀게 하기') : null));
        })))));

    // 제출한 학생에게 고른 문항만 다시 풀게 하기(원래 답·점수는 그대로)
    const redoCard = redoCard_(c);

    // 성취기준별 학급 분포
    const critCard = h('section', { class: 'card' }, h('h3', {}, '성취기준별 학급 수준 분포'),
      cids.length ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', id: 'ex-crit-refresh', onclick: (e) => refreshCriteria(e.currentTarget) }, '성취기준 문구 새로 고침'), h('span', { class: 'muted small' }, '성취기준 화면에서 고친 문구를 이 시험에 반영합니다.')) : null,
      cids.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'roster' },
        h('thead', {}, h('tr', {}, h('th', {}, '성취기준'), h('th', {}, '도달'), h('th', {}, '보완 필요'), h('th', {}, '집중 지원'), h('th', {}, '참고용'), h('th', {}, '확인 필요'))),
        h('tbody', {}, cids.map((cid) => {
          const d = c.an.criteria[cid] || { reach: 0, support: 0, focus: 0, ref: 0, check: 0 };
          return h('tr', {}, h('td', {}, showCode(crit(cid).code), h('div', { class: 'muted small' }, crit(cid).text || '')),
            h('td', {}, d.reach), h('td', {}, d.support), h('td', {}, d.focus), h('td', {}, d.ref), h('td', {}, d.check));
        })))) : null);

    // 차시별 이해도(문항에 차시를 단 경우만): 약한 차시가 앞, 교과서 쪽과 함께
    const ls = lessonStats(ex, key, c.list);
    const lessonCard = ls.length ? h('section', { class: 'card', id: 'ex-lessons' }, h('h3', {}, '차시별 이해도'),
      h('p', { class: 'muted small' }, '같은 차시 문항의 득점률입니다(약한 차시부터). 교과서 쪽은 복습 자료를 고를 때 쓰세요. 문항이 한두 개인 차시는 참고만 하세요.'),
      h('div', { class: 'table-scroll' }, h('table', { class: 'roster' },
        h('thead', {}, h('tr', {}, h('th', {}, '차시'), h('th', {}, '교과서'), h('th', {}, '문항'), h('th', {}, '득점률'), h('th', {}, ''))),
        h('tbody', {}, ls.map((x) => h('tr', { 'data-lesson': x.lesson },
          h('td', {}, x.lesson, inScope(key.scope, x.lesson, x.unit) ? null : h('span', { class: 'badge warn' }, ' 범위 밖')), h('td', {}, pageText(x.page)), h('td', {}, `${x.items}개`), h('td', {}, `${x.rate}%`),
          h('td', {}, h('span', { class: `lv lv-${x.level}` }, LEVELS[x.level].t)))))))) : null;

    // 반복 오개념·소집단
    const nameOf = (sid) => { const s = roster.find((x) => x.sid === sid); return s ? `${s.number}번` : sid; };
    const misCard = h('section', { class: 'card', id: 'ex-mis' }, h('h3', {}, '많이 나온 오개념과 소집단 제안'),
      h('p', { class: 'muted small' }, '선택지 하나로 오개념을 단정하지 않습니다. 한 문항에서만 고른 학생은 "가능성", 서로 다른 2문항 이상에서 같은 오개념을 고른 학생은 "반복되는 패턴"입니다. 읽기 부담이 높은 문항은 세지 않습니다.'),
      ...(c.an.misTop.length ? c.an.misTop.slice(0, 8).map((m) => h('div', { class: 'card inner', 'data-mis': m.mid },
        h('div', { class: 'row' }, h('b', {}, `${mis(m.mid).code} ${mis(m.mid).name}`), h('span', { class: 'muted small' }, `학생 ${m.students.length}명 · 반복 ${m.repeat.length}명 · 문항 ${m.items.map((iid) => `${num[iid]}번`).join(', ')}`)),
        h('p', { class: 'small' }, '소집단: ', m.students.map((sid) => (m.repeat.includes(sid) ? `${nameOf(sid)}(반복)` : nameOf(sid))).join(', ')),
        mis(m.mid).remedy ? h('p', { class: 'small muted' }, `보충 지도 방향: ${mis(m.mid).remedy}`) : null))
        : [h('p', { class: 'muted' }, '아직 오개념 선택이 없습니다.')]));

    // 문항별
    const itemCard = h('section', { class: 'card', id: 'ex-items' }, h('h3', {}, '문항별 분석'),
      h('p', { class: 'muted small' }, '변별도는 상위 27%와 하위 27% 정답률의 차이로, 학급 규모가 작아 참고값입니다. 풀이 시간·답 바꾼 횟수는 문항 점검용이며 학생 평가에는 쓰지 않습니다.'),
      ...c.an.items.map((x) => {
        const it = key.items[x.id];
        return h('div', { class: `card inner${x.warnings.length ? ' warn-row' : ''}`, 'data-item': x.id },
          h('div', { class: 'row' }, h('b', {}, `${num[x.id]}번`), h('span', {}, mathText(it.prompt))),
          h('p', { class: 'small muted' }, [showCode(crit(it.cid).code), COG[it.cog], `정답률 ${x.n ? pct(x.p) : '-'}`, `변별도(참고) ${x.disc == null ? '-' : x.disc.toFixed(2)}`, `평균 풀이 ${sec(x.avgMs)}`, `답 바꿈 평균 ${x.avgCh.toFixed(1)}회`].filter(Boolean).join(' · ')),
          h('ul', { class: 'dist' }, (it.choices || []).map((ch, i) => h('li', { class: `v-${ch.verdict}` },
            h('span', { class: 'dist-bar', style: `width:${x.n ? Math.round((x.dist[i] / x.n) * 100) : 0}%` }),
            h('span', {}, `${CHOICE_MARKS[i]} `, mathText(choiceLabel(ch))), h('span', { class: 'muted small' }, ` ${VERDICTS[ch.verdict]}${ch.mid ? ` ${mis(ch.mid).code}` : ''} · ${x.dist[i]}명`))),
          x.blank ? h('li', { class: 'muted small' }, `무응답 ${x.blank}명`) : null),
          x.warnings.length ? h('p', { class: 'warn-text small' }, `${x.warnings.join(' · ')}`) : null);
      }));

    const prCard = parentReportCard_teacher(ctx, { state: prState, ex, key, roster, id, getC: () => c, data: () => reports, reload: async () => { await load(); draw(); } });
    const prFold = fold('보호자 안내문', [prCard.el], { key: `exr:${id}:parent`, open: true, id: 'ex-parent' });
    box.replaceChildren(...kids(head, foldBar(box), asFold(studentsCard, 'students', true), asFold(redoCard, 'redo'), prFold, tierCard(c), asFold(critCard, 'crit'), asFold(lessonCard, 'lessons'), asFold(misCard, 'mis'), asFold(itemCard, 'items')));
  }
  draw();

  function redoCard_(c) {
    const submitted = roster.filter((s) => data.attempts[s.sid]?.status === 'submitted');
    const inRedo = roster.filter((s) => redoOf(data.attempts[s.sid]));
    const closed = c.closed;
    const items = ex.items || [];
    const GLYPH = { correct: '○', mis: '×', slip: '×', partial: '△', blank: '–' };
    const NAME = { correct: '정답', mis: '오답', slip: '오답', partial: '부분 이해', blank: '안 풀었음' };
    const cls = { correct: 'ok', mis: 'bad', slip: 'bad', partial: 'part', blank: 'blank' };
    const kk = (sid, iid) => `${sid}|${iid}`;
    const sum = (sid) => redoSummary(ex, key, data.attempts[sid]);
    const pend = (sid) => pendingRedoIds(data.attempts[sid]);
    const verdictOf = (sid, iid) => c.origItem?.[sid]?.[iid] || 'blank';
    const lockedCell = (sid, iid) => pend(sid).has(iid);
    const wrongCount = (iid) => submitted.filter((s) => verdictOf(s.sid, iid) !== 'correct').length;
    const pickable = (sid, iid) => !lockedCell(sid, iid);

    const open = async (e) => {
      const btn = e.currentTarget;
      const bySid = {};
      for (const k of rePick.cells) { const [sid, iid] = k.split('|'); if (pickable(sid, iid)) (bySid[sid] ||= []).push(iid); }
      const list = Object.entries(bySid).map(([sid, ids]) => ({ sid, redo: newRedo(ex, ids, data.attempts[sid]) })).filter((x) => x.redo && x.redo.ids.length);
      if (!list.length) return ctx.toast('다시 풀 칸을 하나 이상 고르세요.', { type: 'warn' });
      const cells = list.reduce((t, x) => t + x.redo.ids.length, 0);
      if (!(await ask(`학생 ${list.length}명에게 모두 ${cells}칸을 보낼까요? 학생마다 고른 문항만 열립니다. 처음 답은 기록으로 남고, 채점하면 문항마다 높은 점수 쪽이 반영됩니다.`, { ok: '보내기' }))) return;
      btn.disabled = true;
      try { await openRedo(ctx, id, list); track('단원평가 다시 풀기 열기'); rePick.cells.clear(); await load(); keepView(draw); ctx.toast('다시 풀기를 보냈습니다. 학생이 제출하기 전까지는 같은 칸을 다시 보낼 수 없습니다.'); }
      catch (err) { btn.disabled = false; ctx.reportError(err, '다시 풀기 보내기'); }
    };
    const cancel = async (sids, text) => {
      if (!(await ask(text, { ok: '취소하기', danger: true }))) return;
      try { await cancelRedo(ctx, id, sids.map((sid) => ({ sid, redo: cancelledRedo(data.attempts[sid]) }))); await load(); keepView(draw); } catch (err) { ctx.reportError(err, '다시 풀기 취소'); }
    };

    // ----- 행렬(학생 × 문항): 칸을 하나씩 고른다. 이미 보내고 아직 제출하지 않은 칸은 표시하고 고를 수 없다 -----
    const cellBtns = new Map();
    const summaryEl = h('p', { class: 'rx-sum', id: 'ex-redo-sum', role: 'status' });
    const openBtn = h('button', { type: 'button', class: 'btn primary', id: 'ex-redo-open', onclick: open }, '고른 칸 보내기');
    function refresh() {
      let n = 0; let bad = 0; const sids = new Set();
      for (const [k, el] of cellBtns) {
        const on = rePick.cells.has(k);
        el.classList.toggle('sel', on);
        el.setAttribute('aria-pressed', String(on));
        if (on) { n += 1; sids.add(k.split('|')[0]); const [sid, iid] = k.split('|'); if (verdictOf(sid, iid) !== 'correct') bad += 1; }
      }
      summaryEl.replaceChildren(...(n ? [h('b', {}, '선택: '), `학생 ${sids.size}명 · ${n}칸(그중 정답이 아닌 칸 `, h('b', {}, `${bad}`), '칸)'] : [h('b', {}, '선택: '), '고른 칸이 없습니다. 칸을 눌러 다시 풀 문항을 고르세요.']));
      openBtn.disabled = !n;
    }
    const setCells = (pred, on = true) => { if (!on) rePick.cells.clear(); for (const s of submitted) for (const x of items) if (pickable(s.sid, x.id) && pred(s.sid, x.id)) rePick.cells.add(kk(s.sid, x.id)); refresh(); };
    const toggleLine = (cellsOf) => {
      const ks = cellsOf.filter(([sid, iid]) => pickable(sid, iid)).map(([sid, iid]) => kk(sid, iid));
      const all = ks.length && ks.every((k) => rePick.cells.has(k));
      for (const k of ks) { if (all) rePick.cells.delete(k); else rePick.cells.add(k); }
      refresh();
    };
    const cell = (s, x) => {
      const v = verdictOf(s.sid, x.id);
      const sm = sum(s.sid);
      const row = sm?.rows.find((r) => r.id === x.id);
      const sent = lockedCell(s.sid, x.id);
      const after = row?.after && !sent ? row.after.verdict : null;
      const b = h('button', { type: 'button', class: `rx-cell ${after === 'correct' ? cls.correct : cls[v]}${after === 'correct' ? ' fixed' : ''}${sent ? ' sent' : ''}`, 'data-sid': s.sid, 'data-iid': x.id, disabled: sent,
        'aria-pressed': 'false', 'aria-label': `${s.number}번 학생 ${items.indexOf(x) + 1}번 문항 ${NAME[v]}${sent ? ', 다시 푸는 중' : after ? `, 다시 풀어 ${NAME[after]}` : ''}`,
        title: sent ? '이미 보냈고 아직 제출하지 않았습니다' : null,
        onclick: () => { const k = kk(s.sid, x.id); if (rePick.cells.has(k)) rePick.cells.delete(k); else rePick.cells.add(k); refresh(); } },
        h('span', { class: 'g' }, sent ? '↻' : GLYPH[v]), sent ? h('span', { class: 'tag' }, '푸는 중') : after ? h('span', { class: 'tag' }, `→${GLYPH[after]}`) : null);
      cellBtns.set(kk(s.sid, x.id), b);
      return h('td', {}, b);
    };
    const matrix = submitted.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'rx', id: 'ex-redo-matrix', style: `--rx-cols:${items.length}` },
      h('thead', {}, h('tr', {}, h('th', { class: 'corner' }, '학생'),
        ...items.map((x, i) => h('th', { class: 'colh' }, h('button', { type: 'button', class: 'rx-head', 'data-col': x.id, onclick: () => toggleLine(submitted.map((s) => [s.sid, x.id])) }, `${i + 1}번`),
          h('span', { class: 'cnt', 'data-wrong': x.id }, `오답 ${wrongCount(x.id)}명`),
          h('span', { class: 'bar' }, h('i', { style: `width:${submitted.length ? Math.round((wrongCount(x.id) / submitted.length) * 100) : 0}%` }))))),
      ),
      h('tbody', {}, submitted.map((s) => {
        const p = pend(s.sid).size;
        const bad = items.filter((x) => verdictOf(s.sid, x.id) !== 'correct').length;
        return h('tr', { 'data-rx-sid': s.sid, class: p ? 'busy' : null },
          h('th', { class: 'rowh' }, h('button', { type: 'button', class: 'rx-head', 'data-row': s.sid, onclick: () => toggleLine(items.map((x) => [s.sid, x.id])) }, `${s.number}번`),
            h('span', { class: p ? 'cnt busy' : 'cnt', 'data-busy': p ? s.sid : null }, p ? `푸는 중 ${p}문항` : `오답 ${bad}문항`)),
          ...items.map((x) => cell(s, x)));
      })))) : h('p', { class: 'muted small' }, '제출한 학생이 아직 없습니다.');

    const controls = h('div', {},
      h('div', { class: 'rx-legend small' }, ...['correct', 'mis', 'partial', 'blank'].map((v) => h('span', {}, h('i', { class: `sw ${cls[v]}` }, GLYPH[v]), NAME[v])),
        h('span', {}, h('i', { class: 'sw pick' }, '✓'), '다시 풀게 고른 칸'),
        h('span', {}, h('i', { class: 'sw sent' }, '↻'), '보냈고 아직 제출 전(고를 수 없음)')),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small ghost', id: 'ex-redo-wrong', onclick: () => setCells((sid, iid) => verdictOf(sid, iid) !== 'correct') }, '정답이 아닌 칸 모두'),
        h('button', { type: 'button', class: 'btn small ghost', id: 'ex-redo-all', onclick: () => setCells(() => true) }, '모든 칸'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => setCells(() => false, false) }, '선택 해제')),
      matrix, summaryEl, h('div', { class: 'row' }, openBtn));

    // ----- 보낸 현황·결과 표 -----
    const rows = inRedo.map((s) => {
      const a = data.attempts[s.sid];
      const sm = sum(s.sid);
      const busy = sm.status === 'open';
      return h('tr', { 'data-redo-sid': s.sid },
        h('td', {}, s.number),
        h('td', {}, h('span', { class: 'badge' }, busy ? '푸는 중' : '제출')),
        h('td', {}, sm.rows.map((r) => `${num[r.id]}번`).join(', ')),
        h('td', {}, `${sm.before}/${sm.max}`),
        h('td', { class: 'ex-redo-after' }, sm.after == null ? '' : `${sm.after}/${sm.max}`),
        h('td', { class: 'ex-redo-final' }, sm.final == null ? '' : `${sm.final}/${sm.max}`),
        h('td', {}, sm.rows.map((r) => (r.after ? `${num[r.id]}번 ${r.before.score}→${r.after.score}점${r.adopted === 'after' ? '(반영)' : '(처음 유지)'}` : '')).filter(Boolean).join(' · ')),
        h('td', {}, !closed && busy ? h('button', { type: 'button', class: 'btn small ghost', 'data-redo-cancel': s.sid, onclick: () => cancel([s.sid], `${s.number}번에게 보낸 다시 풀기를 취소할까요? 푸는 중이던 답은 사라지고, 이전에 제출한 결과는 남습니다.`) }, '보낸 것 취소') : null));
    });
    const table = rows.length ? h('div', { class: 'table-scroll' }, h('table', { class: 'roster', id: 'ex-redo-table' },
      h('thead', {}, h('tr', {}, ['번호', '상태', '보낸 문항', '처음 점수(그 문항)', '다시 푼 점수', '반영 점수', '문항별'].map((t) => h('th', {}, t)), h('th', {}, ''))),
      h('tbody', {}, rows))) : null;
    const card = h('section', { class: 'card', id: 'ex-redo' }, h('h3', {}, '고른 문항 다시 풀기'),
      closed
        ? h('p', { class: 'muted small', id: 'ex-redo-locked' }, '마감해서 다시 풀기를 보낼 수 없습니다(보내려면 "마감 풀기"). 제출한 다시 풀기는 채점에 반영되고, 다 풀지 못한 것은 처음 답을 씁니다.')
        : h('p', { class: 'muted small' }, '가로는 문항, 세로는 제출한 학생입니다. 칸을 하나씩 눌러 학생마다 다시 풀 문항을 고르세요(번호를 누르면 그 줄 전체). 마감하기 전에만 보낼 수 있고, "채점하기"를 누르면 문항마다 처음과 다시 푼 점수 중 높은 쪽 답으로 점수·성취수준·분석에 반영합니다(낮아지거나 빈칸이면 처음 답 유지). 처음 답은 기록으로 남습니다.'),
      closed ? null : controls, table,
      inRedo.some((s) => redoOf(data.attempts[s.sid]).status === 'open') && !closed ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small ghost', id: 'ex-redo-refresh', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await load(); keepView(draw); } catch (err) { b.disabled = false; ctx.reportError(err, '다시 풀기 현황'); } } }, '새로 고침')) : null);
    if (!closed) refresh();
    return card;
  }
}
