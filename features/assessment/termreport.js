// 교사 화면 #/termreport: 학기 안내서(20단계, STAGE20.md). 공개된 보호자 안내문을 학기 단위로 모아 과목별로 고치고,
// 원할 때 언제든 학생·과목별로 공개(최신화)한다. 공개하면 공개본이 덮어써지고 과목별 이력(timeline)이 쌓이며, 원하면 공지 알림을 함께 보낸다.
import { h, kids, setTitle, keepView } from '../../core/ui.js';
import { track } from '../../core/errors.js';
import { PARENT_LEVELS, REF_NOTE, editSub } from './model.js';
import {
  TERM_SUBJECTS, TR_LIMIT, TERM_RE, defaultTerm, termLabel, refreshTermDraft, cleanTermReport, diffSubjectChanged, changedSubjects, pendingSubjects,
  buildPubFromDraft, countUnregisteredParents, summaryChanged, canPublish, resetLabels,
} from './termmodel.js';
import { loadTermData, saveTermDrafts, publishTerm, unpublishTermSubject } from './termdata.js';
import { termGuideBody } from './termview.js';
import { ask } from '../../core/ask.js';
import { addDirty } from '../../core/dirty.js';

const md = (t) => { const d = t?.toDate?.(); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ''; };
const nameOf = (k) => TERM_SUBJECTS.find((s) => s.key === k)?.name || k;

/** 변경이 생긴 과목은 공개 표시를 켠다(교사가 나중에 끌 수 있다) */
function autoMark(draft, pub) {
  for (const [k, s] of Object.entries(draft.subs || {})) if (diffSubjectChanged(s, pub?.subs?.[k])) s.publish = true;
  return draft;
}

export async function termReportPage(el, _p, ctx) {
  setTitle('학기 안내서');
  const { F, db } = ctx;
  const dirt = new Map();   // 열린 편집 칸의 저장 안 한 내용(다시 그려져 떨어져 나간 칸은 세지 않는다)
  addDirty(() => [...dirt.values()].some((f) => f()));
  const body = h('div', { id: 'termreport' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(body);
  let settings = {};
  try { settings = (await F.getDoc(F.doc(db, 'settings/app'))).data() || {}; } catch (e) { ctx.reportError(e, '설정 읽기'); }
  const roster = (await ctx.roster()).filter((s) => s.active !== false);
  const year = Number(settings.year) || new Date().getFullYear();
  const terms = [`${year - 1}-2`, `${year}-1`, `${year}-2`];
  const st = { term: defaultTerm(year), data: null, picked: new Set(), open: new Set(), busy: false };
  const nm = (sid) => `${roster.find((s) => s.sid === sid)?.number ?? sid}번`;

  async function load() { st.data = await loadTermData(ctx, st.term); }
  const reload = async () => { await load(); draw(); };

  /** 안내문이 있는 학생의 초안을 만들거나 새 평가를 반영한다(교사가 고친 글은 지킨다) */
  async function refreshAll(btn) {
    const { reports, drafts, pubs } = st.data;
    const map = {};
    for (const { sid } of roster) if (reports[sid]?.length) map[sid] = autoMark(refreshTermDraft(drafts[sid], reports[sid]), pubs[sid]);
    if (!Object.keys(map).length) return ctx.toast('공개된 보호자 안내문이 있는 학생이 없습니다. 먼저 단원평가 화면에서 보호자 안내문을 공개하세요.', { type: 'warn' });
    btn.disabled = true;
    try { await saveTermDrafts(ctx, st.term, map, drafts); track(`학기 안내서 초안 ${Object.keys(map).length}`); ctx.toast(`${Object.keys(map).length}명 초안을 만들거나 새 평가를 반영했습니다.`); await reload(); } catch (e) { btn.disabled = false; ctx.reportError(e, '학기 안내서 초안'); }
  }

  async function toggleSubject(sid, k, on) {
    const d = st.data.drafts[sid];
    d.subs[k].publish = on;
    try { await saveTermDrafts(ctx, st.term, { [sid]: d }, st.data.drafts); } catch (e) { ctx.reportError(e, '공개 표시 저장'); }
  }

  const targetsOf = () => [...st.picked].filter((sid) => st.data.drafts[sid] && canPublish(st.data.drafts[sid], st.data.pubs[sid]));

  function confirmPublish() {
    const sids = targetsOf();
    const skipped = [...st.picked].filter((s) => !sids.includes(s));
    if (!sids.length) return ctx.toast('공개할 변경이 있는 학생을 고르세요. (공개 표시를 켠 과목이나 종합 탭에 바뀐 내용이 있어야 합니다)', { type: 'warn' });
    const per = Object.fromEntries(TERM_SUBJECTS.map((s) => [s.key, sids.filter((sid) => changedSubjects(st.data.drafts[sid], st.data.pubs[sid]).includes(s.key)).length]));
    const sumOnly = sids.filter((sid) => !changedSubjects(st.data.drafts[sid], st.data.pubs[sid]).length);
    const unreg = countUnregisteredParents(sids, st.data.devices);
    const notice = h('input', { type: 'checkbox', id: 'tr-notice', checked: true });
    const close = () => overlay.remove();
    const go = h('button', { type: 'button', class: 'btn primary', id: 'tr-go', onclick: async () => {
      go.disabled = true;
      try {
        const r = await publishTerm(ctx, { term: st.term, sids, sendNotice: notice.checked });
        track(`학기 안내서 공개 ${r.published.length}`);
        close(); st.picked.clear();
        const push = r.nid ? (r.pushError ? ` 알림은 보내지 못했습니다(${r.pushError}). 공지는 만들어졌으니 공지 화면에서 다시 보낼 수 있습니다.` : ` 알림 ${r.push?.sent ?? 0}건을 보냈습니다.`) : '';
        ctx.toast(`${r.published.length}명의 안내서를 공개했습니다.${push}`, { ms: 8000 });
        await reload();
      } catch (e) { go.disabled = false; ctx.reportError(e, '학기 안내서 공개'); }
    } }, '공개하기');
    const overlay = h('div', { class: 'modal-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': '학기 안내서 공개 확인', onclick: (e) => { if (e.target === overlay) close(); } },
      h('div', { class: 'modal card' },
        h('h2', {}, '학기 안내서 공개 확인'),
        h('p', {}, `대상: 변경 있는 학생 ${sids.length}명 (${sids.map(nm).join(', ')})`),
        skipped.length ? h('p', { class: 'muted small' }, `변경이 없어 제외: ${skipped.map(nm).join(', ')}`) : null,
        sids.length > sumOnly.length ? h('p', {}, `이번에 공개할 과목: ${TERM_SUBJECTS.filter((s) => per[s.key]).map((s) => `${s.name} ${per[s.key]}명`).join(' · ')}`) : null,
        sumOnly.length ? h('p', { id: 'tr-sumonly' }, `종합 탭만 바뀜: ${sumOnly.map(nm).join(', ')}`) : null,
        h('p', { class: 'muted small' }, '점수·순위·반 비교는 보이지 않고, 여기서 확인한 내용만 보입니다. 공개하면 보호자 화면이 바로 바뀝니다.'),
        h('label', { class: 'rf-opt' }, notice, ' 알림도 함께 보내기 (공지로 만들어 푸시 알림을 보냅니다)'),
        unreg ? h('p', { class: 'small warn-text', id: 'tr-unreg' }, `ⓘ 알림 미등록 보호자 ${unreg}명 — 앱을 열어야 확인할 수 있어요.`) : null,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: close }, '취소'), go)));
    document.body.append(overlay);
    go.focus();
  }

  function editor(sid) {
    const { drafts, pubs } = st.data;
    const f = JSON.parse(JSON.stringify(drafts[sid]));
    const keys = TERM_SUBJECTS.map((s) => s.key).filter((k) => f.subs?.[k]);
    let tab = 'all';
    let pvTab = 'all';
    const prev = h('div', { class: 'pr-prev' });
    const redraw = () => {
      const c = cleanTermReport(f);
      const forced = { ...c, subs: Object.fromEntries(Object.entries(c.subs).map(([k, s]) => [k, { ...s, publish: true }])) };
      const b = buildPubFromDraft(forced, pubs[sid], Date.now(), { term: st.term, sid });
      const pub = b?.pub || pubs[sid];
      prev.replaceChildren(pub ? termGuideBody(pub, { get: () => pvTab, set: (k) => { pvTab = k; } }) : h('p', { class: 'muted small' }, '보여 줄 내용이 없습니다.'));
    };
    const text = (obj, k, label, rows = 2) => h('label', {}, label, h('textarea', { rows, 'data-k': k, maxlength: TR_LIMIT.text, oninput: (e) => { obj[k] = e.target.value; redraw(); } }, obj[k] || ''));
    const panel = h('div', {});
    const drawPanel = () => {
      if (tab === 'all') {
        const all = keys.flatMap((k) => f.subs[k].crit.filter((c) => !c.hide && c.level !== 'ref'));
        const pickList = (which, label, filt) => {
          const set = new Set(f.top[which]);
          return h('div', { class: 'pr-block' }, h('h4', {}, `${label} (최대 ${TR_LIMIT.top}개)`),
            all.filter(filt).map((c) => h('label', { class: 'rf-opt' },
              h('input', { type: 'checkbox', checked: set.has(c.code), onchange: (e) => { if (e.target.checked) set.add(c.code); else set.delete(c.code); f.top[which] = [...set].slice(0, TR_LIMIT.top); f.top.edited = true; keepView(() => { drawPanel(); redraw(); }, e.currentTarget); } }),
              ` ${c.label} `, h('span', { class: 'muted small' }, nameOf(keys.find((k) => f.subs[k].crit.includes(c)))))));
        };
        panel.replaceChildren(...kids(text(f, 'note', '선생님 한마디(종합 맨 위에 보임)', 3),
          pickList('good', '잘하고 있어요에 넣을 내용', (c) => c.level === 'reach'),
          pickList('more', '더 도와주면 좋아요에 넣을 내용', (c) => c.level !== 'reach')));
        return;
      }
      const s = f.subs[tab];
      const edit = (change) => { editSub(s, change); for (const k of ['good', 'more']) panel.querySelector(`[data-k="${k}"]`).value = s[k]; redraw(); };   // 손대지 않은 자동 글도 같이 바꾼다
      panel.replaceChildren(...kids(
        text(s, 'note', `${nameOf(tab)} 한 줄 평`),
        h('div', {}, s.crit.map((c, i) => h('div', { class: 'pr-ed-crit', 'data-id': `${sid}-${tab}-${i}` },
          h('input', { type: 'text', maxlength: TR_LIMIT.label, value: c.label, 'aria-label': '배운 내용(쉬운 말로 고치세요)', oninput: (e) => edit(() => { c.label = e.target.value; }) }),
          h('select', { 'aria-label': '단계', onchange: (e) => edit(() => { c.level = e.target.value; c.edited = true; }) },
            Object.entries(PARENT_LEVELS).map(([k, v]) => h('option', { value: k, selected: c.level === k }, `${v.icon} ${v.t}`)),
            h('option', { value: 'ref', selected: c.level === 'ref' }, REF_NOTE)),
          h('label', { class: 'rf-opt' }, h('input', { type: 'checkbox', checked: !!c.pin, onchange: (e) => edit(() => { c.pin = e.target.checked; }) }), ' 강조'),
          h('label', { class: 'rf-opt' }, h('input', { type: 'checkbox', checked: !c.hide, onchange: (e) => edit(() => { c.hide = !e.target.checked; }) }), ' 보이기')))),
        h('button', { type: 'button', class: 'btn small ghost', 'data-act': 'labels', onclick: (e) => keepView(() => { f.subs[tab] = resetLabels(f.subs[tab], st.data.reports[sid] || []); drawPanel(); redraw(); }, e.currentTarget) }, '제목을 지금 안내문 문구로 바꾸기'),
        text(s, 'good', '잘하고 있어요'), text(s, 'more', '더 도와주면 좋아요'), text(s, 'tip', '이렇게 살펴보세요(한 가지 활동)', 3)));
    };
    const tabs = h('div', { class: 'tg-tabs', role: 'tablist' });
    const drawTabs = () => tabs.replaceChildren(...['all', ...keys].map((k) => h('button', { type: 'button', role: 'tab', class: `btn small${k === tab ? ' primary' : ' ghost'}`, 'aria-selected': String(k === tab), 'data-tab': k, onclick: (e) => keepView(() => { tab = k; drawTabs(); drawPanel(); }, e.currentTarget) }, k === 'all' ? '종합' : nameOf(k))));
    drawTabs(); drawPanel(); redraw();
    let snap = JSON.stringify(f);
    dirt.set(sid, () => !!root.isConnected && JSON.stringify(f) !== snap);
    const root = h('div', { class: 'pr-ed' },
      h('p', { class: 'muted small' }, '성취기준 문구를 보호자가 이해하기 쉬운 말로 고치세요. 단계를 직접 바꾸면 새 평가가 들어와도 유지됩니다. 저장하면 바뀐 과목에 공개 표시가 켜집니다(공개는 목록에서 따로 합니다).'),
      tabs, panel,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try { const c = autoMark(cleanTermReport(f), pubs[sid]); await saveTermDrafts(ctx, st.term, { [sid]: c }, drafts); snap = JSON.stringify(f); ctx.toast('저장했습니다. 아직 보호자에게는 보이지 않습니다(공개해야 보입니다).'); await reload(); } catch (er) { b.disabled = false; ctx.reportError(er, '학기 안내서 저장'); }
      } }, '저장')),
      h('h4', {}, '보호자에게 보이는 모습(공개하면 이렇게 보입니다)'), prev);
    return root;
  }

  function subjectChips(sid) {
    const d = st.data.drafts[sid]; const pub = st.data.pubs[sid];
    return [summaryChanged(d, pub) ? h('span', { class: 'tr-chip', 'data-subj': 'all' }, h('span', { class: 'badge' }, '종합 변경됨')) : null, ...TERM_SUBJECTS.map((s) => {
      const sub = d.subs?.[s.key];
      if (!sub) return h('span', { class: 'tr-chip muted', 'data-subj': s.key }, `${s.name} 미작성`);
      const changed = diffSubjectChanged(sub, pub?.subs?.[s.key]);
      const last = md(pub?.subsPubAt?.[s.key]);
      return h('span', { class: 'tr-chip', 'data-subj': s.key },
        h('label', { class: 'rf-opt' }, h('input', { type: 'checkbox', checked: !!sub.publish, 'aria-label': `${s.name} 공개 표시`, onchange: (e) => toggleSubject(sid, s.key, e.target.checked) }), ` ${s.name} `),
        h('span', { class: `badge${changed ? '' : ' ok'}` }, changed ? '변경됨' : pub?.subs?.[s.key] ? '공개 중' : '변경 없음'),
        last ? h('span', { class: 'muted small' }, ` 지난 공개 ${last}`) : null,
        pub?.subs?.[s.key] ? h('button', { type: 'button', class: 'btn small ghost', onclick: async (e) => {
          const btn = e.currentTarget;   // 확인 창을 기다린 뒤에는 이벤트에서 읽을 수 없다
          if (!(await ask(`${nm(sid)} ${s.name} 공개를 취소할까요?\n보호자 화면에서 이 과목이 사라지고 이전 공개 이력도 지워집니다. 알림은 다시 보내지 않습니다.`, { ok: '공개 취소', cancel: '그대로 두기', danger: true }))) return;
          btn.disabled = true;
          try { await unpublishTermSubject(ctx, st.term, sid, s.key); track('학기 안내서 과목 공개 취소'); await reload(); } catch (er) { ctx.reportError(er, '공개 취소'); }
        } }, '공개 취소') : null);
    })].filter(Boolean);
  }

  function draw() {
    const { drafts, pubs, reports } = st.data;
    const have = roster.filter(({ sid }) => drafts[sid]);
    const withNew = roster.filter(({ sid }) => reports[sid]?.length).length;
    const changedSids = have.filter(({ sid }) => pendingSubjects(drafts[sid], pubs[sid]).length || summaryChanged(drafts[sid], pubs[sid])).map(({ sid }) => sid);
    body.replaceChildren(...kids(
      h('section', { class: 'card' },
        h('h2', {}, '학기 안내서'),
        h('p', { class: 'muted small' }, '공개된 보호자 안내문을 학기 단위로 모아 과목별로 정리합니다. 원할 때 언제든 학생·과목별로 공개하면 보호자 화면이 최신 내용으로 바뀌고, 과목별 변화가 타임라인에 쌓입니다. 점수·퍼센트·순위·반 비교와 "집중 지원" 같은 수준 이름은 보이지 않습니다. 레이더 차트는 만들지 않습니다.'),
        h('div', { class: 'row' },
          h('label', {}, '학기 ', h('select', { id: 'tr-term', onchange: async (e) => { st.term = e.target.value; st.picked.clear(); st.open.clear(); await reload(); } },
            terms.filter((t) => TERM_RE.test(t)).map((t) => h('option', { value: t, selected: t === st.term }, termLabel(t))))),
          h('button', { type: 'button', class: `btn${have.length ? '' : ' primary'}`, id: 'tr-make', disabled: !withNew, onclick: (e) => refreshAll(e.currentTarget) }, have.length ? '새 안내문 반영' : '초안 만들기'))),
      h('section', { class: 'card' },
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn', id: 'tr-pick-changed', disabled: !changedSids.length, onclick: (e) => keepView(() => { st.picked = new Set(changedSids); draw(); }, e.currentTarget) }, `변경 있는 ${changedSids.length}명 선택`),
          have.length ? h('button', { type: 'button', class: 'btn ghost', onclick: (e) => keepView(() => { const all = have.every(({ sid }) => st.picked.has(sid)); have.forEach(({ sid }) => (all ? st.picked.delete(sid) : st.picked.add(sid))); draw(); }, e.currentTarget) }, '전체 선택/해제') : null,
          h('button', { type: 'button', class: 'btn primary', id: 'tr-publish', onclick: confirmPublish }, '고른 학생 공개')),
        have.length ? have.map(({ sid }) => h('div', { class: 'card inner tr-student', 'data-sid': sid },
          h('div', { class: 'row' },
            h('input', { type: 'checkbox', 'aria-label': `${nm(sid)} 선택`, checked: st.picked.has(sid), onchange: (e) => { if (e.target.checked) st.picked.add(sid); else st.picked.delete(sid); } }),
            h('b', {}, nm(sid)), h('div', { class: 'tr-chips' }, subjectChips(sid)),
            h('button', { type: 'button', class: 'btn small ghost', onclick: (e) => keepView(() => { if (st.open.has(sid)) st.open.delete(sid); else st.open.add(sid); draw(); }, e.currentTarget) }, st.open.has(sid) ? '접기' : '확인·수정')),
          st.open.has(sid) ? editor(sid) : null))
          : h('p', { class: 'muted' }, withNew ? '아직 초안이 없습니다. "초안 만들기"를 누르세요.' : '공개된 보호자 안내문이 있는 학생이 없습니다. 단원평가 화면의 "보호자 안내문"에서 먼저 공개하세요.'))));
  }

  try { await load(); draw(); } catch (e) { body.replaceChildren(h('p', { class: 'warn-text' }, '학기 안내서를 불러오지 못했습니다.')); ctx.reportError(e, '학기 안내서 읽기'); }
}

