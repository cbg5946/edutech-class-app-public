// 제출 현황·채점·돌려주기 #/ws/{wid}/results (교사)
// 자동 채점(객관식·단답형, 교사 브라우저에서 계산) → 서술형 직접 채점 → 돌려주기 → 성적 CSV
import { h, kids, setTitle } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { toCsv, csvFileName, download } from '../../core/backup.js';
import { gradeSubmission, clampScore, totals, gradeRows, statusLabel, maxScore, penItem, verdictOf, VERDICTS } from '../../core/grading.js';
import { getWorksheet, getKey, loadResultsData, writeResults, setLocked, patchWorksheet } from './data.js';
import { wsState, dueLabel, numberLabels, groupOf, scored, isOpen } from './model.js';
import { pending, applicable, sameAnswer, suggestAll, loadSuggestions, loadUsage, unread, readAll, loadReads, agreement } from '../../core/aigrade.js';
import { penView, isPen } from '../../core/pen.js';
import { openNoteDialog } from '../notes/mini.js';
import { ask } from '../../core/ask.js';

export async function worksheetResultsPage(el, { id }, ctx) {
  setTitle('제출·채점');
  let ws; let key; let roster; let data;
  const load = async () => {
    [ws, key, roster, data] = await Promise.all([getWorksheet(ctx, id), getKey(ctx, id), ctx.roster(), loadResultsData(ctx, id)]);
  };
  try { await load(); } catch (e) { return ctx.reportError(e, '제출 현황 불러오기'); }
  if (!ws) { el.append(h('section', { class: 'card' }, h('h2', {}, '없는 학습지입니다'), h('a', { href: '#/ws' }, '목록'))); return; }
  setTitle(`${ws.title} 채점`);
  let showNames = false;
  const labels = numberLabels(ws.questions);
  let essayQ = (ws.questions || []).find((q) => q.type === 'essay')?.id || null;
  const penQs = (ws.questions || []).filter((q) => q.type === 'short' && q.pen === true);
  let penQ = penQs[0]?.id || null;
  const reads = {};
  /** 소문항이면 큰 문항 지문을 앞에 붙인 문제 글(AI에 보낼 때) */
  const promptFor = (q) => { const g = groupOf(ws.questions, q.id); return [g?.prompt, q.prompt].filter(Boolean).join('\n\n'); };
  // AI 채점 제안: 문항별 제안(aiSuggestions/{wid}_{qid}), 이번 달 사용량
  const sugs = {};
  const ai = { running: false, stop: false, status: '', usage: null, limit: ctx.cfg?.ai?.monthlyLimit || 300, enabled: ctx.cfg?.ai?.enabled !== false };
  const loadSugs = async (qid) => {
    if (!qid || sugs[qid]) return;
    try { sugs[qid] = await loadSuggestions(ctx, id, qid); } catch (e) { sugs[qid] = {}; ctx.reportError(e, 'AI 제안 불러오기'); }
  };
  await Promise.all([loadSugs(essayQ), loadReadsFor(penQ)]);
  loadUsage(ctx).then((n) => { ai.usage = n; drawEssay(); }).catch(() => {});

  const students = () => roster.filter((s) => s.active || data.subs[s.sid]);
  const handed = () => students().filter((s) => ['submitted', 'locked'].includes(data.subs[s.sid]?.status));

  const top = h('section', { class: 'card' });
  const table = h('section', { class: 'card' });
  const essay = h('section', { class: 'card', id: 'essay-grading' });
  const penBox = h('section', { class: 'card', id: 'pen-reading' });
  el.append(top, table, penBox, essay);

  function drawTop() {
    const n = handed().length;
    const graded = students().filter((s) => data.results[s.sid]).length;
    const released = students().filter((s) => data.results[s.sid]?.released).length;
    const locked = students().filter((s) => data.subs[s.sid]?.status === 'locked').length;
    const notIn = students().length - n;
    top.replaceChildren(
      h('div', { class: 'section-head' },
        h('h2', {}, `${ws.title} `, h('span', { class: `badge st-${wsState(ws)}` }, wsState(ws))),
        h('div', { class: 'row' }, h('a', { class: 'btn ghost', href: `#/ws/${id}/edit` }, '편집'))),
      h('p', { class: 'muted' }, `제출 ${n} / ${students().length}명 · 미제출 ${notIn}명 · 채점 ${graded}명 · 돌려줌 ${released}명 · 만점 ${maxScore(ws)}점`, ws.dueAt ? ` · ${dueLabel(ws.dueAt)}` : ''),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn primary', id: 'auto-grade', disabled: !n, onclick: (e) => autoGrade(e.currentTarget) }, '자동 채점'),
        h('button', { type: 'button', class: 'btn', disabled: !graded, onclick: (e) => release(e.currentTarget, true) }, '모두 돌려주기'),
        released ? h('button', { type: 'button', class: 'btn ghost', onclick: (e) => release(e.currentTarget, false) }, '돌려주기 취소') : null,
        h('button', { type: 'button', class: 'btn ghost', disabled: !n, onclick: (e) => lockAll(e.currentTarget) }, '제출한 답안 모두 잠그기'),
        h('button', { type: 'button', class: 'btn', id: 'unlock-all', disabled: !locked, onclick: (e) => unlockAll(e.currentTarget) }, `모두 잠금 해제${locked ? ` (${locked}명)` : ''}`),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => exportCsv() }, '성적 CSV'),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => reload() }, '↻ 새로고침')),
      h('label', { class: 'row small parent-toggle' },
        h('input', { type: 'checkbox', id: 'parent-visible', checked: !!ws.parentVisible, onchange: (e) => setParentVisible(e.currentTarget) }),
        h('span', {}, '학부모에게도 보이기'), h('span', { class: 'muted' }, '(“돌려주기”를 한 학생의 점수·문항별 점수와 학습지 자료(PDF)가 학부모 화면에 보입니다. 정답은 보이지 않습니다)')),
      h('p', { class: 'muted small' }, '자동 채점은 객관식·단답형만 합니다. 서술형은 아래에서 점수를 넣으세요. 돌려주기 전에는 학생에게 점수와 정답이 보이지 않습니다.'));
  }

  function drawTable() {
    const qs = (ws.questions || []).filter(scored);
    table.replaceChildren(h('h2', {}, '학생별'), h('div', { class: 'table-scroll' }, h('table', { class: 'roster grades' },
      h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '상태'), ...qs.map((q) => h('th', {}, labels[q.id])), h('th', {}, '총점'), h('th', {}, ''))),
      h('tbody', {}, students().map((s) => {
        const sub = data.subs[s.sid];
        const r = data.results[s.sid];
        return h('tr', { 'data-sid': s.sid },
          h('td', {}, `${s.number}번`),
          h('td', {}, statusLabel(sub, r)),
          ...qs.map((q) => {
            const it = r?.perQuestion?.[q.id];
            // 낸 답이 없는 학생·문항은 '미제출', 낸 답이 틀리면 '오답'(✗)으로 갈라 보인다
            const handedIn = ['submitted', 'locked'].includes(sub?.status);
            const v = !handedIn ? 'blank' : verdictOf(sub.answers?.[q.id], it);
            const text = v === 'blank' ? VERDICTS.blank.text : v === 'wrong' ? `✗ ${it.score}` : v === 'pending' ? '–' : String(it?.score ?? '');
            return h('td', { class: `v-${v}`, title: VERDICTS[v].text, 'data-verdict': v }, text);
          }),
          h('td', {}, r ? `${r.score}${r.pending ? '*' : ''}` : ''),
          h('td', {}, h('span', { class: 'row' },
            h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'note' }, 'aria-label': `${s.number}번 관찰 기록 남기기`, title: '관찰 기록 남기기',
              onclick: () => openNoteDialog(ctx, { sid: s.sid, label: `${s.number}번 관찰 기록`, text: `${ws.title}: `, area: 'learn', src: 'worksheet' }) }, ''),
            sub && sub.status !== 'draft' ? h('button', { type: 'button', class: `btn small ${sub.status === 'locked' ? 'unlock' : 'ghost'}`, 'aria-label': `${s.number}번 ${sub.status === 'locked' ? '잠금 해제' : '잠그기'}`,
              onclick: (e) => lockOne(e.currentTarget, s.sid, sub.status !== 'locked') }, sub.status === 'locked' ? '잠금 해제' : '잠그기') : null,
            r ? h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${s.number}번 ${r.released ? '돌려주기 취소' : '돌려주기'}`,
              onclick: (e) => release(e.currentTarget, !r.released, [s.sid]) }, r.released ? '↩' : '') : null)));
      })))),
    h('p', { class: 'muted small' }, '* 서술형 등 아직 점수가 없는 문항이 있음 · "미제출" = 답을 내지 않음, "✗ 0" = 낸 답이 틀림'),
    h('p', { class: 'muted small' }, '잠금 해제: 학생이 다시 고쳐 낼 수 있게 합니다(마감 전, 돌려주기 전에만 고칠 수 있음).'));
  }

  function drawEssay() {
    const eqs = (ws.questions || []).filter((q) => q.type === 'essay');
    if (!eqs.length) { essay.hidden = true; return; }
    essay.hidden = false;
    const q = eqs.find((x) => x.id === essayQ) || eqs[0];
    essayQ = q.id;
    const g = groupOf(ws.questions, q.id);
    const list = handed();
    essay.replaceChildren(...kids(
      h('div', { class: 'section-head' }, h('h2', {}, '서술형 채점'),
        h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: showNames, onchange: (e) => { showNames = e.target.checked; drawPen(); drawEssay(); } }), ' 번호 보기')),
      eqs.length > 1 ? h('div', { class: 'seg-group' }, eqs.map((x) => h('button', { type: 'button', disabled: ai.running, class: `seg${x.id === q.id ? ' on' : ''}`, onclick: async () => { essayQ = x.id; await loadSugs(x.id); drawEssay(); } }, `${labels[x.id]}번`))) : null,
      g?.prompt ? h('p', { class: 'muted small group-prompt' }, `${labels[g.id]}번 지문: ${g.prompt}`) : null,
      h('p', {}, h('b', {}, `${labels[q.id]}번 (${q.points}점) `), q.prompt || ''),
      key?.[q.id]?.note ? h('p', { class: 'muted small rubric' }, `채점 기준: ${key[q.id].note}`) : null,
      key?.[q.id]?.model ? h('p', { class: 'muted small' }, `모범 답안: ${key[q.id].model}`) : null,
      list.length ? (aiCur = { q, list }, aiBar(q, list)) : null,
      !list.length ? h('p', { class: 'muted' }, '아직 제출한 학생이 없습니다.') : null,
      ...list.map((s, i) => {
        const r = data.results[s.sid];
        const it = r?.perQuestion?.[q.id];
        const ans = data.subs[s.sid]?.answers?.[q.id] || '';
        const score = h('input', { type: 'number', min: '0', max: String(q.points), step: '0.5', value: it?.score ?? '', class: 'points', 'aria-label': `${showNames ? `${s.number}번` : `답안 ${i + 1}`} 점수` });
        const fb = h('input', { type: 'text', maxlength: '300', value: it?.feedback || '', placeholder: '피드백 (선택)', 'aria-label': `${showNames ? `${s.number}번` : `답안 ${i + 1}`} 피드백` });
        const saveOne = async () => {
          try {
            const cur = data.results[s.sid]?.perQuestion?.[q.id];
            const v = clampScore(score.value, q.points);
            // AI 제안을 적용한 뒤 피드백만 고치면 🤖 표시 유지, 점수를 바꾸면 선생님 점수로
            await saveManual(s.sid, q, v, fb.value.trim(), !!cur?.ai && cur.score === v);
            score.value = data.results[s.sid].perQuestion[q.id].score ?? '';
          } catch (e) { ctx.reportError(e, '서술형 점수 저장'); }
        };
        score.addEventListener('change', saveOne);
        fb.addEventListener('change', saveOne);
        const sg = sugs[q.id]?.[s.sid];
        const fresh = sameAnswer(sg, ans);
        const who = showNames ? `${s.number}번` : `답안 ${i + 1}`;
        return h('div', { class: 'essay-row', 'data-sid': s.sid },
          h('div', { class: 'who muted small' }, showNames ? `${s.number}번` : `답안 ${i + 1}`),
          isPen(ans) ? h('div', { class: 'essay-answer pen' }, penView(ans, `${who} 펜 답안`)) : h('p', { class: 'essay-answer' }, ans || '(빈 답)'),
          sg ? h('div', { class: `ai-sug${fresh ? '' : ' stale'}` },
            h('b', {}, `제안 ${sg.score}점`),
            fresh ? null : h('span', { class: 'small' }, ' (그 뒤 답이 바뀜, 다시 제안받으세요)'),
            sg.reason ? h('div', { class: 'small' }, `근거: ${sg.reason}`) : null,
            sg.feedback ? h('div', { class: 'small' }, `피드백: ${sg.feedback}`) : null,
            fresh ? h('button', { type: 'button', class: 'btn small', 'aria-label': `${who} AI 제안 적용`, onclick: async (e) => {
              e.currentTarget.disabled = true;
              try { await saveManual(s.sid, q, clampScore(sg.score, q.points), sg.feedback || '', true); drawEssay(); } catch (err) { ctx.reportError(err, 'AI 제안 적용'); }
            } }, '적용') : null) : null,
          h('div', { class: 'row wrap' }, score, h('span', { class: 'muted small' }, `/ ${q.points}점`), fb,
            it?.ai ? h('span', { class: 'muted small', title: 'AI 제안을 적용한 점수' }, '') : null));
      })));
  }

  // ----- AI 채점 제안 -----
  let aiCur = null;
  /** 점수를 넣은 뒤 버튼의 개수만 고친다(서술형 칸을 다시 그리면 입력 중인 칸의 포커스가 사라지므로) */
  function refreshAiBar() {
    const bar = essay.querySelector('#ai-bar');
    if (bar && aiCur) bar.replaceWith(aiBar(aiCur.q, aiCur.list));
  }
  function aiBar(q, list) {
    const entries = list.map((s) => ({ sid: s.sid, text: data.subs[s.sid]?.answers?.[q.id] || '' }));
    const todo = pending(entries, q.id, data.results, sugs[q.id]);
    const ready = applicable(entries, q.id, data.results, sugs[q.id]);
    const hasRubric = !!String(key?.[q.id]?.note || '').trim();
    return h('div', { class: 'ai-bar', id: 'ai-bar' },
      h('div', { class: 'row wrap' },
        ai.running
          ? h('button', { type: 'button', class: 'btn', onclick: () => { ai.stop = true; } }, '멈추기')
          : h('button', { type: 'button', class: 'btn primary', id: 'ai-suggest', disabled: !hasRubric || !todo.length, onclick: () => runAi(q, todo) },
            `AI 채점 제안 (점수 없는 답안 ${todo.length}개)`),
        h('button', { type: 'button', class: 'btn', id: 'ai-apply-all', disabled: ai.running || !ready.length, onclick: () => applyAll(q, ready) }, `모두 적용 (${ready.length}개)`),
        h('span', { class: 'muted small', id: 'ai-usage' }, ai.usage == null ? '' : `이번 달 AI ${ai.usage}/${ai.limit}회`)),
      ai.status ? h('p', { class: 'small', role: 'status', id: 'ai-status' }, ai.status) : null,
      !hasRubric ? h('p', { class: 'warn-text small' }, '채점 기준을 먼저 적으세요(학습지 편집 → 이 문항의 "채점 기준"). AI가 기준 없이 점수를 지어내지 않게 하려는 것입니다.') : null,
      !ai.enabled ? h('p', { class: 'warn-text small' }, 'AI 채점이 아직 설정되지 않았습니다. INSTALL.md 10절대로 GEMINI_API_KEY를 넣고 다시 배포하세요.') : null,
      h('p', { class: 'muted small', id: 'ai-privacy-note' }, '답안 글·손글씨 그림이 Google Gemini로 전달됩니다(학생 번호는 보내지 않습니다). 이름이 적힌 답안은 넣지 마세요. 제안은 선생님이 "적용"해야 점수가 되고, 학생에게는 돌려준 점수·피드백만 보입니다.'));
  }

  async function runAi(q, todo) {
    if (ai.running) return;
    ai.running = true; ai.stop = false;
    let got = 0;
    ai.status = `0 / ${todo.length}개 받는 중…`;
    drawEssay();
    try {
      await suggestAll(ctx, {
        wid: id, q: { ...q, prompt: promptFor(q) }, key: key?.[q.id], entries: todo,
        stop: () => ai.stop,
        onBatch: (map, usage) => {
          sugs[q.id] = { ...(sugs[q.id] || {}), ...map };
          got += Object.keys(map).length;
          if (usage) { ai.usage = usage.calls; ai.limit = usage.limit; }
          ai.status = `${got} / ${todo.length}개 받는 중…`;
          drawEssay();
        },
      });
      ai.status = ai.stop ? `멈췄습니다. ${got}개를 받았습니다.` : `${got}개 제안을 받았습니다. 확인하고 "적용"하세요.`;
    } catch (e) {
      ai.status = `${got}개를 받고 멈췄습니다: ${e.message}`;
      if (['ai/limit', 'ai/rate', 'ai/nokey', 'ai/timeout', 'ai/ai'].includes(e.code)) ctx.toast(e.message, { type: 'warn', ms: 6000 });
      else ctx.reportError(e, 'AI 채점 제안');
    } finally {
      ai.running = false;
      drawEssay();
    }
  }

  async function applyAll(q, ready) {
    if (!(await ask(`${ready.length}개 답안에 AI 제안 점수와 피드백을 넣습니다. 선생님이 이미 넣은 점수는 바꾸지 않습니다. 돌려주기 전에 확인하세요.`))) return;
    try {
      const out = {};
      for (const { sid } of ready) {
        const sg = sugs[q.id][sid];
        out[sid] = withManual(sid, q, clampScore(sg.score, q.points), sg.feedback || '', true);
      }
      await writeResults(ctx, id, out);
      Object.assign(data.results, out);
      track(`AI 제안 모두 적용 ${ready.length}`);
      ctx.toast(`${ready.length}개를 적용했습니다.`);
      drawAll();
    } catch (e) { ctx.reportError(e, 'AI 제안 모두 적용'); }
  }

  // ----- 펜 단답형: AI가 읽은 글 → 교사 확인 (STAGE4.md C-3) -----
  const penEntries = (q) => handed().map((s) => ({ sid: s.sid, s, text: data.subs[s.sid]?.answers?.[q.id] })).filter((e) => isPen(e.text) && e.text.pen);
  async function loadReadsFor(qid) {
    if (!qid || reads[qid]) return;
    try { reads[qid] = await loadReads(ctx, id, qid); } catch (e) { reads[qid] = {}; ctx.reportError(e, '펜 판독 불러오기'); }
  }
  /** 확인이 필요한가: 아직 확인 안 함 + (AI가 헷갈린다고 함 또는 읽은 글이 정답이 아님) */
  const needsCheck = (it, rd) => !it?.penOk && (!rd?.sure || it?.score === 0);
  const unconfirmed = () => penQs.flatMap((q) => penEntries(q).filter((e) => !data.results[e.sid]?.perQuestion?.[q.id]?.penOk).map((e) => e.sid));

  async function setPen(sid, q, text, ok) {
    const prev = data.results[sid] || { ...gradeSubmission(ws, key, data.subs[sid], null), released: false };
    const old = prev.perQuestion?.[q.id];
    const ai = old?.penAi ?? reads[q.id]?.[sid]?.text;
    const perQuestion = { ...prev.perQuestion, [q.id]: penItem(q, key?.[q.id], text, { ai, ok, feedback: old?.feedback }) };
    const t = totals(perQuestion);
    const next = { ...prev, perQuestion, score: t.score, pending: t.pending, max: maxScore(ws) };
    await writeResults(ctx, id, { [sid]: next });
    data.results[sid] = next;
  }

  function drawPen() {
    if (!penQs.length) { penBox.hidden = true; return; }
    penBox.hidden = false;
    const q = penQs.find((x) => x.id === penQ) || penQs[0];
    penQ = q.id;
    const entries = penEntries(q);
    const todo = unread(entries, reads[q.id]);
    const rows = entries.map((e) => ({ ...e, it: data.results[e.sid]?.perQuestion?.[q.id], rd: reads[q.id]?.[e.sid] }));
    rows.sort((a, b) => Number(needsCheck(b.it, b.rd)) - Number(needsCheck(a.it, a.rd)) || Number(!!a.it?.penOk) - Number(!!b.it?.penOk));
    const agree = agreement(rows.map((r) => r.it));
    penBox.replaceChildren(...kids(
      h('div', { class: 'section-head' }, h('h2', {}, '펜으로 쓴 단답형 확인'),
        agree ? h('span', { class: 'muted small', id: 'pen-agree' }, `AI 판독 일치율 ${agree.rate}% (확인 ${agree.n}개)`) : null),
      penQs.length > 1 ? h('div', { class: 'seg-group' }, penQs.map((x) => h('button', { type: 'button', class: `seg${x.id === q.id ? ' on' : ''}`, onclick: async () => { penQ = x.id; await loadReadsFor(x.id); drawPen(); } }, `${labels[x.id]}번`))) : null,
      h('p', {}, h('b', {}, `${labels[q.id]}번 `), q.prompt, h('span', { class: 'muted small' }, ` · 정답: ${[key?.[q.id]?.answer, ...(key?.[q.id]?.alternatives || [])].filter(Boolean).join(' / ')}`)),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn primary', id: 'pen-read', disabled: !todo.length || ai.running, onclick: () => runRead(q, todo) }, `펜 글씨 읽기 (${todo.length}개)`),
        h('span', { class: 'muted small' }, '10개씩 1번 부릅니다. 정답은 보내지 않습니다.')),
      h('p', { class: 'muted small' }, 'AI가 읽은 글은 제안입니다. 그림과 비교해 맞으면 "확인", 틀리면 글을 고치세요(고치면 확인된 것으로 봅니다). "확인 필요"가 위에 옵니다.'),
      !entries.length ? h('p', { class: 'muted' }, '펜으로 쓴 답안이 없습니다.') : null,
      ...rows.map(({ sid, s, text, it, rd }, i) => {
        const who = showNames ? `${s.number}번` : `답안 ${i + 1}`;
        const inp = h('input', { type: 'text', maxlength: '200', value: it?.penText ?? '', placeholder: '읽은 글', 'aria-label': `${who} 읽은 글` });
        inp.addEventListener('change', () => setPen(sid, q, inp.value.trim(), true).then(() => { drawPen(); drawTop(); drawTable(); }).catch((e) => ctx.reportError(e, '펜 답 고치기')));
        const check = needsCheck(it, rd);
        return h('div', { class: `pen-row${check ? ' check' : ''}${it?.penOk ? ' ok' : ''}`, 'data-sid': sid },
          h('div', { class: 'who muted small' }, showNames ? `${s.number}번` : `답안 ${i + 1}`,
            check ? h('span', { class: 'badge warn' }, ' 확인 필요') : null, it?.penOk ? h('span', { class: 'badge' }, ' ✓ 확인됨') : null),
          penView(text, `${who} 펜 답안`),
          h('div', { class: 'row wrap' }, inp,
            it?.penText != null ? h('span', { class: 'small' }, `${it.score} / ${it.max}점`) : h('span', { class: 'muted small' }, '아직 안 읽음'),
            rd && !rd.sure ? h('span', { class: 'small warn-text' }, 'AI: 헷갈림') : null,
            it?.penText != null && !it.penOk ? h('button', { type: 'button', class: 'btn small', 'aria-label': `${who} 확인`, onclick: () => setPen(sid, q, it.penText, true).then(() => { drawPen(); drawTop(); drawTable(); }).catch((e) => ctx.reportError(e, '펜 답 확인')) }, '확인') : null));
      })));
  }

  async function runRead(q, todo) {
    if (ai.running) return;
    ai.running = true;
    let got = 0;
    try {
      await readAll(ctx, {
        wid: id, q, prompt: promptFor(q), entries: todo,
        onBatch: async (map, usage) => {
          reads[q.id] = { ...(reads[q.id] || {}), ...map };
          if (usage) { ai.usage = usage.calls; ai.limit = usage.limit; }
          // 읽은 글로 바로 채점(교사 확인 전: penOk false). 교사가 이미 확인한 답은 건드리지 않음
          const out = {};
          for (const [sid, rd] of Object.entries(map)) {
            const prev = data.results[sid] || { ...gradeSubmission(ws, key, data.subs[sid], null), released: false };
            if (prev.perQuestion?.[q.id]?.penOk) continue;
            const perQuestion = { ...prev.perQuestion, [q.id]: penItem(q, key?.[q.id], rd.text, { ai: rd.text, ok: false, feedback: prev.perQuestion?.[q.id]?.feedback }) };
            const t = totals(perQuestion);
            out[sid] = { ...prev, perQuestion, score: t.score, pending: t.pending, max: maxScore(ws) };
          }
          if (Object.keys(out).length) { await writeResults(ctx, id, out); Object.assign(data.results, out); }
          got += Object.keys(map).length;
          drawPen();
        },
      });
      ctx.toast(`${got}개를 읽었습니다. 그림과 비교해 확인하세요.`);
    } catch (e) {
      if (String(e.code).startsWith('ai/')) ctx.toast(e.message, { type: 'warn', ms: 6000 }); else ctx.reportError(e, '펜 글씨 읽기');
    } finally {
      ai.running = false;
      drawAll();
    }
  }

  function drawAll() { drawTop(); drawTable(); drawPen(); drawEssay(); }

  /** 한 문항 점수를 손으로 넣은 결과(결과가 없으면 먼저 자동 채점으로 만든다). fromAi: AI 제안을 적용했는지 */
  function withManual(sid, q, score, feedback, fromAi = false) {
    const prev = data.results[sid];
    const base = prev || gradeSubmission(ws, key, data.subs[sid], null);
    const item = { ...(base.perQuestion[q.id] || { max: Number(q.points) || 0 }), score, manual: true, feedback: feedback || undefined, ai: fromAi || undefined };
    if (!feedback) delete item.feedback;
    if (!fromAi) delete item.ai;
    const perQuestion = { ...base.perQuestion, [q.id]: item };
    const t = totals(perQuestion);
    return { perQuestion, score: t.score, pending: t.pending, max: maxScore(ws), released: prev?.released || false };
  }

  async function saveManual(sid, q, score, feedback, fromAi = false) {
    const next = withManual(sid, q, score, feedback, fromAi);
    await writeResults(ctx, id, { [sid]: next });
    data.results[sid] = next;
    drawTop(); drawTable(); refreshAiBar();
    ctx.toast('저장했습니다.', { ms: 1200 });
  }

  async function autoGrade(btn) {
    btn.disabled = true;
    try {
      const out = {};
      for (const s of handed()) {
        const prev = data.results[s.sid];
        const r = gradeSubmission(ws, key, data.subs[s.sid], prev);
        out[s.sid] = { ...r, released: prev?.released || false };
      }
      await writeResults(ctx, id, out);
      Object.assign(data.results, out);
      track(`자동 채점 ${Object.keys(out).length}명`);
      ctx.toast(`${Object.keys(out).length}명을 채점했습니다.`);
      drawAll();
    } catch (e) { ctx.reportError(e, '자동 채점'); } finally { btn.disabled = false; }
  }

  async function setParentVisible(box) {
    const on = box.checked;
    box.disabled = true;
    try {
      await patchWorksheet(ctx, id, { parentVisible: on });
      ws.parentVisible = on;
      track(`학부모 공개 ${on ? '켜기' : '끄기'}`);
      ctx.toast(on ? '학부모에게도 보이게 했습니다.' : '학부모에게 보이지 않게 했습니다.');
    } catch (e) { box.checked = !on; ctx.reportError(e, '학부모 공개'); } finally { box.disabled = false; }
  }

  async function release(btn, on, sids) {
    const target = (sids || students().map((s) => s.sid)).filter((sid) => data.results[sid]);
    if (on && !sids) {
      const pend = target.filter((sid) => data.results[sid].pending).length;
      const pen = new Set(unconfirmed()).size;
      const msg = [pend ? `${pend}명은 아직 점수가 없는 문항이 있습니다.` : '', pen ? `${pen}명은 펜 답안 판독을 아직 확인하지 않았습니다.` : ''].filter(Boolean).join(' ');
      if (msg && !(await ask(`${msg} 그래도 돌려줄까요?`, { ok: '돌려주기' }))) return;
    }
    btn.disabled = true;
    try {
      const out = Object.fromEntries(target.map((sid) => [sid, { ...data.results[sid], released: on }]));
      await writeResults(ctx, id, out);
      Object.assign(data.results, out);
      track(`돌려주기 ${on ? '' : '취소 '}${target.length}명`);
      ctx.toast(on ? `${target.length}명에게 돌려줬습니다.` : '돌려주기를 취소했습니다.');
      drawAll();
    } catch (e) { ctx.reportError(e, '돌려주기'); } finally { btn.disabled = false; }
  }

  async function lockOne(btn, sid, on) {
    btn.disabled = true;
    try {
      await setLocked(ctx, id, [sid], on);
      data.subs[sid].status = on ? 'locked' : 'submitted';
      if (!on && !isOpen(ws)) ctx.toast('잠금은 풀렸지만 마감된 학습지라 학생이 고치려면 편집에서 마감을 풀거나 마감 시각을 늦춰야 합니다.', { type: 'warn', ms: 6000 });
      drawAll();
    } catch (e) { ctx.reportError(e, '잠그기'); }
  }
  async function unlockAll(btn) {
    const sids = students().filter((s) => data.subs[s.sid]?.status === 'locked').map((s) => s.sid);
    if (!sids.length) return ctx.toast('잠긴 답안이 없습니다.');
    btn.disabled = true;
    try {
      await setLocked(ctx, id, sids, false);
      for (const sid of sids) data.subs[sid].status = 'submitted';
      ctx.toast(`${sids.length}명의 잠금을 풀었습니다.${isOpen(ws) ? '' : ' (마감된 학습지라 학생이 고치려면 편집에서 마감을 풀거나 마감 시각을 늦추세요.)'}`, { ms: 5000 });
      drawAll();
    } catch (e) { ctx.reportError(e, '잠금 해제'); } finally { btn.disabled = false; }
  }
  async function lockAll(btn) {
    const sids = handed().filter((s) => data.subs[s.sid].status === 'submitted').map((s) => s.sid);
    if (!sids.length) return ctx.toast('잠글 답안이 없습니다.');
    btn.disabled = true;
    try {
      await setLocked(ctx, id, sids, true);
      for (const sid of sids) data.subs[sid].status = 'locked';
      ctx.toast(`${sids.length}명의 답안을 잠갔습니다.`);
      drawAll();
    } catch (e) { ctx.reportError(e, '모두 잠그기'); } finally { btn.disabled = false; }
  }

  function exportCsv() {
    download(csvFileName(`grades_${id.slice(0, 6)}`), toCsv(gradeRows(ws, students(), data.subs, data.results)));
    track('성적 CSV');
  }

  async function reload() {
    try { await load(); drawAll(); } catch (e) { ctx.reportError(e, '새로고침'); }
  }

  drawAll();
}
