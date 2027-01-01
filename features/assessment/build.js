// 시험 구성 #/exam/{eid}/edit (교사). 문항 세트를 가져오거나 문항 은행에서 검수 완료 문항을 골라 넣고, 이원목적분류표·구성 경고를 보며 저장·공개한다.
// 저장할 때 학생용 사본(문제·선택지 글만)은 exams에, 정답·루브릭 사본은 examKeys에 넣는다. 공개 뒤에는 문항을 바꿀 수 없다.
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { go, replaceHash } from '../../core/router.js';
import { mathText } from '../../core/mathtext.js';
import { fold } from '../../core/fold.js';
import { iconEl } from '../../core/icons.js';
import { track } from '../../core/errors.js';
import { getExam, getExamKey, createExam, saveExam, saveExamScope, patchExam, deleteExam, listItems, listCriteria, listMis, loadExamData } from './data.js';
import { audOf, LEVELS, examTooBig, blueprint, publicItem, keyItem, examState, EXAM_STATE, DEFAULTS, COG, DIFF, USE, LIMITS, showCode, inScope, settingsLine } from './model.js';
import { subnav } from './list.js';
import { setDirty } from '../../core/dirty.js';
import { loadPacing, pacingNeeded, loadClassBooks, scopeEditor, requestHere } from './scope.js';
import { importPanel } from './import.js';
import { retestPanel } from './retest.js';
import { ask } from '../../core/ask.js';

const toLocal = (t) => {
  if (!t) return '';
  const d = t.toDate ? t.toDate() : new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
// 새 시험(#/exam/new/edit)은 처음 저장할 때 만든다. 눌렀다가 그냥 나가도 빈 시험이 남지 않는다
const blankExam = () => ({ title: '', items: [], published: false, closed: false, released: false, aud: ['all'] });
const blankKey = () => ({ items: {}, criteria: {}, mis: {} });
const fromLocal = (s) => (s ? new Date(s) : null);

export async function examEditPage(el, params, ctx) {
  let id = params.id === 'new' ? null : params.id;   // null = 아직 저장하지 않은 새 시험
  setTitle('시험 구성');
  let ex; let key; let bank; let criteria; let mis; let roster;
  try {
    [ex, key, bank, criteria, mis, roster] = await Promise.all([id ? getExam(ctx, id) : blankExam(), id ? getExamKey(ctx, id) : blankKey(), listItems(ctx), listCriteria(ctx), listMis(ctx), ctx.roster()]);
  } catch (e) { return ctx.reportError(e, '시험 불러오기'); }
  if (!ex) { el.append(h('section', { class: 'card' }, h('h2', {}, '없는 시험입니다'), h('a', { href: '#/exam' }, '목록으로'))); return; }
  setTitle(ex.title || '새 시험');
  const critMap = Object.fromEntries(criteria.map((c) => [c.id, c]));
  const bankMap = Object.fromEntries(bank.map((b) => [b.id, b]));
  let picked = (ex.items || []).map((x) => x.id);
  const itemOf = (iid) => (ex.published ? key.items?.[iid] : bankMap[iid] || key.items?.[iid]);
  const s = {
    title: ex.title, limitMin: ex.limitMin ?? DEFAULTS.minutes, startAt: toLocal(ex.startAt), endAt: toLocal(ex.endAt),
    reach: ex.levels?.reach ?? DEFAULTS.reach, support: ex.levels?.support ?? DEFAULTS.support, minPer: ex.minPerCriterion ?? DEFAULTS.minPerCriterion,
    aud: new Set(ex.aud && !ex.aud.includes('all') ? ex.aud : []),   // 비면 반 전체
  };
  let dirty = false;
  setDirty(() => dirty);   // 경로 표시줄을 눌러 나갈 때 저장 안 한 내용이 있으면 묻는다
  const pf = { cid: '', use: 'main' };

  const bpBox = h('div', { id: 'ex-blueprint' });
  const importedBox = h('div', { id: 'ex-imported-box' });
  const pickedBox = h('div', { id: 'ex-picked' });
  const poolBox = h('div', { id: 'ex-pool' });
  const actions = h('div', { class: 'ws-savebar', id: 'ex-actions' });   // 화면 아래에 고정
  const setLine = h('span', { class: 'fold-meta', id: 'ex-set-line' });
  const tierNote = h('p', { class: 'small', id: 'ex-tier-note' });
  const locked = () => !!ex.published;
  const mark = () => { dirty = true; drawActions(); drawLine(); drawStepper(); };
  const drawLine = () => { setLine.textContent = settingsLine({ ...s, aud: s.aud.size }); };

  // 문항 만들기 요청문에서 마지막으로 정한 난이도·인지 수준 비율(이 브라우저에 기억됨). 없으면 기본값과 비교
  const savedTarget = () => { try { const o = JSON.parse(localStorage.getItem('itemreq:v1') || 'null'); return o ? { diff: o.diff, cog: o.cog } : null; } catch { return null; } };
  function drawBlueprint() {
    const items = picked.map(itemOf).filter(Boolean);
    const misList = mis.map((m) => ({ id: m.id, code: m.code, ccode: m.ccode, name: m.name }));
    const bp = blueprint(items, { misList, criteria: critMap, minPer: s.minPer, target: savedTarget() });
    const pct = (n) => (bp.total ? `${n} (${bp.pct(n)}%)` : '0');
    const n = bp.warnings.length;
    bpBox.replaceChildren(fold('이원목적분류표', [
      h('p', { class: 'small' }, '문항마다 무엇을(성취기준) 어떤 생각으로(지식·적용·추론) 묻는지 정리한 표입니다. 한쪽으로 치우쳤는지 볼 때 씁니다.'),
      h('p', { class: 'muted small' }, `기본: ${DEFAULTS.count}문항, 성취기준별 2~3문항, 난이도 하 30·중 50·상 20%, 인지 수준 지식·이해 40·적용 40·추론 20%.`),
      bp.total ? h('div', { class: 'table-scroll' }, h('table', { class: 'roster bp-table' },
        h('thead', {}, h('tr', {}, h('th', {}, '성취기준'), ...Object.values(COG).map((c) => h('th', {}, c)), h('th', {}, '계'))),
        h('tbody', {}, bp.rows.map((r) => h('tr', { class: r.total < s.minPer ? 'warn-row' : null },
          h('td', {}, showCode(critMap[r.cid]?.code) || '(없음)', h('div', { class: 'muted small' }, (critMap[r.cid]?.text || '').slice(0, 50))),
          ...Object.keys(COG).map((k) => h('td', {}, r[k] || '')), h('td', {}, h('b', {}, r.total)))),
        h('tr', {}, h('td', {}, h('b', {}, '계')), ...Object.keys(COG).map((k) => h('td', {}, pct(bp.cog[k]))), h('td', {}, h('b', {}, bp.total)))))) : h('p', { class: 'muted' }, '아직 넣은 문항이 없습니다.'),
      bp.total ? h('p', { class: 'small' }, `난이도: ${Object.entries(DIFF).map(([k, v]) => `${v} ${pct(bp.diff[k])}`).join(' · ')}`) : null,
      bp.warnings.length ? h('ul', { class: 'warn-list small' }, bp.warnings.map((w) => h('li', {}, w))) : null],
    { key: `exb:${id || 'new'}:bp`, id: 'ex-bp', open: true, meta: bp.total ? `${bp.total}문항 · ${n ? `주의할 점 ${n}개` : '주의할 점 없음'}` : '문항을 넣으면 보입니다' }));
  }

  function drawPicked() {
    pickedBox.replaceChildren(...kids(
      h('h3', {}, `넣은 문항 ${picked.length}개`),
      locked() ? h('p', { class: 'muted small' }, '공개한 시험이라 문항을 바꿀 수 없습니다(응시 결과가 섞이지 않게). 바꾸려면 새 시험을 만드세요.') : null,
      ...picked.map((iid, i) => {
        const it = itemOf(iid);
        const gone = !it;
        const notOk = !locked() && it && it.status !== 'approved';
        return h('div', { class: `ws-row${gone || notOk ? ' warn-row' : ''}`, 'data-pick': iid },
          h('b', {}, `${i + 1}.`),
          h('span', { class: 'ws-title' }, it?.prompt ? mathText(it.prompt) : '(문항 은행에서 지워짐)'),
          it ? h('span', { class: 'muted small' }, [showCode(critMap[it.cid]?.code), COG[it.cog], DIFF[it.diff], `${it.points}점`].filter(Boolean).join(' · ')) : null,
          notOk ? h('span', { class: 'badge warn' }, '검수 완료 아님') : null,
          !locked() ? h('span', { class: 'row' },
            h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${i + 1}번 위로`, disabled: i === 0, onclick: (e) => { [picked[i - 1], picked[i]] = [picked[i], picked[i - 1]]; mark(); keepView(drawAll, e.currentTarget); } }, '↑'),
            h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${i + 1}번 아래로`, disabled: i === picked.length - 1, onclick: (e) => { [picked[i + 1], picked[i]] = [picked[i], picked[i + 1]]; mark(); keepView(drawAll, e.currentTarget); } }, '↓'),
            h('button', { type: 'button', class: 'btn small ghost danger', 'aria-label': `${i + 1}번 빼기`, onclick: (e) => { picked.splice(i, 1); mark(); keepView(drawAll, e.currentTarget); } }, '빼기')) : null);
      })));
  }

  function drawImported() {
    importedBox.replaceChildren();
    if (!lastImport) return;
    const o = lastImport;
    const label = { in: '시험에 넣음', draft: '초안으로 넣음', out: '시험에 안 넣음' };
    importedBox.append(fold('방금 가져온 문항 파일 결과', [
      h('p', {}, `문항 ${o.rows.length}개 중 시험에 ${o.counts.in + o.counts.draft}개 들어감`, o.counts.out ? h('b', { class: 'warn-text' }, ` · ${o.counts.out}개 빠짐`) : null, o.counts.draft ? ` · 초안 ${o.counts.draft}개는 공개 전에 문항 은행에서 승인` : ''),
      h('div', { class: 'table-scroll' }, h('table', { class: 'roster imp-outcome-table', id: 'ex-imported' }, h('tbody', {}, o.rows.map((r) => h('tr', { class: `imp-o-${r.state}` },
        h('td', {}, `${r.n}번`), h('td', {}, h('b', {}, label[r.state]), r.why ? h('div', { class: 'muted small' }, r.why) : null))))))],
    { key: `exb:${id || 'new'}:imported`, open: true, id: 'ex-imported-fold', meta: o.counts.out ? `${o.counts.out}개 빠짐` : '모두 들어감' }));
  }

  function drawPool() {
    poolBox.parentElement?.toggleAttribute('hidden', locked());
    if (locked()) { poolBox.replaceChildren(); return; }
    const inExam = new Set(picked);
    const pool = bank.filter((b) => b.status === 'approved' && !inExam.has(b.id) && (!pf.cid || b.cid === pf.cid) && (!pf.use || (b.use || 'main') === pf.use));
    const draftN = bank.filter((b) => (b.status || 'draft') === 'draft').length;
    // 다른 용도(보충·심화)라서 안 보이는 문항 수: 필터 탓에 '없다'고만 보이지 않게 알려 준다
    const hiddenByUse = pf.use ? bank.filter((b) => b.status === 'approved' && !inExam.has(b.id) && (!pf.cid || b.cid === pf.cid) && (b.use || 'main') !== pf.use) : [];
    const hiddenMsg = hiddenByUse.length ? `다른 용도(${[...new Set(hiddenByUse.map((b) => USE[b.use || 'main']))].join('·')}) 문항 ${hiddenByUse.length}개는 위 '용도'를 바꾸면 보입니다.` : null;
    poolBox.replaceChildren(...kids(
      h('h3', {}, '문항 은행에서 넣기'),
      h('div', { class: 'row' },
        h('select', { 'aria-label': '성취기준', onchange: (e) => { pf.cid = e.currentTarget.value; keepView(drawPool, e.currentTarget); } },
          h('option', { value: '' }, '성취기준: 전체'), criteria.map((c) => h('option', { value: c.id, selected: pf.cid === c.id }, `${showCode(c.code)} ${c.subject || ''}`))),
        h('select', { 'aria-label': '용도', onchange: (e) => { pf.use = e.currentTarget.value; keepView(drawPool, e.currentTarget); } },
          h('option', { value: '' }, '용도: 전체'), Object.entries(USE).map(([k, v]) => h('option', { value: k, selected: pf.use === k }, v)))),
      pf.use && pf.use !== 'main' ? h('p', { class: 'muted small' }, '심화 문항은 본평가에 넣지 않고 따로 배포하는 것이 기본입니다(성적에 반영하지 않으므로).') : null,
      draftN ? h('p', { class: 'muted small' }, `초안 ${draftN}개는 검수 완료 전이라 보이지 않습니다. 문항 은행에서 검수하세요.`) : null,
      hiddenMsg ? h('p', { class: 'muted small', 'data-test': 'pool-hidden-use' }, hiddenMsg) : null,
      ...(pool.length ? pool.map((b) => h('div', { class: 'ws-row', 'data-pool': b.id },
        h('span', { class: 'ws-title' }, mathText(b.prompt)),
        h('span', { class: 'muted small' }, [showCode(critMap[b.cid]?.code), COG[b.cog], DIFF[b.diff], `${b.points}점`].filter(Boolean).join(' · ')),
        h('button', { type: 'button', class: 'btn small', disabled: picked.length >= LIMITS.items, onclick: (e) => { picked.push(b.id); mark(); keepView(drawAll, e.currentTarget); } }, '＋ 넣기')))
        : [h('p', { class: 'muted' }, '넣을 수 있는 검수 완료 문항이 없습니다.')])));
  }

  function snapshot() {
    const items = picked.map((iid) => ({ iid, it: itemOf(iid) }));
    const bad = items.filter(({ it }) => !it || it.status !== 'approved');
    if (bad.length) return { error: `검수 완료가 아니거나 지워진 문항 ${bad.length}개를 빼거나 검수하세요.` };
    const k = { items: {}, criteria: {}, mis: {}, ...Object.fromEntries(['tier', 'from', 'fromTitle', 'tierExams', 'scope'].filter((x) => key[x] != null).map((x) => [x, key[x]])) };   // 수준별 시험 표시는 유지
    for (const { iid, it } of items) {
      k.items[iid] = keyItem(it);
      const c = critMap[it.cid];
      if (c) k.criteria[it.cid] = { code: c.code || '', text: c.text || '', subject: c.subject || '' };
      for (const ch of it.choices || []) {
        const m = ch.mid && mis.find((x) => x.id === ch.mid);
        if (m) k.mis[m.id] = { code: m.code, name: m.name, remedy: m.remedy || '', ccode: m.ccode || '' };
      }
    }
    const pub = items.map(({ iid, it }) => publicItem(iid, it));
    if (examTooBig(pub, k)) return { error: '그림이 너무 많아 한 시험에 담을 수 없습니다. 그림 문항을 몇 개 빼세요.' };
    return { pub, key: k };
  }

  function readSettings() {
    const lim = Math.round(Number(s.limitMin));
    const reach = Number(s.reach); const support = Number(s.support); const minPer = Math.round(Number(s.minPer));
    if (!s.title.trim()) return { error: '시험 제목을 적어 주세요.', focus: titleInput };
    if (!(lim >= 1 && lim <= 120)) return { error: '제한 시간은 1~120분입니다.', set: 'limitMin' };
    if (!(reach > support && support > 0 && reach <= 100)) return { error: '성취수준 기준: 0 < 보완 필요 < 도달 ≤ 100', set: 'reach' };
    if (!(minPer >= 1 && minPer <= 5)) return { error: '성취기준별 최소 문항 수는 1~5입니다.', set: 'minPer' };
    const startAt = fromLocal(s.startAt); const endAt = fromLocal(s.endAt);
    if (startAt && endAt && endAt <= startAt) return { error: '응시 기간: 끝이 시작보다 뒤여야 합니다.', set: 'endAt' };
    return { title: s.title.trim().slice(0, LIMITS.title), limitMin: lim, startAt, endAt, levels: { reach, support }, minPerCriterion: minPer, aud: audOf(s.aud) };
  }

  let lastImport = null;   // 방금 가져온 문항 파일의 결과(들어간 것·빠진 것과 이유). 점검·공개 단계에서 보여 준다
  let saving = Promise.resolve();   // 두 번 눌러 새 시험이 두 개 생기지 않게
  /** 저장 중에 또 누르면 앞의 저장이 끝난 뒤 이어서 저장한다(누른 것이 말없이 사라지지 않게) */
  const save = (msg) => { saving = saving.then(() => saveNow(msg)); return saving; };
  async function saveNow(msg = '저장했습니다.') {
    const st = readSettings();
    if (st.error) { ctx.toast(st.error, { type: 'warn' }); goStep('info'); (st.focus || settings.querySelector(`[data-set="${st.set}"]`)).focus(); return false; }
    let pub = ex.items; let k = null;
    if (!locked()) {
      const snap = snapshot();
      if (snap.error) { ctx.toast(snap.error, { type: 'warn', ms: 5000 }); return false; }
      pub = snap.pub; k = snap.key;
    }
    try {
      if (!id) {
        id = await createExam(ctx, st.title, DEFAULTS);
        replaceHash(`#/exam/${id}/edit`);
        track('단원평가 만들기');
      }
      await saveExam(ctx, id, { ...st, items: pub }, k);
      Object.assign(ex, st, { items: pub });
      if (k) key = k;
      dirty = false;
      track('단원평가 저장');
      setTitle(ex.title);
      ctx.toast(msg, { ms: 5000 });
      drawActions();
      return true;
    } catch (e) { ctx.reportError(e, '단원평가 저장'); return false; }
  }

  async function publish(btn) {
    if (!picked.length) return ctx.toast('문항을 넣어 주세요.', { type: 'warn' });
    if (!(await save())) return;   // 공개 직전 문항 은행의 최신 검수본으로 다시 저장
    const bp = blueprint(picked.map(itemOf).filter(Boolean), { criteria: critMap, minPer: s.minPer, target: savedTarget() });
    const extra = bp.warnings.length ? `\n\n구성 알림 ${bp.warnings.length}개가 있습니다("이원목적분류표"를 펼치면 보입니다).` : '';
    if (!(await ask(`학생에게 공개할까요? 공개 뒤에는 문항을 바꿀 수 없습니다.${extra}`, { ok: '공개' }))) return;
    btn.disabled = true;
    try { await patchExam(ctx, id, { published: true, closed: false }); ex.published = true; track('단원평가 공개'); drawAll(); } catch (e) { ctx.reportError(e, '단원평가 공개'); btn.disabled = false; }
  }

  async function unpublish(btn) {
    btn.disabled = true;
    try {
      const { attempts } = await loadExamData(ctx, id);
      if (Object.keys(attempts).length) { ctx.toast('이미 응시한 학생이 있어 공개를 취소할 수 없습니다. 응시·분석 화면에서 마감하세요.', { type: 'warn', ms: 5000 }); btn.disabled = false; return; }
      await patchExam(ctx, id, { published: false });
      ex.published = false;
      drawAll();
    } catch (e) { ctx.reportError(e, '공개 취소'); btn.disabled = false; }
  }

  function drawActions() {
    const st = examState(ex);
    actions.replaceChildren(...kids(
      h('span', { class: `badge ex-${st}` }, EXAM_STATE[st]),
      ex.published && !ex.released ? h('button', { type: 'button', class: 'btn ghost', id: 'ex-unpublish', onclick: (e) => unpublish(e.currentTarget) }, '공개 취소') : null,
      h('button', { type: 'button', class: `btn${dirty && ex.published ? ' primary' : ''}`, id: 'ex-save', onclick: () => save() }, id && dirty ? '저장(바뀐 것 있음)' : '저장'),
      !ex.published ? h('button', { type: 'button', class: 'btn primary', id: 'ex-publish', onclick: (e) => publish(e.currentTarget) }, '학생에게 공개') : null,
      ex.published ? h('a', { class: `btn${dirty ? '' : ' primary'}`, id: 'ex-to-results', href: `#/exam/${id}/results` }, '응시·분석') : null));
    delBox.hidden = !id;
  }
  const delBox = h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small ghost danger', id: 'ex-delete', onclick: async () => {
    if (!(await ask(`"${ex.title}"과 응시 기록·결과를 모두 지울까요? 되돌릴 수 없습니다. 문항 은행 문항은 남습니다.`, { ok: '지우기', danger: true }))) return;
    try { await deleteExam(ctx, id); go('#/exam'); } catch (e) { ctx.reportError(e, '시험 지우기'); }
  } }, '이 시험 지우기'));

  const num = (k, label, attrs) => h('label', { class: 'block small' }, label,
    h('input', { type: 'number', value: String(s[k]), 'data-set': k, 'aria-label': label, ...attrs, oninput: (e) => { s[k] = e.currentTarget.value; mark(); if (k === 'minPer') drawBlueprint(); } }));
  const heading = h('h2', {}, ex.title || '새 시험');
  const titleInput = h('input', { type: 'text', id: 'ex-title', value: s.title, maxlength: String(LIMITS.title), placeholder: '예: 3-1 수학 분수 단원평가', 'aria-label': '제목',
    oninput: (e) => { s.title = e.currentTarget.value; heading.textContent = s.title.trim() || '새 시험'; mark(); } });
  const settings = h('div', { class: 'grid-3' },
    num('limitMin', '제한 시간(분, 화면에 표시만)', { min: '1', max: '120' }),
    h('label', { class: 'block small' }, '응시 시작(비우면 공개 즉시)', h('input', { type: 'datetime-local', value: s.startAt, 'data-set': 'startAt', 'aria-label': '응시 시작', oninput: (e) => { s.startAt = e.currentTarget.value; mark(); } })),
    h('label', { class: 'block small' }, '응시 끝(비우면 마감 버튼으로)', h('input', { type: 'datetime-local', value: s.endAt, 'data-set': 'endAt', 'aria-label': '응시 끝', oninput: (e) => { s.endAt = e.currentTarget.value; mark(); } })),
    num('reach', '도달 기준(득점률 % 이상)', { min: '1', max: '100' }),
    num('support', '보완 필요 기준(% 이상, 아래는 집중 지원)', { min: '1', max: '99' }),
    num('minPer', '성취기준별 최소 문항 수(미만은 참고용)', { min: '1', max: '5' }));

  // 응시 대상: 반 전체 또는 고른 학생만(고른 학생에게만 시험이 보이고 응시할 수 있다. 규칙에서도 막음)
  const audBox = h('div', { id: 'ex-aud' });
  function drawAud() {
    const some = s.aud.size > 0;
    const tier = key.tier ? `${LEVELS[key.tier]?.t || ''} 학생용 시험` : '';
    const studs = roster.filter((st) => st.active || s.aud.has(st.sid));
    tierNote.textContent = tier ? `${tier}${key.fromTitle ? ` ("${key.fromTitle}" 결과로 만듦)` : ''}. 학생에게는 수준 이름이 보이지 않습니다.` : '';
    tierNote.hidden = !tier;
    audBox.replaceChildren(...kids(
      h('h3', {}, `응시 대상: ${some ? `고른 학생 ${s.aud.size}명` : '반 전체'}`),
      h('div', { class: 'row' },
        h('label', { class: 'small' }, h('input', { type: 'radio', name: 'ex-aud-mode', id: 'ex-aud-all', checked: !some, disabled: locked(), onchange: () => { s.aud.clear(); mark(); drawAud(); } }), ' 반 전체'),
        h('label', { class: 'small' }, h('input', { type: 'radio', name: 'ex-aud-mode', id: 'ex-aud-some', checked: some, disabled: locked(),
          onchange: () => { if (!s.aud.size && studs[0]) s.aud.add(studs[0].sid); mark(); drawAud(); } }), ' 고른 학생만')),
      some ? h('div', { class: 'row aud-list' }, studs.map((st) => h('label', { class: `chip${s.aud.has(st.sid) ? ' picked' : ''}` },
        h('input', { type: 'checkbox', checked: s.aud.has(st.sid), disabled: locked(), 'aria-label': `응시 대상 ${st.number}번`,
          onchange: (e) => { if (e.currentTarget.checked) s.aud.add(st.sid); else s.aud.delete(st.sid); if (!s.aud.size) s.aud.add(st.sid); mark(); drawAud(); } }),
        ` ${st.number}번`))) : null,
      locked() ? h('p', { class: 'muted small' }, '공개한 뒤에는 응시 대상을 바꿀 수 없습니다(공개 취소 후 변경).') : null));
  }

  // 출제 범위(선택): 진도표에서 고른 차시를 시험에 저장(examKeys.scope, 교사만). 범위 밖 차시의 문항은 경고만 한다.
  const scopeBox = h('div', { id: 'ex-scope' });
  const scopeWarn = h('p', { class: 'warn-text small', id: 'ex-scope-warn', 'aria-live': 'polite' });
  const scopeState = h('span', { class: 'muted small', id: 'ex-scope-state', 'aria-live': 'polite' });
  let pacing = null; let editor = null; let scopeTimer = null;
  function drawScopeWarn() {
    const out = [...new Set(picked.map(itemOf).filter((it) => it && !inScope(key.scope, it.lesson, it.unit)).map((it) => it.lesson))];
    scopeWarn.textContent = out.length ? `출제 범위 밖 차시의 문항이 있습니다: ${out.join(', ')}` : '';
    scopeWarn.hidden = !out.length;
  }
  function persistScope() {
    clearTimeout(scopeTimer);
    if (!id) {   // 새 시험은 저장할 때 정답지 사본(snapshot)과 함께 들어간다
      key.scope = editor.stored();
      mark();
      scopeState.textContent = '시험을 저장할 때 범위도 함께 저장됩니다.';
      return drawScopeWarn();
    }
    scopeState.textContent = '범위 저장 중…';
    scopeTimer = setTimeout(async () => {
      try {
        const sc = editor.stored();
        await saveExamScope(ctx, id, sc);
        key.scope = sc;
        scopeState.textContent = sc ? '범위를 저장했습니다.' : '범위를 지웠습니다.';
        drawScopeWarn(); drawStepper();
      } catch (e) { scopeState.textContent = ''; ctx.reportError(e, '출제 범위 저장'); }
    }, 600);
  }
  async function initScope() {
    pacing = await loadPacing(ctx);
    if (!pacing) { scopeBox.replaceChildren(pacingNeeded(() => initScope()), h('p', { class: 'muted small' }, '출제 범위는 선택이라 건너뛰어도 됩니다.')); return; }
    const first = picked.map(itemOf).find((it) => it?.subject && it?.grade);
    const cb = await loadClassBooks(ctx);
    editor = scopeEditor({ pacing, classBooks: cb, pick: { subject: first?.subject || '수학', grade: first?.grade || cb.grade || 3, semester: first?.semester || 1, publisher: first?.publisher || '', book: first?.book || '' }, storeKey: id || '', saved: key.scope || null, onChange: persistScope });
    const n = key.scope ? key.scope.units.reduce((t, u) => t + u.lessons.length, 0) : 0;
    scopeBox.replaceChildren(h('div', { class: 'scope-wrap' },
      h('p', { class: 'muted small' }, '이 시험이 다루는 차시를 고르면 시험에 저장됩니다. 범위 밖 차시의 문항을 넣으면 알려 줍니다(막지는 않습니다). 학생에게는 보이지 않습니다.'),
      editor.el, scopeState,
      h('p', { class: 'muted small' }, '고른 차시는 아래 "문항 파일 가져오기"의 "문항 만들기 요청문"에 그대로 들어갑니다.')));
    drawScopeWarn();
    drawStepper();
  }

  // 단계: 한 번에 한 단계만 보여 주고, 위 진행 줄에서 단계마다 끝났는지(✓)·선택인지·할 일인지 한눈에 본다.
  const STEPS = [
    { id: 'info', name: '기본 정보' }, { id: 'aud', name: '응시 대상' }, { id: 'scope', name: '출제 범위', optional: true },
    { id: 'items', name: '문항 넣기' }, { id: 'check', name: '점검·공개' }];
  const stepBar = h('ol', { class: 'ex-wiz', id: 'ex-wiz', 'aria-label': '시험 만들기 단계' });
  const stepLabel = h('p', { class: 'ex-wiz-now', id: 'ex-wiz-now', 'aria-live': 'polite' });
  const stepInfo = () => {
    const bad = picked.map(itemOf).filter((it) => !it || (!locked() && it.status !== 'approved')).length;
    const lim = Math.round(Number(s.limitMin));
    const nScope = key.scope ? key.scope.units.reduce((t, u) => t + u.lessons.length, 0) : 0;
    return {
      info: s.title.trim() && lim >= 1 && lim <= 120 ? { done: true, sub: s.title.trim() } : { done: false, sub: s.title.trim() ? '시간을 확인하세요' : '제목을 적어 주세요' },
      aud: { done: true, sub: s.aud.size ? `고른 학생 ${s.aud.size}명` : '반 전체' },
      scope: nScope ? { done: true, sub: `${nScope}개 차시` } : { done: false, sub: '건너뛰어도 됨' },
      items: picked.length && !bad ? { done: true, sub: `${picked.length}문항` } : { done: false, sub: bad ? `확인할 문항 ${bad}개` : '문항을 넣어 주세요' },
      check: ex.published ? { done: true, sub: '공개함' } : { done: false, sub: '공개 전' },
    };
  };
  function drawStepper() {
    const info = stepInfo();
    stepBar.replaceChildren(...STEPS.map((st, i) => {
      const x = info[st.id]; const now = st.id === curStep;
      const state = now ? 'now' : x.done ? 'done' : st.optional ? 'opt' : 'todo';
      return h('li', { class: state, 'data-step': st.id, 'aria-current': now ? 'step' : null },
        h('button', { type: 'button', class: 'ex-wiz-go', 'data-step-go': st.id, onclick: () => goStep(st.id) },
          h('span', { class: 'ex-wiz-dot', 'aria-hidden': 'true' }, x.done ? iconEl('check', 16) : String(i + 1)),
          h('span', { class: 'ex-wiz-txt' }, h('b', {}, st.name), h('small', {}, `${x.done ? '완료' : st.optional ? '선택' : '할 일'} · ${x.sub}`))));
    }));
    const k = STEPS.findIndex((st) => st.id === curStep);
    stepLabel.textContent = `${k + 1}/${STEPS.length} 단계 · ${STEPS[k].name}`;
    for (const p of stepPanels) p.hidden = p.dataset.stepPanel !== curStep;
  }
  function goStep(id) {
    curStep = id;
    drawStepper();
    stepBar.querySelector('.now')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  const stepNav = (id) => {
    const i = STEPS.findIndex((st) => st.id === id);
    const prev = STEPS[i - 1]; const next = STEPS[i + 1];
    return h('div', { class: 'ex-wiz-nav row' },
      prev ? h('button', { type: 'button', class: 'btn ghost', 'data-step-prev': id, onclick: () => { goStep(prev.id); window.scrollTo({ top: 0 }); } }, `← 이전: ${prev.name}`) : null,
      next ? h('button', { type: 'button', class: 'btn primary', 'data-step-next': id, onclick: () => {
        if (id === 'info' && !stepInfo().info.done) { ctx.toast(s.title.trim() ? '제한 시간은 1~120분입니다.' : '시험 제목을 적어 주세요.', { type: 'warn' }); (s.title.trim() ? settings.querySelector('[data-set="limitMin"]') : titleInput).focus(); return; }
        goStep(next.id); window.scrollTo({ top: 0 });
      } }, `다음: ${next.name} →`) : null);
  };
  let curStep = locked() ? 'check' : picked.length ? 'items' : 'info';
  const stepPanels = [];
  const panel_ = (id, ...nodes) => { const p = h('section', { class: 'card ex-wiz-panel', 'data-step-panel': id, id: `ex-step-${id}` }, ...kids(nodes), stepNav(id)); stepPanels.push(p); return p; };

  function drawAll() { importCard.hidden = locked(); drawActions(); drawLine(); drawPicked(); drawPool(); drawBlueprint(); drawImported(); drawAud(); drawScopeWarn(); drawStepper(); }

  // 문항 세트 가져오기: 문항은 은행에 저장하고, 확인한 것을 이 시험에 이어 넣은 뒤 바로 저장한다(저장 안 한 다른 설정도 그대로 둔다)
  const app = { criteria, mis, bank };
  const panel = importPanel(ctx, { exam: { tier: () => !!key.tier, room: () => LIMITS.items - picked.length, done: afterImport } });
  panel.ready(app);
  // 문항 파일이 아직 없으면: 가져오기 칸 바로 위의 "문항 만들기 요청문"을 누르면 그 아래로 열린다(위 "출제 범위"에서 고른 범위를 그대로 씀)
  const reqPanel = requestHere(ctx, () => editor, { onPickScope: () => { goStep('scope'); window.scrollTo({ top: 0 }); } });
  const importBox = h('details', { class: 'scope-wrap', id: 'ex-import', open: !picked.length }, h('summary', {}, h('strong', {}, '문항 파일 가져오기')), reqPanel, panel.el);
  // 재시험 요청문: 저장된 시험에 문항이 있을 때만(1회차의 범위·분포를 그대로 쓰므로)
  const retestBox = id ? retestPanel(ctx, { getExam: () => ({ id, title: s.title || ex.title, limitMin: Number(s.limitMin) || 30 }), getItems: () => picked.map(itemOf).filter(Boolean), getScope: () => key.scope || null, getMis: async () => mis }) : h('span');
  const importCard = h('div', { class: 'ex-wiz-sub' }, importBox);

  async function afterImport({ ids, set, msg, outcome }) {
    if (outcome) lastImport = outcome;
    [criteria, mis, bank] = await Promise.all([listCriteria(ctx), listMis(ctx), listItems(ctx)]);
    Object.assign(app, { criteria, mis, bank });
    for (const c of criteria) critMap[c.id] = c;
    for (const b of bank) bankMap[b.id] = b;
    if (!ids.length) { ctx.toast(msg, { ms: 5000 }); return drawAll(); }
    if (!picked.length && !key.tier) useSetSettings(set?.exam);
    picked.push(...ids);
    mark();
    drawAll();
    importBox.open = false;
    pickedBox.scrollIntoView({ block: 'start' });
    await save(`이 시험에 ${ids.length}문항을 넣고 저장했습니다. ${msg}`);
  }

  // 빈 시험이면 세트에 적힌 제목·시간·기준을 쓴다. 교사가 이미 적은 값은 바꾸지 않는다
  function useSetSettings(st) {
    if (!st) return;
    if (!s.title.trim() && st.title) { s.title = st.title.slice(0, LIMITS.title); titleInput.value = s.title; heading.textContent = s.title; }
    if (Number(s.limitMin) === DEFAULTS.minutes) s.limitMin = st.limitMin;
    if (Number(s.reach) === DEFAULTS.reach && Number(s.support) === DEFAULTS.support) { s.reach = st.reach; s.support = st.support; }
    for (const k of ['limitMin', 'reach', 'support']) settings.querySelector(`[data-set="${k}"]`).value = String(s[k]);
    drawLine();
  }

  // 단계 순서: 기본 정보 → 응시 대상 → 출제 범위(선택) → 문항 넣기 → 점검·공개. 저장·공개 단추는 화면 아래에 고정
  el.append(subnav('exam'),
    h('section', { class: 'card ex-wiz-head' }, heading, setLine, stepBar, stepLabel),
    panel_('info', h('h3', {}, '1. 기본 정보'), h('label', { class: 'block' }, '시험 제목', titleInput), tierNote, settings),
    panel_('aud', h('h3', {}, '2. 응시 대상'), audBox),
    panel_('scope', h('h3', {}, '3. 출제 범위(선택)'), scopeBox, scopeWarn, retestBox),
    panel_('items', h('h3', {}, '4. 문항 넣기'), importCard, pickedBox, h('div', { id: 'ex-pool-card' }, poolBox)),
    panel_('check', h('h3', {}, '5. 점검·공개'), h('p', { class: 'muted small' }, '아래 분류표와 주의할 점을 확인한 뒤, 화면 아래의 “학생에게 공개”를 누르세요.'), importedBox, bpBox, delBox),
    actions);
  drawAll();
  if (!id) titleInput.focus();
  await initScope();
}
