// 시작점: 오류 처리 → Firebase 설정 → 로그인 감시 → 화면 전환
import { F, SDK_VERSION } from './fb.js';
import { initFirebase } from './config.js';
import { watchAuth, signOut } from './auth.js';
import { installGlobalHandlers, reportError, setInfo, addSecrets, friendlyMessage } from './errors.js';
import { route, startRouter, render, homeOf, setCrumbHook } from './router.js';
import { routeCrumbs } from './crumbs.js';
import { toast } from './ui.js';
import { loginPage, noAccessPage } from './pages.js';
import { installLeaveGuard } from './dirty.js';
import { installRefresh } from './refresh.js';
import { installNetBar } from './netbar.js';
import { disablePush } from './push.js';
import { captureInstallPrompt } from './install.js';
import { startLock, stopLock } from './lock.js';
import { homePage } from './home.js';
import { launcherPage, kitPage, installKitLinkHandler } from './launcher.js';
import { rosterPage, loadRoster } from './roster.js';
import { mountSidebar, unmountSidebar } from './sidebar.js';
import { mePage, loadMe, meLabel } from './student.js';
import { keepKits, forgetTeacher } from './offline.js';
import { roleFor } from './audience.js';
import { prewarmTabs } from './prewarm.js';
import { applyPalette, effectivePalette, getMine } from './classtheme.js';

// 화면 파일은 그 화면에 들어갈 때만 불러온다(키트 창·첫 화면이 모든 기능 코드를 받지 않도록).
const L = (load, name) => async (el, p, c) => (await load())[name](el, p, c);
// 학생이 항목 화면(알림장·학습지·단원평가·이야기)을 열면 그 항목의 새 소식(N)을 지운다
const S = (key, render) => (el, p, c) => {
  if (c.role === 'student') import('./studentnews.js').then((m) => m.opened(c, key)).catch(() => {});
  return render(el, p, c);
};

installGlobalHandlers();
setCrumbHook(routeCrumbs);
captureInstallPrompt();
installKitLinkHandler(toast);
installLeaveGuard();
installNetBar();
installRefresh(() => ctx());

const state = { user: null, role: null, rawRole: null, sid: null, g: 1, rel: '' };
let fb;

// 학부모가 로그아웃하면 이 기기의 푸시 알림도 끈다(공용 기기에서 다른 집 알림이 계속 오지 않게)
async function logout() {
  if (state.rawRole === 'parent' && localStorage.getItem('pushToken')) await disablePush(ctx()).catch(() => {});
  return signOut(fb.auth);
}

function ctx() {
  return {
    ...state,
    db: fb?.db,
    auth: fb?.auth,
    cfg: fb?.cfg,
    app: fb?.app,
    F,
    toast,
    reportError,
    roster: () => loadRoster(ctx()),
    signOut: logout,
  };
}

route('/login', loginPage, { roles: 'any' });
route('/no-access', noAccessPage, { roles: 'any' });
route('/home', homePage);
route('/kits', launcherPage);
route('/schedule', L(() => import('./schedulepage.js'), 'schedulePage'));
route('/kit/:id', kitPage);
route('/roster', rosterPage);
route('/settings', L(() => import('./settings.js'), 'settingsPage'));
route('/report', L(() => import('./reportpage.js'), 'reportPage'));
route('/setup', L(() => import('./setuppage.js'), 'setupPage'));
route('/links', L(() => import('./linkstab.js'), 'linksPage'), { roles: ['teacher', 'student'] });
// 예전 탭 주소(즐겨찾기해 둔 것)는 링크 탭으로
route('/tabs', () => { location.hash = '#/links'; });
route('/tab/:id', () => { location.hash = '#/links'; }, { roles: ['teacher', 'student'] });
route('/me', mePage, { roles: ['student'] });
route('/class-schedule', L(() => import('./classschedule.js'), 'classSchedulePage'), { roles: ['student'] });
route('/parent/schedule', L(() => import('./classschedule.js'), 'classSchedulePage'), { roles: ['parent'] });
route('/meal', L(() => import('./meal.js'), 'mealPage'), { roles: ['teacher', 'student', 'parent'] });
route('/privacy', L(() => import('./privacy.js'), 'privacyPage'), { roles: ['teacher', 'student', 'parent'] });
route('/prefs', L(() => import('./prefs.js'), 'prefsPage'), { roles: ['student', 'parent'] });
route('/parent', L(() => import('./parent.js'), 'parentPage'), { roles: ['parent'] });
for (const [path, fn] of [['diary', 'parentDiaryPage'], ['notices', 'parentNoticeListPage'], ['reports', 'parentReportsPage'], ['term', 'parentTermPage'], ['ws', 'parentWsPage']]) route(`/parent/${path}`, L(() => import('./parent.js'), fn), { roles: ['parent'] });
route('/parent/guide', L(() => import('./parent.js'), 'parentTermPage'), { roles: ['parent'] });   // 공지의 "안내서 열기"(옛 주소 유지)
route('/ws', S('ws', L(() => import('../features/worksheet/list.js'), 'worksheetListPage')), { roles: ['teacher', 'student'] });
route('/ws/:id', L(() => import('../features/worksheet/solve.js'), 'worksheetSolvePage'), { roles: ['teacher', 'student'] });
route('/ws/:id/edit', L(() => import('../features/worksheet/edit.js'), 'worksheetEditPage'));
route('/ws/:id/results', L(() => import('../features/worksheet/results.js'), 'worksheetResultsPage'));
route('/survey', L(() => import('../features/survey/list.js'), 'surveyListPage'));
route('/survey/:rid', L(() => import('../features/survey/view.js'), 'surveyViewPage'));
route('/survey/:rid/care', L(() => import('../features/survey/care.js'), 'surveyCarePage'));
route('/story', S('story', L(() => import('../features/survey/answer.js'), 'storyIndexPage')), { roles: ['student'] });
route('/story/:rid', S('story', L(() => import('../features/survey/answer.js'), 'storyPage')), { roles: ['student'] });
route('/notes', L(() => import('../features/notes/quick.js'), 'notesPage'));
route('/notes/q', L(() => import('../features/notes/phone.js'), 'notesPhonePage'));
route('/notes/:sid', L(() => import('../features/notes/line.js'), 'notesLinePage'));
route('/diary', (el, p, ctx) => (ctx.role === 'teacher' ? L(() => import('../features/diary/edit.js'), 'diaryTeacherPage')(el, p, ctx) : S('diary', L(() => import('../features/diary/view.js'), 'diaryStudentPage'))(el, p, ctx)), { roles: ['teacher', 'student'] });
route('/budget', L(() => import('../features/budget/view.js'), 'budgetPage'));
route('/budget/upload', L(() => import('../features/budget/upload.js'), 'budgetUploadPage'));
route('/budget/calc', L(() => import('../features/budget/calcui.js'), 'budgetCalcPage'));
route('/photos', L(() => import('../features/photos/view.js'), 'photosPage'));
route('/attendance/stats', L(() => import('../features/attendance/stats.js'), 'attendanceStatsPage'));   // :date보다 먼저 등록(둘 다 맞으면 앞의 것이 쓰인다)
route('/attendance', L(() => import('../features/attendance/day.js'), 'attendancePage'));
route('/attendance/:date', L(() => import('../features/attendance/day.js'), 'attendancePage'));
route('/term-end', L(() => import('./termend.js'), 'termEndPage'));
route('/restore', L(() => import('./restorepage.js'), 'restorePage'));
route('/termreport', (el, p, ctx) => import('../features/assessment/termreport.js').then((m) => m.termReportPage(el, p, ctx)));   // 학기 안내서(교사, 20단계)
route('/notices', L(() => import('./notices.js'), 'noticeListPage'));
route('/notice/:id', L(() => import('./notices.js'), 'noticeDetailPage'));
route('/notice-edit/:id', L(() => import('./notices.js'), 'noticeEditPage'));
route('/pn/:id', L(() => import('./noticeparent.js'), 'parentNoticePage'), { roles: ['parent'] });
// 단원평가(18단계). 고정 주소(bank·mis·criteria)를 :id보다 먼저 등록한다(앞의 것이 쓰인다)
route('/exam', S('exam', L(() => import('../features/assessment/list.js'), 'examListPage')), { roles: ['teacher', 'student'] });
route('/exam/bank', L(() => import('../features/assessment/bank.js'), 'bankPage'));
route('/exam/mis', L(() => import('../features/assessment/mis.js'), 'misPage'));
route('/exam/import', L(() => import('../features/assessment/import.js'), 'importPage'));
route('/criteria', L(() => import('../features/assessment/criteria.js'), 'criteriaPage'));
route('/exam/criteria', () => { location.replace('#/criteria'); });   // 옛 주소는 새 탭으로
route('/exam/item/:id', L(() => import('../features/assessment/bank.js'), 'itemEditPage'));
route('/exam/:id/edit', L(() => import('../features/assessment/build.js'), 'examEditPage'));
route('/exam/:id/results', L(() => import('../features/assessment/results.js'), 'examResultsPage'));
route('/exam/:id', L(() => import('../features/assessment/take.js'), 'examTakePage'), { roles: ['teacher', 'student'] });

async function boot() {
  const app = document.getElementById('app');
  try {
    fb = await initFirebase();
  } catch (e) {
    app.replaceChildren();
    const p = document.createElement('p');
    p.className = 'fatal';
    p.textContent = friendlyMessage(e) + ' (Netlify 환경변수 FIREBASE_WEB_CONFIG를 확인하세요)';
    app.append(p);
    reportError(e, '시작');
    return;
  }
  setInfo({ version: fb.cfg.version || 'dev' });

  const topbar = document.getElementById('topbar');
  document.getElementById('logout').onclick = () => logout();

  let started = false;
  watchAuth(fb.auth, async (who) => {
    const isTeacher = who?.role === 'teacher';
    Object.assign(state, who || { user: null, role: null, sid: null, g: 1, rel: '' });
    state.rawRole = state.role;   // 로그인된 계정의 실제 신분(이 주소에서 쓸 신분과 다를 수 있다)
    state.role = roleFor(state.role);
    setInfo({ role: state.role });
    if (state.user) addSecrets([state.user.uid, state.user.email]);
    topbar.hidden = !state.user;
    document.body.dataset.role = state.role || '';
    document.getElementById('logout').hidden = state.role === 'teacher';   // 교사는 사이드바 맨 위에 있음
    stopLock();
    if (state.role === 'teacher') startLock(ctx(), { onLogout: () => signOut(fb.auth) });
    if (state.role !== 'student') applyPalette('');   // 색 테마는 학생 화면에만(교사·학부모·로그아웃은 기본 색)
    unmountSidebar();
    if (state.role === 'student' || state.role === 'parent') {   // 접속 닫기·학생 막기(26단계): 규칙이 실제로 막고, 여기서는 안내만 보인다
      const acc = await import('./access.js');
      const kind = await acc.checkAccess(ctx());
      if (kind !== 'ok') { app.replaceChildren(acc.blockedScreen(kind, () => logout())); return; }
    }
    if (state.role === 'teacher' || state.role === 'student' || state.role === 'parent') mountSidebar(ctx());
    const brand = document.getElementById('brand');
    brand.href = homeOf(state.role);
    if (!state.user) brand.textContent = '우리 반';
    if (state.role === 'student') {
      try {
        const [s, me] = await Promise.all([F.getDoc(F.doc(fb.db, 'settings/app')), loadMe(ctx())]);
        brand.textContent = `${s.data()?.className || '우리 반'} · ${meLabel(me)}`;
        applyPalette(effectivePalette(getMine(state.sid), s.data()?.palette));   // 내가 고른 색이 먼저, 없으면 선생님이 정한 학급 색
        state.classPalette = s.data()?.palette || '';
      } catch (e) { reportError(e, '학생 정보 읽기'); }
    }
    if (state.role === 'parent') brand.textContent = (await import('./parent.js')).parentLabel(state.sid, state.rel);
    if (state.role === 'teacher') {
      // 기다리지 않는다: 화면(키트 창 포함)을 먼저 그리고 이름·명단은 뒤따라 채운다.
      F.getDoc(F.doc(fb.db, 'settings/app'))
        .then((s) => { brand.textContent = s.data()?.className || '우리 반'; })
        .catch((e) => reportError(e, '학급 설정 읽기'));
      // 명단을 미리 읽어 둔다(새로고침 직후에도 바로 쓰도록)
      loadRoster(ctx()).catch((e) => reportError(e, '명단 읽기'));
      // 공용 성취기준: 새 버전이면 조용히 반영(충돌은 성취기준 탭에서 묻는다). 실패해도 화면에는 영향 없음
      setTimeout(() => import('../features/assessment/sharedcrit.js').then((m) => m.syncShared(ctx())).then((r) => { if (r && (r.added || r.updated)) ctx().toast(`공용 성취기준을 갱신했습니다(새로 ${r.added}, 문구 바뀜 ${r.updated}).`, { ms: 5000 }); }).catch(() => {}), 6000);
      setTimeout(() => keepKits(fb.cfg, SDK_VERSION).catch(() => {}), 3000);   // 첫 화면이 다 뜬 뒤 조용히. 실패하면 다음에 다시
    } else if (!isTeacher) forgetTeacher();   // 로그아웃했거나 다른 사람이 로그인한 기기에는 교사용 사본을 남기지 않는다
    if (!started) { started = true; startRouter(app, ctx); } else render();
    if (state.user) prewarmTabs(state.role);   // 첫 화면 뒤 한가할 때 다른 탭 파일을 미리 받는다
  }, (e) => reportError(e, '로그인 확인'));
}

boot();
