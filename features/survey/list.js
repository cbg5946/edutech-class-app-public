// 교우 관계 회차 목록 #/survey (교사): 새 조사 시작(학년군·대상·마감), 회차별 응답 수, 분석·마감·삭제·글만 지우기. STAGE12.md 5절.
import { h, kids, setTitle } from '../../core/ui.js';
import { go } from '../../core/router.js';
import { track } from '../../core/errors.js';
import { listRounds, createRound, closeRound, deleteRound, clearTexts, responseCount, watchFlagCounts, getSettings } from './data.js';
import { BANDS, bandLabel, gapWarning, toMs, outOfRound, numsText, isPastDue } from './model.js';
import { ask } from '../../core/ask.js';
import { createPicker } from '../../core/picklist.js';
import { openGate, watchIdle, needPinCard } from './gate.js';

const dateOf = (t) => (toMs(t) ? new Date(toMs(t)).toLocaleDateString('ko-KR') : '');

export async function surveyListPage(el, _p, ctx) {
  setTitle('교우 관계');
  // 탭을 여는 순간 PIN을 묻는다(설정에서 끌 수 있음). 한 번 열면 분석·살펴볼 학생·내려받기에서는 다시 묻지 않고, 5분 안 쓰면 닫힌다
  let gate;
  try { gate = await openGate(ctx, await getSettings(ctx).catch(() => ({ pinGate: true })), '교우 관계를 열려면 PIN을 입력하세요'); } catch (e) { return ctx.reportError(e, '교우 관계 설정 읽기'); }
  if (gate === 'nopin') { el.append(needPinCard()); return; }
  if (gate !== 'ok') { go('#/home'); return; }
  const offIdle = watchIdle(() => { ctx.toast('오래 쓰지 않아 닫았습니다.'); go('#/home'); });
  let rounds = [];
  const pk = createPicker({
    ctx, noun: '조사', ids: () => rounds.map((r) => r.id),
    message: (ids) => `조사 ${ids.length}개의 응답을 모두 지울까요? 친구 선택·마음 체크·글·신호가 사라지고 되돌릴 수 없습니다.`,
    again: (ids) => `정말 조사 ${ids.length}개를 지울까요? 학생 마음 체크 기록이 영영 사라집니다.`,
    remove: async (ids) => { for (const id of ids) await deleteRound(ctx, id); },
    reload: () => draw(),
  });
  const settings = await getSettings(ctx).catch(() => ({ pickMax: 3, minGapDays: 14 }));
  const flagBox = h('p', { class: 'muted', id: 'survey-flagline' });
  const listBox = h('div', { class: 'ws-list', id: 'survey-list' }, h('p', { class: 'muted' }, '불러오는 중…'));
  const formBox = h('div', { id: 'survey-new' });
  el.append(
    h('section', { class: 'card' }, h('div', { class: 'section-head' }, h('h2', {}, '교우 관계')),
      h('p', { class: 'muted small' }, '학생이 "우리 반 이야기"로 친구 고르기·마음 체크·선생님께 하는 말을 보냅니다. 결과는 선생님만 볼 수 있고, 학생·학부모에게는 어떤 경로로도 보이지 않습니다. 선별을 돕는 도구이며 진단이 아닙니다.'),
      flagBox),
    formBox,
    h('section', { class: 'card' }, h('h2', {}, '조사 기록'), pk.bar, listBox));
  const offFlags = watchFlagCounts(ctx, (c) => {
    flagBox.textContent = c.red + c.orange ? `확인하지 않은 신호가 있습니다 (바로 확인 ${c.red} · 관심 필요 ${c.orange}). 조사 기록에서 "살펴볼 학생"을 열어 확인하세요.` : '';
    flagBox.classList.toggle('warn-text', !!(c.red + c.orange));
  });

  async function draw() {
    let roster = [];
    try { [rounds, roster] = await Promise.all([listRounds(ctx), ctx.roster()]); } catch (e) { return ctx.reportError(e, '조사 기록 읽기'); }
    const hasOpen = rounds.some((r) => r.status === 'open');
    formBox.replaceChildren(await newForm(ctx, rounds, hasOpen, settings, async (rid) => { track('교우 조사 시작'); go(`#/survey/${rid}`); }));
    pk.resetBoxes();
    if (!rounds.length) { pk.sync(); return listBox.replaceChildren(h('p', { class: 'muted' }, '아직 조사한 적이 없습니다. 위에서 새 조사를 시작하세요.')); }
    listBox.replaceChildren(...rounds.slice().reverse().map((r) => row(r, roster)));
    pk.sync();
  }

  function row(r, roster) {
    const inNums = (r.candidates || []).map((c) => c.number).sort((a, b) => a - b);
    const out = outOfRound(r, roster);
    const count = h('span', { class: 'muted small' }, '');
    responseCount(ctx, r.id).then((n) => { count.textContent = `응답 ${n}/${(r.candidates || []).length}`; }).catch(() => {});
    const open = r.status === 'open';
    return h('div', { class: 'ws-row', dataset: { rid: r.id } },
      pk.box(r.id, r.title),
      h('a', { class: 'ws-title', href: `#/survey/${r.id}` }, r.title),
      h('span', { class: `badge ${open ? 'st-공개' : 'st-마감'}` }, open ? (isPastDue(r) ? '마감일 지남' : '진행 중') : '마감'),
      h('span', { class: 'muted small' }, `${dateOf(r.openedAt)} · ${bandLabel(r.band)}`), count,
      h('span', { class: 'row' },
        h('a', { class: 'btn small', href: `#/survey/${r.id}`, 'aria-label': '분석 보기' }, '분석'),
        h('a', { class: 'btn small', href: `#/survey/${r.id}/care` }, '살펴볼 학생'),
        open ? h('button', { type: 'button', class: 'btn small', dataset: { act: 'close' }, onclick: async () => {
          if (!(await ask('이 조사를 마감할까요? 학생은 더 이상 보낼 수 없습니다.', { ok: '마감' }))) return;
          try { await closeRound(ctx, r.id); track('교우 조사 마감'); ctx.toast('마감했습니다.'); draw(); } catch (e) { ctx.reportError(e, '조사 마감'); }
        } }, '마감') : null,
        h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'clear' }, onclick: async () => {
          if (!(await ask('이 조사에서 학생이 선생님께 쓴 글을 모두 지울까요? 친구 선택과 점수는 남습니다. 되돌릴 수 없습니다.', { ok: '지우기', danger: true }))) return;
          try { const n = await clearTexts(ctx, r.id); ctx.toast(`글 ${n}개를 지웠습니다.`); } catch (e) { ctx.reportError(e, '글 지우기'); }
        } }, '글만 지우기'),
        h('button', { type: 'button', class: 'btn small ghost', dataset: { act: 'delete' }, onclick: async () => {
          if (!(await ask(`"${r.title}"의 응답을 모두 지울까요? 친구 선택·마음 체크·글·신호가 사라지고 되돌릴 수 없습니다.`, { ok: '지우기', danger: true }))) return;
          try { await deleteRound(ctx, r.id); track('교우 조사 삭제'); ctx.toast('지웠습니다.'); draw(); } catch (e) { ctx.reportError(e, '조사 삭제'); }
        } }, '삭제')),
      h('details', { class: 'sv-targets small' },
        h('summary', {}, `대상 ${inNums.length}명${out.length ? ` · 뺀 학생 ${out.length}명` : ' · 뺀 학생 없음'}`),
        h('p', {}, h('b', {}, '대상: '), numsText(inNums)),
        out.length ? h('p', {}, h('b', {}, '뺀 학생: '), numsText(out), h('span', { class: 'muted' }, ' (지금 활성 학생 기준. 조사를 시작한 뒤 명단에 넣은 학생도 포함)')) : null));
  }
  await draw();
  return () => { offFlags(); offIdle(); };
}

async function newForm(ctx, rounds, hasOpen, settings, onCreated) {
  const box = h('section', { class: 'card' }, h('h2', {}, '새 조사 시작'));
  if (hasOpen) { box.append(h('p', { class: 'muted' }, '지금 진행 중인 조사가 있습니다. 새 조사는 진행 중인 조사를 마감한 뒤 시작할 수 있습니다.')); return box; }
  let roster = [];
  try { roster = (await ctx.roster()).filter((s) => s.active); } catch (e) { ctx.reportError(e, '명단 읽기'); }
  if (!roster.length) { box.append(h('p', { class: 'muted' }, '활성 학생이 없습니다. 먼저 학생 명단을 만드세요.')); return box; }
  const month = new Date().getMonth() + 1;
  const title = h('input', { type: 'text', id: 'survey-title', maxlength: '40', value: `${month}월 우리 반 이야기`, 'aria-label': '조사 제목' });
  const band = h('select', { id: 'survey-band', 'aria-label': '학년군' }, BANDS.map((b) => h('option', { value: b.id, selected: b.id === 'mid' }, b.label)));
  const due = h('input', { type: 'date', id: 'survey-due', 'aria-label': '마감일(선택)' });
  const consent = h('input', { type: 'checkbox', id: 'survey-consent' });
  const picked = new Set(roster.map((s) => s.sid));
  // 넣은 학생은 진한 칸과 ✓, 뺀 학생은 점선 칸과 취소선으로 구분하고, 뺀 번호는 아래에 글로도 적는다
  const cnt = h('b', { id: 'survey-cnt', 'aria-live': 'polite' });
  const outLine = h('p', { class: 'small', id: 'survey-out' });
  const chips = h('div', { class: 'chips', id: 'survey-targets' }, roster.map((s) => h('button', { type: 'button', dataset: { sid: s.sid }, onclick: () => {
    if (picked.has(s.sid)) picked.delete(s.sid); else picked.add(s.sid);
    paint();
  } })));
  function paint() {
    roster.forEach((s, i) => {
      const on = picked.has(s.sid);
      const b = chips.children[i];
      b.className = `chip ${on ? 'in' : 'out'}`;
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? `✓ ${s.number}번` : `${s.number}번`;
    });
    const out = roster.filter((s) => !picked.has(s.sid)).map((s) => s.number);
    cnt.textContent = `대상 ${picked.size}명`;
    outLine.textContent = out.length ? `뺀 학생 ${out.length}명: ${numsText(out)}` : '뺀 학생이 없습니다. 모든 활성 학생이 대상입니다.';
  }
  const setAll = (on) => { picked.clear(); if (on) roster.forEach((s) => picked.add(s.sid)); paint(); };
  paint();
  const gap = gapWarning(rounds, Date.now(), settings.minGapDays);
  box.append(...kids(
    h('p', { class: 'muted small' }, '학년에 맞는 문구가 학생 화면에 나옵니다. 문항은 친구 고르기 3개, 소속감 1개, 마음 체크 4개, 선생님께 하는 말 1개입니다.'),
    gap ? h('p', { class: 'warn-text', id: 'survey-gap' }, gap) : null,
    h('div', { class: 'row' }, h('label', {}, '제목 ', title), h('label', {}, '학년군 ', band), h('label', {}, '마감일(선택) ', due)),
    h('div', { role: 'group', 'aria-label': '대상 학생' },
      h('div', { class: 'row' }, cnt, h('span', { class: 'small' }, '번호를 누르면 빠지고, 다시 누르면 들어갑니다.'),
        h('button', { type: 'button', class: 'btn small ghost', id: 'survey-all', onclick: () => setAll(true) }, '모두 넣기'),
        h('button', { type: 'button', class: 'btn small ghost', id: 'survey-none', onclick: () => setAll(false) }, '모두 빼기')),
      chips, outLine),
    h('label', { class: 'block small' }, consent, ' 공지로 안내문을 보내고 학교 개인정보 절차를 확인했습니다. (표시만 기록하며 시작을 막지 않습니다)'),
    h('button', { type: 'button', class: 'btn primary', id: 'survey-start', onclick: async (e) => {
      const name = title.value.trim();
      if (!name) return ctx.toast('제목을 적어 주세요.', { type: 'warn' });
      if (!picked.size) return ctx.toast('대상 학생을 한 명 이상 골라 주세요.', { type: 'warn' });
      e.currentTarget.disabled = true;
      try {
        const dueAt = due.value ? new Date(`${due.value}T23:59:59`) : null;
        const candidates = roster.filter((s) => picked.has(s.sid)).map((s) => ({ sid: s.sid, number: s.number }));
        const rid = await createRound(ctx, { title: name, band: band.value, candidates, pickMax: settings.pickMax, dueAt, consent: consent.checked });
        await onCreated(rid);
      } catch (err) { ctx.reportError(err, '조사 시작'); e.currentTarget.disabled = false; }
    } }, '조사 시작')));
  return box;
}
