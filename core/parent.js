// 학부모 화면: 메인 #/parent = 앱 아이콘(N 표시), 항목별 화면 #/parent/diary·notices·reports·term·ws. STAGE5.md 7절.
// 학부모 공개를 켠 학습지의 점수·피드백, 알림장·공지·단원평가 안내·학기 안내서. N 표시 계산은 parentnews.js.
// 학부모는 명단을 읽을 수 없어 번호는 sid('s07')에서 얻는다.
// 규칙상 학습지는 where('parentVisible','==',true) 목록으로, 결과는 '{wid}_{sid}' 문서를 하나씩 get으로만 읽는다.
import { h, kids, setTitle } from './ui.js';
import { iconEl } from './icons.js';
import { numberLabels } from '../features/worksheet/model.js';
import { maxScore } from './grading.js';
import { installCard } from './install.js';
import { diaryCard } from '../features/diary/view.js';
import { materialViewer } from './pdfview.js';
import { PARENT_APPS } from './parentnewsmodel.js';

const news = () => import('./parentnews.js');   // 서버·Firebase를 쓰는 쪽은 필요할 때만 불러온다(번호·이름 함수는 단위 테스트에서 단독으로 쓴다)

export const parentNumber = (sid) => Number(String(sid || '').slice(1)) || 0;
export const parentLabel = (sid, rel = '') => `${rel || '학부모'} · ${parentNumber(sid)}번 학생`;

/** 학부모 공개 학습지 + 돌려받은 자녀 결과(없으면 건너뜀). 최근 것부터. */
export async function loadParentResults(ctx) {
  const { F, db, sid } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'worksheets'), F.where('parentVisible', '==', true)));
  const out = [];
  out.shown = snap.size;   // 학부모 공개로 열린 학습지 수
  out.waiting = 0;         // 공개됐지만 자녀 결과가 아직 없거나 안 돌려준 학습지
  out.denied = 0;          // 결과 읽기를 규칙이 거부한 학습지(규칙 미게시·코드 만료 등)
  for (const d of snap.docs) {
    let r = null;
    try {
      const rs = await F.getDoc(F.doc(db, 'results', `${d.id}_${sid}`));
      r = rs.exists() ? rs.data() : null;
    } catch (e) {
      if (e.code !== 'permission-denied') throw e;   // 아직 안 돌려준 결과는 규칙이 거부한다
      out.denied += 1;
    }
    if (r?.released) out.push({ id: d.id, ...d.data(), result: r });
    else out.waiting += 1;
  }
  const t = (x) => x.result.updatedAt?.toMillis?.() || x.updatedAt?.toMillis?.() || 0;
  return out.sort((a, b) => t(b) - t(a));
}

/** 학습지 하나: 점수 줄 + 펼치면 학습지 자료(PDF)와 문항별 결과. 자료는 처음 펼칠 때 불러온다. */
function parentWorksheet(ctx, ws) {
  const body = h('div', { class: 'pr-body' });
  const det = h('details', { class: 'pr-ws', 'data-ws': ws.id },
    h('summary', {}, h('span', { class: 'ws-title' }, ws.title), ' ', h('span', { class: 'badge' }, `${ws.result.score} / ${ws.result.max ?? maxScore(ws)}점`)),
    body);
  let drawn = false;
  det.addEventListener('toggle', () => {
    if (!det.open || drawn) return;
    drawn = true;
    const files = ws.files || [];
    body.append(...kids(
      ws.intro ? h('p', { class: 'ws-intro' }, ws.intro) : null,
      files.length ? h('p', { class: 'muted small' }, '학습지') : null,
      files.length ? materialViewer(ctx, files, { key: `pws-${ws.id}`, wid: ws.id }).el : null,
      h('p', { class: 'muted small' }, '문항별 결과'),
      resultDetail(ws, !files.length)));
  });
  return det;
}

function resultDetail(ws, showPrompt = false) {
  const labels = numberLabels(ws.questions);
  const rows = (ws.questions || []).filter((q) => q.type !== 'group').map((q) => {
    const r = ws.result.perQuestion?.[q.id];
    if (!r) return null;
    return h('li', { class: 'pr-q' },
      h('b', {}, `${labels[q.id]}번`), ' ',
      h('span', {}, r.score == null ? '채점 안 됨' : `${r.score} / ${r.max}점`),
      showPrompt && q.prompt ? h('p', { class: 'muted small' }, q.prompt.length > 80 ? `${q.prompt.slice(0, 80)}…` : q.prompt) : null,
      r.feedback ? h('p', { class: 'pr-feedback' }, r.feedback) : null);
  });
  return h('ul', { class: 'pr-list' }, kids(rows));
}

/** 항목 화면 공통 틀: 제목(메인으로 돌아가는 길은 경로 표시줄). 열면 그 항목의 N을 지운다(markKey가 있을 때) */
function appPage(el, ctx, key, ...body) {
  const app = PARENT_APPS.find((a) => a.key === key);
  setTitle(app.label);
  el.classList.add('parent-view');
  el.append(...kids(body));
}
const opened = (ctx, key) => news().then((n) => n.loadNews(ctx).then(() => n.markSeen(ctx, key))).catch(() => {});

/** 메인: 앱 아이콘 + 오른쪽 위 N */
export function parentPage(el, _p, ctx) {
  setTitle('학부모 화면');
  el.classList.add('parent-view');
  const consentSlot = h('div', { id: 'consent-slot' });
  import('./privacy.js').then((m) => consentSlot.append(m.consentBanner(ctx))).catch(() => {});   // 동의 안내(막지 않음)
  const tiles = PARENT_APPS.map((a) => h('a', { class: 'papp', href: a.hash, 'data-app': a.key },
    h('span', { class: 'papp-icon' }, iconEl(a.icon, 32), h('span', { class: 'papp-badge', hidden: true }, 'N')),
    h('span', { class: 'papp-label' }, a.label)));
  el.append(...kids(
    h('section', { class: 'card parent-hello' }, h('p', { class: 'label' }, `${parentNumber(ctx.sid)}번 학생 ${ctx.rel ? `${ctx.rel}님` : '보호자님'}, 안녕하세요`),
      h('p', { class: 'muted small' }, '새 소식이 있으면 아이콘 오른쪽 위에 N이 보입니다. 열어 보면 사라집니다. 공용 기기라면 다 본 뒤 오른쪽 위 "로그아웃"을 눌러 주세요.')),
    consentSlot,
    h('nav', { class: 'papp-grid', 'aria-label': '학부모 메뉴' }, tiles),
    installCard(ctx, { mobileOnly: true })));
  let stop = () => {};
  let left = false;
  news().then((m) => {
    if (left) return;
    stop = m.onNews((c) => tiles.forEach((t, i) => {
      const n = c[PARENT_APPS[i].key] || 0;
      t.querySelector('.papp-badge').hidden = !n;
      t.setAttribute('aria-label', n ? `${PARENT_APPS[i].label}, 새 소식 있음` : PARENT_APPS[i].label);
    }));
    return m.loadNews(ctx, true);
  }).catch((e) => ctx.reportError(e, '새 소식 확인'));
  return () => { left = true; stop(); };
}

export function parentDiaryPage(el, _p, ctx) {
  const diary = diaryCard(ctx, { days: 7 });
  diary.classList.add('parent-diary');
  appPage(el, ctx, 'diary', diary);
  opened(ctx, 'diary');
}

export function parentNoticeListPage(el, _p, ctx) {
  const slot = h('div');
  appPage(el, ctx, 'notices', slot);
  import('./noticeparent.js').then((m) => slot.replaceWith(m.parentNoticesCard(ctx)))
    .catch((e) => ctx.reportError(e, '공지 카드'));
}

export function parentReportsPage(el, _p, ctx) {
  const slot = h('div', {}, h('p', { class: 'muted' }, '불러오는 중…'));
  appPage(el, ctx, 'reports', slot);
  Promise.all([import('../features/assessment/data.js'), import('../features/assessment/parentview.js')])
    .then(async ([d, v]) => { const sec = v.parentReportsSection(await d.listMyParentReports(ctx)); slot.replaceWith(sec || h('section', { class: 'card' }, h('p', { class: 'muted' }, '아직 공개된 단원평가 안내가 없습니다.'))); })
    .catch((e) => { slot.replaceChildren(h('p', { class: 'muted' }, '아직 공개된 단원평가 안내가 없습니다.')); if (e?.code !== 'permission-denied') ctx.reportError(e, '단원평가 안내'); });
  opened(ctx, 'reports');
}

export function parentTermPage(el, p, ctx) {
  const slot = h('div', {}, h('p', { class: 'muted' }, '불러오는 중…'));
  appPage(el, ctx, 'term', slot);
  const none = () => slot.replaceWith(h('section', { class: 'card' }, h('p', { class: 'muted' }, '아직 공개된 학기 안내서가 없습니다.')));
  Promise.all([import('../features/assessment/termdata.js'), import('../features/assessment/termmodel.js'), import('../features/assessment/termview.js')])
    .then(async ([d, m, v]) => {
      const pub = m.latestTermPub(await d.listMyTermPubs(ctx));
      if (!pub) return none();
      slot.replaceWith(v.termGuideSection(pub, { sid: ctx.sid, open: true }));
      const n = await news();
      await n.loadNews(ctx);
      n.markSeen(ctx, 'term');
    })
    .catch((e) => { none(); if (e?.code !== 'permission-denied') ctx.reportError(e, '학기 안내서'); });
}

export function parentWsPage(el, _p, ctx) {
  const wsBox = h('div', { class: 'ws-list', id: 'parent-ws' }, h('p', { class: 'muted' }, '불러오는 중…'));
  appPage(el, ctx, 'ws', h('section', { class: 'card', id: 'parent-ws-card' }, h('h2', {}, '학습지 결과'), wsBox));
  opened(ctx, 'ws');

  loadParentResults(ctx).then((list) => {
    if (!list.length) {
      const why = !list.shown ? '' : list.waiting
        ? `선생님이 공개한 학습지 ${list.shown}개가 있지만 자녀의 결과는 아직 돌려받지 않았습니다. (선생님이 채점 후 "돌려주기"를 해야 보입니다)`
        : '';
      const diag = `공개 학습지 ${list.shown}개 · 결과 없음/미공개 ${list.waiting}개 · 읽기 거부 ${list.denied}개 · ${ctx.sid || '?'} · 보호자${ctx.g || 1}`;
      return wsBox.replaceChildren(...kids(h('p', { class: 'muted' }, '아직 보여 드릴 학습지 결과가 없습니다.'), why ? h('p', { class: 'muted small' }, why) : null, h('details', { class: 'muted small' }, h('summary', {}, '결과가 보여야 하는데 안 보이나요?'), h('p', { id: 'parent-ws-diag' }, `선생님께 이 줄을 알려 주세요. ${diag}`))));
    }
    wsBox.replaceChildren(...list.map((ws) => parentWorksheet(ctx, ws)));
  }).catch((e) => {
    wsBox.replaceChildren(h('p', { class: 'muted' }, '학습지 결과를 불러오지 못했습니다. 잠시 뒤 다시 열어 보고, 계속되면 선생님께 아래 내용을 알려 주세요.'),
      h('p', { class: 'muted small', id: 'parent-ws-diag' }, `오류: ${e?.code || e?.name || '알 수 없음'} · ${String(e?.message || e).slice(0, 160)} · ${ctx.sid || '?'} · 보호자${ctx.g || 1}`));
    ctx.reportError(e, '학습지 결과 읽기');
  });
}
