// 일정 화면의 "교육과정 파일에서 가져오기" 창. 설계: STAGE16.md. 계산은 curriculum.js, 파일 읽기는 curriculumread.js.
// 흐름: 파일 고르기 → 학사일정 쪽 확인 → AI(또는 간이)로 정리 → 미리보기(항목마다 추가·건너뛰기·덮어쓰기) → 교사가 눌러야 반영.
import { h } from './ui.js';
import { track } from './errors.js';
import { holidayName } from './holidays.js';
import { EVENT_TYPES, TITLE_MAX, parseYmd, syncShared } from './schedule.js';
import { callAiGrade } from './aigrade.js';
import { getSettings, saveSettings } from '../features/attendance/data.js';
import { readPages, fileKind, MAX_FILE_MB } from './curriculumread.js';
import { buildSchedule, pickPages, parsePageRange, simpleItems, expandItems, planAgainst, actionsFor, ACTION_LABEL, buildWrites, vacationSpans, trimTerms, findStatedDays, countSchoolDays } from './curriculum.js';
import { ask } from './ask.js';

const md = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}.${d.getDate()}.`; };
const WK = ['일', '월', '화', '수', '목', '금', '토'];
const dlabel = (s) => (s ? `${md(s)}(${WK[parseYmd(s).getDay()]})` : '날짜 없음');
const eventsCol = (ctx) => ctx.F.collection(ctx.db, 'events');

/** 이미 있는 일정(학년도 범위) */
async function loadExisting(ctx, from, to) {
  const q = ctx.F.query(eventsCol(ctx), ctx.F.where('date', '>=', from), ctx.F.where('date', '<=', to));
  return (await ctx.F.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** 가져온 묶음 목록 { batch, count, at } */
export async function loadBatches(ctx) {
  const snap = await ctx.F.getDocs(ctx.F.query(eventsCol(ctx), ctx.F.where('src', '==', 'curriculum')));
  const map = new Map();
  for (const d of snap.docs) {
    const b = d.data().batch || '';
    (map.get(b) || map.set(b, { batch: b, ids: [] }).get(b)).ids.push(d.id);
  }
  return [...map.values()].map((x) => ({ ...x, count: x.ids.length, at: Number(String(x.batch).replace(/^cur-/, '')) || 0 })).sort((a, b) => b.at - a.at);
}

async function inChunks(list, fn, n = 20) { for (let i = 0; i < list.length; i += n) await Promise.all(list.slice(i, i + n).map(fn)); }

export function openCurriculumImport(ctx, { onDone } = {}) {
  const dialog = h('dialog', { class: 'ev-dialog cur-dialog', id: 'cur-dialog' });
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  const close = () => dialog.close();
  const st = { file: null, pages: [], pick: [], sched: null, rows: [], existing: [], terms: [], grade: '', mode: '', year: null, stated: null, spans: [] };

  const shell = (...body) => {
    dialog.replaceChildren(h('div', { class: 'cur-head' }, h('h2', {}, '교육과정 파일에서 일정 가져오기'), h('button', { type: 'button', class: 'btn ghost small', onclick: close, 'aria-label': '닫기' }, '✕')), ...body.filter(Boolean));
  };
  const err = (e) => { ctx.reportError?.(e, '교육과정 가져오기'); };

  // ----- 1. 파일 고르기 -----
  function stepFile(message = '') {
    const input = h('input', { type: 'file', accept: '.hwp,.hwpx,.pdf', id: 'cur-file' });
    const status = h('p', { class: 'muted small', role: 'status' }, message);
    const batchBox = h('div', { class: 'cur-batches' });
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (!fileKind(f.name)) { status.textContent = 'HWP·HWPX·PDF 파일만 읽을 수 있습니다. 다른 형식이면 한글 프로그램에서 HWPX나 PDF로 저장해서 올려 주세요.'; return; }
      input.disabled = true;
      try {
        status.textContent = fileKind(f.name) === 'pdf' ? '글자를 읽는 중…' : '글자를 읽는 중… (처음 한 번은 변환 프로그램을 내려받느라 오래 걸립니다)';
        st.file = f;
        st.pages = await readPages(f, { onProgress: (i, n) => { status.textContent = `글자를 읽는 중… ${i}/${n}쪽`; } });
        st.pick = pickPages(st.pages);
        stepPages();
      } catch (e) { input.disabled = false; input.value = ''; status.textContent = e.message || '파일을 읽지 못했습니다.'; if (!/^cur\//.test(e.code || '')) err(e); }
    });
    const showBatches = h('button', { type: 'button', class: 'btn ghost small', onclick: async (ev) => {
      ev.currentTarget.disabled = true;
      try { drawBatches(batchBox, await loadBatches(ctx)); } catch (e) { err(e); }
    } }, '이전에 가져온 일정 보기·취소');
    shell(
      h('p', { class: 'muted small' }, `HWP·HWPX·PDF 파일 (${MAX_FILE_MB}MB까지). 파일은 이 기기 안에서만 읽고, 학사일정이 있는 쪽의 글(그림 없이)만 AI에 보냅니다. 구형 HWP는 읽히지 않으면 HWPX나 PDF로 저장해서 올려 주세요.`),
      h('label', { class: 'block' }, '교육과정 파일', input), status,
      h('details', {}, h('summary', {}, '무엇을 읽나요?'), h('p', { class: 'muted small' }, '학사일정(재량휴업일·개교기념일·방학식·행사·평가·상담 주간)과 1·2학기 기간을 읽고, 문서에 적힌 연간 수업일수와 앱 계산을 견줘 봅니다. 반영 전에 항상 이 화면에서 직접 확인합니다.')),
      h('div', { class: 'row' }, showBatches), batchBox);
  }

  function drawBatches(box, list) {
    box.replaceChildren(...(list.length ? list.map((b) => h('div', { class: 'row cur-batch' },
      h('span', {}, `${b.at ? new Date(b.at).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '날짜 모름'} · ${b.count}건`),
      h('button', { type: 'button', class: 'btn danger small', onclick: async (ev) => {
        const btn = ev.currentTarget;   // 확인 창을 기다린 뒤에는 이벤트에서 읽을 수 없다
        if (!(await ask(`이 가져오기로 추가된 일정 ${b.count}건을 모두 지울까요? (이 가져오기로 새로 만든 일정만 지워집니다. 덮어쓴 일정은 그대로입니다.)`, { ok: '지우기', danger: true }))) return;
        btn.disabled = true;
        try { await inChunks(b.ids, async (id) => { await ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'events', id)); await syncShared(ctx, id); }); track('교육과정 가져오기 취소'); ctx.toast(`${b.count}건을 지웠습니다.`); drawBatches(box, await loadBatches(ctx)); } catch (e) { err(e); }
      } }, '이 묶음 지우기'))) : [h('p', { class: 'muted small' }, '가져온 일정이 없습니다.')]));
  }

  // ----- 2. 쪽 확인 -----
  function stepPages(message = '') {
    const total = st.pages.length;
    const pagesInput = h('input', { type: 'text', id: 'cur-pages', value: st.pick.map((i) => i + 1).join(', '), placeholder: '예: 36-37', autocomplete: 'off' });
    const msg = h('p', { class: 'form-error', role: 'alert' }, message);
    const cost = h('p', { class: 'muted small', id: 'cur-cost' });
    const refresh = () => {
      const pick = parsePageRange(pagesInput.value, total);
      if (!pick) { msg.textContent = `쪽 번호를 확인하세요. 예: 36-37 (전체 ${total}쪽)`; return null; }
      msg.textContent = '';
      st.pick = pick;
      st.sched = buildSchedule(pick.map((i) => st.pages[i]), { year: st.year });
      cost.textContent = `AI에 보낼 글: 약 ${st.sched.text.length.toLocaleString()}자${st.sched.resolved ? ' (달력 표의 날짜를 풀어 둠)' : ''} · 학기 기간 ${st.sched.terms.length ? st.sched.terms.map((t) => `${t.term}학기 ${md(t.start)}~${md(t.end)}`).join(', ') : '못 찾음'}`;
      return st.sched;
    };
    pagesInput.addEventListener('input', refresh);
    const run = (mode) => async (ev) => {
      const s = refresh();
      if (!s) return;
      if (s.text.trim().length < 10) { msg.textContent = '이 쪽에서 읽을 글을 찾지 못했습니다. 쪽 번호를 바꿔 보세요.'; return; }
      const btn = ev.currentTarget; btn.disabled = true;
      try { await analyze(mode); } catch (e) {
        btn.disabled = false;
        const quiet = /^ai\//.test(e.code || '');
        msg.textContent = quiet ? `${e.message} AI 없이 "간이로 읽기"를 쓸 수 있습니다.` : '정리하지 못했습니다. 다시 시도해 주세요.';
        if (!quiet) err(e);
      }
    };
    shell(
      h('p', {}, `${st.file.name} — 전체 ${total}쪽`),
      st.pick.length ? h('p', { id: 'cur-found' }, `학사일정으로 보이는 쪽: ${st.pick.map((i) => i + 1).join(', ')}쪽 (파일 맨 앞이 1쪽, 인쇄된 쪽 번호와 다를 수 있음)`) : h('p', { class: 'warn-text', id: 'cur-notfound' }, '학사일정 쪽을 찾지 못했습니다. 쪽 번호를 직접 입력하세요.'),
      h('label', { class: 'block' }, '읽을 쪽', pagesInput), cost, msg,
      h('div', { class: 'row ev-actions' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => stepFile() }, '← 다른 파일'),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn', id: 'cur-simple', onclick: run('simple') }, '간이로 읽기 (AI 없음)'),
        h('button', { type: 'button', class: 'btn primary', id: 'cur-ai', onclick: run('ai') }, 'AI로 정리 (1회 사용)')));
    refresh();
  }

  async function analyze(mode) {
    const s = st.sched;
    let items; let terms = s.terms; let year = s.schoolYear;
    if (mode === 'ai') {
      const out = await callAiGrade(ctx, { task: 'schedule', text: s.text, ...(year ? { year } : {}) });
      items = out.schedule.items;
      if (!terms.length) terms = out.schedule.terms;
      year = year || out.schedule.schoolYear || null;
      ctx.toast?.(`AI 사용: 이번 달 ${out.usage.calls}/${out.usage.limit}회`);
    } else {
      items = simpleItems(s.notes);
    }
    st.mode = mode; st.year = year;
    const base = expandItems(items, { holiday: holidayName, schoolYear: year });
    const dates = base.map((r) => r.date).filter(Boolean).sort();
    const from = year ? `${year}-02-01` : dates[0] || '2000-01-01';
    const to = year ? `${year + 1}-03-31` : dates[dates.length - 1] || '2100-01-01';
    st.existing = await loadExisting(ctx, from, to);
    st.rows = planAgainst(base, st.existing);
    const cur = await getSettings(ctx);
    st.stated = findStatedDays(st.pick.map((i) => st.pages[i].runs.map((r) => r.text).join(' ')).join(' '));
    st.spans = vacationSpans(items.map((it) => ({ ...it, endDate: it.endDate || '' })), holidayName);
    terms = trimTerms(terms, st.spans);
    st.terms = terms.map((t) => ({ ...t, current: cur.terms[t.term - 1] || { start: '', end: '' } }))
      .map((t) => ({ ...t, apply: t.current.start !== t.start || t.current.end !== t.end }));
    track(`교육과정 읽기 ${mode} ${st.rows.length}건`);
    stepPreview();
  }

  // ----- 3. 미리보기 -----
  function replan(r) {
    const [p] = planAgainst([{ ...r, checked: r.action === 'add' || r.checked }], st.existing);
    Object.assign(r, { status: p.status, match: p.match });
    if (!actionsFor(r.status).includes(r.action)) r.action = p.action;
  }
  function applyGrade() {
    for (const r of st.rows) {
      const other = st.grade && r.grades.length && !r.grades.includes(Number(st.grade));
      r.warn = r.warn.filter((w) => w !== '다른 학년');
      if (other) { r.warn.push('다른 학년'); r.action = 'skip'; }
    }
  }

  function stepPreview() {
    const body = h('div', { class: 'cur-rows', id: 'cur-rows' });
    const sum = h('p', { class: 'muted small', id: 'cur-sum', role: 'status' });
    const grade = h('select', { id: 'cur-grade', 'aria-label': '내 학년' }, h('option', { value: '' }, '모든 학년'), ...[1, 2, 3, 4, 5, 6].map((g) => h('option', { value: String(g) }, `${g}학년 것만`)));
    grade.addEventListener('change', () => { st.grade = grade.value; applyGrade(); draw(); });
    const hasGrades = st.rows.some((r) => r.grades.length);
    const termBox = h('div', { class: 'cur-terms' }, ...st.terms.map((t) => h('label', { class: 'row cur-term' },
      h('input', { type: 'checkbox', checked: t.apply, onchange: (e) => { t.apply = e.target.checked; drawCheck(); } }),
      h('span', {}, `${t.term}학기 기간: ${t.current.start ? `${md(t.current.start)}~${md(t.current.end)}` : '(설정 없음)'} → `), h('strong', {}, `${t.start}~${t.end}`), t.trimmed ? h('span', { class: 'muted small' }, ' (방학 제외)') : null)));
    const checkBox = h('p', { class: 'muted small', id: 'cur-check', role: 'status' });
    const drawCheck = () => {
      if (!st.stated) { checkBox.textContent = ''; return; }
      const used = st.terms.map((t) => (t.apply ? { start: t.start, end: t.end } : t.current)).filter((t) => t.start && t.end);
      if (!used.length) { checkBox.textContent = `문서의 연간 수업일수 ${st.stated}일. 학기 기간을 설정하면 앱 계산과 견줍니다.`; return; }
      const closed = new Set(st.existing.filter((e) => e.type === '휴업').map((e) => e.date));
      for (const r of st.rows) if (r.type === '휴업' && r.date && (r.action === 'add' || r.action === 'overwrite')) closed.add(r.date);
      const mine = countSchoolDays(used, { closed, holiday: holidayName });
      const diff = mine - st.stated;
      checkBox.className = `small ${Math.abs(diff) <= 2 ? 'muted' : 'warn-text'}`;
      checkBox.textContent = Math.abs(diff) <= 2
        ? `수업일수 검산: 문서 ${st.stated}일 · 앱 계산 ${mine}일 (차이 ${diff >= 0 ? '+' : ''}${diff}일, 거의 같음)`
        : `수업일수 검산: 문서 ${st.stated}일 · 앱 계산 ${mine}일 (차이 ${diff >= 0 ? '+' : ''}${diff}일). 방학이나 재량휴업일이 빠졌거나 학기 기간이 다를 수 있습니다. 위 목록을 확인하세요.`;
    };

    function draw() {
      body.replaceChildren(...st.rows.map((r) => {
        const locked = r.skip === 'long';
        const acts = locked ? ['skip'] : actionsFor(r.status).filter((a) => !(a === 'overwrite' && r.match?.gcalId));
        const date = h('input', { type: 'date', value: r.date, 'aria-label': '날짜', disabled: locked, onchange: (e) => { r.date = e.target.value; r.warn = r.warn.filter((w) => w !== '확인 필요'); if (!r.date) r.action = 'skip'; else if (r.action === 'skip' && r.status === 'new' && !r.warn.length) r.action = 'add'; replan(r); draw(); } });
        const title = h('input', { type: 'text', value: r.title, maxlength: TITLE_MAX, 'aria-label': '일정 이름', disabled: locked, onchange: (e) => { r.title = e.target.value.trim().slice(0, TITLE_MAX) || r.title; replan(r); draw(); } });
        const type = h('select', { 'aria-label': '업무', disabled: locked, class: r.type === '휴업' ? 'cur-closed' : '', onchange: (e) => { r.type = e.target.value; draw(); } }, ...EVENT_TYPES.map((t) => h('option', { value: t, selected: t === r.type }, t)));
        const act = h('select', { 'aria-label': '동작', disabled: locked, class: `cur-act cur-act-${r.action}`, onchange: (e) => { r.action = e.target.value; draw(); } },
          ...acts.map((a) => h('option', { value: a, selected: a === r.action }, ACTION_LABEL[a])));
        const note = [
          r.status === 'same' ? '이미 있음' : '', r.status === 'moved' ? `일정 변경? 기존 ${dlabel(r.match.date)}` : '',
          r.grades.length ? `${r.grades.join('·')}학년` : '', ...r.warn,
        ].filter(Boolean);
        return h('div', { class: `cur-row cur-${r.status}${r.action === 'skip' ? ' cur-off' : ''}`, 'data-key': r.key }, act, date, title, type,
          h('span', { class: 'cur-note small' }, note.join(' · ')), r.type === '휴업' ? h('span', { class: 'cur-badge', title: '출결 수업일수에서 빠집니다' }, '수업일수 제외') : null);
      }));
      const c = { add: 0, overwrite: 0, skip: 0 };
      for (const r of st.rows) c[r.action] += 1;
      sum.textContent = `추가 ${c.add} · 덮어쓰기 ${c.overwrite} · 건너뛰기 ${c.skip}${st.mode === 'simple' ? ' · 간이로 읽은 결과라 업무·이름이 틀릴 수 있습니다' : ''}`;
      go.disabled = c.add + c.overwrite === 0 && !st.terms.some((t) => t.apply);
      drawCheck();
    }

    const go = h('button', { type: 'button', class: 'btn primary', id: 'cur-apply', onclick: () => apply(go) }, '선택한 대로 반영');
    shell(
      h('p', { class: 'muted small' }, `읽은 일정 ${st.rows.length}건. 항목마다 동작을 고르고, 날짜·이름·업무는 고칠 수 있습니다. 아래 "선택한 대로 반영"을 누르기 전에는 아무것도 저장되지 않습니다.`),
      st.terms.length ? h('div', {}, h('h3', {}, '학기 기간 (출결 설정)'), termBox) : null,
      hasGrades ? h('label', { class: 'block' }, '내 학년', grade) : null,
      sum, body, checkBox,
      h('div', { class: 'row ev-actions' },
        h('button', { type: 'button', class: 'btn ghost', onclick: () => stepPages() }, '← 다시 읽기'),
        h('span', { class: 'spacer' }), h('button', { type: 'button', class: 'btn ghost', onclick: close }, '취소'), go));
    draw();
  }

  // ----- 4. 반영 -----
  async function apply(btn) {
    const batch = `cur-${Date.now()}`;
    const w = buildWrites(st.rows, batch);
    btn.disabled = true;
    try {
      await inChunks(w.adds, (v) => ctx.F.addDoc(eventsCol(ctx), { ...v, updatedAt: ctx.F.serverTimestamp() }));
      await inChunks(w.updates, async (u) => { await ctx.F.updateDoc(ctx.F.doc(ctx.db, 'events', u.id), { ...u.value, updatedAt: ctx.F.serverTimestamp() }); await syncShared(ctx, u.id); });   // 공개한 일정이면 학생·학부모용 사본도 맞춘다
      const picked = st.terms.filter((t) => t.apply);
      if (picked.length) {
        const cur = await getSettings(ctx);
        const terms = cur.terms.map((t) => ({ ...t }));
        for (const t of picked) terms[t.term - 1] = { start: t.start, end: t.end };
        await saveSettings(ctx, { ...cur, terms });
      }
      track(`교육과정 반영 추가${w.adds.length} 덮어쓰기${w.updates.length}`);
      ctx.toast?.(`일정 추가 ${w.adds.length} · 덮어쓰기 ${w.updates.length}${picked.length ? ` · 학기 기간 ${picked.length}개 저장` : ''}`, { ms: 5000 });
      onDone?.();
      close();
    } catch (e) { btn.disabled = false; err(e); }
  }

  stepFile();
  dialog.showModal();
  return dialog;
}
