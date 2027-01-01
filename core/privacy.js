// 개인정보 처리방침·동의 화면 (#/privacy, 모든 역할) + 설정의 입력 카드 + 학부모 첫 화면 안내. STAGE26.md
// 설치한 교사가 학교·담당자·연락처를 privacy/notice에 채우고, 보호자는 consents/{sid 또는 sid_2}에 동의를 남긴다(이름·서명 없음).
import { h, kids, setTitle } from './ui.js';
import { jumpNav } from './subtabs.js';
import { track } from './errors.js';
import { PRIVACY_VERSION, LIMITS, cleanNotice, missingNotice, consentState, consentSummary, STATE_LABEL, policySections, consentLines } from './privacymodel.js';

const consentRef = (ctx) => ctx.F.doc(ctx.db, 'consents', ctx.g === 2 ? `${ctx.sid}_2` : ctx.sid);

/** 설치자가 채운 안내 값(없으면 빈 값) */
export async function loadNotice(ctx) {
  try { const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'privacy', 'notice')); return s.exists() ? s.data() : {}; } catch (e) { if (e?.code !== 'permission-denied') console.error(e); return {}; }
}

export async function loadMyConsent(ctx) {
  try { const s = await ctx.F.getDoc(consentRef(ctx)); return s.exists() ? s.data() : null; } catch (e) { if (e?.code !== 'permission-denied') console.error(e); return null; }
}

async function saveConsent(ctx, agreed) {
  await ctx.F.setDoc(consentRef(ctx), { sid: ctx.sid, g: ctx.g === 2 ? 2 : 1, v: PRIVACY_VERSION, agreed, at: ctx.F.serverTimestamp() });
  track(agreed ? '개인정보 동의' : '개인정보 동의 철회');
}

/** 학부모 메인 위쪽 안내: 동의하지 않았으면 계속 보이지만 화면을 막지는 않는다 */
export const NOT_READY = '학교 정보가 준비되면 동의를 받습니다.';

/** 교사 홈: 처리방침에 비어 있는 곳이 있으면 알리고 설정으로 보낸다 */
export function noticeMissingBanner(ctx) {
  const box = h('section', { class: 'card', id: 'privacy-todo', hidden: true });
  loadNotice(ctx).then((n) => {
    const miss = missingNotice(cleanNotice(n));
    if (!miss.length) return;
    box.replaceChildren(h('h2', {}, '처리방침에 비어 있는 곳이 있습니다'),
      h('p', { class: 'small' }, `${miss.join(', ')}을(를) 채워야 보호자에게 동의를 받을 수 있습니다.`),
      h('a', { class: 'btn primary', href: '#/settings', 'data-subtab': 'settings:secure', id: 'privacy-todo-go' }, '설정에서 채우기'));
    box.hidden = false;
  });
  return box;
}

export function consentBanner(ctx) {
  const box = h('section', { class: 'card consent-banner', id: 'consent-banner', hidden: true });
  Promise.all([loadMyConsent(ctx), loadNotice(ctx)]).then(([c, notice]) => {
    if (missingNotice(cleanNotice(notice)).length) return;   // 학교 정보가 비어 있으면 동의 안내도 띄우지 않는다
    const st = consentState(c);
    if (st === 'agreed') return;
    box.replaceChildren(
      h('h2', {}, st === 'withdrawn' ? '개인정보 처리 동의를 철회하셨습니다' : '자녀 정보 처리 안내를 확인해 주세요'),
      h('p', { class: 'small' }, st === 'old' ? '안내 내용이 바뀌었습니다. 다시 확인하고 동의해 주세요.' : '앱이 어떤 정보를 어떻게 쓰는지 읽고 동의해 주세요. 동의하지 않아도 화면은 그대로 쓸 수 있습니다.'),
      h('a', { class: 'btn primary', href: '#/privacy', id: 'consent-open' }, '안내 읽고 동의하기'));
    box.hidden = false;
  });
  return box;
}

/** 설정 카드: 처리방침에 들어갈 학교·담당자·연락처·AI 사용 */
export function privacySettingsCard(ctx, notice = {}) {
  const n = cleanNotice(notice);
  const inp = (key, label, hint, max) => {
    const el = h('input', { type: 'text', id: `pv-${key}`, value: notice[key] || (key === 'retention' ? n.retention : ''), maxlength: String(max), placeholder: hint });
    return [h('label', { class: 'block' }, label, el), el];
  };
  const [lSchool, school] = inp('school', '학교 이름', '예: 가람초등학교', LIMITS.school);
  const [lTeacher, teacher] = inp('teacher', '담임 표시 이름', '예: 담임 선생님', LIMITS.teacher);
  const [lOfficer, officer] = inp('officer', '개인정보 보호책임자(또는 담당 부서)', '학교 개인정보 담당자·정보부장 등', LIMITS.officer);
  const [lContact, contact] = inp('contact', '문의 연락처', '학교 대표 전화나 메일', LIMITS.contact);
  const [lRet, retention] = inp('retention', '보유 기간 문구', '', LIMITS.retention);
  const [lRegion, region] = inp('region', '데이터 저장 지역(선택)', '예: 서울(asia-northeast3)', LIMITS.region);
  const aiOn = h('input', { type: 'checkbox', id: 'pv-aiOn', checked: n.aiOn });
  const aiPaid = h('input', { type: 'checkbox', id: 'pv-aiPaid', checked: n.aiPaid });
  const miss = missingNotice(n.school ? n : cleanNotice(notice));
  const warn = h('p', { class: 'warn-text small', id: 'pv-missing' }, miss.length ? `처리방침에 아직 비어 있는 곳: ${miss.join(', ')}` : '');
  const save = h('button', { type: 'button', class: 'btn primary', id: 'pv-save', onclick: async () => {
    try {
      const next = cleanNotice({ school: school.value, teacher: teacher.value, officer: officer.value, contact: contact.value, retention: retention.value, region: region.value, aiOn: aiOn.checked, aiPaid: aiPaid.checked });
      await ctx.F.setDoc(ctx.F.doc(ctx.db, 'privacy', 'notice'), { ...next, updatedAt: ctx.F.serverTimestamp() });
      const m = missingNotice(next);
      warn.textContent = m.length ? `처리방침에 아직 비어 있는 곳: ${m.join(', ')}` : '';
      ctx.toast('저장했습니다.');
    } catch (e) { ctx.reportError(e, '개인정보 안내 저장'); }
  } }, '저장');
  return h('section', { class: 'card', id: 'set-privacy' }, h('h2', {}, '개인정보 처리방침'),
    h('p', { class: 'muted small' }, '여기에 적은 내용이 학생·학부모에게 보이는 처리방침에 들어갑니다. 학교 개인정보 담당자와 상의해 채우세요. 이름·연락처는 학교 공개용으로만 쓰세요.'),
    lSchool, lTeacher, lOfficer, lContact, lRet, lRegion,
    h('label', { class: 'small row' }, aiOn, ' AI 채점 제안을 씁니다(끄면 처리방침에 "AI를 쓰지 않음"으로 나옵니다)'),
    h('label', { class: 'small row' }, aiPaid, ' 유료 Gemini 키를 씁니다(약관을 직접 확인한 경우만 체크)'),
    warn, save,
    h('p', {}, h('a', { class: 'btn', href: '#/privacy', id: 'pv-open' }, '처리방침 미리 보기·동의 현황')));
}

// 이어서 읽는 글이라 모두 펼쳐 두고, 맨 위 목차로 항목에 바로 간다
function renderSection(s) {
  return h('section', { class: 'privacy-sec' }, h('h3', {}, s.title),
    ...(s.paras || []).map((p) => h('p', { class: 'small' }, p)),
    s.rows ? h('div', { class: 'table-scroll' }, h('table', { class: 'roster' },
      h('thead', {}, h('tr', {}, ...s.rows[0].map((c) => h('th', {}, c)))),
      h('tbody', {}, ...s.rows.slice(1).map((r) => h('tr', {}, ...r.map((c) => h('td', {}, c))))))) : null);
}

export async function privacyPage(el, _p, ctx) {
  setTitle('개인정보 처리방침');
  const notice = await loadNotice(ctx);
  const policy = policySections(notice);
  const secs = policy.map(renderSection);
  const parts = [h('section', { class: 'card', id: 'privacy-policy' }, h('h2', {}, '개인정보 처리방침'),
    jumpNav(policy.map((p, i) => ({ title: p.title, el: secs[i] }))), ...secs)];

  if (ctx.role === 'teacher') {
    const miss = missingNotice(cleanNotice(notice));
    if (miss.length) parts.unshift(h('section', { class: 'card', id: 'privacy-missing' }, h('p', { class: 'warn-text' }, `아직 비어 있는 곳: ${miss.join(', ')}.`), h('a', { class: 'btn primary', href: '#/settings', 'data-subtab': 'settings:secure' }, '설정에서 채우기')));
    const status = h('section', { class: 'card', id: 'consent-status' }, h('h2', {}, '보호자 동의 현황'), h('p', { class: 'muted small' }, '불러오는 중…'));
    parts.push(status);
    Promise.all([ctx.roster(), ctx.F.getDocs(ctx.F.collection(ctx.db, 'consents'))]).then(([roster, snap]) => {
      const sum = consentSummary(roster, snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      status.replaceChildren(h('h2', {}, '보호자 동의 현황'),
        h('p', { id: 'consent-count' }, `동의 ${sum.agreed}명 · 다시 안내 ${sum.old}명 · 철회 ${sum.withdrawn}명 · 아직 안 함 ${sum.none}명`),
        h('p', { class: 'muted small' }, '앱의 동의는 보조 기록입니다. 학교에서 받는 서면 동의를 대신하지 않으니 가정통신문 동의서는 따로 받으세요. 철회한 가정의 자료는 요청에 따라 지워 주세요.'),
        h('div', { class: 'te-students' }, ...sum.rows.map((r) => h('span', { class: 'small te-student', 'data-sid': r.sid }, `${r.number}번 ${STATE_LABEL[r.state]}`))),
        h('button', { type: 'button', class: 'btn', id: 'privacy-print', onclick: () => window.print() }, '처리방침 인쇄(가정통신문용)'));
    }).catch((e) => ctx.reportError(e, '동의 현황'));
  }

  if (ctx.role === 'parent') {
    const box = h('section', { class: 'card', id: 'consent-card' }, h('p', { class: 'muted small' }, '확인 중…'));
    parts.unshift(box);
    const notReady = missingNotice(cleanNotice(notice)).length > 0;
    const draw = (c) => {
      if (notReady) { box.replaceChildren(h('h2', {}, '자녀 정보 처리 동의'), h('p', { class: 'small', id: 'consent-notready' }, NOT_READY)); return; }
      const st = consentState(c);
      const chk = h('input', { type: 'checkbox', id: 'consent-check', 'aria-label': '법정대리인으로서 동의합니다' });
      const btn = h('button', { type: 'button', class: 'btn primary', id: 'consent-save', onclick: async () => {
        if (!chk.checked) return ctx.toast('동의 칸을 체크해 주세요.', { type: 'warn' });
        btn.disabled = true;
        try { await saveConsent(ctx, true); ctx.toast('동의했습니다. 감사합니다.'); draw({ agreed: true, v: PRIVACY_VERSION }); } catch (e) { btn.disabled = false; ctx.reportError(e, '동의 저장'); }
      } }, '동의합니다');
      box.replaceChildren(h('h2', {}, '자녀 정보 처리 동의'),
        ...consentLines(notice).map((t) => h('p', { class: 'small' }, t)),
        ...(st === 'agreed'
          ? kids(h('p', { id: 'consent-done', role: 'status' }, '동의하셨습니다.'), h('button', { type: 'button', class: 'btn ghost', id: 'consent-withdraw', onclick: async (e) => {
            const b = e.currentTarget;
            if (!(await (await import('./ask.js')).ask('동의를 철회할까요? 담임에게 철회가 전달되고, 요청하시면 자녀 자료를 지웁니다. 화면은 계속 쓸 수 있습니다.', { ok: '철회', danger: true }))) return;
            b.disabled = true;
            try { await saveConsent(ctx, false); draw({ agreed: false, v: PRIVACY_VERSION }); } catch (err) { b.disabled = false; ctx.reportError(err, '동의 철회'); }
          } }, '동의 철회'))
          : kids(st === 'withdrawn' ? h('p', { class: 'small' }, '지금은 동의를 철회한 상태입니다.') : null,
            h('label', { class: 'small row' }, chk, ' 법정대리인(보호자)으로서 위 내용을 읽고 동의합니다'), btn)));
    };
    loadMyConsent(ctx).then(draw);
  }

  if (ctx.role === 'student') parts.unshift(h('section', { class: 'card', id: 'student-note' }, h('h2', {}, '쉽게 말하면'),
    h('p', { class: 'small' }, '이 앱에는 내 번호와 내가 쓴 답, 점수가 저장돼요. 선생님과 부모님만 볼 수 있어요. 글씨나 답에 이름·전화번호 같은 내 정보는 쓰지 마세요. 궁금한 점은 선생님께 물어보세요.')));
  el.append(...parts);
}
