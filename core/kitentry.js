// 키트 창 전용 시작 파일(k.html). 메인 앱(main.js)과 달리 메뉴·라우터·다른 기능 코드를 받지 않아 빨리 뜬다.
// 교사가 아니거나 알 수 없는 키트면 메인 앱으로 넘긴다. 키트 코드는 로그인 확인과 동시에 받는다.
// 인터넷이 끊겨 저장본으로 열렸으면(cfg.saved, core/offline.js) 로그인 서버를 기다리지 않고 이 기기의 교사 표시로 연다.
// 키트 이름 없이 k.html만 열면 인터넷 없이 되는 키트 목록이 나온다(즐겨찾기용).
import { F } from './fb.js';
import { initFirebase } from './config.js';
import { watchAuth, signOut } from './auth.js';
import { installGlobalHandlers, reportError, setInfo, addSecrets, friendlyMessage } from './errors.js';
import { h, toast, setTitle } from './ui.js';
import { iconEl } from './icons.js';
import { startLock } from './lock.js';
import './theme.js';   // 다른 창에서 낮·밤 모드를 바꾸면 따라간다
import { runKit, KIT_WINDOW_PREFIX } from './kitrun.js';
import { OFFLINE_KITS, savedTeacher, forgetTeacher } from './offline.js';

installGlobalHandlers();

const app = document.getElementById('app');
const id = (location.hash.match(/^#\/kit\/([a-z]+)$/) || [])[1];
const toMainApp = () => location.replace(`/${location.hash}`);
const loadKit = (kitId) => import(`../features/kits/${kitId}.js`).then((m) => m.default, () => null);
if (!id) kitList();
else boot(id);

async function kitList(note = '타이머 같은 키트는 인터넷이 끊겨도 여기서 열 수 있습니다. 이 화면을 즐겨찾기해 두세요.') {
  setTitle('인터넷 없이 쓰는 키트');
  document.body.classList.remove('kit-mode');
  const kits = (await Promise.all(OFFLINE_KITS.map(loadKit))).filter(Boolean);
  app.replaceChildren(h('div', { class: 'view' }, h('section', { class: 'card' },
    h('h1', {}, '인터넷 없이 쓰는 키트'),
    h('p', { class: 'muted', id: 'kit-note' }, note),
    h('div', { class: 'app-grid' }, kits.map((k) => h('a', { class: 'app', href: `/k.html#/kit/${k.id}`, target: KIT_WINDOW_PREFIX + k.id },
      h('span', { class: 'app-icon' }, iconEl(k.icon, 30)), h('span', { class: 'app-name' }, k.name)))),
    h('p', {}, h('a', { class: 'btn ghost', href: '/' }, '학급 앱 열기')))));
}

async function boot(kitId) {
  if (!window.name.startsWith(KIT_WINDOW_PREFIX)) window.name = KIT_WINDOW_PREFIX + kitId;   // 새 탭으로 열려도 "창 닫기" 모양으로
  const kitLoad = loadKit(kitId);
  let fb;
  try {
    fb = await initFirebase();
  } catch (e) {
    app.textContent = friendlyMessage(e);
    reportError(e, '시작');
    return;
  }
  setInfo({ version: fb.cfg.version || 'dev', role: null });
  if (fb.cfg.saved) return bootSaved(fb, kitId, kitLoad);
  let started = false;
  watchAuth(fb.auth, async (who) => {
    if (started) return;
    if (!who || who.role !== 'teacher') return toMainApp();   // 로그인·권한 안내는 메인 앱이 한다
    const kit = await kitLoad;
    if (!kit || kit.kind !== 'kit') return toMainApp();
    started = true;
    const ctx = start(fb, kit, who, () => import('./roster.js').then((m) => m.loadRoster(ctx)));   // 명단이 필요한 키트만 받는다
    ctx.roster().catch((e) => reportError(e, '명단 읽기'));   // 명단을 미리 읽어 둔다
  }, (e) => reportError(e, '로그인 확인'));
}

/** 저장본으로 연 키트. 화면만 여는 것이고, 서버 자료는 연결된 뒤에도 로그인·규칙이 지킨다 */
async function bootSaved(fb, kitId, kitLoad) {
  if (!OFFLINE_KITS.includes(kitId)) return kitList('인터넷이 끊겼습니다. 이 키트는 인터넷이 필요합니다. 아래 키트는 지금도 쓸 수 있습니다.');
  const me = savedTeacher();
  if (!me) return kitList('인터넷이 끊겼습니다. 이 기기에서 선생님으로 로그인한 적이 없거나 로그아웃해서 키트를 열 수 없습니다. 연결한 뒤 로그인해 주세요.');
  start(fb, await kitLoad, { user: { uid: me.uid }, role: 'teacher' }, async () => me.roster);
  toast(`인터넷이 끊겨 저장해 둔 키트로 열었습니다.${kitId === 'draw' ? ' 뽑은 기록은 이 창을 열어 두면 다시 연결될 때 저장됩니다.' : ''}`, { type: 'warn', ms: 6000 });
}

function start(fb, kit, who, roster) {
  setInfo({ role: who.role });
  addSecrets([who.user.uid, who.user.email]);
  const logout = () => { forgetTeacher(); return signOut(fb.auth); };
  const ctx = { ...who, db: fb.db, auth: fb.auth, cfg: fb.cfg, app: fb.app, F, toast, reportError, roster, signOut: logout };
  const view = h('div', { class: 'view' });
  app.replaceChildren(view);
  runKit(kit, view, ctx);
  startLock(ctx, { onLogout: logout, auto: false });   // 타이머·룰렛을 띄워 둔 채 손대지 않아도 가려지지 않게
  return ctx;
}
