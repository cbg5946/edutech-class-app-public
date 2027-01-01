// 해시 주소(#/home 등) → 화면. 화면 함수는 (el, params, ctx)를 받고 정리 함수를 돌려줄 수 있다.
// 접근 막기는 안내용이다. 실제 보호는 firestore.rules가 한다.
import { track, setRetry, reportError } from './errors.js';
import { clearDirty, isDirty, confirmLeave } from './dirty.js';

const routes = [];   // { pattern: RegExp, keys, render, roles }
let cleanup = null;
let token = 0;       // 화면을 그리는 도중 주소가 또 바뀌었는지 알아내는 번호
let current = '';
let previous = '#/home';

export function route(path, render, { roles = ['teacher'] } = {}) {
  const keys = [];
  const pattern = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([\\w-]+)')) + '$');
  routes.push({ pattern, keys, render, roles });
}

export function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}
/** 화면을 다시 그리지 않고 주소만 바꾼다(새로 만든 자료에 번호가 생겼을 때). 뒤로 가기에 옛 주소가 남지 않는다 */
export function replaceHash(hash) {
  history.replaceState(history.state, '', hash);
  current = hash;
}
export const back = () => go(previous || '#/home');

/** 역할별 첫 화면 */
export const homeOf = (role) => (role === 'teacher' ? '#/home' : role === 'student' ? '#/me' : role === 'parent' ? '#/parent' : '#/no-access');

let getCtx = () => ({});
let crumbHook = null;   // (path, role, home, view) → { el, off } | null  경로 표시줄(crumbs.js)
export const setCrumbHook = (f) => { crumbHook = f; };
let crumbOff = null;
let el;

// ----- 브라우저 뒤로·앞으로 가기에서도 저장 안 한 내용을 묻는다 -----
// 브라우저의 뒤로·앞으로 가기만 해당한다(화면 안 링크는 각 화면이 정한 대로). 기록 항목마다 번호(i)를 붙여 두고, 번호가 작아지면 뒤로, 아니면 앞으로 간 것으로 본다. 묻기 전에 주소를 원래 화면으로 되돌렸다가,
// 나가겠다고 하면 다시 간다(이동은 history.go로 하므로 기록이 어긋나지 않는다).
let curI = 0;
let maxI = 0;
let reverting = null;   // 되돌리는 이동이 끝나기를 기다리는 중이면 그 약속
const tagEntry = () => { if (history.state?.i == null) history.replaceState({ ...(history.state || {}), i: ++maxI }, ''); curI = history.state.i; maxI = Math.max(maxI, curI); };
const moveBy = (n) => new Promise((ok) => {
  const t = setTimeout(() => { if (reverting === done) reverting = null; ok(); }, 800);   // 더 갈 곳이 없어 이동이 없으면 기다리지 않는다
  const done = () => { clearTimeout(t); ok(); };
  reverting = done;
  history.go(n);
});
let queue = Promise.resolve();   // 뒤로 가기를 잇달아 눌러도 하나씩 차례로 처리한다
function onHashChange() {
  if (reverting) { const r = reverting; reverting = null; r(); return; }   // 우리가 되돌리느라 일으킨 이동
  queue = queue.then(handleHashChange).catch((e) => console.error(e));
}
async function handleHashChange() {
  const to = location.hash;
  const newI = history.state?.i;   // 번호가 없으면 새로 눌러 간 주소(취소·목록으로 같은 화면 안의 링크는 그대로 간다). 있으면 기록을 오간 것
  if (newI == null || !getCtx().user || !current || to === current || !isDirty()) return render();
  const back = newI < curI;
  await moveBy(back ? 1 : -1);          // 원래 화면 주소로
  if (location.hash !== current) return render();   // 되돌리지 못했으면 그냥 이동
  if (!(await confirmLeave())) return;
  clearDirty();
  await moveBy(back ? -1 : 1);
  render();
}

export function startRouter(container, ctxFn) {
  el = container;
  getCtx = ctxFn;
  window.addEventListener('hashchange', onHashChange);
  setRetry(render);   // 끊김 안내의 "다시 시도"
  render();
}

export async function render() {
  const ctx = getCtx();
  const hash = location.hash || homeOf(ctx.role);
  const path = hash.slice(1);

  // 로그인·역할 확인
  if (!ctx.user && path !== '/login') return go('#/login');
  if (ctx.user && path === '/login') return go(homeOf(ctx.role));

  let match = null;
  let r;
  for (r of routes) {
    match = path.match(r.pattern);
    if (match) break;
  }
  if (!match) return go(homeOf(ctx.role));
  if (r.roles !== 'any' && !r.roles.includes(ctx.role)) {
    // 학생이 교사 주소를 직접 넣으면 학생 첫 화면으로 (실제 보호는 규칙)
    if (ctx.role === 'student') return go('#/me');
    if (ctx.role === 'parent') return go('#/parent');
    if (path !== '/no-access') return go('#/no-access');
  }

  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  if (crumbOff) { crumbOff(); crumbOff = null; }
  clearDirty();
  if (current && current !== hash) {
    previous = current;
    const bar = document.getElementById('errorbar');   // 앞 화면의 오류 안내가 다른 화면까지 따라오지 않게
    if (bar) bar.hidden = true;
  }
  current = hash;
  tagEntry();
  track(`이동 ${hash}`);

  const params = Object.fromEntries(r.keys.map((k, i) => [k, match[i + 1]]));
  const my = ++token;
  // 화면마다 새 상자를 쓴다. 늦게 끝난 이전 화면은 떨어져 나간 상자에 그려져 보이지 않는다.
  const view = document.createElement('div');
  view.className = 'view';
  const crumbs = crumbHook ? crumbHook(path, ctx.role, homeOf(ctx.role), view) : null;
  crumbOff = crumbs?.off || null;
  el.replaceChildren(...(crumbs ? [crumbs.el] : []), view);
  document.body.dataset.route = path.split('/')[1] || '';
  let result;
  try { result = await r.render(view, params, ctx); } catch (e) {
    // 새 버전이 배포된 뒤 열어 둔 앱은 옛 파일과 새 파일이 섞여 화면 파일을 못 읽을 수 있다. 빈 화면 대신 안내와 새로 고침 버튼을 보인다(입력 중인 내용을 지울 수 있어 저절로 새로고침하지는 않는다).
    if (my !== token) return;
    reportError(e, '화면 열기');
    if (!view.querySelector('#load-failed')) view.append(loadFailedCard());
    return;
  }
  if (typeof result !== 'function') return;
  if (my === token) cleanup = result;
  else result();   // 그리는 동안 다른 화면으로 넘어갔으면 바로 정리
}

/** 화면 파일을 읽다 실패한 오류인지: 옛 파일과 새 파일이 섞였거나 받지 못한 경우 */
export function isStaleModuleError(e) {
  const t = `${e?.name || ''} ${e?.message || ''}`;
  return /dynamically imported module|Importing a module script failed|does not provide an export|Unexpected token 'export'|error loading dynamically/i.test(t) || (e?.name === 'SyntaxError' && /export|import/i.test(t));
}

function loadFailedCard() {
  const card = document.createElement('section');
  card.className = 'card';
  card.id = 'load-failed';
  const h2 = document.createElement('h2');
  h2.textContent = '화면을 불러오지 못했습니다';
  const p = document.createElement('p');
  p.textContent = '새 버전이 나왔거나 인터넷이 불안정할 수 있습니다. 새로 고침을 눌러 주세요. 계속 안 되면 앱을 완전히 닫았다가 다시 여세요.';
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn primary'; b.textContent = '새로 고침';
  b.onclick = () => location.reload();
  card.append(h2, p, b);
  return card;
}
